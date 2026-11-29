import type { GlossToken } from "../clinic/schema";
import { avatarIndex } from "./avatars";
import { CAM, FACE, HN, add, bound, buildHand, coef, cross, norm, sub } from "./rig";
import { FS } from "./shader";
import { buildTimeline, naturalDuration, type Pose, type Timeline } from "./timeline";

const vAdd = (a: readonly number[], b: readonly number[]): [number, number, number] => [
  a[0]! + b[0]!,
  a[1]! + b[1]!,
  a[2]! + b[2]!,
];
const vSub = (a: readonly number[], b: readonly number[]): [number, number, number] => [
  a[0]! - b[0]!,
  a[1]! - b[1]!,
  a[2]! - b[2]!,
];
const vMul = (a: readonly number[], s: number): [number, number, number] => [
  a[0]! * s,
  a[1]! * s,
  a[2]! * s,
];
const vNorm = (a: readonly number[]): [number, number, number] => {
  const l = Math.hypot(a[0]!, a[1]!, a[2]!) || 1;
  return [a[0]! / l, a[1]! / l, a[2]! / l];
};
const toVec3 = (v: unknown): [number, number, number] => {
  const arr: unknown[] = Array.isArray(v) ? v : [];
  return [Number(arr[0] ?? 0), Number(arr[1] ?? 0), Number(arr[2] ?? 0)];
};
const FACE_ORIGIN = toVec3(FACE);

export { AVATARS, DEFAULT_AVATAR, avatarIndex } from "./avatars";
export { buildTimeline, knownSigns, naturalDuration, unitsFor } from "./timeline";
export type { Pose, Timeline, Unit } from "./timeline";

export interface AvatarPlayer {
  load(signs: GlossToken[]): void;
  /** Host calls this every animation frame with the track's current time (seconds). */
  tick(currentTimeSec: number): void;
  /** Preview speed only: track playback follows `tick` time and is never rescaled. */
  setSpeed(rate: number): void;
  play(): void;
  pause(): void;
  /** Standalone preview. The next `tick` returns to the track. */
  playSign(gloss: string): void;
  destroy(): void;
}

export interface AvatarPlayerOptions {
  lang?: string;
  /** Unused: the avatar is procedural and needs no asset files. */
  assetsBaseUrl?: string;
  /** Show the current gloss under the avatar. */
  showGloss?: boolean;
  /** Which painted avatar to draw: an index into `AVATARS`. Optional; defaults to Sara. */
  avatar?: number;
  /** Renderer mode: "auto" uses HiDPI WebGL2 with 2D fallback; "2d" forces the crisp vector 2D renderer. */
  renderMode?: "auto" | "2d";
}

const N = HN * 2;
/** A media-time jump bigger than this (or any backward jump) is a seek: snap to the new pose instead of sweeping. */
const SEEK_JUMP = 0.6;

