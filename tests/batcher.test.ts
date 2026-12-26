import { describe, expect, it } from 'vitest';
import { packSentenceBatches, unpackBatchTranslation } from '../src/core/batcher';

describe('batcher', () => {
  it('packs short sentences into compact batches under maxItems and maxChars', () => {
    const sentences = Array.from({ length: 25 }, (_, i) => `Sentence number ${i + 1}.`);
    const batches = packSentenceBatches(sentences, 1600, 10);

    expect(batches).toHaveLength(3);
    expect(batches[0].texts).toHaveLength(10);
    expect(batches[1].texts).toHaveLength(10);
    expect(batches[2].texts).toHaveLength(5);
    expect(batches[0].combinedText.split('\n')).toHaveLength(10);
  });

  it('respects maxChars limit for long paragraphs', () => {
    const longA = 'a'.repeat(900);
    const longB = 'b'.repeat(900);
    const batches = packSentenceBatches([longA, longB], 1600, 10);

    expect(batches).toHaveLength(2);
    expect(batches[0].texts).toEqual([longA]);
    expect(batches[1].texts).toEqual([longB]);
  });

  it('unpacks exact line-matched batch and returns null on count mismatch', () => {
    const ok = unpackBatchTranslation('第一句。\n第二句。\n第三句。', 3);
    expect(ok).toEqual(['第一句。', '第二句。', '第三句。']);

    const mismatch = unpackBatchTranslation('合并的一句。\n第二句。', 3);
    expect(mismatch).toBeNull();
  });
});
