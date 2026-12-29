// Bin, table, stand and floor. All geometry is Z-up, in metres.
import {
  BoxGeometry, CanvasTexture, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Path, PlaneGeometry, Shape, SRGBColorSpace, Color,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BIN } from './episode.js';

const box = (sx, sy, sz, x, y, z) => new BoxGeometry(sx, sy, sz).translate(x, y, z).toNonIndexed();

function roundedRect(path, x, y, w, h, r) {
  path.moveTo(x + r, y); path.lineTo(x + w - r, y); path.quadraticCurveTo(x + w, y, x + w, y + r);
  path.lineTo(x + w, y + h - r); path.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  path.lineTo(x + r, y + h); path.quadraticCurveTo(x, y + h, x, y + h - r);
  path.lineTo(x, y + r); path.quadraticCurveTo(x, y, x + r, y);
  return path;
}

let binGeometry;
function buildBin() {
  const { depth: D, width: W, height: H, rim } = BIN, foot = 0.014, t = 0.005;
  const d = D - 0.034, w = W - 0.034, parts = [];
  // Outer rim, a rounded ring the grippers close on
  const ring = roundedRect(new Shape(), -D / 2, -W / 2, D, W, 0.022);
  ring.holes.push(roundedRect(new Path(), -D / 2 + rim, -W / 2 + rim, D - 2 * rim, W - 2 * rim, 0.012));
  parts.push(new ExtrudeGeometry(ring, { depth: 0.022, bevelEnabled: true, bevelSize: 0.0015, bevelThickness: 0.0015, bevelSegments: 2, curveSegments: 6 })
    .translate(0, 0, H - 0.0235));
  // Foot that nests into the bin below, and the base plate
  parts.push(box(D - 2 * rim - 0.01, W - 2 * rim - 0.01, foot, 0, 0, foot / 2));
  parts.push(box(d, w, t, 0, 0, foot + t / 2));
  // Long walls
  const zc = (foot + H - 0.01) / 2, hh = H - 0.01 - foot;
  for (const s of [-1, 1]) parts.push(box(t, w, hh, s * (d / 2 - t / 2), 0, zc));
  // Short walls with a hand slot
  for (const s of [-1, 1]) {
    const wall = new Shape();
    wall.moveTo(-d / 2, foot); wall.lineTo(d / 2, foot); wall.lineTo(d / 2, H - 0.01); wall.lineTo(-d / 2, H - 0.01); wall.closePath();
    wall.holes.push(roundedRect(new Path(), -0.055, 0.098, 0.11, 0.032, 0.012));
    parts.push(new ExtrudeGeometry(wall, { depth: t, bevelEnabled: false, curveSegments: 5 }).rotateX(Math.PI / 2).translate(0, s * (w / 2) + (s < 0 ? t : 0), 0));
  }
  // Ribs
  const rd = 0.009;
  for (const s of [-1, 1]) {
    for (const z of [0.024, 0.085]) {
      parts.push(box(rd, w + rd, 0.005, s * (d / 2 + rd / 2), 0, z));
      parts.push(box(d + rd, rd, 0.005, 0, s * (w / 2 + rd / 2), z));
    }
    for (const y of [-0.27, -0.18, -0.09, 0.09, 0.18, 0.27]) parts.push(box(rd, 0.004, hh, s * (d / 2 + rd / 2), y, zc));
    for (const x of [-0.17, -0.085, 0.085, 0.17]) parts.push(box(0.004, rd, hh, x, s * (w / 2 + rd / 2), zc));
  }
  return mergeGeometries(parts.map((g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; }));
}

function labelTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#eef0f0'; g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#16191b';
  let x = 18; const w = [3, 2, 5, 2, 3, 6, 2, 4, 3, 2, 6, 3, 2, 5, 3, 2, 4, 2, 5, 3, 2, 3, 6, 2, 3];
  w.forEach((v, i) => { g.fillRect(x, 16, v, 66); x += v + 2 + (i % 3) * 2; });
  g.font = '600 24px monospace'; g.fillText('600 x 400', 18, 112);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t;
}

// Material that can be wiped in or out by a horizontal scan plane.
function scannable(params, cut) {
  const m = new MeshStandardMaterial(params);
  m.onBeforeCompile = (s) => {
    s.uniforms.uCut = cut;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vScanZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvScanZ = (modelMatrix * vec4(position, 1.0)).z;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vScanZ;\nuniform float uCut;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vScanZ > uCut) discard;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.32, 0.03) * 2.2 * smoothstep(0.014, 0.0, uCut - vScanZ);');
  };
  return m;
}

