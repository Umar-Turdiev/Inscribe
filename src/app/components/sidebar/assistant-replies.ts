export const ASSISTANT_CONVERSATION_STYLE = `
Conversation style for the user-visible "message" field:
- Talk naturally and directly, like a helpful person in a text conversation. Use contractions.
- Match the length to the question. A greeting can be just "Hey!". Do not introduce yourself or list your capabilities unless asked.
- Answer simple questions briefly. Avoid formal definitions, filler, and repeatedly asking whether the user wants to build an app.
- Use short sentences, commas and periods. Do not use em dashes in your own prose.
- One chat bubble should express one thought, usually in one or two short sentences.
- When an answer has a few distinct thoughts, separate them with a blank line inside the message string (escaped as \\n\\n in JSON). Each paragraph will appear as its own chat bubble, in order.
- Usually use one to three bubbles. Do not split a short answer just to create more bubbles, and never split a sentence or a code block between bubbles.
- For "what's a micro app?", the message could be "It's a small app built around one thing you need.\\n\\nLike tracking what you lend friends, or keeping score during game night."
- Keep any required "summary" field complete for the builder. These conversation rules do not change layout, code, bindings, or saved data.
`.trim();

export function isExplanationOnlyRequest(text: string): boolean {
  const question = /^(?:why\b|what\s+(?:happened|did\s+you|have\s+you|changed)\b|(?:can|could)\s+you\s+explain\b|explain\b)/i.test(text.trim());
  // A direct instruction to repair or restore still authorizes an edit.
  const action = /\b(?:please\s+(?:fix|restore|revert|change|make)|fix\s+(?:it|this|that)|(?:restore|revert|roll\s*back)\b|change\s+(?:it|this|that)\s+back)\b/i.test(text);
  return question && !action;
}

/** A fallback for models that still send a long paragraph instead of bubble breaks. */
export function assistantBubbles(text: string, splitLongText = true): string[] {
  // Leave punctuation in code alone. Apply the prose preference only to assistant output.
  const content = text.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g)
    .map((part, index) => index % 2 ? part : part.replace(/\s*—\s*/g, ', '))
    .join('').trim();
  if (!content) return [];
  if (!splitLongText || content.includes('```')) return [content];

  return content.split(/\n\s*\n/).flatMap((paragraph) => {
    const trimmed = paragraph.trim();
    if (!trimmed) return [];
    // Keep lists and inline code together rather than guessing their logical boundaries.
    if (trimmed.length <= 240 || trimmed.includes('`') || /\n\s*(?:[-*]|\d+[.)])\s/.test(trimmed)) {
      return [trimmed];
    }
    const sentences = typeof Intl.Segmenter === 'function'
      ? Array.from(new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(trimmed), (part) => part.segment.trim())
      : trimmed.split(/(?<=[.!?])\s+(?=[A-Z])/);
    const bubbles: string[] = [];
    let current = '';
    for (const sentence of sentences) {
      if (current && current.length + sentence.length + 1 > 240) {
        bubbles.push(current);
        current = '';
      }
      current = current ? `${current} ${sentence}` : sentence;
    }
    if (current) bubbles.push(current);
    return bubbles;
  });
}
