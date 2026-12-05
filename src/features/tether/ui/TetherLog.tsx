import { History, Pin } from 'lucide-react';
import type { Dive } from '../../../shared/document';
import { clock, location } from '../../../shared/format';
import { obstructionText } from '../lib/haul';
import { firstTetherStop } from '../model/tetherOps';

/** 任务日志的脐带专区：分段收缆受阻点、换锚点/变速时保留的贴绕。 */
export function TetherLog({ dive }: { dive: Dive }) {
  const t = dive.tether;
  const stop = firstTetherStop(dive);
  const plan = dive.rehearsals.find(r => r.id === dive.selected) ?? dive.rehearsals[0];
  const blocked = plan?.segments.filter(s => s.stop) ?? [];
  return <section className="panel tether-log">
    <header className="panel-head"><div><History size={17}/><h2>脐带日志</h2></div><span className="instrument">{t.series.length} 次指令 · {t.snapshots.length} 份快照</span></header>
    <div className="panel-body">
      <div className="tether-log-grid">
        <div>
          <h3><Pin size={14}/> 首次受阻位置</h3>
          {stop
            ? <p role="status">{clock(stop.time)} · {location(stop.where.x, stop.where.y)}<br/><small>{stop.text}</small></p>
            : <p role="status">尚未受阻 · 缆长 {Math.round(t.length)} m / 张力 {Math.round(t.tension)} N</p>}
        </div>
        <div>
          <h3>分段受阻</h3>
          {plan && blocked.length
            ? <ul>{blocked.map(s => <li key={s.index}>第 {s.index + 1} 段 · {obstructionText(s.stop!)} · 峰 {s.peak} N · 包角 {s.span}°</li>)}</ul>
            : <p>{plan ? `${plan.name}：${plan.firstStop === null ? '全段可行' : '见首段受阻'}` : '尚未预演'}</p>}
        </div>
        <div>
          <h3>换锚点 / 变速</h3>
          {t.series.length > 1
            ? <ul>{t.series.slice(1).reverse().map((s, i) => <li key={i}>{Math.round(s.time)} s · {s.anchor} · {s.speed} 档 · {Math.round(s.length)} m</li>)}</ul>
            : <p>尚未切换 · 已形成贴绕 {t.wraps.length} 处</p>}
        </div>
      </div>
    </div>
  </section>;
}
