import type { LanguageCode, TranslationBatchItem } from '../../src/types/alignment';
import { getLanguageMeta } from '../../src/core/languages';
import { packSentenceBatches, unpackBatchTranslation } from '../../src/core/batcher';
import type { TranslateRequest, TranslateResult } from './types';

const GOOGLE_AT_URL = 'https://translate.googleapis.com/translate_a/single';
const ANDROID_TRANSLATE_UA =
  'AndroidTranslate/5.3.0.RC02.130475354-53000263 5.1 phone TRANSLATE_OPM5_TEST_1';

type GoogleSentenceTuple = [string, string?, ...unknown[]];
type GoogleAtResponse = [GoogleSentenceTuple[] | null, unknown, string?];

async function fetchGoogleSingle(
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
      const params = new URLSearchParams({
        client: 'at',
        dt: 't',
        sl: srcCode,
        tl: tgtCode,
      });

      const timeoutSignal = AbortSignal.timeout(15_000);
      const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

      const res = await fetch(`${GOOGLE_AT_URL}?${params.toString()}`, {
        method: 'POST',
        headers: {
          'User-Agent': ANDROID_TRANSLATE_UA,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ q: text }).toString(),
        signal: combinedSignal,
      });

      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`Google Translate HTTP ${res.status}`);
        await new Promise((r) => setTimeout(r, 600 * Math.pow(2, attempt)));
        continue;
      }

      if (!res.ok) {
        throw new Error(`Google Translate HTTP ${res.status}`);
      }

      const data = (await res.json()) as GoogleAtResponse;
      const tuples = Array.isArray(data?.[0]) ? data[0] : [];
      const translatedText = tuples
        .map((t) => (Array.isArray(t) ? String(t[0] ?? '') : ''))
        .join('')
        .trim();
      const detectedLanguage = typeof data?.[2] === 'string' ? data[2] : undefined;

      return { text: translatedText || text, detectedLanguage };
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.message === 'ABORTED')) {
        throw new Error('ABORTED');
      }
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 600 * Math.pow(2, attempt)));
      }
    }
  }

  throw lastError ?? new Error('Google 翻译请求失败');
}

export async function translateWithGoogle(
  req: TranslateRequest,
  signal?: AbortSignal,
  onBatchDone?: (completedBatches: number, totalBatches: number, completedSentences: number) => void
): Promise<TranslateResult> {
  const srcCode = getLanguageMeta(req.sourceLang).googleCode;
  const tgtLang: Exclude<LanguageCode, 'auto'> = req.targetLang === 'auto' ? 'zh-Hans' : req.targetLang;
  const tgtCode = getLanguageMeta(tgtLang).googleCode;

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
    const res = await fetchGoogleSingle(combined, srcCode, tgtCode, signal);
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

    const mid = Math.floor(srcList.length / 2);
    const leftOk = await translateRecursive(srcList.slice(0, mid), startOffset);
    if (!leftOk) return false;
    return translateRecursive(srcList.slice(mid), startOffset + mid);
  };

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

  const canceled = Boolean(signal?.aborted && completedBatches < batches.length);
  if (canceled) {
    for (let i = 0; i < req.texts.length; i++) {
      if (!items[i]) {
        items[i] = { text: req.texts[i], translatedText: '' };
      }
    }
  }

  return {
    engineUsed: 'google',
    items,
    canceled,
  };
}
