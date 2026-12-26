import type { AppConfig, CustomApiConfig, LanguageCode, TranslateProgress } from '../types/alignment';
import type { OllamaStatus, TranslateRequest, TranslateResult } from '../../electron/translators/types';
import type {
  CustomApiModelsResult,
  CustomApiTestResult,
} from '../../electron/translators/openaiCompatibleTranslator';

const FALLBACK_CONFIG: AppConfig = {
  engine: 'volc',
  sourceLang: 'auto',
  targetLang: 'en',
  customApi: {
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
    systemPrompt: '',
  },
  ollamaBaseUrl: 'http://127.0.0.1:11434',
  ollamaModel: 'qwen2.5:7b',
  theme: 'light',
  fontSize: 15,
  autoTranslate: false,
};

function getApi() {
  return window.syncTranslator;
}

export async function getConfig(): Promise<AppConfig> {
  if (getApi()) return getApi()!.getConfig();
  try {
    const raw = localStorage.getItem('sync_translator_config');
    if (!raw) return { ...FALLBACK_CONFIG, customApi: { ...FALLBACK_CONFIG.customApi } };
    const parsed = JSON.parse(raw) as Partial<AppConfig>;
    return {
      ...FALLBACK_CONFIG,
      ...parsed,
      customApi: {
        ...FALLBACK_CONFIG.customApi,
        ...(parsed.customApi ?? {}),
      },
    };
  } catch {
    return { ...FALLBACK_CONFIG, customApi: { ...FALLBACK_CONFIG.customApi } };
  }
}

export async function saveConfig(partial: Partial<AppConfig>): Promise<AppConfig> {
  if (getApi()) return getApi()!.saveConfig(partial);
  const current = await getConfig();
  const merged: AppConfig = {
    ...current,
    ...partial,
    customApi: {
      ...current.customApi,
      ...(partial.customApi ?? {}),
    },
  };
  try {
    localStorage.setItem('sync_translator_config', JSON.stringify(merged));
  } catch {
    // ignore storage errors
  }
  return merged;
}

export async function testCustomApi(
  apiConfig: CustomApiConfig,
  sourceLang: LanguageCode,
  targetLang: LanguageCode
): Promise<CustomApiTestResult> {
  if (getApi()) return getApi()!.testCustomApi(apiConfig, sourceLang, targetLang);
  return { ok: false, error: '仅桌面客户端支持测试自定义 API 连接' };
}

export async function fetchCustomApiModels(
  baseUrl: string,
  apiKey: string
): Promise<CustomApiModelsResult> {
  if (getApi()) return getApi()!.fetchCustomApiModels(baseUrl, apiKey);
  return { ok: false, models: [], error: '仅桌面客户端支持拉取模型列表' };
}

export async function runTranslation(
  req: TranslateRequest & { requestId?: string }
): Promise<TranslateResult> {
  if (getApi()) return getApi()!.translate(req);
  throw new Error('当前为浏览器预览模式，请直接运行 SyncTranslator.exe。');
}

export async function cancelTranslation(requestId: string): Promise<void> {
  if (getApi()) return getApi()!.cancelTranslate(requestId);
}

export function subscribeTranslateProgress(cb: (progress: TranslateProgress) => void): () => void {
  if (getApi()) return getApi()!.onTranslateProgress(cb);
  return () => {};
}

export async function checkOllama(baseUrl: string): Promise<OllamaStatus> {
  if (getApi()) return getApi()!.checkOllama(baseUrl);
  return { available: false, models: [], error: '仅桌面客户端支持检测本地 Ollama' };
}

export async function openTextFile(): Promise<{ canceled: boolean; filePath?: string; content?: string }> {
  if (getApi()) return getApi()!.openTextFile();
  return { canceled: true };
}

export async function saveTextFile(
  content: string,
  defaultName: string
): Promise<{ canceled: boolean; filePath?: string }> {
  if (getApi()) return getApi()!.saveTextFile(content, defaultName);
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultName;
  a.click();
  URL.revokeObjectURL(url);
  return { canceled: false, filePath: defaultName };
}

export async function copyText(text: string): Promise<void> {
  if (getApi()) return getApi()!.copyText(text);
  await navigator.clipboard.writeText(text);
}
