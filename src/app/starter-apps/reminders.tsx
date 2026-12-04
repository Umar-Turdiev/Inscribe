function reminderTime(dueAt: number) {
  if (!dueAt) return 'No date set';
  const date = new Date(dueAt), day = dayKey(date), today = sdk.todayLocal();
  const tomorrow = new Date(today + 'T12:00:00'); tomorrow.setDate(tomorrow.getDate() + 1);
  const when = day === today ? 'today' : day === dayKey(tomorrow) ? 'tomorrow' : date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return when + ' at ' + date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
function smartReminder(text: string) {
  let title = text.trim().replace(/^(?:remind me to|remember to)\s+/i, '');
  const date = new Date(); date.setSeconds(0,0);
  let found = false, explicitDay = false;
  const relative = title.match(/\bin\s+(\d+)\s*(minutes?|mins?|hours?|hrs?|days?)\b/i);
  if (relative) { const unit = relative[2].toLowerCase(); date.setTime(Date.now() + Number(relative[1]) * (unit.startsWith('d') ? 86400000 : unit.startsWith('h') ? 3600000 : 60000)); title = title.replace(relative[0], '').trim(); found = true; }
  if (!relative) {
    const day = title.match(/\b(today|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i);
    if (day) { const label = day[1].toLowerCase(); if (label === 'tomorrow') date.setDate(date.getDate() + 1); else if (label !== 'today') { const index = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'].indexOf(label); date.setDate(date.getDate() + (index - date.getDay() + 7) % 7); } title = title.replace(day[0], '').trim(); explicitDay = true; found = true; date.setHours(9,0,0,0); }
    const time = title.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))\s*(am|pm)?\b|\b(?:at\s+)?(\d{1,2})\s*(am|pm)\b/i);
    if (time) { let hour = Number(time[1] || time[4]), minute = Number(time[2] || 0); const suffix = (time[3] || time[5] || '').toLowerCase(); if (minute > 59 || hour > (suffix ? 12 : 23) || suffix && hour < 1) return { title, dueAt: 0 }; if (suffix) hour = hour % 12 + (suffix === 'pm' ? 12 : 0); date.setHours(hour,minute,0,0); title = title.replace(time[0],'').trim(); found = true; if (!explicitDay && date.getTime() <= Date.now()) date.setDate(date.getDate() + 1); }
  }
  return { title: title.replace(/\s+/g,' ').replace(/[,; ]+$/,'').trim(), dueAt: found ? date.getTime() : 0 };
}
function useReminders() {
  const model = useData(['reminders']);
  const rows = model.data.reminders || [];
  const now = useClock(true);
  const pending = rows.filter(row => !row.value.completed).sort((a,b) => Number(a.value.dueAt || Infinity) - Number(b.value.dueAt || Infinity));
  async function complete(row: AppRecord) {
    await model.run(async () => {
      if (row.value.repeat !== 'none' && Number(row.value.dueAt)) {
        const next = new Date(Number(row.value.dueAt)); const days = row.value.repeat === 'weekly' ? 7 : 1;
        do { next.setDate(next.getDate() + days); } while (next.getTime() <= Date.now());
        await sdk.put('reminders', { ...row.value, dueAt: next.getTime(), completed: false, createdAt: Date.now(), notifiedAt: 0 }, 'r-' + row.value.seriesId + '-' + next.getTime());
      }
      await sdk.put('reminders', { ...row.value, completed: true }, row.id);
    });
  }
  return { ...model, rows, pending, now, complete };
}
function App() {
  const model = useReminders();
  const [query, setQuery] = React.useState('');
  const [filter, setFilter] = React.useState('upcoming');
  const [form, setForm] = React.useState(false);
  const [editing, setEditing] = React.useState<AppRecord | null>(null);
  const [title, setTitle] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [date, setDate] = React.useState('');
  const [time, setTime] = React.useState('09:00');
  const [repeat, setRepeat] = React.useState('none');
  const [input, setInput] = React.useState('');
  const [selected, setSelected] = React.useState(0);
  const [speaking, setSpeaking] = React.useState(false);
  const [alerts, setAlerts] = React.useState('');
  const [speech, setSpeech] = React.useState(false);
  React.useEffect(() => { let live = true; sdk.reminders.status().then(status => { if (live) { setAlerts(status.notifications); setSpeech(status.speech); } }).catch(() => { if (live) setAlerts('unavailable'); }); return () => { live = false; }; }, []);
  const pending = model.pending;
  const current = pending[Math.min(selected, Math.max(0,pending.length - 1))];
  const today = sdk.todayLocal();
  const savedToday = model.rows.filter(row => dayKey(new Date(Number(row.value.createdAt))) === today).length;
  const dueToday = pending.filter(row => Number(row.value.dueAt) && dayKey(new Date(Number(row.value.dueAt))) === today).length;
  function open(row?: AppRecord) { setEditing(row || null); setTitle(String(row?.value.title || '')); setNotes(String(row?.value.notes || '')); const due = Number(row?.value.dueAt || 0); setDate(due ? dayKey(new Date(due)) : ''); setTime(due ? new Date(due).toTimeString().slice(0,5) : '09:00'); setRepeat(String(row?.value.repeat || 'none')); setForm(true); }
  function smartAdd(e: any) { e.preventDefault(); const parsed = smartReminder(input); if (!parsed.title) { model.setError('Add a few words about what you want to remember.'); return; } open(); setTitle(parsed.title); if (parsed.dueAt) { setDate(dayKey(new Date(parsed.dueAt))); setTime(new Date(parsed.dueAt).toTimeString().slice(0,5)); } }
  async function save(e: any) { e.preventDefault(); const dueAt = date ? new Date(date + 'T' + time).getTime() : 0; if (!title.trim() || date && (!Number.isFinite(dueAt) || !time) || repeat !== 'none' && !dueAt) { model.setError('Add a title and a valid date and time. Repeating reminders need a date.'); return; } const seriesId = String(editing?.value.seriesId || Date.now().toString(36) + Math.random().toString(36).slice(2,8)); if (await model.run(() => sdk.put('reminders', { title: title.trim(), notes: notes.trim(), dueAt, repeat, completed: Boolean(editing?.value.completed || false), createdAt: Number(editing?.value.createdAt || Date.now()), notifiedAt: 0, seriesId }, editing?.id))) { setForm(false); setInput(''); setSelected(0); } }
  const shown = model.rows.filter(row => (filter === 'done' ? !!row.value.completed : !row.value.completed && (filter !== 'today' || Number(row.value.dueAt) && dayKey(new Date(Number(row.value.dueAt))) === today)) && (String(row.value.title) + ' ' + row.value.notes).toLowerCase().includes(query.toLowerCase())).sort((a,b) => Number(a.value.dueAt || Infinity) - Number(b.value.dueAt || Infinity));
  return <main className="starter reminder-app"><DataNotice model={model} /><div className="reminder-toolbar"><span>Keep a little space<br/><b>in your mind.</b></span><button className="quiet circle" aria-label="New reminder" disabled={model.loading || model.busy} onClick={() => open()}>+</button></div>
    <div className="memory-stack"><div className="memory-ghost ghost-back" aria-hidden="true"/><div className="memory-ghost ghost-front" aria-hidden="true"/><section className="memory-card"><p className="memory-eyebrow">{current ? 'Up next' : 'A fresh start'}</p><h2>{current ? String(current.value.title) : 'A little less to keep in mind.'}{current && <span>{Number(current.value.dueAt) ? reminderTime(Number(current.value.dueAt)) : 'whenever you need it'}</span>}</h2><p className="memory-saved">{current ? 'Saved at ' + new Date(Number(current.value.createdAt)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'Your reminders, all in one place'}</p><div className={'memory-wave' + (speaking ? ' is-speaking' : '')} aria-hidden="true">{Array.from({length:39},(_,i) => <i key={i} style={{height:(12 + Math.abs(Math.sin(i * 1.76)) * 30 * Math.sin((i + 1) / 40 * Math.PI)) + 'px',animationDelay: i * -.045 + 's'}} />)}</div><div className="memory-glow" aria-hidden="true"/><button className="memory-play" aria-label={speaking ? 'Stop reading reminder' : 'Read reminder aloud'} disabled={!current || !speech} onClick={async () => { if (speaking) { await sdk.reminders.stopSpeaking(); setSpeaking(false); return; } setSpeaking(true); try { await sdk.reminders.speak(String(current.value.title) + '. ' + reminderTime(Number(current.value.dueAt)) + '. ' + current.value.notes); } catch { model.setError('Read aloud is unavailable on this browser.'); } finally { setSpeaking(false); } }}><span aria-hidden="true">{speaking ? '■' : '▷'}</span>{speaking ? 'Listening' : 'Read aloud'}</button></section></div>
    <div className="memory-pagination" aria-label="Choose reminder">{pending.slice(0,7).map((row,index) => <button key={row.id} aria-label={'Show reminder ' + (index + 1)} aria-pressed={Math.min(selected,pending.length - 1) === index} onClick={() => setSelected(index)}><i/></button>)}</div>
    <div className="memory-stats"><button className="memory-stat stat-pink" onClick={() => { setQuery(''); setFilter('upcoming'); }}><span>Saved today</span><strong>{savedToday}</strong><small>{savedToday === 1 ? 'One less thing to hold' : 'A little more headspace'}</small></button><button className="memory-stat stat-peach" onClick={() => { setQuery(''); setFilter('today'); }}><span>Due today</span><strong>{dueToday}</strong><small>See what is coming</small></button></div>
    <form className="smart-add" onSubmit={smartAdd}><label className="sr-only" htmlFor="smart-reminder">Quick reminder</label><input id="smart-reminder" value={input} maxLength={240} placeholder="Remind me to call Sam tomorrow at 6pm" onChange={(e: any) => setInput(e.target.value)} required /><button className="circle" aria-label="Prepare reminder" disabled={model.loading || model.busy}>+</button></form>
    {form && <form className="section form" onSubmit={save}><h2>{editing ? 'Edit reminder' : 'Make a little space'}</h2><label>Reminder<input value={title} maxLength={240} onChange={(e: any) => setTitle(e.target.value)} required /></label><label>Notes<textarea value={notes} maxLength={1500} onChange={(e: any) => setNotes(e.target.value)} placeholder="Anything else to remember" /></label><label>Date<input type="date" value={date} onChange={(e: any) => setDate(e.target.value)} /></label><label>Time<input type="time" value={time} onChange={(e: any) => setTime(e.target.value)} /></label><label>Repeat<select value={repeat} onChange={(e: any) => setRepeat(e.target.value)}><option value="none">Does not repeat</option><option value="daily">Every day</option><option value="weekly">Every week</option></select></label><div className="actions"><button disabled={model.busy}>Save reminder</button><button type="button" className="quiet" onClick={() => setForm(false)}>Cancel</button></div></form>}
    <section className="section"><h2>Your reminders</h2><label style={{marginTop:14}}>Search<input type="search" placeholder="Find a reminder" value={query} onChange={(e:any) => setQuery(e.target.value)} /></label><div className="tabs" aria-label="Reminder filter">{[['upcoming','Upcoming'],['today','Today'],['done','Done']].map(([value,label]) => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</div>{!shown.length && <p className="empty">{query ? 'No reminders match your search.' : filter === 'done' ? 'Completed reminders will appear here.' : 'Nothing here yet. Add something worth remembering.'}</p>}{shown.map(row => <div className="reminder-row" key={row.id}><div className="row"><button className="quiet circle" aria-label={row.value.completed ? 'Reopen ' + row.value.title : 'Complete ' + row.value.title} disabled={model.busy} onClick={() => row.value.completed ? void model.run(() => sdk.put('reminders', {...row.value,completed:false,notifiedAt:0},row.id)) : void model.complete(row)}>{row.value.completed ? '✓' : '○'}</button><div className="row-main"><strong>{String(row.value.title)}</strong><small className={Number(row.value.dueAt) && Number(row.value.dueAt) < model.now && !row.value.completed ? 'is-overdue' : ''}>{Number(row.value.dueAt) && Number(row.value.dueAt) < model.now && !row.value.completed ? 'Overdue · ' : ''}{reminderTime(Number(row.value.dueAt))}{row.value.repeat !== 'none' ? ' · ' + row.value.repeat : ''}</small>{row.value.notes && <small>{String(row.value.notes)}</small>}</div><button className="quiet circle" aria-label={'Edit ' + row.value.title} onClick={() => open(row)}>✎</button></div><div className="actions"><button className="quiet" disabled={model.busy || !!row.value.completed} onClick={() => void model.run(() => sdk.put('reminders',{...row.value,dueAt:Date.now()+600000,notifiedAt:0},row.id))}>Snooze 10 min</button><button className="quiet circle danger" aria-label={'Remove ' + row.value.title} disabled={model.busy} onClick={() => void model.run(() => sdk.remove('reminders',row.id))}>×</button></div></div>)}</section>
    <section className="section"><h2>A gentle nudge</h2><p className="muted" style={{margin:'10px 0 14px'}}>Reminders stay saved here. Browser alerts work while Inscribe is open; they cannot notify you after it is closed.</p>{alerts === 'granted' ? <p className="muted">Browser alerts are on.</p> : alerts === 'unavailable' ? <p className="muted">This browser supports in-app reminders only.</p> : alerts === 'denied' ? <p className="muted">Alerts are blocked. You can change this in your browser settings.</p> : <button className="quiet" onClick={async () => { try { const result = await sdk.reminders.enableNotifications(); setAlerts(result.notifications); } catch { model.setError('Browser alerts could not be enabled. In-app reminders still work.'); } }}>Enable browser alerts</button>}</section>
  </main>;
}
function Widget() {
  const model = useReminders();
  if (model.loading || model.error) return <div className="home-widget"><DataNotice model={model}/></div>;
  const next = model.pending[0];
  return <div className="home-widget reminder-widget"><span className="widget-label">{next ? Number(next.value.dueAt) && Number(next.value.dueAt) < model.now ? 'Due now' : 'Up next' : 'A little headspace'}</span><strong className="reminder-widget-title">{next ? String(next.value.title) : 'All clear.'}</strong><span className="widget-caption">{next ? reminderTime(Number(next.value.dueAt)) : 'Add something to remember'}</span><div className="widget-wave" aria-hidden="true">{Array.from({length:24},(_,i) => <i key={i} style={{height:8+Math.abs(Math.sin(i*2))*12+'px'}}/>)}</div><button disabled={model.busy} onClick={() => next ? void model.complete(next) : void sdk.openApp()}>{next ? '✓  Mark done' : 'Add reminder'}</button></div>;
}
