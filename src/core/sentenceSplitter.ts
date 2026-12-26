export interface RawSentenceChunk {
  text: string;
  leadingSpace: string;
  trailingSpace: string;
}

export interface DocumentBlock {
  raw: string;
  isCodeBlock: boolean;
}

const ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'sr',
  'jr',
  'st',
  'vs',
  'etc',
  'eg',
  'ie',
  'e.g',
  'i.e',
  'fig',
  'no',
  'vol',
  'inc',
  'ltd',
  'corp',
  'co',
  'dept',
  'est',
  'approx',
  'min',
  'max',
  'jan',
  'feb',
  'mar',
  'apr',
  'jun',
  'jul',
  'aug',
  'sep',
  'sept',
  'oct',
  'nov',
  'dec',
  'u.s',
  'u.k',
  'u.n',
  'ph.d',
  'a.m',
  'p.m',
]);

const CLOSING_PUNCT = new Set(['"', "'", '”', '’', '」', '』', '》', '）', ')', ']', '】', '〉']);
const CJK_TERMINATORS = new Set(['。', '！', '？', '；', '…']);
const LATIN_TERMINATORS = new Set(['.', '!', '?', ';']);

export function splitParagraphs(rawText: string): string[] {
  return rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

// Split Markdown into prose blocks and fenced code blocks
export function splitDocumentBlocks(rawText: string): DocumentBlock[] {
  const normalized = rawText.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const blocks: DocumentBlock[] = [];

  let proseBuffer: string[] = [];
  let proseLen = 0;
  let inFence = false;
  let fenceChar = '';
  let fenceBuffer: string[] = [];

  const flushProse = () => {
    if (proseBuffer.length === 0) return;
    const joined = proseBuffer.join('\n').trim();
    proseBuffer = [];
    proseLen = 0;
    if (!joined) return;

    // Split multi-line non-blank sections into readable paragraph blocks when long
    if (joined.includes('\n') && joined.length > 480) {
      let chunk: string[] = [];
      let chunkLen = 0;
      for (const line of joined.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const isHeading = /^#{1,6}\s/.test(trimmed);
        const isListItem = /^([-*+]|\d+\.)\s/.test(trimmed);
        if (chunk.length > 0 && (isHeading || chunkLen + trimmed.length > 520)) {
          blocks.push({ raw: chunk.join('\n'), isCodeBlock: false });
          chunk = [];
          chunkLen = 0;
        }
        chunk.push(line);
        chunkLen += trimmed.length;
        // Keep compact adjacent list items grouped up to 520 chars
        void isListItem;
      }
      if (chunk.length > 0) {
        blocks.push({ raw: chunk.join('\n'), isCodeBlock: false });
      }
    } else {
      blocks.push({ raw: joined, isCodeBlock: false });
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!inFence) {
      const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
      if (fenceMatch) {
        flushProse();
        inFence = true;
        fenceChar = fenceMatch[1][0];
        fenceBuffer = [line];
        continue;
      }

      if (trimmed === '') {
        flushProse();
      } else {
        proseBuffer.push(line);
        proseLen += trimmed.length;
        // Avoid accumulating giant unseparated blocks
        if (proseLen > 900) {
          flushProse();
        }
      }
    } else {
      fenceBuffer.push(line);
      const closeMatch = trimmed.match(/^(`{3,}|~{3,})\s*$/);
      if (closeMatch && closeMatch[1][0] === fenceChar) {
        blocks.push({ raw: fenceBuffer.join('\n'), isCodeBlock: true });
        fenceBuffer = [];
        inFence = false;
        fenceChar = '';
      }
    }
  }

  // Handle unclosed fence gracefully
  if (fenceBuffer.length > 0) {
    blocks.push({ raw: fenceBuffer.join('\n'), isCodeBlock: true });
  }
  flushProse();

  return blocks;
}

function isDecimalOrVersionOrUrl(text: string, dotIndex: number): boolean {
  const prev = text[dotIndex - 1] ?? '';
  const next = text[dotIndex + 1] ?? '';
  if (/\d/.test(prev) && /\d/.test(next)) return true;
  if (/[A-Za-z0-9]/.test(prev) && /[A-Za-z0-9]/.test(next)) return true;
  return false;
}

function isAbbreviationAt(text: string, dotIndex: number): boolean {
  let start = dotIndex - 1;
  while (start >= 0 && /[A-Za-z.]/.test(text[start])) {
    start--;
  }
  const token = text.slice(start + 1, dotIndex).toLowerCase();
  if (!token) return false;
  if (ABBREVIATIONS.has(token)) return true;
  if (token.length === 1 && /[a-z]/.test(token)) {
    const beforeToken = text[start] ?? '';
    if (beforeToken === '' || /\s/.test(beforeToken)) {
      const nextNonSpace = text.slice(dotIndex + 1).match(/^\s*([A-Za-z])/);
      if (nextNonSpace && /[A-Z]/.test(nextNonSpace[1])) {
        return true;
      }
    }
  }
  return false;
}

function isListNumberPrefix(text: string, dotIndex: number): boolean {
  let start = dotIndex - 1;
  while (start >= 0 && /\d/.test(text[start])) {
    start--;
  }
  if (start === dotIndex - 1) return false;
  const before = text[start] ?? '';
  const next = text[dotIndex + 1] ?? '';
  return (before === '' || /\s/.test(before)) && next === ' ';
}

export function splitSentences(paragraph: string): RawSentenceChunk[] {
  const trimmed = paragraph.trim();
  if (!trimmed) return [];

  const results: RawSentenceChunk[] = [];
  let i = 0;

  while (i < trimmed.length && /\s/.test(trimmed[i])) {
    i++;
  }

  let sentStart = i;
  let leadingSpace = '';

  while (i < trimmed.length) {
    const ch = trimmed[i];
    const isCJK = CJK_TERMINATORS.has(ch);
    const isLatin = LATIN_TERMINATORS.has(ch);

    if (isCJK || isLatin) {
      if (ch === '.') {
        while (i + 1 < trimmed.length && trimmed[i + 1] === '.') {
          i++;
        }
      }

      const punctEnd = i;
      const lastPunct = trimmed[punctEnd];

      let shouldSplit = true;
      if (lastPunct === '.') {
        if (isDecimalOrVersionOrUrl(trimmed, punctEnd)) {
          shouldSplit = false;
        } else if (isAbbreviationAt(trimmed, punctEnd)) {
          shouldSplit = false;
        } else if (isListNumberPrefix(trimmed, punctEnd)) {
          shouldSplit = false;
        }
      }

      if (shouldSplit) {
        while (
          i + 1 < trimmed.length &&
          (CJK_TERMINATORS.has(trimmed[i + 1]) || LATIN_TERMINATORS.has(trimmed[i + 1]))
        ) {
          i++;
        }
        while (i + 1 < trimmed.length && CLOSING_PUNCT.has(trimmed[i + 1])) {
          i++;
        }

        const rawSent = trimmed.slice(sentStart, i + 1);
        const text = rawSent.trimEnd();
        const trailing = rawSent.slice(text.length);

        const nextChar = trimmed[i + 1] ?? '';
        const followedByBoundary =
          nextChar === '' ||
          /\s/.test(nextChar) ||
          isCJK ||
          /[\u4e00-\u9fff\u3040-\u30ff]/.test(nextChar);

        if (followedByBoundary) {
          results.push({
            text,
            leadingSpace,
            trailingSpace: trailing,
          });

          let nextIdx = i + 1;
          while (nextIdx < trimmed.length && /\s/.test(trimmed[nextIdx])) {
            nextIdx++;
          }

          if (nextIdx >= trimmed.length) {
            if (trailing && results.length > 0) {
              results[results.length - 1].trailingSpace = trailing;
            }
            sentStart = trimmed.length;
            break;
          }

          leadingSpace = trimmed.slice(i + 1, nextIdx);
          sentStart = nextIdx;
          i = nextIdx;
          continue;
        }
      }
    }

    i++;
  }

  if (sentStart < trimmed.length) {
    const remainder = trimmed.slice(sentStart);
    const text = remainder.trimEnd();
    const trailingSpace = remainder.slice(text.length);
    if (text) {
      results.push({
        text,
        leadingSpace,
        trailingSpace,
      });
    }
  }

  return results;
}

export function joinSentences(
  sentences: Array<{ leadingSpace: string; text: string; trailingSpace: string }>
): string {
  return sentences.map((s) => `${s.leadingSpace}${s.text}${s.trailingSpace}`).join('');
}
