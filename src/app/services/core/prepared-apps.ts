import { Injectable, signal } from '@angular/core';
import { CodeAppArtifact, validateManifest } from '../../models/code-app';
import { BuildLayout } from './build-layout';
import { OperationCancelledError, throwIfCancelled } from './cancellation';

// Explicitly enabled for this presentation branch. Disable here or in the runtime lab after rehearsal.
export const PREPARED_BUILD_DEMO_ENABLED = true;
const SETTING = 'inscribe.prepared-build-rehearsal.v1';
export const PARKING_DEMO_PROMPT = 'Build a parking timer with a countdown, a spot note, and a +15 min widget button.';
export const PREPARED_APP_ROUTING_RULES = `Prepared app rehearsal is enabled. One existing, fully implemented design is available: preparedAppId "parking-timer". It is a blue parking countdown with a custom starting duration (1–240 minutes, default 60), a manual parking-spot note, Start/End controls and a +15 minute home-widget action. Its deadline persists locally. It does NOT provide GPS, payments, maps, cloud sync, notifications or background alarms. For a NEW build request that fits this design, return intake_summary (or type summary for intake) with optional preparedAppId:"parking-timer", a faithful summary, and a short future-tense confirmation. Use the 60-minute default when unspecified; do not ask a duration follow-up for a matching request. Do not claim to generate its code. Never select it for questions, existing-app edits, attached-file requests or unsupported requirements. Omit preparedAppId for other requests; normal building remains available. The host validates your selection against the actual user request.`;
export const PARKING_BUILD_LAYOUT: BuildLayout = {
  title:'Parking',accent:'#1a5bdf',columns:1,sections:[
    {id:'timer',kind:'metric',label:'Parking countdown',span:1,state:'planned'},
    {id:'controls',kind:'actions',label:'Time controls',span:1,state:'planned'},
    {id:'spot',kind:'form',label:'Parking spot',span:1,state:'planned'},
  ],
};

export function parkingMinutes(request: string): number | null {
  for (const match of request.matchAll(/\b(\d+(?:\.\d+)?)\s*[- ]?\s*(minutes?|mins?|hours?|hrs?)\b/gi)) {
    const before=request.slice(Math.max(0,match.index!-30),match.index),after=request.slice(match.index!+match[0].length,match.index!+match[0].length+25);
    if (/\b(?:add|extend|extra)(?:\s+(?:time|by|another|an?|the timer)){0,3}\s*$|\+\s*$/i.test(before) || /^\s*(?:(?:quick[ -]?)?add|widget)\b/i.test(after)) continue;
    const minutes=Number(match[1])*(/^h/i.test(match[2])?60:1);
    return Number.isInteger(minutes)&&minutes>=1&&minutes<=240?minutes:null;
  }
  if (/\b(?:an?|one) hour and (?:a )?half\b/i.test(request)) return 90;
  const words=request.match(/\b(one|two|three|four|five|six)[ -]hours?\b/i);
  if(words){const minutes=(['one','two','three','four','five','six'].indexOf(words[1].toLowerCase())+1)*60;return minutes<=240?minutes:null;}
  if (/\bhalf an hour\b/i.test(request)) return 30;
  return 60;
}

export function compatibleParkingRequest(request: string): boolean {
  if (!/\bparking\b|\bparked (?:my |the )?car\b|\bcar park\b/i.test(request)) return false;
  if (/\b(?:gps|maps?|geofenc\w*|camera|photos?|scan\w*|payments?|license|number plate|multiple vehicles|multiple cars|cloud|sync|shared|notifications?|alerts?|alarms?|sounds?|weather|reservation|pricing)\b/i.test(request)) return false;
  if (/\b(?:red|green|purple|violet|orange|yellow|pink|light mode|white mode|gradient|fonts?|retheme|redesign)\b/i.test(request)) return false;
  for (const match of request.matchAll(/(?:\badd\s*|\bextend\s*(?:by\s*)?|\+)\s*(\d+)\s*[- ]?\s*(?:minutes?|mins?)\b/gi)) if (Number(match[1])!==15) return false;
  return parkingMinutes(request)!==null;
}

export function preparedStepPreview(artifact:CodeAppArtifact,step:number):CodeAppArtifact {
  const selectors=step===1?'.parking-app [data-prepared-step="controls"],.parking-app [data-prepared-step="spot"]':'.parking-app [data-prepared-step="spot"]';
  return {...artifact,versionId:artifact.versionId+'-rehearsal-'+step,css:artifact.css+'\n'+selectors+'{visibility:hidden;pointer-events:none}'};
}

export function preparedBuildDelay(ms:number,signal?:AbortSignal):Promise<void> {
  return new Promise((resolve,reject)=>{
    const stop=()=>{clearTimeout(timer);signal?.removeEventListener('abort',stop);reject(new OperationCancelledError());};
    const timer=setTimeout(()=>{signal?.removeEventListener('abort',stop);resolve();},ms);
    signal?.addEventListener('abort',stop,{once:true});if(signal?.aborted)stop();
  });
}

@Injectable({providedIn:'root'})
export class PreparedAppsService {
  readonly enabled=signal(this.initialSetting());
  private initialSetting():boolean {try{return PREPARED_BUILD_DEMO_ENABLED&&localStorage.getItem(SETTING)!=='off';}catch{return PREPARED_BUILD_DEMO_ENABLED;}}
  setEnabled(value:boolean):void {this.enabled.set(value);try{localStorage.setItem(SETTING,value?'on':'off');}catch{/* The current rehearsal still works. */}}
  routingInstructions():string {return this.enabled()?PREPARED_APP_ROUTING_RULES:'';}
  select(request:string,_summary:string,hint?:string,hasFiles=false):'parking-timer'|null {
    if (!this.enabled()||hasFiles||hint==='none'||hint&&hint!=='parking-timer')return null;
    const canonical = (value:string) => value.toLowerCase().replace(/[^a-z0-9+ ]/g,'').replace(/\s+/g,' ').trim();
    const selected = hint === 'parking-timer' || canonical(request) === canonical(PARKING_DEMO_PROMPT);
    return selected && compatibleParkingRequest(request) ? 'parking-timer' : null;
  }
  async load(id:string,signal?:AbortSignal):Promise<CodeAppArtifact> {
    if(id!=='parking-timer')throw new Error('Unknown prepared app.');
    const response=await fetch('/micro-app-toolchain/prepared-apps.json',{signal});
    if(!response.ok)throw new Error('The prepared parking app is unavailable. Run the app build step and retry.');
    const entries:unknown=await response.json();throwIfCancelled(signal);
    const item=Array.isArray(entries)?entries.find(entry=>entry?.appId==='prepared-parking-timer'):null;
    if(!item||typeof item.source!=='string'||item.source.length>32000||typeof item.css!=='string'||item.css.length>16000||typeof item.javascript!=='string'||typeof item.digest!=='string'||item.hasWidget!==true)throw new Error('The prepared parking app is incomplete.');
    validateManifest(item.manifest);return item as CodeAppArtifact;
  }
}
