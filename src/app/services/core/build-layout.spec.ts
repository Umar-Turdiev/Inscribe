import { LAYOUT_MARKER, safeBuildLayout, streamedBuildLayout } from './build-layout';

describe('live layout outline', () => {
  const outline = `${LAYOUT_MARKER}\n{"title":"Budget","accent":"#aabbcc","columns":1}\n{"id":"summary","kind":"metric","label":"Balance"}\n{"id":"entries","kind":"list","label":"Recent spending"}\n`;
  it('reveals only complete outline lines and advances sections only from received source markers', () => {
    expect(streamedBuildLayout(outline.slice(0, outline.lastIndexOf('\n') - 3))?.sections).toHaveLength(1);
    const first = streamedBuildLayout(outline + '<<<INSCRIBE_MANIFEST>>>\n{}\n<<<INSCRIBE_TSX>>>\n// INSCRIBE_SECTION: summary\nfunction App(){');
    expect(first?.sections.map(section => section.state)).toEqual(['coding','planned']);
    const second = streamedBuildLayout(outline + '<<<INSCRIBE_MANIFEST>>>\n{}\n<<<INSCRIBE_TSX>>>\n// INSCRIBE_SECTION: summary\n// INSCRIBE_SECTION: entries\n');
    expect(second?.sections.map(section => section.state)).toEqual(['drafted','coding']);
    expect(streamedBuildLayout(outline + '<<<INSCRIBE_MANIFEST>>>\n{}\n<<<INSCRIBE_TSX>>>\n// INSCRIBE_SECTION: summary\n<<<INSCRIBE_CSS>>>')?.sections[0].state).toBe('drafted');
  });
  it('bounds and sanitizes model-controlled layout metadata', () => {
    const section = { id: 'summary', kind: 'metric', label: 'Balance' };
    const plan = safeBuildLayout({ title: 'A'.repeat(100), accent: 'url(https://bad.test)', columns: 500, sections: [section,section,{ id:'bad',kind:'script',label:'Bad' }] });
    expect(plan?.title).toHaveLength(70); expect(plan?.accent).toBe('#b8b8bc'); expect(plan?.columns).toBe(1); expect(plan?.sections).toHaveLength(1);
    expect(safeBuildLayout({ title: 'Unknown', sections: 'not a list' })).toBeNull();
  });
});
