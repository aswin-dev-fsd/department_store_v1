import { describe, expect, it } from 'vitest';
import { countsText, signedPaise } from './figures';

describe('signedPaise', () => {
  it('puts the sign in front of the amount, and none on zero', () => {
    expect(signedPaise(50)).toBe('+₹0.50');
    expect(signedPaise(-40)).toBe('−₹0.40');
    expect(signedPaise(0)).toBe('₹0.00');
    // The discount is passed negated, so an empty bill gives -0
    expect(signedPaise(-0)).toBe('₹0.00');
  });
});

describe('countsText', () => {
  it('says line and pack for one, lines and packs otherwise', () => {
    expect(countsText(1, 1)).toBe('1 line, 1 pack');
    expect(countsText(1, 3)).toBe('1 line, 3 packs');
    expect(countsText(5, 10)).toBe('5 lines, 10 packs');
    expect(countsText(0, 0)).toBe('0 lines, 0 packs');
  });
});
