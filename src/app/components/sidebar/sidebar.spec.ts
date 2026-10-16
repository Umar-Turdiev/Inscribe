import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { AppBuilderService } from '../../services/core/app-builder';
import { ContextService } from '../../services/core/context';
import { GeminiService } from '../../services/core/gemini';
import { MicroAppRegistryService } from '../../services/core/micro-app-registry';
import { Sidebar } from './sidebar';

describe('Sidebar task modes', () => {
  const existingLayout = { type: 'stack' as const, children: [] };
  let gemini: { generateText: ReturnType<typeof vi.fn> };
  let builder: { buildFromContext: ReturnType<typeof vi.fn> };
  let registry: {
    getApp: ReturnType<typeof vi.fn>;
    getLayout: ReturnType<typeof vi.fn>;
    updateAppLayout: ReturnType<typeof vi.fn>;
    updateAppTitle: ReturnType<typeof vi.fn>;
  };
  let context: { addIntent: ReturnType<typeof vi.fn>; addFiles: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    gemini = { generateText: vi.fn() };
    builder = { buildFromContext: vi.fn().mockResolvedValue(undefined) };
    registry = {
      getApp: vi.fn().mockReturnValue({ id: 'existing', title: 'Original' }),
      getLayout: vi.fn().mockReturnValue(existingLayout),
      updateAppLayout: vi.fn(),
      updateAppTitle: vi.fn(),
    };
    context = { addIntent: vi.fn(), addFiles: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [Sidebar],
      providers: [
        { provide: Router, useValue: { url: '/app/existing' } },
        { provide: GeminiService, useValue: gemini },
        { provide: AppBuilderService, useValue: builder },
        { provide: MicroAppRegistryService, useValue: registry },
        { provide: ContextService, useValue: context },
      ],
    }).compileComponents();
  });

  it('builds a new app without editing the open app', async () => {
    gemini.generateText.mockReturnValue(of(JSON.stringify({
      type: 'summary', message: 'Ready', summary: 'Goal: track habits',
    })));
    const fixture = TestBed.createComponent(Sidebar);
    fixture.detectChanges();
    const sidebar = fixture.componentInstance as any;
    vi.spyOn(sidebar, 'delay').mockResolvedValue(undefined);
    sidebar.composerMode.set('build');
    sidebar.draft.set('Make a habit tracker');

    sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));

    expect(context.addIntent).toHaveBeenCalledWith('Goal: track habits');
    expect(builder.buildFromContext).toHaveBeenCalledOnce();
    expect(registry.updateAppLayout).not.toHaveBeenCalled();
    expect(gemini.generateText.mock.calls[0][0].prompt).not.toContain('Current app JSON');
  });

  it('keeps Ask mode read-only even if the router requests an update', async () => {
    gemini.generateText.mockReturnValue(of(JSON.stringify({
      mode: 'app_update', message: 'Changing the app',
    })));
    const fixture = TestBed.createComponent(Sidebar);
    fixture.detectChanges();
    const sidebar = fixture.componentInstance as any;
    vi.spyOn(sidebar, 'delay').mockResolvedValue(undefined);
    sidebar.composerMode.set('ask');
    sidebar.draft.set('Change the title');

    sidebar.send();
    await vi.waitFor(() => expect(sidebar.isSending()).toBe(false));

    expect(registry.updateAppLayout).not.toHaveBeenCalled();
    expect(registry.updateAppTitle).not.toHaveBeenCalled();
    expect(builder.buildFromContext).not.toHaveBeenCalled();
    expect(context.addIntent).not.toHaveBeenCalled();
    expect(sidebar.messages().at(-1)?.text).toContain('Ask mode only answers questions');
  });
});
