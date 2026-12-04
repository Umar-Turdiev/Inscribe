import { App, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { TenantResolver, firebaseTenant, unverifiedTenant } from './auth';
import { CloudRepository } from './cloud-repository';
import { GeminiEmbeddingProvider } from './gemini-embedding';
import { RetrievalHandler, createHandler } from './handler';
import { KnowledgeService } from './knowledge-service';
import { MemoryRepository } from './memory-repository';
import { KnowledgeRepository } from './repository';
import { EmbeddingProvider } from './services/retrieval/embedding-provider';
import { PdfExtractor, PdfJsLike, PdfJsLoader } from './services/retrieval/pdf-extractor';
import { RetrievalPipeline } from './services/retrieval/retrieval-pipeline';
import { createDefaultExtractors } from './services/retrieval/text-extractor';
import { AppPersistence, AppStorageService, MemoryAppPersistence } from './app-storage';
import { CloudAppPersistence } from './cloud-app-storage';
import { Settings } from './settings';

// pdf.js ships only ES modules, so this CommonJS build loads it with import(). Its legacy
// build is the one meant for Node, where it runs without a worker.
export const loadPdfJs: PdfJsLoader = async () =>
  (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJsLike;

// Replacements for tests and local runs.
export interface AppOverrides {
  repository?: KnowledgeRepository;
  embedder?: EmbeddingProvider;
  resolveTenant?: TenantResolver;
  maxFileBytes?: number;
  appPersistence?: AppPersistence;
}

// Builds the HTTP function from its settings: storage, embedder, pipeline and auth.
export function createApp(settings: Settings, overrides: AppOverrides = {}): RetrievalHandler {
  const embedder =
    overrides.embedder ??
    new GeminiEmbeddingProvider({
      apiKey: settings.geminiApiKey,
      apiBaseUrl: settings.geminiApiBaseUrl,
    });
  const service = new KnowledgeService({
    repository: overrides.repository ?? createRepository(settings),
    // The pipeline KnowledgeBaseService builds, with PDF support always on: the opt-in there
    // only kept pdf.js out of the browser bundle.
    createPipeline: () =>
      new RetrievalPipeline({
        config: settings.retrievalConfig,
        embedder,
        extractors: [new PdfExtractor(loadPdfJs), ...createDefaultExtractors()],
      }),
  });

  return createHandler({
    service,
    resolveTenant: overrides.resolveTenant ?? createTenantResolver(settings),
    corsOrigins: settings.corsOrigins,
    maxFileBytes: overrides.maxFileBytes,
    appStorage: new AppStorageService(overrides.appPersistence ?? (settings.store === 'memory'
      ? new MemoryAppPersistence()
      : new CloudAppPersistence(getFirestore(firebaseApp()), getStorage(firebaseApp()).bucket(settings.bucket)))),
  });
}

function createRepository(settings: Settings): KnowledgeRepository {
  if (settings.store === 'memory')
    return new MemoryRepository();
  const app = firebaseApp();

  return new CloudRepository({
    firestore: getFirestore(app),
    bucket: getStorage(app).bucket(settings.bucket),
    sessionTtlHours: settings.sessionTtlHours,
  });
}

function createTenantResolver(settings: Settings): TenantResolver {
  if (settings.auth === 'none')
    return unverifiedTenant();
  const app = firebaseApp();

  return firebaseTenant((token) => getAuth(app).verifyIdToken(token));
}

// The default Firebase app. On Google Cloud it finds its project and credentials itself.
function firebaseApp(): App {
  return getApps().find((app) => app.name === '[DEFAULT]') ?? initializeApp();
}
