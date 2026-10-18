import { EXTENDED_CONTROLS_BOOTSTRAP } from './code-app-controls';

interface Element {
  type: string | ((props: Record<string, any>) => Element);
  props: Record<string, any>;
}

const React = {
  createElement: (type: Element['type'], props: Record<string, any> | null, ...children: any[]): Element => ({
    type, props: { ...props, children: children.flat(Infinity) },
  }),
  useId: () => 'test-tabs',
  useState: (initial: unknown) => [initial, vi.fn()],
  useRef: () => ({ current: null }),
  useEffect: () => undefined,
};
const controls = new Function('React', EXTENDED_CONTROLS_BOOTSTRAP + '; return extendedUI;')(React);
function elements(element: Element): Element[] {
  return [element, ...element.props['children'].filter((child: unknown) => child && typeof child === 'object')
    .flatMap((child: Element) => elements(child))];
}

describe('shared form and chart controls', () => {
  it('preserves zero slider values and clamps out-of-range values', () => {
    const zero = controls.Slider({ value: 0, min: 0, max: 100 });
    expect(zero.props['value']).toBe(0);
    expect(zero.props['style']['--slider-progress']).toBe('0%');
    expect(controls.Slider({ value: 200, max: 100 }).props['value']).toBe(100);
    expect(controls.Slider({ value: -5, min: 0 }).props['value']).toBe(0);
  });

  it('uses native select options and disabled form semantics', () => {
    const select = controls.Select({ value: 'personal', disabled: true,
      options: [{ value: 'personal', label: 'Personal' }, { value: 'archived', label: 'Archived', disabled: true }] });
    expect(select.type).toBe('select');
    expect(select.props['disabled']).toBe(true);
    expect(elements(select).find(element => element.type === 'option' && element.props['value'] === 'archived')?.props['disabled']).toBe(true);
    const switchElement = controls.Switch({ label: 'Notifications', checked: true, disabled: true });
    const rendered = switchElement.type(switchElement.props);
    const input = elements(rendered).find(element => element.type === 'input')!;
    expect(input.props).toMatchObject({ role: 'switch', type: 'checkbox', checked: true, disabled: true });
  });

  it('moves tab focus and selection past disabled items with arrow keys', () => {
    const onChange = vi.fn();
    const tabs = controls.Tabs({ value: 'first', onChange, items: [
      { value: 'first', label: 'First', content: 'First panel' },
      { value: 'second', label: 'Disabled', disabled: true },
      { value: 'third', label: 'Third', content: 'Third panel' },
    ] });
    const nodes = elements(tabs);
    const buttons = nodes.filter(element => element.props['role'] === 'tab');
    const focus = [vi.fn(), vi.fn(), vi.fn()];
    const preventDefault = vi.fn();
    buttons[0].props['onKeyDown']({ key: 'ArrowRight', preventDefault,
      currentTarget: { parentElement: { children: focus.map(focus => ({ focus })) } } });
    expect(onChange).toHaveBeenCalledWith('third');
    expect(focus[2]).toHaveBeenCalledOnce();
    expect(buttons.map(element => element.props['tabIndex'])).toEqual([0, -1, -1]);
    expect(nodes.filter(element => element.props['role'] === 'tabpanel').map(element => element.props['hidden'])).toEqual([false, true, true]);
  });

  it('renders finite bars on both sides of zero and exposes their exact values', () => {
    const chart = controls.Chart({ type: 'bar', label: 'Balance', data: [
      { label: 'Expense', value: -20 }, { label: 'Income', value: 40 }, { label: 'Invalid', value: NaN },
    ] });
    const nodes = elements(chart);
    const bars = nodes.filter(element => element.type === 'rect' && element.props['fill'] !== 'transparent');
    expect(bars).toHaveLength(2);
    expect(bars.every(element => Number.isFinite(element.props['y']) && element.props['height'] > 0)).toBe(true);
    expect(nodes.filter(element => element.props['role'] === 'button').map(element => element.props['aria-label']))
      .toEqual(['Expense: -20', 'Income: 40']);
    expect(nodes.some(element => element.type === 'table')).toBe(true);
  });

  it('handles empty charts and non-positive donut values without invalid SVG', () => {
    for (const data of [[], [{ label: 'Zero', value: 0 }], [{ label: 'Negative', value: -1 }]]) {
      const nodes = elements(controls.Chart({ type: 'donut', label: 'Allocation', data }));
      expect(nodes.some(element => element.type === 'svg')).toBe(false);
      expect(nodes.find(element => element.props['role'] === 'status')?.props['children']).toEqual(['No data']);
    }
  });

  it('keeps small fractional chart axes and totals distinct from zero', () => {
    const data = [{ label: 'First', value: .001 }, { label: 'Second', value: .002 }];
    const bar = elements(controls.Chart({ label: 'Amounts', type: 'bar', data }));
    const ticks = bar.filter(element => element.type === 'text' && element.props['className'] === 'inscribe-chart-label').slice(0, 3);
    expect(ticks.map(element => element.props['children'][0])).toEqual([0, .001, .002]);
    const donut = elements(controls.Chart({ label: 'Amounts', type: 'donut', data }));
    expect(donut.find(element => element.props['className'] === 'inscribe-chart-total')?.props['children']).toEqual(['0.003']);
  });

  it('renders a single progress arc with a percentage readout', () => {
    const ring = controls.ProgressRing({ label: 'Battery', value: 65 });
    expect(ring.props).toMatchObject({ role: 'progressbar', 'aria-label': 'Battery',
      'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': 65, 'aria-valuetext': '65%' });
    const nodes = elements(ring);
    const circles = nodes.filter(element => element.type === 'circle');
    expect(circles).toHaveLength(2); // Background track and one continuous value arc.
    expect(1 - circles[1].props['strokeDashoffset'] / circles[1].props['strokeDasharray']).toBeCloseTo(.65);
    expect(nodes.find(element => element.props['className'] === 'inscribe-ring-value')?.props['children']).toEqual(['65%']);
  });

  it('supports a fractional goal and units for water intake', () => {
    const ring = controls.ProgressRing({ label: 'Water intake', value: 1.5, max: 2, unit: 'L' });
    expect(ring.props).toMatchObject({ 'aria-valuenow': 1.5, 'aria-valuemax': 2, 'aria-valuetext': '1.5 of 2 L' });
    const nodes = elements(ring);
    const arc = nodes.filter(element => element.type === 'circle')[1];
    expect(1 - arc.props['strokeDashoffset'] / arc.props['strokeDasharray']).toBeCloseTo(.75);
    expect(nodes.find(element => element.props['className'] === 'inscribe-ring-value')?.props['children']).toEqual(['1.5 L']);
  });

  it('handles empty, full, out-of-range, and invalid ring values without invalid geometry', () => {
    for (const [value, expected] of [[0, 0], [-10, 0], [100, 100], [150, 100], [NaN, 0]]) {
      const ring = controls.ProgressRing({ label: 'Battery', value });
      const arc = elements(ring).filter(element => element.type === 'circle')[1];
      expect(ring.props['aria-valuenow']).toBe(expected);
      expect(arc.props['opacity']).toBe(expected > 0 ? 1 : 0);
      expect(Number.isFinite(arc.props['strokeDashoffset'])).toBe(true);
      if (expected === 100) expect(arc.props['strokeDashoffset']).toBe(0);
    }
    const invalidGoal = controls.ProgressRing({ label: 'Goal', value: 50, max: 0, size: 0, strokeWidth: 999 });
    expect(invalidGoal.props['aria-valuemax']).toBe(100);
    expect(elements(invalidGoal).filter(element => element.type === 'circle').every(element => element.props['r'] > 0)).toBe(true);
  });

  it('keeps the actual unit amount after exceeding a ring goal while capping the arc', () => {
    const ring = controls.ProgressRing({ label: 'Water intake', value: 3, max: 2, unit: 'L' });
    expect(ring.props).toMatchObject({ 'aria-valuenow': 2, 'aria-valuemax': 2, 'aria-valuetext': '3 of 2 L' });
    const nodes = elements(ring);
    expect(nodes.find(element => element.props['className'] === 'inscribe-ring-value')?.props['children']).toEqual(['3 L']);
    expect(nodes.filter(element => element.type === 'circle')[1].props['strokeDashoffset']).toBe(0);
    const small = elements(controls.ProgressRing({ label: 'Amount', value: .001, max: 1, unit: 'L' }));
    expect(small.find(element => element.props['className'] === 'inscribe-ring-value')?.props['children']).toEqual(['0.001 L']);
  });
});
