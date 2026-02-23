# IntentOS Micro-App Prompt

## Prompt

You are generating JSON for the IntentOS UI Runtime.
Return ONLY raw JSON.
Do not include markdown fences.
Do not include comments.

Runtime contract:

- Root object must be a valid `UINode`.
- Allowed node types only: `stack`, `card`, `label`, `textbox`, `button`.
- `stack` can have multiple children.
- `card` should have exactly one child (if you need multiple inner elements, wrap them in a `stack`).
- Use explicit bindings whenever possible: `{{state.*}}` and `{{vars.*}}`.
- `derivations` MUST be `string[]` command rows, not objects.

Schema:

- `UINode = { type, props?, children?, derivations? }`
- `derivations` should be used on root for computed values.

Allowed `stack.props`:

- `orientation`: `vertical | horizontal`
- `justify`: `start | center | end | between | around | space-between | space-around`
- `align`: `start | center | end | stretch`
- `gap`: number
- `forEach`: string path to array
- `itemKey`: string
- `indexKey`: string

Allowed `card.props`:

- `title`: string
- `padding`: number
- `grow`: boolean
- `tone`: `neutral | orange | blue | teal | violet | rose`
- `fill`: `soft | solid | gradient-sun | gradient-ocean | gradient-mint | gradient-dusk`

Allowed `label.props`:

- `text`: string
- `tone`: `neutral | orange | blue | teal | violet | rose`

Allowed `textbox.props`:

- `placeholder`: string
- `bindKey`: string
- `value`: string
- `tone`: `neutral | orange | blue | teal | violet | rose`
- `fill`: `soft | solid`

Allowed `button.props`:

- `text`: string
- `action`: string
- `tone`: `neutral | orange | blue | teal | violet | rose`
- `fill`: `soft | solid | gradient-sun | gradient-ocean | gradient-mint | gradient-dusk`

Action syntax:

- Single command: `op:key:value`
- Multi command pipeline: `cmd1|cmd2|cmd3`
- Execute left-to-right.

Allowed ops:

- `set:key:value`
- `append:key:value`
- `removeAt:key:index`
- `delete:key`
- `derive:key:expression`
- `fetch:key:value` (placeholder)

Important command details:

- To clear a key, use empty value syntax: `set:state.someKey:`
- Do NOT use quoted empty strings like `set:state.someKey:''`
- In action payload values, bindings must be paths only (for example `{{state.inputA}}`).
- Do NOT use function calls inside action bindings (for example `{{mul(...)}}` is invalid).

Appending objects:

- Use `append` with `obj(...)`
- Example: `append:state.records:obj(name={{state.inputName}},value={{state.inputValue}},group={{state.inputGroup}})`

Derivation DSL functions:

- `sum(list)`
- `count(list)`
- `avg(list)`
- `map(list,key)`
- `filter(list,key,value)`
- `sumProduct(list,keyA,keyB)`
- `add(a,b)`
- `sub(a,b)`
- `mul(a,b)`
- `div(a,b)`

Important derivation details:

- `map(list,key)` second arg must be a plain field key (e.g. `value`), not a dotted path.
- Correct: `map(state.records,value)`
- Incorrect: `map(state.records,item.value)`
- Aggregate functions (`sum`, `avg`, `count`) should receive arrays.
- Object-array projection is supported, so this is valid: `avg(state.records.value)`
- Explicit form is also valid: `derive:vars.valueList:map(state.records,value)` then `derive:vars.avgValue:avg(vars.valueList)`
- Use `sumProduct` for per-row multiplication totals when needed:
  - `derive:vars.totalProduct:sumProduct(state.records,a,b)`
- For counts or other computed UI values, derive first, then bind vars:
  - `derive:vars.recordCount:count(state.records)`
  - label: `{{vars.recordCount}}`

Formatting in label text bindings:

- `{{format:number(path,2)}}`
- `{{format:currency(path,USD)}}`

Binding limitations:

- In `{{...}}`, do NOT call derive DSL functions like `count(...)`, `sum(...)`, `mul(...)`.
- If you need computed values in UI text, compute them in `derivations` and bind `{{vars.*}}`.

Good patterns:

