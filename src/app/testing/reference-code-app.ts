import { CodeAppManifest } from '../models/code-app';

export const REFERENCE_MANIFEST: CodeAppManifest = {
  schemaVersion: 1,
  sdkVersion: 1,
  toolchain: 'react-tsx-v1',
  title: 'Record Lab',
  description: 'Reference app for testing generated records.',
  collections: [{ name: 'entries', fields: { label: 'string', amount: 'number' } }],
  widget: { caption: 'Reference records', tone: 'neutral', surface: 'solid' },
  actions: [{ id: 'open', label: 'Open app', presentation: 'open-app' }],
};

export const REFERENCE_SOURCE = `
function App() {
  const [entries, setEntries] = React.useState<AppRecord[]>([]);
  const [label, setLabel] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const [editing, setEditing] = React.useState<string | null>(null);
  const [error, setError] = React.useState('');
  async function reload() {
    try { setEntries(await sdk.list('entries')); setError(''); }
    catch (reason) { setError(String(reason)); }
  }
  React.useEffect(() => { void reload(); }, []);
  async function save() {
    const number = Number(amount);
    if (!label.trim() || !Number.isFinite(number) || !amount.trim()) {
      setError('Enter a label and valid amount.'); return;
    }
    try {
      await sdk.put('entries', { label: label.trim(), amount: number }, editing ?? undefined);
      setLabel(''); setAmount(''); setEditing(null); await reload();
    } catch (reason) { setError(String(reason)); }
  }
  async function remove(id: string) {
    try { await sdk.remove('entries', id); await reload(); }
    catch (reason) { setError(String(reason)); }
  }
  return <UI.Stack>
    <UI.Card title="Records">
      <label>Label<UI.Input value={label} onChange={(event: any) => setLabel(event.target.value)} /></label>
      <label>Amount<UI.Input value={amount} onChange={(event: any) => setAmount(event.target.value)} /></label>
      <UI.Button onClick={save}>{editing ? 'Save edit' : 'Add record'}</UI.Button>
      {error && <p role="alert">{error}</p>}
    </UI.Card>
    <UI.Card title="Saved entries">
      {entries.length === 0 && <p>No entries yet.</p>}
      {entries.map((entry) => <div key={entry.id} className="entry">
        <span>{String(entry.value.label)}: {String(entry.value.amount)}</span>
        <UI.Button onClick={() => { setEditing(entry.id); setLabel(String(entry.value.label)); setAmount(String(entry.value.amount)); }}>Edit</UI.Button>
        <UI.Button onClick={() => void remove(entry.id)}>Delete</UI.Button>
      </div>)}
    </UI.Card>
  </UI.Stack>;
}
`;

export const REFERENCE_CSS = `.entry{display:flex;align-items:center;gap:8px;margin:10px 0;flex-wrap:wrap}.entry span{flex:1;min-width:130px}label{display:block;margin:8px 0;color:#cdd0d9}`;
