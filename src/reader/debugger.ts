// Real-time visual hand-finger and head/shoulder body-cue debugger overlay for Sign-to-Text.
import { BODY_CUE_LABELS, type BodyCue, type BodyLandmarks, type Point2 } from "../core/cues";
import type { LanguageId } from "../languages";
import {
  FINGER_CHAINS,
  FINGER_COLORS,
  FINGER_LABELS_ES,
  FINGER_ORDER,
  HAND_CONNECTIONS,
  type FacingDir,
  type FingerPosture,
  type Point3,
  type ThumbZone,
} from "./features";
import type { RecognitionResult } from "./recognize";

const POSTURE_ES: Record<FingerPosture, string> = {
  extended: "Extendido",
  curved: "Curvado",
  bent: "Doblado",
  curled: "Cerrado",
};

const FACING_ES: Record<FacingDir, string> = {
  front: "Frente",
  self: "Hacia ti",
  side: "De lado",
  up: "Arriba",
  down: "Abajo",
};

const THUMB_ZONE_ES: Record<ThumbZone, string> = {
  out: "Afuera",
  side: "Al costado",
  "index-tip": "Punta índice",
  "middle-tip": "Punta medio",
  "ring-tip": "Punta anular",
  "pinky-tip": "Punta meñique",
  "between-index-middle": "Entre índice/medio",
  "across-palm": "Sobre palma",
  "over-fist": "Sobre puño",
};

export type DebugFrame = {
  /** Normalized 0..1 image-space 21 landmarks for drawing on the overlay canvas. */
  rawLandmarks?: readonly Point3[];
  other?: readonly Point3[];
  /** Aspect-scaled upper-body landmarks (shoulders + head) from PoseLandmarker. */
  body?: BodyLandmarks;
  /** Video height / width ratio used to unscale body y-coordinates back into 0..1 image space. */
  bodyAspect?: number;
  bodyCue?: BodyCue;
  result: RecognitionResult;
  reportedLeft?: boolean;
  mirror: boolean;
  showLabels: boolean;
  trail?: readonly Point3[];
  inferenceMs?: number;
};

