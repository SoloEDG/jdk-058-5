import type { Dive, TetherPoint } from '../../../shared/document';
import { WORLD, type Point } from '../../../shared/geometry';
import { bodies } from '../lib/tetherGeometry';
import { maxTensionAllowed, peakTension } from '../lib/haul';

const danger = (tension: number) => tension >= maxTensionAllowed ? '#f05f5f' : tension >= 620 ? '#f0c46a' : '#ffb58f';

/** 脐带、岩角贴绕、预演轨迹与张力峰都画在海图上。 */
export function paintTether(ctx: CanvasRenderingContext2D, dive: Dive) {
  const t = dive.tether;
  const plan = dive.rehearsals.find(r => r.id === dive.selected) ?? dive.rehearsals[1] ?? dive.rehearsals[0];

  for (const wrap of t.wraps) {
    const body = bodies.find(b => b.index === wrap.rock);
    if (!body) continue;
    ctx.beginPath();
    ctx.arc(body.center.x, body.center.y, Math.max(body.a, body.b) * .94, 0, Math.PI * 2);
    ctx.setLineDash([4, 7]);
    ctx.strokeStyle = '#ffcf8a33';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffcf8a1a';
    ctx.beginPath(); ctx.arc(wrap.entry.x, wrap.entry.y, 9, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(wrap.exit.x, wrap.exit.y, 9, 0, Math.PI * 2); ctx.fill();
    ctx.font = '10px monospace';
    ctx.fillStyle = '#ffd9a8';
    ctx.fillText(`贴绕 ${Math.round(wrap.span * 180 / Math.PI)}°`, wrap.entry.x + 11, wrap.entry.y - 8);
  }

  if (plan) {
    for (const segment of plan.segments) {
      if (segment.path.length < 2) continue;
      ctx.beginPath();
      segment.path.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
      ctx.strokeStyle = segment.stop ? '#ff7f7f8c' : '#a9f0d38c';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      const tail = segment.path.at(-1)!;
      ctx.globalAlpha = .6;
      ctx.beginPath(); ctx.arc(tail.x, tail.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = segment.stop ? '#ff8b7f' : '#b8ffdd'; ctx.fill();
      ctx.globalAlpha = 1;
      if (segment.stop) {
        ctx.font = 'bold 11px monospace';
        ctx.fillStyle = '#ffc2b0';
        ctx.fillText(`第 ${segment.index + 1} 段受阻`, tail.x + 8, tail.y - 7);
      }
    }
    const seg = plan.segments[plan.maxTensionSegment];
    if (seg) {
      const at = seg.position;
      ctx.beginPath(); ctx.arc(at.x, at.y, 13, 0, Math.PI * 2);
      ctx.strokeStyle = danger(plan.maxTension); ctx.lineWidth = 2; ctx.stroke();
      ctx.font = '11px monospace';
      ctx.fillStyle = danger(plan.maxTension);
      ctx.fillText(`峰 ${plan.maxTension} N · 第 ${seg.index + 1} 段`, at.x + 15, at.y + 4);
    }
  }

  if (t.points.length > 1) {
    for (let i = 0; i < t.points.length - 1; i++) {
      const a = t.points[i], b = t.points[i + 1];
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = danger(Math.max(a.tension, b.tension));
      ctx.lineWidth = 2 + Math.min(4, Math.max(a.tension, b.tension) / 320);
      ctx.stroke();
    }
    const peak = peakTension(t.points);
    const at = t.points.reduce((best: TetherPoint, p: TetherPoint) => p.tension > best.tension ? p : best, t.points[0]);
    if (peak >= 620) {
      ctx.beginPath(); ctx.arc(at.x, at.y, 11, 0, Math.PI * 2);
      ctx.strokeStyle = danger(peak); ctx.lineWidth = 2; ctx.stroke();
      ctx.font = '10px monospace'; ctx.fillStyle = danger(peak);
      ctx.fillText(`${Math.round(peak)} N`, at.x + 12, at.y + 4);
    }
  }

  if (dive.focus) {
    const f = dive.focus;
    ctx.beginPath(); ctx.moveTo(f.x - 7, f.y); ctx.lineTo(f.x + 7, f.y); ctx.moveTo(f.x, f.y - 7); ctx.lineTo(f.x, f.y + 7);
    ctx.strokeStyle = '#ffe9b5'; ctx.lineWidth = 1.5; ctx.stroke();
  }
  void WORLD;
}

/** 四个抛锚点，当前的一个高亮。 */
export function paintAnchors(ctx: CanvasRenderingContext2D, dive: Dive) {
  const active = dive.tether.anchor;
  for (const a of dive.tether.anchors) {
    const on = a.id === active;
    ctx.beginPath(); ctx.arc(a.position.x, a.position.y, on ? 8 : 5, 0, Math.PI * 2);
    ctx.strokeStyle = on ? '#a8ffe0' : '#96eed488'; ctx.lineWidth = on ? 2 : 1; ctx.stroke();
    ctx.beginPath(); ctx.arc(a.position.x, a.position.y, 2, 0, Math.PI * 2); ctx.fillStyle = on ? '#a8ffe0' : '#799' ; ctx.fill();
    ctx.font = on ? 'bold 11px monospace' : '10px monospace';
    ctx.fillStyle = on ? '#d6fff3' : '#9dbdbd';
    ctx.fillText(a.name, a.position.x + 11, a.position.y + 4);
  }
}
