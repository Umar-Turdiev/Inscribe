const MOODS = ['Low', 'Flat', 'Okay', 'Good', 'Great'];
function MoodFace({ rating, className = '' }: { rating: number; className?: string }) {
  const smiles = ['M32 66 Q50 48 68 66','M34 63 Q50 57 66 63','M34 62 L66 62','M32 59 Q50 78 68 59','M29 56 Q50 84 71 56'];
  return <svg className={'mood-face '+className} viewBox="0 0 100 100" fill="none" aria-hidden="true"><circle cx="50" cy="50" r="43" stroke="currentColor" strokeWidth="3.5"/><path d={rating===5?'M28 41 Q34 33 40 41 M60 41 Q66 33 72 41':'M33 37 L33 42 M67 37 L67 42'} stroke="currentColor" strokeWidth="5" strokeLinecap="round"/><path d={smiles[Math.max(0,Math.min(4,rating-1))]} stroke="currentColor" strokeWidth="4" strokeLinecap="round"/></svg>;
}
function moodDate(day: string) { return new Date(day+'T12:00:00').toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'}); }
function App() {
  const model=useData(['checkins']), now=useClock(true), today=dayKey(new Date(now));
  const entries=(model.data.checkins||[]).slice().sort((a,b)=>String(b.value.date).localeCompare(String(a.value.date))||b.updatedAt-a.updatedAt);
  const todayEntry=entries.find(row=>row.value.date===today);
  const [editing,setEditing]=React.useState<string|null>(null),[rating,setRating]=React.useState(3),[note,setNote]=React.useState(''),[dirty,setDirty]=React.useState(false),[saved,setSaved]=React.useState(false);
  const current=editing?entries.find(row=>row.id===editing):todayEntry;
  const date=String(current?.value.date||today);
  React.useEffect(()=>{if(!dirty&&!editing){setRating(Number(todayEntry?.value.rating)||3);setNote(String(todayEntry?.value.note||''));}},[todayEntry?.updatedAt,today,dirty,editing]);
  function select(value:number){setRating(value);setDirty(true);setSaved(false);}
  function edit(row:AppRecord){setEditing(row.id);setRating(Number(row.value.rating));setNote(String(row.value.note||''));setDirty(false);setSaved(false);document.getElementById('mood-editor')?.scrollIntoView?.({behavior:'smooth',block:'start'});}
  function cancel(){setEditing(null);setRating(Number(todayEntry?.value.rating)||3);setNote(String(todayEntry?.value.note||''));setDirty(false);setSaved(false);}
  async function save(){if(!Number.isInteger(rating)||rating<1||rating>5||note.length>4000)return;
    if(await model.run(()=>sdk.put('checkins',{date,rating,note:note.trim()},current?.id||'mood-'+today))){setDirty(false);setSaved(true);}}
  const recent=Array.from({length:7},(_,i)=>{const d=new Date(today+'T12:00:00');d.setDate(d.getDate()-6+i);const key=dayKey(d);return {day:key,entry:entries.find(row=>row.value.date===key),label:d.toLocaleDateString(undefined,{weekday:'narrow'})};});
  return <main className="mood-app">
    <DataNotice model={model}/>
    <section className="mood-editor" id="mood-editor">
      <div className="mood-editor-date">{moodDate(date)}{editing&&date!==today?' (editing)':''}</div>
      <MoodFace rating={rating} className="mood-face-large"/>
      <h2>{dirty||current?MOODS[rating-1]:'How’s today feeling?'}</h2>
      <div className="mood-choices" role="radiogroup" aria-label="Your mood" onKeyDown={(e:React.KeyboardEvent)=>{if(['ArrowLeft','ArrowDown','ArrowRight','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();const value=e.key==='Home'?1:e.key==='End'?5:((rating-1+(['ArrowLeft','ArrowDown'].includes(e.key)?-1:1)+5)%5)+1;select(value);document.getElementById('mood-option-'+value)?.focus();}}}>
        {MOODS.map((label,i)=><button id={'mood-option-'+(i+1)} key={label} className="mood-option" type="button" role="radio" aria-label={label} aria-checked={rating===i+1} tabIndex={rating===i+1?0:-1} disabled={model.busy||model.loading} onClick={()=>select(i+1)}><MoodFace rating={i+1}/><span>{label}</span></button>)}
      </div>
    </section>
    <form className="mood-note" onSubmit={(e:React.FormEvent)=>{e.preventDefault();void save();}}>
      <label htmlFor="mood-note">Add a note <span>(optional)</span></label>
      <textarea id="mood-note" maxLength={4000} rows={3} value={note} placeholder="Anything you want to remember" disabled={model.loading||model.busy} onChange={(e:React.ChangeEvent<HTMLTextAreaElement>)=>{setNote(e.target.value);setDirty(true);setSaved(false);}}/>
      <div className="mood-save-actions">{editing&&<button type="button" disabled={model.busy} onClick={cancel}>Cancel</button>}<button className="mood-save" type="submit" disabled={model.loading||model.busy}>{model.busy?'Saving…':saved?'Saved':current?'Update check-in':'Save check-in'}</button></div>
      {saved&&<p className="mood-feedback" role="status">Saved for {date===today?'today':moodDate(date)}.</p>}
    </form>
    <section className="mood-week"><h2>Your week</h2><div className="mood-week-days">{recent.map(item=><div key={item.day}><span>{item.label}</span>{item.entry?<button aria-label={'Edit '+item.day} type="button" onClick={()=>edit(item.entry!)}><MoodFace rating={Number(item.entry.value.rating)}/></button>:<i aria-label={'No check-in for '+item.day}/>}</div>)}</div></section>
    <section className="mood-history"><h2>Recent check-ins</h2>{!entries.length?<p className="mood-empty">Your check-ins will appear here.</p>:entries.slice(0,30).map(row=><div className="mood-history-row" key={row.id}><MoodFace rating={Number(row.value.rating)}/><div><strong>{MOODS[Number(row.value.rating)-1]||'Checked in'}</strong><span>{moodDate(String(row.value.date))}</span>{row.value.note&&<p>{row.value.note}</p>}</div><button className="mood-edit" type="button" aria-label={'Edit check-in '+row.value.date} onClick={()=>edit(row)}>↗</button></div>)}</section>
    {editing&&current&&<button type="button" className="mood-remove" disabled={model.busy} onClick={()=>{void model.run(()=>sdk.remove('checkins',current.id)).then(ok=>{if(ok)cancel();});}}>Delete this check-in</button>}
  </main>;
}
function Widget(){
  const model=useData(['checkins']),now=useClock(true),today=dayKey(new Date(now));const entry=(model.data.checkins||[]).find(row=>row.value.date===today);
  const rating=Number(entry?.value.rating)||3;
  return <div className="home-widget mood-widget"><DataNotice model={model}/><div className="mood-widget-main"><MoodFace rating={rating}/><strong>{entry?MOODS[rating-1]:'How’s today?'}</strong>{entry?.value.note&&<p>{entry.value.note}</p>}{!entry&&!model.loading&&<span>Tap to check in</span>}</div></div>;
}
