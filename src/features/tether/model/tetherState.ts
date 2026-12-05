import { clamp, distance, DOCK, type Point } from '../../../shared/geometry';
import type { AnchorId, Obstruction, Tether, TetherSetpoint, Wrap } from '../../../shared/document';
import { waterAt } from '../../terrain';
import { bodies, insideBody, tetherAnchors, tautTether, towAlong, type Side } from '../lib/tetherGeometry';
import { endTension, FRICTION, HAUL_DRAG, maxTensionAllowed, REEL_SPEED, sampleTether, TETHER_MAX, TETHER_MIN, tensionOf } from '../lib/haul';

export const initialTether = (anchor: AnchorId = 'dock', length = 420): Tether => {
  const start = tetherAnchors.find(a => a.id === anchor) ?? tetherAnchors[0];
  const point = start.position;
  const taut = tautTether(point, point);
  return {
    length, target: length, speed: 3, mode: 'auto', anchors: tetherAnchors, anchor,
    wraps: [], points: sampleTether(taut, length, waterAt(point, 0).flow),
    tension: 0, peak: 0, taut: 0, drag: 0,
    blocked: null, blockText: '', tow: null, firstBlock: null,
    series: [{ time: 0, length, speed: 1, anchor }],
    snapshots: [], history: 0,
  };
};

const sideMap = (wraps: Wrap[]) => new Map<number, Side>(wraps.map(w => [w.rock, w.side]));

/** 把几何里的贴绕同步进 wraps；换锚点/变速后已形成的贴绕继续保留。 */
function syncWraps(prev: Wrap[], taut: ReturnType<typeof tautTether>, time: number): Wrap[] {
  const next = prev.map(w => ({ ...w, kept: true }));
  if (!taut.wrap) return next;
  const geom = taut.wrap;
  const existing = next.find(w => w.rock === geom.body && w.side === geom.side);
  const fresh: Wrap = {
    id: existing?.id ?? Math.round(time * 10) + next.length,
    rock: geom.body, side: geom.side,
    span: geom.span, arc: geom.arcLength,
    entry: geom.entry, exit: geom.exit,
    onset: existing?.onset ?? time, kept: true,
  };
  return [fresh, ...next.filter(w => w.rock !== fresh.rock)];
}

function obstruction(length: number, taut: ReturnType<typeof tautTether>, tension: number, flow: Point): Obstruction | null {
  if (length >= TETHER_MAX - .01) return 'length';
  if (tension >= maxTensionAllowed) return 'tension';
  if (Math.hypot(flow.x, flow.y) > 6.3 && taut.wrap && taut.wrap.span > 2.05) return 'current';
  if (taut.fouled && !taut.wrap) return 'geometry';
  return null;
}

/** 每帧：放/收缆、求绷直几何、更新贴绕、张力与受阻原因。 */
export function stepTether(tether: Tether, vehicle: Point, time: number, dt: number): Tether {
  let length = tether.length;
  const anchorNow = (tether.anchors.find(a => a.id === tether.anchor) ?? tether.anchors[0]).position;
  const tautNow = tautTether(anchorNow, vehicle, sideMap(tether.wraps));
  // 自动放缆：跟随艇但总留一点余量（约 8%），长距离下不至于被拖紧
  const autoTarget = clamp(tautNow.length * 1.06 + 16, TETHER_MIN, TETHER_MAX);
  const goal = tether.mode === 'auto' ? autoTarget : tether.target;
  if (tether.mode === 'pay' || tether.mode === 'haul' || tether.mode === 'auto') {
    // 绞盘速度有限：艇跑得比放缆快时，缆仍会被拉紧
    const delta = Math.sign(goal - length) * REEL_SPEED * tether.speed * dt * .42;
    length = clamp(length + delta, TETHER_MIN, TETHER_MAX);
  }
  const anchor = (tether.anchors.find(a => a.id === tether.anchor) ?? tether.anchors[0]).position;
  const taut = tautTether(anchor, vehicle, sideMap(tether.wraps));
  const wraps = syncWraps(tether.wraps, taut, time);
  const flow = waterAt(vehicle, time).flow;
  const snapshots = tether.snapshots.length > 40 ? tether.snapshots.slice(-40) : tether.snapshots;
  const arc = taut.wrap?.arcLength ?? 0;
  const tow = tether.mode === 'haul' && length < taut.length + 2
    ? towAlong(taut, HAUL_DRAG * dt) : null;
  const towBlocked = !!tow && bodies.some(b => insideBody(b, tow));
  const here = tow && !towBlocked ? tow : vehicle;
  const tautHere = tow && !towBlocked ? tautTether(anchor, here, sideMap(tether.wraps)) : taut;
  const points = sampleTether(tautHere, length, flow);
  const tension = endTension(points);
  const reason = obstruction(length, tautHere, tension, flow) ?? (towBlocked ? 'current' as const : null);
  const blockText = reason === 'length' ? '缆长已到上限'
    : reason === 'tension' ? '张力超过安全阈值'
      : reason === 'current' ? '海流把艇压向岩角'
        : reason === 'geometry' ? '岩角几何挡住缆' : '';
  return {
    ...tether, length, wraps, points, tension, peak: Math.max(tether.peak, tension), snapshots,
    tow: tow && !towBlocked ? tow : null,
    taut: Math.round(taut.length * 10) / 10,
    drag: Math.round((taut.length - distance(anchor, vehicle) + arc) * 10) / 10,
    blocked: reason, blockText,
    firstBlock: tether.firstBlock ?? (reason ? { time, position: here, reason, text: blockText } : null),
    target: tether.mode === 'hold' ? length : tether.mode === 'auto' ? Math.round(goal) : tether.target,
    mode: tether.mode === 'pay' && length >= tether.target - .5 ? 'hold'
      : tether.mode === 'haul' && length <= tether.target + .5 ? 'hold' : tether.mode,
  };
}

