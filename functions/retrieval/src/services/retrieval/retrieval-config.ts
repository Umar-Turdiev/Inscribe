import { Granularity } from '../../models/retrieval';

// edges: strongest evidence first and last, weakest in the middle.
export type EvidenceOrder = 'edges' | 'descending' | 'ascending' | 'source';

export interface SegmentationConfig {
  coarseMaxTokens: number;
  // A coarse passage closes at the first block end once it holds this much.
  coarseMinTokens: number;
  // Units (sentences or table rows) per fine window, and how many units the window moves by.
  fineSentences: number;
  fineStride: number;
}

export interface LexicalConfig {
  enabled: boolean;
  granularity: Granularity;
  k1: number;
  b: number;
  topK: number;
  // Hits scoring below this fraction of the best lexical hit are dropped before fusion.
  minScoreRatio: number;
  stopwords: boolean;
  stem: boolean;
}

export interface DenseConfig {
  enabled: boolean;
  granularity: Granularity;
  topK: number;
}

export interface FusionConfig {
  // Each list contributes weight / (rrfK + rank); a larger rrfK flattens the lead of top ranks.
  rrfK: number;
  lexicalWeight: number;
  denseWeight: number;
  topK: number;
}

export interface RerankConfig {
  enabled: boolean;
  // Share of the final relevance taken from query-term coverage; the rest is the fusion score.
  coverageWeight: number;
}

export interface AssemblyConfig {
  budgetTokens: number;
  maxPassages: number;
  // Candidates below this fraction of the best candidate's relevance are not considered.
  minRelevanceRatio: number;
  // Jaccard overlap of terms at which a candidate counts as a copy of one already kept.
  duplicateThreshold: number;
  order: EvidenceOrder;
  // When everything permitted fits the budget, return all of it unranked.
  includeAllWhenFits: boolean;
}

export interface RetrievalConfig {
  segmentation: SegmentationConfig;
  lexical: LexicalConfig;
  dense: DenseConfig;
  fusion: FusionConfig;
  rerank: RerankConfig;
  assembly: AssemblyConfig;
}

export const DEFAULT_RETRIEVAL_CONFIG: RetrievalConfig = {
  segmentation: {
    coarseMaxTokens: 220,
    coarseMinTokens: 80,
    fineSentences: 3,
    fineStride: 2,
  },
  lexical: {
    enabled: true,
    granularity: 'fine',
    k1: 1.2,
    b: 0.75,
    topK: 40,
    minScoreRatio: 0.2,
    stopwords: true,
    stem: true,
  },
  dense: {
    enabled: true,
    granularity: 'coarse',
    topK: 20,
  },
  fusion: {
    rrfK: 60,
    lexicalWeight: 1,
    denseWeight: 1,
    topK: 16,
  },
  rerank: {
    enabled: true,
    coverageWeight: 0.4,
  },
  assembly: {
    budgetTokens: 1600,
    maxPassages: 8,
    minRelevanceRatio: 0.35,
    duplicateThreshold: 0.8,
    order: 'edges',
    includeAllWhenFits: true,
  },
};

export type RetrievalConfigOverrides = {
  [K in keyof RetrievalConfig]?: Partial<RetrievalConfig[K]>;
};

// Merges overrides into the defaults one section at a time, so overriding one setting keeps
// the other settings of its section.
export function resolveRetrievalConfig(overrides: RetrievalConfigOverrides = {}): RetrievalConfig {
  return {
    segmentation: { ...DEFAULT_RETRIEVAL_CONFIG.segmentation, ...overrides.segmentation },
    lexical: { ...DEFAULT_RETRIEVAL_CONFIG.lexical, ...overrides.lexical },
    dense: { ...DEFAULT_RETRIEVAL_CONFIG.dense, ...overrides.dense },
    fusion: { ...DEFAULT_RETRIEVAL_CONFIG.fusion, ...overrides.fusion },
    rerank: { ...DEFAULT_RETRIEVAL_CONFIG.rerank, ...overrides.rerank },
    assembly: { ...DEFAULT_RETRIEVAL_CONFIG.assembly, ...overrides.assembly },
  };
}

// A rough average for English text, used for budgeting only; it is not a model tokenizer.
export const CHARS_PER_TOKEN = 4;

// Estimated token count of a text, rounded up.
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}
