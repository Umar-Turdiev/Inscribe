import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { toSvg } from 'html-to-image';

// The inspection frame is off screen. Rasterize without waiting for a browser
// animation frame, which is throttled for off-screen sandboxed iframes.
async function capture(node, options) {
  const canvases = [];
  try {
    for (const canvas of node.querySelectorAll('canvas')) {
      const image = document.createElement('img');
      image.src = canvas.toDataURL('image/png');
      const style = getComputedStyle(canvas);
      for (const property of style) image.style.setProperty(property, style.getPropertyValue(property));
      canvas.replaceWith(image);
      canvases.push([canvas, image]);
    }
    const svg = await toSvg(node, options);
    const image = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Rendered SVG could not be rasterized.'));
      image.src = svg;
    });
    const canvas = document.createElement('canvas');
    canvas.width = options.width;
    canvas.height = options.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas capture is unavailable.');
    context.fillStyle = options.backgroundColor || '#0b0c12';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0);
    return canvas.toDataURL('image/png');
  } finally {
    for (const [canvas, image] of canvases) image.replaceWith(canvas);
  }
}

globalThis.InscribeReactRuntime = { React, createRoot, capture };
