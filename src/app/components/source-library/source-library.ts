import { Component, computed, inject, input, OnInit } from '@angular/core';
import { RetrievalService, ContextScope, KnowledgeSourceStatus } from '../../services/core/retrieval';
import { ContextService } from '../../services/core/context';
import { MicroAppRegistryService } from '../../services/core/micro-app-registry';

@Component({
  selector: 'app-source-library',
  templateUrl: './source-library.html',
  styleUrl: './source-library.scss',
})
export class SourceLibrary implements OnInit {
  readonly compact = input(false);
  readonly appId = input<string | null>(null);
  readonly viewScope = input<'all' | 'space' | 'app'>('all');
  readonly hidePersonalNotes = input(false);
  protected readonly retrieval = inject(RetrievalService);
  private readonly context = inject(ContextService);
  protected readonly registry = inject(MicroAppRegistryService);
  protected readonly sources = computed(() => this.retrieval.sources().filter(source =>
    (!this.compact() || source.scope !== 'app' || source.appId === this.appId()) &&
    (this.viewScope() === 'all' || (this.viewScope() === 'app' ? source.scope === 'app' && source.appId === this.appId() : source.scope !== 'app')) &&
    (!this.hidePersonalNotes() || !source.id.startsWith('personal-note-'))));
  protected readonly showEmpty = computed(() => !this.compact() && !this.sources().length && !this.retrieval.error() &&
    !this.retrieval.refreshing() && !this.context.items().some(item => item.kind === 'intent'));
  ngOnInit(): void { void this.retrieval.refresh(); }
  protected label(source: KnowledgeSourceStatus): string {
    return ({ indexing: 'Reading', ready: 'Ready', 'lexical-only': 'Ready', unsupported: 'Unsupported file', error: 'Could not read' })[source.phase];
  }
  protected scopeValue(source: KnowledgeSourceStatus): string {
    return source.scope === 'app' ? `app:${source.appId}` : source.scope ?? 'session';
  }
  protected changeScope(source: KnowledgeSourceStatus, event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    void this.retrieval.moveSource(source.id, value.startsWith('app:') ? 'app' : value as ContextScope,
      value.startsWith('app:') ? value.slice(4) : undefined);
    // Keep the original value until the server confirms the move.
    (event.target as HTMLSelectElement).value = this.scopeValue(source);
  }
  protected remove(source: KnowledgeSourceStatus): void {
    const attached = this.context.items().some(item => item.id === source.id);
    if (attached) this.context.removeItem(source.id);
    if (!attached || source.scope && source.scope !== 'session') void this.retrieval.removeSource(source.id);
  }
}
