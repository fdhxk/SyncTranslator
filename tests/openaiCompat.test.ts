import { describe, expect, it } from 'vitest';
import {
  formatHttpErrorMessage,
  formatNumberedBatch,
  parseNumberedBatchOutput,
  resolveOpenAIEndpoints,
} from '../src/core/openaiCompat';

describe('openaiCompat', () => {
  it('normalizes standard base URLs into chat and models endpoints', () => {
    expect(resolveOpenAIEndpoints('https://api.openai.com/v1')).toEqual({
      chatUrl: 'https://api.openai.com/v1/chat/completions',
      modelsUrl: 'https://api.openai.com/v1/models',
    });

    expect(resolveOpenAIEndpoints('https://api.openai.com/v1/')).toEqual({
      chatUrl: 'https://api.openai.com/v1/chat/completions',
      modelsUrl: 'https://api.openai.com/v1/models',
    });

    expect(resolveOpenAIEndpoints('https://api.deepseek.com')).toEqual({
      chatUrl: 'https://api.deepseek.com/v1/chat/completions',
      modelsUrl: 'https://api.deepseek.com/v1/models',
    });
  });

  it('preserves versioned provider paths and explicit chat/completions endpoints', () => {
    expect(resolveOpenAIEndpoints('https://open.bigmodel.cn/api/paas/v4')).toEqual({
      chatUrl: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
      modelsUrl: 'https://open.bigmodel.cn/api/paas/v4/models',
    });

    expect(
      resolveOpenAIEndpoints('https://proxy.example.com/v1/chat/completions?api-version=2024-06-01')
    ).toEqual({
      chatUrl: 'https://proxy.example.com/v1/chat/completions?api-version=2024-06-01',
      modelsUrl: 'https://proxy.example.com/v1/models',
    });
  });

  it('rejects invalid or non-http base URLs cleanly', () => {
    expect(() => resolveOpenAIEndpoints('')).toThrow();
    expect(() => resolveOpenAIEndpoints('not-a-url')).toThrow();
    expect(() => resolveOpenAIEndpoints('ftp://example.com')).toThrow();
  });

  it('formats and parses numbered batch translations accurately', () => {
    const src = ['Hello world.', 'This is a test.'];
    const formatted = formatNumberedBatch(src);
    expect(formatted).toBe('[1] Hello world.\n[2] This is a test.');

    const parsed = parseNumberedBatchOutput('[1] 你好世界。\n[2] 这是一个测试。', 2);
    expect(parsed).toEqual(['你好世界。', '这是一个测试。']);

    const fullwidth = parseNumberedBatchOutput('【1】第一句。\n【2】第二句。', 2);
    expect(fullwidth).toEqual(['第一句。', '第二句。']);

    const plainFallback = parseNumberedBatchOutput('第一句。\n第二句。', 2);
    expect(plainFallback).toEqual(['第一句。', '第二句。']);

    expect(parseNumberedBatchOutput('[1] 只有一句。', 2)).toBeNull();
  });

  it('formats clear Chinese HTTP errors without exclamation marks', () => {
    expect(formatHttpErrorMessage(401)).toContain('401');
    expect(formatHttpErrorMessage(404)).toContain('404');
    expect(formatHttpErrorMessage(429)).toContain('429');
  });
});
