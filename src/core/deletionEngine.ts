import type {
  AlignmentSpan,
  DeletedGhost,
  DeletionEvent,
  LanguageCode,
  ParagraphPair,
  SelectionAnalysis,
  SelectionMatch,
  SentencePair,
} from '../types/alignment';
import { detectTextLanguage, isCJKLang } from './languages';

export interface TextRange {
  start: number;
  end: number;
}

export interface TextDiff {
  type: 'none' | 'delete' | 'insert' | 'replace';
  start: number;
  oldEnd: number;
  newEnd: number;
  deletedText: string;
  insertedText: string;
}

export function computeEditDiff(
  oldText: string,
  newText: string,
  hintRange?: TextRange
): TextDiff {
  if (oldText === newText) {
    return {
      type: 'none',
      start: 0,
      oldEnd: 0,
      newEnd: 0,
      deletedText: '',
      insertedText: '',
    };
  }

  if (hintRange) {
    const { start, end } = hintRange;
    if (
      start >= 0 &&
      end >= start &&
      end <= oldText.length &&
      oldText.slice(0, start) + oldText.slice(end) === newText
    ) {
      return {
        type: end > start ? 'delete' : 'none',
        start,
        oldEnd: end,
        newEnd: start,
        deletedText: oldText.slice(start, end),
        insertedText: '',
      };
    }
  }

  const minLen = Math.min(oldText.length, newText.length);
  let prefixLen = 0;
  while (prefixLen < minLen && oldText[prefixLen] === newText[prefixLen]) {
    prefixLen++;
  }

  let suffixLen = 0;
  const maxSuffix = minLen - prefixLen;
  while (
    suffixLen < maxSuffix &&
    oldText[oldText.length - 1 - suffixLen] === newText[newText.length - 1 - suffixLen]
  ) {
    suffixLen++;
  }

  const oldEnd = oldText.length - suffixLen;
  const newEnd = newText.length - suffixLen;
  const deletedText = oldText.slice(prefixLen, oldEnd);
  const insertedText = newText.slice(prefixLen, newEnd);

  let type: TextDiff['type'] = 'none';
  if (deletedText.length > 0 && insertedText.length === 0) {
    type = 'delete';
  } else if (deletedText.length === 0 && insertedText.length > 0) {
    type = 'insert';
  } else if (deletedText.length > 0 && insertedText.length > 0) {
    type = 'replace';
  }

  return {
    type,
    start: prefixLen,
    oldEnd,
    newEnd,
    deletedText,
    insertedText,
  };
}

export function getSentenceTargetSpacing(sentenceIndex: number, totalSentences: number, tgtLang: LanguageCode, text: string): {
  leadingSpace: string;
  trailingSpace: string;
} {
  const spaceDelim = !isCJKLang(tgtLang);
  return {
    leadingSpace: '',
    trailingSpace: spaceDelim && sentenceIndex < totalSentences - 1 && text.length > 0 ? ' ' : '',
  };
}

export function renderParagraphSource(paragraph: ParagraphPair): string {
  return paragraph.sentences
    .map((s) => `${s.leadingSpace}${s.currentSource}${s.trailingSpace}`)
    .join('');
}

export function renderParagraphTarget(paragraph: ParagraphPair, tgtLang: LanguageCode): string {
  return paragraph.sentences
    .map((s, idx) => {
      if (!s.currentTarget) return '';
      const { leadingSpace, trailingSpace } = getSentenceTargetSpacing(
        idx,
        paragraph.sentences.length,
        tgtLang,
        s.currentTarget
      );
      return `${leadingSpace}${s.currentTarget}${trailingSpace}`;
    })
    .join('');
}

export interface SentenceBoundsInParagraph {
  sentenceIndex: number;
  srcStart: number;
  srcEnd: number;
  tgtStart: number;
  tgtEnd: number;
}

