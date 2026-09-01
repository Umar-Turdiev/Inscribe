# Inscribe UI Runtime (Prompt-Friendly Spec)

This is a plain-English guide for how the JSON UI runtime works.
Use it for both human understanding and AI prompting.

## 1. Mental Model

Think of the runtime as 3 layers:

- `layout` (JSON): what to render
- `state`: mutable user data (what users type/click creates)
- `vars`: derived data (recomputed from state)

Rules:

- UI components can change `state` through events/actions.
- `vars` is never typed in by users. It is recalculated by derivations.
- UI bindings can read both: `{{state.*}}` and `{{vars.*}}`.

## 2. Core Schema

```ts
export type NodeType = 'stack' | 'label' | 'button' | 'textbox' | 'card';

export interface UINode {
  type: NodeType;
  props?: any;
  children?: UINode[];
  derivations?: string[]; // optional, usually on root
}
```

Root theme defaults (recommended on root node only):

- `props.theme`: `neutral | orange | blue | teal | violet | rose`
- `props.fill`: `soft | solid`

Default behavior:

- If a node omits `theme`, runtime uses root `theme` (fallback `neutral`).
- If a card/button omits `fill`, runtime uses root `fill` (fallback `soft`).
- If a textbox omits `fill`, runtime uses `soft` unless root `fill` is `solid`.
- Per-node `theme`/`fill` should be used as explicit emphasis overrides, not everywhere.

## 3. Primitives

### 3.1 `stack`

Flex layout container.

Props:

- `orientation`: `'vertical' | 'horizontal'` (default `vertical`)
- `justify`: `'start' | 'center' | 'end' | 'between' | 'around' | 'space-between' | 'space-around'` (default `start`)
- `align`: `'start' | 'center' | 'end' | 'stretch'` (default `start`)
- `gap`: `number` px (default `12`)
- `forEach`: path to an array (optional)
- `itemKey`: local variable name for repeated item (default `item`)
- `indexKey`: local variable name for repeated index (default `index`)

### 3.2 `label`

Text output.

Props:

- `text`: `string`
- `theme?`: `neutral | orange | blue | teal | violet | rose`

Supports bindings, for example:

- `"Hello {{state.userName}}"`
- `"Total: {{vars.total}}"`
- `"{{todo}}"` (inside `forEach` block)

### 3.3 `textbox`

Input field.

Props:

- `placeholder?: string`
- `value?: string`
- `bindKey?: string`
- `theme?`: `neutral | orange | blue | teal | violet | rose`
- `fill?`: `soft | solid`

On input emits:

- `{ type: 'input', key: bindKey, value }`

Runtime handles that event and updates `state` at `bindKey`.

### 3.4 `button`

Click action trigger.

Props:

- `text: string`
- `action: string`
- `theme?`: `neutral | orange | blue | teal | violet | rose`
- `fill?`: `soft | solid`

On click emits:

- `{ type: 'action', action }`

Runtime parses and executes the `action` string.

### 3.5 `card`

Visual section container.

Props:

- `title?: string`
- `padding?: number`
- `grow?: boolean` (when `true`, card expands in flex rows)
- `theme?`: `neutral | orange | blue | teal | violet | rose`
- `fill?`: `soft | solid`

`card` is just a styled container for grouping children. It does not run logic.

Layout note:

- In horizontal stacks, `grow: true` makes the card host act like `flex: 1 1 0`.
- Use `grow: true` on sibling cards to get equal-width columns (for example, 2 cards = 50/50).
- `card` renders only its first child node. If you need multiple elements inside a card, wrap them in a single `stack`.

## 4. Action String and Piping (`|`)

Action format:

- Single command: `op:key:value`
- Multiple commands: `cmd1|cmd2|cmd3`

Important: piped commands execute left-to-right in order.

Example:

- `append:state.todos:{{state.newTodo}}|set:state.newTodo:`

Execution:

1. Append textbox value to `state.todos`
2. Clear textbox value by setting `state.newTodo` to empty string

Supported ops:

- `set:key:value`
- `append:key:value`
- `removeAt:key:index`
- `delete:key`
- `derive:key:expression`
- `fetch:key:value` (placeholder, logs only)

Object append via `append`:

- `append:state.expenses:obj(title={{state.newExpenseTitle}},amount={{state.newExpense}})`
- Appends an object row like: `{ title: 'Groceries', amount: 42.5 }`

3-field object example:

- `append:state.expenses:obj(title={{state.newTitle}},amount={{state.newAmount}},category={{state.newCategory}})`
- Appends: `{ title: 'Lunch', amount: 18.5, category: 'Food' }`

## 5. Where `state` Comes From

`state` is loaded and maintained by `UiRuntimeShell`.

Source of truth:

1. On shell init/runtime switch, state is loaded from storage (`loadState(runtimeId)`).
2. Textbox input events update state (`bindKey`).
3. Button action commands mutate state (`set/append/removeAt/delete`).
4. State is saved back (`saveState(runtimeId)`).

So `state.expenses` exists because actions/input created it (or because it was restored from storage).

## 6. Derivations (`vars`) in Plain Terms

`derivations` is a list of formulas.
Each formula writes to `vars`.

Example:

```json
"derivations": [
  "derive:vars.amounts:map(state.expenses,amount)",
  "derive:vars.total:sum(vars.amounts)",
  "derive:vars.count:count(state.expenses)",
  "derive:vars.avg:avg(vars.amounts)"
]
```

Meaning:

- `vars.total` = sum of expense amounts
- `vars.count` = number of expense items
- `vars.avg` = average of expense amounts

Runtime behavior:

1. Any state change happens.
2. Runtime re-runs all derivations in list order.
3. Runtime replaces `vars` with new computed values.

