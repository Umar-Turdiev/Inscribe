import { Component, Input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { ThinkingOrbComponent } from '../thinking-orb/thinking-orb';
import { INDICATOR_STATES, IndicatorsPage } from './indicators';

@Component({ selector: 'app-thinking-orb', template: '' })
class StubOrb {
  @Input() state = '';
  @Input() size = 48;
}

describe('presentation indicators', () => {
  const params = new BehaviorSubject(convertToParamMap({}));

  beforeEach(async () => {
    params.next(convertToParamMap({}));
    await TestBed.configureTestingModule({
      imports: [IndicatorsPage],
      providers: [{ provide: ActivatedRoute, useValue: { queryParamMap: params } }],
    }).overrideComponent(IndicatorsPage, {
      remove: { imports: [ThinkingOrbComponent] }, add: { imports: [StubOrb] },
    }).compileComponents();
  });

  it('selects each existing indicator from the live status parameter', () => {
    const fixture = TestBed.createComponent(IndicatorsPage);
    for (const indicator of INDICATOR_STATES) {
      params.next(convertToParamMap({ status: indicator.id }));
      fixture.detectChanges();
      const orb = fixture.debugElement.query(By.directive(StubOrb)).componentInstance as StubOrb;
      expect(orb.state).toBe(indicator.state);
      expect(orb.size).toBe(200);
      expect(fixture.nativeElement.querySelector('main').getAttribute('aria-label')).toBe(indicator.label);
    }
    expect(fixture.nativeElement.textContent.trim()).toBe('');
  });

  it('defaults missing and invalid statuses to the first indicator', () => {
    const fixture = TestBed.createComponent(IndicatorsPage);
    for (const status of ['', '0', '5', 'unknown']) {
      params.next(convertToParamMap({ status }));
      fixture.detectChanges();
      expect(fixture.debugElement.query(By.directive(StubOrb)).componentInstance.state).toBe('connecting');
    }
  });

  it('removes the app minimum-width override when leaving the embed', () => {
    const fixture = TestBed.createComponent(IndicatorsPage);
    fixture.detectChanges();
    expect(document.body.classList.contains('indicators-embed')).toBe(true);
    fixture.destroy();
    expect(document.body.classList.contains('indicators-embed')).toBe(false);
  });
});
