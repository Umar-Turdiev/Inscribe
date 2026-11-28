import { attachGlass } from './glass-renderer';
import { MATERIAL_STYLE } from './material-style';
import { GLASS_HIGHLIGHT, GLASS_PRESETS } from './materials';

describe('transparent shell glass',()=>{
  let cleanups:Array<()=>void>;
  beforeEach(()=>{cleanups=[];});
  afterEach(()=>{cleanups.forEach(close=>close());document.body.replaceChildren();vi.restoreAllMocks();});
  function target(){const element=document.createElement('button');element.textContent='Action';Object.defineProperties(element,{offsetWidth:{value:132},offsetHeight:{value:58}});document.body.append(element);return element;}
  it('keeps the requested top/bottom highlights separate from disabled library lighting',()=>{
    const element=target();cleanups.push(attachGlass(element));
    expect(element.dataset['glassState']).toBe('transparent');
    const layer=element.querySelector<HTMLElement>('.material-backdrop')!;
    expect(layer.style.clipPath).toContain('path(');expect(layer.getAttribute('aria-hidden')).toBe('true');
    expect(getComputedStyle(element).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(element.querySelector('svg.material-highlight')).not.toBeNull();
    expect(element.querySelectorAll('svg mask')).toHaveLength(0);
    const edges=element.querySelectorAll('svg.material-highlight>path');expect(edges).toHaveLength(2);
    expect(edges[0].getAttribute('d')).toBe(edges[1].getAttribute('d'));
    expect(element.querySelectorAll('linearGradient')).toHaveLength(2);
    expect(MATERIAL_STYLE).not.toContain('box-shadow:inset');
    expect(GLASS_HIGHLIGHT).toContain('inset 0 1.2px 0');expect(GLASS_HIGHLIGHT).toContain('inset 0 -0.9px 0');
    for(const preset of Object.values(GLASS_PRESETS)){expect(preset.specular).toBe(0);expect(preset.edgeHighlight).toBe(0);}
  });
  it('allocates no canvas, starts no render loop and leaves unrelated DOM changes alone',async()=>{
    const context=vi.spyOn(HTMLCanvasElement.prototype,'getContext');
    const animation=vi.spyOn(window,'requestAnimationFrame');
    cleanups.push(attachGlass(target()));
    document.body.append(document.createElement('p'));document.dispatchEvent(new Event('scroll'));await Promise.resolve();
    expect(context).not.toHaveBeenCalled();expect(animation).not.toHaveBeenCalled();expect(document.querySelector('canvas')).toBeNull();
  });
  it('preserves native interactions and fully releases its background layer',()=>{
    const element=target(),clicked=vi.fn();element.addEventListener('click',clicked);
    const close=attachGlass(element);element.click();
    expect(clicked).toHaveBeenCalledOnce();expect(element.textContent).toBe('Action');
    close();expect(element.querySelector('[data-glass-layer]')).toBeNull();expect(element.classList.contains('material-surface')).toBe(false);
  });
  it('keeps a lightweight translucent composer with matching edges and no shader canvas',()=>{
    const element=target();element.innerHTML='<textarea></textarea>';
    cleanups.push(attachGlass(element,{preset:'composer',refraction:false}));
    expect(element.dataset['glassDistortion']).toBe('none');
    expect(element.querySelector('canvas')).toBeNull();
    expect(element.querySelectorAll('svg.material-highlight>path')).toHaveLength(2);
    expect((element.querySelector('.material-backdrop') as HTMLElement).style.backgroundColor).toBe('rgba(28, 28, 28, 0.16)');
    const field=element.querySelector('textarea')!;field.value='Still editable';
    expect(field.value).toBe('Still editable');
  });
});
