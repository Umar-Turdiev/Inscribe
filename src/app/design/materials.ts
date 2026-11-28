import { generateClipPath } from '@lisse/core/path';
import type { GlassConfig } from '@ybouane/liquidglass';

export type GlassPreset='control'|'composer';
export const CORNERS={smoothing:0.65,control:999,composer:30} as const;
export const GLASS_EDGES=[{width:1.2,color:'#b5b9ca',opacity:.34},{width:.9,color:'#969aad',opacity:.42}] as const;
export const WIDGET_RADIUS=60;
export const GLASS_HIGHLIGHT='inset 0 1.2px 0 rgba(181,185,202,.34), inset 0 -0.9px 0 rgba(150,154,173,.42)';
// The library is installed for later optics work. Its lighting is explicitly disabled in matte mode.
export const GLASS_PRESETS:Record<GlassPreset,Partial<GlassConfig>&{blurPx:number;distortionPx:number;magnification:number}>={
  control:{blurPx:0,distortionPx:12,magnification:.08,specular:0,edgeHighlight:0,fresnel:0,tintStrength:0},
  composer:{blurPx:0,distortionPx:8,magnification:.025,specular:0,edgeHighlight:0,fresnel:0,tintStrength:0},
};
export function cornerPath(width:number,height:number,radius:number):string{
  return generateClipPath(width,height,{radius:Math.min(radius,width/2,height/2),smoothing:CORNERS.smoothing});
}
