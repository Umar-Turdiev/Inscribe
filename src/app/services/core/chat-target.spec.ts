import { chatStyleReference, explicitChatSurface, groundedTargetReference, isTargetSelectionRequest, namedChatTarget } from './chat-target';

describe('current-message editing targets', () => {
  const apps = [{ id: 'water', title: 'Water Tally' }, { id: 'budget', title: 'Weekly Budget' },
    { id: 'coin', title: 'Coin Toss' }, { id: 'space', title: 'Space Invaders Arcade' }];
  it('matches full names and unique familiar short names', () => {
    expect(namedChatTarget('Make Water Tally widget blue', apps)).toMatchObject({ appId: 'water', surface: 'widget' });
    expect(namedChatTarget('Make the Budget app white', apps)).toMatchObject({ appId: 'budget', surface: 'app' });
    expect(namedChatTarget('Switch from Coin Toss to Weekly Budget', apps)?.appId).toBe('budget');
  });
  it('keeps visual references and preservation clauses out of target selection', () => {
    expect(namedChatTarget('Make Budget look like Coin Toss', apps)?.appId).toBe('budget');
    expect(namedChatTarget('Make it like Water Tally', apps)).toBeNull();
    expect(namedChatTarget('Make Budget brighter. Keep Water Tally unchanged.', apps)?.appId).toBe('budget');
    expect(namedChatTarget('Edit Budget instead of Coin Toss', apps)?.appId).toBe('budget');
  });
  it('does not treat a new title as an app selection', () => {
    expect(namedChatTarget('Rename this app to Weekly Budget', apps)).toBeNull();
    expect(namedChatTarget('Rename Coin Toss to Weekly Budget', apps)?.appId).toBe('coin');
  });
  it('does not choose ambiguous aliases or common layout words', () => {
    expect(namedChatTarget('Make more space around it', apps)).toBeNull();
    expect(namedChatTarget('Edit the budget', [...apps, { id: 'budget-2', title: 'Monthly Budget' }])).toBeNull();
    expect(namedChatTarget('Add water as an expense', apps)).toBeNull();
  });
  it('distinguishes app and widget references and context-only switches', () => {
    expect(explicitChatSurface('Edit the app, not the widget')).toBe('app');
    expect(explicitChatSurface('Edit the widget, not the app')).toBe('widget');
    expect(explicitChatSurface('Make the app look like the other widget')).toBe('app');
    expect(explicitChatSurface('Change the app, no widget changes')).toBe('app');
    expect(explicitChatSurface('Change only the leaderboard. No CSS, design, gameplay, schema or widget changes.')).toBeUndefined();
    expect(explicitChatSurface('Change the app, keep the widget unchanged')).toBe('app');
    expect(explicitChatSurface('No, I meant Budget widget')).toBe('widget');
    expect(explicitChatSurface('Redesign this app UI. Preserve the leaderboard, all game mechanics, and the home widget.')).toBe('app');
    expect(namedChatTarget('Edit Budget. Preserve the records and Water Tally widget.', apps)?.appId).toBe('budget');
    expect(isTargetSelectionRequest('Switch to Budget')).toBe(true);
    expect(isTargetSelectionRequest('Switch to Budget and make it white')).toBe(false);
  });
  it('requires a current-message identifying reference for semantic switches', () => {
    expect(groundedTargetReference('the finance app', 'Make the finance app white')).toBe(true);
    expect(groundedTargetReference('the previous app', 'Go back to the previous app')).toBe(true);
    expect(groundedTargetReference('this app', 'Make this app white')).toBe(false);
    expect(groundedTargetReference('the finance app', 'Make that white')).toBe(false);
    expect(groundedTargetReference('Water Tally widget', 'Make it like Water Tally widget')).toBe(false);
  });
  it('keeps an explicit widget-only edit when later explanations refer to the full app', () => {
    expect(explicitChatSurface('Update ONLY the Hydro home widget. Each button must use the same semantics as the full app. Keep the full App unchanged.')).toBe('widget');
    expect(explicitChatSurface('Update the home widget. Each action saves the same amount as the full app.')).toBe('widget');
    expect(explicitChatSurface('Update only the full app. Use data from its widget.')).toBe('app');
  });
  it('keeps the widget target after a negated button phrase and treats opening the app as the outcome', () => {
    expect(explicitChatSurface('i want when i press just anyehere not the 3 buttons on the widget i can just open the app')).toBe('widget');
    expect(namedChatTarget('When I press anywhere not the buttons on the Water Tally widget, open the app',apps)).toMatchObject({appId:'water',surface:'widget'});
  });
  it('binds an unqualified comparison to this app’s paired widget without switching surfaces', () => {
    const request = 'it doesnt match the style of the widget, i want it like the widget';
    expect(explicitChatSurface(request)).toBeUndefined();
    expect(chatStyleReference(request, 'budget', apps)).toEqual({ appId: 'budget', view: 'widget' });
    expect(explicitChatSurface('Make this app match its widget')).toBe('app');
    expect(explicitChatSurface('Use the widget style in the app')).toBe('app');
    expect(explicitChatSurface('Match the widget to the app')).toBe('widget');
    expect(chatStyleReference('Match the widget to the app', 'budget', apps)).toEqual({ appId: 'budget', view: 'app' });
  });
  it('uses another app as a style reference only when named in the current comparison', () => {
    expect(namedChatTarget('Make Budget look like Coin Toss widget', apps)?.appId).toBe('budget');
    expect(chatStyleReference('Make Budget look like Coin Toss widget', 'budget', apps)).toEqual({ appId: 'coin', view: 'widget' });
    expect(chatStyleReference('Make Budget dark', 'budget', apps)).toBeNull();
  });
});
