import { blurBackdropPixels } from './glass-blur';

describe('portable backdrop blur', () => {
  it('softens an impulse symmetrically without introducing color or changing alpha', () => {
    const size = 41, pixels = new Uint8ClampedArray(size * size * 4);
    for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
    const center = (20 * size + 20) * 4;
    pixels[center] = pixels[center + 1] = pixels[center + 2] = 255;
    const result = blurBackdropPixels(pixels, size, size, 3);
    expect(result[center]).toBeGreaterThan(0); expect(result[center]).toBeLessThan(255);
    expect(result[center - 8]).toBe(result[center + 8]);
    expect(result[center - size * 8]).toBe(result[center + size * 8]);
    for (let i = 0; i < result.length; i += 4) {
      expect(result[i]).toBe(result[i + 1]); expect(result[i]).toBe(result[i + 2]); expect(result[i + 3]).toBe(255);
    }
    expect(pixels[center]).toBe(255);
  });
  it('preserves a uniform background, including a zero-blur copy', () => {
    const pixels = new Uint8ClampedArray(10 * 10 * 4).fill(120);
    expect(blurBackdropPixels(pixels, 10, 10, 16)).toEqual(pixels);
    const copy = blurBackdropPixels(pixels, 10, 10, 0);
    expect(copy).toEqual(pixels); expect(copy).not.toBe(pixels);
  });
});
