type CalendarData = Awaited<ReturnType<typeof sdk.calendar.f1>>;
function useRaces() {
  const [calendar, setCalendar] = React.useState<CalendarData | null>(null);
  const [error, setError] = React.useState(''); const [loading, setLoading] = React.useState(false);
  const mounted = React.useRef(true);
  const load = React.useCallback(async () => {
    setLoading(true); setError('');
    try { const result = await sdk.calendar.f1(); if (mounted.current) setCalendar(result); }
    catch (e) { if (mounted.current) setError('Calendar unavailable. Please retry.'); }
    finally { if (mounted.current) setLoading(false); }
  }, []);
  React.useEffect(() => { mounted.current = true; void load(); const timer = setInterval(() => { void load(); }, 6 * 3600000); return () => { mounted.current = false; clearInterval(timer); }; }, [load]);
  return { calendar, error, loading, load };
}
function nextRace(calendar: CalendarData | null, now: number) {
  return calendar?.races.find(race => race.endsAt ? race.endsAt > now : race.startsAt ? race.startsAt + 3 * 3600000 > now : race.raceDate >= dayKey(new Date(now)));
}
function raceTime(race: CalendarData['races'][number], zone?: string) {
  if (!race.startsAt) return new Date(race.raceDate + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ', Time TBC';
  return new Date(race.startsAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short', ...(zone ? { timeZone: zone } : {}) });
}
function raceCountdown(startsAt: number, now: number) {
  const seconds = Math.max(0, Math.ceil((startsAt - now) / 1000));
  return [Math.floor(seconds / 86400), Math.floor(seconds % 86400 / 3600), Math.floor(seconds % 3600 / 60), seconds % 60];
}
function App() {
  const model = useRaces(), now = useClock(true), next = nextRace(model.calendar, now);
  const [zone, setZone] = React.useState('local'); const [season, setSeason] = React.useState(0);
  const selectedZone = zone === 'track' ? next?.timeZone || undefined : zone === 'utc' ? 'UTC' : undefined;
  const upcoming = next?.startsAt && next.startsAt > now;
  const years = [...new Set(model.calendar?.races.map(race => race.season) || [])];
  return <main className="starter crafted race-app">
    
    {model.error && <div role="alert" className="notice">{model.error}<button onClick={() => { void model.load(); }}>Retry calendar</button></div>}
    {model.loading && !model.calendar && <p role="status">Fetching the official calendar…</p>}
    {next ? <section className="race-hero">
      <div className="race-round">Round {String(next.round).padStart(2,'0')} / {next.season}</div>
      <h2>{next.location}</h2><p>{next.circuit}</p>
      {upcoming ? <div className="race-countdown" aria-label="Countdown to race">{raceCountdown(next.startsAt!,now).map((value,i) => <div key={i}><strong>{String(value).padStart(2,'0')}</strong><span>{['days','hrs','min','sec'][i]}</span></div>)}</div> : <strong className="race-tbc">{next.startsAt ? 'Race in progress' : 'Start time to be confirmed'}</strong>}
      <p className="race-local">{raceTime(next, selectedZone)}</p>
    </section> : model.calendar && <section className="section"><h2>Season complete.</h2><p>The next calendar will appear when F1 publishes it.</p></section>}
    <div className="crafted-toolbar"><h2>The calendar</h2><label className="sr-only" htmlFor="race-zone">Time zone</label><select id="race-zone" aria-label="Time zone" value={zone} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setZone(e.target.value)}><option value="local">My time</option><option value="track">Track time</option><option value="utc">UTC</option></select></div>
    <div className="tabs">{years.map(year => <button key={year} aria-pressed={(season || next?.season || years[0]) === year} onClick={() => setSeason(year)}>{year}</button>)}</div>
    <div className="race-list">{model.calendar?.races.filter(race => race.season === (season || next?.season || years[0])).map(race => <div className={'race-row' + (race.id === next?.id ? ' next' : '')} key={race.id}><span className="round-index">{String(race.round).padStart(2,'0')}</span><div><strong>{race.location}</strong><span>{raceTime(race, zone === 'track' ? race.timeZone || undefined : zone === 'utc' ? 'UTC' : undefined)}</span></div>{race.id === next?.id && <span className="race-next">Next</span>}</div>)}</div>
    {model.calendar && <footer className="crafted-foot">Formula1.com. Checked {new Date(model.calendar.fetchedAt).toLocaleString()}<br />{model.calendar.warning || 'Refreshes automatically every six hours while open.'}</footer>}
  </main>;
}
function Widget() {
  const model = useRaces(), now = useClock(true), next = nextRace(model.calendar, now);
  const parts = next?.startsAt ? raceCountdown(next.startsAt, now) : null;
  return <div className="home-widget race-widget">
    {next ? <><span className="widget-label">Next race</span><strong className="race-destination">{next.location}</strong><div className="widget-primary"><strong className="race-widget-count">{next.startsAt && next.startsAt <= now ? 'Live' : parts ? `${parts[0]}d ${String(parts[1]).padStart(2,'0')}h` : new Date(next.raceDate + 'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric'})}</strong>{parts && next.startsAt! > now && <span className="widget-label">{parts[2]}m {String(parts[3]).padStart(2,'0')}s</span>}</div><span className="widget-caption">{raceTime(next)}</span>{model.calendar?.stale && <span className="widget-label">Saved calendar</span>}</> : <><strong className="race-destination">{model.loading ? 'Syncing…' : model.error ? 'Offline' : 'Season complete'}</strong>{model.error && <button onClick={() => { void model.load(); }}>Retry</button>}</>}
  </div>;
}
