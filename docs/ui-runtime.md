# IntentOS UI Runtime (Prompt-Friendly Spec)

This document explains how the current IntentOS JSON UI runtime works.
Use this as the source-of-truth when prompting AI to generate micro-app layouts and actions.

## 1. Purpose

The runtime renders UI from a strict JSON tree and executes simple state updates through generic action commands.

Current MVP primitives:

- `stack`
- `label`
- `textbox`
- `button`

No HTML generation by AI.
No component-specific logic in generated output.

## 2. Core JSON Schema

```ts
export type NodeType = 'stack' | 'label' | 'button' | 'textbox';

export interface UINode {
  type: NodeType;
  props?: any;
  children?: UINode[];
}
```

## 3. Primitive Nodes

### 3.1 `stack`

Layout container.

Supported props:

- `orientation`: `'vertical' | 'horizontal'` (default: `vertical`)
- `justify`: `'start' | 'center' | 'end' | 'between' | 'around' | 'space-between' | 'space-around'` (default: `start`)
- `align`: `'start' | 'center' | 'end' | 'stretch'` (default: `start`)
- `gap`: `number` in px (default: `12`)
- `forEach`: `string` path to an array in runtime context/state (optional)
- `itemKey`: local name for current repeated item (default: `item`)
- `indexKey`: local name for current repeated index (default: `index`)

`forEach` is the mechanism for dynamic list UI.

### 3.2 `label`

Text output.

Supported props:

- `text`: `string`

`text` supports template interpolation with runtime context values, e.g.:

- `"Hello {{name}}"`
- `"{{todos[0]}}"`
- `"Delete {{i}}"`

### 3.3 `textbox`

Input field.

Supported props:

- `placeholder`: `string`
- `value`: `string` (optional)
- `bindKey`: `string` (recommended)

Behavior:

- On input, emits runtime event:
  - `{ type: 'input', key: bindKey, value }`
- Runtime state is updated under `bindKey`.
- If `bindKey` exists in state, textbox value is read from state.

### 3.4 `button`

Action trigger.

Supported props:

- `text`: `string`
- `action`: `string`

Behavior:

- On click, emits runtime event:
  - `{ type: 'action', action }`
- Runtime executes generic commands encoded in `action`.

## 4. Generic Runtime Actions (No Domain Hardcoding)

Action syntax:

- Single command: `op:key:value`
- Multiple commands: `cmd1|cmd2|cmd3`

Supported operations:

- `set:key:value`
  - Sets state key to raw string value.
- `append:key:value`
  - Ensures `state[key]` is an array and pushes `value`.
  - Empty values are ignored.
- `removeAt:key:index`
  - Removes element at numeric index from `state[key]` array.
- `delete:key`
  - Deletes key from state object.

Examples:

- `"set:status:ready"`
- `"append:todos:{{newTodo}}|set:newTodo:"`
- `"removeAt:todos:{{i}}"`

## 5. Dynamic Repetition (`forEach`)

`stack` supports rendering repeated children from an array in runtime state.

Example:

```json
{
  "type": "stack",
  "props": {
    "forEach": "todos",
    "itemKey": "todo",
    "indexKey": "i",
    "orientation": "horizontal",
    "justify": "space-between",
    "align": "center"
  },
  "children": [
    { "type": "label", "props": { "text": "{{todo}}" } },
    { "type": "button", "props": { "text": "Delete", "action": "removeAt:todos:{{i}}" } }
  ]
}
```

## 6. Context + Binding Rules

Template format:

- `{{path}}`

Path supports:

- Dot paths: `user.name`
- Array index: `todos[2]`

Resolution behavior:

- Missing values resolve to empty string.
- Resolved values are stringified before display/action interpolation.

## 7. Event Bus

Central bus:

- `UiEventsService.events$` (`Subject<any>`)

Publishers:

- `textbox` input
- `button` click

Subscriber:

- `UiRuntimeShell`

Runtime shell responsibilities:

- Receives event stream
- Applies generic action commands
- Maintains runtime `state`
- Persists state
- Logs events (current MVP)

## 8. Persistence Model

Storage adapter:

- `UiRuntimeStorageService`

Current backend:

- Browser `localStorage`

Interface (`UiRuntimeStoragePort`):

- `loadLayout(runtimeId)`
- `saveLayout(runtimeId, layout)`
- `loadState(runtimeId)`
- `saveState(runtimeId, state)`

Why this matters:

- You can replace this service with Firestore/DynamoDB later without changing primitive/renderer JSON contracts.

## 9. Current Todo Demo JSON

```json
{
  "type": "stack",
  "props": {
    "orientation": "vertical",
    "justify": "start",
    "align": "stretch",
    "gap": 12
  },
  "children": [
    {
      "type": "label",
      "props": {
        "text": "My Todo List"
      }
    },
    {
      "type": "stack",
      "props": {
        "orientation": "horizontal",
        "justify": "space-between",
        "align": "center",
        "gap": 8
      },
      "children": [
        {
          "type": "textbox",
          "props": {
            "placeholder": "New todo...",
            "bindKey": "newTodo"
          }
        },
        {
          "type": "button",
          "props": {
            "text": "Add",
            "action": "append:todos:{{newTodo}}|set:newTodo:"
          }
        }
      ]
    },
    {
      "type": "stack",
      "props": {
        "orientation": "vertical",
        "justify": "start",
        "align": "stretch",
        "gap": 6
      },
      "children": [
        {
          "type": "stack",
          "props": {
            "forEach": "todos",
            "itemKey": "todo",
            "indexKey": "i",
            "orientation": "horizontal",
            "justify": "space-between",
            "align": "center"
          },
          "children": [
            {
              "type": "label",
              "props": {
                "text": "{{todo}}"
              }
            },
            {
              "type": "button",
              "props": {
                "text": "Delete",
                "action": "removeAt:todos:{{i}}"
              }
            }
          ]
        }
      ]
    }
  ]
}
```

## 10. AI Prompting Rules (Important)

When asking AI to generate layout JSON:

- Output JSON only (no prose, no markdown fences).
- Use only node types: `stack`, `label`, `textbox`, `button`.
- Use only supported props from this doc.
- Encode behavior in `action` commands, not new component logic.
- For dynamic lists, use `forEach` on a `stack` node.
- Use `{{...}}` bindings for state/context values.

## 11. Good Prompt Template (Copy/Paste)

"Generate a valid IntentOS UINode JSON tree.
Constraints:

- Allowed node types: stack, label, textbox, button.
- Allowed behavior via button action commands only: set, append, removeAt, delete.
- Use forEach for dynamic list rendering.
- Use {{...}} bindings for state/context values.
- Return only raw JSON, no explanation."

## 12. Known MVP Limitations

- No schema validator yet.
- Action values are treated as strings (no type coercion).
- No nested write-path semantics for commands.
- No auth/multi-user tenancy in storage layer yet.
