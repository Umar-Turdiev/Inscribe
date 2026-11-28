import { Injectable, inject, signal } from '@angular/core';
import { RetrievalService } from './retrieval';

export interface PersonalNote { id: string; text: string; updatedAt: number }
const KEY = 'inscribe.personal-notes.v1';

@Injectable({ providedIn: 'root' })
export class PersonalNotesService {
  private readonly retrieval = inject(RetrievalService);
  readonly notes = signal<PersonalNote[]>(this.load());

  private load(): PersonalNote[] {
    try {
      const notes: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
      return Array.isArray(notes) ? notes.filter((note): note is PersonalNote => note && typeof note.id === 'string' &&
        /^personal-note-[a-zA-Z0-9-]+$/.test(note.id) && typeof note.text === 'string' && note.text.length <= 5000 && Number.isFinite(note.updatedAt)).slice(0, 20) : [];
    } catch { return []; }
  }
  private persist(notes: PersonalNote[]) {
    localStorage.setItem(KEY, JSON.stringify(notes));
    this.notes.set(notes);
  }
  async save(text: string, id?: string): Promise<void> {
    const value = text.trim();
    if (!value || value.length > 5000) throw new Error('Write a note of up to 5,000 characters.');
    if (!id && this.notes().length >= 20) throw new Error('You can keep up to 20 personal notes.');
    const note = { id: id ?? 'personal-note-' + crypto.randomUUID(), text: value, updatedAt: Date.now() };
    this.persist([note, ...this.notes().filter(item => item.id !== note.id)]);
    const name = value.split('\n')[0].slice(0, 60).replace(/[\\/:*?"<>|]/g, '') || 'Personal note';
    await this.retrieval.ingestFile(new File([value], name + '.md', { type: 'text/markdown' }), note.id, { scope: 'personal' });
  }
  async remove(id: string): Promise<void> {
    const removed = await this.retrieval.removeSource(id);
    if (!removed) throw new Error('Could not remove the saved note. Try again.');
    this.persist(this.notes().filter(note => note.id !== id));
  }
}
