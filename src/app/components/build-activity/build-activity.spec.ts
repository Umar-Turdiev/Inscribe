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
    expect(text).toContain('2 attempts used');
    expect(fixture.nativeElement.querySelector('[role="log"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('details pre').textContent).toContain('app.tsx:4');
  });
});
