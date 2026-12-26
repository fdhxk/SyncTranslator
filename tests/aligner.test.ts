import { describe, expect, it } from 'vitest';
import { buildHeuristicAlignment, parseMicrosoftAlignment } from '../src/core/aligner';

describe('aligner', () => {
  it('parses Microsoft alignment.proj into accurate word/phrase spans', () => {
    const src = '我今天去了北京的故宫和长城，感觉非常震撼。';
    const tgt = 'I went to the Forbidden City and the Great Wall in Beijing today, and it felt amazing.';
    const proj =
      '0:1-0:1 1:3-59:64 3:5-2:9 5:7-51:58 8:10-13:28 10:11-29:32 11:13-32:47 14:16-73:77 18:20-77:85 20:21-85:86';

    const spans = parseMicrosoftAlignment(proj, src, tgt);
    expect(spans.length).toBeGreaterThanOrEqual(8);

    const greatWall = spans.find((s) => tgt.slice(s.tgtStart, s.tgtEnd).trim() === 'the Great Wall');
    expect(greatWall).toBeDefined();
    expect(src.slice(greatWall!.srcStart, greatWall!.srcEnd)).toBe('长城');

    const forbiddenCity = spans.find((s) => tgt.slice(s.tgtStart, s.tgtEnd).trim() === 'Forbidden City');
    expect(forbiddenCity).toBeDefined();
    expect(src.slice(forbiddenCity!.srcStart, forbiddenCity!.srcEnd)).toBe('故宫');
  });

  it('handles discontiguous + target projections safely', () => {
    const src = '我把它拿起来了';
    const tgt = 'I picked it up';
    // "拿起来" [2:5) maps to "picked" [2:8) + "up" [12:14)
    const spans = parseMicrosoftAlignment('0:1-0:1 1:2-9:11 3:6-2:8+12:14', src, tgt);
    const verb = spans.find((s) => src.slice(s.srcStart, s.srcEnd) === '拿起来');
    expect(verb).toBeDefined();
    expect(tgt.slice(verb!.tgtStart, verb!.tgtEnd)).toBe('picked it up');
  });

  it('produces monotonic heuristic alignment using Intl.Segmenter when native proj is absent', () => {
    const src = '2026年我使用Python和React开发翻译工具。';
    const tgt = 'In 2026 I use Python and React to develop translation tools.';
    const spans = buildHeuristicAlignment(src, tgt, 'auto', 'en');

    expect(spans.length).toBeGreaterThan(2);

    for (let i = 1; i < spans.length; i++) {
      expect(spans[i].srcStart).toBeGreaterThanOrEqual(spans[i - 1].srcStart);
      expect(spans[i].tgtStart).toBeGreaterThanOrEqual(spans[i - 1].tgtStart);
    }

    const pythonLink = spans.find((s) => tgt.slice(s.tgtStart, s.tgtEnd).includes('Python'));
    expect(pythonLink).toBeDefined();
    expect(src.slice(pythonLink!.srcStart, pythonLink!.srcEnd)).toContain('Python');
  });

  it('aligns Japanese source to English target monotonically', () => {
    const src = '今日は東京と京都を訪問しました。';
    const tgt = 'Today I visited Tokyo and Kyoto.';
    const spans = buildHeuristicAlignment(src, tgt, 'ja', 'en');
    expect(spans.length).toBeGreaterThan(0);
    const tokyoSpan = spans.find((s) => tgt.slice(s.tgtStart, s.tgtEnd).includes('Tokyo'));
    expect(tokyoSpan).toBeDefined();
    expect(src.slice(tokyoSpan!.srcStart, tokyoSpan!.srcEnd)).toContain('東京');
  });
});
