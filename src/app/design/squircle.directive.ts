import {AfterViewInit,Directive,ElementRef,Input,OnChanges,OnDestroy} from '@angular/core';
import {createSvgEffects,getLayoutSize,generateClipPath,type SvgEffectsHandle} from '@lisse/core';
import {CORNERS,WIDGET_RADIUS} from './materials';

/** Widget geometry and ambient edge follow one path. This is not a glass surface. */
@Directive({selector:'[appSquircle]'})
export class SquircleDirective implements AfterViewInit,OnChanges,OnDestroy{
  @Input() appSquircle=WIDGET_RADIUS;
  @Input() squircleEdge?:string;
  private effects?:SvgEffectsHandle;
  private resize?:ResizeObserver;
  private clip='';private radius='';private isolation='';
  constructor(private ref:ElementRef<HTMLElement>){}
  ngAfterViewInit(){
    const el=this.ref.nativeElement;this.clip=el.style.clipPath;this.radius=el.style.borderRadius;this.isolation=el.style.isolation;el.style.isolation='isolate';
    const before=new Set(el.children);this.effects=createSvgEffects(el);
    for(const child of el.children)if(!before.has(child)){child.setAttribute('aria-hidden','true');(child as SVGElement).style.zIndex='-1';}
    if(typeof ResizeObserver==='function'){this.resize=new ResizeObserver(()=>this.update());this.resize.observe(el);}
    this.update();
  }
  ngOnChanges(){if(this.effects)this.update();}
  private update(){
    const el=this.ref.nativeElement,size=getLayoutSize(el);if(!size.width||!size.height)return;
    const corners={radius:this.appSquircle,smoothing:CORNERS.smoothing};el.style.clipPath=generateClipPath(size.width,size.height,corners);el.style.borderRadius='0';el.dataset['cornerRadius']=String(this.appSquircle);
    this.effects?.update(corners,{innerShadow:{offsetX:0,offsetY:0,blur:30,spread:3,color:this.squircleEdge||'#8c9290',opacity:this.squircleEdge?1:.2}},size.width,size.height);
  }
  ngOnDestroy(){this.resize?.disconnect();this.effects?.destroy();const el=this.ref.nativeElement;el.style.clipPath=this.clip;el.style.borderRadius=this.radius;el.style.isolation=this.isolation;delete el.dataset['cornerRadius'];}
}