export function getSentenceBoundsInParagraph(
  paragraph: ParagraphPair,
  tgtLang: LanguageCode
): SentenceBoundsInParagraph[] {
  const bounds: SentenceBoundsInParagraph[] = [];
  let srcCursor = 0;
  let tgtCursor = 0;

  for (let i = 0; i < paragraph.sentences.length; i++) {
    const s = paragraph.sentences[i];
    const srcChunk = `${s.leadingSpace}${s.currentSource}${s.trailingSpace}`;
    const sStart = srcCursor + s.leadingSpace.length;
    const sEnd = sStart + s.currentSource.length;
    srcCursor += srcChunk.length;

    const { leadingSpace, trailingSpace } = getSentenceTargetSpacing(
      i,
      paragraph.sentences.length,
      tgtLang,
      s.currentTarget
    );
    const tgtChunk = s.currentTarget ? `${leadingSpace}${s.currentTarget}${trailingSpace}` : '';
    const tStart = tgtCursor + leadingSpace.length;
    const tEnd = tStart + s.currentTarget.length;
    tgtCursor += tgtChunk.length;

    bounds.push({
      sentenceIndex: i,
      srcStart: sStart,
      srcEnd: sEnd,
      tgtStart: tStart,
      tgtEnd: tEnd,
    });
  }

  return bounds;
}

export function mergeRanges(ranges: TextRange[]): TextRange[] {
  const valid = ranges
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  if (valid.length === 0) return [];

  const merged: TextRange[] = [{ ...valid[0] }];
  for (let i = 1; i < valid.length; i++) {
    const cur = valid[i];
    const prev = merged[merged.length - 1];
    if (cur.start <= prev.end) {
      prev.end = Math.max(prev.end, cur.end);
    } else {
      merged.push({ ...cur });
    }
  }
  return merged;
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return Math.min(aEnd, bEnd) > Math.max(aStart, bStart);
}

function shiftOffsetLeft(offset: number, removedRanges: TextRange[]): number {
  let removedBefore = 0;
  for (const r of removedRanges) {
    if (r.end <= offset) {
      removedBefore += r.end - r.start;
    } else if (r.start < offset && offset < r.end) {
      removedBefore += offset - r.start;
    }
  }
  return Math.max(0, offset - removedBefore);
}

