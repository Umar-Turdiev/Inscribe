import { changedCssDeclarations, parseVisualReview, replaceWidgetCss, visualReport } from './visual-feedback';
import { isRenderedUiSummary } from './generated-app-design';
import { validateThemeColors } from './app-builder';

describe('bounded visual feedback', () => {
  const summary = { viewportWidth: 128, documentWidth: 128, viewportHeight: 150, contentHeight: 150,
    headings: [], controls: [], unlabeledInputs: 0, text: [{ text: '46%', fontSize: 64, width: 100, height: 64 }] };
  it('reports measured typography without copying image bytes into the text prompt', () => {
    const report = visualReport([{ view: 'widget', summary: { ...summary, screenshot: { mimeType: 'image/png', data: 'private-image-bytes', width: 128, height: 150 } } }]);
    expect(report).toContain('64'); expect(report).toContain('128x150 PNG attached');
    expect(report).not.toContain('private-image-bytes');
  });
  it('accepts a bounded CSS patch and rejects source changes and unbounded decisions', () => {
    expect(parseVisualReview('{"status":"pass","reason":"Visible size increased","css":[]}').status).toBe('pass');
    expect(parseVisualReview('{"status":"pass","reason":"Visible size increased"}').css).toEqual([]);
    expect(parseVisualReview('{"status":"patch","reason":"Still clipped","css":[{"find":"40px","replace":"60px"}]}').css).toHaveLength(1);
    expect(() => parseVisualReview('{"status":"pass","reason":"ok","css":[],"source":"new app"}')).toThrow();
    expect(() => parseVisualReview('{"status":"patch","reason":"ok","css":[]}')).toThrow();
  });
  it('preserves full-app CSS while replacing the widget style block', () => {
    const css = '.app{color:white}\n/* INSCRIBE WIDGET STYLE START */\n.home-widget{color:pink}\n/* INSCRIBE WIDGET STYLE END */';
    const replaced = replaceWidgetCss(css, '.home-widget{color:yellow}');
    expect(replaced).toContain('.app{color:white}'); expect(replaced).not.toContain('color:pink');
  });
  it('protects typography and layout during color-only visual corrections', () => {
    expect(() => validateThemeColors(changedCssDeclarations('.app{color:black;font-size:20px}', '.app{color:white;font-size:20px}'))).not.toThrow();
    expect(() => validateThemeColors(changedCssDeclarations('.app{font-size:20px}', '.app{font-size:30px}'))).toThrow('font-size');
    expect(() => validateThemeColors(changedCssDeclarations('.app{font-size:20px}', '.app{font-size:20px!important}'))).toThrow('font-size');
  });
  it('rejects malformed images and keeps useful measurements on capture failure', () => {
    expect(isRenderedUiSummary({ ...summary, captureError: 'Canvas unavailable' })).toBe(true);
    expect(isRenderedUiSummary({ ...summary, screenshot: null })).toBe(false);
    expect(isRenderedUiSummary({ ...summary, screenshot: { mimeType: 'image/png', data: 'not-png', width: 128, height: 150 } })).toBe(false);
  });
});
