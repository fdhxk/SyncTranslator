import { contextBridge, ipcRenderer } from 'electron';
import type { AppConfig, CustomApiConfig, LanguageCode, TranslateProgress } from '../src/types/alignment';
import type { OllamaStatus, TranslateRequest, TranslateResult } from './translators/types';
import type {
  CustomApiModelsResult,
  CustomApiTestResult,
} from './translators/openaiCompatibleTranslator';

export interface SyncTranslatorApi {
  translate: (req: TranslateRequest & { requestId?: string }) => Promise<TranslateResult>;
  cancelTranslate: (requestId: string) => Promise<void>;
  onTranslateProgress: (cb: (progress: TranslateProgress) => void) => () => void;
  testCustomApi: (
    apiConfig: CustomApiConfig,
    sourceLang: LanguageCode,
    targetLang: LanguageCode
  ) => Promise<CustomApiTestResult>;
  fetchCustomApiModels: (baseUrl: string, apiKey: string) => Promise<CustomApiModelsResult>;
  checkOllama: (baseUrl: string) => Promise<OllamaStatus>;
  getConfig: () => Promise<AppConfig>;
  saveConfig: (partial: Partial<AppConfig>) => Promise<AppConfig>;
  openTextFile: () => Promise<{ canceled: boolean; filePath?: string; content?: string }>;
  saveTextFile: (
    content: string,
    defaultName: string
  ) => Promise<{ canceled: boolean; filePath?: string }>;
  copyText: (text: string) => Promise<void>;
}

const api: SyncTranslatorApi = {
  translate: (req) => ipcRenderer.invoke('translate:run', req),
  cancelTranslate: (requestId) => ipcRenderer.invoke('translate:cancel', requestId),
  onTranslateProgress: (cb) => {
    const handler = (_event: Electron.IpcRendererEvent, progress: TranslateProgress) => {
      cb(progress);
    };
    ipcRenderer.on('translate:progress', handler);
    return () => {
      ipcRenderer.removeListener('translate:progress', handler);
    };
  },
  testCustomApi: (apiConfig, sourceLang, targetLang) =>
    ipcRenderer.invoke('customApi:test', apiConfig, sourceLang, targetLang),
  fetchCustomApiModels: (baseUrl, apiKey) =>
    ipcRenderer.invoke('customApi:models', baseUrl, apiKey),
  checkOllama: (baseUrl) => ipcRenderer.invoke('ollama:check', baseUrl),
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (partial) => ipcRenderer.invoke('config:save', partial),
  openTextFile: () => ipcRenderer.invoke('file:open'),
  saveTextFile: (content, defaultName) => ipcRenderer.invoke('file:save', content, defaultName),
  copyText: (text) => ipcRenderer.invoke('clipboard:write', text),
};

contextBridge.exposeInMainWorld('syncTranslator', api);
