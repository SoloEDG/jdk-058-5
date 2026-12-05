import { ArrowDownUp, CircleDashed, CornerDownLeft, Eye, RotateCcw, Split, Waves } from 'lucide-react';
import type { Dive } from '../../../shared/document';
import { clock } from '../../../shared/format';
import { obstructionText, TETHER_MAX, TETHER_MIN } from '../lib/haul';
import { firstTetherStop, rehearsalLabel } from '../model/tetherOps';

type Ops = {
  pay: (target: number) => void;
  anchor: (id: Dive['tether']['anchor']) => void;
  speed: (value: number) => void;
  preview: (focus: Dive['focus']) => void;
  haul: (id: number, index?: number) => void;
  retreat: (id: number, index?: number) => void;
  jump: (time: number) => void;
  auto: () => void;
  select: (id: number | null) => void;
  clear: () => void;
};

export function TetherPanel({ dive, ops }: { dive: Dive; ops: Ops }) {
  const t = dive.tether;
  const plan = dive.rehearsals.find(r => r.id === dive.selected) ?? dive.rehearsals[0];
  const first = plan?.segments[plan.firstStop ?? 0];
  const stop = firstTetherStop(dive);
  const blockedTone = t.blocked === 'tension' ? 'danger' : t.blocked ? 'warn' : '';
  return <section className="panel side-panel tether">
    <header className="panel-head"><div><CircleDashed size={17}/><h2>拖曳脐带</h2></div><span className="instrument">{t.length.toFixed(0)} / {TETHER_MAX} m</span></header>
    <div className="panel-body">
      <dl className="tether-readout">
        <dt>艇端张力</dt><dd className={t.tension >= 780 ? 'danger' : t.tension >= 620 ? 'warn' : ''}>{Math.round(t.tension)} N</dd>
        <dt>峰值</dt><dd>{Math.round(t.peak)} N</dd>
        <dt>绷直缆长</dt><dd>{Math.round(t.taut)} m</dd>
        <dt>贴绕</dt><dd>{t.wraps.length ? `${Math.round(t.wraps[0].span * 180 / Math.PI)}°` : '无'}</dd>
      </dl>
      <div className="tether-anchors" aria-label="母船锚点">
        {t.anchors.map(a => <button key={a.id} type="button" aria-pressed={a.id === t.anchor} disabled={dive.outcome !== 'active'} onClick={() => ops.anchor(a.id)}>{a.name}</button>)}
      </div>
      <div className="tether-reel">
        <label className="range">放缆速度 <strong>{t.speed} 档</strong>
          <input type="range" min="1" max="4" step="1" value={t.speed} disabled={dive.outcome !== 'active'}
            onChange={e => ops.speed(+e.target.value)}/>
        </label>
        <div className="reel-meter" aria-label="缆长与放缆指令">
          <i style={{ width: `${Math.round(t.length / TETHER_MAX * 100)}%` }}/>
          <u style={{ left: `${Math.round(Math.min(t.target, TETHER_MAX) / TETHER_MAX * 100)}%` }}/>
        </div>
        <small>{t.mode === 'pay' ? '正在放缆' : t.mode === 'haul' ? '正在收缆' : t.mode === 'auto' ? '自动跟随艇位' : '缆长保持'} · 指令 {Math.round(t.target)} m · {t.blocked ? obstructionText(t.blocked) : '可继续'}</small>
      </div>
      <div className="tether-pay">
        <button className="icon" type="button" aria-pressed={t.mode === 'auto'} disabled={dive.outcome !== 'active'} onClick={() => ops.auto()}><Waves size={15}/>自动跟随</button>
        <button className="icon" type="button" disabled={dive.outcome !== 'active' || t.length <= TETHER_MIN} onClick={() => ops.pay(t.length - 25)}><ArrowDownUp size={15}/>收短 25</button>
        <button className="icon" type="button" disabled={dive.outcome !== 'active' || t.length >= TETHER_MAX} onClick={() => ops.pay(t.length + 25)}><ArrowDownUp size={15}/>放出 25</button>
        <button className="action" type="button" disabled={dive.outcome !== 'active'} onClick={() => ops.preview(dive.vehicle.position)}><Split size={15}/>预演分段</button>
      </div>
      <p className={`tether-state ${blockedTone}`} role="status">
        {t.blocked ? `不可继续：${obstructionText(t.blocked)}` : t.wraps.length ? '贴绕已保留 · 可逐段收缆或反向撤回' : '缆线松弛 · 可放缆或规划收缆'}
      </p>

      {plan ? <div className="rehearsal">
        <div className="segmented rehearsal-tabs">
          {dive.rehearsals.map(r => <button key={r.id} type="button" aria-pressed={r.id === dive.selected} onClick={() => ops.select(r.id)}>{r.name}</button>)}
        </div>
        <p className="rehearsal-note">{plan.note}</p>
        <ol className="segment-list">
          {plan.segments.map(segment => <li key={segment.index} className={segment.stop ? 'blocked' : ''}>
            <time>段 {segment.index + 1}</time>
            <span>{segment.stop ? obstructionText(segment.stop) : `收至 ${segment.endLength} m`}</span>
            <em>峰 {segment.peak} N · 包角 {segment.span}°</em>
            <b>{segment.retreat ? '可撤回' : segment.retreatText}</b>
          </li>)}
        </ol>
        <div className="tether-pay">
          <button className="action" type="button" disabled={dive.outcome !== 'active'} onClick={() => ops.haul(plan.id)}><Split size={15}/>执行首段</button>
          <button className="icon" type="button" disabled={dive.outcome !== 'active' || !plan.segments[0]?.retreat} onClick={() => ops.retreat(plan.id)}><CornerDownLeft size={15}/>撤回首段</button>
          <button className="icon" type="button" onClick={() => ops.clear()}><RotateCcw size={15}/>清除</button>
        </div>
        {stop && <p className="tether-state danger" role="status"><Eye size={14}/> 首次受阻：{clock(stop.time)} · {stop.text} · E {Math.round(stop.where.x)} / N {Math.round(560 - stop.where.y)}</p>}
        {plan.firstStop !== null && first && <p className="tether-state warn" role="status">第 {plan.firstStop + 1} 段不可继续 · 已保留贴绕，可从上一段反向撤回</p>}
      </div> : <p className="rehearsal-note">预演会同时画出“直线收缆”和“绕回原侧”两条历史，终点相同，张力峰与受阻段不同。</p>}

      {t.snapshots.length > 0 && <div className="tether-history">
        <span>缆段快照</span>
        <div>
          {t.snapshots.slice(-4).map((s, i) => <button key={`${s.time}-${i}`} type="button" className="icon" disabled={dive.outcome !== 'active'} onClick={() => ops.jump(s.time)}>{clock(s.time)} · {s.anchor}</button>)}
        </div>
      </div>}
    </div>
  </section>;
}
