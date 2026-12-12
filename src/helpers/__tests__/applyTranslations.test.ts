import { applyChanges } from '../../../tools/applyTranslations.js';
import { describe, expect, it } from 'vitest';

const TABLE = [
  '{',
  '  "results_retry": {',
  '    "message": "Ponów",',
  '    "description": "Button: retry."',
  '  },',
  '  "results_error": { "message": "Błąd: $error$", "placeholders": { "error": { "content": "$1" } } },',
  '  "quoted": { "message": "Say \\"hi\\"" }',
  '}',
  '',
].join('\n');

describe('applyTranslations', () => {
  it('rewrites only the message of the named key, leaving the rest byte-identical', () => {
    const { text, applied, skipped } = applyChanges(TABLE, [
      { key: 'results_retry', from: 'Ponów', to: 'Spróbuj ponownie' },
    ]);
    expect(applied).toEqual(['results_retry']);
    expect(skipped).toEqual([]);
    expect(text).toBe(TABLE.replace('"Ponów"', '"Spróbuj ponownie"'));
  });

  it('handles single-line entries, placeholders, and quotes', () => {
    const { text, applied } = applyChanges(TABLE, [
      { key: 'results_error', from: 'Błąd: $error$', to: 'Wystąpił błąd: $error$' },
      { key: 'quoted', from: 'Say "hi"', to: 'Say "hello"' },
    ]);
    expect(applied).toEqual(['results_error', 'quoted']);
    const parsed = JSON.parse(text);
    expect(parsed.results_error.message).toBe('Wystąpił błąd: $error$');
    expect(parsed.quoted.message).toBe('Say "hello"');
  });

  it('skips a change whose shipped text has moved on, and unknown keys', () => {
    const { text, applied, skipped } = applyChanges(TABLE, [
      { key: 'results_retry', from: 'Stare', to: 'Nowe' },
      { key: 'missing_key', from: 'a', to: 'b' },
    ]);
    expect(applied).toEqual([]);
    expect(text).toBe(TABLE);
    expect(skipped).toEqual([
      { key: 'results_retry', reason: 'shipped text has changed' },
      { key: 'missing_key', reason: 'key not found' },
    ]);
  });
});
