// One stacking episode: three bins go from the side stand to the table, then the scene is randomized.
// Positions are cylindrical around the robot's waist axis: yaw, radius r, height z.
import { Matrix4, Quaternion, Vector3 } from 'three';
import { clamp } from './kinematics.js';

export const WAIST_X = 0.132;
export const BIN = { depth: 0.4, width: 0.6, height: 0.18, pitch: 0.166, rim: 0.026 };
const GRASP_Y = BIN.width / 2 - BIN.rim / 2;
const GRASP_DROP = 0.014;
const TILT = 0.48;

const PALETTE = {
  bins: ['#5f6f7a', '#2f5d8c', '#7a8286', '#a2452a', '#3f7565', '#c2902c'],
  tables: ['#b9bfc2', '#8a745e', '#4d555b', '#969da1'],
  lights: ['#ffffff', '#ffe3c4', '#d3e4ff'],
};

export function randomEpisode(index, rnd = Math.random) {
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const span = (a, b) => a + rnd() * (b - a);
  const first = index === 1;
  return {
    index,
    table: first ? 0.66 : span(0.62, 0.69),
    stand: 0.34,
    r: 0.6,
    sourceYaw: 1.62,
    jitter: [0, 1, 2].map(() => (first ? 0 : span(-0.025, 0.025))),
    bins: first ? ['#5f6f7a', '#5f6f7a', '#5f6f7a'] : [0, 1, 2].map(() => pick(PALETTE.bins)),
    tableColor: first ? PALETTE.tables[0] : pick(PALETTE.tables),
    lightColor: first ? PALETTE.lights[0] : pick(PALETTE.lights),
    lightGain: first ? 1 : span(0.8, 1.2),
  };
}

const ease = (x) => { x = clamp(x, 0, 1); return x * x * x * (10 + x * (6 * x - 15)); };

class Channel {
  constructor(v) { this.start = v; this.last = v; this.keys = []; }
  to(t0, t1, v) { this.keys.push([t0, t1, this.last, v]); this.last = v; }
  at(t) {
    let v = this.start;
    for (const [a, b, from, to] of this.keys) {
      if (t < a) break;
      v = from + (to - from) * ease((t - a) / (b - a));
    }
    return v;
  }
}

export const HOME = { yaw: 0.75, r: 0.5, z: 1.02, spread: 0.02, open: 0.6 };

export function planEpisode(ep) {
  const ch = {};
  for (const k in HOME) ch[k] = new Channel(HOME[k]);
  const phases = [], bins = [];
  const { height: H, pitch } = BIN;
  let t = 0.3;
  for (let i = 0; i < 3; i++) {
    const yaw0 = ep.sourceYaw + ep.jitter[i];
    const from = ep.stand + (2 - i) * pitch, to = ep.table + i * pitch;
    const rimA = from + H, rimB = to + H;
    const over = Math.max(rimB, rimA) + 0.07;
    const s = t;
    phases.push([s, 'Approach']);
    ch.yaw.to(s, s + 1.45, yaw0);
    ch.r.to(s, s + 1.3, ep.r);
    ch.spread.to(s, s + 1.2, 0);
    ch.open.to(s, s + 0.8, 1);
    ch.z.to(s + 0.35, s + 1.75, rimA + 0.07);
    ch.z.to(s + 1.75, s + 2.3, rimA);
    phases.push([s + 2.2, 'Grasp']);
    ch.open.to(s + 2.3, s + 2.75, 0.14);
    const attach = s + 2.75;
    phases.push([attach, 'Lift']);
    ch.z.to(attach, attach + 1.35, over);
    phases.push([attach + 0.75, 'Transfer']);
    ch.yaw.to(attach + 0.65, attach + 2.35, 0);
    ch.z.to(attach + 2.05, attach + 3.05, rimB);
    phases.push([attach + 2.2, 'Place']);
    const detach = attach + 3.1;
    phases.push([detach, 'Release']);
    ch.open.to(detach, detach + 0.4, 1);
    ch.z.to(detach + 0.32, detach + 0.85, rimB + 0.12);
    bins.push({ attach, detach, source: { yaw: yaw0, r: ep.r, z: from }, goal: { yaw: 0, r: ep.r, z: to }, color: ep.bins[i] });
    t = detach + 0.75;
  }
  phases.push([t, 'Randomize']);
  ch.yaw.to(t, t + 1.6, HOME.yaw);
  ch.r.to(t, t + 1.4, HOME.r);
  ch.z.to(t + 0.1, t + 1.7, HOME.z);
  ch.spread.to(t, t + 1.2, HOME.spread);
  ch.open.to(t, t + 1.2, HOME.open);
  return { ep, ch, phases, bins, work: t, duration: t + 2.4 };
}

