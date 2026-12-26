import { describe, expect, it } from 'vitest';
import { splitDocumentBlocks, splitParagraphs, splitSentences } from '../src/core/sentenceSplitter';

describe('sentenceSplitter', () => {
  it('splits paragraphs by newlines and ignores empty lines', () => {
    const input = '第一段。\n\n第二段。\r\n  \n第三段。';
    expect(splitParagraphs(input)).toEqual(['第一段。', '第二段。', '第三段。']);
  });

  it('splits Chinese sentences cleanly including closing quotes', () => {
    const para = '他说：“今天天气真好。”我们去北京吧！你喜欢长城吗？当然喜欢。';
    const chunks = splitSentences(para);
    expect(chunks.map((c) => c.text)).toEqual([
      '他说：“今天天气真好。”',
      '我们去北京吧！',
      '你喜欢长城吗？',
      '当然喜欢。',
    ]);
  });

  it('splits English sentences while protecting decimals, abbreviations, and domains', () => {
    const para =
      'Dr. Smith visited version 3.14 of example.com yesterday. He met Mr. Lee at 9.50 a.m. and said, "Great job!" Then they left.';
    const chunks = splitSentences(para);
    expect(chunks.map((c) => c.text)).toEqual([
      'Dr. Smith visited version 3.14 of example.com yesterday.',
      'He met Mr. Lee at 9.50 a.m. and said, "Great job!"',
      'Then they left.',
    ]);
    expect(chunks[0].trailingSpace).toBe('');
    expect(chunks[1].leadingSpace).toBe(' ');
  });

  it('splits Japanese sentences accurately', () => {
    const para = '春の京都は桜が満開です。世界中から観光客が来ます！とても美しいですね。';
    const chunks = splitSentences(para);
    expect(chunks.map((c) => c.text)).toEqual([
      '春の京都は桜が満開です。',
      '世界中から観光客が来ます！',
      'とても美しいですね。',
    ]);
  });

  it('splits Markdown documents into blank-line paragraphs while preserving fenced code blocks intact', () => {
    const md = [
      '### Async Mode',
      '```bash',
      '#!/bin/bash',
      'set -euo pipefail',
      'echo "hello"',
      '```',
      '',
      'The hook runs in background while the session starts. Using async mode reduces latency.',
    ].join('\n');

    const blocks = splitDocumentBlocks(md);
    expect(blocks).toHaveLength(3);
    expect(blocks[0]).toEqual({ raw: '### Async Mode', isCodeBlock: false });
    expect(blocks[1].isCodeBlock).toBe(true);
    expect(blocks[1].raw).toContain('#!/bin/bash');
    expect(blocks[1].raw).toContain('set -euo pipefail');
    expect(blocks[2].isCodeBlock).toBe(false);
    expect(blocks[2].raw).toContain('The hook runs in background');
  });
});
