import type { CustomApiConfig, EngineId, LanguageCode, TranslationBatchItem } from '../../src/types/alignment';

export interface TranslateRequest {
  texts: string[];
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  engine: EngineId;
  customApi?: CustomApiConfig;
  ollamaBaseUrl?: string;
  ollamaModel?: string;
}

export interface TranslateResult {
  engineUsed: EngineId;
  items: TranslationBatchItem[];
  warning?: string;
  canceled?: boolean;
}

export interface OllamaStatus {
  available: boolean;
  models: string[];
  error?: string;
}
