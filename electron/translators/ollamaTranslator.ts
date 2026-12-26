import type { TranslationBatchItem } from '../../src/types/alignment';
import { getLanguageMeta } from '../../src/core/languages';
import type { OllamaStatus, TranslateRequest, TranslateResult } from './types';

function normalizeBaseUrl(url: string): string {
  return (url || 'http://127.0.0.1:11434').replace(/\/+$/, '');
}

export async function checkOllamaStatus(baseUrl: string): Promise<OllamaStatus> {
  try {
    const res = await fetch(`${normalizeBaseUrl(baseUrl)}/api/tags`, {
      method: 'GET',
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) {
      return { available: false, models: [], error: `HTTP ${res.status}` };
    }
    const data = (await res.json()) as { models?: Array<{ name?: string }> };
    const models = (data.models ?? [])
      .map((m) => m.name)
      .filter((name): name is string => Boolean(name));
    return { available: true, models };
  } catch (err) {
    return {
      available: false,
      models: [],
      error: err instanceof Error ? err.message : '无法连接本地 Ollama',
    };
  }
}

export async function translateWithOllama(
  req: TranslateRequest,
  signal?: AbortSignal,
  onBatchDone?: (completedBatches: number, totalBatches: number, completedSentences: number) => void
): Promise<TranslateResult> {
  const baseUrl = normalizeBaseUrl(req.ollamaBaseUrl ?? 'http://127.0.0.1:11434');
  const model = req.ollamaModel?.trim() || 'qwen2.5:7b';
  const targetCode = req.targetLang === 'auto' ? 'zh-Hans' : req.targetLang;
  const targetLabel = getLanguageMeta(targetCode).label;
  const sourceLabel =
    req.sourceLang === 'auto' ? 'the source language' : getLanguageMeta(req.sourceLang).label;

  const items: TranslationBatchItem[] = [];
  let completed = 0;

  for (const text of req.texts) {
    if (signal?.aborted) {
      items.push({ text, translatedText: '' });
      continue;
    }

    const timeoutSignal = AbortSignal.timeout(45_000);
    const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

    const res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        options: { temperature: 0.1 },
        messages: [
          {
            role: 'system',
            content: `You are a professional translator. Translate the user text from ${sourceLabel} into ${targetLabel}. Output ONLY the translated text without explanations, quotes, or extra commentary.`,
          },
          {
            role: 'user',
            content: text,
          },
        ],
      }),
      signal: combinedSignal,
    });

    if (!res.ok) {
      throw new Error(`Ollama HTTP ${res.status}`);
    }

    const data = (await res.json()) as { message?: { content?: string } };
    const translated = (data.message?.content ?? '').trim();
    items.push({
      text,
      translatedText: translated || text,
    });
    completed++;
    onBatchDone?.(completed, req.texts.length, completed);
  }

  return {
    engineUsed: 'ollama',
    items,
    canceled: Boolean(signal?.aborted && completed < req.texts.length),
  };
}
