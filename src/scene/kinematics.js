// Kinematic tree and inverse kinematics for the AgiBot G2, built from its published URDF.
// Everything here works in the robot's own Z-up frame, in metres and radians.
import { Matrix4, Object3D, Quaternion, Vector3 } from 'three';

const v1 = new Vector3(), v2 = new Vector3(), v3 = new Vector3();
const q1 = new Quaternion(), q2 = new Quaternion();
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export const TCP_Z = 0.1; // pinch point, measured from gripper_*_base_link along its approach axis

export class Kinematics {
  constructor(desc) {
    this.root = new Object3D();
    this.links = { base_link: new Object3D() };
    this.joints = {};
    this.mimics = [];
    this.root.add(this.links.base_link);
    const pending = [...desc.joints];
    while (pending.length) {
      const i = pending.findIndex((j) => this.links[j.parent]);
      if (i < 0) throw new Error('Disconnected joint tree');
      const j = pending.splice(i, 1)[0];
      const origin = new Object3D();
      origin.position.fromArray(j.xyz);
      origin.rotation.set(j.rpy[0], j.rpy[1], j.rpy[2], 'ZYX');
      const link = new Object3D();
      link.name = j.child;
      origin.add(link);
      this.links[j.parent].add(origin);
      this.links[j.child] = link;
      if (j.type === 'fixed') continue;
      const joint = { name: j.name, link, origin, axis: new Vector3(...j.axis), limit: j.limit ?? [-Infinity, Infinity], q: 0 };
      this.joints[j.name] = joint;
      if (j.mimic) this.mimics.push([joint, j.mimic[0], j.mimic[1]]);
    }
    this.arms = { l: this.#arm('l', 2), r: this.#arm('r', 6) };
    this.root.updateMatrixWorld(true);
  }

  #arm(side, tens) {
    const joints = [1, 2, 3, 4, 5, 6, 7].map((n) => this.joints[`idx${tens}${n}_arm_${side}_joint${n}`]);
    const tcp = new Object3D();
    tcp.position.z = TCP_Z;
    this.links[`gripper_${side}_base_link`].add(tcp);
    return { side, joints, tcp, rest: joints.map(() => 0) };
  }

  set(name, q) {
    const j = typeof name === 'string' ? this.joints[name] : name;
    j.q = clamp(q, j.limit[0], j.limit[1]);
    j.link.quaternion.setFromAxisAngle(j.axis, j.q);
  }

  // Opening of one gripper: 0 is closed, 1 is fully open.
  grip(side, open) {
    this.set(side === 'l' ? 'idx31_gripper_l_inner_joint1' : 'idx71_gripper_r_inner_joint1', -open * Math.PI / 4);
    for (const [j, src, k] of this.mimics) this.set(j, this.joints[src].q * k);
  }

  // Fold the two leg links so the torso stays upright and above the same spot while it moves up and down.
  // Returns the resulting shoulder height.
  torso(a, yaw) {
    const b = Math.asin((0.03 + 0.36 * Math.sin(a)) / 0.38);
    this.set('idx01_body_joint1', -a);
    this.set('idx02_body_joint2', a + b);
    this.set('idx03_body_joint3', -b);
    this.set('idx05_body_joint5', yaw);
    return 0.144 + 0.36 * Math.cos(a) + 0.38 * Math.cos(b) + 0.4575;
  }

  // Damped least squares with a null-space pull towards a comfortable elbow posture.
  // Target position and orientation are in the frame of `this.root`'s parent.
  solve(arm, pos, quat, iterations = 6, posture = 0.06) {
    const n = 7, J = arm.J ?? (arm.J = Array.from({ length: 6 }, () => new Float64Array(n)));
    const e = new Float64Array(6);
    let err = 0;
    for (let it = 0; it <= iterations; it++) {
      arm.joints[0].origin.updateWorldMatrix(true, false);
      arm.joints[0].origin.updateMatrixWorld(true);
      arm.tcp.getWorldPosition(v1);
      arm.tcp.getWorldQuaternion(q1);
      v2.copy(pos).sub(v1);
      q2.copy(quat).multiply(q1.invert());
      if (q2.w < 0) q2.set(-q2.x, -q2.y, -q2.z, -q2.w);
      const s = Math.hypot(q2.x, q2.y, q2.z), ang = 2 * Math.atan2(s, q2.w), k = s > 1e-9 ? ang / s : 2;
      const w = 0.35; // metres per radian, balances rotation against position
      e[0] = v2.x; e[1] = v2.y; e[2] = v2.z;
      e[3] = q2.x * k * w; e[4] = q2.y * k * w; e[5] = q2.z * k * w;
      err = v2.length();
      arm.error = err; arm.angle = ang;
      if (it === iterations) break;
      for (let c = 0; c < n; c++) {
        const j = arm.joints[c];
        v3.copy(j.axis).transformDirection(j.origin.matrixWorld);
        v2.setFromMatrixPosition(j.origin.matrixWorld);
        v2.subVectors(v1, v2).crossVectors(v3, v2);
        J[0][c] = v2.x; J[1][c] = v2.y; J[2][c] = v2.z;
        J[3][c] = v3.x * w; J[4][c] = v3.y * w; J[5][c] = v3.z * w;
      }
      // Null-space objective: dq0, then dq = J+ (e - J dq0) + dq0
      const dq0 = arm.joints.map((j, i) => (arm.rest[i] - j.q) * posture);
      const A = [], b = [];
      for (let r = 0; r < 6; r++) {
        A.push(new Float64Array(6));
        for (let c = 0; c < 6; c++) { let t = r === c ? 2e-5 : 0; for (let i = 0; i < n; i++) t += J[r][i] * J[c][i]; A[r][c] = t; }
        let t = e[r]; for (let i = 0; i < n; i++) t -= J[r][i] * dq0[i];
        b.push(t);
      }
      solve6(A, b);
      for (let i = 0; i < n; i++) {
        let d = dq0[i];
        for (let r = 0; r < 6; r++) d += J[r][i] * b[r];
        this.set(arm.joints[i], arm.joints[i].q + clamp(d, -0.25, 0.25));
      }
    }
    return err;
  }
}

function solve6(A, b) {
  for (let i = 0; i < 6; i++) {
    let p = i;
    for (let r = i + 1; r < 6; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    for (let r = i + 1; r < 6; r++) {
      const f = A[r][i] / A[i][i];
      for (let c = i; c < 6; c++) A[r][c] -= f * A[i][c];
      b[r] -= f * b[i];
    }
  }
  for (let i = 5; i >= 0; i--) { for (let c = i + 1; c < 6; c++) b[i] -= A[i][c] * b[c]; b[i] /= A[i][i]; }
}

export { clamp, Matrix4 };
