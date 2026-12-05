import { Anchor, Circle, Waves } from 'lucide-react';
import { Chart } from '../features/terrain';
import { Helm } from '../features/pilot';
import { SensorPanel } from '../features/sensors';
import { SamplePanel } from '../features/samples';
import { MissionPanel } from '../features/mission';
import { TetherLog, TetherPanel } from '../features/tether';
import { clock } from '../shared/format';
import { useDive } from './useDive';

export function Workspace() {
  const m=useDive();
  const {dive}=m;
  return <main className="workspace">
    <header className="masthead">
      <div className="mast-id"><div className="brand-mark"><Waves size={26}/></div><div><span>TIDE MARK / SUBSEA EXPLORATION</span><h1>潮痕 <small>海底热泉探测</small></h1></div></div>
      <div className="operation"><span><Circle size={8} fill="currentColor"/> {dive.outcome==='active'?'潜航进行中':dive.outcome==='returned'?'完成航次':'航次中止'}</span><strong>{clock(dive.time)} <small>任务时钟</small></strong></div>
    </header>
    <div className="deck">
      <Chart dive={dive} navigate={m.navigate}/>
      <aside className="controls">
        <Helm dive={dive} throttle={m.throttle} setThrottle={m.setThrottle} move={m.move}/>
        <TetherPanel dive={dive} ops={m.tether}/>
        <SensorPanel dive={dive} channel={m.channel} setChannel={m.setChannel} scan={m.scan}/>
      </aside>
      <SamplePanel dive={dive} sample={m.sample}/>
      <MissionPanel dive={dive} route={m.route} reset={m.reset}/>
      <TetherLog dive={dive}/>
    </div>
    <footer className="ship"><span><Anchor size={15}/> ROV－07 · 北沟调查航次</span>
      {m.following?<button onClick={m.stop}>停止航行</button>:dive.route&&dive.outcome==='active'?<button onClick={m.follow}>沿规划线路返航</button>:null}
      <span>等深线间隔 26 m</span></footer>
  </main>;
}
