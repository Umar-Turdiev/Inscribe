/** Public official F1 schedule. No caller-controlled URL, credentials, or scraping execution. */
export interface F1Race {
  id: string; season: number; round: number; name: string; location: string;
  circuit: string; timeZone: string; raceDate: string; startsAt: number | null; endsAt: number | null; url: string;
}
export interface F1Calendar { races: F1Race[]; fetchedAt: number; stale: boolean; warning?: string; source: string }
const ORIGIN = 'https://www.formula1.com';
const SIX_HOURS = 6 * 60 * 60 * 1000;

/** Decode only JSON transport payloads; never evaluate scripts from the upstream page. */
export function flightObjects(html: string): unknown[] {
  let transport = '';
  for (const match of html.matchAll(/self\.__next_f\.push\((\[[\s\S]*?)\)<\/script>/g)) {
    try { const chunk = JSON.parse(match[1]); if (chunk[0] === 1 && typeof chunk[1] === 'string') transport += chunk[1]; } catch { /* non-data script */ }
  }
  const result: unknown[] = [];
  for (const match of transport.matchAll(/[\da-f]+:([\[{])/gi)) {
    const start = match.index! + match[0].length - 1;
    let depth = 0, quoted = false, escaped = false;
    for (let end = start; end < transport.length; end++) {
      const char = transport[end];
      if (quoted) { if (escaped) escaped = false; else if (char === '\\') escaped = true; else if (char === '"') quoted = false; }
      else if (char === '"') quoted = true;
      else if (char === '[' || char === '{') depth++;
      else if (char === ']' || char === '}') { if (--depth === 0) { try { result.push(JSON.parse(transport.slice(start, end+1))); } catch { /* malformed upstream record */ } break; } }
    }
  }
  return result;
}
function walk(value: unknown, visit: (item: Record<string, unknown>) => void): void {
  if (Array.isArray(value)) value.forEach(item => walk(item, visit));
  else if (value && typeof value === 'object') { visit(value as Record<string, unknown>); Object.values(value).forEach(item => walk(item, visit)); }
}
function text(value: unknown): string { return typeof value === 'string' ? value.slice(0, 180) : ''; }
function timestamp(time: unknown, offset: unknown): number | null {
  if (typeof time !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(time)) return null;
  const zone = /(?:Z|[+-]\d\d:\d\d)$/.test(time) ? '' : typeof offset === 'string' && /^[+-]\d\d:\d\d$/.test(offset) ? offset : null;
  if (zone === null) return null;
  const ms = Date.parse(time + zone); return Number.isFinite(ms) ? ms : null;
}
export function parseRace(html: string, url: string, season: number): F1Race | null {
  let result: F1Race | null = null;
  for (const root of flightObjects(html)) walk(root, item => {
    if (result || typeof item['meetingName'] !== 'string' || !Array.isArray(item['meetingSessions']) && !Array.isArray(item['sessions'])) return;
    const sessions = (item['meetingSessions'] || item['sessions']) as Record<string, unknown>[];
    const race = sessions.find(session => session['session'] === 'r' || session['sessionType'] === 'Race');
    const date = text(item['meetingEndDate']).slice(0, 10);
    if (!/^\d{4}-\d\d-\d\d$/.test(date)) return;
    result = { id: url.split('/').pop()! + '-' + season, season, round: Number(item['meetingNumber']) || 0,
      name: text(item['meetingName']), location: text(item['meetingCountryName']) || text(item['meetingLocation']),
      circuit: text(item['circuitShortName']), timeZone: text(item['meetingTimezone']), raceDate: date,
      startsAt: race?.['sessionStatus'] === 'TBC' ? null : timestamp(race?.['startTime'], race?.['gmtOffset']), endsAt: race?.['sessionStatus'] === 'TBC' ? null : timestamp(race?.['endTime'], race?.['gmtOffset']), url };
  });
  return result;
}
export function raceLinks(html: string, year: number): string[] {
  const paths = [...html.matchAll(new RegExp(`href="(/en/racing/${year}/[a-z0-9-]+)"`, 'g'))].map(match => match[1]);
  return [...new Set(paths)].filter(path => !path.includes('testing')).slice(0, 32).map(path => ORIGIN + path);
}
function childText(value: unknown): string {
  if (typeof value === 'string') return value.startsWith('$') ? '' : value;
  if (Array.isArray(value)) return value[0] === '$' ? childText(value[3]) : value.map(childText).join(' ');
  if (value && typeof value === 'object') return childText((value as Record<string, unknown>)['children']);
  return '';
}
/** The calendar still provides the date if a new race's detailed hub is not published yet. */
export function calendarDates(html: string, year: number): Map<string, F1Race> {
  const races = new Map<string, F1Race>(), months = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
  for (const root of flightObjects(html)) walk(root, item => {
    const href = item['href'];
    if (typeof href !== 'string' || !new RegExp(`^/en/racing/${year}/[a-z0-9-]+$`).test(href) || href.includes('testing')) return;
    const label = childText(item), dates = [...label.matchAll(/(\d{1,2})\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b/gi)];
    const last = dates.at(-1); if (!last) return;
    const slug = href.split('/').pop()!, name = slug.split('-').map(word => word[0].toUpperCase()+word.slice(1)).join(' ');
    const raceDate = `${year}-${String(months.indexOf(last[2].toUpperCase())+1).padStart(2,'0')}-${last[1].padStart(2,'0')}`;
    races.set(ORIGIN+href,{id:slug+'-'+year,season:year,round:Number(label.match(/ROUND\s+(\d+)/i)?.[1])||0,name:name+' Grand Prix',location:name,circuit:'',timeZone:'',raceDate,startsAt:null,endsAt:null,url:ORIGIN+href});
  });
  return races;
}
export class F1CalendarService {
  private cached: F1Calendar | null = null;
  private pending: Promise<F1Calendar> | null = null;
  constructor(private readonly request: typeof fetch = fetch, private readonly now: () => number = Date.now) {}
  get(): Promise<F1Calendar> {
    if (this.cached && this.now() - this.cached.fetchedAt < SIX_HOURS) return Promise.resolve(this.cached);
    return this.pending ??= this.load().finally(() => { this.pending = null; });
  }
  private async page(url: string): Promise<string> {
    const response = await this.request(url, { signal: AbortSignal.timeout(12000), redirect: 'error', headers: { Accept: 'text/html' } });
    if (!response.ok) throw new Error('Official calendar unavailable.');
    const reader = response.body?.getReader();
    if (!reader) throw new Error('Empty official calendar.');
    let size = 0; const chunks: Uint8Array[] = [];
    try { while (true) { const part = await reader.read(); if (part.done) break; size += part.value.length; if (size > 3_000_000) throw new Error('Official calendar response is too large.'); chunks.push(part.value); } }
    finally { await reader.cancel(); }
    return Buffer.concat(chunks).toString('utf8');
  }
  private async load(): Promise<F1Calendar> {
    try {
      const year = new Date(this.now()).getUTCFullYear();
      const indexes = await Promise.allSettled([year, year + 1].map(async season => { const html = await this.page(`${ORIGIN}/en/racing/${season}`); return { season, links: raceLinks(html, season), dates: calendarDates(html, season) }; }));
      const queue = indexes.flatMap(result => result.status === 'fulfilled' ? result.value.links.map(url => ({ url, season: result.value.season, fallback: result.value.dates.get(url) })) : []);
      if (!queue.length) throw new Error('Official calendar unavailable.');
      const races: F1Race[] = []; let failed = indexes[0].status === 'rejected'; let cursor = 0;
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (cursor < queue.length) { const job = queue[cursor++]; try { const race = parseRace(await this.page(job.url), job.url, job.season); if (race) races.push(race); else { if (job.fallback) races.push(job.fallback); failed = true; } } catch { if (job.fallback) races.push(job.fallback); failed = true; } }
      }));
      if (!races.length) throw new Error('Official schedule format changed.');
      races.sort((a,b) => a.raceDate.localeCompare(b.raceDate) || a.round - b.round);
      this.cached = { races, fetchedAt: this.now(), stale: failed, source: ORIGIN + '/en/racing', ...(failed ? { warning: 'Some races could not be refreshed. Check the official calendar.' } : {}) };
      return this.cached;
    } catch {
      if (this.cached) return { ...this.cached, stale: true, warning: 'Offline. Showing the last saved official calendar.' };
      throw new Error('The official F1 calendar could not be loaded. Please retry.');
    }
  }
}
