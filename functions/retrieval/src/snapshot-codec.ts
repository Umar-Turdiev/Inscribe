import { Passage, SourceDocument } from './models/retrieval';
import { SourceSnapshot } from './services/retrieval/retrieval-pipeline';

// Raised whenever the stored shape changes, so an old snapshot is refused instead of misread.
const FORMAT = 1;

interface StoredSnapshot {
  format: number;
  source: SourceDocument;
  passages: Passage[];
  // Each vector's float32 values, little-endian, in base64.
  vectors: Record<string, string>;
}

// Serializes a snapshot as JSON. Vectors are packed as their float32 bytes, which keeps them
// exact and takes far less room than JSON numbers.
export function encodeSnapshot(snapshot: SourceSnapshot): Buffer {
  const vectors: Record<string, string> = {};
  for (const [passageId, vector] of Object.entries(snapshot.vectors)) {
    vectors[passageId] = packVector(vector);
  }
  const stored: StoredSnapshot = {
    format: FORMAT,
    source: snapshot.source,
    passages: snapshot.passages,
    vectors,
  };

  return Buffer.from(JSON.stringify(stored), 'utf8');
}

// Reads a snapshot written by encodeSnapshot. Throws on any other format version.
export function decodeSnapshot(data: Uint8Array): SourceSnapshot {
  const stored = JSON.parse(
    Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('utf8'),
  ) as StoredSnapshot;
  if (stored.format !== FORMAT)
    throw new Error(`Unsupported snapshot format: ${String(stored.format)}.`);
  const vectors: Record<string, Float32Array> = {};
  for (const [passageId, packed] of Object.entries(stored.vectors)) {
    vectors[passageId] = unpackVector(packed);
  }

  return { source: stored.source, passages: stored.passages, vectors };
}

// Little-endian is written explicitly, so the bytes mean the same on any machine.
function packVector(vector: Float32Array): string {
  const bytes = Buffer.alloc(vector.length * 4);
  vector.forEach((value, index) => bytes.writeFloatLE(value, index * 4));

  return bytes.toString('base64');
}

function unpackVector(packed: string): Float32Array {
  const bytes = Buffer.from(packed, 'base64');
  const vector = new Float32Array(bytes.length / 4);
  for (let index = 0; index < vector.length; index += 1) {
    vector[index] = bytes.readFloatLE(index * 4);
  }

  return vector;
}
