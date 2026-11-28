import { generatePath, getLayoutSize } from '@lisse/core';
import { CORNERS, GLASS_EDGES, GlassPreset, cornerPath } from './materials';
import { MATERIAL_STYLE } from './material-style';
import { attachGlassScene } from './glass-scene';

export interface SurfaceOptions { preset?:GlassPreset;radius?:number;refraction?:boolean }
const NS='http://www.w3.org/2000/svg';
/** Transparent shell surfaces with the library's shared WebGL refraction and Lisse edges. */
export function attachGlass(element:HTMLElement,options:SurfaceOptions={}):()=>void{
  const doc=element.ownerDocument;
  let style=doc.getElementById('inscribe-materials');
  if(!style){style=doc.createElement('style');style.id='inscribe-materials';doc.head.append(style);}
  if(style.textContent!==MATERIAL_STYLE)style.textContent=MATERIAL_STYLE;
  const position=element.style.position;if(!getComputedStyle(element).position||getComputedStyle(element).position==='static')element.style.position='relative';
  const layer=doc.createElement('div');layer.className='material-backdrop';layer.dataset['glassLayer']='';layer.setAttribute('aria-hidden','true');element.prepend(layer);element.classList.add('material-surface');
  const make=(tag:string)=>doc.createElementNS(NS,tag);
  const svg=make('svg');svg.classList.add('material-highlight');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');svg.setAttribute('preserveAspectRatio','none');element.append(svg);
  const defs=make('defs');svg.append(defs);
  const uid='material-'+Math.random().toString(36).slice(2),clip=make('clipPath'),outline=make('path');clip.id=uid+'-clip';clip.setAttribute('clipPathUnits','userSpaceOnUse');clip.append(outline);defs.append(clip);
  const paths=GLASS_EDGES.map((edge,index)=>{
    const gradient=make('linearGradient');gradient.id=uid+'-edge-'+index;gradient.setAttribute('gradientUnits','userSpaceOnUse');gradient.setAttribute('x1','0');gradient.setAttribute('x2','0');
    for(const [offset,opacity]of index===0?[[0,edge.opacity],[1,0]]:[[0,0],[1,edge.opacity]]){const stop=make('stop');stop.setAttribute('offset',String(offset));stop.setAttribute('stop-color',edge.color);stop.setAttribute('stop-opacity',String(opacity));gradient.append(stop);}
    defs.append(gradient);const path=make('path');path.setAttribute('fill','none');path.setAttribute('stroke','url(#'+gradient.id+')');path.setAttribute('stroke-width',String(edge.width*2));path.setAttribute('clip-path','url(#'+clip.id+')');svg.append(path);return{path,gradient};
  });
  const preset=options.preset??'control';
  let currentRadius=0;
  const refracts=options.refraction!==false;
  element.dataset['glassState']=refracts?'transparent':'translucent';element.dataset['glassDistortion']=refracts?'loading':'none';
  if(!refracts)layer.style.backgroundColor='var(--faux-glass-bg, rgb(65 65 65 / 24%))';
  const scene=refracts?attachGlassScene(element,layer,preset,()=>currentRadius):{update(){},close(){}};
  const update=()=>{
    const size=getLayoutSize(element),width=size.width||element.offsetWidth,height=size.height||element.offsetHeight;if(!width||!height)return;
    const radius=Math.min(options.radius??(preset==='composer'?CORNERS.composer:CORNERS.control),width/2,height/2),path=generatePath(width,height,{radius,smoothing:CORNERS.smoothing});
    svg.setAttribute('viewBox',`0 0 ${width} ${height}`);outline.setAttribute('d',path);layer.style.clipPath=cornerPath(width,height,radius);
    paths.forEach((edge,index)=>{edge.path.setAttribute('d',path);edge.gradient.setAttribute('y1',String(index===0?0:height-radius));edge.gradient.setAttribute('y2',String(index===0?radius:height));});
    currentRadius=radius;scene.update();
  };
  let resize:ResizeObserver|null=null;if(typeof ResizeObserver==='function'){resize=new ResizeObserver(update);resize.observe(element);}update();
  return()=>{scene.close();resize?.disconnect();svg.remove();layer.remove();element.classList.remove('material-surface');delete element.dataset['glassState'];delete element.dataset['glassDistortion'];element.style.position=position;};
}
