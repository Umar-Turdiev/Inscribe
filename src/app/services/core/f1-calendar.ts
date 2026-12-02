import { Injectable, inject } from '@angular/core';
import { RETRIEVAL_SETTINGS } from './retrieval';
export interface RaceCalendar {
  races: Array<{ id: string; season: number; round: number; name: string; location: string; circuit: string; timeZone: string; raceDate: string; startsAt: number | null; endsAt: number | null; url: string }>;
  fetchedAt: number; stale: boolean; warning?: string; source: string;
}
export function isRaceCalendar(value: unknown): value is RaceCalendar {
  if (!value || typeof value !== 'object') return false;
  const item = value as RaceCalendar;
  return Number.isFinite(item.fetchedAt) && typeof item.stale === 'boolean' && item.source === 'https://www.formula1.com/en/racing' && Array.isArray(item.races) && item.races.length > 0 && item.races.length <= 64 && item.races.every(race =>
    ['id','name','location','circuit','timeZone','raceDate','url'].every(key => typeof race[key as keyof typeof race] === 'string') &&
    /^https:\/\/www\.formula1\.com\/en\/racing\/\d{4}\/[a-z0-9-]+$/.test(race.url) && /^\d{4}-\d\d-\d\d$/.test(race.raceDate) &&
    Number.isFinite(race.season) && Number.isFinite(race.round) && (race.startsAt === null || Number.isFinite(race.startsAt)) && (race.endsAt === null || Number.isFinite(race.endsAt)));
}
const KEY = 'inscribe.official-f1-calendar.v1';
@Injectable({ providedIn: 'root' })
export class F1CalendarService {
  private readonly settings = inject(RETRIEVAL_SETTINGS);
  private pending: Promise<RaceCalendar> | null = null;
  private cached: RaceCalendar | null = this.restore();
  get(): Promise<RaceCalendar> {
    const age = this.cached ? Date.now() - this.cached.fetchedAt : Infinity;
    if (this.cached && age >= 0 && age < 6 * 3600000 && !this.cached.stale) return Promise.resolve(this.cached);
    return this.pending ??= this.load().finally(() => { this.pending = null; });
  }
  private restore(): RaceCalendar | null {
    try { const value: unknown = JSON.parse(localStorage.getItem(KEY) || 'null'); return isRaceCalendar(value) ? value : null; } catch { return null; }
  }
  private async load(): Promise<RaceCalendar> {
    try {
      if (!this.settings.functionUrl) throw new Error();
      const base = new URL(this.settings.functionUrl);
      if (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(base.hostname))) throw new Error();
      const response = await fetch(base.href.replace(/\/$/, '') + '/f1-calendar', { signal: AbortSignal.timeout(55000) });
      if (!response.ok) throw new Error();
      const value: unknown = await response.json();
      if (!isRaceCalendar(value)) throw new Error();
      this.cached = value;
      try { localStorage.setItem(KEY, JSON.stringify(value)); } catch { /* usable without cache */ }
      return value;
    } catch {
      if (this.cached) return { ...this.cached, stale: true, warning: 'Offline. Showing the last saved official calendar.' };
      throw new Error('The official F1 calendar could not be loaded. Please retry.');
    }
  }
}
