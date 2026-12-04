import { REFERENCE_MANIFEST } from '../../testing/reference-code-app';
import { reviewGeneratedAppDesign } from './generated-app-design';

describe('generated app design review', () => {
  it('flags stacked effects, nested cards, and hover styling', () => {
    const source = 'function App(){return <UI.Card><UI.Card>Hi</UI.Card></UI.Card>}';
    const css = '.a{background:linear-gradient(red,blue);box-shadow:0 2px 8px #000}' +
      '.b{background:radial-gradient(red,blue);box-shadow:0 2px 8px #000;filter:blur(3px)}' +
      '.c{background:linear-gradient(red,blue);box-shadow:0 2px 8px #000}.x:hover{opacity:.7}';
    const ids = reviewGeneratedAppDesign(REFERENCE_MANIFEST, source, css, 'Build a notes app')
      .filter((item) => item.severity === 'refine').map((item) => item.id);
    expect(ids).toContain('decorative-effects');
    expect(ids).toContain('nested-cards');
    expect(ids).toContain('hover-dependence');
  });

  it('allows a restrained, task-focused interface', () => {
    const findings = reviewGeneratedAppDesign(REFERENCE_MANIFEST,
      'function App(){return <UI.Page><UI.Section title="Notes"><UI.Button>Add note</UI.Button></UI.Section></UI.Page>}',
      '.notes{color:var(--inscribe-text);padding:16px}', 'Build a notes app');
    expect(findings).toEqual([]);
  });

  it('finds duplicate actions and phone-size problems in a rendered summary', () => {
    const findings = reviewGeneratedAppDesign(REFERENCE_MANIFEST, 'function App() { return null; }', '',
      'Build a reading log', {
        viewportWidth: 375, documentWidth: 398, unlabeledInputs: 1, headings: ['Personal Shelf'],
        controls: [
          { label: '+ Add Book', width: 90, height: 40 },
          { label: 'Add a book', width: 90, height: 44 },
        ],
      });
    const ids = findings.map((item) => item.id);
    expect(ids).toContain('horizontal-overflow');
    expect(ids).toContain('small-touch-targets');
    expect(ids).toContain('unlabeled-fields');
    expect(ids).toContain('duplicate-actions');
  });

  it('flags UTC conversion for a local date-only field', () => {
    const findings = reviewGeneratedAppDesign(REFERENCE_MANIFEST,
      'function App(){ const today = new Date().toISOString().slice(0,10); return <p>{today}</p>; }',
      '', 'Build a reading log');
    expect(findings.map((item) => item.id)).toContain('utc-date-only');
  });
});
