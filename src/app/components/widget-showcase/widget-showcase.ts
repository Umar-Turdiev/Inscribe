import { ChangeDetectionStrategy, Component, ElementRef, ViewChild, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { SquircleDirective } from '../../design/squircle.directive';
import { WIDGET_RADIUS } from '../../design/materials';
import { FAUX_GLASS } from '../../design/faux-glass';

const GLYPHS: Record<string, string[]> = {
  '2':['01110','10001','00001','00010','00100','01000','11111'],
  '4':['00010','00110','01010','10010','11111','00010','00010'],
  '3':['11110','00001','00001','01110','00001','00001','11110'],
  '8':['01110','10001','10001','01110','10001','10001','01110'],
  ':':['0','0','1','0','1','0','0'],
};
function clockDots() {
  let offset=0;
  return [...'24:38'].flatMap(char=>{
    const rows=GLYPHS[char],start=offset;offset+=(rows[0].length+1)*4;
    return rows.flatMap((row,y)=>[...row].map((value,x)=>({x:start+x*4+2,y:y*4+2,on:value==='1'})));
  });
}

/** A screenshot artboard only: no app registry, saved records, network requests or timers. */
@Component({
  selector:'app-widget-showcase',
  imports:[SquircleDirective],
  templateUrl:'./widget-showcase.html',
  styleUrl:'./widget-showcase.scss',
  changeDetection:ChangeDetectionStrategy.OnPush,
  host:{'[style.--glass-fill]':'glass.normal','[style.--dark-glass-fill]':'glass.dark','[style.--glass-blur]':'glass.blur','[style.--glass-edge]':'glass.edge','[style.--dark-glass-edge]':'glass.darkEdge'},
})
export class WidgetShowcase {
  @ViewChild('collection') private collection!: ElementRef<HTMLElement>;
  protected readonly exportMode = inject(ActivatedRoute).snapshot.queryParamMap.has('export');
  protected readonly exporting = signal(false);
  protected readonly exportError = signal('');

  protected async downloadPng() {
    this.exporting.set(true);
    this.exportError.set('');
    try {
      const { toBlob } = await import('html-to-image');
      await document.fonts.ready;
      const blob = await toBlob(this.collection.nativeElement, { pixelRatio: 4, skipFonts: true });
      if (!blob) throw new Error('PNG capture failed');
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'inscribe-nine-widgets-transparent.png';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      this.exportError.set('Could not export. Please try again.');
    } finally {
      this.exporting.set(false);
    }
  }

  protected readonly radius=WIDGET_RADIUS;
  protected readonly glass=FAUX_GLASS;
  protected readonly dots=clockDots();
  protected readonly widgets=[
    {id:'weather',name:'Weather',base:'#f0d781',edge:'#fff4ce',ink:'#453510',light:true},
    {id:'music',name:'Now playing',base:'#e8b7c7',edge:'#fff0f5',ink:'#402630',light:true},
    {id:'focus',name:'Deep focus',base:'#242840',edge:'#858ec5',ink:'#efefff',light:false},
    {id:'run',name:'Morning run',base:'#792b4c',edge:'#f79abc',ink:'#fff5f9',light:false},
    {id:'reading',name:'Reading',base:'#e2dcc9',edge:'#fff9e9',ink:'#303b2e',light:true},
    {id:'water',name:'Water tally',base:'#075e68',edge:'#70dfdb',ink:'#f0fffe',light:false},
    {id:'spend',name:'Weekly spend',base:'#c3d985',edge:'#f0ffd1',ink:'#283718',light:true},
    {id:'reminders',name:'Reminders',base:'#30232e',edge:'#bc759e',ink:'#fff1f8',light:false},
    {id:'trip',name:'Next escape',base:'#233d79',edge:'#8eaefc',ink:'#f5f7ff',light:false},
  ] as const;
  protected readonly spending=[37,65,43,84,55,100,70];
}
