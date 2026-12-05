import { type Point } from '../../../shared/geometry';
import { distance, DOCK } from '../../../shared/geometry';
import { rock } from '../../terrain';

/**
 * 脐带在岩角上的几何。
 *
 * 岩体放大几个像素当作椭圆。缆的绷直形状 = 锚点到椭圆切线 + 椭圆弧 + 椭圆到艇切线。
 * 弧的角度 θ 就是绞盘模型的包角，张力按 e^{μθ} 放大；θ 越大，岩角吃劲越狠。
 * 选择绕哪一侧由 wraps 中保留下来的 side 决定，否则取弧最短的一侧。
 */

export const tetherAnchors: { id: import('../../../shared/document').AnchorId; name: string; position: Point }[] = [
  { id: 'dock', name: '母船锚点', position: DOCK },
  { id: 'north', name: '北脊锚点', position: { x: 128, y: 118 } },
  { id: 'south', name: '南坡锚点', position: { x: 208, y: 498 } },
  { id: 'east', name: '东缘锚点', position: { x: 856, y: 132 } },
];

export type Side = -1 | 1;
export type Body = { index: number; center: Point; a: number; b: number };
export type WrapGeom = {
  body: number; side: Side; span: number;
  entry: Point; exit: Point; entryT: number; exitT: number;
  arcLength: number; center: Point;
};
export type Taut = {
  points: Point[]; length: number; wrap: WrapGeom | null;
  fouled: boolean; anchor: Point; vehicle: Point;
};

const TAU = Math.PI * 2;
const MARGIN = 4.5;
export const bodies: Body[] = rock.map((r, index) => ({
  index, center: { x: r.x, y: r.y }, a: r.rx + MARGIN, b: r.ry + MARGIN,
}));

export const mod2pi = (n: number) => ((n % TAU) + TAU) % TAU;
export const boundary = (body: Body, t: number): Point =>
  ({ x: body.center.x + body.a * Math.cos(t), y: body.center.y + body.b * Math.sin(t) });
export const angleOf = (body: Body, p: Point) =>
  Math.atan2((p.y - body.center.y) / body.b, (p.x - body.center.x) / body.a);

export function insideBody(body: Body, p: Point) {
  const u = (p.x - body.center.x) / body.a, v = (p.y - body.center.y) / body.b;
  return u * u + v * v < 1;
}

/** 线段 p0→p1 进入椭圆的参数（0..1）；没有交点则 null。 */
export function entryFraction(body: Body, p0: Point, p1: Point): number | null {
  const x0 = (p0.x - body.center.x) / body.a, y0 = (p0.y - body.center.y) / body.b;
  const dx = (p1.x - p0.x) / body.a, dy = (p1.y - p0.y) / body.b;
  const A = dx * dx + dy * dy, B = 2 * (x0 * dx + y0 * dy), C = x0 * x0 + y0 * y0 - 1;
  if (C <= 0) return 0;
  if (A < 1e-9) return null;
  const disc = B * B - 4 * A * C;
  if (disc <= 0) return null;
  const t = (-B - Math.sqrt(disc)) / (2 * A);
  return t >= 0 && t <= 1 ? t : null;
}

/** 外点到椭圆两条切线的椭圆参数。 */
export function tangentAngles(body: Body, p: Point): number[] {
  const N = 720;
  const f = (t: number) => {
    const B = boundary(body, t);
    return (p.x - B.x) * (-body.a * Math.sin(t)) - (p.y - B.y) * (body.b * Math.cos(t));
  };
  const roots: number[] = [];
  let prev = f(0);
  for (let i = 1; i <= N; i++) {
    const t = i * TAU / N, cur = f(t);
    if (Math.sign(cur) !== Math.sign(prev)) {
      let lo = t - TAU / N, hi = t;
      for (let k = 0; k < 18; k++) {
        const mid = (lo + hi) / 2;
        if (Math.sign(f(mid)) === Math.sign(f(lo))) lo = mid; else hi = mid;
      }
      const root = (lo + hi) / 2;
      if (roots.every(other => Math.abs(mod2pi(root - other)) > 0.02)) roots.push(root);
    }
    prev = cur;
  }
  return roots;
}

function arcLength(body: Body, t0: number, t1: number, side: Side) {
  const span = side > 0 ? mod2pi(t1 - t0) : mod2pi(t0 - t1);
  const n = Math.max(4, Math.ceil(span * 16));
  let length = 0, prev = boundary(body, t0);
  for (let i = 1; i <= n; i++) {
    const p = boundary(body, t0 + side * span * i / n);
    length += Math.hypot(p.x - prev.x, p.y - prev.y);
    prev = p;
  }
  return { span, length };
}

export function nearestOnBody(body: Body, p: Point): Point {
  return boundary(body, angleOf(body, p));
}

/** 线段跨过的岩体，按由近到远排序。 */
export function crossedBodies(a: Point, b: Point) {
  const hits: { body: Body; t: number }[] = [];
  for (const body of bodies) {
    const t = entryFraction(body, a, b);
    if (t !== null) hits.push({ body, t });
  }
  return hits.sort((x, y) => x.t - y.t);
}

