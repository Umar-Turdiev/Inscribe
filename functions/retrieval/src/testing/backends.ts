import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { CloudRepository } from '../cloud-repository';
import { MemoryRepository } from '../memory-repository';
import { KnowledgeRepository } from '../repository';

// The project and bucket `npm run test:emulators` runs against. A demo- project needs no
// credentials and never reaches a real Google Cloud project.
export const EMULATOR_PROJECT = 'demo-inscribe';
export const EMULATOR_BUCKET = 'demo-inscribe.appspot.com';

// A repository implementation the shared tests run against, with the storage views they need.
export interface Backend {
  readonly name: string;
  // A fresh, empty repository on the given clock.
  create(now?: () => number): Promise<KnowledgeRepository>;
  // How many snapshots storage holds; leftovers would mean a request failed to clean up.
  snapshotCount(): Promise<number>;
  // Deletes every stored snapshot, as if storage had lost them.
  dropSnapshots(): Promise<void>;
}

// Whether the Firestore and Storage emulators are running, as `npm run test:emulators` arranges.
export const emulatorsRunning =
  !!process.env['FIRESTORE_EMULATOR_HOST'] && !!process.env['FIREBASE_STORAGE_EMULATOR_HOST'];

// Memory always; Firestore and Cloud Storage as well when their emulators are running.
export function backends(): Backend[] {
  return emulatorsRunning ? [memoryBackend(), cloudBackend()] : [memoryBackend()];
}

export function memoryBackend(): Backend {
  let repository: MemoryRepository | undefined;
  const snapshots = (): Map<string, Buffer> => repository?.['snapshots'] ?? new Map();

  return {
    name: 'memory',
    async create(now) {
      repository = new MemoryRepository(now);

      return repository;
    },
    async snapshotCount() {
      return snapshots().size;
    },
    async dropSnapshots() {
      snapshots().clear();
    },
  };
}

// The emulators' Firestore and bucket, emptied.
export async function emptyEmulatorStorage() {
  const app =
    getApps().find((existing) => existing.name === 'emulator-tests') ??
    initializeApp({ projectId: EMULATOR_PROJECT }, 'emulator-tests');
  const firestore = getFirestore(app);
  const bucket = getStorage(app).bucket(EMULATOR_BUCKET);
  await clearFirestore();
  await bucket.deleteFiles({ force: true });

  return { firestore, bucket };
}

export function cloudBackend(): Backend {
  let bucket: Awaited<ReturnType<typeof emptyEmulatorStorage>>['bucket'] | undefined;

  return {
    name: 'cloud emulators',
    async create(now) {
      const storage = await emptyEmulatorStorage();
      bucket = storage.bucket;

      return new CloudRepository({ ...storage, sessionTtlHours: 24, now });
    },
    async snapshotCount() {
      const [files] = await bucket!.getFiles();

      return files.length;
    },
    async dropSnapshots() {
      await bucket!.deleteFiles({ force: true });
    },
  };
}

// Deletes every document in the emulator's database, through its REST endpoint for that.
async function clearFirestore(): Promise<void> {
  const host = process.env['FIRESTORE_EMULATOR_HOST'];
  const response = await fetch(
    `http://${host}/emulator/v1/projects/${EMULATOR_PROJECT}/databases/(default)/documents`,
    { method: 'DELETE' },
  );
  if (!response.ok)
    throw new Error(`Clearing the Firestore emulator failed with status ${response.status}.`);
}
