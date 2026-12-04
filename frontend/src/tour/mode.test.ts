import { describe, expect, it } from 'vitest';
import { tourModeOf } from './mode';

describe('the tour mode', () => {
  it('a production build ignores ?tour=real: always a preview', () => {
    expect(tourModeOf('?tour=real', false)).toBe('preview');
    expect(tourModeOf('?tour', false)).toBe('preview');
    expect(tourModeOf('', false)).toBe('preview');
  });
  it('the dev server opens real pull requests with ?tour=real, and previews otherwise', () => {
    expect(tourModeOf('?tour=real', true)).toBe('real');
    expect(tourModeOf('?tour', true)).toBe('preview');
    expect(tourModeOf('?tour=yes', true)).toBe('preview');
  });
});
