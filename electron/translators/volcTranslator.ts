import type { TranslationBatchItem } from '../../src/types/alignment';
import { getLanguageMeta } from '../../src/core/languages';
import { packSentenceBatches, unpackBatchTranslation } from '../../src/core/batcher';
import type { TranslateRequest, TranslateResult } from './types';

const VOLC_URL = 'https://translate.volcengine.com/crx/translate/v1';
const VOLC_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

interface VolcResponse {
  translation?: string;
  detected_language?: string;
  base_resp?: {
    status_code?: number;
    status_message?: string;
  };
}

async function fetchVolcSingle(
  text: string,
  srcCode: string,
  tgtCode: string,
  signal?: AbortSignal
): Promise<{ text: string; detectedLanguage?: string }> {
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    if (signal?.aborted) {
      throw new Error('ABORTED');
    }

    try {
      const timeoutSignal = AbortSignal.timeout(15_000);
      const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

      const res = await fetch(VOLC_URL, {
        method: 'POST',
        headers: {
          'User-Agent': VOLC_USER_AGENT,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          source_language: srcCode,
          target_language: tgtCode,
          text,
        }),
        signal: combinedSignal,
      });

      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`Volcengine HTTP ${res.status}`);
        await new Promise((r) => setTimeout(r, 500 * Math.pow(2, attempt)));
        continue;
      }

      if (!res.ok) {
        throw new Error(`Volcengine HTTP ${res.status}`);
      }

      const data = (await res.json()) as VolcResponse;
      if (data.base_resp?.status_code && data.base_resp.status_code !== 0) {
        lastError = new Error(
          `Volcengine ${data.base_resp.status_code}: ${data.base_resp.status_message ?? ''}`
        );
        await new Promise((r) => setTimeout(r, 500 * Math.pow(2, attempt)));
        continue;
      }

      return {
        text: data.translation ?? text,
        detectedLanguage: data.detected_language,
      };
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.message === 'ABORTED')) {
        throw new Error('ABORTED');
      }
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 500 * Math.pow(2, attempt)));
      }
    }
  }

  throw lastError ?? new Error('Volcengine 请求失败');
}

export async function translateWithVolc(
  req: TranslateRequest,
  signal?: AbortSignal,
  onBatchDone?: (completedBatches: number, totalBatches: number, completedSentences: number) => void
): Promise<TranslateResult> {
  const srcCode = req.sourceLang === 'auto' ? '' : getLanguageMeta(req.sourceLang).volcCode;
  const tgtCode = req.targetLang === 'auto' ? 'en' : req.targetLang;
  const tgtVolc = getLanguageMeta(tgtCode).volcCode;

  const batches = packSentenceBatches(req.texts, 1600, 10);
  const items: TranslationBatchItem[] = new Array(req.texts.length);
  let completedBatches = 0;
  let completedSentences = 0;
  let detectedLanguage: string | undefined;

  const translateRecursive = async (
    srcList: string[],
    startOffset: number
  ): Promise<boolean> => {
    if (signal?.aborted) return false;
    if (srcList.length === 0) return true;

    const combined = srcList.join('\n');
    const res = await fetchVolcSingle(combined, srcCode, tgtVolc, signal);
    if (!detectedLanguage && res.detectedLanguage) {
      detectedLanguage = res.detectedLanguage;
    }

    if (srcList.length === 1) {
      items[startOffset] = {
        text: req.texts[startOffset],
        translatedText: res.text,
        detectedLanguage: res.detectedLanguage,
      };
      return true;
    }

    const unpacked = unpackBatchTranslation(res.text, srcList.length);
    if (unpacked) {
      for (let i = 0; i < srcList.length; i++) {
        items[startOffset + i] = {
          text: req.texts[startOffset + i],
          translatedText: unpacked[i],
          detectedLanguage: res.detectedLanguage,
        };
      }
      return true;
    }

    // Line count mismatch -> bisect cleanly to preserve exact 1-to-1 sentence correspondence
    const mid = Math.floor(srcList.length / 2);
    const leftOk = await translateRecursive(srcList.slice(0, mid), startOffset);
    if (!leftOk) return false;
    return translateRecursive(srcList.slice(mid), startOffset + mid);
  };

  // Bounded concurrency across batches
  const concurrency = Math.min(3, batches.length);
  let batchCursor = 0;

  const worker = async () => {
    while (batchCursor < batches.length) {
      if (signal?.aborted) return;
      const bIdx = batchCursor++;
      const batch = batches[bIdx];
      const ok = await translateRecursive(batch.texts, batch.startIndex);
      if (!ok || signal?.aborted) return;
      completedBatches++;
      completedSentences += batch.texts.length;
      onBatchDone?.(completedBatches, batches.length, completedSentences);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  // Fill any uncompleted trailing entries cleanly on cancel
  const canceled = Boolean(signal?.aborted && completedBatches < batches.length);
  if (canceled) {
    for (let i = 0; i < req.texts.length; i++) {
      if (!items[i]) {
        items[i] = { text: req.texts[i], translatedText: '' };
      }
    }
  }

  return {
    engineUsed: 'volc',
    items,
    canceled,
  };
}
