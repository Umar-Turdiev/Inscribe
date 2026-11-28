import { AfterViewInit, Directive, ElementRef, Input, OnChanges, OnDestroy } from '@angular/core';
import { attachGlass } from './glass-renderer';
import { GlassPreset } from './materials';

@Directive({selector:'[appSurface]'})
export class SurfaceDirective implements AfterViewInit,OnChanges,OnDestroy{
  @Input() appSurface:GlassPreset='control';
  @Input() surfaceActive=true;
  @Input() surfaceRefraction=true;
  private ready=false;
  private close?:()=>void;
  constructor(private element:ElementRef<HTMLElement>){}
  ngAfterViewInit(){this.ready=true;this.install();}
  ngOnChanges(){if(this.ready)this.install();}
  ngOnDestroy(){this.close?.();}
  private install(){this.close?.();this.close=undefined;if(this.surfaceActive)this.close=attachGlass(this.element.nativeElement,{preset:this.appSurface,refraction:this.surfaceRefraction});}
}
