import { describe, expect, it } from 'vitest';
import {
  analyzeTargetSelection,
  applyTargetParagraphEdit,
  removeRangesAndCleanSource,
  renderParagraphSource,
  renderParagraphTarget,
} from '../src/core/deletionEngine';
import { DEMO_SAMPLES, buildParagraphsFromDemo } from '../src/core/demoSamples';
import { createHistoryState, pushHistory, redoHistory, undoHistory } from '../src/core/historyStore';

describe('deletionEngine & bidirectional sync', () => {
  it('highlights exact source phrase when selecting translated text', () => {
    const demo = DEMO_SAMPLES[0];
    const paragraphs = buildParagraphsFromDemo(demo);
    const p0Target = renderParagraphTarget(paragraphs[0], 'en');

    // Select "and the Great Wall"
    const start = p0Target.indexOf('and the Great Wall');
    const end = start + 'and the Great Wall'.length;
    const analysis = analyzeTargetSelection(paragraphs, paragraphs[0].id, start, end, 'en');

    expect(analysis.willDeleteSource).toBe(true);
    expect(analysis.predictedDeletionSummary).toBe('和长城');
    expect(analysis.matches).toHaveLength(1);
    expect(
      paragraphs[0].currentSource.slice(
        analysis.matches[0].paragraphSrcStart,
        analysis.matches[0].paragraphSrcEnd
      )
    ).toBe('和长城');
  });

  it('synchronously deletes corresponding source phrase and keeps subsequent alignments accurate', () => {
    const demo = DEMO_SAMPLES[0];
    let paragraphs = buildParagraphsFromDemo(demo);
    const p0Id = paragraphs[0].id;
    const p0Target = renderParagraphTarget(paragraphs[0], 'en');

    // Delete "and the Great Wall "
    const start = p0Target.indexOf('and the Great Wall ');
    const end = start + 'and the Great Wall '.length;
    const step1 = applyTargetParagraphEdit(
      paragraphs,
      p0Id,
      p0Target.slice(0, start) + p0Target.slice(end),
      'en',
      { start, end }
    );

    expect(step1.event.sourceChanged).toBe(true);
    expect(step1.event.deletedSourceTexts[0]).toBe('和长城');
    expect(step1.paragraphs[0].currentSource).toBe('我今天去了北京的故宫，感觉非常震撼。红墙黄瓦的古老建筑和绵延起伏的山峦让我流连忘返。');

    // Delete "Beijing " after shifted offsets
    paragraphs = step1.paragraphs;
    const p0TargetAfter = renderParagraphTarget(paragraphs[0], 'en');
    const bjStart = p0TargetAfter.indexOf('Beijing ');
    const bjEnd = bjStart + 'Beijing '.length;
    const step2 = applyTargetParagraphEdit(
      paragraphs,
      p0Id,
      p0TargetAfter.slice(0, bjStart) + p0TargetAfter.slice(bjEnd),
      'en',
      { start: bjStart, end: bjEnd }
    );

    expect(step2.event.sourceChanged).toBe(true);
    expect(step2.event.deletedSourceTexts[0]).toBe('北京');
    expect(step2.paragraphs[0].currentSource).toBe('我今天去了的故宫，感觉非常震撼。红墙黄瓦的古老建筑和绵延起伏的山峦让我流连忘返。');

    // Delete "the Forbidden City "
    paragraphs = step2.paragraphs;
    const p0TargetStep3 = renderParagraphTarget(paragraphs[0], 'en');
    const fcStart = p0TargetStep3.indexOf('the Forbidden City ');
    const fcEnd = fcStart + 'the Forbidden City '.length;
    const step3 = applyTargetParagraphEdit(
      paragraphs,
      p0Id,
      p0TargetStep3.slice(0, fcStart) + p0TargetStep3.slice(fcEnd),
      'en',
      { start: fcStart, end: fcEnd }
    );

    expect(step3.event.deletedSourceTexts[0]).toBe('故宫');
    expect(step3.paragraphs[0].currentSource).toBe('我今天去了的，感觉非常震撼。红墙黄瓦的古老建筑和绵延起伏的山峦让我流连忘返。');
  });

  it('does not prematurely delete a source word on a single Backspace typo fix', () => {
    const demo = DEMO_SAMPLES[0];
    const paragraphs = buildParagraphsFromDemo(demo);
    const p0Target = renderParagraphTarget(paragraphs[0], 'en');

    // Delete just the last character 'g' of "amazing." -> "amazin."
    const amazingEnd = p0Target.indexOf('amazing.') + 'amazing.'.length - 1;
    const nextTarget = p0Target.slice(0, amazingEnd) + p0Target.slice(amazingEnd + 1);

    const res = applyTargetParagraphEdit(paragraphs, paragraphs[0].id, nextTarget, 'en');
    expect(res.event.sourceChanged).toBe(false);
    expect(res.paragraphs[0].currentSource).toBe(paragraphs[0].currentSource);
  });

  it('cleans up Chinese enumeration commas and English orphan spaces/commas', () => {
    const zhRes = removeRangesAndCleanSource('我去了故宫、长城。', [{ start: 6, end: 8 }], 'zh-Hans');
    expect(zhRes.newSource).toBe('我去了故宫。');

    const zhResFirst = removeRangesAndCleanSource('我去了故宫、长城。', [{ start: 3, end: 5 }], 'zh-Hans');
    expect(zhResFirst.newSource).toBe('我去了长城。');

    const enRes = removeRangesAndCleanSource(
      'I visited Beijing, Shanghai, and Tokyo.',
      [{ start: 10, end: 17 }],
      'en'
    );
    // Note: expect exact args
    expect(enRes.newSource).toBe('I visited Shanghai, and Tokyo.');
  });

  it('supports atomic Undo and Redo across both source and target panes', () => {
    const demo = DEMO_SAMPLES[0];
    const initial = buildParagraphsFromDemo(demo);
    let history = createHistoryState(initial);

    const p0Target = renderParagraphTarget(initial[0], 'en');
    const start = p0Target.indexOf('and the Great Wall ');
    const end = start + 'and the Great Wall '.length;

    const edited = applyTargetParagraphEdit(
      initial,
      initial[0].id,
      p0Target.slice(0, start) + p0Target.slice(end),
      'en',
      { start, end }
    );

    history = pushHistory(history, edited.paragraphs, edited.event.ghosts, '删除译文');
    expect(history.present.paragraphs[0].currentSource).not.toContain('和长城');

    // Undo restores both source and target
    history = undoHistory(history);
    expect(history.present.paragraphs[0].currentSource).toContain('和长城');
    expect(renderParagraphTarget(history.present.paragraphs[0], 'en')).toContain('and the Great Wall');

    // Redo removes both again
    history = redoHistory(history);
    expect(history.present.paragraphs[0].currentSource).not.toContain('和长城');
    expect(renderParagraphTarget(history.present.paragraphs[0], 'en')).not.toContain('and the Great Wall');
  });

  it('clears entire sentence in source when entire translated sentence is deleted', () => {
    const demo = DEMO_SAMPLES[0];
    const paragraphs = buildParagraphsFromDemo(demo);
    const p0Target = renderParagraphTarget(paragraphs[0], 'en');

    // Delete first sentence completely
    const firstSentTarget = paragraphs[0].sentences[0].currentTarget;
    const res = applyTargetParagraphEdit(
      paragraphs,
      paragraphs[0].id,
      p0Target.slice(firstSentTarget.length).trimStart(),
      'en',
      { start: 0, end: firstSentTarget.length + 1 }
    );

    expect(res.paragraphs[0].sentences[0].currentTarget).toBe('');
    expect(res.paragraphs[0].sentences[0].currentSource).toBe('');
    expect(renderParagraphSource(res.paragraphs[0])).toBe('红墙黄瓦的古老建筑和绵延起伏的山峦让我流连忘返。');
  });

  it('treats manually inserted target words without touching left source', () => {
    const demo = DEMO_SAMPLES[0];
    const paragraphs = buildParagraphsFromDemo(demo);
    const p0Target = renderParagraphTarget(paragraphs[0], 'en');

    const insertPos = p0Target.length;
    const nextTarget = p0Target + ' [Note]';
    const res = applyTargetParagraphEdit(paragraphs, paragraphs[0].id, nextTarget, 'en');

    expect(res.event.sourceChanged).toBe(false);
    expect(res.paragraphs[0].currentSource).toBe(paragraphs[0].currentSource);
    expect(res.paragraphs[0].currentTarget).toContain('[Note]');
    expect(insertPos).toBeGreaterThan(0);
  });
});
