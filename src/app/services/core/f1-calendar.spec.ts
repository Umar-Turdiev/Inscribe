import { TestBed } from '@angular/core/testing';
import { F1CalendarService } from './f1-calendar';
import { RETRIEVAL_SETTINGS } from './retrieval';
import { CodeAppBridge } from './code-app-bridge';
import { REFERENCE_MANIFEST } from '../../testing/reference-code-app';
const sample=()=>({races:[{id:'abu-2026',season:2026,round:23,name:'Abu Dhabi Grand Prix',location:'Abu Dhabi',circuit:'Yas Marina',timeZone:'Asia/Dubai',raceDate:'2026-12-06',startsAt:1796562000000,endsAt:1796569200000,url:'https://www.formula1.com/en/racing/2026/united-arab-emirates'}],fetchedAt:Date.now(),stale:false,source:'https://www.formula1.com/en/racing'});
afterEach(()=>{localStorage.removeItem('inscribe.official-f1-calendar.v1');vi.unstubAllGlobals();});
it('shares a valid calendar request between app and widget and retains it offline',async()=>{
  TestBed.configureTestingModule({providers:[{provide:RETRIEVAL_SETTINGS,useValue:{functionUrl:'http://127.0.0.1:8080'}}]});
  const request=vi.fn().mockResolvedValue({ok:true,json:async()=>sample()});vi.stubGlobal('fetch',request);const service=TestBed.inject(F1CalendarService);
  await Promise.all([service.get(),service.get()]);expect(request).toHaveBeenCalledOnce();
  const old={...sample(),fetchedAt:Date.now()-7*3600000};localStorage.setItem('inscribe.official-f1-calendar.v1',JSON.stringify(old));TestBed.resetTestingModule();
  TestBed.configureTestingModule({providers:[{provide:RETRIEVAL_SETTINGS,useValue:{functionUrl:'http://127.0.0.1:8080'}}]});request.mockRejectedValue(new Error('offline'));const restored=await TestBed.inject(F1CalendarService).get();expect(restored.stale).toBe(true);expect(restored.races).toEqual(old.races);
});
it('does not grant network access to arbitrary apps through the calendar bridge',async()=>{
  const value=sample();const calendar={get:vi.fn().mockResolvedValue(value)};const bridge=new CodeAppBridge({} as any,null,calendar as any);const message={kind:'request',id:'calendar',op:'calendar.f1',payload:{}};
  await expect(bridge.dispatch('other',REFERENCE_MANIFEST,message)).rejects.toThrow('not granted');expect(calendar.get).not.toHaveBeenCalled();
  await expect(bridge.dispatch('race',{...REFERENCE_MANIFEST,capabilities:['f1-calendar']},message)).resolves.toEqual(value);
});
