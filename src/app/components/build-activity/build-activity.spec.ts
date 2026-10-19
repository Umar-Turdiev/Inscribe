import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AppBuilderService } from '../../services/core/app-builder';
import { BuildActivity } from './build-activity';

describe('BuildActivity', () => {
  it('shows live steps, elapsed time, and expandable error details', async () => {
    const builder = {
      status: signal({ phase: 'building', message: 'Checking TypeScript' }),
      elapsedMs: signal(12_000),
      debug: signal({ generationAttempts: 2 }),
      events: signal([
        { id: 1, elapsedMs: 0, kind: 'info', label: 'Starting a new app' },
        { id: 2, elapsedMs: 11_000, kind: 'error', label: 'TypeScript check failed',
          detail: 'TypeScript check failed:\napp.tsx:4 Bad property.' },
      ]),
    };
    await TestBed.configureTestingModule({
      imports: [BuildActivity],
      providers: [{ provide: AppBuilderService, useValue: builder }],
    }).compileComponents();
    const fixture = TestBed.createComponent(BuildActivity);
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Checking TypeScript');
    expect(text).toContain('Elapsed 0:12');
    expect(text).toContain('2 model requests');
    expect(fixture.nativeElement.querySelector('[role="log"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('details pre').textContent).toContain('app.tsx:4');
  });

  it('shows input and output totals at the end and includes them in copied activity', async () => {
    const builder = {
      status: signal({ phase: 'done', message: 'App ready.' }), elapsedMs: signal(1000),
      debug: signal({ generationAttempts: 2, promptTokens: 12345, outputTokens: 678,
        thinkingTokens: 78, cachedTokens: 1000, usageRequests: 2 }),
      events: signal([{ id: 1, elapsedMs: 1000, kind: 'success', label: 'App saved' }]),
    };
    await TestBed.configureTestingModule({ imports: [BuildActivity],
      providers: [{ provide: AppBuilderService, useValue: builder }],
    }).compileComponents();
    const fixture = TestBed.createComponent(BuildActivity);
    fixture.detectChanges();
    const footer = fixture.nativeElement.querySelector('[aria-label="Build token usage"]');
    expect(footer.textContent).toContain('12,345');
    expect(footer.textContent).toContain('678');
    expect(footer.textContent).toContain('Output includes 78 thinking tokens');
    expect(footer.textContent).toContain('1,000 input tokens were cached');
    expect(footer.textContent).not.toContain('Partial totals');
    expect(fixture.nativeElement.querySelector('ol').compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    try {
      await (fixture.componentInstance as any).copyLog();
      expect(writeText.mock.calls[0][0]).toContain('Input tokens: 12,345\nOutput tokens: 678');
    } finally { vi.unstubAllGlobals(); }
  });

  it('labels missing or interrupted usage as partial instead of claiming zero', async () => {
    const builder = {
      status: signal({ phase: 'idle', message: 'Build stopped' }), elapsedMs: signal(1000),
      debug: signal({ generationAttempts: 1, promptTokens: null, outputTokens: null,
        thinkingTokens: null, cachedTokens: null, usageRequests: 0 }), events: signal([]),
    };
    await TestBed.configureTestingModule({ imports: [BuildActivity],
      providers: [{ provide: AppBuilderService, useValue: builder }],
    }).compileComponents();
    const fixture = TestBed.createComponent(BuildActivity);
    fixture.detectChanges();
    const footer = fixture.nativeElement.querySelector('footer');
    expect(footer.textContent).toContain('Partial totals');
    expect([...footer.querySelectorAll('dd')].map((el: any) => el.textContent.trim())).toEqual(['Unavailable', 'Unavailable']);
  });
});
