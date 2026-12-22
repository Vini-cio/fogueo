// Person detection on the phone itself with MediaPipe Pose Landmarker.
// Nothing leaves the device: the model runs in WebAssembly/WebGL in the browser.

const VER = '0.10.35';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

export async function createDetector() {
  const vision = await import(`${CDN}/vision_bundle.mjs`);
  const fileset = await vision.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
  const opts = delegate => ({
    baseOptions: { modelAssetPath: MODEL, delegate },
    runningMode: 'VIDEO',
    numPoses: 4,
    minPoseDetectionConfidence: 0.45,
    minPosePresenceConfidence: 0.45,
    minTrackingConfidence: 0.45,
  });
  let lm;
  let delegate = 'GPU';
  try {
    lm = await vision.PoseLandmarker.createFromOptions(fileset, opts('GPU'));
  } catch (e) {
    console.warn('GPU delegate failed, using CPU', e);
    delegate = 'CPU';
    lm = await vision.PoseLandmarker.createFromOptions(fileset, opts('CPU'));
  }
  let lastTs = 0;
  return {
    delegate,
    detect(source) {
      // Timestamps must strictly increase in VIDEO mode.
      const ts = Math.max(performance.now(), lastTs + 1);
      lastTs = ts;
      const r = lm.detectForVideo(source, ts);
      return r.landmarks || [];
    },
  };
}

// ---- Hit test ------------------------------------------------------------
// Landmark ids (MediaPipe pose): 0 nose, 7/8 ears, 11/12 shoulders,
// 13/14 elbows, 15/16 wrists, 23/24 hips, 25/26 knees, 27/28 ankles.

const LIMBS = [[11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28]];
export const BONES = [[11, 12], [11, 23], [12, 24], [23, 24], ...LIMBS];

const vis = p => (p.visibility == null ? 1 : p.visibility);

function distSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function inPoly(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Geometry of one pose in pixels: head circle, torso quad, limb capsules.
export function poseShape(lm, w, h) {
  const P = i => [lm[i].x * w, lm[i].y * h];
  const [lsx, lsy] = P(11), [rsx, rsy] = P(12);
  const shoulderW = Math.hypot(lsx - rsx, lsy - rsy);
  // A person is only "real" if the upper body is reasonably seen.
  const seen = Math.max(vis(lm[0]), Math.min(vis(lm[11]), vis(lm[12])));
  if (seen < 0.5 || shoulderW < 8) return null;

  const [nx, ny] = P(0);
  const earW = Math.hypot(lm[7].x * w - lm[8].x * w, lm[7].y * h - lm[8].y * h);
  const headR = Math.max(earW * 0.8, shoulderW * 0.32);
  const hx = (nx + (lm[7].x + lm[8].x) * w / 2) / 2;
  const hy = (ny + (lm[7].y + lm[8].y) * h / 2) / 2 - headR * 0.15;

  // Torso, grown a little so the edge of the chest still counts.
  const quad = [P(11), P(12), P(24), P(23)];
  const cx = quad.reduce((s, p) => s + p[0], 0) / 4;
  const cy = quad.reduce((s, p) => s + p[1], 0) / 4;
  const torso = quad.map(([x, y]) => [cx + (x - cx) * 1.15, cy + (y - cy) * 1.08]);

  const limbW = shoulderW * 0.17;
  const limbs = LIMBS.filter(([a, b]) => Math.min(vis(lm[a]), vis(lm[b])) > 0.3)
    .map(([a, b]) => [...P(a), ...P(b)]);
  return { head: [hx, hy, headR], torso, limbs, limbW };
}

// What the crosshair at (px, py) is on: 'head' > 'body' > 'limb', or null.
export function aimAt(poses, w, h, px, py) {
  let best = null;
  const rank = { head: 3, body: 2, limb: 1 };
  poses.forEach((lm, i) => {
    const s = poseShape(lm, w, h);
    if (!s) return;
    let zone = null;
    if (Math.hypot(px - s.head[0], py - s.head[1]) <= s.head[2]) zone = 'head';
    else if (inPoly(px, py, s.torso)) zone = 'body';
    else if (s.limbs.some(l => distSeg(px, py, ...l) <= s.limbW)) zone = 'limb';
    if (zone && (!best || rank[zone] > rank[best.zone])) best = { zone, index: i };
  });
  return best;
}
