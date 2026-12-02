const REFLEX_SECONDS = 10;
const REFLEX_TARGET_COUNT = 3;
const REFLEX_TARGET_LIFETIME = 2000;
type ReflexTarget = { id: number; cell: number; bornAt: number; expiresAt: number };
function tenSecondRounds(rows: AppRecord[]) { return rows.filter(row => row.id.startsWith('round-10s-')); }
function App() {
  const model = useData(['rounds']);
  const [phase, setPhase] = React.useState('idle');
  const [count, setCount] = React.useState(3);
  const [left, setLeft] = React.useState(REFLEX_SECONDS);
  const [score, setScore] = React.useState(0);
  const [targets, setTargets] = React.useState<ReflexTarget[]>([]);
  const [message, setMessage] = React.useState('');
  const sequence = React.useRef(0);
  const round = React.useRef({ deadline: 0, score: 0, active: false, latency: 0, hits: 0, id: '', targets: new Map<number, ReflexTarget>() });
  const [unsaved, setUnsaved] = React.useState<{score:number;averageMs:number;at:number;id:string}|null>(null);
  const timers = React.useRef<ReturnType<typeof setInterval>|null>(null);
  const countdown = React.useRef<ReturnType<typeof setInterval>|null>(null);
  async function saveScore(value:{score:number;averageMs:number;at:number;id:string}) {
    if (await model.run(() => sdk.put('rounds', {score:value.score,averageMs:value.averageMs,at:value.at}, value.id))) setUnsaved(null);
  }
  function clear() {
    if (timers.current) clearInterval(timers.current);
    if (countdown.current) clearInterval(countdown.current);
    timers.current = null; countdown.current = null;
  }
  function replenish(now: number, avoid = -1) {
    const active = round.current.targets;
    const occupied = new Set(Array.from(active.values(), target => target.cell));
    const free = Array.from({length:9}, (_,cell) => cell).filter(cell => !occupied.has(cell) && cell !== avoid);
    while (active.size < REFLEX_TARGET_COUNT && free.length) {
      const cell = free.splice(Math.floor(Math.random() * free.length), 1)[0];
      const target = {id:++sequence.current,cell,bornAt:now,expiresAt:Math.min(round.current.deadline,now+1400+Math.floor(Math.random()*600))};
      active.set(target.id, target);
    }
    setTargets(Array.from(active.values()));
  }
  function finish() {
    if (!round.current.active) return;
    round.current.active = false; clear(); setLeft(0); setTargets([]); setPhase('done');
    const value = round.current;
    const saved = {score:value.score,averageMs:value.hits?Math.round(value.latency/value.hits):0,at:Date.now(),id:value.id};
    setUnsaved(saved); void saveScore(saved);
  }
  function tick() {
    if (!round.current.active) return;
    const now = Date.now(), remaining = round.current.deadline - now;
    setLeft(Math.max(0,remaining)/1000);
    if (remaining <= 0) { finish(); return; }
    let expired = false;
    for (const [id,target] of round.current.targets) {
      if (target.expiresAt <= now) { round.current.targets.delete(id); expired = true; }
    }
    if (expired) replenish(now);
  }
  function start() {
    if (model.busy || model.loading || unsaved) return;
    clear(); setMessage(''); setScore(0); setLeft(REFLEX_SECONDS); setTargets([]); setCount(3); setPhase('ready'); round.current.active = false;
    let value = 3;
    countdown.current = setInterval(() => {
      value--; setCount(value);
      if (value <= 0) {
        if (countdown.current) clearInterval(countdown.current);
        countdown.current = null;
        const now = Date.now();
        round.current = {deadline:now+REFLEX_SECONDS*1000,score:0,active:true,latency:0,hits:0,id:'round-10s-'+now+'-'+Math.random().toString(36).slice(2),targets:new Map()};
        replenish(now); setPhase('playing'); timers.current = setInterval(tick,50);
      }
    },1000);
  }
  function hit(id: number, keyboard: boolean) {
    if (!round.current.active) return;
    const now = Date.now();
    if (now >= round.current.deadline) { finish(); return; }
    const target = round.current.targets.get(id);
    if (!target) return;
    round.current.targets.delete(id);
    if (now < target.expiresAt) {
      round.current.score++; round.current.hits++; round.current.latency += now-target.bornAt;
      setScore(round.current.score);
    }
    replenish(now,target.cell);
    if (keyboard) {
      const next = Array.from(round.current.targets.values()).sort((a,b)=>a.expiresAt-b.expiresAt)[0]?.id;
      setTimeout(() => { if (round.current.active) document.getElementById('reflex-target-'+next)?.focus({preventScroll:true}); },0);
    }
  }
  React.useEffect(() => {
    const hide = () => {
      if (document.hidden && round.current.active) {
        round.current.active = false; clear(); setTargets([]); setLeft(REFLEX_SECONDS); setPhase('idle'); setMessage('Round cancelled because you left the game.');
      } else if (document.hidden) { clear(); setPhase(previous => previous === 'ready' ? 'idle' : previous); }
    };
    document.addEventListener('visibilitychange',hide);
    return () => { round.current.active = false; clear(); document.removeEventListener('visibilitychange',hide); };
  },[]);
  const sortScores = (rows:AppRecord[]) => rows.slice().sort((a,b) => Number(b.value.score)-Number(a.value.score)||Number(a.value.at)-Number(b.value.at));
  const results = sortScores(tenSecondRounds(model.data.rounds||[]));
  const earlier = sortScores((model.data.rounds||[]).filter(row => !row.id.startsWith('round-10s-')));
  const best = Number(results[0]?.value.score||0);
  return <main className="starter crafted reflex-app">
    <DataNotice model={model}/>
    {unsaved&&!model.busy&&<button onClick={() => { void saveScore(unsaved); }}>Retry saving score</button>}
    <div className="reflex-stats"><div><span>Hits</span><strong>{score}</strong></div><div><span>Seconds</span><strong>{left.toFixed(1)}</strong></div><div><span>Best</span><strong>{best}</strong></div></div>
    <div className="reflex-progress"><i style={{width:(phase==='playing'?left/REFLEX_SECONDS*100:phase==='done'?0:100)+'%'}}/></div>
    <section className={'reflex-field '+phase} aria-label="Reaction game field">
      {phase==='playing' ? targets.map(target => <button key={target.id} id={'reflex-target-'+target.id} className="reflex-target" aria-label="Hit target" style={{left:(16.667+target.cell%3*33.333)+'%',top:(16.667+Math.floor(target.cell/3)*33.333)+'%'}} onClick={(e:{detail:number}) => hit(target.id,e.detail===0)}><i className="reflex-pulse" aria-hidden="true" style={{transform:'scale('+(.62+.38*Math.max(0,Math.min(1,(target.expiresAt-Date.now())/REFLEX_TARGET_LIFETIME)))+')'}}/><span/></button>) : <div className="reflex-center">
        {phase==='ready' ? <><strong className="reflex-ready" role="status">{count}</strong><span>Ready?</span></> : phase==='done' ? <><span>Time’s up</span><strong className="reflex-ready">{score}</strong><span>{score===1?'target hit':'targets hit'}</span></> : <><div className="reflex-emblem" aria-hidden="true">{Array.from({length:REFLEX_TARGET_COUNT},(_,i)=><i key={i}/>)}</div><h2>Ready to react?</h2><p>Tap the purple targets.<br/>Smaller rings disappear sooner.</p></>}
      </div>}
    </section>
    <button className="tinted reflex-start" disabled={model.loading||model.busy||Boolean(unsaved)||phase==='ready'||phase==='playing'} onClick={start}>{phase==='ready'?'Get ready…':phase==='playing'?'Keep tapping!':phase==='done'?'Play again':'Start 10-second round'}</button>
    {message&&<p role="status" className="muted">{message}</p>}
    <section className="section"><div className="section-heading"><h2>Personal bests</h2><span className="muted">Top 5</span></div>{!results.length ? <p className="muted">Your first 10-second score goes here.</p> : results.slice(0,5).map((row,i) => <div className="row" key={row.id}><span className="reflex-rank">{String(i+1).padStart(2,'0')}</span><div className="row-main"><strong>{row.value.score} hits</strong><small>{new Date(Number(row.value.at)).toLocaleDateString()}{Number(row.value.averageMs)>0?', '+row.value.averageMs+' ms per target':''}</small></div></div>)}</section>
    {earlier.length>0&&<details className="section reflex-legacy"><summary>Earlier 5-second scores</summary>{earlier.slice(0,5).map(row=><div className="row" key={row.id}><div className="row-main"><strong>{row.value.score} hits</strong><small>{new Date(Number(row.value.at)).toLocaleDateString()}</small></div></div>)}</details>}
  </main>;
}
function Widget() {
  const model=useData(['rounds']);
  const best=tenSecondRounds(model.data.rounds||[]).reduce((max,row)=>Math.max(max,Number(row.value.score)),0);
  return <div className="home-widget reflex-widget"><DataNotice model={model}/><span className="widget-label">Personal best</span><div className="widget-primary"><strong className="reflex-widget-score">{best}</strong><span className="widget-label">hits / 10 seconds</span></div><button aria-label="Open reaction game" onClick={()=>{void sdk.openApp();}}>Play ↗</button></div>;
}