/** 换锚点：记录快照，已形成的贴绕保留，缆长不变。 */
export function setAnchor(tether: Tether, anchor: AnchorId, time: number, vehicle: Point): Tether {
  const series: TetherSetpoint[] = [...tether.series, { time, length: tether.length, speed: tether.speed, anchor }].slice(-80);
  const anchorPoint = (tether.anchors.find(a => a.id === anchor) ?? tether.anchors[0]).position;
  const taut = tautTether(anchorPoint, vehicle, sideMap(tether.wraps));
  return {
    ...tether, anchor, wraps: syncWraps(tether.wraps, taut, time), target: tether.length, mode: 'hold', series,
    snapshots: [...tether.snapshots, { time, position: vehicle, length: tether.length, anchor, wraps: tether.wraps }],
  };
}

/** 改放缆速度：记录快照，贴绕不动。 */
export function setSpeed(tether: Tether, speed: number, time: number, vehicle: Point): Tether {
  return {
    ...tether, speed,
    series: [...tether.series, { time, length: tether.length, speed, anchor: tether.anchor }],
    snapshots: [...tether.snapshots, { time, position: vehicle, length: tether.length, anchor: tether.anchor, wraps: tether.wraps }],
  };
}

/** 给一个目标缆长，放缆或收缆。 */
export function command(tether: Tether, target: number, time: number, vehicle: Point): Tether {
  const clampTarget = clamp(target, TETHER_MIN, TETHER_MAX);
  return {
    ...tether,
    target: clampTarget,
    mode: clampTarget > tether.length + .5 ? 'pay' : clampTarget < tether.length - .5 ? 'haul' : 'hold',
    snapshots: [...tether.snapshots, { time, position: vehicle, length: tether.length, anchor: tether.anchor, wraps: tether.wraps }],
  };
}

/** 缆长上限沿时间轴插值，用于回看某一时刻的“那一段缆”。 */
export function lengthAt(tether: Tether, time: number) {
  let value = tether.series[0]?.length ?? tether.length;
  let at = 0;
  for (const entry of tether.series) if (entry.time <= time) { value = entry.length; at = entry.time; }
  return value;
}

export function anchorAt(tether: Tether, time: number) {
  let value: AnchorId = tether.anchors[0].id;
  for (const entry of tether.series) if (entry.time <= time) value = entry.anchor;
  return value;
}

export const tensionAfter = (tether: Tether, margin: number, flow: Point) =>
  tensionOf(Math.max(0, tether.length - margin), tether.taut, flow,
    tether.wraps.reduce((a, w) => Math.max(a, w.span), 0));

/** 缆长上限的硬约束：到达后立刻停在“不可继续”状态。 */
export function settleTether(tether: Tether): Tether {
  if (tether.length >= TETHER_MAX) {
    return { ...tether, length: TETHER_MAX, blocked: 'length', blockText: '缆长已到上限', mode: 'hold', target: TETHER_MAX,
      firstBlock: tether.firstBlock ?? { time: 0, position: tether.points.at(-1) ?? { x: 0, y: 0 }, reason: 'length', text: '缆长已到上限' } };
  }
  return tether;
}

export type TetherAlert = { key: string; text: string; reason: Obstruction };
export const tetherAlerts = (tether: Tether, position: Point): TetherAlert[] => {
  const list: TetherAlert[] = [];
  if (tether.length >= TETHER_MAX - 1) list.push({ key: 'max', text: '缆长已到上限，无法再放', reason: 'length' });
  if (tether.tension >= maxTensionAllowed) list.push({ key: 'tension', text: '艇端张力已超安全阈值', reason: 'tension' });
  const flow = waterAt(position, 0).flow;
  if (Math.hypot(flow.x, flow.y) > 6.2 && tether.wraps.length) list.push({ key: 'flow', text: '海流增强，贴绕处不可再收', reason: 'current' });
  if (tether.wraps.length) list.push({ key: 'wrap', text: `岩角贴绕 ${tether.wraps.length} 处，包角 ${Math.round((tether.wraps[0].span * 180 / Math.PI))}°`, reason: 'geometry' });
  return list;
};

export const wrapIndex = (tether: Tether) => tether.wraps.reduce((a, w) => Math.max(a, w.span), 0);
export const anchorPointOf = (tether: Tether, id: AnchorId = tether.anchor) =>
  (tether.anchors.find(a => a.id === id) ?? tether.anchors[0]).position;
export const frictionFactor = (span: number) => Math.exp(FRICTION * span);
export const deadZone = DOCK;
