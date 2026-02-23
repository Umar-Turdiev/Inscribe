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
- Aggregate functions (`sum`, `avg`, `count`) should receive arrays, not object-array dot paths.
- Incorrect: `avg(state.records.value)`
- Correct: `derive:vars.valueList:map(state.records,value)` then `derive:vars.avgValue:avg(vars.valueList)`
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
Required behavior:

1. Header card with current time.
2. Use `initialState.races` containing full schedule.
3. Render races using one template row/card with `forEach`.
4. Each race row/card shows:
   - round
   - race name
   - venue
   - race datetime
   - status from `timeEvent(race.isoAt,Completed,Upcoming)`
   - countdown from `format:duration(countdown(race.isoAt))`
5. No manual per-race hardcoded duplication.
6. No `vars.raceStatusMap[i]` or `vars.raceCountdownMap[i]` patterns.

Schedule to include in `initialState.races`:

- Round 1 | Australian Grand Prix | Melbourne | 2026-03-08
- Round 2 | Chinese Grand Prix (Sprint) | Shanghai | 2026-03-15
- Round 3 | Japanese Grand Prix | Suzuka | 2026-03-29
- Round 4 | Bahrain Grand Prix | Sakhir | 2026-04-12
- Round 5 | Saudi Arabian Grand Prix | Jeddah | 2026-04-19
- Round 6 | Miami Grand Prix (Sprint) | Miami | 2026-05-03
- Round 7 | Canadian Grand Prix (Sprint) | Montreal | 2026-05-24
- Round 8 | Monaco Grand Prix | Monaco | 2026-06-07
- Round 9 | Barcelona-Catalunya GP | Barcelona | 2026-06-14
- Round 10 | Austrian Grand Prix | Spielberg | 2026-06-28
- Round 11 | British Grand Prix (Sprint) | Silverstone | 2026-07-05
- Round 12 | Belgian Grand Prix | Spa-Francorchamps | 2026-07-19
- Round 13 | Hungarian Grand Prix | Budapest | 2026-07-26
- Round 14 | Dutch Grand Prix (Sprint) | Zandvoort | 2026-08-23
- Round 15 | Italian Grand Prix | Monza | 2026-09-06
- Round 16 | Spanish Grand Prix (Madrid) | Madrid | 2026-09-13
- Round 17 | Azerbaijan Grand Prix | Baku | 2026-09-26
- Round 18 | Singapore Grand Prix (Sprint) | Singapore | 2026-10-11
- Round 19 | United States Grand Prix | Austin | 2026-10-25
- Round 20 | Mexico City Grand Prix | Mexico City | 2026-11-01
- Round 21 | Sao Paulo Grand Prix | Sao Paulo | 2026-11-08
- Round 22 | Las Vegas Grand Prix | Las Vegas | 2026-11-21
- Round 23 | Qatar Grand Prix | Lusail | 2026-11-29
- Round 24 | Abu Dhabi Grand Prix | Yas Marina | 2026-12-06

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
