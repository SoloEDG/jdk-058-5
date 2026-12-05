import type { Dive, HaulSegment, Rehearsal, Tether } from '../../../shared/document';
import { distance, type Point } from '../../../shared/geometry';
import { event } from '../../mission';
import { tautTether, tetherAnchors } from '../lib/tetherGeometry';
import { rehearse, TETHER_MAX, TETHER_MIN, obstructionText, tensionOf, sampleTether } from '../lib/haul';
import { setAnchor as shiftAnchor, setSpeed as shiftSpeed, command, stepTether } from './tetherState';

/** 脐带编排：放缆、换锚点、预演、逐段实收、反向撤回都在这里落成事件与状态。 */
export function tetherOps(setDive: (next: Dive | ((prev: Dive) => Dive)) => void) {
  const run = (fn: (d: Dive) => Dive) => setDive(d => d.outcome === 'active' ? fn(d) : d);

  const pay = (target: number) => run(d => {
    const capped = Math.min(TETHER_MAX, Math.max(TETHER_MIN, target));
    return event({
      ...d, focus: null,
      tether: command(d.tether, capped, d.time, d.vehicle.position),
    }, 'reel', `${target > d.tether.length ? '放缆至' : '收缆至'} ${Math.round(capped)} m${capped !== Math.round(target) ? ' · 已按缆长上限截断' : ''}`);
  });

  const anchor = (id: Tether['anchor']) => run(d => {
    if (id === d.tether.anchor) return d;
    const name = d.tether.anchors.find(a => a.id === id)?.name ?? id;
    const kept = d.tether.wraps.length;
    return event({ ...d, focus: null, tether: shiftAnchor(d.tether, id, d.time, d.vehicle.position) },
      'tether', `切换母船锚点至${name}${kept ? ` · 保留已形成的 ${kept} 处贴绕` : ''}`);
  });

  const speed = (value: number) => run(d => event({
    ...d, focus: null, tether: shiftSpeed(d.tether, value, d.time, d.vehicle.position),
  }, 'tether', `放缆速度改为 ${value} 档 · 已形成的贴绕保留`));

  const preview = (focus: Point | null) => run(d => {
    // 预演从“已绷直的那一段缆”起步，先收松缆不会改变历史
    const taut = tautTether((d.tether.anchors.find(a => a.id === d.tether.anchor) ?? d.tether.anchors[0]).position, d.vehicle.position);
    const startLength = Math.max(d.tether.length, taut.length + 4);
    const plans = rehearse({ anchor: d.tether.anchor, position: d.vehicle.position, length: startLength, wraps: d.tether.wraps, speed: d.tether.speed });
    const nearest = plans.reduce<number | null>((best, plan) => plan.firstStop === null ? best : best === null ? plan.firstStop : Math.min(best, plan.firstStop), null);
    const text = nearest === null
      ? `预演完成 · 两种走法都能收回到锚点（保留 ${d.tether.wraps.length} 处贴绕）`
      : `预演完成 · 首次受阻在第 ${nearest + 1} 段 · ${obstructionText(plans[0].segments[nearest - 1]?.stop ?? 'length')}`;
    return event({ ...d, rehearsals: plans, selected: 0, focus: focus ?? plans[1]?.maxTensionAt ?? null }, 'reel', text);
  });

  /** 执行预演的第一段；受阻时保留贴绕并把原因写进日志。 */
  const haul = (rehearsalId: number, segmentIndex = 0) => run(d => {
    const plan = d.rehearsals.find(r => r.id === rehearsalId);
    const segment = plan?.segments[segmentIndex];
    if (!plan || !segment) return event(d, 'reel', '没有可执行的收缆段，先做一次预演');
    const stuck = segment.stop ?? (segment.path.length <= 1 ? ('geometry' as const) : null);
    const end = segment.path.at(-1) ?? segment.position;
    const tether: Tether = {
      ...d.tether,
      length: segment.endLength,
      target: segment.endLength,
      mode: 'hold',
      tow: null,
      tension: segment.endTension,
      peak: Math.max(d.tether.peak, segment.peak),
      wraps: segment.wraps.length ? segment.wraps.map(w => ({ ...w, arc: 0, entry: end, exit: end })) : d.tether.wraps,
    };
    return event({
      ...d, focus: end,
      vehicle: { ...d.vehicle, position: end },
      trail: [...d.trail, ...segment.path.slice(1)],
      tether,
    }, stuck ? 'tether' : 'reel', stuck
      ? `第 ${segment.index + 1} 段受阻 · ${obstructionText(stuck)} · 艇位 (${Math.round(end.x)},${Math.round(end.y)})`
      : `第 ${segment.index + 1} 段完成 · 收至 ${segment.endLength} m · 段末张力 ${segment.endTension} N`);
  });

  /** 撤回刚收的一段：把艇与缆长放回段首。 */
  const retreat = (rehearsalId: number, segmentIndex = 0) => run(d => {
    const plan = d.rehearsals.find(r => r.id === rehearsalId);
    const segment = plan?.segments[segmentIndex];
    if (!plan || !segment) return event(d, 'reel', '没有可撤回的收缆段');
    if (!segment.retreat) return event(d, 'tether', `撤回受阻 · ${segment.retreatText}`);
    return event({
      ...d, focus: segment.from,
      vehicle: { ...d.vehicle, position: segment.from },
      trail: [...d.trail, segment.from],
      tether: { ...d.tether, length: segment.length, target: segment.length, tension: segment.tension, tow: null, mode: 'hold' },
    }, 'reel', `第 ${segment.index + 1} 段已撤回 · 放回 ${segment.length} m · 艇回到段首`);
  });

  const auto = () => run(d => event({
    ...d, focus: null,
    tether: { ...d.tether, mode: 'auto', target: d.tether.length,
      snapshots: [...d.tether.snapshots, { time: d.time, position: d.vehicle.position, length: d.tether.length, anchor: d.tether.anchor, wraps: d.tether.wraps }] },
  }, 'reel', '脐带转入自动跟随 · 每帧按艇位补放缆'));

  const jump = (time: number) => run(d => {
    const snapshot = [...d.tether.snapshots].reverse().find(s => s.time <= time);
    if (!snapshot) return event(d, 'reel', '没有这一时刻的缆段快照');
    return event({
      ...d, focus: snapshot.position,
      tether: { ...d.tether, length: snapshot.length, target: snapshot.length, mode: 'hold', tow: null, anchor: snapshot.anchor, wraps: snapshot.wraps },
    }, 'tether', `回看 ${Math.round(snapshot.time)} s · 锚点 ${snapshot.anchor} · 缆长 ${Math.round(snapshot.length)} m`);
  });

  const select = (id: number | null) => setDive(d => ({ ...d, selected: id, focus: id === null ? null : d.rehearsals.find(r => r.id === id)?.maxTensionAt ?? d.focus }));
  const clear = () => setDive(d => ({ ...d, rehearsals: [], selected: null, focus: null }));
  return { pay, auto, anchor, speed, preview, haul, retreat, jump, select, clear };
}

