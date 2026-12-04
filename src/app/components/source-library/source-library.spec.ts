import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { SourceLibrary } from './source-library';
import { RetrievalService, KnowledgeSourceStatus } from '../../services/core/retrieval';
import { ContextService } from '../../services/core/context';
import { MicroAppRegistryService } from '../../services/core/micro-app-registry';

describe('source library states', () => {
  let retrieval: { sources: ReturnType<typeof signal<KnowledgeSourceStatus[]>>; error: ReturnType<typeof signal<string>>; refreshing: ReturnType<typeof signal<boolean>>; refresh: ReturnType<typeof vi.fn>; moveSource: ReturnType<typeof vi.fn> };
  beforeEach(() => {
    retrieval = { sources: signal<KnowledgeSourceStatus[]>([]), error: signal(''), refreshing: signal(false), refresh: vi.fn().mockResolvedValue(undefined), moveSource: vi.fn().mockResolvedValue(undefined) };
    TestBed.configureTestingModule({ imports: [SourceLibrary], providers: [
      { provide: RetrievalService, useValue: retrieval },
      { provide: ContextService, useValue: { items: signal([]), removeItem: vi.fn() } },
      { provide: MicroAppRegistryService, useValue: { apps: signal([{ id: 'budget', title: 'Monthly budget' }]) } },
    ] });
  });
  it('shows one loading, error or empty state and keeps Retry usable', () => {
    const fixture = TestBed.createComponent(SourceLibrary); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.library-empty')).not.toBeNull();
    retrieval.refreshing.set(true); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.library-loading')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.library-empty')).toBeNull();
    retrieval.refreshing.set(false); retrieval.error.set('Could not load your saved sources. Try again.'); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.library-notice')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.library-empty')).toBeNull();
    retrieval.refresh.mockClear(); fixture.nativeElement.querySelector('.retry').click();
    expect(retrieval.refresh).toHaveBeenCalledOnce();
    retrieval.refreshing.set(true); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.retry').disabled).toBe(true);
  });
  it('retains file scope until a move is confirmed and keeps the full filename accessible', () => {
    retrieval.sources.set([{ id: 'file', name: 'A very long budget source filename.pdf', phase: 'lexical-only', scope: 'personal', detail: '' }]);
    const fixture = TestBed.createComponent(SourceLibrary); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('strong').title).toBe('A very long budget source filename.pdf');
    const select = fixture.nativeElement.querySelector('select') as HTMLSelectElement;
    select.value = 'app:budget'; select.dispatchEvent(new Event('change'));
    expect(retrieval.moveSource).toHaveBeenCalledWith('file', 'app', 'budget');
    expect(select.value).toBe('personal');
    expect(fixture.nativeElement.querySelector('.source-info small').textContent).toContain('Ready');
  });
  it('keeps the compact chat library quiet when no files are attached', () => {
    const fixture = TestBed.createComponent(SourceLibrary); fixture.componentRef.setInput('compact', true); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.library-empty')).toBeNull();
    expect(fixture.nativeElement.querySelector('.library-loading')).toBeNull();
    retrieval.error.set('Could not load saved sources.'); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.library-notice')).toBeNull();
  });
  it('separates app files from general files and avoids repeating personal notes in the file list', () => {
    retrieval.sources.set([
      { id: 'budget', name: 'Budget.csv', scope: 'app', appId: 'budget', phase: 'ready', detail: '' },
      { id: 'water', name: 'Water.csv', scope: 'app', appId: 'water', phase: 'ready', detail: '' },
      { id: 'general', name: 'Preferences.txt', scope: 'personal', phase: 'ready', detail: '' },
      { id: 'personal-note-example', name: 'About me.md', scope: 'personal', phase: 'ready', detail: '' },
    ]);
    const fixture = TestBed.createComponent(SourceLibrary);
    fixture.componentRef.setInput('viewScope', 'app'); fixture.componentRef.setInput('appId', 'budget'); fixture.detectChanges();
    expect([...fixture.nativeElement.querySelectorAll('strong')].map((el: any) => el.textContent)).toEqual(['Budget.csv']);
    fixture.componentRef.setInput('viewScope', 'space'); fixture.componentRef.setInput('hidePersonalNotes', true); fixture.detectChanges();
    expect([...fixture.nativeElement.querySelectorAll('strong')].map((el: any) => el.textContent)).toEqual(['Preferences.txt']);
  });
});
