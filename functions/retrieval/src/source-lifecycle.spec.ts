import { KnowledgeService } from './knowledge-service';
import { MemoryRepository } from './memory-repository';
import { RetrievalPipeline } from './services/retrieval/retrieval-pipeline';
import { HashingEmbeddingProvider } from './services/retrieval/embedding-provider';

describe('saved source ownership', () => {
  const caller = { tenant: 'me', sessionId: 'chat' };
  function setup() {
    const embedder = new HashingEmbeddingProvider();
    const embed = vi.spyOn(embedder, 'embedDocuments');
    const repository = new MemoryRepository();
    const service = new KnowledgeService({ repository, createPipeline: () => new RetrievalPipeline({ embedder }) });
    return { service, repository, embed };
  }

  it('moves a conversation file to its app and library without re-embedding', async () => {
    const { service, embed } = setup();
    await service.ingestFile(caller, { id: 'lease', name: 'lease.txt', type: 'text/plain', scope: 'session', content: Buffer.from('Rent is $800 monthly.') });
    expect(embed).toHaveBeenCalledTimes(1);
    const moved = await service.moveSource(caller, 'lease', 'app', 'budget');
    expect(moved).toMatchObject({ scope: 'app', appId: 'budget', updatedAt: expect.any(Number) });
    expect((await service.retrieve(caller, { text: 'rent', scopes: ['app'], appId: 'water' })).items).toEqual([]);
    expect((await service.retrieve(caller, { text: 'rent', scopes: ['app'], appId: 'budget' })).items[0].text).toContain('$800');
    await service.moveSource(caller, 'lease', 'personal');
    expect((await service.retrieve({ ...caller, sessionId: 'next' }, { text: 'rent', scopes: ['personal'] })).items).toHaveLength(1);
    expect(embed).toHaveBeenCalledTimes(1);
    await service.removeSource(caller, 'lease');
    expect(await service.sources(caller)).toEqual([]);
  });

  it('rejects moving another user or session source, and app scope without an app', async () => {
    const { service } = setup();
    await service.ingestFile(caller, { id: 'doc', name: 'doc.txt', type: 'text/plain', scope: 'session', content: Buffer.from('Private notes') });
    await expect(service.moveSource({ tenant: 'stranger', sessionId: 'chat' }, 'doc', 'personal')).rejects.toThrow('not found');
    await expect(service.moveSource({ tenant: 'me', sessionId: 'other' }, 'doc', 'personal')).rejects.toThrow('not found');
    await expect(service.moveSource(caller, 'doc', 'app')).rejects.toThrow('app id');
  });

  it('reports files with no extractable text instead of claiming they are ready', async () => {
    const { service } = setup();
    expect(await service.ingestFile(caller, { id: 'empty', name: 'empty.txt', type: 'text/plain', scope: 'session', content: Buffer.from('') }))
      .toMatchObject({ phase: 'unsupported', detail: expect.stringContaining('No readable text') });
  });
});
