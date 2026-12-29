// The hero scene: an AgiBot G2 stacks bins from a stand onto a table, episode after episode.
import {
  ACESFilmicToneMapping, Color, DirectionalLight, HalfFloatType, HemisphereLight, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  MeshStandardMaterial, OrthographicCamera, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, SpotLight, Vector3,
  WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Kinematics } from './kinematics.js';
import { applyPose, binPose, initPose, phaseAt, planEpisode, randomEpisode, WAIST_X } from './episode.js';
import { createBin, createFloor, createStand, createTable } from './props.js';

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const mix = (a, b, t) => a + (b - a) * t;

const MATERIALS = {
  shell: new MeshPhysicalMaterial({ color: '#e4e7e9', roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35 }),
  dark: new MeshStandardMaterial({ color: '#1c1f22', roughness: 0.48, metalness: 0.25 }),
  accent: new MeshStandardMaterial({ color: '#fa6e00', roughness: 0.4, emissive: '#fa5a00', emissiveIntensity: 0.55 }),
  metal: new MeshStandardMaterial({ color: '#5a5c5e', roughness: 0.38, metalness: 0.75 }),
  steel: new MeshStandardMaterial({ color: '#9a9da0', roughness: 0.32, metalness: 0.85 }),
};

export async function createHero({ canvas, insets, onTelemetry, reducedMotion }) {
  const base = import.meta.env.BASE_URL;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [desc, gltf] = await Promise.all([
    fetch(`${base}models/g2.json`).then((r) => { if (!r.ok) throw new Error('Robot description missing'); return r.json(); }),
    loader.loadAsync(`${base}models/g2.glb`),
  ]);

  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.autoClear = false;

  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentRotation.set(Math.PI / 2, 0, 0);
  scene.environmentIntensity = 0.36;

  // Robot
  const kin = new Kinematics(desc);
  for (const [link, visuals] of Object.entries(desc.links)) for (const v of visuals) for (const part of desc.meshes[v.mesh]) {
    const node = gltf.scene.getObjectByName(part).clone(true);
    const material = MATERIALS[part.split('__').pop()] ?? MATERIALS.dark;
    node.traverse((o) => { if (o.isMesh) { o.material = material; o.castShadow = o.receiveShadow = true; } });
    kin.links[link].add(node);
  }
  scene.add(kin.root);
  initPose(kin);

  // Work cell
  const table = createTable(), floor = createFloor(), bins = [createBin(), createBin(), createBin()];
  let episode = randomEpisode(1), next = randomEpisode(2), plan = planEpisode(episode);
  const stand = createStand(episode.stand);
  stand.position.set(WAIST_X + episode.r * Math.cos(episode.sourceYaw), episode.r * Math.sin(episode.sourceYaw), episode.stand);
  stand.rotation.z = episode.sourceYaw;
  table.group.position.set(WAIST_X + episode.r + 0.03, 0, episode.table);
  scene.add(table.group, stand, floor, ...bins.map((b) => b.group));

  // Light: one soft key with shadows, a warm rim and a cool rim so the black parts keep their outline
  const key = new DirectionalLight('#ffffff', 2.1);
  key.position.set(2.2, 2.4, 4.2); key.target.position.set(0.4, 0.25, 0.5);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.012; key.shadow.radius = 5;
  Object.assign(key.shadow.camera, { left: -1.7, right: 1.7, top: 1.7, bottom: -1.7, near: 1, far: 9 });
  const rimWarm = new SpotLight('#ff8a3c', 34, 8, 0.7, 0.8); rimWarm.position.set(-1.9, 1.7, 2.3); rimWarm.target.position.set(0.1, 0, 1);
  const rimCool = new SpotLight('#a9c6e8', 42, 8, 0.7, 0.8); rimCool.position.set(-0.9, -2.5, 2.4); rimCool.target.position.set(0.1, 0, 1);
  scene.add(key, key.target, rimWarm, rimWarm.target, rimCool, rimCool.target, new HemisphereLight('#cfd9e2', '#15181a', 0.35));

  // Main camera, plus the robot's own head and wrist cameras
  const camera = new PerspectiveCamera(27, 1, 0.1, 30); camera.up.set(0, 0, 1);
  const mount = (link, p, forward, up, fov) => {
    const c = new PerspectiveCamera(fov, 4 / 3, 0.02, 12), f = new Vector3(...forward).normalize(), u = new Vector3(...up);
    const r = new Vector3().crossVectors(f, u).normalize(); u.crossVectors(r, f);
    c.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(r, u, f.negate())); c.position.set(...p);
    kin.links[link].add(c); return c;
  };
  const feeds = [
    { cam: mount('head_link3', [0.12, 0, 0.06], [0.72, 0, -0.7], [0, 0, 1], 66) },
    { cam: mount('gripper_l_camera_link', [-0.085, 0.008, 0.07], [0.75, 0, 1], [-1, 0, 0], 78) },
    { cam: mount('gripper_r_camera_link', [-0.085, 0.008, 0.07], [0.75, 0, 1], [-1, 0, 0], 78) },
  ];
  const quadScene = new Scene(), quadCam = new OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0, 1);
  const quad = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ depthTest: false })); quad.position.z = -0.5; quadScene.add(quad);
  for (const f of feeds) f.rt = new WebGLRenderTarget(384, 288, { type: HalfFloatType, samples: 4 });

  // Layout
  let W = 0, H = 0, rects = [];
  const orbit = { az: 0, el: 0, taz: 0, tel: 0 };
  const target = new Vector3();
  function layout() {
    const box = canvas.getBoundingClientRect();
    W = Math.max(1, box.width); H = Math.max(1, box.height);
    renderer.setPixelRatio(Math.min(devicePixelRatio, W < 800 ? 2 : 1.75));
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    rects = insets.map((el) => { const r = el.getBoundingClientRect(); return { x: r.left - box.left, y: box.bottom - r.bottom, w: r.width, h: r.height }; });
    placeCamera();
  }
  function placeCamera() {
    const wide = W > 900;
    // Keep about 2.5 m of the cell in view across, or 2.25 m in height, whichever needs more distance
    const half = Math.tan((camera.fov * Math.PI) / 360);
    const span = wide ? W * 0.56 : W * 1.02, tall = wide ? H * 0.86 : H * 0.8;
    const dist = Math.max(2.35 / (2 * half * (span / H)), 2.1 / (2 * half * (tall / H)));
    const az = 0.8 + orbit.az, el = 0.3 + orbit.el;
    target.set(0.3, 0.26, 0.83);
    camera.position.set(target.x + dist * Math.cos(az) * Math.cos(el), target.y + dist * Math.sin(az) * Math.cos(el), target.z + dist * Math.sin(el));
    camera.lookAt(target);
    if (wide) camera.setViewOffset(W, H, -W * 0.135, H * 0.03, W, H); else camera.setViewOffset(W, H, 0, -H * 0.085, W, H);
    camera.updateProjectionMatrix();
  }

  const colA = new Color(), colB = new Color();
  const setBin = (i, p) => {
    bins[i].group.position.set(WAIST_X + p.r * Math.cos(p.yaw), p.r * Math.sin(p.yaw), p.z);
    bins[i].group.rotation.z = p.yaw;
  };

  let t = 0, frame = 0, g;
  function update(dt) {
    t += dt;
    if (t >= plan.duration) {
      t -= plan.duration;
      episode = next; next = randomEpisode(episode.index + 1); plan = planEpisode(episode);
    }
    g = applyPose(kin, plan, t);
    const reset = t - plan.work; // time since the third bin was released
    const swap = clamp01((reset - 0.85) / 0.45), upcoming = reset > 0.85 ? next : episode;
    for (let i = 0; i < 3; i++) {
      if (reset > 0.85) {
        setBin(i, { yaw: next.sourceYaw + next.jitter[i], r: next.r, z: next.stand + (2 - i) * 0.166 });
        bins[i].cut.value = mix(0.3, 0.95, clamp01((reset - 1.2) / 0.95));
        if (reset > 2.2) bins[i].cut.value = 9;
      } else {
        setBin(i, binPose(plan, i, t, g));
        bins[i].cut.value = reset > 0.05 ? mix(1.28, 0.55, clamp01((reset - 0.05) / 0.75)) : 9;
      }
      bins[i].body.castShadow = reset < 0.45 || reset > 1.7;
      bins[i].color.set(upcoming.bins[i]);
    }
    table.group.position.z = mix(episode.table, next.table, swap);
    table.color.copy(colA.set(episode.tableColor).lerp(colB.set(next.tableColor), swap));
    key.color.copy(colA.set(episode.lightColor).lerp(colB.set(next.lightColor), swap));
    key.intensity = 2.1 * mix(episode.lightGain, next.lightGain, swap);
    onTelemetry?.({
      episode: episode.index, phase: phaseAt(plan, t), stacked: plan.bins.filter((b) => t >= b.detach).length,
      joints: [...kin.arms.l.joints, ...kin.arms.r.joints],
    });
  }

  function render() {
    scene.updateMatrixWorld();
    renderer.shadowMap.needsUpdate = true;
    // Robot cameras take turns, one per frame
    const visible = rects.map((r) => r.w > 0);
    const f = feeds[frame % 3];
    if (visible[frame % 3] || !f.ready) {
      renderer.setRenderTarget(f.rt); renderer.setClearColor('#14181b', 1); renderer.clear(); renderer.render(scene, f.cam); f.ready = true;
      renderer.setRenderTarget(null); renderer.setClearColor('#000000', 0);
    }
    frame++;
    renderer.setViewport(0, 0, W, H); renderer.setScissorTest(false); renderer.clear();
    renderer.render(scene, camera);
    renderer.setScissorTest(true);
    feeds.forEach((feed, i) => {
      if (!visible[i] || !feed.ready) return;
      const r = rects[i];
      renderer.setViewport(r.x, r.y, r.w, r.h); renderer.setScissor(r.x, r.y, r.w, r.h);
      quad.material.map = feed.rt.texture; renderer.render(quadScene, quadCam);
    });
    renderer.setScissorTest(false);
  }

  let running = false, last = 0, raf = 0;
  function tick(now) {
    if (!running) return;
    raf = requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    orbit.az += (orbit.taz - orbit.az) * Math.min(1, dt * 3); orbit.el += (orbit.tel - orbit.el) * Math.min(1, dt * 3);
    placeCamera(); update(dt); render();
  }
  const api = {
    play() { if (!running) { running = true; last = performance.now(); raf = requestAnimationFrame(tick); } },
    pause() { running = false; cancelAnimationFrame(raf); },
    // Jump to a time in the current episode by stepping through it, so the arms arrive in a continuous posture
    seek(to) { while (t < to) update(1 / 30); for (let i = 0; i < 3; i++) render(); },
    look(x, y) { orbit.taz = -x * 0.16; orbit.tel = y * 0.07; },
    get running() { return running; },
    renderer, camera, kin, scene,
  };

  new ResizeObserver(() => { layout(); if (!running) for (let i = 0; i < 3; i++) render(); }).observe(canvas);
  layout(); update(0); 
  if (reducedMotion) api.seek(11.2); else { for (let i = 0; i < 3; i++) render(); }
  return api;
}
