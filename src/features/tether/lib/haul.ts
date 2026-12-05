import { clamp, distance, type Point } from '../../../shared/geometry';
import type { AnchorId, HaulSegment, Obstruction, Rehearsal, Wrap } from '../../../shared/document';
import { waterAt } from '../../terrain';
import { bodies, insideBody, tautTether, towAlong, tetherAnchors, type Side, type Taut } from './tetherGeometry';

export const TETHER_MAX = 780;
export const TETHER_MIN = 140;
export const REEL_SPEED = 26;      // 满速放/收缆 m/s
export const HAUL_DRAG = 13;       // 收缆拖艇速度 m/s
export const FRICTION = 0.52;      // 绞盘摩擦系数 μ
export const HAUL_LIMIT = 780;     // 收缆张力阈值
export const SAFE_LIMIT = 940;     // 超过即断缆风险
export const maxTensionAllowed = SAFE_LIMIT;

// 张力模型：缆绷得越直越紧；海流越强越拖；岩角包角按 e^{μθ} 放大。
// 系数取自“放足缆时轻、收短时陡”的实测曲线，净值 <80 被视为松弛。
export const STRETCH_BASE = 150;
export const STRETCH_GAIN = 1.45;
export const FLOW_GAIN = 8;

export function tensionOf(length: number, taut: number, flow: Point, span = 0) {
  const tight = clamp(taut - length, -40, 210);
  const slack = clamp((length - taut - 8) / 120, 0, 1);
  const stream = FLOW_GAIN * Math.hypot(flow.x, flow.y) * clamp(taut / 260, .4, 1.7);
  const core = STRETCH_BASE + STRETCH_GAIN * tight + stream;
  const raw = core * (1 - .92 * slack) * Math.exp(FRICTION * Math.max(0, span));
  return raw < 80 ? raw * .04 : clamp(raw, 2, 1800);
}

/** 沿缆采样；张力从艇端到锚点递减，岩角=峰值。 */
export function sampleTether(taut: Taut, length: number, flow: Point) {
  const span = taut.wrap?.span ?? 0;
  const end = tensionOf(length, taut.length, flow, span);
  const pts = taut.points;
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + distance(pts[i - 1], pts[i]));
  const total = Math.max(cum.at(-1) ?? 0, 1);
  const factor = Math.exp(FRICTION * Math.max(0, span));
  return pts.map((p, i) => ({
    x: p.x, y: p.y,
    wrapped: !!taut.wrap && i > 0 && i < pts.length - 1,
    tension: end * (1 - (1 - 1 / factor) * clamp(cum[i] / total, 0, 1)),
  }));
}

export const endTension = (p: { tension: number }[]) => p.at(-1)?.tension ?? 0;
export const peakTension = (p: { tension: number }[]) => p.reduce((m, q) => Math.max(m, q.tension), 0);
export const peakAt = (p: { tension: number }[]) => p.reduce((b, q) => q.tension > b.tension ? q : b, p[0] ?? { x: 0, y: 0, tension: 0 });

export function obstructionText(reason: Obstruction) {
  if (reason === 'length') return '缆长已到极限';
  if (reason === 'tension') return '张力超过安全阈值';
  if (reason === 'current') return '海流把艇压向岩角';
  return '岩角几何挡住缆';
}

const anchorOf = (id: AnchorId) => (tetherAnchors.find(a => a.id === id) ?? tetherAnchors[0]).position;

type Step = { reason: Obstruction; detail: string; position: Point; tension: number };

/** 收一段缆：收短 → 缆拉艇沿绷直路径走 → 碰岩角或超限即停。 */
export function segmentHaul(opts: {
  anchor: AnchorId; from: Point; length: number; speed: number;
  sides: Map<number, Side>; quota: number;
}) {
  const anchor = anchorOf(opts.anchor);
  const path = [opts.from];
  let position = opts.from;
  let length = opts.length;
  const sides = new Map(opts.sides);
  let step: Step | null = null;
  let peak = 0;
  const dragStep = HAUL_DRAG * opts.speed * .35;
  const reelStep = REEL_SPEED * opts.speed * .3;
  let reeled = 0;
  for (let i = 0; i < 500; i++) {
    const taut = tautTether(anchor, position, sides);
    const flow = waterAt(position, 0).flow;
    const tension = tensionOf(length, taut.length, flow, taut.wrap?.span ?? 0);
    peak = Math.max(peak, tension);
    if (distance(anchor, position) < 22) { step = { reason: 'geometry', detail: '艇已收回锚点', position, tension }; break; }
    if (taut.fouled) { step = { reason: 'geometry', detail: '第二块岩体挡住了绷直缆线，这一侧无法绕过', position, tension }; break; }
    if (tension >= HAUL_LIMIT) { step = { reason: 'tension', detail: `艇端张力 ${Math.round(tension)} N 已达 ${HAUL_LIMIT} N 收缆阈值`, position, tension }; break; }
    if (length <= TETHER_MIN) { step = { reason: 'length', detail: `缆长 ${Math.round(length)} m 已到下限，艇仍贴住岩角`, position, tension }; break; }
    if (reeled >= opts.quota) break;
    // 收缆令：先把缆收短，再判断艇是否被拖走
    const short = Math.min(reelStep, length - TETHER_MIN);
    const nextLength = length - short;
    const next = tautTether(anchor, position, sides);
    const nextTension = tensionOf(nextLength, next.length, waterAt(position, 0).flow, next.wrap?.span ?? 0);
    if (nextTension >= HAUL_LIMIT) {
      step = { reason: 'tension', detail: `再收 ${Math.round(short)} m 会把岩角张力推过 ${HAUL_LIMIT} N`, position, tension };
      break;
    }
    length = nextLength;
    reeled += short;
    if (length < next.length + 2) {
      const tow = towAlong(next, dragStep);
      if (bodies.some(b => insideBody(b, tow))) {
        step = { reason: 'current', detail: '海流把艇顶在岩角，收缆拖不进去', position, tension };
        break;
      }
      position = tow;
      path.push(position);
      sides.clear();
      if (next.wrap) sides.set(next.wrap.body, next.wrap.side);
    }
    if (reeled >= opts.quota) break;
  }
  const finalTaut = tautTether(anchor, position, sides);
  const flow = waterAt(position, 0).flow;
  const finalTension = tensionOf(length, finalTaut.length, flow, finalTaut.wrap?.span ?? 0);
  const startTension = tensionOf(opts.length, tautTether(anchor, opts.from, opts.sides).length, waterAt(opts.from, 0).flow, 0);
  peak = Math.max(peak, finalTension);
  return {
    path, step, position, length, sides, startTension, endTension: finalTension, peak,
    span: finalTaut.wrap?.span ?? 0, wrapped: !!finalTaut.wrap,
  };
}

