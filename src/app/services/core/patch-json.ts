/** Recover only raw control characters inside JSON strings, preserving code whitespace exactly. */
export function parsePatchJson(raw: string): { value: unknown; normalized: boolean } {
  const text = raw.trim().replace(/^```json\s*/i, '').replace(/\s*```$/, '');
  try { return { value: JSON.parse(text), normalized: false }; }
  catch (original) {
    let quoted = false, escaped = false, changed = false, safe = '';
    for (const char of text) {
      if (quoted && char.charCodeAt(0) < 32) {
        // A preceding backslash makes the intended string ambiguous; do not guess.
        if (escaped) throw original;
        safe += '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'); changed = true;
        continue;
      }
      if (char === '"' && !escaped) quoted = !quoted;
      escaped = quoted && char === '\\' ? !escaped : false;
      safe += char;
    }
    if (!changed) throw original;
    return { value: JSON.parse(safe), normalized: true };
  }
}
