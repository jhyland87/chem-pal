import { decodeKeyMarkers, encodeKeyMarker, stripKeyMarkers } from '@/helpers/i18nMarkers';
import { describe, expect, it } from 'vitest';

describe('i18n key markers', () => {
  it.each([0, 1, 3, 4, 42, 497, 65535])('round-trips index %i', (index) => {
    expect(decodeKeyMarkers(`Retry${encodeKeyMarker(index)}`)).toEqual([index]);
  });

  it('renders as nothing: only default-ignorable characters', () => {
    expect(encodeKeyMarker(497)).toMatch(/^[\u2060-\u2064]+$/);
  });

  it('decodes several markers in order, without duplicates', () => {
    const text = `a${encodeKeyMarker(7)}b${encodeKeyMarker(3)}c${encodeKeyMarker(7)}`;
    expect(decodeKeyMarkers(text)).toEqual([7, 3]);
  });

  it('finds nothing in unmarked text', () => {
    expect(decodeKeyMarkers('plain text')).toEqual([]);
  });

  it('strips markers back to the visible text', () => {
    expect(stripKeyMarkers(`Error: ${encodeKeyMarker(12)}boom${encodeKeyMarker(5)}`)).toBe(
      'Error: boom',
    );
  });
});
