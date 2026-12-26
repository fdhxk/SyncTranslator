import type { AlignmentSpan, LanguageCode } from '../types/alignment';
import { detectTextLanguage, getLanguageMeta, isCJKLang } from './languages';

interface Token {
  text: string;
  start: number;
  end: number;
  isPunct: boolean;
}

let spanCounter = 0;
export function nextSpanId(): string {
  spanCounter += 1;
  return `sp_${spanCounter}`;
}

// Parse alignment projection strings like "0:2-0:1 2:4-2:6+7:11"
export function parseMicrosoftAlignment(
  proj: string,
  srcText: string,
  tgtText: string
): AlignmentSpan[] {
  if (!proj || !proj.trim() || !srcText || !tgtText) {
    return [];
  }

  const rawSpans: Array<{ srcStart: number; srcEnd: number; tgtStart: number; tgtEnd: number }> = [];
  const entries = proj.trim().split(/\s+/);

  for (const entry of entries) {
    const dashIdx = entry.indexOf('-');
    if (dashIdx <= 0) continue;

    const srcPart = entry.slice(0, dashIdx);
    const tgtPart = entry.slice(dashIdx + 1);

    const [sStartStr, sEndStr] = srcPart.split(':');
    const sStart = Number(sStartStr);
    const sEnd = Number(sEndStr);
    if (
      !Number.isFinite(sStart) ||
      !Number.isFinite(sEnd) ||
      sStart < 0 ||
      sEnd <= sStart ||
      sEnd > srcText.length
    ) {
      continue;
    }

    const tgtRanges = tgtPart.split('+');
    let tMin = Infinity;
    let tMax = -Infinity;
    for (const range of tgtRanges) {
      const [tStartStr, tEndStr] = range.split(':');
      const tStart = Number(tStartStr);
      const tEnd = Number(tEndStr);
      if (
        Number.isFinite(tStart) &&
        Number.isFinite(tEnd) &&
        tStart >= 0 &&
        tEnd > tStart &&
        tEnd <= tgtText.length
      ) {
        tMin = Math.min(tMin, tStart);
        tMax = Math.max(tMax, tEnd);
      }
    }

    if (tMin < tMax) {
      rawSpans.push({ srcStart: sStart, srcEnd: sEnd, tgtStart: tMin, tgtEnd: tMax });
    }
  }

  if (rawSpans.length === 0) return [];

  // Sort by srcStart, then tgtStart
  rawSpans.sort((a, b) => a.srcStart - b.srcStart || a.tgtStart - b.tgtStart);

  // Group spans that map to overlapping/identical target spans, or contiguous tiny pieces of the same word
  const grouped: Array<{ srcStart: number; srcEnd: number; tgtStart: number; tgtEnd: number }> = [];
  for (const sp of rawSpans) {
    const prev = grouped[grouped.length - 1];
    if (prev) {
      const tgtOverlaps = sp.tgtStart < prev.tgtEnd && sp.tgtEnd > prev.tgtStart;
      const srcGap = srcText.slice(prev.srcEnd, sp.srcStart);
      const srcAdjacentOrSpaceGap =
        sp.srcStart >= prev.srcStart && (sp.srcStart <= prev.srcEnd || /^\s+$/.test(srcGap));
      const tgtAdjacent = sp.tgtStart <= prev.tgtEnd + 1 && sp.tgtStart >= prev.tgtStart;
      // Merge if target spans strictly overlap and source spans are adjacent (no unmapped content char between)
      if (tgtOverlaps && srcAdjacentOrSpaceGap) {
        prev.srcStart = Math.min(prev.srcStart, sp.srcStart);
        prev.srcEnd = Math.max(prev.srcEnd, sp.srcEnd);
        prev.tgtStart = Math.min(prev.tgtStart, sp.tgtStart);
        prev.tgtEnd = Math.max(prev.tgtEnd, sp.tgtEnd);
        continue;
      }
      // Merge if same source word split into adjacent target tokens
      if (sp.srcStart === prev.srcStart && sp.srcEnd === prev.srcEnd && tgtAdjacent) {
        prev.tgtEnd = Math.max(prev.tgtEnd, sp.tgtEnd);
        continue;
      }
      // Attach punctuation immediately adjacent on both sides to previous span
      const srcSlice = srcText.slice(sp.srcStart, sp.srcEnd);
      if (
        sp.srcStart <= prev.srcEnd &&
        sp.srcStart >= prev.srcStart &&
        tgtAdjacent &&
        /^[\s.,!?;:'"()\[\]{}，。！？；：、""''（）【】]+$/.test(srcSlice)
      ) {
        prev.srcEnd = Math.max(prev.srcEnd, sp.srcEnd);
        prev.tgtEnd = Math.max(prev.tgtEnd, sp.tgtEnd);
        continue;
      }
    }
    grouped.push({ ...sp });
  }

  // Expand each span slightly to include trailing space on target if both sides end cleanly,
  // so deleting a selected word cleans up its paired source cleanly without leaving stray spaces
  return grouped.map((g) => ({
    id: nextSpanId(),
    srcStart: g.srcStart,
    srcEnd: g.srcEnd,
    tgtStart: g.tgtStart,
    tgtEnd: g.tgtEnd,
    confidence: 0.96,
    source: 'native',
  }));
}

const PUNCT_REGEX = /^[\s.,!?;:'"()\[\]{}\-–—/\\，。！？；：、“”‘’（）【】《》、…·「」『』]+$/;

const BILINGUAL_ANCHORS: Array<[string, string[]]> = [
  ['和', ['and', 'with', 'et', 'und', 'y', 'と', 'や']],
  ['与', ['and', 'with', 'と']],
  ['或', ['or', 'ou', 'oder', 'o', 'か']],
  ['或者', ['or']],
  ['但是', ['but', 'however', 'mais', 'aber', 'でも', 'しかし']],
  ['但', ['but', 'however']],
  ['因为', ['because', 'since', 'parce']],
  ['所以', ['so', 'therefore']],
  ['如果', ['if', 'when', 'si', 'wenn', 'もし']],
  ['在', ['in', 'at', 'on', 'dans', 'in', 'に', 'で']],
  ['的', ['of', 'the', 'の']],
  ['去', ['to', 'go', 'went', 'visit', 'visited', 'へ', 'に']],
  ['到', ['to', 'into', 'arrive']],
  ['从', ['from', 'since', 'から']],
  ['今天', ['today', 'aujourd', 'heute', 'hoy', '今日']],
  ['明天', ['tomorrow', 'demain', 'morgen', '明日']],
  ['昨天', ['yesterday', 'hier', 'gestern', '昨日']],
  ['非常', ['very', 'extremely', 'really', 'truly', 'très', 'sehr', 'とても']],
  ['很', ['very', 'quite', 'really']],
  ['感觉', ['feel', 'felt', 'feeling']],
  ['震撼', ['amazing', 'stunning', 'impressive', 'breathtaking', 'shocked']],
  ['北京', ['beijing', 'peking']],
  ['上海', ['shanghai']],
  ['故宫', ['forbidden', 'palace']],
  ['长城', ['great', 'wall']],
  ['中国', ['china', 'chinese']],
  ['日本', ['japan', 'japanese']],
  ['东京', ['tokyo']],
  ['人工智能', ['artificial', 'intelligence', 'ai']],
  ['翻译', ['translate', 'translation', 'translator']],
  ['工具', ['tool', 'app', 'application', 'utility']],
  ['世界', ['world']],
  ['我', ['i', 'me', 'my', 'je', 'ich', '私']],
  ['我们', ['we', 'us', 'our', 'nous', 'wir', '私たち']],
  ['你', ['you', 'your', 'tu', 'du', 'あなた']],
  ['不', ['not', 'no', 'never', 'ne', 'nicht', 'ない']],
  ['没有', ['no', 'not', 'without', 'none']],
  ['喜欢', ['like', 'love', 'enjoy', '好き']],
  ['使用', ['use', 'using', 'used']],
  ['可以', ['can', 'could', 'may', 'might']],
  ['将', ['will', 'shall']],
  ['已经', ['already', 'has', 'have', 'had']],
  ['正在', ['is', 'are', 'am', 'ing']],
  ['一个', ['a', 'an', 'one']],
  ['这个', ['this', 'the', 'この']],
  ['那个', ['that', 'その']],
];

function buildLexiconScore(srcWord: string, tgtWord: string): number {
  const s = srcWord.toLowerCase();
  const t = tgtWord.toLowerCase();
  if (s === t) return 5.0;

  // Numeric match (including normalized digits)
  const sNum = s.replace(/[^\d.]/g, '');
  const tNum = t.replace(/[^\d.]/g, '');
  if (sNum && tNum && sNum === tNum && /\d/.test(s) && /\d/.test(t)) {
    return 5.0;
  }

  // Punctuation equivalence
  if (PUNCT_REGEX.test(s) && PUNCT_REGEX.test(t)) {
    if (
      (/[，、,]/.test(s) && /[,，、]/.test(t)) ||
      (/[。.]/.test(s) && /[.。]/.test(t)) ||
      (/[？?]/.test(s) && /[?？]/.test(t)) ||
      (/[！!]/.test(s) && /[!！]/.test(t))
    ) {
      return 2.0;
    }
  }

  // Bilingual anchor lookup (bidirectional)
  for (const [key, vals] of BILINGUAL_ANCHORS) {
    if ((s === key && vals.includes(t)) || (t === key && vals.includes(s))) {
      return 2.8;
    }
  }

  // Cognate / shared prefix similarity for Latin/Cyrillic scripts (e.g. important / importante, technology / technologie)
  if (s.length >= 4 && t.length >= 4 && /^[a-zà-ÿ]+$/i.test(s) && /^[a-zà-ÿ]+$/i.test(t)) {
    let sharedPrefix = 0;
    const minLen = Math.min(s.length, t.length);
    while (sharedPrefix < minLen && s[sharedPrefix] === t[sharedPrefix]) {
      sharedPrefix++;
    }
    if (sharedPrefix >= 4) {
      return 3.5;
    }
    if (s.includes(t) || t.includes(s)) {
      return 3.2;
    }
  }

  return 0;
}

export function tokenizeText(text: string, bcp47: string): Token[] {
  if (!text) return [];
  const tokens: Token[] = [];

  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter(bcp47, { granularity: 'word' });
    for (const seg of segmenter.segment(text)) {
      const slice = seg.segment;
      if (!slice.trim()) continue;
      const start = seg.index;
      const end = start + slice.length;
      tokens.push({
        text: slice,
        start,
        end,
        isPunct: PUNCT_REGEX.test(slice),
      });
    }
    return tokens;
  }

  // Fallback regex tokenizer if Intl.Segmenter is unavailable
  const regex = /[\u4e00-\u9fff\u3040-\u30ff]|[A-Za-z0-9À-ÿА-я]+|[^\s\w\u4e00-\u9fff]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const slice = match[0];
    tokens.push({
      text: slice,
      start: match.index,
      end: match.index + slice.length,
      isPunct: PUNCT_REGEX.test(slice),
    });
  }
  return tokens;
}

