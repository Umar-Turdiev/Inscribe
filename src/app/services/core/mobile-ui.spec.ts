import { MobileUiService } from './mobile-ui';

describe('remembered editing subject', () => {
  beforeEach(() => sessionStorage.clear());
  it('retains a widget subject when its chat closes and Home opens the composer', () => {
    const ui = new MobileUiService();
    ui.rememberApp('coin', 'widget'); ui.openAssistant('coin'); ui.closeAssistant(); ui.openAssistant();
    expect(ui.editingSubject()).toMatchObject({ appId: 'coin', surface: 'widget' });
    expect(new MobileUiService().editingSubject()).toMatchObject({ appId: 'coin', surface: 'widget' });
  });
  it('switches subjects for an explicitly selected different app and supports a fresh build', () => {
    const ui = new MobileUiService(); ui.rememberApp('coin', 'widget'); ui.openAssistant('budget');
    expect(ui.editingSubject()).toMatchObject({ appId: 'budget', surface: 'app' });
    expect(ui.scopedAppId()).toBe('budget');
    ui.rememberApp('water', 'widget'); expect(ui.scopedAppId()).toBe('water');
    ui.clearEditingSubject(); expect(new MobileUiService().editingSubject()).toBeNull();
    expect(ui.scopedAppId()).toBeNull();
  });
  it('ignores expired or malformed remembered data', () => {
    sessionStorage.setItem('inscribe.chat.editing-subject', JSON.stringify({ appId: 'coin', surface: 'widget', updatedAt: Date.now() - 5 * 60 * 60 * 1000 }));
    expect(new MobileUiService().editingSubject()).toBeNull();
    sessionStorage.setItem('inscribe.chat.editing-subject', '{bad'); expect(new MobileUiService().editingSubject()).toBeNull();
  });
});
