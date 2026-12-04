import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { PersonalNotesService } from './personal-notes';
import { RetrievalService } from './retrieval';

describe('personal notes', () => {
  let retrieval: { ingestFile: ReturnType<typeof vi.fn>; removeSource: ReturnType<typeof vi.fn> };
  beforeEach(() => {
    localStorage.removeItem('inscribe.personal-notes.v1');
    retrieval = { ingestFile: vi.fn().mockResolvedValue(undefined), removeSource: vi.fn().mockResolvedValue(true) };
    TestBed.configureTestingModule({ providers: [{ provide: RetrievalService, useValue: retrieval }] });
  });
  afterEach(() => { vi.restoreAllMocks(); localStorage.removeItem('inscribe.personal-notes.v1'); });
  it('persists original note text and updates the same personal source when edited', async () => {
    const notes = TestBed.inject(PersonalNotesService);
    await notes.save('I prefer metric units.');
    const id = notes.notes()[0].id;
    expect(id.startsWith('personal-note-')).toBe(true);
    expect(retrieval.ingestFile).toHaveBeenCalledWith(expect.any(File), id, { scope: 'personal' });
    await notes.save('I prefer metric units and a dark theme.', id);
    expect(notes.notes()).toHaveLength(1);
    const restored = TestBed.runInInjectionContext(() => new PersonalNotesService());
    expect(restored.notes()[0].text).toBe('I prefer metric units and a dark theme.');
    expect(restored.notes()[0].id).toBe(id);
  });
  it('keeps the original editable text if indexing or removing its remote source fails', async () => {
    const notes = TestBed.inject(PersonalNotesService);
    retrieval.ingestFile.mockRejectedValueOnce(new Error('offline'));
    await expect(notes.save('A personal preference')).rejects.toThrow('offline');
    expect(notes.notes()[0].text).toBe('A personal preference');
    const id = notes.notes()[0].id;
    retrieval.removeSource.mockResolvedValueOnce(false);
    await expect(notes.remove(id)).rejects.toThrow('Could not remove'); expect(notes.notes()).toHaveLength(1);
    await notes.remove(id); expect(notes.notes()).toHaveLength(0);
  });
  it('does not claim a note was saved when local persistence fails', async () => {
    const notes = TestBed.inject(PersonalNotesService);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage full'); });
    await expect(notes.save('Keep this draft')).rejects.toThrow('Storage full');
    expect(notes.notes()).toHaveLength(0); expect(retrieval.ingestFile).not.toHaveBeenCalled();
  });
});