/** 在已保留的贴绕约束下，缆从锚点到艇的绷直路径。 */
export function tautTether(anchor: Point, vehicle: Point, sides?: Map<number, Side>): Taut {
  const chain: Taut = {
    points: [anchor, vehicle], length: Math.hypot(vehicle.x - anchor.x, vehicle.y - anchor.y),
    wrap: null, fouled: false, anchor, vehicle,
  };
  const hits = crossedBodies(anchor, vehicle);
  if (!hits.length) return chain;
  if (sides && sides.size > 1) return chainTether(anchor, vehicle, sides, chain);
  const body = hits[0].body;
  const target = insideBody(body, vehicle) ? nearestOnBody(body, vehicle) : vehicle;
  const ta = tangentAngles(body, anchor), tv = tangentAngles(body, target);
  if (!ta.length || !tv.length) return { ...chain, fouled: true };
  const forced = sides?.get(body.index);
  let best: { a: number; v: number; side: Side; span: number; length: number } | null = null;
  for (const a of ta) for (const v of tv) for (const side of [1, -1] as Side[]) {
    if (forced !== undefined && side !== forced) continue;
    const arc = arcLength(body, a, v, side);
    if (!best || arc.span < best.span) best = { a, v, side, span: arc.span, length: arc.length };
  }
  if (!best) for (const a of ta) for (const v of tv) for (const side of [1, -1] as Side[]) {
    const arc = arcLength(body, a, v, side);
    if (!best || arc.span < best.span) best = { a, v, side, span: arc.span, length: arc.length };
  }
  if (!best) return { ...chain, fouled: true };
  const { a: eT, v: xT, side, span, length: wrapLength } = best;
  const entry = boundary(body, eT), exit = boundary(body, xT);
  const points: Point[] = [anchor, entry];
  const steps = Math.max(4, Math.ceil(span * 12));
  for (let i = 1; i < steps; i++) points.push(boundary(body, eT + side * span * i / steps));
  points.push(exit, vehicle);
  // 第二块岩体挡在绷直段上 → 几何上走不通
  let fouled = false;
  const inner = points.slice(1);
  for (let j = 0; j < inner.length; j++) {
    if (crossedBodies(points[j], inner[j]).some(h => h.body.index !== body.index)) fouled = true;
  }
  return {
    points,
    length: Math.hypot(anchor.x - entry.x, anchor.y - entry.y) + wrapLength + Math.hypot(vehicle.x - exit.x, vehicle.y - exit.y),
    wrap: { body: body.index, side, span, entry, exit, entryT: eT, exitT: xT, arcLength: wrapLength, center: body.center },
    fouled, anchor, vehicle,
  };
}

/**
 * 多岩角连续贴绕：缆可能先后绕过两块岩体，两张侧记录都保留。
 * 做法是从锚点出发逐段求切线，把艇逐级“投影”到每块岩体的外边界上。
 */
function chainTether(anchor: Point, vehicle: Point, sides: Map<number, Side>, fallback: Taut): Taut {
  const order = [...sides.keys()].map(rock => bodies.find(b => b.index === rock)).filter((b): b is Body => !!b)
    .sort((a, b) => distance(anchor, a.center) - distance(anchor, b.center));
  const firstTaut = tautTether(anchor, vehicle, new Map([[order[0].index, sides.get(order[0].index) as Side]]));
  if (!firstTaut.wrap) return firstTaut;
  const { wrap } = firstTaut;
  const nextBody = order.slice(1).find(b => crossedBodies(wrap.exit, vehicle).some(h => h.body.index === b.index));
  if (!nextBody) return firstTaut;
  // 第二段：从第一岩角的出口点切到第二岩角，再把出口点当作新的“锚点”
  const second = tautTether(wrap.exit, vehicle, new Map([[nextBody.index, sides.get(nextBody.index) as Side]]));
  if (!second.wrap) return firstTaut;
  const points: Point[] = [...firstTaut.points.slice(0, -1), ...second.points];
  const span = wrap.span + second.wrap.span;
  return {
    points,
    length: firstTaut.length + second.length - distance(wrap.exit, second.wrap.entry) - distance(vehicle, vehicle),
    wrap: { ...wrap, span, arcLength: wrap.arcLength + second.wrap.arcLength },
    fouled: firstTaut.fouled || second.fouled,
    anchor, vehicle,
  };
}

/** 沿缆线从艇端朝锚点走 distance，返回艇被拖到的新位置。 */
export function towAlong(taut: Taut, distance: number) {
  let remaining = distance;
  const p = taut.points;
  let out: Point = p[p.length - 1];
  for (let i = p.length - 2; i >= 0; i--) {
    const span = Math.hypot(p[i].x - out.x, p[i].y - out.y);
    if (span >= remaining && span > 1e-6) {
      const k = remaining / span;
      return { x: out.x + (p[i].x - out.x) * k, y: out.y + (p[i].y - out.y) * k };
    }
    remaining -= span;
    out = p[i];
  }
  return out;
}
