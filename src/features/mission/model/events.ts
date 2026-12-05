import type { Dive, Event } from '../../../shared/document';
import { DOCK } from '../../../shared/geometry';
import { initialTether } from '../../tether/model/tetherState';

export function event(dive:Dive,type:Event['type'],text:string):Dive {
  return { ...dive, events:[{time:dive.time,type,text,position:dive.vehicle.position},...dive.events] };
}
export function initialDive():Dive {
  return event({
    vehicle:{position:DOCK,charge:100,hull:100,heading:-.16,speed:0},
    time:0,readings:[],samples:[],events:[],trail:[DOCK],route:null,outcome:'active',
    tether: initialTether(), rehearsals: [], selected: null, focus: null, haulRun: null,
  },'dive','潜航器在母船锚点待命');
}
export function downloadDive(dive:Dive) {
  const blob=new Blob([JSON.stringify(dive,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a'); a.href=url; a.download='tide-mark-mission.json'; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
