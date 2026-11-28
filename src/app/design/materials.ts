import { generateClipPath } from '@lisse/core/path';
import type { GlassConfig } from '@ybouane/liquidglass';

export type GlassPreset='control'|'composer';
export const CORNERS={smoothing:0.65,control:999,composer:30} as const;
export const GLASS_EDGES=[{width:1.2,color:'#b5b9ca',opacity:.34},{width:.9,color:'#969aad',opacity:.42}] as const;
export const WIDGET_RADIUS=60;
export const GLASS_HIGHLIGHT='inset 0 1.2px 0 rgba(181,185,202,.34), inset 0 -0.9px 0 rgba(150,154,173,.42)';
// The library's actual shader, with our own edge strokes and no added lighting/color.
export const GLASS_PRESETS:Record<GlassPreset,Partial<GlassConfig>>={
  control:{refraction:.25,zRadius:24,blurAmount:.07,chromAberration:0,specular:0,edgeHighlight:0,fresnel:0,tintStrength:0,shadowOpacity:0,brightness:.035,distortion:0},
  composer:{refraction:.20,zRadius:24,blurAmount:.05,chromAberration:0,specular:0,edgeHighlight:0,fresnel:0,tintStrength:0,shadowOpacity:0,brightness:.035,distortion:0},
};
export function cornerPath(width:number,height:number,radius:number):string{
  return generateClipPath(width,height,{radius:Math.min(radius,width/2,height/2),smoothing:CORNERS.smoothing});
}
