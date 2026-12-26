// Resolve base URL variants (/v1, bare host, full chat path) into endpoints
export function resolveOpenAIEndpoints(rawBaseUrl: string): {
  chatUrl: string;
  modelsUrl: string;
} {
  const trimmed = rawBaseUrl.trim();
  if (!trimmed) {
    throw new Error('请填写 API 的 Base URL');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Base URL 格式无效，请填写完整的 http:// 或 https:// 地址');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Base URL 仅支持 http 或 https 协议');
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  const hasVersionSuffix = /\/v\d+[a-z0-9-]*$/i.test(cleanPath);

  let chatPath: string;
  let modelsPath: string;

  if (/\/chat\/completions$/i.test(cleanPath)) {
    chatPath = cleanPath;
    modelsPath = cleanPath.replace(/\/chat\/completions$/i, '/models');
  } else if (/\/models$/i.test(cleanPath)) {
    modelsPath = cleanPath;
    chatPath = cleanPath.replace(/\/models$/i, '/chat/completions');
  } else if (cleanPath === '' || !hasVersionSuffix) {
    chatPath = `${cleanPath}/v1/chat/completions`;
    modelsPath = `${cleanPath}/v1/models`;
  } else {
    chatPath = `${cleanPath}/chat/completions`;
    modelsPath = `${cleanPath}/models`;
  }

  const chatUrlObj = new URL(parsed.toString());
  chatUrlObj.pathname = chatPath;

  const modelsUrlObj = new URL(parsed.toString());
  modelsUrlObj.pathname = modelsPath;
  modelsUrlObj.search = '';

  return {
    chatUrl: chatUrlObj.toString(),
    modelsUrl: modelsUrlObj.toString(),
  };
}

/**
 * Format an array of sentences into numbered lines `[1] ...` for reliable 1-to-1 LLM batch translation.
 */
export function formatNumberedBatch(sentences: string[]): string {
  if (sentences.length === 1) {
    return sentences[0];
  }
  return sentences.map((s, idx) => `[${idx + 1}] ${s}`).join('\n');
}

/**
 * Parse a numbered LLM batch response back into exact `expectedCount` sentences.
 * Falls back to plain line splitting when the model omits bracket prefixes.
 */
export function parseNumberedBatchOutput(output: string, expectedCount: number): string[] | null {
  if (expectedCount <= 0) return [];
  const cleaned = output.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return null;

  if (expectedCount === 1) {
    const stripped = cleaned.replace(/^(?:\[\d+\]|【\d+】)\s*/, '').trim();
    return [stripped || cleaned];
  }

  // Match lines beginning with [1], [2], ... or 【1】, 【2】, ...
  const markerRegex = /(?:^|\n)\s*(?:\[(\d+)\]|【(\d+)】)\s*/g;
  const matches: Array<{ num: number; contentStart: number; markerStart: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = markerRegex.exec(cleaned)) !== null) {
    const num = Number(m[1] ?? m[2]);
    matches.push({
      num,
      markerStart: m.index,
      contentStart: m.index + m[0].length,
    });
  }

  if (matches.length === expectedCount) {
    const ordered: string[] = [];
    for (let i = 0; i < matches.length; i++) {
      const cur = matches[i];
      if (cur.num !== i + 1) break;
      const nextStart = i + 1 < matches.length ? matches[i + 1].markerStart : cleaned.length;
      const content = cleaned.slice(cur.contentStart, nextStart).trim();
      if (!content) return null;
      ordered.push(content);
    }
    if (ordered.length === expectedCount) {
      return ordered;
    }
  }

  // Fallback: plain newline split with exact count
  const plainLines = cleaned
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => line.replace(/^(?:\[\d+\]|【\d+】)\s*/, '').trim());

  if (plainLines.length === expectedCount && plainLines.every((l) => l.length > 0)) {
    return plainLines;
  }

  return null;
}

export function formatHttpErrorMessage(status: number, detail?: string): string {
  const suffix = detail ? `（${detail.slice(0, 120)}）` : '';
  if (status === 401 || status === 403) {
    return `API 鉴权失败（HTTP ${status}），请检查 API Key 是否有效${suffix}`;
  }
  if (status === 404) {
    return `API 地址或模型不存在（HTTP 404），请检查 Base URL 和模型名称${suffix}`;
  }
  if (status === 429) {
    return `请求频率或额度受限（HTTP 429），请稍后重试${suffix}`;
  }
  if (status >= 500) {
    return `API 服务端异常（HTTP ${status}）${suffix}`;
  }
  return `API 请求失败（HTTP ${status}）${suffix}`;
}
