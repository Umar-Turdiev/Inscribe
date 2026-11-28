function useWorkouts() {
  const model = useData(['workouts', 'settings', 'active']);
  const workouts = model.data.workouts || [];
  const settings = model.data.settings?.[0];
  const goal = Number(settings?.value.weeklyGoal || 3);
  const days = weekDays();
  const weekly = workouts.filter(row => days.includes(String(row.value.day)) && String(row.value.day) <= sdk.todayLocal());
  const active = Number(model.data.active?.[0]?.value.startedAt || 0);
  return { ...model, workouts, goal, weekly, days, active };
}
function App() {
  const model = useWorkouts();
  const [form, setForm] = React.useState(false);
  const [editing, setEditing] = React.useState<string | null>(null);
  const [kind, setKind] = React.useState('Strength');
  const [minutes, setMinutes] = React.useState('30');
  const [day, setDay] = React.useState(sdk.todayLocal());
  const [note, setNote] = React.useState('');
  const [goalEdit, setGoalEdit] = React.useState(false);
  const [goal, setGoal] = React.useState('3');
  const now = useClock(model.active > 0);
  const elapsed = Math.max(0, Math.floor((now - model.active) / 1000));
  async function save(e: any) {
    e.preventDefault();
    if (!Number.isInteger(Number(minutes)) || Number(minutes) < 1 || Number(minutes) > 1440 || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day > sdk.todayLocal()) { model.setError('Enter a duration from 1 to 1,440 minutes and a date up to today.'); return; }
    if (await model.run(() => sdk.put('workouts', { kind, minutes: Number(minutes), day, note: note.trim() }, editing || undefined))) { setForm(false); setEditing(null); setNote(''); }
  }
  async function finish() {
    const start = model.active;
    await model.run(async () => { await sdk.put('workouts', { kind: 'Workout', minutes: Math.max(1, Math.ceil((Date.now() - start) / 60000)), day: sdk.todayLocal(), note: 'Timed session' }, 'timed-' + start); await sdk.remove('active', 'current'); });
  }
  const peak = Math.max(30, ...model.days.map(day => model.weekly.filter(row => row.value.day === day).reduce((sum, row) => sum + Number(row.value.minutes), 0)));
  return <main className="starter"><DataNotice model={model} /><section className="hero"><div><p className="eyebrow">THIS WEEK</p><span className="big">{model.weekly.length}<small> / {model.goal}</small></span><p>sessions toward your goal</p></div><Ring value={model.weekly.length / model.goal * 100}>{Math.round(model.weekly.length / model.goal * 100)}%</Ring></section>
    <div className="actions"><button disabled={model.loading || model.busy} onClick={() => { setEditing(null); setKind('Strength'); setMinutes('30'); setDay(sdk.todayLocal()); setNote(''); setForm(!form); }}>Log workout</button><button className="quiet" disabled={model.loading || model.busy} onClick={() => { setGoal(String(model.goal)); setGoalEdit(!goalEdit); }}>Weekly goal</button></div>
    {goalEdit && <form className="section form" onSubmit={async (e: any) => { e.preventDefault(); const value = Number(goal); if (!Number.isInteger(value) || value < 1 || value > 30) { model.setError('Choose a weekly goal from 1 to 30 sessions.'); return; } if (await model.run(() => sdk.put('settings', { weeklyGoal: value }, 'current'))) setGoalEdit(false); }}><label>Sessions per week<input type="number" min="1" max="30" value={goal} onChange={(e: any) => setGoal(e.target.value)} required /></label><div className="actions"><button disabled={model.busy}>Save goal</button><button type="button" className="quiet" onClick={() => setGoalEdit(false)}>Cancel</button></div></form>}
    {form && <form className="section form" onSubmit={save}><h2>{editing ? 'Edit workout' : 'Log a workout'}</h2><label>Activity<select value={kind} onChange={(e: any) => setKind(e.target.value)}>{['Strength','Run','Walk','Cycling','Yoga','Swimming','Workout'].map(type => <option key={type}>{type}</option>)}</select></label><label>Minutes<input type="number" min="1" max="1440" value={minutes} onChange={(e: any) => setMinutes(e.target.value)} required /></label><label>Date<input type="date" max={sdk.todayLocal()} value={day} onChange={(e: any) => setDay(e.target.value)} required /></label><label>Notes<input maxLength={250} value={note} onChange={(e: any) => setNote(e.target.value)} placeholder="Optional" /></label><div className="actions"><button disabled={model.busy}>{editing ? 'Save changes' : 'Save workout'}</button><button type="button" className="quiet" onClick={() => setForm(false)}>Cancel</button></div></form>}
    <section className="section"><div className="section-heading"><h2>{model.active ? 'Session in progress' : 'Make time to move'}</h2></div>{model.active ? <><span className="big" aria-label="Workout elapsed time">{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}</span><button disabled={model.busy} onClick={finish}>Finish and log session</button></> : <><p className="muted" style={{ marginBottom: 14 }}>Start a timer and save the workout when you finish.</p><button className="quiet" disabled={model.loading || model.busy} onClick={() => void model.run(() => sdk.put('active', { startedAt: Date.now() }, 'current'))}>Start session</button></>}</section>
    <section className="section"><h2>Your week</h2><div className="bars" aria-label="Workout minutes by day">{model.days.map((day, index) => { const value = model.weekly.filter(row => row.value.day === day).reduce((sum, row) => sum + Number(row.value.minutes), 0); return <div className="bar-column" key={day} title={value + ' minutes'}><i style={{ height: value / peak * 75 + '%' }} /><span>{['M','T','W','T','F','S','S'][index]}</span><span>{value}m</span></div>; })}</div><p className="muted">{model.weekly.reduce((sum, row) => sum + Number(row.value.minutes), 0)} minutes this week</p></section>
    <section className="section"><h2>Workout history</h2>{!model.workouts.length && !model.loading && <p className="empty">Your next workout is a fresh start. Log it here.</p>}{[...model.workouts].sort((a,b) => String(b.value.day).localeCompare(String(a.value.day)) || b.updatedAt - a.updatedAt).map(row => <div className="row" key={row.id}><div className="row-main"><strong>{String(row.value.kind)}</strong><small>{formatDay(String(row.value.day))} · {Number(row.value.minutes)} min{row.value.note ? ' · ' + row.value.note : ''}</small></div><button className="quiet circle" aria-label={'Edit ' + row.value.kind + ' workout'} disabled={model.busy} onClick={() => { setEditing(row.id); setKind(String(row.value.kind)); setMinutes(String(row.value.minutes)); setDay(String(row.value.day)); setNote(String(row.value.note)); setForm(true); }}>✎</button><button className="quiet circle danger" aria-label={'Remove ' + row.value.kind + ' workout'} disabled={model.busy} onClick={() => void model.run(() => sdk.remove('workouts', row.id))}>×</button></div>)}</section>
  </main>;
}
function Widget() {
  const model = useWorkouts();
  if (model.loading || model.error) return <div className="home-widget"><DataNotice model={model} /></div>;
  const values = model.days.map(day => model.weekly.filter(row => row.value.day === day).reduce((sum, row) => sum + Number(row.value.minutes), 0));
  const max = Math.max(30, ...values);
  return <div className="home-widget"><span className="widget-label">This week</span><div className="widget-number">{model.weekly.length}<small> / {model.goal}</small></div><div className="widget-bars" aria-label="Workout minutes this week">{values.map((value,index) => <i key={index} style={{ height: value / max * 100 + '%' }} />)}</div><button aria-label={model.active ? 'Open session' : 'Log a 30-minute workout'} disabled={model.busy} onClick={() => model.active ? void sdk.openApp() : void model.run(() => sdk.put('workouts', { kind: 'Workout', minutes: 30, day: sdk.todayLocal(), note: 'Quick log' }))}>{model.active ? 'Open session' : '+ 30 min'}</button></div>;
}
