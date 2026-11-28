/** Three separable box passes approximate the workspace's 16px Gaussian blur.
 * Canvas2D.filter is not available in all Safari versions. This runs only when
 * the cached backdrop changes, never once per control or idle animation frame. */
export function blurBackdrop(canvas: HTMLCanvasElement, sigma = 16): HTMLCanvasElement {
  const result = document.createElement('canvas'); result.width = canvas.width; result.height = canvas.height;
  const source = canvas.getContext('2d')!, target = result.getContext('2d')!;
  const pixels = source.getImageData(0, 0, canvas.width, canvas.height);
  pixels.data.set(blurBackdropPixels(pixels.data, canvas.width, canvas.height, sigma));
  target.putImageData(pixels, 0, 0);
  return result;
}

export function blurBackdropPixels(pixels: Uint8ClampedArray, width: number, height: number, sigma: number): Uint8ClampedArray {
  let input = new Uint8ClampedArray(pixels), output = new Uint8ClampedArray(pixels.length);
  const radius = Math.max(0, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));
  if (!radius || !width || !height) return input;
  const diameter = radius * 2 + 1;
  for (let pass = 0; pass < 3; pass++) {
    for (const vertical of [false, true]) {
      const lines = vertical ? width : height, length = vertical ? height : width;
      const index = (line: number, point: number, channel: number) =>
        ((vertical ? Math.max(0, Math.min(length - 1, point)) * width + line
          : line * width + Math.max(0, Math.min(length - 1, point))) * 4) + channel;
      for (let line = 0; line < lines; line++) for (let channel = 0; channel < 4; channel++) {
        let sum = 0;
        for (let point = -radius; point <= radius; point++) sum += input[index(line, point, channel)];
        for (let point = 0; point < length; point++) {
          output[index(line, point, channel)] = sum / diameter;
          sum += input[index(line, point + radius + 1, channel)] - input[index(line, point - radius, channel)];
        }
      }
      [input, output] = [output, input];
    }
  }
  return input;
}
