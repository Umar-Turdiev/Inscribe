import { signal } from '@angular/core';
import { ContextService } from './context';

describe('attachment lifecycle', () => {
  it('passes actual File objects to indexing and removes only temporary sources on clear', () => {
    const retrieval = { ingestFile: vi.fn(), removeSource: vi.fn(), sources: signal<any[]>([]) };
    const context = new ContextService(retrieval as any);
    const file = new File(['rent: 800'], 'budget.txt', { type: 'text/plain' });
    context.addFiles([file]);
    const id = context.items()[0].id;
    expect(retrieval.ingestFile).toHaveBeenCalledWith(file, id);
    retrieval.sources.set([{ id, scope: 'app', appId: 'budget' }]);
    context.clear();
    expect(retrieval.removeSource).not.toHaveBeenCalled();
    context.addFiles([file]);
    const temporary = context.items()[0].id;
    retrieval.sources.set([{ id: temporary, scope: 'session' }]);
    context.removeItem(temporary);
    expect(retrieval.removeSource).toHaveBeenCalledWith(temporary);
  });

  it('removes evicted attachments instead of leaving them searchable invisibly', () => {
    const retrieval = { ingestFile: vi.fn(), removeSource: vi.fn(), sources: signal<any[]>([]) };
    const context = new ContextService(retrieval as any);
    context.addFiles(Array.from({ length: 8 }, (_, i) => new File(['a'], `first-${i}.txt`)));
    const removed = context.items().slice(0, 6).map(item => item.id);
    context.addFiles(Array.from({ length: 8 }, (_, i) => new File(['b'], `next-${i}.txt`)));
    expect(context.items()).toHaveLength(10);
    expect(retrieval.removeSource.mock.calls.map(call => call[0])).toEqual(removed);
  });
  it('uploads drawer files directly into the selected app or personal library', () => {
    const retrieval = { ingestFile: vi.fn(), removeSource: vi.fn(), sources: signal<any[]>([]) };
    const context = new ContextService(retrieval as any);
    const file = new File(['data'], 'budget.csv', { type: 'text/csv' });
    context.addFiles([file], { scope: 'app', appId: 'budget' });
    expect(retrieval.ingestFile).toHaveBeenLastCalledWith(file, context.items()[0].id, { scope: 'app', appId: 'budget' });
    context.addFiles([file], { scope: 'personal' });
    expect(retrieval.ingestFile).toHaveBeenLastCalledWith(file, context.items().at(-1)!.id, { scope: 'personal' });
  });
  it('keeps a validated layout outline with its build intent', () => {
    const context = new ContextService();
    context.addIntent('Build a counter', { title:'Counter', columns:1, sections:[{id:'count',kind:'metric',label:'Count'}] });
    expect(context.items()[0].blueprint?.sections[0].label).toBe('Count');
    context.addIntent('Build another app', { title:'Bad', sections:'invalid' });
    expect(context.items()[1].blueprint).toBeUndefined();
  });
});