let label;
export function createBin() {
  binGeometry ??= buildBin(); label ??= labelTexture();
  const cut = { value: 9 };
  const group = new Group();
  const body = new Mesh(binGeometry, scannable({ color: '#7b8894', roughness: 0.62, metalness: 0.02 }, cut));
  body.castShadow = body.receiveShadow = true;
  const tag = new Mesh(new PlaneGeometry(0.1, 0.05).rotateX(Math.PI / 2).rotateZ(Math.PI / 2), scannable({ map: label, roughness: 0.7 }, cut));
  tag.position.set(0.193, 0.2, 0.055); // on the face away from the robot
  group.add(body, tag);
  return { group, body, cut, color: body.material.color };
}

export function createTable() {
  const g = new Group();
  const top = new Mesh(new BoxGeometry(0.56, 0.96, 0.03).translate(0, 0, -0.015), new MeshStandardMaterial({ color: '#c9cdd0', roughness: 0.45 }));
  top.castShadow = top.receiveShadow = true;
  const metal = new MeshStandardMaterial({ color: '#3a4046', roughness: 0.4, metalness: 0.7 });
  const legs = [];
  for (const x of [-0.24, 0.24]) for (const y of [-0.44, 0.44]) legs.push(box(0.04, 0.04, 1, x, y, -0.53));
  for (const y of [-0.44, 0.44]) legs.push(box(0.48, 0.04, 0.04, 0, y, -0.05));
  for (const x of [-0.24, 0.24]) legs.push(box(0.04, 0.88, 0.04, x, 0, -0.05));
  const frame = new Mesh(mergeGeometries(legs), metal);
  frame.castShadow = true;
  g.add(top, frame);
  return { group: g, color: top.material.color };
}

export function createStand(height) {
  const g = new Group();
  const metal = new MeshStandardMaterial({ color: '#30363b', roughness: 0.45, metalness: 0.6 });
  const parts = [box(0.42, 0.7, 0.025, 0, 0, -0.0125)];
  for (const x of [-0.18, 0.18]) for (const y of [-0.32, 0.32]) parts.push(box(0.035, 0.035, height - 0.09, x, y, -(height - 0.09) / 2 - 0.02));
  for (const x of [-0.18, 0.18]) parts.push(box(0.035, 0.64, 0.035, x, 0, -height + 0.11));
  const frame = new Mesh(mergeGeometries(parts), metal);
  const wheels = [];
  for (const x of [-0.18, 0.18]) for (const y of [-0.32, 0.32]) wheels.push(box(0.07, 0.024, 0.07, x, y, -height + 0.036));
  const w = new Mesh(mergeGeometries(wheels), new MeshStandardMaterial({ color: '#111315', roughness: 0.8 }));
  for (const m of [frame, w]) { m.castShadow = m.receiveShadow = true; g.add(m); }
  return g;
}

export function createFloor() {
  const S = 2048, size = 7, px = S / size, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#1d2627'; g.fillRect(0, 0, S, S);
  const at = (x, y) => [S / 2 + x * px, S / 2 - y * px];
  for (let i = -7; i <= 7; i++) {
    g.fillStyle = i % 2 ? 'rgba(255,255,255,.045)' : 'rgba(255,255,255,.1)';
    const [x, y] = at(i / 2, i / 2); g.fillRect(x - 1, 0, 2, S); g.fillRect(0, y - 1, S, 2);
  }
  // Taped corners of the work cell
  g.strokeStyle = '#d9661a'; g.lineWidth = 0.035 * px;
  const cx = 0.38, cy = 0.28, a = 1.05, b = 1.05, l = 0.26;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    if (sx > 0 && sy < 0) continue; // this corner would sit behind the intro text
    g.beginPath(); g.moveTo(...at(cx + sx * a - sx * l, cy + sy * b)); g.lineTo(...at(cx + sx * a, cy + sy * b)); g.lineTo(...at(cx + sx * a, cy + sy * b - sy * l)); g.stroke();
  }
  const fade = g.createRadialGradient(...at(0.4, 0.3), 0.9 * px, ...at(0.4, 0.3), 2.9 * px);
  fade.addColorStop(0, 'rgba(0,0,0,1)'); fade.addColorStop(0.55, 'rgba(0,0,0,.45)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalCompositeOperation = 'destination-in'; g.fillStyle = fade; g.fillRect(0, 0, S, S);
  const map = new CanvasTexture(c); map.colorSpace = SRGBColorSpace; map.anisotropy = 8;
  const floor = new Mesh(new PlaneGeometry(size, size), new MeshStandardMaterial({ map, transparent: true, roughness: 0.85 }));
  floor.receiveShadow = true;
  return floor;
}

export { Color };