const torsoFold = (h) => { // invert the shoulder height of Kinematics.torso
  let lo = 0, hi = 1.05;
  for (let i = 0; i < 24; i++) {
    const a = (lo + hi) / 2, b = Math.asin((0.03 + 0.36 * Math.sin(a)) / 0.38);
    if (0.6015 + 0.36 * Math.cos(a) + 0.38 * Math.cos(b) > h) lo = a; else hi = a;
  }
  return (lo + hi) / 2;
};

// Rest postures the redundant arms are pulled towards: elbows out, forearms coming in from behind.
const REST = { l: [0.22, -1.1, 0.3, -0.8, -0.3, 0.28, -0.75], r: [-0.22, -1.1, -0.3, -0.8, 0.3, 0.28, 0.75] };

const pos = new Vector3(), x = new Vector3(), y = new Vector3(), z = new Vector3();
const quat = new Quaternion(), m = new Matrix4();

export function initPose(kin) {
  for (const s of ['l', 'r']) {
    kin.arms[s].rest = REST[s];
    kin.arms[s].joints.forEach((j, i) => kin.set(j, REST[s][i]));
  }
  // Settle on the home posture before the first frame.
  const still = { ch: Object.fromEntries(Object.entries(HOME).map(([k, v]) => [k, { at: () => v }])), bins: [], work: 1, phases: [[0, 'Approach']] };
  for (let i = 0; i < 30; i++) applyPose(kin, still, 0);
}

export function applyPose(kin, plan, t, iterations = 5) {
  const g = {}; for (const k in plan.ch) g[k] = plan.ch[k].at(t);
  const lead = plan.ch.yaw.at(t + 0.1); // the waist runs slightly ahead of the hands
  const shoulder = clamp(g.z + 0.3, 0.945, 1.29);
  kin.torso(torsoFold(shoulder), lead);
  // Head looks at where the hands are going next.
  const look = plan.ch.yaw.at(t + 0.45) - lead;
  kin.set('idx11_head_joint1', look * 0.9);
  kin.set('idx13_head_joint3', clamp(1.25 - (g.z - 0.4) * 1.0, 0.05, 0.5));
  const c = Math.cos(g.yaw), s = Math.sin(g.yaw);
  for (const side of ['l', 'r']) {
    const k = side === 'l' ? 1 : -1, ly = k * (GRASP_Y + g.spread);
    pos.set(WAIST_X + g.r * c - ly * s, g.r * s + ly * c, g.z - GRASP_DROP);
    z.set(Math.sin(TILT) * c, Math.sin(TILT) * s, -Math.cos(TILT));
    y.set(-s * k, c * k, 0);
    x.crossVectors(y, z);
    quat.setFromRotationMatrix(m.makeBasis(x, y, z));
    kin.solve(kin.arms[side], pos, quat, iterations);
    kin.grip(side, g.open);
  }
  return g;
}

// Pose of bin i at time t: waiting at the source, carried by the hands, or stacked.
export function binPose(plan, i, t, g) {
  const b = plan.bins[i];
  if (t < b.attach) return b.source;
  if (t < b.detach) return { yaw: g.yaw, r: g.r, z: g.z - BIN.height };
  return b.goal;
}

export function phaseAt(plan, t) {
  let p = plan.phases[0][1];
  for (const [a, name] of plan.phases) if (t >= a) p = name;
  return p;
}