function shouldDeleteLinkOnTargetDeletion(
  link: AlignmentSpan,
  delStart: number,
  delEnd: number,
  deletedText: string,
  isExplicitSelection: boolean
): { action: 'delete' | 'trim' | 'keep'; newTgtStart?: number; newTgtEnd?: number } {
  const overlapStart = Math.max(link.tgtStart, delStart);
  const overlapEnd = Math.min(link.tgtEnd, delEnd);
  const overlapLen = overlapEnd - overlapStart;
  if (overlapLen <= 0) return { action: 'keep' };

  const linkTgtLen = link.tgtEnd - link.tgtStart;
  const ratio = overlapLen / Math.max(1, linkTgtLen);

  const isOnlySpaceOrPunct = /^[\s.,!?;:'"()\[\]{}\-，。！？；：、""''（）【】]+$/.test(deletedText);
  if (isOnlySpaceOrPunct && !isExplicitSelection && overlapLen < linkTgtLen) {
    return { action: 'trim' };
  }

  if (isExplicitSelection) {
    if (ratio >= 0.3 || overlapLen >= 2 || linkTgtLen <= 2) {
      return { action: 'delete' };
    }
    return { action: 'trim' };
  }

  if (overlapLen >= linkTgtLen || ratio >= 0.5) {
    return { action: 'delete' };
  }
  if (linkTgtLen === 1 && overlapLen === 1) {
    return { action: 'delete' };
  }

  return { action: 'trim' };
}

function shiftTargetLinksAfterEdit(
  links: AlignmentSpan[],
  delStart: number,
  delEnd: number,
  insertLen: number
): AlignmentSpan[] {
  const delLen = delEnd - delStart;
  const delta = insertLen - delLen;
  const updated: AlignmentSpan[] = [];

  for (const link of links) {
    if (delStart === delEnd) {
      // Pure insertion at delStart
      const next = { ...link };
      if (next.tgtStart > delStart) {
        next.tgtStart += insertLen;
        next.tgtEnd += insertLen;
      } else if (next.tgtStart <= delStart && delStart <= next.tgtEnd) {
        next.tgtEnd += insertLen;
      }
      updated.push(next);
      continue;
    }

    // Deletion or replacement of [delStart, delEnd)
    if (link.tgtEnd <= delStart) {
      updated.push({ ...link });
    } else if (link.tgtStart >= delEnd) {
      updated.push({
        ...link,
        tgtStart: Math.max(0, link.tgtStart + delta),
        tgtEnd: Math.max(0, link.tgtEnd + delta),
      });
    } else {
      // Partial overlap with surviving link -> trim target boundaries cleanly
      const newStart = link.tgtStart < delStart ? link.tgtStart : delStart + insertLen;
      const newEnd = link.tgtEnd > delEnd ? link.tgtEnd + delta : delStart + insertLen;
      if (newEnd > newStart) {
        updated.push({
          ...link,
          tgtStart: Math.max(0, newStart),
          tgtEnd: Math.max(0, newEnd),
        });
      }
    }
  }

  return updated;
}

/**
 * Clean up spacing and orphan punctuation after removing source ranges,
 * returning both the cleaned string and exact extra character ranges removed (in original pre-removal coordinates)
 * so remaining alignment spans stay character-accurate.
 */
export function removeRangesAndCleanSource(
  srcText: string,
  rawRemovedRanges: TextRange[],
  srcLang: LanguageCode
): { newSource: string; allRemovedRanges: TextRange[] } {
  const merged = mergeRanges(rawRemovedRanges);
  if (merged.length === 0) {
    return { newSource: srcText, allRemovedRanges: [] };
  }

  const resolvedLang = srcLang === 'auto' ? detectTextLanguage(srcText) : srcLang;
  const cjk = isCJKLang(resolvedLang);

  // Mark deleted characters with a sentinel so we can inspect seam context while tracking exact original indices
  const deletedFlags = new Array<boolean>(srcText.length).fill(false);
  for (const r of merged) {
    for (let i = r.start; i < r.end; i++) {
      deletedFlags[i] = true;
    }
  }

  const extraRanges: TextRange[] = [];
  const markExtra = (start: number, end: number) => {
    for (let i = start; i < end; i++) {
      if (!deletedFlags[i]) {
        deletedFlags[i] = true;
        extraRanges.push({ start: i, end: i + 1 });
      }
    }
  };

  // Helper to find next/prev surviving character index around an index
  const findPrevAlive = (idx: number): number => {
    for (let i = idx - 1; i >= 0; i--) {
      if (!deletedFlags[i]) return i;
    }
    return -1;
  };
  const findNextAlive = (idx: number): number => {
    for (let i = idx; i < srcText.length; i++) {
      if (!deletedFlags[i]) return i;
    }
    return -1;
  };

  // Pass 1: Seam spacing & orphan punctuation right around deleted spans
  for (const r of merged) {
    const prevIdx = findPrevAlive(r.start);
    const nextIdx = findNextAlive(r.end);
    const prevChar = prevIdx >= 0 ? srcText[prevIdx] : '';
    const nextChar = nextIdx >= 0 ? srcText[nextIdx] : '';

    if (cjk) {
      // Remove accidental space at CJK seam unless flanked by Latin letters/digits on both sides
      if (nextIdx >= 0 && srcText[nextIdx] === ' ' && (!/[A-Za-z0-9]/.test(prevChar) || !/[A-Za-z0-9]/.test(srcText[nextIdx + 1] ?? ''))) {
        // Only trim space if the next char after space isn't a Latin word following a Latin word
        if (!(/[A-Za-z0-9]/.test(prevChar) && /[A-Za-z0-9]/.test(srcText[nextIdx + 1] ?? ''))) {
          markExtra(nextIdx, nextIdx + 1);
        }
      }
      if (prevIdx >= 0 && srcText[prevIdx] === ' ' && (!/[A-Za-z0-9]/.test(srcText[prevIdx - 1] ?? '') || !/[A-Za-z0-9]/.test(nextChar))) {
        markExtra(prevIdx, prevIdx + 1);
      }

      // Clean orphan Chinese enumeration comma `、` before conjunction (`和`/`与`/`或`) or end/closing punct
      const updatedPrev = findPrevAlive(r.start);
      const updatedNext = findNextAlive(r.end);
      if (updatedPrev >= 0 && srcText[updatedPrev] === '、') {
        const afterEnum = findNextAlive(updatedPrev + 1);
        const nextSlice = afterEnum >= 0 ? srcText.slice(afterEnum, afterEnum + 2) : '';
        if (
          afterEnum < 0 ||
          /^[。！？；，、）)》」]/.test(srcText[afterEnum]) ||
          /^(和|与|或|以及|并且)/.test(nextSlice)
        ) {
          markExtra(updatedPrev, updatedPrev + 1);
        }
      }
      if (updatedNext >= 0 && srcText[updatedNext] === '、') {
        const beforeEnum = findPrevAlive(updatedNext);
        if (beforeEnum < 0 || !/\d/.test(srcText[beforeEnum])) {
          markExtra(updatedNext, updatedNext + 1);
        }
      }
      // Clean leading comma/period left at start of sentence
      if (updatedNext >= 0 && /^[，；。、]/.test(srcText[updatedNext])) {
        const beforeNext = findPrevAlive(updatedNext);
        if (beforeNext < 0 || /^[。！？；，、]/.test(srcText[beforeNext])) {
          markExtra(updatedNext, updatedNext + 1);
        }
      }
      // Clean double punctuation like `，，` or `，。`
      if (
        updatedPrev >= 0 &&
        updatedNext >= 0 &&
        /^[，、；]$/.test(srcText[updatedPrev]) &&
        /^[，。！？；、]$/.test(srcText[updatedNext])
      ) {
        markExtra(updatedPrev, updatedPrev + 1);
      }
    } else {
      // Space-delimited language cleanup (English, European, etc.)
      // Avoid leaving leading space at start of sentence
      if (prevIdx < 0 && nextIdx >= 0 && srcText[nextIdx] === ' ') {
        markExtra(nextIdx, nextIdx + 1);
      }
      // Avoid leaving trailing space at end of sentence
      if (nextIdx < 0 && prevIdx >= 0 && srcText[prevIdx] === ' ') {
        markExtra(prevIdx, prevIdx + 1);
      }
      // Avoid double space between surviving words
      if (prevIdx >= 0 && nextIdx >= 0 && srcText[prevIdx] === ' ' && srcText[nextIdx] === ' ') {
        markExtra(prevIdx, prevIdx + 1);
      }
      // Clean orphan comma before another punctuation at seam: `", ,"` or `", ."`
      const uPrev = findPrevAlive(r.start);
      const uNext = findNextAlive(r.end);
      if (
        uPrev >= 0 &&
        uNext >= 0 &&
        srcText[uPrev] === ',' &&
        /^[.,!?;:]/.test(srcText[uNext])
      ) {
        markExtra(uPrev, uPrev + 1);
      }
      // Clean orphan comma immediately after deleted list item (e.g. deleting "Beijing" from "I visited Beijing, Shanghai")
      if (uNext >= 0 && srcText[uNext] === ',') {
        const beforeComma = findPrevAlive(uNext);
        const charBeforeComma = beforeComma >= 0 ? srcText[beforeComma] : '';
        const prevIsAlreadyComma =
          beforeComma > 0 && srcText[beforeComma] === ' ' && srcText[beforeComma - 1] === ',';
        if (!prevIsAlreadyComma && charBeforeComma !== ',') {
          markExtra(uNext, uNext + 1);
          const afterCommaSpace = findNextAlive(uNext + 1);
          if (afterCommaSpace >= 0 && srcText[afterCommaSpace] === ' ') {
            markExtra(afterCommaSpace, afterCommaSpace + 1);
          }
        }
      }

      // Re-evaluate surviving neighbors after orphan comma cleanup
      const finalPrev = findPrevAlive(r.start);
      const finalNext = findNextAlive(r.end);

      // Avoid space before punctuation: `"word ,"` -> `"word,"`
      if (
        finalPrev >= 0 &&
        finalNext >= 0 &&
        srcText[finalPrev] === ' ' &&
        /^[.,!?;:)\]"']/.test(srcText[finalNext])
      ) {
        markExtra(finalPrev, finalPrev + 1);
      }
      // Avoid space right after opening quote/bracket: `"( word"` -> `"(word"`
      if (
        finalPrev >= 0 &&
        finalNext >= 0 &&
        /[(["']/.test(srcText[finalPrev]) &&
        srcText[finalNext] === ' '
      ) {
        markExtra(finalNext, finalNext + 1);
      }
      // Clean space before orphan conjunction if a comma was deleted right before it: `"Beijing, and"` -> deleting `"Beijing,"` leaves `" and"`
    }
  }

  // Reconstruct surviving string
  let newSource = '';
  for (let i = 0; i < srcText.length; i++) {
    if (!deletedFlags[i]) {
      newSource += srcText[i];
    }
  }

  const allRemoved = mergeRanges([...merged, ...extraRanges]);
  return { newSource, allRemovedRanges: allRemoved };
}

/**
 * Analyze a user selection inside a paragraph's right-pane textarea.
 * Computes the exact corresponding source highlight spans and a preview of what would be deleted.
 */
export function analyzeTargetSelection(
  paragraphs: ParagraphPair[],
  paragraphId: string,
  selStart: number,
  selEnd: number,
  tgtLang: LanguageCode
): SelectionAnalysis {
  const paragraph = paragraphs.find((p) => p.id === paragraphId);
  if (!paragraph) {
    return {
      selectedTargetText: '',
      matches: [],
      sourcePreviewSegments: [],
      willDeleteSource: false,
      predictedDeletionSummary: '',
      isManualInsertion: false,
    };
  }

  const start = Math.min(selStart, selEnd);
  const end = Math.max(selStart, selEnd);
  const renderedTarget = renderParagraphTarget(paragraph, tgtLang);
  const selectedTargetText = renderedTarget.slice(start, end);

  if (start === end) {
    return {
      selectedTargetText: '',
      matches: [],
      sourcePreviewSegments: [],
      willDeleteSource: false,
      predictedDeletionSummary: '',
      isManualInsertion: false,
    };
  }

  const bounds = getSentenceBoundsInParagraph(paragraph, tgtLang);
  const matches: SelectionMatch[] = [];

  for (const b of bounds) {
    const sentence = paragraph.sentences[b.sentenceIndex];
    if (!sentence.currentTarget) continue;
    if (!overlaps(b.tgtStart, b.tgtEnd, start, end)) continue;

    const localStart = Math.max(0, start - b.tgtStart);
    const localEnd = Math.min(sentence.currentTarget.length, end - b.tgtStart);
    if (localEnd <= localStart) continue;

    let minSrc = Infinity;
    let maxSrc = -Infinity;
    let minTgt = Infinity;
    let maxTgt = -Infinity;
    let confSum = 0;
    let hitCount = 0;

    for (const link of sentence.links) {
      const ovStart = Math.max(link.tgtStart, localStart);
      const ovEnd = Math.min(link.tgtEnd, localEnd);
      const ovLen = ovEnd - ovStart;
      if (ovLen <= 0) continue;

      const linkTgtLen = Math.max(1, link.tgtEnd - link.tgtStart);
      const ratio = ovLen / linkTgtLen;

      if (ratio >= 0.25 || ovLen >= 2 || (localEnd - localStart <= 2 && ovLen >= 1)) {
        minSrc = Math.min(minSrc, link.srcStart);
        maxSrc = Math.max(maxSrc, link.srcEnd);
        minTgt = Math.min(minTgt, link.tgtStart);
        maxTgt = Math.max(maxTgt, link.tgtEnd);
        confSum += link.confidence;
        hitCount++;
      }
    }

    if (hitCount > 0 && minSrc < maxSrc) {
      matches.push({
        paragraphId: paragraph.id,
        sentenceId: sentence.id,
        srcStart: minSrc,
        srcEnd: maxSrc,
        tgtStart: minTgt,
        tgtEnd: maxTgt,
        paragraphSrcStart: b.srcStart + minSrc,
        paragraphSrcEnd: b.srcStart + maxSrc,
        confidence: confSum / hitCount,
      });
    }
  }

  if (matches.length === 0) {
    return {
      selectedTargetText,
      matches: [],
      sourcePreviewSegments: [],
      willDeleteSource: false,
      predictedDeletionSummary: '手动新增内容（不影响左侧原文）',
      isManualInsertion: true,
    };
  }

  const fullSource = renderParagraphSource(paragraph);
  const mergedSrc = mergeRanges(
    matches.map((m) => ({ start: m.paragraphSrcStart, end: m.paragraphSrcEnd }))
  );

  const sourcePreviewSegments: SelectionAnalysis['sourcePreviewSegments'] = [];
  let cursor = 0;
  for (const r of mergedSrc) {
    if (r.start > cursor) {
      sourcePreviewSegments.push({
        paragraphId: paragraph.id,
        text: fullSource.slice(cursor, r.start),
        highlighted: false,
      });
    }
    sourcePreviewSegments.push({
      paragraphId: paragraph.id,
      text: fullSource.slice(r.start, r.end),
      highlighted: true,
    });
    cursor = r.end;
  }
  if (cursor < fullSource.length) {
    sourcePreviewSegments.push({
      paragraphId: paragraph.id,
      text: fullSource.slice(cursor),
      highlighted: false,
    });
  }

  const deletedPieces = mergedSrc.map((r) => fullSource.slice(r.start, r.end)).filter(Boolean);
  const predictedDeletionSummary = deletedPieces.join(' / ');

  return {
    selectedTargetText,
    matches,
    sourcePreviewSegments,
    willDeleteSource: deletedPieces.length > 0,
    predictedDeletionSummary,
    isManualInsertion: false,
  };
}

/**
 * Apply an edit (deletion, insertion, or replacement) made inside a paragraph's right-pane textarea
 * to the paragraph pair, synchronizing corresponding deletions to the left-pane source text
 * and shifting all remaining alignment links in O(n).
 */
export function applyTargetParagraphEdit(
  paragraphs: ParagraphPair[],
  paragraphId: string,
  newRenderedTarget: string,
  tgtLang: LanguageCode,
  hintRange?: TextRange,
  now = Date.now()
): { paragraphs: ParagraphPair[]; event: DeletionEvent } {
  const pIdx = paragraphs.findIndex((p) => p.id === paragraphId);
  if (pIdx < 0) {
    return {
      paragraphs,
      event: { deletedSourceTexts: [], ghosts: [], sourceChanged: false },
    };
  }

  const paragraph = paragraphs[pIdx];
  const oldRenderedTarget = renderParagraphTarget(paragraph, tgtLang);
  const diff = computeEditDiff(oldRenderedTarget, newRenderedTarget, hintRange);

  if (diff.type === 'none') {
    return {
      paragraphs,
      event: { deletedSourceTexts: [], ghosts: [], sourceChanged: false },
    };
  }

  const isExplicitSelection = Boolean(hintRange && hintRange.end > hintRange.start);
  const boundsBefore = getSentenceBoundsInParagraph(paragraph, tgtLang);

  const deletedSourceTexts: string[] = [];
  const ghosts: DeletedGhost[] = [];
  let sourceChanged = false;
  let ghostCounter = 0;

  const updatedSentences: SentencePair[] = paragraph.sentences.map((sentence, sIdx) => {
    const b = boundsBefore[sentenceIndexClamp(sIdx, boundsBefore.length)];
    const oldSentenceTargetWithSpace = sentence.currentTarget
      ? `${b.tgtStart === b.tgtEnd ? '' : ''}${sentence.currentTarget}`
      : '';

    // Determine how [diff.start, diff.oldEnd) intersects this sentence's rendered span
    const bTgtChunkStart = b.tgtStart;
    const bTgtChunkEnd = b.tgtEnd + (sentence.currentTarget ? countTrailingSpaceAfter(b, paragraph, tgtLang) : 0);

    // Step 1: Determine new currentTarget for this sentence
    let nextTarget = sentence.currentTarget;
    let localDelStart = 0;
    let localDelEnd = 0;
    let localInsertText = '';

    if (diff.type === 'delete') {
      const ovStart = Math.max(diff.start, bTgtChunkStart);
      const ovEnd = Math.min(diff.oldEnd, bTgtChunkEnd);
      if (ovEnd > ovStart) {
        // Clamp deletion inside sentence.currentTarget
        const relStart = Math.max(0, ovStart - b.tgtStart);
        const relEnd = Math.min(sentence.currentTarget.length, ovEnd - b.tgtStart);
        if (relEnd > relStart) {
          localDelStart = relStart;
          localDelEnd = relEnd;
          nextTarget =
            sentence.currentTarget.slice(0, relStart) + sentence.currentTarget.slice(relEnd);
        }
      } else if (diff.oldEnd <= b.tgtStart) {
        // Edit happened strictly before this sentence (e.g. a prior sentence was completely cleared)
        nextTarget = sentence.currentTarget;
      }
    } else if (diff.type === 'insert') {
      if (diff.start >= b.tgtStart && diff.start <= b.tgtEnd) {
        const relPos = diff.start - b.tgtStart;
        localDelStart = relPos;
        localDelEnd = relPos;
        localInsertText = diff.insertedText;
        nextTarget =
          sentence.currentTarget.slice(0, relPos) +
          diff.insertedText +
          sentence.currentTarget.slice(relPos);
      }
    } else if (diff.type === 'replace') {
      if (overlaps(b.tgtStart, b.tgtEnd, diff.start, diff.oldEnd)) {
        const relStart = Math.max(0, diff.start - b.tgtStart);
        const relEnd = Math.min(sentence.currentTarget.length, diff.oldEnd - b.tgtStart);
        localDelStart = relStart;
        localDelEnd = relEnd;
        // Attach inserted text to the sentence where diff.start falls
        if (diff.start >= b.tgtStart && diff.start <= b.tgtEnd) {
          localInsertText = diff.insertedText;
        }
        nextTarget =
          sentence.currentTarget.slice(0, relStart) +
          localInsertText +
          sentence.currentTarget.slice(relEnd);
      }
    }

    if (nextTarget === oldSentenceTargetWithSpace) {
      return sentence;
    }

    // Step 2: Process target deletion (if any) and synchronize source deletion
    let nextSource = sentence.currentSource;
    let nextLinks = sentence.links;

    if (localDelEnd > localDelStart && nextTarget.trim() === '') {
      // Entire translated sentence was deleted -> clear corresponding source sentence completely
      const fullDeleted = sentence.currentSource;
      if (fullDeleted) {
        deletedSourceTexts.push(fullDeleted);
        sourceChanged = true;
        ghosts.push({
          id: `ghost_${now}_${sIdx}_${++ghostCounter}`,
          paragraphId: paragraph.id,
          sentenceId: sentence.id,
          sentenceOffset: 0,
          paragraphOffset: b.srcStart,
          deletedText: fullDeleted,
          timestamp: now,
        });
      }
      nextSource = '';
      nextLinks = [];
    } else if (localDelEnd > localDelStart) {
      const deletedTargetSlice = sentence.currentTarget.slice(localDelStart, localDelEnd);
      const linksToDelete: AlignmentSpan[] = [];
      const linksToSurvive: AlignmentSpan[] = [];

      for (const link of sentence.links) {
        const decision = shouldDeleteLinkOnTargetDeletion(
          link,
          localDelStart,
          localDelEnd,
          deletedTargetSlice,
          isExplicitSelection
        );
        if (decision.action === 'delete') {
          linksToDelete.push(link);
        } else {
          linksToSurvive.push(link);
        }
      }

      // Trim/shift surviving target offsets first
      nextLinks = shiftTargetLinksAfterEdit(
        linksToSurvive,
        localDelStart,
        localDelEnd,
        localInsertText.length
      );

      if (linksToDelete.length > 0) {
        const srcRemovedRanges = mergeRanges(
          linksToDelete.map((l) => ({ start: l.srcStart, end: l.srcEnd }))
        );
        const deletedText = srcRemovedRanges
          .map((r) => sentence.currentSource.slice(r.start, r.end))
          .filter(Boolean)
          .join(' ');

        if (deletedText) {
          deletedSourceTexts.push(deletedText);
          sourceChanged = true;
          ghosts.push({
            id: `ghost_${now}_${sIdx}_${++ghostCounter}`,
            paragraphId: paragraph.id,
            sentenceId: sentence.id,
            sentenceOffset: srcRemovedRanges[0].start,
            paragraphOffset: b.srcStart + srcRemovedRanges[0].start,
            deletedText,
            timestamp: now,
          });
        }

        const { newSource, allRemovedRanges } = removeRangesAndCleanSource(
          sentence.currentSource,
          srcRemovedRanges,
          detectTextLanguage(sentence.currentSource)
        );
        nextSource = newSource;

        // Shift surviving source offsets accurately for all removed source + cleanup chars
        nextLinks = nextLinks
          .filter((link) => !allRemovedRanges.some((r) => overlaps(link.srcStart, link.srcEnd, r.start, r.end)))
          .map((link) => ({
            ...link,
            srcStart: shiftOffsetLeft(link.srcStart, allRemovedRanges),
            srcEnd: shiftOffsetLeft(link.srcEnd, allRemovedRanges),
          }))
          .filter((link) => link.srcEnd > link.srcStart && link.tgtEnd > link.tgtStart);

        // If source sentence became completely empty, clear target too if empty
        if (!nextSource && !nextTarget) {
          nextLinks = [];
        }
      }
    } else if (localInsertText.length > 0) {
      // Pure insertion inside sentence -> shift target link offsets cleanly
      nextLinks = shiftTargetLinksAfterEdit(
        nextLinks,
        localDelStart,
        localDelStart,
        localInsertText.length
      );
    }

    return {
      ...sentence,
      currentSource: nextSource,
      currentTarget: nextTarget,
      links: nextLinks,
    };
  });

  // Rebuild paragraph-level source and target strings cleanly
  const nextParagraphSource = buildParagraphSourceString(updatedSentences);

  const updatedParagraph: ParagraphPair = {
    ...paragraph,
    sentences: updatedSentences,
    currentSource: nextParagraphSource,
    currentTarget: renderParagraphTarget(
      { ...paragraph, sentences: updatedSentences },
      tgtLang
    ),
  };

  const nextParagraphs = [...paragraphs];
  nextParagraphs[pIdx] = updatedParagraph;

  return {
    paragraphs: nextParagraphs,
    event: {
      deletedSourceTexts,
      ghosts,
      sourceChanged,
    },
  };
}

function sentenceIndexClamp(idx: number, len: number): number {
  return Math.max(0, Math.min(idx, len - 1));
}

function countTrailingSpaceAfter(
  b: SentenceBoundsInParagraph,
  paragraph: ParagraphPair,
  tgtLang: LanguageCode
): number {
  const sentence = paragraph.sentences[b.sentenceIndex];
  if (!sentence || !sentence.currentTarget) return 0;
  const { trailingSpace } = getSentenceTargetSpacing(
    b.sentenceIndex,
    paragraph.sentences.length,
    tgtLang,
    sentence.currentTarget
  );
  return trailingSpace.length;
}

export function buildParagraphSourceString(sentences: SentencePair[]): string {
  return sentences
    .map((s, idx) => {
      if (!s.currentSource) return '';
      const hasLater = sentences.slice(idx + 1).some((later) => later.currentSource.length > 0);
      const needsAutoSpace =
        hasLater &&
        !isCJKLang(detectTextLanguage(s.currentSource)) &&
        !/[。！？；]$/.test(s.currentSource);
      const trail = s.trailingSpace === ' ' || needsAutoSpace ? ' ' : '';
      return `${s.leadingSpace}${s.currentSource}${trail}`;
    })
    .join('');
}