This keeps derived values deterministic and always fresh.

For object arrays, you can use either projection shorthand or `map` first:

- shorthand: `sum(state.expenses.amount)`, `avg(state.expenses.amount)`
- explicit map flow:

- `derive:vars.amounts:map(state.expenses,amount)`
- `derive:vars.total:sum(vars.amounts)`
- `derive:vars.avg:avg(vars.amounts)`

## 7. Expression DSL (Used by `derive`)

Supported functions:

- `sum(list)`
- `count(list)`
- `avg(list)`
- `map(list,key)`
- `filter(list,key,value)`
- `sumProduct(list,keyA,keyB)`
- `now()`
- `countdown(targetTimestampOrIso)`
- `isPast(targetTimestampOrIso)`
- `isFuture(targetTimestampOrIso)`
- `timeEvent(targetTimestampOrIso,onPast,onFuture)`
- `add(a,b)`
- `sub(a,b)`
- `mul(a,b)`
- `div(a,b)`

Path projection shortcut is supported:

- `state.records.value` resolves to an array of values
- this makes `sum(state.records.value)` and `avg(state.records.value)` valid

Examples:

- `derive:vars.todoCount:count(state.todos)`
- `derive:vars.amounts:map(state.expenses,amount)`
- `derive:vars.food:filter(state.expenses,category,food)`
- `derive:vars.foodTotal:sum(map(vars.food,amount))`
- `derive:vars.totalVolume:sumProduct(state.exercises,weight,reps)`
- `derive:vars.nowMs:now()`
- `derive:vars.timeLeft:countdown(state.nextEventAt)`
- `derive:vars.eventStatus:timeEvent(state.nextEventAt,Live,Upcoming)`

## 8. Bindings and Path Resolution

Binding syntax:

- `{{path}}`

Preferred explicit paths:

- `{{state.newTodo}}`
- `{{vars.total}}`

Formatting helper in bindings:

- `{{format:number(valuePath,2)}}`
- `{{format:currency(valuePath,USD)}}`
- `{{format:datetime(valuePath)}}`
- `{{format:duration(valuePath)}}`

Examples:

- `{{format:number(vars.avg,2)}}`
- `{{format:currency(vars.total,USD)}}`
- `{{format:datetime(state.nextEventAt)}}`
- `{{format:duration(vars.timeLeft)}}`

Backward compatibility:

- Unqualified paths still resolve if possible.
- Runtime lookup order is: root context -> `state.<path>` -> `vars.<path>`.

## 9. Dynamic Lists with `forEach`

`stack` can repeat children over an array.

Example:

```json
{
  "type": "stack",
  "props": {
    "forEach": "state.todos",
    "itemKey": "todo",
    "indexKey": "i",
    "orientation": "horizontal",
    "justify": "space-between",
    "align": "center",
    "gap": 8
  },
  "children": [
    { "type": "label", "props": { "text": "{{todo}}" } },
    { "type": "button", "props": { "text": "Delete", "action": "removeAt:state.todos:{{i}}" } }
  ]
}
```

## 10. Event Bus

Central stream:

- `UiEventsService.events$`

Publishers:

- textbox input
- button click

Subscriber:

- `UiRuntimeShell`

Shell responsibilities:

- apply actions
- update state
- run derivations
- persist state

## 11. Storage and Runtime IDs

Storage abstraction:

- `UiRuntimeStorageService`

Current backend:

- `localStorage`

API:

- `loadLayout(runtimeId)` / `saveLayout(runtimeId, layout)`
- `loadState(runtimeId)` / `saveState(runtimeId, state)`

`runtime-lab` key pattern:

- `runtime-lab:<presetId>:<slotId>`

This isolates layout/state by selected app and storage slot.

Dropdown selection persistence:

- key: `inscribe.ui-runtime.runtime-lab.selection`
- value: `{ presetId, storageSlotId }`

## 12. End-to-End Todo Flow (Concrete)

1. User types in textbox with `bindKey: state.newTodo`.
2. Runtime receives input event and sets `state.newTodo`.
3. User clicks Add button with action:
   - `append:state.todos:{{state.newTodo}}|set:state.newTodo:`
4. Runtime appends item, clears input.
5. Runtime reruns derivation:
   - `derive:vars.todoCount:count(state.todos)`
6. Label using `{{vars.todoCount}}` updates automatically.
7. Updated state is saved to storage.

## 13. AI Prompting Rules

When asking AI to generate runtime JSON:

- Return JSON only.
- Use only node types: `stack`, `label`, `textbox`, `button`, `card`.
- Use only supported props.
- Use explicit paths (`state.*`, `vars.*`).
- Put formulas in root `derivations`.
- Put interactions in button `action` strings.
- Use `forEach` for dynamic lists.
- Set one root app theme via `props.theme` (and optional `props.fill`).
- Only use per-node `theme`/`fill` when you need emphasis (danger, primary CTA, highlighted KPI).

## 14. Prompt Template (Copy/Paste)

"Generate a valid Inscribe UINode JSON tree.
Constraints:

- Allowed node types: stack, label, textbox, button, card.
- Allowed button ops: set, append, removeAt, delete.
- Allowed derivation function ops: sum, count, avg, map, filter, sumProduct, add, sub, mul, div.
- Use root `derivations` for computed values into `vars.*`.
- Use bindings only as `{{state.*}}`, `{{vars.*}}`, or loop locals (`{{item}}`, `{{i}}`).
- Use `forEach` for list rendering.
- Return raw JSON only."

## 15. Current MVP Limitations

- No schema validation yet.
- Action values start as strings; expression funcs do numeric coercion.
- `fetch` is currently a placeholder.
- No auth/multi-tenant cloud storage yet.
