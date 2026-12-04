function marketNumber(value: string): number | null { if (!/^\d*(?:\.\d{0,6})?$/.test(value.trim()) || !value.trim()) return null; const n = Number(value); return Number.isFinite(n) && n >= 0 && n <= 100000 ? n : null; }
function marketQuote(weight: number, unit: string, price: number, tax: number) {
  const pounds = unit === 'g' ? weight / 453.59237 : weight;
  const subtotal = Math.round(pounds * price * 100), taxCents = Math.round(subtotal * tax / 100);
  return { pounds, grams: pounds * 453.59237, subtotal, taxCents, total: subtotal + taxCents };
}
function App() {
  const model = useData(['rates','quotes']); const rate = model.data.rates?.[0]?.value;
  const [weight, setWeight] = React.useState(''), [unit, setUnit] = React.useState('g');
  const [price, setPrice] = React.useState(''), [tax, setTax] = React.useState('');
  const [saved, setSaved] = React.useState(false); const hydrated = React.useRef(false);
  React.useEffect(() => { if (rate && !hydrated.current) { setPrice(String(rate.price)); setTax(String(rate.tax)); hydrated.current = true; } }, [rate]);
  const p = marketNumber(price), t = marketNumber(tax), w = marketNumber(weight);
  const valid = p !== null && p > 0 && p <= 10000 && t !== null && t <= 100;
  const pounds = w === null ? null : unit === 'g' ? w / 453.59237 : w;
  const grams = pounds === null ? null : pounds * 453.59237;
  const quote = valid && w !== null ? marketQuote(w, unit, p!, t!) : null;
  async function saveRates() {
    if (!valid) { model.setError('Enter a price above zero and a tax rate from 0 to 100%.'); return; }
    if (await model.run(() => sdk.put('rates', { price: p!, tax: t! }, 'current'))) setSaved(true);
  }
  return <main className="starter crafted market-app"><DataNotice model={model}/>
    <section className="market-hero"><label htmlFor="market-weight">Weight in {unit === 'g' ? 'grams' : 'pounds'}</label><div className="weight-entry"><input id="market-weight" aria-label="Weight" inputMode="decimal" placeholder="0" value={weight} onChange={(e:React.ChangeEvent<HTMLInputElement>)=>setWeight(e.target.value)} /><select aria-label="Weight unit" value={unit} onChange={(e:React.ChangeEvent<HTMLSelectElement>)=>{ const n=marketNumber(weight); if(n!==null) setWeight(String(Number((e.target.value==='g'?n*453.59237:n/453.59237).toFixed(4)))); setUnit(e.target.value); }}><option value="lb">lb</option><option value="g">g</option></select></div>
      <div className="market-converted">{pounds !== null ? (unit === 'lb' ? grams!.toLocaleString(undefined,{maximumFractionDigits:1})+' g' : pounds.toFixed(3)+' lb') : unit === 'g' ? 'Grams → pounds' : 'Pounds → grams'}</div>
      <div className="price-result"><span>Total with tax</span><strong>{quote ? money(quote.total) : '$0.00'}</strong></div>
      {quote && <div className="market-breakdown"><span>Food {money(quote.subtotal)}</span><span>Tax {money(quote.taxCents)}</span></div>}
    </section>
    <section className="section"><h2>Your market’s rates</h2><div className="form rate-form"><label>Price per pound ($)<input inputMode="decimal" value={price} placeholder="e.g. 18.99" onChange={(e:React.ChangeEvent<HTMLInputElement>)=>{setPrice(e.target.value);setSaved(false);}} /></label><label>Sales tax (%)<input inputMode="decimal" value={tax} placeholder="Enter your local rate" onChange={(e:React.ChangeEvent<HTMLInputElement>)=>{setTax(e.target.value);setSaved(false);}} /></label><button className="tinted" disabled={model.busy || model.loading} onClick={()=>{void saveRates();}}>{saved ? 'Rates saved' : 'Save rates'}</button></div></section>
    <div className="crafted-toolbar"><h2>Recent plates</h2><button disabled={!quote || !w || model.busy} onClick={()=>{ if(quote) void model.run(()=>sdk.put('quotes',{grams:quote.grams,cents:quote.total,at:Date.now()})); }}>Save plate</button></div>
    {!(model.data.quotes||[]).length && <p className="empty">Your saved calculations appear here.</p>}
    {(model.data.quotes||[]).slice().sort((a,b)=>Number(b.value.at)-Number(a.value.at)).slice(0,12).map(row=><div className="row" key={row.id}><div className="row-main"><strong>{Number(row.value.grams).toLocaleString(undefined,{maximumFractionDigits:1})} g</strong><small>{new Date(Number(row.value.at)).toLocaleDateString()}</small></div><strong>{money(Number(row.value.cents))}</strong><button className="circle" aria-label="Remove saved plate" disabled={model.busy} onClick={()=>{void model.run(()=>sdk.remove('quotes',row.id));}}>×</button></div>)}
    <p className="crafted-foot">Tax is your saved rate, rounded to the nearest cent. Store rounding and taxable items may differ.</p>
  </main>;
}
function Widget() {
  const model=useData(['rates']); const rate=model.data.rates?.[0]?.value; const [weight,setWeight]=React.useState(''); const w=marketNumber(weight);
  const quote=rate && w!==null ? marketQuote(w,'g',Number(rate.price),Number(rate.tax)) : null;
  return <div className="home-widget market-widget"><DataNotice model={model}/>{rate ? <><span className="widget-label">{Number(rate.tax)}% tax included</span><div className="widget-primary"><strong className="market-widget-total">{quote ? money(quote.total) : '$0.00'}</strong><span className="widget-label">{quote ? quote.pounds.toLocaleString(undefined,{maximumFractionDigits:4}) : '0'} lb</span></div><label className="market-widget-input"><input aria-label="Grams to calculate" inputMode="decimal" placeholder="Enter grams" value={weight} onChange={(e:React.ChangeEvent<HTMLInputElement>)=>setWeight(e.target.value)}/><span>g</span></label></> : !model.loading && <><div className="widget-primary"><strong className="market-widget-total">g → lb</strong></div><button onClick={()=>{void sdk.openApp();}}>Set price & tax</button></>}</div>;
}
