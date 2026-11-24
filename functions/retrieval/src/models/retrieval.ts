export type ContextScope = 'session' | 'app' | 'personal';

export type SourceOrigin = 'file' | 'app-state' | 'note';

export interface SourceDocument {
  id: string;
  name: string;
  origin: SourceOrigin;
  mediaType: string;
  scope: ContextScope;
  appId?: string;
  addedAt: number;
  tokenEstimate: number;
  metadata: Record<string, string>;
}

export type BlockKind = 'heading' | 'paragraph' | 'row';

export interface ExtractedBlock {
  kind: BlockKind;
  text: string;
  level?: number;
  page?: number;
}

export interface ExtractedDocument {
  blocks: ExtractedBlock[];
  metadata: Record<string, string>;
}

// Offsets index the source's normalized text: blocks joined in reading order. That text is not
// stored; the offsets place and order passages within their source.
export interface SourceSpan {
  sourceId: string;
  start: number;
  end: number;
  page?: number;
  section?: string;
}

export type Granularity = 'fine' | 'coarse';

export interface Passage {
  id: string;
  granularity: Granularity;
  // The coarse passage this one resolves to; a coarse passage is its own location.
  locationId: string;
  span: SourceSpan;
  text: string;
  tokenEstimate: number;
}

export interface RetrievalQuery {
  text: string;
  scopes: ContextScope[];
  appId?: string;
  sourceIds?: string[];
  budgetTokens?: number;
}

export interface RetrieverHit {
  passageId: string;
  score: number;
}

export interface LocationHit {
  locationId: string;
  score: number;
  matches: SourceSpan[];
}

export type RetrieverName = 'lexical' | 'dense';

export interface Candidate {
  location: Passage;
  fusedScore: number;
  // matches: the spans of every lexical hit that collapsed onto this location.
  lexical?: { rank: number; score: number; matches: SourceSpan[] };
  dense?: { rank: number; score: number };
}

export interface RankedCandidate extends Candidate {
  relevance: number;
}

export interface Evidence {
  ref: string;
  sourceId: string;
  sourceName: string;
  span: SourceSpan;
  text: string;
  // 1 is the most relevant; presentation order is separate. In 'full' mode nothing is ranked:
  // rank is reading position and relevance is 1.
  rank: number;
  relevance: number;
  retrievers: RetrieverName[];
}

// full: everything permitted fit the budget and is returned unranked. retrieved: passages were
// ranked and selected. empty: nothing is permitted, the query is blank, or nothing qualified.
export type EvidenceMode = 'empty' | 'full' | 'retrieved';

export interface RetrievalDiagnostics {
  lexicalHits: number;
  denseHits: number;
  fused: number;
  selected: number;
  notes: string[];
}

export interface EvidencePack {
  query: string;
  mode: EvidenceMode;
  items: Evidence[];
  tokenEstimate: number;
  diagnostics: RetrievalDiagnostics;
}
