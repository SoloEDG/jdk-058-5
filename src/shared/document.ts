import type { Point } from './geometry';

export type Vehicle = {
  position: Point; charge: number; hull: number; heading: number; speed: number;
};
export type Water = { temperature: number; chemical: number; turbidity: number; wear: number; flow: Point };
export type Channel = 'thermal' | 'chemical';
export type Reading = { position: Point; temperature: number; chemical: number; time: number; channel: Channel; range: number };
export type Sample = { position: Point; temperature: number; chemical: number; time: number; id: number; verdict: string };
export type Route = { points: Point[]; estimate: number; hasEvidence: boolean };
export type Event = {
  time: number;
  type: 'dive' | 'scan' | 'sample' | 'route' | 'dock' | 'lost' | 'tether' | 'reel';
  text: string; position: Point;
};

/** 母船可选的抛锚点。锚点就是脐带的固定端。 */
export type AnchorId = 'dock' | 'north' | 'south' | 'east';
export type Anchor = { id: AnchorId; name: string; position: Point };

/** 脐带在岩角上的贴绕。id 稳定，换锚点或放缆速度时已形成的贴绕保留。 */
export type Wrap = {
  id: number;
  rock: number;
  side: 1 | -1;
  span: number;        // 包角（弧度）
  arc: number;         // 弧长（米）
  entry: Point; exit: Point;
  onset: number;       // 形成时刻
  kept: boolean;       // 中途换锚点/变速后是否继续保留
};

export type TetherPoint = { x: number; y: number; tension: number; wrapped: boolean };

/** 放缆指令记录：缆长上限沿时间变化，可按时间回看“当时那一段缆”。 */
export type TetherSetpoint = { time: number; length: number; speed: number; anchor: AnchorId };

/** 可反向撤回的缆段快照。 */
export type TetherSnapshot = { time: number; position: Point; length: number; anchor: AnchorId; wraps: Wrap[] };

export type ReelMode = 'hold' | 'pay' | 'haul' | 'auto';
export type Obstruction = 'length' | 'tension' | 'current' | 'geometry';

export type Tether = {
  length: number;      // 已放出缆长
  target: number;      // 放/收缆指令的目标缆长
  speed: number;       // 放缆速度倍率
  mode: ReelMode;
  anchors: Anchor[];
  anchor: AnchorId;
  wraps: Wrap[];
  points: TetherPoint[];
  tension: number;     // 艇端张力
  peak: number;        // 至今张力峰
  taut: number;        // 当前绷直缆长
  drag: number;        // 海流导致的额外长度
  blocked: Obstruction | null;
  blockText: string;
  /** 收缆时缆把艇拖到的位置；放缆/保持时为 null。 */
  tow: Point | null;
  firstBlock: { time: number; position: Point; reason: Obstruction; text: string } | null;
  series: TetherSetpoint[];
  snapshots: TetherSnapshot[];
  history: number;     // 已处理过的航迹点数
};

/** 分段收缆的一段：预演与实收共用，逐段执行，也可反向撤回。 */
export type HaulSegment = {
  index: number;
  from: Point;
  position: Point;     // 收完这一段后的艇位
  path: Point[];       // 这一段艇的真实经过位置
  length: number;      // 段初缆长
  endLength: number;   // 段末缆长
  endTension: number;  // 段末艇端张力
  tension: number;     // 段初艇端张力
  peak: number;        // 段内张力峰
  span: number;        // 段末岩角包角（度）
  wraps: Wrap[];       // 段末保留的贴绕，可据此反向撤回
  stop: Obstruction | null;
  detail: string;
  retreat: boolean;
  retreatText: string;
};

/** 一次完整收缆历史；直线方案与绕回方案终点相同，历史不同。 */
export type Rehearsal = {
  id: number;
  name: string;
  plan: 'direct' | 'wrap';
  startAnchor: AnchorId;
  start: Point;
  end: Point;
  segments: HaulSegment[];
  firstStop: number | null;
  maxTension: number;
  maxTensionSegment: number;
  maxTensionAt: Point;
  feasible: boolean;
  keptWraps: number;
  note: string;
};

export type Dive = {
  vehicle: Vehicle; time: number; readings: Reading[]; samples: Sample[];
  events: Event[]; trail: Point[]; route: Route | null; outcome: 'active' | 'returned' | 'lost';
  tether: Tether;
  rehearsals: Rehearsal[];
  selected: number | null;
  focus: Point | null;
  /** 已实收的分段记录：用哪条预演、完成了几段、起点状态。 */
  haulRun: { rehearsalId: number; done: number; startPosition: Point; startLength: number; startWraps: Wrap[] } | null;
};
