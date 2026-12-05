import type { Dive } from '../../../shared/document';
import { DOCK, WORLD, type Point } from '../../../shared/geometry';
import { waterAt, visibility } from '../model/field';
import { paintAnchors, paintTether } from '../../tether/lib/drawTether';

function strokePath(ctx: CanvasRenderingContext2D, points: Point[], color: string, dash: number[] = []) {
  if (points.length < 2) return;
  ctx.beginPath(); ctx.moveTo(points[0].x,points[0].y);
  points.slice(1).forEach(p => ctx.lineTo(p.x,p.y));
  ctx.strokeStyle=color; ctx.lineWidth=2; ctx.setLineDash(dash); ctx.stroke(); ctx.setLineDash([]);
}
function dot(ctx: CanvasRenderingContext2D, p: Point, r: number, color: string) {
  ctx.beginPath(); ctx.arc(p.x,p.y,r,0,Math.PI*2); ctx.fillStyle=color; ctx.fill();
}

export function paintChart(ctx: CanvasRenderingContext2D, base: HTMLCanvasElement, dive: Dive) {
  const { x,y }=dive.vehicle.position;
  ctx.drawImage(base,0,0);
  const fade=ctx.createRadialGradient(x,y,20,x,y,visibility(waterAt({x,y},dive.time)));
  fade.addColorStop(0,'#06131b00'); fade.addColorStop(.8,'#07131d28'); fade.addColorStop(1,'#050f19ae');
  ctx.fillStyle=fade; ctx.fillRect(0,0,WORLD.width,WORLD.height);
  ctx.strokeStyle='#8db9cc30'; ctx.lineWidth=1; ctx.beginPath();
  for(let i=0;i<WORLD.width;i+=80){ctx.moveTo(i,0);ctx.lineTo(i,WORLD.height);}
  for(let i=0;i<WORLD.height;i+=80){ctx.moveTo(0,i);ctx.lineTo(WORLD.width,i);}
  ctx.stroke();
  ctx.font='12px monospace'; ctx.fillStyle='#b1ced1';
  for(let i=80;i<WORLD.width;i+=160) ctx.fillText(String(i).padStart(3,'0'),i+5,18);
  for(let i=80;i<WORLD.height;i+=160) ctx.fillText(String(560-i).padStart(3,'0'),8,i-5);
  const scaleY=WORLD.height-27; ctx.fillText('100 m',WORLD.width-125,scaleY);
  ctx.strokeStyle='#b1ced1'; ctx.strokeRect(WORLD.width-125,scaleY+7,100,2);
  paintTether(ctx,dive);
  paintAnchors(ctx,dive);
  strokePath(ctx,dive.trail,'#94c7cd5c');
  if(dive.route) strokePath(ctx,dive.route.points,'#f5c584',[7,6]);
  for(const point of dive.readings) {
    ctx.beginPath(); ctx.arc(point.position.x,point.position.y,point.range,0,Math.PI*2);
    ctx.strokeStyle=point.channel==='thermal'?'#f2b48840':'#7cf3d343'; ctx.stroke();
    dot(ctx,point.position,3,'#95e9d3');
  }
  for(const sample of dive.samples) {
    const {x:sx,y:sy}=sample.position;
    ctx.fillStyle='#ffc785'; ctx.fillRect(sx-4,sy-4,8,8); ctx.fillText(`S${sample.id}`,sx+7,sy-7);
  }
  dot(ctx,DOCK,10,'#86dddb38'); dot(ctx,DOCK,5,'#86dddb'); ctx.fillStyle='#b5e1df'; ctx.fillText('母船锚点',DOCK.x+14,DOCK.y+5);
  ctx.beginPath(); ctx.arc(x,y,20,0,Math.PI*2); ctx.strokeStyle='#8dffda85'; ctx.stroke();
  ctx.save(); ctx.translate(x,y); ctx.rotate(dive.vehicle.heading); ctx.beginPath(); ctx.moveTo(12,0);
  ctx.lineTo(-8,-6);ctx.lineTo(-4,0);ctx.lineTo(-8,6);ctx.closePath();
  ctx.fillStyle='#b4ffe4'; ctx.fill(); ctx.restore();
}
