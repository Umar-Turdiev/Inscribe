import { ExtractedDocument, Passage } from '../../models/retrieval';
import { DEFAULT_RETRIEVAL_CONFIG } from './retrieval-config';
import { indexText, segmentDocument } from './segmenter';

const config = {
  ...DEFAULT_RETRIEVAL_CONFIG.segmentation,
  coarseMaxTokens: 40,
  coarseMinTokens: 20,
};

// A sentence of about ten tokens, findable by its label.
function sentence(label: string): string {
  return `${label} sentence carries roughly ten tokens of text here.`;
}

// Only the coarse passages.
function coarse(passages: Passage[]): Passage[] {
  return passages.filter((passage) => passage.granularity === 'coarse');
}

// Only the fine passages.
function fine(passages: Passage[]): Passage[] {
  return passages.filter((passage) => passage.granularity === 'fine');
}

describe('segmentDocument', () => {
  const document: ExtractedDocument = {
    metadata: {},
    blocks: [
      { kind: 'heading', level: 1, text: 'Trip' },
      { kind: 'paragraph', text: [sentence('A1'), sentence('A2'), sentence('A3')].join(' ') },
      { kind: 'paragraph', text: [sentence('B1'), sentence('B2')].join(' '), page: 2 },
      { kind: 'heading', level: 2, text: 'Budget' },
      { kind: 'paragraph', text: sentence('C1') },
    ],
  };
  const { passages, tokenEstimate } = segmentDocument('doc', document, config);

  it('never cuts inside a sentence and never exceeds the coarse maximum', () => {
    for (const passage of coarse(passages)) {
      expect(passage.tokenEstimate).toBeLessThanOrEqual(config.coarseMaxTokens);
      expect(passage.text.startsWith(' ')).toBe(false);
      expect(passage.text.endsWith('.')).toBe(true);
    }
    expect(tokenEstimate).toBe(
      coarse(passages).reduce((sum, passage) => sum + passage.tokenEstimate, 0),
    );
  });

  it('closes a passage at a heading and records the heading path', () => {
    const sections = coarse(passages).map((passage) => passage.span.section);
    expect(new Set(sections)).toEqual(new Set(['Trip', 'Trip › Budget']));
    const budget = coarse(passages).find((passage) => passage.span.section === 'Trip › Budget');
    expect(budget?.text).toBe(sentence('C1'));
    expect(indexText(budget as Passage)).toBe(`Trip › Budget\n${sentence('C1')}`);
  });

  it('gives every fine passage a coarse location that contains it', () => {
    const byId = new Map(passages.map((passage) => [passage.id, passage]));
    expect(fine(passages).length).toBeGreaterThan(0);
    for (const passage of fine(passages)) {
      const location = byId.get(passage.locationId) as Passage;
      expect(location.granularity).toBe('coarse');
      expect(passage.span.start).toBeGreaterThanOrEqual(location.span.start);
      expect(passage.span.end).toBeLessThanOrEqual(location.span.end);
      expect(location.text).toContain(passage.text);
    }
    for (const passage of coarse(passages)) {
      expect(passage.locationId).toBe(passage.id);
    }
  });

  it('covers every sentence with at least one fine passage', () => {
    const fineText = fine(passages)
      .map((passage) => passage.text)
      .join('\n');
    for (const label of ['A1', 'A2', 'A3', 'B1', 'B2', 'C1']) {
      expect(fineText).toContain(sentence(label));
    }
  });

  it('carries the page of the block a passage starts in', () => {
    const second = coarse(passages).find((passage) => passage.text.startsWith('B1'));
    expect(second?.span.page).toBe(2);
  });
});

describe('segmentDocument edge cases', () => {
  it('keeps table rows whole and packs them by token budget', () => {
    const rows = Array.from({ length: 6 }, (_, index) => ({
      kind: 'row' as const,
      text: `Round: ${index + 1}; Grand Prix: Example Grand Prix; Venue: Somewhere`,
    }));
    const { passages } = segmentDocument('table', { metadata: {}, blocks: rows }, config);
    const packed = coarse(passages);
    expect(packed.length).toBeGreaterThan(1);
    expect(packed.flatMap((passage) => passage.text.split('\n'))).toEqual(
      rows.map((row) => row.text),
    );
  });

  it('splits text with no sentence structure at whitespace instead of mid-word', () => {
    const words = Array.from({ length: 120 }, (_, index) => `token${index}`);
    const { passages } = segmentDocument(
      'blob',
      { metadata: {}, blocks: [{ kind: 'paragraph', text: words.join(' ') }] },
      config,
    );
    const packed = coarse(passages);
    expect(packed.length).toBeGreaterThan(1);
    expect(packed.flatMap((passage) => passage.text.split(' '))).toEqual(words);
  });

  it('counts the spaces between sentences toward the maximum', () => {
    // Forty characters is exactly ten estimated tokens, so rounding each sentence up leaves
    // no slack to absorb the separators.
    const sentences = Array.from(
      { length: 8 },
      (_, index) => `Sentence ${index} `.padEnd(39, 'x') + '.',
    );
    const { passages } = segmentDocument(
      'exact',
      { metadata: {}, blocks: [{ kind: 'paragraph', text: sentences.join(' ') }] },
      config,
    );
    expect(coarse(passages)).toHaveLength(3);
    for (const passage of coarse(passages)) {
      expect(passage.tokenEstimate).toBeLessThanOrEqual(config.coarseMaxTokens);
    }
  });

  it('merges a short trailing stub into the passage before it', () => {
    const { passages } = segmentDocument(
      'stub',
      {
        metadata: {},
        blocks: [
          { kind: 'paragraph', text: [sentence('A1'), sentence('A2')].join(' ') },
          { kind: 'paragraph', text: 'Short tail.' },
        ],
      },
      config,
    );
    expect(coarse(passages)).toHaveLength(1);
    expect(coarse(passages)[0].text).toContain('Short tail.');
  });

  it('produces nothing for an empty document', () => {
    expect(segmentDocument('empty', { metadata: {}, blocks: [] }, config)).toEqual({
      passages: [],
      tokenEstimate: 0,
    });
  });
});