function drawBodyCues(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  body: BodyLandmarks,
  aspect: number,
  mirror: boolean,
  activeCue?: BodyCue,
) {
  const toXY = (p: Point2): [number, number] => [(mirror ? 1 - p.x : p.x) * w, (p.y / aspect) * h];
  const line = (a: Point2, b: Point2) => {
    const [x0, y0] = toXY(a);
    const [x1, y1] = toXY(b);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  };

  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
  ctx.lineWidth = 2;
  line(body.leftShoulder, body.rightShoulder);
  line(body.chest, body.midShoulder);
  line(body.midShoulder, body.neck);
  line(body.neck, body.chin);
  line(body.chin, body.mouth);
  line(body.mouth, body.nose);
  line(body.nose, body.forehead);
  line(body.leftEar, body.leftEye);
  line(body.rightEar, body.rightEye);

  const leftTemple: Point2 = {
    x: (body.leftEye.x + body.leftEar.x) * 0.5,
    y: (body.forehead.y + body.leftEye.y) * 0.5,
  };
  const rightTemple: Point2 = {
    x: (body.rightEye.x + body.rightEar.x) * 0.5,
    y: (body.forehead.y + body.rightEye.y) * 0.5,
  };
  const leftCheek: Point2 = {
    x: (body.leftEye.x + body.leftEar.x) * 0.5,
    y: (body.nose.y + body.mouth.y) * 0.5,
  };
  const rightCheek: Point2 = {
    x: (body.rightEye.x + body.rightEar.x) * 0.5,
    y: (body.nose.y + body.mouth.y) * 0.5,
  };

  const cues: readonly [BodyCue, Point2][] = [
    ["forehead", body.forehead],
    ["temple", leftTemple],
    ["temple", rightTemple],
    ["eye", body.leftEye],
    ["eye", body.rightEye],
    ["ear", body.leftEar],
    ["ear", body.rightEar],
    ["nose", body.nose],
    ["cheek", leftCheek],
    ["cheek", rightCheek],
    ["mouth", body.mouth],
    ["chin", body.chin],
    ["neck", body.neck],
    ["shoulder", body.leftShoulder],
    ["shoulder", body.rightShoulder],
    ["chest", body.chest],
  ];

  for (const [cue, pt] of cues) {
    const [x, y] = toXY(pt);
    const active = activeCue === cue;
    ctx.beginPath();
    ctx.arc(x, y, active ? 7.5 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle = active ? "rgba(245, 158, 11, 0.9)" : "rgba(56, 189, 248, 0.72)";
    ctx.fill();
    if (active) {
      ctx.beginPath();
      ctx.arc(x, y, 12, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(245, 158, 11, 0.85)";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Draws the color-coded 21-landmark hand skeleton, head/shoulder cues, posture rings, and motion trail. */
export function drawHandOverlay(canvas: HTMLCanvasElement, frame: DebugFrame) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  if (frame.body && (frame.showLabels || (frame.bodyCue && frame.bodyCue !== "space"))) {
    drawBodyCues(ctx, w, h, frame.body, frame.bodyAspect ?? h / w, frame.mirror, frame.bodyCue);
  }

  const pts = frame.rawLandmarks;
  if (!pts || pts.length !== 21) return;

  const toXY = (p: Point3): [number, number] => [(frame.mirror ? 1 - p.x : p.x) * w, p.y * h];

  // Motion trail (for J, Z, Ñ, K)
  if (frame.trail && frame.trail.length > 1) {
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (let i = 1; i < frame.trail.length; i++) {
      const alpha = i / frame.trail.length;
      const [x0, y0] = toXY(frame.trail[i - 1]!);
      const [x1, y1] = toXY(frame.trail[i]!);
      ctx.strokeStyle = `rgba(245, 158, 11, ${0.18 + alpha * 0.72})`;
      ctx.lineWidth = 2 + alpha * 4;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.save();
  ctx.lineCap = "round";
  for (const hand of [pts, frame.other]) {
    if (hand?.length !== 21) continue;
    for (const [a, b, group] of HAND_CONNECTIONS) {
      const [x0, y0] = toXY(hand[a]!);
      const [x1, y1] = toXY(hand[b]!);
      ctx.strokeStyle = group === "palm" ? "rgba(148, 163, 184, 0.8)" : FINGER_COLORS[group];
      ctx.lineWidth = group === "palm" ? 2.2 : 3.2;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
  }

  // Highlight active thumb contact link when thumb is touching or crossing a finger
  const analysis = frame.result.analysis;
  if (analysis && analysis.thumbContact.distance < 0.45) {
    const [tx, ty] = toXY(pts[4]!);
    const [cx, cy] = toXY(pts[analysis.thumbContact.nearestJoint]!);
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(cx, cy);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Joint dots + fingertip posture rings
  const fingerByJoint = new Map<number, (typeof FINGER_ORDER)[number]>();
  for (const name of FINGER_ORDER) {
    for (const idx of FINGER_CHAINS[name]) fingerByJoint.set(idx, name);
  }
  const tipSet = new Set([4, 8, 12, 16, 20]);

  for (let i = 0; i < 21; i++) {
    const [x, y] = toXY(pts[i]!);
    const fname = fingerByJoint.get(i);
    const color = fname ? FINGER_COLORS[fname] : "#e2e8f0";
    const isTip = tipSet.has(i);
    const fState = fname ? analysis?.fingers[fname] : undefined;

    if (isTip && fState) {
      ctx.beginPath();
      ctx.arc(x, y, fState.state === "extended" ? 9 : 7, 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.2;
      if (fState.state === "curved" || fState.state === "bent") ctx.setLineDash([3, 2]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.beginPath();
    ctx.arc(x, y, isTip ? 4.5 : 3.2, 0, Math.PI * 2);
    ctx.fillStyle = isTip && fState?.state === "curled" ? "#0b0f17" : color;
    ctx.fill();
    ctx.strokeStyle = "#0b0f17";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    if (frame.showLabels) {
      ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillStyle = "#f8fafc";
      ctx.strokeStyle = "rgba(11, 15, 23, 0.85)";
      ctx.lineWidth = 2.5;
      const tag = String(i);
      ctx.strokeText(tag, x + 6, y - 4);
      ctx.fillText(tag, x + 6, y - 4);
    }
  }
  ctx.restore();
}

/** Updates the structured Hand-Finger Debugger DOM panel without innerHTML on untrusted text. */
export function renderDebuggerPanel(panel: HTMLElement, frame: DebugFrame, lang: LanguageId = "lsm") {
  const fingersEl = panel.querySelector<HTMLElement>("[data-debug-fingers]");
  const metaEl = panel.querySelector<HTMLElement>("[data-debug-meta]");
  const candsEl = panel.querySelector<HTMLElement>("[data-debug-candidates]");
  const { analysis, candidates, label, usedLeft } = frame.result;

  if (fingersEl) {
    fingersEl.replaceChildren();
    if (!analysis) {
      const empty = document.createElement("p");
      empty.className = "dbg-empty";
      empty.textContent = "Muestra una mano o elige una seña de prueba para ver el mapa de dedos.";
      fingersEl.appendChild(empty);
    } else {
      for (const name of FINGER_ORDER) {
        const f = analysis.fingers[name];
        const row = document.createElement("div");
        row.className = "dbg-finger";

        const head = document.createElement("span");
        head.className = "dbg-fname";
        const dot = document.createElement("i");
        dot.className = "dbg-dot";
        dot.style.background = FINGER_COLORS[name];
        head.append(dot, document.createTextNode(FINGER_LABELS_ES[name]));

        const badge = document.createElement("span");
        badge.className = `dbg-state dbg-state-${f.state}`;
        badge.textContent = POSTURE_ES[f.state];

        const barWrap = document.createElement("span");
        barWrap.className = "dbg-bar";
        const barFill = document.createElement("span");
        barFill.style.width = `${Math.round(f.extension * 100)}%`;
        barFill.style.background = FINGER_COLORS[name];
        barWrap.appendChild(barFill);

        const metrics = document.createElement("span");
        metrics.className = "dbg-metrics";
        const angles =
          name === "thumb" ? `${f.angles.mcp}°/${f.angles.pip}°` : `${f.angles.mcp}°/${f.angles.pip}°/${f.angles.dip}°`;
        const thumbDist = name === "thumb" ? "—" : `dP ${f.tipToThumb.toFixed(2)}`;
        metrics.textContent = `${angles} · ${thumbDist}`;

        row.append(head, badge, barWrap, metrics);
        fingersEl.appendChild(row);
      }
    }
  }

  if (metaEl) {
    metaEl.replaceChildren();
    if (analysis) {
      const items: [string, string][] = [
        ["Palma", FACING_ES[analysis.orientation.palmFacing]],
        ["Dirección", FACING_ES[analysis.orientation.pointingDir]],
        ["Pulgar", `${THUMB_ZONE_ES[analysis.thumbContact.zone]} (${analysis.thumbContact.nearestName})`],
        ["Mano", usedLeft ? "Izquierda" : "Derecha"],
        [
          "Cruce Í-M",
          analysis.spreads.indexCrossMiddle < 0 ? "Cruzados" : analysis.spreads.indexCrossMiddle.toFixed(2),
        ],
      ];
      if (frame.bodyCue) items.push(["Zona", BODY_CUE_LABELS[lang][frame.bodyCue]]);
      if (frame.inferenceMs !== undefined) items.push(["Inferencia", `${frame.inferenceMs.toFixed(1)} ms`]);
      for (const [k, v] of items) {
        const chip = document.createElement("span");
        chip.className = "dbg-chip";
        const b = document.createElement("strong");
        b.textContent = k;
        chip.append(b, document.createTextNode(": "), document.createTextNode(v));
        metaEl.appendChild(chip);
      }
    }
  }

  if (candsEl) {
    candsEl.replaceChildren();
    for (const c of candidates) {
      const row = document.createElement("div");
      row.className = c.label === label ? "dbg-cand dbg-cand-win" : "dbg-cand";
      const lbl = document.createElement("strong");
      lbl.textContent = c.label;
      const bar = document.createElement("span");
      bar.className = "dbg-bar";
      const fill = document.createElement("span");
      fill.style.width = `${c.confidence}%`;
      bar.appendChild(fill);
      const val = document.createElement("span");
      val.className = "dbg-metrics";
      val.textContent = `${c.confidence}% (d=${c.distance} · p=${c.poseDistance} · b=${c.bioDistance})`;
      row.append(lbl, bar, val);
      candsEl.appendChild(row);
    }
  }
}
