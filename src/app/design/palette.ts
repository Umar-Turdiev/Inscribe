export interface MaterialPalette { color: string; edge: string; ink: string; accentInk: string }
function rgb(value: string): number[] | null {
  const text=value.trim();
  if(/^#[\da-f]{3}$/i.test(text)) return text.slice(1).split('').map(c=>parseInt(c+c,16));
  if(/^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(text)) return [1,3,5].map(i=>parseInt(text.slice(i,i+2),16));
  const parts=text.match(/^rgba?\(\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)/i);
  if(parts) return parts.slice(1,4).map(c=>Math.max(0,Math.min(255,Number(c))));
  const hs=text.match(/^hsla?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)%\s*[, ]\s*([\d.]+)%/i);
  if(hs) return rgb(hsl(Number(hs[1])%360,Math.min(1,Number(hs[2])/100),Math.min(1,Number(hs[3])/100)));
  return text==='white'?[255,255,255]:text==='black'?[0,0,0]:null;
}
export function luminance(color: string): number {
  const values=(rgb(color)||[63,71,67]).map(v=>{const s=v/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;});
  return values[0]*.2126+values[1]*.7152+values[2]*.0722;
}
export function contrastInk(color: string): string {
  const light='#faf8f3',dark='#211c18',value=luminance(color);
  const contrast=(ink:string)=>{const l=luminance(ink);return (Math.max(value,l)+.05)/(Math.min(value,l)+.05);};
  return contrast(light)>=contrast(dark)?light:dark;
}
function hex(channels:number[]) {return '#'+channels.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');}
function hsl(h:number,s:number,l:number): string {
  const c=(1-Math.abs(2*l-1))*s,x=c*(1-Math.abs(h/60%2-1)),m=l-c/2;
  const values=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x];
  return hex(values.map(v=>(v+m)*255));
}
export function createPalette(color: string, edge?: string): MaterialPalette {
  const base=rgb(color)?color:'#3f4743',values=rgb(base)!;
  let light=edge&&rgb(edge)?edge:hex(values.map(v=>v+(255-v)*(luminance(base)>.25?.82:.45)));
  if(!edge&&luminance(light)<=luminance(base)) light='#eee5d9';
  return {color:base,edge:light,ink:contrastInk(base),accentInk:contrastInk(light)};
}
/** Approved pairs are exact. Other themes use related hues with a brighter, less saturated edge. */
export const PALETTES = {
  workout:createPalette('rgb(11, 65, 63)','#57cfa4'),
  focus:createPalette('rgb(19, 25, 45)','#3e4b83'),
  budget:{...createPalette('rgb(231, 143, 53)','#f7ecdd'),ink:'#ffffff'},
  reminders:createPalette('rgb(23, 21, 27)','#964b66'),
  clear:createPalette('#2c302e','#949d95'),
};
/** Saturated colored centers and luminous related edges, without an orange/brown default. */
export const WIDGET_PALETTES = {
  jade:createPalette('#14574c','#59e7ba'),
  iris:createPalette('#453075','#ba9aff'),
  lagoon:createPalette('#125663','#67e0e9'),
  berry:createPalette('#712b53','#ff92c7'),
  cobalt:createPalette('#273d79','#8cafff'),
  fern:createPalette('#365627','#b8eb74'),
  cherry:createPalette('#752b49','#ff8eae'),
  ocean:createPalette('#194f6d','#80d5ff'),
};
export function sameColor(a: string, b: string): boolean {
  const first=rgb(a),second=rgb(b);
  return !!first && !!second && first.every((channel,index)=>channel===second[index]);
}
export function suggestPalette(seed: string, used: string[] = []): MaterialPalette {
  let hash=2166136261;for(const char of seed.toLowerCase())hash=Math.imul(hash^char.charCodeAt(0),16777619)>>>0;
  const choices=Object.values(WIDGET_PALETTES),start=((hash^(hash>>>16))>>>0)%choices.length;
  return Array.from({length:choices.length},(_,offset)=>choices[(start+offset)%choices.length])
    .find(palette=>!used.some(color=>sameColor(color,palette.color))) ?? choices[start];
}
