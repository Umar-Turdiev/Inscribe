import { Component, inject, signal } from '@angular/core';
import { PersonalNote, PersonalNotesService } from '../../services/core/personal-notes';
import { RetrievalService } from '../../services/core/retrieval';

@Component({
  selector: 'app-personal-notes',
  template: `<section class="notes" aria-label="Personal notes">
    <header><h3>About you</h3><button type="button" (click)="edit()" [disabled]="busy()" aria-label="Add personal note">+ Add note</button></header>
    @if (editing()) {
      <form (submit)="save($event)">
        <textarea aria-label="Personal note" [value]="draft()" (input)="draft.set($any($event.target).value)" maxlength="5000" rows="4" placeholder="Preferences, routines, or context for your apps" [disabled]="busy()"></textarea>
        <div class="actions"><button type="submit" [disabled]="busy() || !draft().trim()">{{ busy() ? 'Saving…' : 'Save note' }}</button><button type="button" (click)="cancel()" [disabled]="busy()">Cancel</button>
          @if (noteId()) { <button type="button" class="delete" (click)="remove()" [disabled]="busy()">Delete</button> }
        </div>
      </form>
    }
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
    @for (note of notes.notes(); track note.id) {
      <button type="button" class="note" (click)="edit(note)" [disabled]="busy()" [attr.aria-label]="'Edit note: ' + title(note)"><strong>{{ title(note) }}</strong><span>{{ status(note) }}</span></button>
    } @empty { @if (!editing()) { <p class="hint">Preferences and context shared across your apps.</p> } }
  </section>`,
  styles: `:host{display:block}.notes{display:grid;gap:8px;margin-bottom:14px}header{display:flex;align-items:center;justify-content:space-between;gap:8px}h3{font-size:13px;font-weight:550;color:#aaa;margin:0}button,textarea{font:inherit;color:#eee;border:0}button{min-height:44px;border-radius:999px;background:rgb(255 255 255 / 6%);padding:0 12px;font-size:12px;cursor:pointer}button:disabled{opacity:.5;cursor:default}.note{display:grid;align-content:center;gap:4px;text-align:left;padding:12px 14px;border-radius:20px;min-width:0}.note strong{font-size:13px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.note span,.hint{font-size:11px;color:#999;line-height:1.5}.hint{margin:0}form{display:grid;gap:8px}textarea{width:100%;box-sizing:border-box;border-radius:20px;background:var(--faux-glass-bg);padding:12px;resize:vertical;min-height:96px;font-size:13px;line-height:1.5}.actions{display:flex;gap:6px;flex-wrap:wrap}.actions button:first-child{background:#eee;color:#111}.delete{margin-left:auto;color:#dcb0a4}.error{font-size:12px;line-height:1.5;margin:0;color:#d5b6a6}button:focus-visible,textarea:focus-visible{outline:2px solid #eee;outline-offset:2px}`,
})
export class PersonalNotes {
  protected readonly notes = inject(PersonalNotesService);
  private readonly retrieval = inject(RetrievalService);
  protected readonly editing = signal(false);
  protected readonly noteId = signal<string | null>(null);
  protected readonly draft = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected title(note: PersonalNote) { return note.text.split('\n')[0]; }
  protected status(note: PersonalNote) {
    const phase = this.retrieval.sources().find(source => source.id === note.id)?.phase;
    return phase === 'ready' || phase === 'lexical-only' ? 'Ready for your apps' : phase === 'indexing' ? 'Preparing for your apps…' : 'Saved on this device';
  }
  protected edit(note?: PersonalNote) { this.noteId.set(note?.id ?? null); this.draft.set(note?.text ?? ''); this.error.set(''); this.editing.set(true); }
  protected cancel() { this.editing.set(false); this.noteId.set(null); this.draft.set(''); }
  protected async save(event: Event) {
    event.preventDefault(); if (this.busy()) return;
    this.busy.set(true); this.error.set('');
    try { await this.notes.save(this.draft(), this.noteId() ?? undefined); this.cancel(); }
    catch (error) { this.error.set(error instanceof Error ? error.message : 'Could not save this note.'); }
    finally { this.busy.set(false); }
  }
  protected async remove() {
    const id = this.noteId(); if (!id || this.busy()) return;
    this.busy.set(true); this.error.set('');
    try { await this.notes.remove(id); this.cancel(); }
    catch (error) { this.error.set(error instanceof Error ? error.message : 'Could not remove this note.'); }
    finally { this.busy.set(false); }
  }
}