interface AlignBlock {
  srcIndices: number[];
  tgtIndices: number[];
}

/**
 * Monotonic DP aligner combining anchor matching and Gale-Church length balance.
 * Works across CJK, Latin, Cyrillic, and mixed-language sentences.
 */
export function buildHeuristicAlignment(
  srcText: string,
  tgtText: string,
  srcLang: LanguageCode,
  tgtLang: LanguageCode
): AlignmentSpan[] {
  if (!srcText.trim() || !tgtText.trim()) return [];

  const resolvedSrcLang = srcLang === 'auto' ? detectTextLanguage(srcText) : srcLang;
  const srcBcp47 = getLanguageMeta(resolvedSrcLang).bcp47;
  const tgtBcp47 = getLanguageMeta(tgtLang).bcp47;

  const srcTokens = tokenizeText(srcText, srcBcp47);
  const tgtTokens = tokenizeText(tgtText, tgtBcp47);
  const m = srcTokens.length;
  const n = tgtTokens.length;
  if (m === 0 || n === 0) return [];

  // Fast O(m+n) proportional fallback for pathological giant unbroken sentences (e.g. minified JSON)
  if (m * n > 120_000) {
    const spans: AlignmentSpan[] = [];
    const chunks = Math.min(m, n, 40);
    for (let c = 0; c < chunks; c++) {
      const sIdx = Math.floor((c * m) / chunks);
      const sNext = Math.max(sIdx + 1, Math.floor(((c + 1) * m) / chunks));
      const tIdx = Math.floor((c * n) / chunks);
      const tNext = Math.max(tIdx + 1, Math.floor(((c + 1) * n) / chunks));
      spans.push({
        id: nextSpanId(),
        srcStart: srcTokens[sIdx].start,
        srcEnd: srcTokens[sNext - 1].end,
        tgtStart: tgtTokens[tIdx].start,
        tgtEnd: tgtTokens[tNext - 1].end,
        confidence: 0.5,
        source: 'heuristic',
      });
    }
    return spans;
  }

  // Prefix sums of effective character lengths for Gale-Church delta scoring
  const srcCharLen = srcTokens.map((t) => (isCJKLang(resolvedSrcLang) ? t.text.length * 2.2 : t.text.length));
  const tgtCharLen = tgtTokens.map((t) => (isCJKLang(tgtLang) ? t.text.length * 2.2 : t.text.length));

  const srcPref = new Array<number>(m + 1).fill(0);
  for (let i = 0; i < m; i++) srcPref[i + 1] = srcPref[i] + srcCharLen[i] + 1;
  const tgtPref = new Array<number>(n + 1).fill(0);
  for (let i = 0; i < n; i++) tgtPref[i + 1] = tgtPref[i] + tgtCharLen[i] + 1;

  const totalSrcLen = Math.max(1, srcPref[m]);
  const totalTgtLen = Math.max(1, tgtPref[n]);
  const ratio = totalTgtLen / totalSrcLen;

  // Allowed monotonic transitions: [di, dj, splitPenalty]
  const steps: Array<[number, number, number]> = [
    [1, 1, 0.0],
    [1, 2, 0.25],
    [2, 1, 0.25],
    [1, 3, 0.65],
    [3, 1, 0.65],
    [2, 2, 0.55],
    [2, 3, 0.85],
    [3, 2, 0.85],
    [1, 0, 0.9],
    [0, 1, 0.9],
  ];

  const NEG_INF = -1e9;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(NEG_INF));
  const back: Array<Array<[number, number] | null>> = Array.from({ length: m + 1 }, () =>
    new Array<[number, number] | null>(n + 1).fill(null)
  );
  dp[0][0] = 0;

  for (let i = 0; i <= m; i++) {
    for (let j = 0; j <= n; j++) {
      const cur = dp[i][j];
      if (cur <= NEG_INF / 2) continue;

      for (const [di, dj, basePenalty] of steps) {
        const ni = i + di;
        const nj = j + dj;
        if (ni > m || nj > n) continue;

        let score = -basePenalty;

        if (di > 0 && dj > 0) {
          // Length balance score (Gale-Church style)
          const sLen = srcPref[ni] - srcPref[i];
          const expectedTgtLen = sLen * ratio;
          const actualTgtLen = tgtPref[nj] - tgtPref[j];
          const lenDiff = Math.abs(actualTgtLen - expectedTgtLen) / Math.max(expectedTgtLen, actualTgtLen, 1);
          score += 1.2 - lenDiff * 2.2;

          // Lexical / anchor bonus
          let bestAnchor = 0;
          let sumAnchor = 0;
          for (let si = i; si < ni; si++) {
            for (let tj = j; tj < nj; tj++) {
              const a = buildLexiconScore(srcTokens[si].text, tgtTokens[tj].text);
              if (a > bestAnchor) bestAnchor = a;
              sumAnchor += a;
            }
          }
          score += bestAnchor * 1.15 + Math.min(sumAnchor - bestAnchor, 4) * 0.4;

          // Positional proximity bonus
          const sPos = (i + ni) / (2 * m);
          const tPos = (j + nj) / (2 * n);
          score -= Math.abs(sPos - tPos) * 1.4;
        } else {
          // Unaligned token penalty (prefer aligning unless strongly mismatched)
          score -= 0.4;
        }

        const candidate = cur + score;
        if (candidate > dp[ni][nj]) {
          dp[ni][nj] = candidate;
          back[ni][nj] = [i, j];
        }
      }
    }
  }

  // Reconstruct path
  const blocks: AlignBlock[] = [];
  let ci = m;
  let cj = n;
  while (ci > 0 || cj > 0) {
    const prev = back[ci][cj];
    if (!prev) break;
    const [pi, pj] = prev;
    const srcIndices: number[] = [];
    const tgtIndices: number[] = [];
    for (let si = pi; si < ci; si++) srcIndices.push(si);
    for (let tj = pj; tj < cj; tj++) tgtIndices.push(tj);
    blocks.push({ srcIndices, tgtIndices });
    ci = pi;
    cj = pj;
  }
  blocks.reverse();

  // Merge consecutive blocks when they have no strong anchor separating them,
  // producing natural phrase-sized alignment chunks (2-4 tokens) for smooth selection & deletion.
  const hasStrongAnchor = (block: AlignBlock): boolean => {
    for (const si of block.srcIndices) {
      for (const tj of block.tgtIndices) {
        if (buildLexiconScore(srcTokens[si].text, tgtTokens[tj].text) >= 2.0) {
          return true;
        }
      }
    }
    return false;
  };

  const merged: AlignBlock[] = [];
  for (const block of blocks) {
    const prev = merged[merged.length - 1];
    const isTiny =
      block.srcIndices.length === 0 ||
      block.tgtIndices.length === 0 ||
      (block.srcIndices.length === 1 && block.tgtIndices.length === 1 && !hasStrongAnchor(block));

    if (prev && isTiny && prev.srcIndices.length + prev.tgtIndices.length < 5) {
      prev.srcIndices.push(...block.srcIndices);
      prev.tgtIndices.push(...block.tgtIndices);
    } else if (prev && prev.srcIndices.length > 0 && prev.tgtIndices.length > 0 && !hasStrongAnchor(prev) && !hasStrongAnchor(block)) {
      prev.srcIndices.push(...block.srcIndices);
      prev.tgtIndices.push(...block.tgtIndices);
    } else {
      merged.push({
        srcIndices: [...block.srcIndices],
        tgtIndices: [...block.tgtIndices],
      });
    }
  }

  // Convert token blocks to character offset AlignmentSpans
  const spans: AlignmentSpan[] = [];
  for (const block of merged) {
    if (block.srcIndices.length === 0 || block.tgtIndices.length === 0) continue;

    const firstSrc = srcTokens[block.srcIndices[0]];
    const lastSrc = srcTokens[block.srcIndices[block.srcIndices.length - 1]];
    const firstTgt = tgtTokens[block.tgtIndices[0]];
    const lastTgt = tgtTokens[block.tgtIndices[block.tgtIndices.length - 1]];

    let sStart = firstSrc.start;
    let sEnd = lastSrc.end;
    let tStart = firstTgt.start;
    let tEnd = lastTgt.end;

    // Absorb trailing punctuation attached to this token if not already its own token
    while (sEnd < srcText.length && /[.,!?;:'"”’）)\]】]/.test(srcText[sEnd])) {
      sEnd++;
    }
    while (tEnd < tgtText.length && /[.,!?;:'"”’）)\]】]/.test(tgtText[tEnd])) {
      tEnd++;
    }

    const anchorScore = hasStrongAnchor(block) ? 0.78 : 0.6;
    spans.push({
      id: nextSpanId(),
      srcStart: sStart,
      srcEnd: sEnd,
      tgtStart: tStart,
      tgtEnd: tEnd,
      confidence: anchorScore,
      source: 'heuristic',
    });
  }

  return spans;
}

export function createAlignmentSpans(
  srcText: string,
  tgtText: string,
  srcLang: LanguageCode,
  tgtLang: LanguageCode,
  alignmentProj?: string
): AlignmentSpan[] {
  if (alignmentProj) {
    const native = parseMicrosoftAlignment(alignmentProj, srcText, tgtText);
    if (native.length > 0) {
      return native;
    }
  }
  return buildHeuristicAlignment(srcText, tgtText, srcLang, tgtLang);
}
