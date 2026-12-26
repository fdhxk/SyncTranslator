import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu } from 'electron';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AppConfig, TranslateProgress } from '../src/types/alignment';
import { loadConfig, saveConfig } from './configStore';
import { translateWithVolc } from './translators/volcTranslator';
import { translateWithGoogle } from './translators/googleTranslator';
import {
  fetchCustomApiModels,
  testCustomApiConnection,
  translateWithCustomApi,
} from './translators/openaiCompatibleTranslator';
import { checkOllamaStatus, translateWithOllama } from './translators/ollamaTranslator';
import type { TranslateRequest, TranslateResult } from './translators/types';

let mainWindow: BrowserWindow | null = null;
const activeRequests = new Map<string, AbortController>();

function createWindow(): void {
  const iconPath = app.isPackaged
    ? join(process.resourcesPath, 'app.asar', 'build', 'icon.png')
    : join(__dirname, '../../build/icon.png');

  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 920,
    minHeight: 600,
    title: 'SyncTranslator',
    icon: iconPath,
    backgroundColor: '#f7f7f7',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function buildApplicationMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: '文件',
      submenu: [{ role: 'quit', label: '退出' }],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'resetZoom', label: '重置缩放' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerIpcHandlers(): void {
  ipcMain.handle(
    'translate:run',
    async (
      event,
      req: TranslateRequest & { requestId?: string }
    ): Promise<TranslateResult> => {
      if (!req.texts || req.texts.length === 0) {
        return { engineUsed: req.engine, items: [] };
      }

      const requestId = req.requestId ?? `req_${Date.now()}`;
      const controller = new AbortController();
      activeRequests.set(requestId, controller);

      const onBatchDone = (completedBatches: number, totalBatches: number, completedSentences: number) => {
        if (!event.sender.isDestroyed()) {
          const payload: TranslateProgress = {
            requestId,
            completedBatches,
            totalBatches,
            completedSentences,
            totalSentences: req.texts.length,
          };
          event.sender.send('translate:progress', payload);
        }
      };

      try {
        if (req.engine === 'customApi') {
          const apiCfg = req.customApi ?? loadConfig().customApi;
          return await translateWithCustomApi(req, apiCfg, controller.signal, onBatchDone);
        }

        if (req.engine === 'ollama') {
          return await translateWithOllama(req, controller.signal, onBatchDone);
        }

        if (req.engine === 'google') {
          try {
            return await translateWithGoogle(req, controller.signal, onBatchDone);
          } catch (googleErr) {
            if (controller.signal.aborted) {
              return { engineUsed: 'google', items: [], canceled: true };
            }
            const gMsg = googleErr instanceof Error ? googleErr.message : String(googleErr);
            const fallback = await translateWithVolc(
              { ...req, engine: 'volc' },
              controller.signal,
              onBatchDone
            );
            return {
              ...fallback,
              warning: fallback.canceled
                ? undefined
                : `Google 接口暂时不可用（${gMsg}），已自动切换至火山翻译。`,
            };
          }
        }

        try {
          return await translateWithVolc(req, controller.signal, onBatchDone);
        } catch (volcErr) {
          if (controller.signal.aborted) {
            return { engineUsed: 'volc', items: [], canceled: true };
          }
          const volcMsg = volcErr instanceof Error ? volcErr.message : String(volcErr);
          try {
            const fallback = await translateWithGoogle(
              { ...req, engine: 'google' },
              controller.signal,
              onBatchDone
            );
            return {
              ...fallback,
              warning: fallback.canceled
                ? undefined
                : `火山翻译暂时不可用（${volcMsg}），已自动切换至 Google 免费引擎。`,
            };
          } catch (gErr) {
            if (controller.signal.aborted) {
              return { engineUsed: 'google', items: [], canceled: true };
            }
            const gMsg = gErr instanceof Error ? gErr.message : String(gErr);
            throw new Error(`免费翻译引擎请求失败：火山翻译(${volcMsg}) / Google(${gMsg})`);
          }
        }
      } finally {
        activeRequests.delete(requestId);
      }
    }
  );

  ipcMain.handle('translate:cancel', (_event, requestId: string) => {
    const ctrl = activeRequests.get(requestId);
    if (ctrl) {
      ctrl.abort();
      activeRequests.delete(requestId);
    }
  });

  ipcMain.handle('ollama:check', async (_event, baseUrl: string) => {
    return checkOllamaStatus(baseUrl);
  });

  ipcMain.handle(
    'customApi:test',
    async (_event, apiConfig, sourceLang, targetLang) => {
      return testCustomApiConnection(apiConfig, sourceLang, targetLang);
    }
  );

  ipcMain.handle('customApi:models', async (_event, baseUrl: string, apiKey: string) => {
    return fetchCustomApiModels(baseUrl, apiKey);
  });

  ipcMain.handle('config:get', () => loadConfig());

  ipcMain.handle('config:save', (_event, partial: Partial<AppConfig>) => saveConfig(partial));

  ipcMain.handle('file:open', async () => {
    const result = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: '打开原文文件',
      filters: [
        { name: '文本 / Markdown', extensions: ['txt', 'md', 'srt', 'csv'] },
        { name: '所有文件', extensions: ['*'] },
      ],
      properties: ['openFile'],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true };
    }
    const filePath = result.filePaths[0];
    const content = await readFile(filePath, 'utf-8');
    return { canceled: false, filePath, content };
  });

  ipcMain.handle('file:save', async (_event, content: string, defaultName: string) => {
    const result = await dialog.showSaveDialog(mainWindow ?? undefined!, {
      title: '导出文本',
      defaultPath: defaultName || 'sync-translation.txt',
      filters: [
        { name: '纯文本', extensions: ['txt'] },
        { name: 'Markdown', extensions: ['md'] },
      ],
    });
    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }
    await writeFile(result.filePath, content, 'utf-8');
    return { canceled: false, filePath: result.filePath };
  });

  ipcMain.handle('clipboard:write', (_event, text: string) => {
    clipboard.writeText(text);
  });
}

void app.whenReady().then(() => {
  buildApplicationMenu();
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