export function canRetreat(from: Point, current: { position: Point; length: number; segmentLength: number; anchor: AnchorId; span: number; sides?: Map<number, Side> }) {
  const anchor = anchorOf(current.anchor);
  const tautAtStart = tautTether(anchor, from, current.sides).length;
  const notes: string[] = [];
  if (tautAtStart > current.segmentLength + 18) notes.push(`段首绷直缆长 ${Math.round(tautAtStart)} m，比收缆前的 ${Math.round(current.segmentLength)} m 还长，撤回得先把缆放回去`);
  if (current.span > 2.0) notes.push('岩角包角已过大，反向放缆会先松脱再甩回');
  if (distance(anchor, current.position) < 26) notes.push('艇已在锚点附近，无需撤回');
  return { feasible: notes.length === 0, note: notes[0] ?? '可沿本段原路撤回' };
}

/** 一条收缆历史：分段可回看，可逐段撤回。 */
export function compile(id: number, name: string, plan: Rehearsal['plan'], anchor: AnchorId, start: Point, startLength: number, speed: number, wraps: Map<number, Side>, preserve: boolean, note: string): Rehearsal {
  const segments: HaulSegment[] = [];
  let position = start;
  let length = startLength;
  let sides = new Map(wraps);
  // 分段收缆：一段 12～30 m，按放缆速度决定段长
  const quota = 8 + 10 * speed;
  for (let i = 0; i < 80; i++) {
    const run = segmentHaul({ anchor, from: position, length, speed, sides: preserve ? sides : new Map(), quota });
    const stop = run.step && run.step.reason !== 'geometry' ? run.step.reason : null;
    const atAnchor = distance(anchorOf(anchor), run.position) < 26;
    const check = canRetreat(position, { position: run.position, length, segmentLength: length, anchor, span: run.span, sides });
    const savedWraps: Wrap[] = [...run.sides.entries()].map(([rock, side], k) => ({
      id: rock * 10 + k, rock, side, span: run.span, arc: 0,
      entry: { x: 0, y: 0 }, exit: { x: 0, y: 0 }, onset: 0, kept: true,
    }));
    segments.push({
      index: i, from: position, position: run.position, path: run.path,
      length: Math.round(length), endLength: Math.round(run.length),
      tension: Math.round(run.startTension),
      endTension: Math.round(run.endTension),
      peak: Math.round(run.peak),
      span: Math.round(run.span * 180 / Math.PI), wraps: savedWraps, 
      stop, detail: run.step?.detail ?? '本段收缆完成',
      retreat: check.feasible && !atAnchor && run.path.length > 1 && !stop,
      retreatText: check.note,
    });
    position = run.position;
    length = run.length;
    sides = new Map(run.sides);
    if (atAnchor || stop || run.path.length <= 1) break;
  }
  const max = segments.reduce((b, s) => s.peak > b.peak ? s : b, segments[0]);
  const firstStop = segments.findIndex(s => s.stop);
  const final = segments.at(-1);
  return {
    id, name, plan, startAnchor: anchor, start, end: final?.position ?? start, segments,
    firstStop: firstStop < 0 ? null : firstStop,
    maxTension: max?.peak ?? 0, maxTensionSegment: max?.index ?? 0, maxTensionAt: max?.position ?? start,
    feasible: firstStop < 0, keptWraps: preserve ? wraps.size : 0, note,
  };
}

/** 同一终点、两种收缆历史：直线 vs 绕回原侧。 */
export type TetherRehearsal = { anchor: AnchorId; position: Point; length: number; wraps: Wrap[]; speed: number };
export function rehearse(d: TetherRehearsal) {
  const sides = new Map<number, Side>(d.wraps.map(w => [w.rock, w.side]));
  // 先收松缆到刚好绷直（不改变艇位），再进入分段历史
  const taut = tautTether((tetherAnchors.find(a => a.id === d.anchor) ?? tetherAnchors[0]).position, d.position);
  const length = Math.max(d.length, taut.length + 4);
  return [
    compile(1, '直线收缆', 'direct', d.anchor, d.position, length, d.speed, new Map(), false, '最短直线，岩角处包角被越收越大'),
    compile(2, '绕回原侧', 'wrap', d.anchor, d.position, length, d.speed, sides, true, '保留已形成的贴绕，从原侧绕回去'),
  ];
}