const VS = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}`;
const UNIFORMS = ["uAv", "uRes", "uTime", "uFace", "uExpr", "uCam", "uCR", "uCU", "uCF", "uSeg", "uBnd", "uHR", "uHP", "uArm", "uTL"] as const;

interface Hand {
  X: number[];
  Y: number[];
  Z: number[];
  TL: number[];
  pos: number[];
  segs: [number[], number[], number, number][];
  arm: [number[], number, number[], number];
  bounds: [number[], number][];
  palm?: number[];
}

interface ProjectedPoint {
  x: number;
  y: number;
  z: number;
  s: number;
}

interface AvatarPalette2D {
  bgTop: string;
  bgBottom: string;
  aura: string;
  clothLight: string;
  clothDark: string;
  collar: string;
  skinLight: string;
  skinMid: string;
  skinShadow: string;
  hair: string;
  hairHighlight: string;
  lip: string;
  eye: string;
  blush: string;
  sleeve: string;
  handBase: string;
  handTip: string;
  handStroke: string;
  accent?: string;
}

const PALETTES_2D: Record<number, AvatarPalette2D> = {
  0: {
    bgTop: "#241926",
    bgBottom: "#17141d",
    aura: "rgba(237, 138, 114, 0.34)",
    clothLight: "#e094a8",
    clothDark: "#6a59ad",
    collar: "#edd194",
    skinLight: "#f7d9cc",
    skinMid: "#e6adb2",
    skinShadow: "#7b5384",
    hair: "#2b1f40",
    hairHighlight: "#6f528c",
    lip: "#c45463",
    eye: "#2e1a2e",
    blush: "rgba(237, 140, 153, 0.32)",
    sleeve: "rgba(186, 140, 165, 0.15)",
    handBase: "#f5ccb8",
    handTip: "#e8c4d4",
    handStroke: "rgba(85, 52, 82, 0.36)",
    accent: "#edd194",
  },
  1: {
    bgTop: "#132937",
    bgBottom: "#0c1824",
    aura: "rgba(45, 212, 191, 0.20)",
    clothLight: "#1e6573",
    clothDark: "#12424d",
    collar: "#f1f5f9",
    skinLight: "#f7d7cd",
    skinMid: "#eab8ab",
    skinShadow: "#c99286",
    hair: "#212633",
    hairHighlight: "#4a536b",
    lip: "#d96872",
    eye: "#22181c",
    blush: "rgba(240, 145, 145, 0.24)",
    sleeve: "rgba(30, 101, 115, 0.28)",
    handBase: "#f5ccc0",
    handTip: "#f8dcd3",
    handStroke: "rgba(95, 48, 42, 0.36)",
    accent: "#cbd5e1",
  },
  2: {
    bgTop: "#3d4959",
    bgBottom: "#1a2029",
    aura: "rgba(145, 165, 190, 0.28)",
    clothLight: "#a31a3a",
    clothDark: "#450918",
    collar: "#c42b4d",
    skinLight: "#e6aa85",
    skinMid: "#c98569",
    skinShadow: "#75433b",
    hair: "#8c132e",
    hairHighlight: "#d43b5e",
    lip: "#b81d2c",
    eye: "#261512",
    blush: "rgba(220, 120, 110, 0.24)",
    sleeve: "rgba(148, 20, 51, 0.2)",
    handBase: "#d69778",
    handTip: "#c27061",
    handStroke: "rgba(74, 28, 24, 0.38)",
    accent: "#d43b5e",
  },
};

function drawTaperedCapsule(
  ctx: CanvasRenderingContext2D,
  ax: number,
  ay: number,
  ra: number,
  bx: number,
  by: number,
  rb: number,
): void {
  const dx = bx - ax;
  const dy = by - ay;
  const d = Math.hypot(dx, dy);
  ctx.beginPath();
  if (d <= Math.abs(ra - rb) + 0.01) {
    const r = Math.max(ra, rb);
    ctx.arc(ra >= rb ? ax : bx, ra >= rb ? ay : by, Math.max(0.5, r), 0, Math.PI * 2);
    return;
  }
  const ux = dx / d;
  const uy = dy / d;
  const sin = Math.max(-0.98, Math.min(0.98, (ra - rb) / d));
  const cos = Math.sqrt(Math.max(0, 1 - sin * sin));
  const angle = Math.atan2(uy, ux);
  const offset = Math.acos(sin);
  const p1x = ax + ra * (ux * sin - uy * cos);
  const p1y = ay + ra * (uy * sin + ux * cos);
  const p2x = bx + rb * (ux * sin - uy * cos);
  const p2y = by + rb * (uy * sin + ux * cos);
  const p3x = bx + rb * (ux * sin + uy * cos);
  const p3y = by + rb * (uy * sin - ux * cos);
  const p4x = ax + ra * (ux * sin + uy * cos);
  const p4y = ay + ra * (uy * sin - ux * cos);

  ctx.moveTo(p1x, p1y);
  ctx.lineTo(p2x, p2y);
  ctx.arc(bx, by, Math.max(0.5, rb), angle + offset, angle - offset, true);
  ctx.lineTo(p3x, p3y);
  ctx.lineTo(p4x, p4y);
  ctx.arc(ax, ay, Math.max(0.5, ra), angle - offset, angle + offset, true);
  ctx.closePath();
}

function render2dAvatar(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  avatar: number,
  sim: number,
  joy: number,
  eyeOpen: number,
  cam: number[],
  R: number[],
  Uv: number[],
  F: number[],
  hands: Hand[],
): void {
  const pal = PALETTES_2D[avatar] ?? PALETTES_2D[1]!;
  const minDim = Math.min(width, height);

  const project = (pt: readonly number[]): ProjectedPoint => {
    const d = vSub(pt, cam);
    const rx = d[0] * R[0]! + d[1] * R[1]! + d[2] * R[2]!;
    const ry = d[0] * Uv[0]! + d[1] * Uv[1]! + d[2] * Uv[2]!;
    const rz = Math.max(8, d[0] * F[0]! + d[1] * F[1]! + d[2] * F[2]!);
    const factor = (1.6 * minDim) / rz;
    return {
      x: width * 0.5 + rx * factor,
      y: height * 0.5 - ry * factor,
      z: rz,
      s: factor,
    };
  };

  const fp = (dx: number, dy: number): ProjectedPoint =>
    project(vAdd(FACE_ORIGIN, vAdd(vMul(R, dx), vMul(Uv, dy))));

  // Background
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, pal.bgTop);
  bg.addColorStop(1, pal.bgBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  const headCenter = fp(0, 1.5);
  const s = headCenter.s;

  // Aura / halo
  const auraGrad = ctx.createRadialGradient(
    headCenter.x,
    headCenter.y,
    s * 2,
    headCenter.x,
    headCenter.y,
    s * 22,
  );
  auraGrad.addColorStop(0, pal.aura);
  auraGrad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = auraGrad;
  ctx.beginPath();
  ctx.arc(headCenter.x, headCenter.y, s * 22, 0, Math.PI * 2);
  ctx.fill();

  if (avatar === 0) {
    const halo = fp(0, 2);
    ctx.fillStyle = "rgba(237, 130, 110, 0.72)";
    ctx.beginPath();
    ctx.arc(halo.x, halo.y, halo.s * 13.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Torso & shoulders
  const shL = fp(-17, -36);
  const shTL = fp(-11, -17);
  const nkL = fp(-2.8, -12.5);
  const nkR = fp(2.8, -12.5);
  const shTR = fp(11, -17);
  const shR = fp(17, -36);

  const bodyGrad = ctx.createLinearGradient(shL.x, nkL.y, shR.x, shR.y);
  bodyGrad.addColorStop(0, pal.clothDark);
  bodyGrad.addColorStop(0.55, pal.clothLight);
  bodyGrad.addColorStop(1, pal.clothLight);
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(shL.x, shL.y);
  ctx.quadraticCurveTo(shTL.x, shTL.y, nkL.x, nkL.y);
  ctx.lineTo(nkR.x, nkR.y);
  ctx.quadraticCurveTo(shTR.x, shTR.y, shR.x, shR.y);
  ctx.closePath();
  ctx.fill();

  // Collar / Hijab drape detail
  const colMid = fp(0, -18);
  ctx.strokeStyle = pal.collar;
  ctx.lineWidth = Math.max(1.5, s * 0.9);
  ctx.beginPath();
  ctx.moveTo(nkL.x, nkL.y);
  ctx.lineTo(colMid.x, colMid.y);
  ctx.lineTo(nkR.x, nkR.y);
  ctx.stroke();

  // Neck
  const nkTopL = fp(-2.4, -7);
  const nkTopR = fp(2.4, -7);
  const neckGrad = ctx.createLinearGradient(nkTopL.x, nkTopL.y, nkTopR.x, nkL.y);
  neckGrad.addColorStop(0, pal.skinShadow);
  neckGrad.addColorStop(0.5, pal.skinMid);
  neckGrad.addColorStop(1, pal.skinLight);
  ctx.fillStyle = neckGrad;
  ctx.beginPath();
  ctx.moveTo(nkTopL.x, nkTopL.y);
  ctx.lineTo(nkTopR.x, nkTopR.y);
  ctx.lineTo(nkR.x, nkR.y);
  ctx.quadraticCurveTo(fp(0, -14.5).x, fp(0, -14.5).y, nkL.x, nkL.y);
  ctx.closePath();
  ctx.fill();

  // Back hair / bun / hijab dome
  if (avatar === 1) {
    const bun = fp(0.3, 13.5);
    ctx.fillStyle = pal.hair;
    ctx.beginPath();
    ctx.arc(bun.x, bun.y, bun.s * 3.8, 0, Math.PI * 2);
    ctx.fill();
    const pinA = fp(-3.6, 15.6);
    const pinB = fp(4.6, 12.2);
    ctx.strokeStyle = pal.accent ?? "#e6ebf5";
    ctx.lineWidth = Math.max(1.5, s * 0.35);
    ctx.beginPath();
    ctx.moveTo(pinA.x, pinA.y);
    ctx.lineTo(pinB.x, pinB.y);
    ctx.stroke();
  } else if (avatar === 2) {
    const hjTop = fp(0, 2);
    ctx.fillStyle = pal.hair;
    ctx.beginPath();
    ctx.ellipse(hjTop.x, hjTop.y, hjTop.s * 8.8, hjTop.s * 11.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ears
  for (const sx of [-1, 1]) {
    const ear = fp(sx * 7.1, 0.5);
    ctx.fillStyle = sx < 0 ? pal.skinMid : pal.skinLight;
    ctx.beginPath();
    ctx.ellipse(ear.x, ear.y, ear.s * 0.9, ear.s * 1.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Face oval
  const headTop = fp(0, 11.4);
  const headL = fp(-7.3, 1.5);
  const headR = fp(7.3, 1.5);
  const chin = fp(0, -9.5);
  const faceGrad = ctx.createLinearGradient(headL.x, headTop.y, headR.x, chin.y);
  faceGrad.addColorStop(0, pal.skinLight);
  faceGrad.addColorStop(0.7, pal.skinLight);
  faceGrad.addColorStop(1, pal.skinMid);
  ctx.fillStyle = faceGrad;
  ctx.beginPath();
  ctx.moveTo(headTop.x, headTop.y);
  ctx.bezierCurveTo(
    fp(6.8, 11.4).x,
    fp(6.8, 11.4).y,
    headR.x,
    fp(7.3, -4.5).y,
    chin.x,
    chin.y,
  );
  ctx.bezierCurveTo(
    headL.x,
    fp(-7.3, -4.5).y,
    fp(-6.8, 11.4).x,
    fp(-6.8, 11.4).y,
    headTop.x,
    headTop.y,
  );
  ctx.closePath();
  ctx.fill();

  // Hair cap (avatars 0 & 1) or hijab forehead wrap (avatar 2)
  if (avatar !== 2) {
    ctx.fillStyle = pal.hair;
    ctx.beginPath();
    ctx.ellipse(fp(0, 6.2).x, fp(0, 6.2).y, s * 7.1, s * 5.2, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    if (avatar === 0 && pal.accent) {
      const gem = fp(0, 5.4);
      ctx.fillStyle = "#e04f5f";
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = Math.max(1, s * 0.25);
      ctx.beginPath();
      ctx.ellipse(gem.x, gem.y, s * 0.55, s * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else {
    ctx.strokeStyle = pal.accent ?? pal.collar;
    ctx.lineWidth = Math.max(1.5, s * 0.55);
    ctx.beginPath();
    ctx.arc(fp(0, 0.2).x, fp(0, 0.2).y, s * 6.4, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
  }

  // Cheeks
  for (const sx of [-1, 1]) {
    const ck = fp(sx * 3.5, -1.6);
    ctx.save();
    ctx.globalAlpha = 0.7 + 0.3 * joy;
    ctx.fillStyle = pal.blush;
    ctx.beginPath();
    ctx.ellipse(ck.x, ck.y, s * 1.5, s * 0.95, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Eyes & brows (driven by eyeOpen + joy)
  for (const sx of [-1, 1]) {
    const ec = fp(sx * 2.9, 1.2);
    const brow = fp(sx * 2.9, 3.6 + 0.35 * joy);
    ctx.strokeStyle = pal.hair;
    ctx.lineWidth = Math.max(1.2, s * 0.32);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(brow.x - s * 1.4, brow.y + s * 0.2);
    ctx.quadraticCurveTo(brow.x, brow.y - s * 0.35, brow.x + s * 1.4, brow.y + s * 0.2);
    ctx.stroke();

    if (eyeOpen < 0.22 || avatar === 1) {
      // Closed / blinking serene arc
      ctx.strokeStyle = pal.eye;
      ctx.lineWidth = Math.max(1.3, s * 0.3);
      ctx.beginPath();
      ctx.moveTo(ec.x - s * 1.25, ec.y);
      ctx.quadraticCurveTo(ec.x, ec.y + s * (avatar === 1 ? 0.35 : 0.2), ec.x + s * 1.25, ec.y);
      ctx.stroke();
    } else {
      const openH = Math.max(0.25, eyeOpen) * s * 0.72;
      ctx.fillStyle = "#f7f3f3";
      ctx.beginPath();
      ctx.ellipse(ec.x, ec.y, s * 1.2, openH, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = pal.eye;
      ctx.beginPath();
      ctx.arc(ec.x, ec.y, Math.min(openH * 0.85, s * 0.55), 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(ec.x - s * 0.18, ec.y - s * 0.18, s * 0.16, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = pal.eye;
      ctx.lineWidth = Math.max(1.1, s * 0.24);
      ctx.beginPath();
      ctx.moveTo(ec.x - s * 1.35, ec.y);
      ctx.quadraticCurveTo(ec.x, ec.y - openH * 1.15, ec.x + s * 1.35, ec.y);
      ctx.stroke();
    }
  }

  // Nose
  const nose = fp(0, -2.8);
  ctx.strokeStyle = pal.skinShadow;
  ctx.lineWidth = Math.max(1, s * 0.2);
  ctx.beginPath();
  ctx.moveTo(nose.x - s * 0.45, nose.y - s * 0.15);
  ctx.quadraticCurveTo(nose.x, nose.y + s * 0.35, nose.x + s * 0.45, nose.y - s * 0.15);
  ctx.stroke();

  // Mouth / smile driven by tl.joyAt(clock)
  const mouth = fp(0, -5.4);
  const mouthW = s * (1.5 + 0.35 * joy);
  const smileLift = s * (0.18 + 0.75 * joy);
  ctx.fillStyle = pal.lip;
  ctx.beginPath();
  ctx.moveTo(mouth.x - mouthW, mouth.y - smileLift * 0.5);
  ctx.quadraticCurveTo(mouth.x, mouth.y - s * 0.55, mouth.x + mouthW, mouth.y - smileLift * 0.5);
  ctx.quadraticCurveTo(mouth.x, mouth.y + s * (0.75 + 0.3 * joy), mouth.x - mouthW, mouth.y - smileLift * 0.5);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = "rgba(60, 20, 28, 0.45)";
  ctx.lineWidth = Math.max(1, s * 0.18);
  ctx.beginPath();
  ctx.moveTo(mouth.x - mouthW, mouth.y - smileLift * 0.5);
  ctx.quadraticCurveTo(mouth.x, mouth.y + s * (0.2 + 0.25 * joy), mouth.x + mouthW, mouth.y - smileLift * 0.5);
  ctx.stroke();

  // Subtle idle breathing pulse check uses sim so parameter stays active
  const _breathOffset = Math.sin(sim * 1.5) * 0.001;
  void _breathOffset;

  // Sort hands far-to-near by palm depth
  const orderedHands = hands
    .map((hand, idx) => {
      const palmWorld = hand.palm ?? vAdd(hand.pos, vMul(hand.Y, 4.6));
      const palmProj = project(palmWorld);
      return { hand, idx, depth: palmProj.z };
    })
    .sort((a, b) => b.depth - a.depth);

  for (const { hand, idx } of orderedHands) {
    const mirror = idx === 0 ? 1 : -1;

    // 1. Forearm (tapered capsule fading toward sleeve)
    const wr = hand.arm[0];
    const armDir = vNorm(vSub(hand.arm[2], wr));
    const armEnd = vAdd(wr, vMul(armDir, 22));
    const pWr = project(wr);
    const pEl = project(armEnd);
    const armGrad = ctx.createLinearGradient(pWr.x, pWr.y, pEl.x, pEl.y);
    armGrad.addColorStop(0, pal.handBase);
    armGrad.addColorStop(0.55, pal.handBase);
    armGrad.addColorStop(1, pal.sleeve);
    ctx.fillStyle = armGrad;
    drawTaperedCapsule(ctx, pWr.x, pWr.y, hand.arm[1] * pWr.s, pEl.x, pEl.y, 2.75 * pEl.s);
    ctx.fill();

    // 2. Articulated palm hull
    const heelThumb = vAdd(hand.pos, vAdd(vMul(hand.X, -1.7 * mirror), vMul(hand.Y, 0.8)));
    const heelPinky = vAdd(hand.pos, vAdd(vMul(hand.X, 2.3 * mirror), vMul(hand.Y, 0.8)));
    const palmPoints = [
      heelThumb,
      hand.segs[0]![0],
      hand.segs[3]![0],
      hand.segs[6]![0],
      hand.segs[9]![0],
      hand.segs[12]![0],
      heelPinky,
    ].map(project);

    const wristProj = project(hand.pos);
    const palmCenterProj = project(hand.palm ?? vAdd(hand.pos, vMul(hand.Y, 4.6)));
    const palmGrad = ctx.createLinearGradient(
      wristProj.x,
      wristProj.y,
      palmCenterProj.x,
      palmCenterProj.y,
    );
    palmGrad.addColorStop(0, pal.handBase);
    palmGrad.addColorStop(1, pal.handTip);

    ctx.fillStyle = palmGrad;
    ctx.strokeStyle = pal.handStroke;
    ctx.lineWidth = Math.max(1, palmCenterProj.s * 0.25);
    ctx.lineJoin = "round";
    ctx.beginPath();
    palmPoints.forEach((pt, i) => {
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 3. Finger phalanx capsules sorted far-to-near
    const segItems = hand.segs
      .map(([a, b, ra, rb]) => {
        const pa = project(a);
        const pb = project(b);
        return { pa, pb, ra, rb, depth: (pa.z + pb.z) * 0.5 };
      })
      .sort((a, b) => b.depth - a.depth);

    for (const seg of segItems) {
      const segGrad = ctx.createLinearGradient(seg.pa.x, seg.pa.y, seg.pb.x, seg.pb.y);
      segGrad.addColorStop(0, pal.handBase);
      segGrad.addColorStop(1, pal.handTip);
      ctx.fillStyle = segGrad;
      ctx.strokeStyle = pal.handStroke;
      ctx.lineWidth = Math.max(0.8, seg.pa.s * 0.2);
      drawTaperedCapsule(
        ctx,
        seg.pa.x,
        seg.pa.y,
        seg.ra * seg.pa.s,
        seg.pb.x,
        seg.pb.y,
        seg.rb * seg.pb.s,
      );
      ctx.fill();
      ctx.stroke();
    }
  }
}

const noop = (): void => undefined;

const noopPlayer: AvatarPlayer = {
  load: noop,
  tick: noop,
  setSpeed: noop,
  play: noop,
  pause: noop,
  playSign: noop,
  destroy: noop,
};

/** Mounts a procedural WebGL2 (or animated 2D canvas fallback) signing avatar player inside `container`. */
export function createAvatarPlayer(container: HTMLElement, opts: AvatarPlayerOptions = {}): AvatarPlayer {
  const avatar = avatarIndex(opts.avatar);
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "display:block;width:100%;height:100%";
  container.append(canvas);
  const label = opts.showGloss ? document.createElement("div") : null;
  if (label) {
    label.style.cssText =
      "position:absolute;left:50%;bottom:10px;transform:translateX(-50%);padding:2px 10px;border-radius:999px;background:rgba(15,23,42,0.72);color:#f8fafc;text-align:center;font:600 12px/1.4 system-ui,sans-serif;letter-spacing:.08em;pointer-events:none;white-space:nowrap";
    container.append(label);
  }

  const gl = opts.renderMode === "2d" ? null : canvas.getContext("webgl2", { antialias: true, alpha: false });
  const ctx2d = gl ? null : canvas.getContext("2d");
  const fail = (msg: string) => {
    canvas.remove();
    label?.remove();
    const p = document.createElement("p");
    p.textContent = msg;
    p.style.cssText = "margin:auto;padding:24px;text-align:center;font:14px/1.4 system-ui,sans-serif";
    container.append(p);
    return { ...noopPlayer, destroy: () => p.remove() };
  };
  if (!gl && !ctx2d) {
    return fail("This browser can't show the signing avatar (WebGL2 and 2D canvas are off or unsupported).");
  }

  let prog: WebGLProgram | null = null;
  let U: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null> | null = null;
  if (gl) {
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader error");
      return s;
    };
    prog = gl.createProgram();
    try {
      gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS));
      gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog);
    } catch (e) {
      console.error(e);
      return fail("The signing avatar couldn't start on this device.");
    }
    gl.useProgram(prog);
    U = Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(prog!, n)])) as Record<
      (typeof UNIFORMS)[number],
      WebGLUniformLocation | null
    >;
  }

  // ---- springs (engine's 2nd-order, near-critically damped; fingers trail the wrist slightly via DELAY)
  const Y = new Float32Array(N);
  const V = new Float32Array(N);
  const XP = new Float32Array(N);
  const DELAY = new Float32Array(N);
  const K: { k1: number; k2: number; k3: number }[] = [];
  for (let i = 0; i < N; i++) {
    const j = i % HN;
    let c = coef(2.6, 0.95, 0);
    let d = 0;
    if ((j >= 3 && j < 9) || j >= 30) c = coef(2.4, 0.95, 0);
    if (j >= 9 && j < 25) {
      c = coef(4.2, 1, 0);
      d = 0.022 * Math.floor((j - 9) / 4);
    }
    if (j >= 25 && j < 30) {
      c = coef(4.0, 1, 0);
      d = 0.01;
    }
    K.push(c);
    DELAY[i] = d + (i >= HN ? 0.03 : 0);
  }
  // one target pose per distinct delay, recomputed each substep
  const delays = [...new Set(DELAY)];
  const delayIdx = Array.from(DELAY, (d) => delays.indexOf(d));
  const targets: Pose[] = delays.map(() => new Array<number>(N).fill(0));
  const fillTargets = (tl: Timeline, t: number) => {
    delays.forEach((d, k) => tl.poseAt(t - d, targets[k]!));
  };

  let timeline = buildTimeline([]);
  let preview: { tl: Timeline; t: number } | null = null;
  let mediaT = 0;
  let lastTick: number | undefined;
  let prevClock = 0;
  let snap = true;
  let playing = true;
  let life = 1; // idle sway + camera drift; fades out while paused so the hands hold still
  let rate = 1;
  let sim = 0;
  let scale = 1;
  let visible = true;
  let destroyed = false;
  let shownGloss: string | undefined;

  const getDpr = () =>
    typeof window !== "undefined" ? Math.min(Math.max(window.devicePixelRatio || 1, 1), 2) : 1;

  const resize = () => {
    const dpr = getDpr();
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr * scale));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr * scale));
    gl?.viewport(0, 0, canvas.width, canvas.height);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  const io = new IntersectionObserver((es) => {
    visible = es.some((e) => e.isIntersecting);
  });
  io.observe(container);
  resize();

  const segBuf = new Float32Array(240);
  const bndBuf = new Float32Array(48);
  const hrBuf = new Float32Array(18);
  const hpBuf = new Float32Array(6);
  const tlBuf = new Float32Array(6);
  const armBuf = new Float32Array(16);
  let last = performance.now();
  let ema = 16;
  let frames = 0;
  let raf = requestAnimationFrame(frame);

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (!visible || document.hidden || dt <= 0) return;
    // adapt render scale gently while keeping edges sharp
    ema = ema * 0.95 + dt * 1000 * 0.05;
    if (++frames % 90 === 0) {
      const s = ema > 28 ? scale * 0.9 : ema < 14 && scale < 1 ? scale * 1.05 : scale;
      if (s !== scale) {
        scale = Math.max(0.78, Math.min(1, s));
        resize();
      }
    }

    if (preview) {
      preview.t += dt * rate;
      if (preview.t > preview.tl.end + 0.4) preview = null;
    }
    const tl = preview ? preview.tl : timeline;
    const clock = preview ? preview.t : mediaT;
    if (snap) {
      fillTargets(tl, clock);
      for (let i = 0; i < N; i++) {
        Y[i] = XP[i] = targets[delayIdx[i]!]![i]!;
        V[i] = 0;
      }
      prevClock = clock;
      snap = false;
    }
    const ns = Math.ceil(dt / (1 / 240));
    for (let k = 0; k < ns; k++) {
      const h = dt / ns;
      sim += h;
      fillTargets(tl, prevClock + ((clock - prevClock) * (k + 1)) / ns);
      for (let i = 0; i < N; i++) {
        const x = targets[delayIdx[i]!]![i]!;
        const xd = (x - XP[i]!) / h;
        XP[i] = x;
        const { k1, k2, k3 } = K[i]!;
        const k2s = Math.max(k2, (h * h) / 2 + (h * k1) / 2, h * k1);
        Y[i]! += h * V[i]!;
        V[i]! += (h * (x + k3 * xd - Y[i]! - k1 * V[i]!)) / k2s;
      }
    }
    prevClock = clock;
    life += ((playing || preview ? 1 : 0) - life) * Math.min(1, dt * 3);

    const P = Array.from(Y);
    for (let hi = 0; hi < 2; hi++) {
      const o = hi * HN;
      P[o]! += life * 0.12 * Math.sin(sim * 1.1);
      P[o + 1]! += life * 0.16 * Math.sin(sim * 0.8 + 1);
      P[o + 2]! += life * 0.1 * Math.sin(sim * 0.6);
    }
    const yaw = CAM.yaw + life * 0.03 * Math.sin(sim * 0.37);
    const pitch = CAM.pitch + life * 0.015 * Math.sin(sim * 0.5);
    const cam = add(CAM.tgt, [
      CAM.dist * Math.sin(yaw) * Math.cos(pitch),
      CAM.dist * Math.sin(pitch),
      CAM.dist * Math.cos(yaw) * Math.cos(pitch),
    ]);
    const F = norm(sub(CAM.tgt, cam));
    const R = norm(cross(F, [0, 1, 0]));
    const Uv = cross(R, F);

    const H = [buildHand(P.slice(0, HN), 1), buildHand(P.slice(HN), -1)].map(bound) as Hand[];
    const blink = (sim % 3.7) / 0.13;
    const eyeOpen = blink >= 1 ? 1 : Math.abs(blink * 2 - 1);
    const joy = tl.joyAt(clock);

    if (gl && U) {
      H.forEach((h, hi) => {
        h.segs.forEach(([a, b, ra, rb], s) => segBuf.set([...a, ra, ...b, rb], (hi * 15 + s) * 8));
        h.bounds.forEach(([c, r], b) => bndBuf.set([...c, r], (hi * 6 + b) * 4));
        hrBuf.set([...h.X, ...h.Y, ...h.Z], hi * 9);
        hpBuf.set(h.pos, hi * 3);
        tlBuf.set(h.TL, hi * 3);
        armBuf.set([...h.arm[0], h.arm[1], ...h.arm[2], h.arm[3]], hi * 8);
      });

      gl.uniform2f(U.uRes, canvas.width, canvas.height);
      gl.uniform1f(U.uTime, sim);
      gl.uniform1f(U.uAv, avatar);
      gl.uniform3fv(U.uFace, FACE as Float32List);
      gl.uniform3fv(U.uExpr, [joy, eyeOpen, 0]);
      gl.uniform3fv(U.uCam, cam);
      gl.uniform3fv(U.uCR, R);
      gl.uniform3fv(U.uCU, Uv);
      gl.uniform3fv(U.uCF, F);
      gl.uniform4fv(U.uSeg, segBuf);
      gl.uniform4fv(U.uBnd, bndBuf);
      gl.uniformMatrix3fv(U.uHR, false, hrBuf);
      gl.uniform3fv(U.uHP, hpBuf);
      gl.uniform4fv(U.uArm, armBuf);
      gl.uniform3fv(U.uTL, tlBuf);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else if (ctx2d) {
      render2dAvatar(
        ctx2d,
        canvas.width,
        canvas.height,
        avatar,
        sim,
        joy,
        eyeOpen,
        toVec3(cam),
        toVec3(R),
        toVec3(Uv),
        toVec3(F),
        H,
      );
    }

    if (label) {
      const g = tl.glossAt(clock);
      if (g !== shownGloss) {
        shownGloss = g;
        label.textContent = g ?? "";
      }
      label.style.opacity = shownGloss ? "1" : "0";
    }
  }

  return {
    load(signs) {
      if (destroyed) return;
      timeline = buildTimeline(signs);
    },
    tick(t) {
      if (destroyed || !Number.isFinite(t)) return;
      if (preview) {
        preview = null;
        snap = true;
      }
      if (lastTick === undefined || t < lastTick - 0.05 || t - lastTick > SEEK_JUMP) snap = true;
      lastTick = mediaT = t;
    },
    setSpeed(r) {
      if (r > 0 && Number.isFinite(r)) rate = r;
    },
    play() {
      playing = true;
    },
    pause() {
      playing = false;
    },
    playSign(gloss) {
      if (destroyed) return;
      const d = Math.max(0.4, naturalDuration(gloss));
      const tl = buildTimeline([{ gloss, start: 0.2, duration: d }]);
      preview = { tl, t: 0 };
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      if (gl && prog) {
        gl.deleteProgram(prog);
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      }
      canvas.remove();
      label?.remove();
    },
  };
}
