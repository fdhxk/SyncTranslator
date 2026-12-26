export interface SentenceBatch {
  startIndex: number;
  texts: string[];
  combinedText: string;
}

// Pack sentences into newline-delimited batches
export function packSentenceBatches(
  texts: string[],
  maxChars = 1600,
  maxItems = 10
): SentenceBatch[] {
  const batches: SentenceBatch[] = [];
  let currentTexts: string[] = [];
  let currentStart = 0;
  let currentLen = 0;

  const flush = () => {
    if (currentTexts.length === 0) return;
    batches.push({
      startIndex: currentStart,
      texts: currentTexts,
      combinedText: currentTexts.join('\n'),
    });
    currentTexts = [];
    currentLen = 0;
  };

  for (let i = 0; i < texts.length; i++) {
    const clean = texts[i].replace(/\r?\n/g, ' ').trim();
    if (!clean) continue;

    const addedLen = currentTexts.length === 0 ? clean.length : clean.length + 1;
    if (
      currentTexts.length > 0 &&
      (currentTexts.length >= maxItems || currentLen + addedLen > maxChars)
    ) {
      flush();
    }

    if (currentTexts.length === 0) {
      currentStart = i;
    }
    currentTexts.push(clean);
    currentLen += currentTexts.length === 1 ? clean.length : clean.length + 1;
  }

  flush();
  return batches;
}

/**
 * Unpack a batch's translated text back into individual sentences.
 * Returns null if line counts do not match (signaling caller to bisect or fall back per-sentence).
 */
export function unpackBatchTranslation(translatedBatch: string, expectedCount: number): string[] | null {
  const lines = translatedBatch
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === expectedCount) {
    return lines;
  }
  return null;
}
