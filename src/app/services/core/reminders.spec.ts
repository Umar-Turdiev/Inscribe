import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ReminderService } from './reminders';
import { CodeAppBridge } from './code-app-bridge';
import { CodeAppStore } from './code-app-store';
import { MicroAppRegistryService } from './micro-app-registry';
import { REFERENCE_MANIFEST } from '../../testing/reference-code-app';

describe('reminder capabilities', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('rejects capability use by other apps and validates read-aloud text', async () => {
    const reminders = { status: vi.fn().mockReturnValue({ notifications: 'unavailable', speech: false }), speak: vi.fn().mockResolvedValue(undefined) };
    const bridge = new CodeAppBridge({} as any, reminders as any);
    const message = (op: string, payload = {}) => ({ kind: 'request', id: 'one', op, payload });
    await expect(bridge.dispatch('other', REFERENCE_MANIFEST, message('reminders.status'))).rejects.toThrow('not granted');
    const manifest = { ...REFERENCE_MANIFEST, capabilities: ['reminders' as const] };
    expect(await bridge.dispatch('reminders', manifest, message('reminders.status'))).toEqual({ notifications: 'unavailable', speech: false });
    await expect(bridge.dispatch('reminders', manifest, message('reminders.speak', { text: 'x'.repeat(2001) }))).rejects.toThrow('2,000');
    await bridge.dispatch('reminders', manifest, message('reminders.speak', { text: 'Call Sam tomorrow.' }));
    expect(reminders.speak).toHaveBeenCalledWith('reminders', 'Call Sam tomorrow.');
  });
  it('delivers a due reminder once, excludes completed records and preserves the stored title', async () => {
    const delivered = vi.fn();
    class Alert { static permission = 'granted'; onclick: (() => void) | null = null; constructor(title: string, options: unknown) { delivered(title, options); } close() {} }
    vi.stubGlobal('Notification', Alert);
    const due = Date.now() - 1000;
    let rows = [{ id:'due', value: { title:'Call Sam', notes:'Bring notebook', dueAt:due, completed:false, notifiedAt:0 } },
      { id:'done', value: { title:'Finished', notes:'', dueAt:due, completed:true, notifiedAt:0 } }];
    const store = { listRecords: vi.fn(async () => rows), putRecord: vi.fn(async (_app, _manifest, _collection, value, id) => { rows = rows.map(row => row.id === id ? { ...row, value } : row); }) };
    TestBed.configureTestingModule({ providers: [
      { provide: CodeAppStore, useValue: store }, { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: MicroAppRegistryService, useValue: { apps: () => [{id:'reminders',runtimeKind:'react-v1'}], getCodeArtifact: async () => ({manifest:{capabilities:['reminders'],collections:[{name:'reminders'}]}}) } },
    ] });
    const service = TestBed.inject(ReminderService);
    await service.checkDue(); await service.checkDue();
    expect(delivered).toHaveBeenCalledTimes(1); expect(delivered.mock.calls[0][0]).toBe('Call Sam');
    expect(rows[0].value.notifiedAt).toBe(due);
  });
  it('does not request notification permission on startup or send alerts when unsupported', async () => {
    vi.stubGlobal('Notification', undefined);
    const store = { listRecords: vi.fn() };
    TestBed.configureTestingModule({ providers: [
      {provide:CodeAppStore,useValue:store},{provide:Router,useValue:{}},{provide:MicroAppRegistryService,useValue:{apps:()=>[]}},
    ] });
    const service = TestBed.inject(ReminderService);
    expect(service.status().notifications).toBe('unavailable'); await service.checkDue(); expect(store.listRecords).not.toHaveBeenCalled();
  });
});
