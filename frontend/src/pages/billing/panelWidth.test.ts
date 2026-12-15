import { describe, expect, it } from 'vitest';
import {
  clampPanelWidth,
  keepPanelWidth,
  PANEL_MAX,
  PANEL_MIN,
  readPanelWidth,
} from './panelWidth';

/** A browser store in memory. */
function memoryStore(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

const blocked = () => {
  throw new Error('storage is switched off');
};

describe('clampPanelWidth', () => {
  it('never goes wider than the normal width, nor narrower than the limit', () => {
    expect(clampPanelWidth(500)).toBe(PANEL_MAX);
    expect(clampPanelWidth(100)).toBe(PANEL_MIN);
    expect(clampPanelWidth(300.4)).toBe(300);
  });
});

describe('the kept width', () => {
  it('is the normal width until one is kept, then that one', () => {
    const store = memoryStore();
    expect(readPanelWidth(() => store)).toBe(PANEL_MAX);
    keepPanelWidth(300, () => store);
    expect(readPanelWidth(() => store)).toBe(300);
  });

  it('is forgotten when the width goes back to normal', () => {
    const store = memoryStore();
    keepPanelWidth(300, () => store);
    keepPanelWidth(PANEL_MAX, () => store);
    expect(store.values.size).toBe(0);
  });

  it('is brought inside the limits, or ignored, when the kept value is wrong', () => {
    const key = 'ds.billing.totalPanelWidth';
    expect(readPanelWidth(() => memoryStore({ [key]: '9999' }))).toBe(PANEL_MAX);
    expect(readPanelWidth(() => memoryStore({ [key]: '10' }))).toBe(PANEL_MIN);
    expect(readPanelWidth(() => memoryStore({ [key]: 'wide' }))).toBe(PANEL_MAX);
    expect(readPanelWidth(() => memoryStore({ [key]: '' }))).toBe(PANEL_MAX);
  });

  it('does not stop the counter when the browser blocks storage', () => {
    expect(readPanelWidth(blocked)).toBe(PANEL_MAX);
    expect(() => keepPanelWidth(300, blocked)).not.toThrow();
  });
});
