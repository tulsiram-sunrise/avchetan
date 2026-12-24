import { describe, expect, it } from 'vitest';
import { contrastRatio, flatten } from './contrast';

describe('contrastRatio', () => {
  it('gives 21 for black on white and 1 for a colour on itself', () => {
    expect(contrastRatio(flatten('#000000'), flatten('#ffffff'))).toBeCloseTo(21, 5);
    expect(contrastRatio(flatten('#2171cc'), flatten('#2171cc'))).toBe(1);
  });

  it('matches a known pair', () => {
    // #767676 on white is the classic lightest grey that passes AA: 4.54.
    expect(contrastRatio(flatten('#767676'), flatten('#ffffff'))).toBeCloseTo(4.54, 2);
  });
});

describe('flatten', () => {
  it('lays a see-through colour over what is beneath it', () => {
    expect(flatten('rgba(0,0,0,0.5)', '#ffffff')).toEqual({ r: 127.5, g: 127.5, b: 127.5 });
    expect(flatten('rgba(255,255,255,0.5)', 'rgba(0,0,0,0.5)', '#ffffff')).toEqual({
      r: 191.25,
      g: 191.25,
      b: 191.25,
    });
  });

  it('keeps an opaque colour as it is', () => {
    expect(flatten('#102030', '#ffffff')).toEqual({ r: 16, g: 32, b: 48 });
  });
});
