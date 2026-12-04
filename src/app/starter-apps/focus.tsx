function useFocus() {
  const model = useData(['timer', 'sessions', 'settings']);
  const state = model.data.timer?.[0]?.value || { duration: 1500, remaining: 1500, endsAt: 0, running: false, startedAt: 0 };
  const now = useClock(!!state.running);
  const remaining = state.running ? Math.max(0, Math.ceil((Number(state.endsAt) - now) / 1000)) : Number(state.remaining);
  const sessions = model.data.sessions || [];
  const today = sessions.filter(row => row.value.day === sdk.todayLocal());
  const goal = Number(model.data.settings?.[0]?.value.goalMinutes || 60);
  const seconds = today.reduce((sum,row) => sum + Number(row.value.seconds),0);
  async function finish() {
    const startedAt = Number(state.startedAt);
    if (!startedAt) return;
    await model.run(async () => {
      await sdk.put('sessions', { day: dayKey(new Date(Number(state.endsAt))), seconds: Number(state.duration), completedAt: Number(state.endsAt) }, 'focus-' + startedAt);
      await sdk.put('timer', { duration: Number(state.duration), remaining: Number(state.duration), endsAt: 0, running: false, startedAt: 0 }, 'current');
    });
  }
  React.useEffect(() => { if (!model.loading && state.running && remaining === 0) void finish(); }, [model.loading, state.running, remaining]);
  async function toggle() {
    if (state.running && remaining === 0) { await finish(); return; }
    await model.run(() => sdk.put('timer', { duration: Number(state.duration), remaining, running: !state.running, endsAt: state.running ? 0 : Date.now() + remaining * 1000, startedAt: Number(state.startedAt) || Date.now() }, 'current'));
  }
  async function reset() { await model.run(() => sdk.put('timer', { duration: Number(state.duration), remaining: Number(state.duration), running: false, endsAt: 0, startedAt: 0 }, 'current')); }
  async function duration(minutes: number) { return model.run(() => sdk.put('timer', { duration: minutes * 60, remaining: minutes * 60, running: false, endsAt: 0, startedAt: 0 }, 'current')); }
  return { ...model, state, remaining, sessions, today, goal, seconds, toggle, reset, duration };
}
function clockText(seconds: number) { return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0'); }
function App() {
  const model = useFocus();
  const [custom, setCustom] = React.useState('25');
  const [goalEdit, setGoalEdit] = React.useState(false);
  const [goal, setGoal] = React.useState('60');
  return <main className="starter"><DataNotice model={model} /><section className="section" style={{ background: '#211e2b', padding: 26, marginTop: 0 }}><p className="eyebrow" style={{ textAlign: 'center' }}>{model.state.running ? model.remaining === 0 ? 'SESSION COMPLETE' : 'ONE THING AT A TIME' : model.state.startedAt ? 'TAKE A BREATH' : 'A LITTLE SPACE TO FOCUS'}</p><div className="timer-display" aria-label="Focus time remaining">{clockText(model.remaining)}</div><div className="track" aria-label="Session progress"><i style={{ width: (1 - model.remaining / Number(model.state.duration)) * 100 + '%' }} /></div><div className="actions" style={{ marginTop: 22 }}><button disabled={model.loading || model.busy} onClick={() => void model.toggle()}>{model.state.running ? model.remaining === 0 ? 'Save session' : 'Pause focus' : model.state.startedAt ? 'Resume focus' : 'Begin focus'}</button><button className="quiet circle" aria-label="Reset focus timer" disabled={model.loading || model.busy} onClick={() => void model.reset()}>↺</button></div><p className="muted" style={{ textAlign: 'center', marginTop: 16 }}>You can leave this screen. Your timer keeps time.</p></section>
    <section className="section"><h2>Find your rhythm</h2><div className="tabs" aria-label="Focus duration">{[15,25,45].map(minutes => <button key={minutes} aria-pressed={Number(model.state.duration) === minutes * 60} disabled={!!model.state.running || model.busy || model.loading} onClick={() => void model.duration(minutes)}>{minutes} min</button>)}</div><form className="form" onSubmit={async (e: any) => { e.preventDefault(); const value = Number(custom); if (!Number.isInteger(value) || value < 1 || value > 180) { model.setError('Choose a duration from 1 to 180 minutes.'); return; } await model.duration(value); }}><label>Custom minutes<input type="number" min="1" max="180" value={custom} disabled={!!model.state.running || model.busy} onChange={(e: any) => setCustom(e.target.value)} required /></label><button className="quiet" disabled={!!model.state.running || model.busy || model.loading}>Set duration</button></form></section>
    <section className="section"><div className="section-heading"><h2>Today, with intention</h2><button className="quiet" disabled={model.loading || model.busy} onClick={() => { setGoal(String(model.goal)); setGoalEdit(!goalEdit); }}>Daily goal</button></div><div className="stats"><div><strong>{Math.floor(model.seconds / 60)}<small style={{ fontSize: 14 }}> min</small></strong><p className="muted">of {model.goal} minutes</p></div><div><strong>{model.today.length}</strong><p className="muted">sessions completed</p></div></div><div className="track"><i style={{ width: Math.min(100,model.seconds / (model.goal * 60) * 100) + '%' }} /></div>{goalEdit && <form className="form" onSubmit={async (e: any) => { e.preventDefault(); const value = Number(goal); if (!Number.isInteger(value) || value < 1 || value > 1440) { model.setError('Choose a daily goal from 1 to 1,440 minutes.'); return; } if (await model.run(() => sdk.put('settings', { goalMinutes: value }, 'current'))) setGoalEdit(false); }}><label>Daily focus minutes<input type="number" min="1" max="1440" value={goal} onChange={(e: any) => setGoal(e.target.value)} required /></label><div className="actions"><button disabled={model.busy}>Save goal</button><button type="button" className="quiet" onClick={() => setGoalEdit(false)}>Cancel</button></div></form>}</section>
    <section className="section"><h2>Focus history</h2>{!model.sessions.length && !model.loading && <p className="empty">Your completed sessions will live here.</p>}{[...model.sessions].sort((a,b) => Number(b.value.completedAt) - Number(a.value.completedAt)).map(row => <div className="row" key={row.id}><div className="row-main"><strong>{Math.floor(Number(row.value.seconds) / 60)} minutes of focus</strong><small>{formatDay(String(row.value.day))} · {new Date(Number(row.value.completedAt)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</small></div><span aria-label="Completed">✓</span></div>)}</section>
  </main>;
}
function Widget() {
  const model = useFocus();
  if (model.loading || model.error) return <div className="home-widget"><DataNotice model={model} /></div>;
  return <div className="home-widget metric-widget"><div className="widget-primary"><span className="widget-label">{model.state.running ? model.remaining === 0 ? 'Session complete' : 'Stay with it' : model.state.startedAt ? 'Paused' : 'Focus session'}</span><div className="widget-number widget-time" aria-label="Focus time remaining">{clockText(model.remaining)}</div><span className="widget-caption">{Math.floor(model.seconds / 60)} min focused today</span></div><button disabled={model.busy} onClick={() => void model.toggle()}>{model.state.running ? model.remaining === 0 ? 'Save session' : 'Pause' : model.state.startedAt ? 'Resume' : 'Begin focus'}</button></div>;
}
