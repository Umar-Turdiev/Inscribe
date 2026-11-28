import { generatePath, getLayoutSize } from '@lisse/core';
import { CORNERS, GLASS_PRESETS, GLASS_EDGES, GlassPreset, cornerPath } from './materials';
import { MATERIAL_STYLE } from './material-style';

export interface SurfaceOptions { preset?:GlassPreset;radius?:number }
const NS='http://www.w3.org/2000/svg';
const maps=new Map<string,string>();
function displacementMap(width:number,height:number,radius:number,scale:number,magnification:number):string{
  const w=Math.max(1,Math.ceil(width)),h=Math.max(1,Math.ceil(height)),key=w+'x'+h+':'+radius+':'+scale+':'+magnification;
  const existing=maps.get(key);if(existing)return existing;
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const context=canvas.getContext('2d');if(!context)return '';
  const image=context.createImageData(w,h),bevel=Math.min(12,radius),rx=w/2-radius,ry=h/2-radius;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const dx=x+.5-w/2,dy=y+.5-h/2,qx=Math.abs(dx)-rx,qy=Math.abs(dy)-ry,ox=Math.max(qx,0),oy=Math.max(qy,0),length=Math.hypot(ox,oy);
    const distance=radius-(length+Math.min(Math.max(qx,qy),0)),weight=(1-Math.max(0,Math.min(1,distance/Math.max(1,bevel))))**2;
    let nx=0,ny=0;
    if(qx>0&&qy>0){nx=ox/Math.max(length,1);ny=oy/Math.max(length,1);}else if(qx>qy)nx=1;else ny=1;
    const at=(y*w+x)*4,shiftX=-dx*magnification-Math.sign(dx)*nx*weight*scale*.3,shiftY=-dy*magnification-Math.sign(dy)*ny*weight*scale*.3;image.data[at]=128+Math.max(-.49,Math.min(.49,shiftX/scale))*255;image.data[at+1]=128+Math.max(-.49,Math.min(.49,shiftY/scale))*255;image.data[at+2]=128;image.data[at+3]=255;
  }
  context.putImageData(image,0,0);const url=canvas.toDataURL();maps.set(key,url);if(maps.size>32)maps.delete(maps.keys().next().value!);return url;
}

/** True transparent DOM, native distortion where available, and matching Lisse edge paths.
 * No page captures, fake foreground copies, WebGL contexts or continuous rendering. */
export function attachGlass(element:HTMLElement,options:SurfaceOptions={}):()=>void{
  const doc=element.ownerDocument;
  let style=doc.getElementById('inscribe-materials');
  if(!style){style=doc.createElement('style');style.id='inscribe-materials';doc.head.append(style);}
  style.textContent=MATERIAL_STYLE;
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
  const preset=options.preset??'control',filter=make('filter'),map=make('feImage'),displace=make('feDisplacementMap');filter.id=uid+'-distort';filter.setAttribute('filterUnits','userSpaceOnUse');filter.setAttribute('primitiveUnits','userSpaceOnUse');filter.setAttribute('color-interpolation-filters','sRGB');map.setAttribute('result','normal');map.setAttribute('preserveAspectRatio','none');displace.setAttribute('in','SourceGraphic');displace.setAttribute('in2','normal');displace.setAttribute('xChannelSelector','R');displace.setAttribute('yChannelSelector','G');displace.setAttribute('scale',String(GLASS_PRESETS[preset].distortionPx));filter.append(map,displace);defs.append(filter);
  const value='url("#'+filter.id+'")';
  const supported=typeof CSS!=='undefined'&&typeof CSS.supports==='function'&&(CSS.supports('backdrop-filter',value)||CSS.supports('-webkit-backdrop-filter',value));
  element.dataset['glassState']='transparent';element.dataset['glassDistortion']=supported?'native':'unsupported';
  if(supported){layer.style.backdropFilter=value;layer.style.setProperty('-webkit-backdrop-filter',value);}
  const update=()=>{
    const size=getLayoutSize(element),width=size.width||element.offsetWidth,height=size.height||element.offsetHeight;if(!width||!height)return;
    const radius=Math.min(options.radius??(preset==='composer'?CORNERS.composer:CORNERS.control),width/2,height/2),path=generatePath(width,height,{radius,smoothing:CORNERS.smoothing});
    svg.setAttribute('viewBox',`0 0 ${width} ${height}`);outline.setAttribute('d',path);layer.style.clipPath=cornerPath(width,height,radius);
    paths.forEach((edge,index)=>{edge.path.setAttribute('d',path);edge.gradient.setAttribute('y1',String(index===0?0:height-radius));edge.gradient.setAttribute('y2',String(index===0?radius:height));});
    if(supported){filter.setAttribute('x','0');filter.setAttribute('y','0');filter.setAttribute('width',String(width));filter.setAttribute('height',String(height));map.setAttribute('width',String(width));map.setAttribute('height',String(height));map.setAttribute('href',displacementMap(width,height,radius,GLASS_PRESETS[preset].distortionPx,GLASS_PRESETS[preset].magnification));}
  };
  let resize:ResizeObserver|null=null;if(typeof ResizeObserver==='function'){resize=new ResizeObserver(update);resize.observe(element);}update();
  return()=>{resize?.disconnect();svg.remove();layer.remove();element.classList.remove('material-surface');delete element.dataset['glassState'];delete element.dataset['glassDistortion'];element.style.position=position;};
}