- Dynamic list:
  - `stack.props.forEach = "state.items"`
  - Row label uses `{{item}}` or `{{item.field}}`
  - Delete uses `removeAt:state.items:{{i}}`
- KPI cards:
  - horizontal stack + child cards with `grow: true`

Hard constraints:

- No unsupported node types.
- No unsupported props.
- No custom CSS fields.
- No JS code.
- No HTML.

Output shape requirements:

- Root must include `type`.
- `derivations` (if present) must look like:
  - `"derive:vars.someKey:expression(...)"`
  - not `{ "key": "...", "expression": "..." }`

Task:
Generate a polished Workout Log micro-app with exercise records (`name`, `reps`, `weight`) and derived metrics, with:

1. Header title
2. Input section
3. Action buttons
4. Derived KPI section
5. Dynamic list section with delete
6. Color variation via tone/fill (not all orange)

Output only valid JSON.

Visual quality requirements (important):

- Use full-width composition:
  - root stack should generally be `align: "stretch"` with `gap` between 12 and 20.
- Use KPI rows correctly:
  - place KPI cards inside a horizontal `stack`
  - each KPI card should set `grow: true`
  - use `justify: "start"` (avoid `space-around` for KPI rows)
- For form cards:
  - inside card, use a single child `stack` with `orientation: "vertical"` and clear `gap`
  - if a row has input + button, use a horizontal nested stack with `align: "center"` and `gap`
- For list rows:
  - row stack should be `orientation: "horizontal"`, `justify: "space-between"`, `align: "center"`
  - keep primary text and value on the same horizontal line (e.g. `Name - Value`)
  - avoid tiny icon-only delete buttons unless requested; use readable `Delete`
  - use a wrapper vertical stack with `gap` and place the `forEach` stack inside it
  - do not rely on `forEach` node alone for list spacing
- Avoid narrow floating cards:
  - prefer cards that span available width unless they are KPIs in a grow row.
- Avoid excessive gradients:
  - max 1-2 gradient cards in a screen; others should be `fill: "soft"` or `fill: "solid"`.

Common layout mistakes to avoid:

- Do not use `justify: "space-around"` for important KPI rows.
- Do not put multiple direct children in `card`; wrap them in one `stack`.
- Do not place unrelated sections in one horizontal row unless all children use `grow: true`.
- Do not split list item name/value into a nested vertical stack unless explicitly requested.

## Quick Valid Example Snippets

Derivations:

```json
"derivations": [
  "derive:vars.values:map(state.records,value)",
  "derive:vars.total:sum(vars.values)",
  "derive:vars.count:count(state.records)"
]
```

Add object row + clear inputs:

```text
append:state.records:obj(name={{state.inputName}},value={{state.inputValue}})|set:state.inputName:|set:state.inputValue:
```

Polished KPI row:

```json
{
  "type": "stack",
  "props": {
    "orientation": "horizontal",
    "justify": "start",
    "align": "stretch",
    "gap": 10
  },
  "children": [
    {
      "type": "card",
      "props": { "title": "Total", "grow": true, "tone": "orange", "fill": "soft" },
      "children": [{ "type": "label", "props": { "text": "{{format:number(vars.total,2)}}" } }]
    },
    {
      "type": "card",
      "props": { "title": "Average", "grow": true, "tone": "blue", "fill": "soft" },
      "children": [{ "type": "label", "props": { "text": "{{format:number(vars.avg,2)}}" } }]
    }
  ]
}
```

Safe dynamic list pattern:

```json
{
  "type": "card",
  "props": { "title": "Recent Items", "fill": "soft", "tone": "neutral" },
  "children": [
    {
      "type": "stack",
      "props": { "orientation": "vertical", "gap": 8, "align": "stretch" },
      "children": [
        {
          "type": "stack",
          "props": {
            "forEach": "state.items",
            "itemKey": "item",
            "indexKey": "i",
            "orientation": "horizontal",
            "justify": "space-between",
            "align": "center"
          },
          "children": [
            { "type": "label", "props": { "text": "{{item.name}} - {{item.value}}" } },
            { "type": "button", "props": { "text": "Delete", "action": "removeAt:state.items:{{i}}", "tone": "rose", "fill": "soft" } }
          ]
        }
      ]
    }
  ]
}
```
