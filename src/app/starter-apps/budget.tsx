function useBudget(month = sdk.todayLocal().slice(0,7)) {
  const model = useData(['expenses', 'budgets']);
  const budget = model.data.budgets?.find(row => row.value.month === month);
  const limit = Number(budget?.value.limitCents || 80000);
  const expenses = (model.data.expenses || []).filter(row => String(row.value.day).startsWith(month));
  const spent = expenses.reduce((sum,row) => sum + Number(row.value.cents), 0);
  return { ...model, month, limit, expenses, spent, remaining: limit - spent };
}
function App() {
  const [month, setMonth] = React.useState(sdk.todayLocal().slice(0,7));
  const model = useBudget(month);
  const [form, setForm] = React.useState(false);
  const [editing, setEditing] = React.useState<string | null>(null);
  const [label, setLabel] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const [category, setCategory] = React.useState('Food');
  const [day, setDay] = React.useState(sdk.todayLocal());
  const [budgetEdit, setBudgetEdit] = React.useState(false);
  const [limit, setLimit] = React.useState('800');
  const [filter, setFilter] = React.useState('All');
  const categories = ['Food','Transport','Home','Shopping','Health','Fun','Other'];
  async function save(e: any) {
    e.preventDefault(); const cents = centsOf(amount);
    if (!label.trim() || cents === null || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day > sdk.todayLocal()) { model.setError('Enter an expense name, a positive amount with up to two decimal places, and a date up to today.'); return; }
    if (await model.run(() => sdk.put('expenses', { label: label.trim(), cents, category, day }, editing || undefined))) { setForm(false); setMonth(day.slice(0,7)); setAmount(''); setLabel(''); }
  }
  const shown = [...model.expenses].filter(row => filter === 'All' || row.value.category === filter).sort((a,b) => String(b.value.day).localeCompare(String(a.value.day)) || b.updatedAt - a.updatedAt);
  return <main className="starter"><DataNotice model={model} /><label style={{ marginBottom: 14 }}>Month<input type="month" value={month} onChange={(e: any) => { if (/^\d{4}-\d{2}$/.test(e.target.value)) { setMonth(e.target.value); setFilter('All'); } }} /></label><section className="hero"><div><p className="eyebrow">{model.remaining < 0 ? 'OVER BUDGET' : 'LEFT TO SPEND'}</p><span className="big" style={{ fontSize: 'clamp(32px,10vw,58px)' }}>{money(Math.abs(model.remaining))}</span><p>{money(model.spent)} of {money(model.limit)}</p></div><Ring value={model.spent / model.limit * 100}>{Math.round(model.spent / model.limit * 100)}%</Ring></section><div className="actions"><button disabled={model.loading || model.busy} onClick={() => { setEditing(null); setLabel(''); setAmount(''); setCategory('Food'); setDay(month === sdk.todayLocal().slice(0,7) ? sdk.todayLocal() : month + '-01'); setForm(true); }}>Log expense</button><button className="quiet" disabled={model.loading || model.busy} onClick={() => { setLimit(String(model.limit / 100)); setBudgetEdit(!budgetEdit); }}>Set budget</button></div>
    {budgetEdit && <form className="section form" onSubmit={async (e: any) => { e.preventDefault(); const cents = centsOf(limit); if (cents === null) { model.setError('Enter a positive budget with up to two decimal places.'); return; } if (await model.run(() => sdk.put('budgets', { month, limitCents: cents }, 'month-' + month))) setBudgetEdit(false); }}><h2>Budget for {month}</h2><label>Monthly limit ($)<input inputMode="decimal" value={limit} onChange={(e: any) => setLimit(e.target.value)} required /></label><div className="actions"><button disabled={model.busy}>Save budget</button><button type="button" className="quiet" onClick={() => setBudgetEdit(false)}>Cancel</button></div></form>}
    {form && <form className="section form" onSubmit={save}><h2>{editing ? 'Edit expense' : 'What did you spend?'}</h2><label>Expense name<input value={label} maxLength={160} placeholder="Groceries, lunch, train…" onChange={(e: any) => setLabel(e.target.value)} required /></label><label>Amount ($)<input inputMode="decimal" value={amount} placeholder="0.00" onChange={(e: any) => setAmount(e.target.value)} required /></label><label>Category<select value={category} onChange={(e: any) => setCategory(e.target.value)}>{categories.map(name => <option key={name}>{name}</option>)}</select></label><label>Date<input type="date" value={day} max={sdk.todayLocal()} onChange={(e: any) => setDay(e.target.value)} required /></label><div className="actions"><button disabled={model.busy}>{editing ? 'Save changes' : 'Save expense'}</button><button type="button" className="quiet" onClick={() => setForm(false)}>Cancel</button></div></form>}
    <section className="section"><h2>Where it goes</h2>{!model.expenses.length && !model.loading && <p className="empty">Your spending breakdown will appear after your first expense.</p>}{categories.map(name => { const total = model.expenses.filter(row => row.value.category === name).reduce((sum,row) => sum + Number(row.value.cents), 0); return total > 0 ? <div key={name}><div className="category"><span>{name}</span><strong>{money(total)}</strong></div><div className="track"><i style={{ width: total / Math.max(1,model.spent) * 100 + '%' }} /></div></div> : null; })}</section>
    <section className="section"><h2>Expenses</h2><div className="tabs" aria-label="Filter expenses">{['All',...categories.filter(name => model.expenses.some(row => row.value.category === name))].map(name => <button key={name} aria-pressed={filter === name} onClick={() => setFilter(name)}>{name}</button>)}</div>{!shown.length && !model.loading && <p className="empty">No expenses here yet.</p>}{shown.map(row => <div className="row" key={row.id}><div className="row-main"><strong>{String(row.value.label)}</strong><small>{String(row.value.category)} · {formatDay(String(row.value.day))}</small></div><span className="amount">{money(Number(row.value.cents))}</span><button className="quiet circle" aria-label={'Edit ' + row.value.label} disabled={model.busy} onClick={() => { setEditing(row.id); setLabel(String(row.value.label)); setAmount((Number(row.value.cents) / 100).toFixed(2)); setCategory(String(row.value.category)); setDay(String(row.value.day)); setForm(true); }}>✎</button><button className="quiet circle danger" aria-label={'Remove ' + row.value.label} disabled={model.busy} onClick={() => void model.run(() => sdk.remove('expenses', row.id))}>×</button></div>)}</section>
  </main>;
}
function Widget() {
  const model = useBudget();
  const [amount, setAmount] = React.useState('');
  if (model.loading || model.error) return <div className="home-widget"><DataNotice model={model} /></div>;
  return <div className="home-widget metric-widget budget-widget"><div className="widget-primary"><span className="widget-label">{model.remaining < 0 ? 'Over budget' : 'Left this month'}</span><div className="widget-number widget-money">{money(Math.abs(model.remaining))}</div><div className="widget-track" aria-label={money(model.spent) + ' spent'}><i style={{ width: Math.min(100,model.spent / model.limit * 100) + '%' }} /></div></div><form className="widget-quick" onSubmit={async (e: any) => { e.preventDefault(); const cents = centsOf(amount); if (cents === null) { model.setError('Enter a positive amount, such as 12.50.'); return; } if (await model.run(() => sdk.put('expenses', { label: 'Quick expense', cents, category: 'Other', day: sdk.todayLocal() }))) setAmount(''); }}><label className="widget-amount"><span aria-hidden="true">$</span><input aria-label="Quick expense amount" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e: any) => setAmount(e.target.value)} disabled={model.busy} required /></label><button className="widget-circle" aria-label="Add quick expense" disabled={model.busy}>+</button></form></div>;
}
