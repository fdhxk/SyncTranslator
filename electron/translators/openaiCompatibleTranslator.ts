import type { CustomApiConfig, TranslationBatchItem } from '../../src/types/alignment';
import { getLanguageMeta } from '../../src/core/languages';
import {
  formatHttpErrorMessage,
  formatNumberedBatch,
  parseNumberedBatchOutput,
  resolveOpenAIEndpoints,
} from '../../src/core/openaiCompat';
import type { TranslateRequest, TranslateResult } from './types';

interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
  error?: {
    message?: string;
  };
}

interface ModelsListResponse {
  data?: Array<{
    id?: string;
  }>;
  error?: {
    message?: string;
  };
}

export interface CustomApiTestResult {
  ok: boolean;
  latencyMs?: number;
  sampleTranslation?: string;
  error?: string;
}

export interface CustomApiModelsResult {
  ok: boolean;
  models: string[];
  error?: string;
}

function buildTranslationSystemPrompt(
  req: TranslateRequest,
  customPrompt?: string
): string {
  const targetCode = req.targetLang === 'auto' ? 'zh-Hans' : req.targetLang;
  const targetLabel = getLanguageMeta(targetCode).label;
  const sourceLabel =
    req.sourceLang === 'auto' ? '自动识别的源语言' : getLanguageMeta(req.sourceLang).label;

  const base =
    customPrompt && customPrompt.trim()
      ? customPrompt.trim()
      : `You are a professional translator. Translate the user text from ${sourceLabel} into ${targetLabel}. Preserve meaning, tone, and terminology accurately. Do not add explanations or commentary.`;

  return `${base}\nWhen the user provides multiple numbered lines like [1] ..., [2] ..., output the exact same number of lines using the exact same [1] ..., [2] ... prefixes and nothing else.`;
}

async function callChatCompletion(
  chatUrl: string,
  apiKey: string,
  model: string,
  systemPrompt: string,
  userContent: string,
  signal?: AbortSignal
): Promise<string> {
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    if (signal?.aborted) {
      throw new Error('ABORTED');
    }

    try {
      const timeoutSignal = AbortSignal.timeout(30_000);
      const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

      const res = await fetch(chatUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userContent },
          ],
        }),
        signal: combinedSignal,
      });

      if (res.status === 429 || res.status >= 500) {
        const bodyText = await res.text().catch(() => '');
        lastError = new Error(formatHttpErrorMessage(res.status, bodyText));
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 600 * Math.pow(2, attempt)));
        }
        continue;
      }

      if (!res.ok) {
        const bodyText = await res.text().catch(() => '');
        throw new Error(formatHttpErrorMessage(res.status, bodyText));
      }

      const data = (await res.json()) as ChatCompletionResponse;
      const content = data.choices?.[0]?.message?.content?.trim();
      if (!content) {
        const apiErr = data.error?.message;
        throw new Error(apiErr ? `API 返回错误：${apiErr}` : 'API 返回内容为空');
      }

      return content;
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.message === 'ABORTED')) {
        throw new Error('ABORTED');
      }
      lastError = err instanceof Error ? err : new Error(String(err));
      // Retry transient network/timeout errors only
      if (attempt < 2 && !(err instanceof Error && err.message.startsWith('API '))) {
        await new Promise((r) => setTimeout(r, 600 * Math.pow(2, attempt)));
        continue;
      }
      throw lastError;
    }
  }

  throw lastError ?? new Error('自定义 API 请求失败');
}

