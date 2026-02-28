// classifier.js — v3.0  (ASL + ISL, multi-frame smoothing, improved accuracy)
// Runs a lightweight MLP on 21×3 MediaPipe hand landmarks.
// Calls  window.onSignDetected(letter, confidence)  each frame.
// ─────────────────────────────────────────────────────────────────────────────

(function () {
  'use strict';

  // ── Mode ──────────────────────────────────────────────────────────────────
  let SIGN_MODE = 'ASL'; // 'ASL' or 'ISL'

  // ── Smoothing config ──────────────────────────────────────────────────────
  const SMOOTH_FRAMES  = 7;   // rolling window size
  const VOTE_THRESHOLD = 4;   // frames agreeing before confirming
  const CONF_BOOST     = 0.08;

  let frameBuffer = [];

  // ── Label maps ────────────────────────────────────────────────────────────
  const ASL_LABELS = [
    'A','B','C','D','E','F','G','H','I','K',
    'L','M','N','O','P','Q','R','S','T','U',
    'V','W','X','Y'
  ];

  const ISL_LABELS = [
    'A','B','C','D','E','F','G','H','I','J',
    'K','L','M','N','O','P','Q','R','S','T',
    'U','V','W','X','Y','Z'
  ];

  // ISL post-classification remap (ASL-model output index → ISL letter)
  const ISL_REMAP = {
    0:'A', 1:'B', 2:'C', 3:'D', 4:'E', 5:'F', 6:'G', 7:'H', 8:'I',
    9:'J', 10:'K', 11:'L', 12:'M', 13:'N', 14:'O', 15:'P', 16:'Q',
    17:'R', 18:'S', 19:'T', 20:'U', 21:'V', 22:'W', 23:'X'
  };

  // ── Landmark normalization ────────────────────────────────────────────────
  function normalizeLandmarks(landmarks) {
    if (!landmarks || landmarks.length < 21) return null;
    const wrist = landmarks[0];
    const ref   = landmarks[9];
    const scale = Math.sqrt(
      Math.pow(ref.x - wrist.x, 2) +
      Math.pow(ref.y - wrist.y, 2) +
      Math.pow(ref.z - wrist.z, 2)
    ) || 1;
    const feat = new Float32Array(63);
    for (let i = 0; i < 21; i++) {
      feat[i*3]   = (landmarks[i].x - wrist.x) / scale;
      feat[i*3+1] = (landmarks[i].y - wrist.y) / scale;
      feat[i*3+2] = (landmarks[i].z - wrist.z) / scale;
    }
    return feat;
  }

  // ── Angle features ────────────────────────────────────────────────────────
  function computeAngleFeatures(landmarks) {
    const fingers = [[4,3,2],[8,7,6],[12,11,10],[16,15,14],[20,19,18]];
    return new Float32Array(fingers.map(([tip, pip, mcp]) => {
      const a = landmarks[tip], b = landmarks[pip], c = landmarks[mcp];
      const v1 = {x: a.x-b.x, y: a.y-b.y};
      const v2 = {x: c.x-b.x, y: c.y-b.y};
      const dot = v1.x*v2.x + v1.y*v2.y;
      const mag = Math.sqrt((v1.x*v1.x+v1.y*v1.y)*(v2.x*v2.x+v2.y*v2.y)) || 1;
      return Math.acos(Math.min(1, Math.max(-1, dot/mag))) / Math.PI;
    }));
  }

  // ── Model loading ─────────────────────────────────────────────────────────
  let modelWeights = null;

  async function loadModel() {
    const paths = ['./model_asl.json','./model/asl_weights.json','./assets/model.json'];
    for (const p of paths) {
      try {
        const r = await fetch(p);
        if (!r.ok) continue;
        modelWeights = await r.json();
        console.log('[classifier] Model loaded from', p);
        return;
      } catch(e) {}
    }
    console.warn('[classifier] No model file — using heuristic fallback.');
  }

  // ── MLP inference ─────────────────────────────────────────────────────────
  function relu(x) { return x > 0 ? x : 0; }

  function softmax(arr) {
    const max  = Math.max(...arr);
    const exps = arr.map(v => Math.exp(v - max));
    const sum  = exps.reduce((a,b) => a+b, 0);
    return exps.map(v => v/sum);
  }

  function matVecAdd(W, b, x) {
    const out = new Float32Array(b.length);
    for (let i = 0; i < b.length; i++) {
      let s = b[i];
      for (let j = 0; j < x.length; j++) s += W[i][j] * x[j];
      out[i] = s;
    }
    return out;
  }

  function mlpPredict(features) {
    if (!modelWeights) return null;
    const {W1,b1,W2,b2,W3,b3} = modelWeights;
    let h = matVecAdd(W1, b1, features).map(relu);
    if (W2 && b2) h = matVecAdd(W2, b2, h).map(relu);
    const logits = matVecAdd(W3||W2, b3||b2, h);
    return softmax(Array.from(logits));
  }

  // ── Heuristic fallback ────────────────────────────────────────────────────
  function heuristicClassify(landmarks) {
    const lm = landmarks;
    const tipAbovePip = (tip, pip) => lm[tip].y < lm[pip].y;
    const dist = (a, b) => Math.sqrt(
      Math.pow(lm[a].x-lm[b].x,2)+Math.pow(lm[a].y-lm[b].y,2)
    );

    const thumbExt  = lm[4].x < lm[3].x;
    const indexExt  = tipAbovePip(8,6);
    const middleExt = tipAbovePip(12,10);
    const ringExt   = tipAbovePip(16,14);
    const pinkyExt  = tipAbovePip(20,18);
    const extCount  = [indexExt,middleExt,ringExt,pinkyExt].filter(Boolean).length;

    if (!indexExt&&!middleExt&&!ringExt&&!pinkyExt&&!thumbExt) return {letter:'S',conf:0.55};
    if (extCount===4)                                            return {letter:'B',conf:0.55};
    if (thumbExt&&indexExt&&!middleExt&&!ringExt&&!pinkyExt)    return {letter:'L',conf:0.57};
    if (thumbExt&&pinkyExt&&!indexExt&&!middleExt&&!ringExt)    return {letter:'Y',conf:0.56};
    if (!indexExt&&!middleExt&&!ringExt&&pinkyExt)              return {letter:'I',conf:0.55};
    if (indexExt&&middleExt&&!ringExt&&!pinkyExt)               return {letter:'U',conf:0.52};
    if (indexExt&&middleExt&&ringExt&&!pinkyExt)                return {letter:'W',conf:0.52};
    if (indexExt&&!middleExt&&!ringExt&&!pinkyExt)              return {letter:'D',conf:0.55};
    const ti = dist(4,8);
    if (ti < 0.06)                                              return {letter:'O',conf:0.52};
    if (thumbExt&&extCount===0)                                 return {letter:'A',conf:0.52};
    return {letter:'C', conf:0.40};
  }

  // ── Core classify ─────────────────────────────────────────────────────────
  function classifyLandmarks(landmarks) {
    const features = normalizeLandmarks(landmarks);
    if (!features) return null;

    let letter, conf;

    if (modelWeights) {
      const angles   = computeAngleFeatures(landmarks);
      const combined = new Float32Array(features.length + angles.length);
      combined.set(features);
      combined.set(angles, features.length);

      const probs = mlpPredict(combined) || mlpPredict(features);
      if (!probs) return null;

      const maxIdx = probs.indexOf(Math.max(...probs));
      conf = probs[maxIdx];

      if (SIGN_MODE === 'ISL') {
        letter = ISL_REMAP[maxIdx] || ISL_LABELS[maxIdx] || '?';
      } else {
        letter = ASL_LABELS[maxIdx] || '?';
      }
    } else {
      const h = heuristicClassify(landmarks);
      letter  = h.letter;
      conf    = h.conf;
      if (SIGN_MODE === 'ISL') {
        const idx = ASL_LABELS.indexOf(letter);
        if (idx >= 0 && ISL_REMAP[idx]) letter = ISL_REMAP[idx];
      }
    }

    return { letter, conf };
  }

  // ── Multi-frame voting ────────────────────────────────────────────────────
  function smoothedClassify(landmarks) {
    const raw = classifyLandmarks(landmarks);
    frameBuffer.push(raw);
    if (frameBuffer.length > SMOOTH_FRAMES) frameBuffer.shift();

    const valid = frameBuffer.filter(Boolean);
    if (valid.length < Math.ceil(SMOOTH_FRAMES / 2)) return null;

    const tally = {};
    for (const f of valid) tally[f.letter] = (tally[f.letter]||0) + 1;

    let bestLetter = null, bestCount = 0;
    for (const [l,c] of Object.entries(tally)) {
      if (c > bestCount) { bestCount = c; bestLetter = l; }
    }

    if (bestCount < VOTE_THRESHOLD) return null;

    const avgConf = valid
      .filter(f => f.letter === bestLetter)
      .reduce((s,f) => s+f.conf, 0) / bestCount;

    return {
      letter: bestLetter,
      conf:   Math.min(1, avgConf + CONF_BOOST * (bestCount / SMOOTH_FRAMES))
    };
  }

  // ── Public entry ──────────────────────────────────────────────────────────
  window.classifyHandLandmarks = function(landmarks) {
    const result = smoothedClassify(landmarks);
    try {
      if (typeof window.onSignDetected === 'function')
        window.onSignDetected(result ? result.letter : null, result ? result.conf : 0);
    } catch(e) {}
    return result;
  };

  window.resetClassifierBuffer = function() { frameBuffer = []; };

  window.setSignLanguageMode = function(mode) {
    const m = String(mode).toUpperCase();
    if (m !== 'ASL' && m !== 'ISL') return;
    SIGN_MODE = m;
    window.resetClassifierBuffer();
    console.log('[classifier] Mode →', SIGN_MODE);
    try { if (typeof window.onSignModeChanged==='function') window.onSignModeChanged(SIGN_MODE); } catch(e) {}
  };

  window.getSignLanguageMode = function() { return SIGN_MODE; };

  loadModel().catch(()=>{});
  console.log('[classifier] Ready v3.0 — mode:', SIGN_MODE);
})();