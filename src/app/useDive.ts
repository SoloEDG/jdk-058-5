import { useCallback, useEffect, useState } from 'react';
import { distance, DOCK, type Point } from '../shared/geometry';
import type { Channel, Dive } from '../shared/document';
import { event, initialDive, planRoute } from '../features/mission';
import { maneuver } from '../features/pilot';
import { bottleCount, collect } from '../features/samples';
import { newReading, scanCost } from '../features/sensors';
import { blocked } from '../features/terrain';
import { planReturnTether, stepDiveTether, tetherOps } from '../features/tether';

function advance(dive:Dive,destination:Point,throttle:number, holdCourse=false) {
  const result=maneuver(dive.vehicle,destination,dive.time,throttle,holdCourse);
  if (result.vehicle===dive.vehicle) return dive;
  const position=result.vehicle.position;
  let next={ ...dive, vehicle:result.vehicle, time:result.time, trail:[...dive.trail,position] };
  next=stepDiveTether(next,result.time-dive.time);
  if (!next.vehicle.charge || !next.vehicle.hull) return event({...next,outcome:'lost'},'lost','潜航任务中止');
  if (distance(position,DOCK)<24 && dive.trail.some(p=>distance(p,DOCK)>55)) {
    return event({...next,outcome:'returned',route:null},'dock',`已返回母船 · 带回 ${next.samples.length} 瓶`);
  }
  if (result.collision) return event(next,'dive','航道受阻 · 艇体受损');
  return next;
}

export function useDive() {
  const [dive,setDive]=useState(initialDive);
  const [throttle,setThrottle]=useState(3);
  const [channel,setChannel]=useState<Channel>('thermal');
  const [course,setCourse]=useState<Point[]>([]);
  const active=dive.outcome==='active';

  // 放/收缆与时间一起推进；收缆时艇被拖回，放缆只改缆长
  useEffect(()=>{
    if(!active) return;
    const timer=setTimeout(()=>{
      setDive(d=>{
        if(d.outcome!=='active'||d.tether.mode==='hold') return d;
        return stepDiveTether({...d,time:d.time+0.42},0.42);
      });
    },220);
    return ()=>clearTimeout(timer);
  },[active,dive.tether.mode,dive.tether.target]);

  useEffect(()=>{
    const destination=course[0];
    if(!active||!destination) return;
    const timer=setTimeout(()=>{
      const next=advance(dive,destination,throttle,true);
      setDive(next);
      if(next.events[0]!==dive.events[0] || next===dive) setCourse([]);
      else if(distance(next.vehicle.position,destination)<1.01) setCourse(course.slice(1));
    },145);
    return ()=>clearTimeout(timer);
  },[active,course,dive,throttle]);

  const move=useCallback((p:Point)=>{
    setCourse([]);
    setDive(d=>{
      if(d.outcome!=='active') return d;
      const current=d.vehicle.position;
      return advance(d,{x:current.x+p.x*100,y:current.y+p.y*100},throttle);
    });
  },[throttle]);

  function navigate(p:Point) {
    if(active&&!blocked(p)) setCourse([p]);
  }
  function scan() {
    setCourse([]);
    setDive(d=>{
      const cost=scanCost(channel);
      if(d.outcome!=='active'||d.vehicle.charge<=cost) return d;
      const reading=newReading(d.vehicle.position,d.time,channel);
      return event({...d,readings:[...d.readings,reading],vehicle:{...d.vehicle,charge:d.vehicle.charge-cost}},'scan',
        `${channel==='thermal'?'温度':'化学'}扫描 · ${reading.temperature.toFixed(1)} °C / ${reading.chemical.toFixed(2)} a.u.`);
    });
  }
  function sample() {
    setCourse([]);
    setDive(d=>{
      if(d.outcome!=='active'||d.samples.length>=bottleCount||d.vehicle.charge<=2) return d;
      const bottle=collect(d);
      return event({...d,route:null,samples:[...d.samples,bottle],vehicle:{...d.vehicle,charge:d.vehicle.charge-2}},'sample',`S0${bottle.id} 封存 · ${bottle.verdict}`);
    });
  }
  function route() {
    setCourse([]);
    setDive(d=>{
      if(d.outcome!=='active') return d;
      const route=planRoute(d.vehicle.position,d.samples,throttle);
      // 返航同样要过岩角：把脐带目标缆长同步到返航所需，已形成的贴绕不丢
      return event({...d,route,tether:route?planReturnTether(d):d.tether},'route',route?(route.hasEvidence?'重绘返航线路 · 已纳入样本':'描绘初步返航线路'):'此处暂未找到连通路线');
    });
  }
  function follow() {
    if(active&&dive.route&&distance(dive.vehicle.position,DOCK)>24) {
      const current=planRoute(dive.vehicle.position,dive.samples,throttle);
      if(current) setCourse(current.points.slice(1));
    }
  }
  function reset() {
    setCourse([]); setChannel('thermal'); setDive(initialDive());
  }
  const tether=tetherOps(setDive);
  return {dive,throttle,setThrottle,channel,setChannel,navigate,move,scan,sample,route,follow,reset,following:course.length>0,stop:()=>setCourse([]),tether};
}