export async function translateWithCustomApi(
  req: TranslateRequest,
  apiConfig: CustomApiConfig,
  signal?: AbortSignal,
  onBatchDone?: (completedBatches: number, totalBatches: number, completedSentences: number) => void
): Promise<TranslateResult> {
  const baseUrl = apiConfig.baseUrl?.trim();
  const apiKey = apiConfig.apiKey?.trim();
  const model = apiConfig.model?.trim();

  if (!baseUrl) {
    throw new Error('请先在设置中填写自定义 API 的 Base URL');
  }
  if (!apiKey) {
    throw new Error('请先在设置中填写自定义 API 的 API Key');
  }
  if (!model) {
    throw new Error('请先在设置中填写自定义 API 的模型名称');
  }

  const { chatUrl } = resolveOpenAIEndpoints(baseUrl);
  const systemPrompt = buildTranslationSystemPrompt(req, apiConfig.systemPrompt);

  // Conservative batch size for LLM token limits and high 1-to-1 line fidelity
  const sentencesPerBatch = 8;
  const batches: Array<{ startIndex: number; texts: string[] }> = [];
  for (let i = 0; i < req.texts.length; i += sentencesPerBatch) {
    const slice = req.texts.slice(i, i + sentencesPerBatch).filter((t) => t.trim().length > 0);
    if (slice.length > 0) {
      batches.push({ startIndex: i, texts: slice });
    }
  }

  const items: TranslationBatchItem[] = new Array(req.texts.length);
  let completedBatches = 0;
  let completedSentences = 0;

  const translateRecursive = async (
    srcList: string[],
    startOffset: number
  ): Promise<boolean> => {
    if (signal?.aborted) return false;
    if (srcList.length === 0) return true;

    const formattedUser = formatNumberedBatch(srcList);
    const output = await callChatCompletion(
      chatUrl,
      apiKey,
      model,
      systemPrompt,
      formattedUser,
      signal
    );

    if (srcList.length === 1) {
      items[startOffset] = {
        text: req.texts[startOffset],
        translatedText: output,
      };
      return true;
    }

    const parsed = parseNumberedBatchOutput(output, srcList.length);
    if (parsed) {
      for (let i = 0; i < srcList.length; i++) {
        items[startOffset + i] = {
          text: req.texts[startOffset + i],
          translatedText: parsed[i],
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
    engineUsed: 'customApi',
    items,
    canceled,
  };
}

export async function testCustomApiConnection(
  apiConfig: CustomApiConfig,
  sourceLang: TranslateRequest['sourceLang'],
  targetLang: TranslateRequest['targetLang']
): Promise<CustomApiTestResult> {
  const baseUrl = apiConfig.baseUrl?.trim();
  const apiKey = apiConfig.apiKey?.trim();
  const model = apiConfig.model?.trim();

  if (!baseUrl) return { ok: false, error: '请填写 Base URL' };
  if (!apiKey) return { ok: false, error: '请填写 API Key' };
  if (!model) return { ok: false, error: '请填写模型名称' };

  const started = Date.now();
  try {
    const { chatUrl } = resolveOpenAIEndpoints(baseUrl);
    const req: TranslateRequest = {
      texts: ['Hello.'],
      sourceLang,
      targetLang,
      engine: 'customApi',
    };
    const systemPrompt = buildTranslationSystemPrompt(req, apiConfig.systemPrompt);
    const sampleTranslation = await callChatCompletion(
      chatUrl,
      apiKey,
      model,
      systemPrompt,
      'Hello.',
      AbortSignal.timeout(15_000)
    );
    return {
      ok: true,
      latencyMs: Date.now() - started,
      sampleTranslation,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function fetchCustomApiModels(
  baseUrl: string,
  apiKey: string
): Promise<CustomApiModelsResult> {
  if (!baseUrl.trim()) {
    return { ok: false, models: [], error: '请先填写 Base URL' };
  }
  if (!apiKey.trim()) {
    return { ok: false, models: [], error: '请先填写 API Key' };
  }

  try {
    const { modelsUrl } = resolveOpenAIEndpoints(baseUrl);
    const res = await fetch(modelsUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`,
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      const bodyText = await res.text().catch(() => '');
      return { ok: false, models: [], error: formatHttpErrorMessage(res.status, bodyText) };
    }

    const data = (await res.json()) as ModelsListResponse;
    const models = (data.data ?? [])
      .map((item) => item.id)
      .filter((id): id is string => Boolean(id))
      .sort((a, b) => a.localeCompare(b));

    return { ok: true, models };
  } catch (err) {
    return {
      ok: false,
      models: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
