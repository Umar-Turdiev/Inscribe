import { Tokenizer, createTokenizer } from './tokenizer';

// A text to embed and, for a document, the title it is filed under: its heading path or file name.
export interface EmbeddingInput {
  text: string;
  title?: string;
}

// Turns text into vectors. Documents and queries are separate calls because some models encode
// the two roles differently; embedDocuments returns one vector per input, in input order.
export interface EmbeddingProvider {
  readonly id: string;
  embedDocuments(inputs: EmbeddingInput[]): Promise<Float32Array[]>;
  embedQuery(text: string): Promise<Float32Array>;
}

// Signed feature hashing over words and character trigrams. It captures surface overlap, not
// meaning: use it offline, in tests, and as the baseline a real embedding model has to beat.
export class HashingEmbeddingProvider implements EmbeddingProvider {
  readonly id: string;
  private readonly tokenizer: Tokenizer = createTokenizer({ stopwords: true, stem: true });

  // dimensions: vector length. More slots mean fewer hash collisions.
  constructor(private readonly dimensions = 256) {
    this.id = `hashing-${dimensions}`;
  }

  // Embeds each document with its title in front, the way the lexical index reads it.
  embedDocuments(inputs: EmbeddingInput[]): Promise<Float32Array[]> {
    return Promise.resolve(
      inputs.map((input) => this.embed(input.title ? `${input.title}\n${input.text}` : input.text)),
    );
  }

  // Embeds a query exactly like a document: hashing has no notion of roles.
  embedQuery(text: string): Promise<Float32Array> {
    return Promise.resolve(this.embed(text));
  }

  // Counts every token (weight 1) and its character trigrams (0.5 each), then hashes the counts
  // into a fixed-size vector. Trigrams let near spellings such as "Lisbon" and "Lisboa" overlap.
  private embed(text: string): Float32Array {
    return this.hashFeatures(this.countFeatures(text));
  }

  // The weight of every feature in the text, keyed by token or "#" plus trigram.
  private countFeatures(text: string): Map<string, number> {
    const counts = new Map<string, number>();
    for (const token of this.tokenizer(text)) {
      this.bump(counts, token, 1);
      // ^ and $ mark the word's edges, so "^li" (a start) differs from "li" inside a word.
      const padded = `^${token}$`;
      for (let index = 0; index + 3 <= padded.length; index += 1) {
        this.bump(counts, `#${padded.slice(index, index + 3)}`, 0.5);
      }
    }

    return counts;
  }

  // Hashes the feature weights into a fixed-size vector. Each feature lands in one slot chosen
  // by its hash, with a sign taken from the hash's lowest bit, so unrelated features that collide
  // tend to cancel instead of piling up. 1 + log(count) damps a word repeated many times.
  private hashFeatures(counts: Map<string, number>): Float32Array {
    const vector = new Float32Array(this.dimensions);
    for (const [feature, weight] of counts) {
      const hash = fnv1a(feature);
      const sign = hash & 1 ? 1 : -1;
      vector[(hash >>> 1) % this.dimensions] += sign * (1 + Math.log(weight));
    }

    return vector;
  }

  // Adds weight to a feature's running count.
  private bump(counts: Map<string, number>, feature: string, weight: number): void {
    counts.set(feature, (counts.get(feature) ?? 0) + weight);
  }
}

// 32-bit FNV-1a: a fast, deterministic hash that spreads short strings well.
function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }

  return hash >>> 0;
}
