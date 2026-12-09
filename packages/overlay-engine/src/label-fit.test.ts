import { describe, expect, it } from 'vitest';

import { fitFontSize } from './label-fit';

describe('fitFontSize', () => {
  it('keeps the requested size when the text already fits', () => {
    expect(fitFontSize({ text: 'Pika', fontSize: 36, availableWidth: 196 })).toBe(36);
  });

  it('shrinks a long nickname so it fits on one line', () => {
    const size = fitFontSize({ text: 'Sir Fluffington III', fontSize: 36, availableWidth: 196 });

    expect(size).toBeLessThan(36);
    expect(size * 0.5 * 'Sir Fluffington III'.length).toBeLessThanOrEqual(196);
  });

  it('never goes below the minimum readable size', () => {
    expect(fitFontSize({ text: 'x'.repeat(60), fontSize: 36, availableWidth: 196 })).toBe(14);
  });

  it('never grows past the requested size', () => {
    expect(fitFontSize({ text: 'A', fontSize: 20, availableWidth: 500 })).toBe(20);
  });

  it('does not force a minimum above a size the streamer chose smaller', () => {
    expect(fitFontSize({ text: 'x'.repeat(60), fontSize: 10, availableWidth: 100 })).toBe(10);
  });

  it('ignores empty text and unusable widths', () => {
    expect(fitFontSize({ text: '', fontSize: 36, availableWidth: 196 })).toBe(36);
    expect(fitFontSize({ text: 'Pika', fontSize: 36, availableWidth: 0 })).toBe(36);
  });
});
