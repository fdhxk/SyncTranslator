import { app } from 'electron';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AppConfig } from '../src/types/alignment';

export const DEFAULT_CONFIG: AppConfig = {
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

function getConfigPath(): string {
  return join(app.getPath('userData'), 'config.json');
}

export function loadConfig(): AppConfig {
  try {
    const filePath = getConfigPath();
    if (!existsSync(filePath)) {
      return { ...DEFAULT_CONFIG };
    }
    const raw = readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<AppConfig>;
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
      customApi: {
        ...DEFAULT_CONFIG.customApi,
        ...(parsed.customApi ?? {}),
      },
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveConfig(partial: Partial<AppConfig>): AppConfig {
  const current = loadConfig();
  const merged: AppConfig = {
    ...current,
    ...partial,
    customApi: {
      ...current.customApi,
      ...(partial.customApi ?? {}),
    },
  };
  try {
    const dir = app.getPath('userData');
    mkdirSync(dir, { recursive: true });
    writeFileSync(getConfigPath(), JSON.stringify(merged, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to persist config:', err);
  }
  return merged;
}
