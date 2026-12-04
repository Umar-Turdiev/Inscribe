function useData(names: string[]) {
  const [data, setData] = React.useState<Record<string, AppRecord[]>>({});
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const lock = React.useRef(false);
  const live = React.useRef(true);
  const request = React.useRef(0);
  const key = names.join(',');
  const reload = React.useCallback(async () => {
    const stamp = ++request.current;
    try {
      const entries = await Promise.all(key.split(',').map(async name => [name, await sdk.list(name)] as const));
      if (live.current && stamp === request.current) { setData(Object.fromEntries(entries)); setLoading(false); }
    } catch { if (live.current) { setError('Your saved data could not be loaded. Please retry.'); setLoading(false); } }
  }, [key]);
  React.useEffect(() => { live.current = true; void reload(); const close = sdk.onRecordsChanged(() => { void reload(); }); return () => { live.current = false; close(); }; }, [reload]);
  async function run(operation: () => Promise<unknown>): Promise<boolean> {
    if (lock.current) return false;
    lock.current = true; setBusy(true); setError('');
    try { await operation(); await reload(); return true; }
    catch { if (live.current) setError('That could not be saved. Your entry is still here. Please try again.'); return false; }
    finally { lock.current = false; if (live.current) setBusy(false); }
  }
  return { data, loading, error, busy, setError, reload, run };
}
function DataNotice({ model }: { model: ReturnType<typeof useData> }) {
  return model.loading ? <p role="status" className="muted">Loading your data…</p> : model.error ? <div className="notice" role="alert"><p>{model.error}</p><button type="button" className="quiet" onClick={() => { model.setError(''); void model.reload(); }}>Retry</button></div> : null;
}
function useClock(active: boolean) {
  const [now, setNow] = React.useState(Date.now());
  React.useEffect(() => { setNow(Date.now()); if (!active) return; const clock = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(clock); }, [active]);
  return now;
}
function dayKey(date: Date) { const pad = (n: number) => String(n).padStart(2, '0'); return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()); }
function weekDays() { const date = new Date(sdk.todayLocal() + 'T12:00:00'); date.setDate(date.getDate() - (date.getDay() + 6) % 7); return Array.from({ length: 7 }, (_, index) => { const day = new Date(date); day.setDate(day.getDate() + index); return dayKey(day); }); }
function formatDay(day: string) { return new Date(day + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }
function money(cents: number) { return (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 }); }
function centsOf(value: string): number | null { const text = value.trim(); if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null; const parts = text.split('.'); const cents = Number(parts[0]) * 100 + Number((parts[1] || '').padEnd(2, '0')); return Number.isSafeInteger(cents) && cents > 0 && cents <= 100000000 ? cents : null; }
function Ring({ value, children }: { value: number; children?: any }) { return <div className="ring" style={{ '--progress': Math.max(0, Math.min(100, value)) + '%' }}><div>{children}</div></div>; }