/** 任务日志回看：首次受阻的位置（预演优先，其次实时）。 */
export function firstTetherStop(d: Dive): { where: Point; text: string; time: number } | null {
  const plan = d.rehearsals[0];
  if (plan && plan.firstStop !== null) {
    const segment = plan.segments[plan.firstStop];
    return { where: segment.position, text: `预演 · ${plan.name} · 第 ${segment.index + 1} 段 · ${obstructionText(segment.stop ?? 'geometry')}`, time: d.time };
  }
  if (d.tether.firstBlock) return { where: d.tether.firstBlock.position, text: `实时 · ${d.tether.firstBlock.text}`, time: d.tether.firstBlock.time };
  return null;
}

/** 返航规划后：把缆长指令设成“够回到锚点 + 一点余量”，不改变已形成的贴绕。 */
export function planReturnTether(d: Dive): Tether {
  const anchor = d.tether.anchors.find(a => a.id === d.tether.anchor) ?? d.tether.anchors[0];
  const need = tautTether(anchor.position, d.vehicle.position, new Map(d.tether.wraps.map(w => [w.rock, w.side]))).length;
  const target = Math.min(TETHER_MAX, Math.max(d.tether.length, need + 24));
  return command({ ...d.tether, mode: 'auto' }, target, d.time, d.vehicle.position);
}

export const tetherLimits = { max: TETHER_MAX, min: TETHER_MIN };
export const rehearsalLabel = (r: Rehearsal) =>
  `${r.name} · ${r.segments.length} 段 · ${r.firstStop === null ? '可收回' : `第 ${r.firstStop + 1} 段受阻`}`;
export const wrapSpans = (wraps: { span: number }[]) => wraps.reduce((m, w) => Math.max(m, w.span), 0);

export function stepDiveTether(d: Dive, dt: number): Dive {
  if (d.outcome !== 'active') return d;
  const tether = stepTether(d.tether, d.vehicle.position, d.time, dt);
  const capped = tether.length >= TETHER_MAX
    ? { ...tether, blocked: 'length' as const, blockText: '缆长已到上限，无法再放', mode: 'hold' as const }
    : tether;
  if (!capped.tow) return { ...d, tether: capped };
  // 收缆时艇由脐带拖走，航迹记录真实经过位置
  return { ...d, tether: capped, vehicle: { ...d.vehicle, position: capped.tow }, trail: [...d.trail, capped.tow] };
}

export function tetherNow(length: number, taut: number, flow: Point, span: number) {
  return tensionOf(length, taut, flow, span);
}

export { sampleTether, tautTether, tetherAnchors };
