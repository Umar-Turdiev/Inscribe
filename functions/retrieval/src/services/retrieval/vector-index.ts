import { RetrieverHit } from '../../models/retrieval';

// Exhaustive cosine search. A personal library is thousands of passages, not millions, so an
// exact scan stays in the low milliseconds and has no recall loss to tune.
export class VectorIndex {
  private readonly vectors = new Map<string, Float32Array>();

  // Number of stored vectors.
  get size(): number {
    return this.vectors.size;
  }

  // A passage's stored vector, at unit length; undefined when none is stored.
  get(id: string): Float32Array | undefined {
    return this.vectors.get(id);
  }

  // Stores a passage's vector at unit length, so search can score with a plain dot product.
  add(id: string, vector: Float32Array): void {
    this.vectors.set(id, normalize(vector));
  }

  // Forgets one passage's vector.
  remove(id: string): void {
    this.vectors.delete(id);
  }

  // Forgets every vector.
  clear(): void {
    this.vectors.clear();
  }

  // Returns the topK passages closest to the query vector by cosine similarity. accept runs
  // inside the scan, so a passage it rejects is never scored.
  search(query: Float32Array, topK: number, accept?: (id: string) => boolean): RetrieverHit[] {
    const target = normalize(query);
    const hits: RetrieverHit[] = [];

    for (const [passageId, vector] of this.vectors) {
      // A vector of another length came from a different model and cannot be compared.
      if (vector.length !== target.length || (accept && !accept(passageId)))
        continue;
      // Both vectors have unit length, so their dot product is the cosine.
      hits.push({ passageId, score: dot(vector, target) });
    }

    return hits
      .sort(
        (left, right) => right.score - left.score || left.passageId.localeCompare(right.passageId),
      )
      .slice(0, topK);
  }
}

// The sum of the products of matching components.
function dot(left: Float32Array, right: Float32Array): number {
  let sum = 0;
  for (let index = 0; index < left.length; index += 1) sum += left[index] * right[index];

  return sum;
}

// Scales a vector to unit length. A zero vector has no direction and is returned as a copy.
function normalize(vector: Float32Array): Float32Array {
  let sum = 0;
  for (const value of vector) sum += value * value;
  const norm = Math.sqrt(sum);

  return norm > 0 ? vector.map((value) => value / norm) : vector.slice();
}
