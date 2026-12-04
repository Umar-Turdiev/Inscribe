import { assistantBubbles, isExplanationOnlyRequest } from './assistant-replies';

describe('assistant reply bubbles', () => {
  it('keeps explanation questions read-only while recognizing explicit repair instructions', () => {
    expect(isExplanationOnlyRequest('why you change my app to dark mode?')).toBe(true);
    expect(isExplanationOnlyRequest('Why did you change that?')).toBe(true);
    expect(isExplanationOnlyRequest('Explain what happened')).toBe(true);
    expect(isExplanationOnlyRequest('Why did it change? Please restore white mode.')).toBe(false);
    expect(isExplanationOnlyRequest('Fix the textbox colors')).toBe(false);
  });
  it('keeps short replies together and respects natural paragraph breaks', () => {
    expect(assistantBubbles('Hey!')).toEqual(['Hey!']);
    expect(assistantBubbles("It's a small app for one task.\n\nLike tracking books you've lent friends."))
      .toEqual(["It's a small app for one task.", "Like tracking books you've lent friends."]);
  });

  it('replaces prose em dashes while preserving code and its blank lines', () => {
    expect(assistantBubbles('A small app—like a reading log.')).toEqual(['A small app, like a reading log.']);
    const code = 'Use this value:\n\n```js\nconst label = "one—two";\n\nreturn label;\n```';
    expect(assistantBubbles(code)).toEqual([code]);
    expect(assistantBubbles('Set `one—two`—that is the literal value.'))
      .toEqual(['Set `one—two`, that is the literal value.']);
  });

  it('splits a long legacy reply at sentence boundaries without losing content', () => {
    const sentences = [
      'A micro app focuses on a single task that matters to you, with just the screens and actions you actually need.',
      'You could use one to track the books you lend friends, record plant watering dates, or keep score during game night.',
      'You can describe your own rules and change the app as your routine changes, while keeping your saved records.',
    ];
    const bubbles = assistantBubbles(sentences.join(' '));
    expect(bubbles.length).toBeGreaterThan(1);
    expect(bubbles.join(' ')).toBe(sentences.join(' '));
    expect(bubbles.every((bubble) => sentences.some((sentence) => bubble.endsWith(sentence)))).toBe(true);
    expect(assistantBubbles(sentences.join(' '), false)).toHaveLength(1);
  });
});
