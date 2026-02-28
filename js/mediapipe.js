// mediapipe.js
// Member 1 — MediaPipe Hands + WOW visuals (vanilla JS)
// - Dynamically loads MediaPipe Hands CDN if needed
// - Starts camera, processes frames, extracts 21 landmarks
// - Calls window.classifyLandmarks(landmarks) each frame (if present)
// - Calls window.renderLandmarks(landmarks, video) if present (UI hook)
// - Emits visuals: neon skeleton, motion trails, confidence halo, fingertip glow
// - Keeps integration contract: window.onSignDetected(letter, confidence) remains the single high-level callback

(function () {
  'use strict';

  const MEDIAPIPE_HANDS_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/hands/hands.js';
  // DOM elements expected (Member 2 should provide these). If not present, create them.
  let video = document.getElementById('input_video');
  let canvas = document.getElementById('landmark-canvas');

  if (!video) {
    video = document.createElement('video');
    video.id = 'input_video';
    video.style.display = 'none';      // Member 2 may show their own element; keep this hidden
    video.autoplay = true;
    video.playsInline = true;
    video.muted = true;
    document.body.appendChild(video);
  }

  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = 'landmark-canvas';
    canvas.style.position = 'absolute';
    canvas.style.left = '0';
    canvas.style.top = '0';
    canvas.style.zIndex = '999';
    document.body.appendChild(canvas);
  }

  const ctx = canvas.getContext('2d');

  // Visual state
  const TRAIL_MAX = 12;
  const trail = []; // recent landmark frames (most recent at index 0)
  let currentConfidence = 0; // updated when classifier emits onSignDetected
  let lastEmittedLetter = null;
  let lastEmitTs = 0;
  let pulse = 0;

  // Ensure MediaPipe Hands is loaded
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      // If already loaded (Hands global exists), resolve immediately
      if (window.Hands) return resolve();
      // Avoid adding duplicate script tags
      const existing = Array.from(document.getElementsByTagName('script'))
        .find(s => s.src && s.src.indexOf(src) !== -1);
      if (existing) {
        existing.addEventListener('load', () => resolve());
        existing.addEventListener('error', () => reject(new Error('Failed to load script')));
        return;
      }
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('Failed to load ' + src));
      document.head.appendChild(s);
    });
  }

  // Create MediaPipe Hands instance after script load
  async function initHands() {
    if (!window.Hands) {
      await loadScript(MEDIAPIPE_HANDS_CDN);
      if (!window.Hands) throw new Error('MediaPipe Hands not available after load.');
    }

    const hands = new window.Hands({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
    });

    hands.setOptions({
      maxNumHands: 1,
      modelComplexity: 0,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5
    });

    hands.onResults(onResults);
    return hands;
  }

  // Start camera via getUserMedia and begin loop
  async function startCamera(hands) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: 'user' },
        audio: false
      });
      video.srcObject = stream;
      await video.play();

      // Size canvas to match video display
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;

      // Manual frame loop feeding MediaPipe
      async function frameLoop() {
        try {
          await hands.send({ image: video });
        } catch (e) {
          // ignore transient errors
        }
        requestAnimationFrame(frameLoop);
      }
      requestAnimationFrame(frameLoop);
    } catch (err) {
      console.error('Camera start failed:', err);
      alert('Please allow camera access and refresh the page.');
    }
  }

  // Helper: convert normalized landmark to canvas coords
  function toXY(pt) {
    return { x: pt.x * canvas.width, y: pt.y * canvas.height };
  }

  // Called on each MediaPipe result
  function onResults(results) {
    // clear canvas every frame for fresh draw
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // No hand case
    if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
      // push null frame to trail to allow smooth decay (or clear trail)
      // We'll clear entire trail to avoid ghosting if hand disappears
      trail.length = 0;

      // Notify integration that no hand exists (non-blocking)
      // classifier may do this itself; safe to call to ensure UI resets
      try {
        if (typeof window.onSignDetected === 'function') {
          // only call if last emitted wasn't null recently, to avoid spam
          const now = Date.now();
          if (lastEmittedLetter !== null && (now - lastEmitTs) > 150) {
            lastEmittedLetter = null;
            lastEmitTs = now;
            window.onSignDetected(null, 0);
          }
        }
      } catch (e) {
        console.warn('onSignDetected threw', e);
      }
      return;
    }

    // Take first hand only
    const landmarks = results.multiHandLandmarks[0];

    // push to trail
    trail.unshift(landmarks);
    if (trail.length > TRAIL_MAX) trail.pop();

    // Let UI render pure landmarks if it wants
    try {
      if (typeof window.renderLandmarks === 'function') {
        // provide the normalized landmarks and the video element for reference
        window.renderLandmarks(landmarks, video);
      }
    } catch (e) {
      // ignore UI errors
    }

    // Forward to classifier (member 1 -> classifier.js)
    try {
      if (typeof window.classifyLandmarks === 'function') {
        window.classifyLandmarks(landmarks);
      }
    } catch (e) {
      console.warn('classifyLandmarks threw', e);
    }

    // Draw visual effects (neon skeleton, trails, halo, particles)
    drawTrails();
    drawNeonSkeleton(landmarks);
    drawConfidenceHalo(landmarks, currentConfidence);
    drawFingertipGlow(landmarks);
    // optionally draw small HUD: letter & confidence (useful for quick local debug)
    drawHUD();
  }

  // Neon skeleton (connectors + dots)
  function drawNeonSkeleton(landmarks) {
    ctx.save();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#00ff88';
    ctx.fillStyle = '#00ff88';
    ctx.shadowBlur = 14;
    ctx.shadowColor = '#00ff88';

    const pairs = [
      [0,1],[1,2],[2,3],[3,4],
      [0,5],[5,6],[6,7],[7,8],
      [0,9],[9,10],[10,11],[11,12],
      [0,13],[13,14],[14,15],[15,16],
      [0,17],[17,18],[18,19],[19,20]
    ];

    pairs.forEach(([a,b]) => {
      const A = toXY(landmarks[a]);
      const B = toXY(landmarks[b]);
      ctx.beginPath();
      ctx.moveTo(A.x, A.y);
      ctx.lineTo(B.x, B.y);
      ctx.stroke();
    });

    // dots
    landmarks.forEach(pt => {
      const p = toXY(pt);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.restore();
  }

  // Motion trails (index fingertip as main trail but also soft glows)
  function drawTrails() {
    for (let i = 0; i < trail.length; i++) {
      const frame = trail[i];
      if (!frame) continue;
      const tip = toXY(frame[8]); // index fingertip
      const alpha = Math.max(0.02, 0.35 * (1 - i / trail.length));
      const radius = 18 * (1 - i / trail.length);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(0,255,136,${alpha})`;
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Confidence halo around palm centroid (landmark 0)
  function drawConfidenceHalo(landmarks, confidence) {
    if (typeof confidence !== 'number' || confidence <= 0) return;
    ctx.save();
    const palm = toXY(landmarks[0]);
    pulse += 0.06;
    const pulseOffset = Math.sin(pulse) * 6;
    const baseRadius = Math.min(canvas.width, canvas.height) * 0.12;
    const radius = baseRadius * (0.6 + confidence) + pulseOffset;

    // layered halo
    for (let i = 0; i < 5; i++) {
      const a = 0.08 * (1 - i / 5) * (0.8 + confidence * 0.8);
      ctx.beginPath();
      ctx.arc(palm.x, palm.y, radius * (1 - i * 0.08), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(0,255,136,${a})`;
      ctx.lineWidth = 3 - i * 0.4;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Fingertip glow overlay (small soft discs for each tip)
  function drawFingertipGlow(landmarks) {
    const tips = [4,8,12,16,20];
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    tips.forEach(i => {
      const p = toXY(landmarks[i]);
      ctx.beginPath();
      ctx.fillStyle = 'rgba(0,255,136,0.14)';
      ctx.arc(p.x, p.y, 12 + (currentConfidence * 8), 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }

  // HUD: small debug text top-left (letter + confidence) - non-blocking
  function drawHUD() {
    ctx.save();
    ctx.font = '16px Arial';
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    const letter = lastEmittedLetter === null ? '-' : String(lastEmittedLetter);
    ctx.fillText(`Letter: ${letter}   Conf: ${Math.round(currentConfidence * 100)}%`, 10, 20);
    ctx.restore();
  }

  // Intercept onSignDetected to update visuals (does not replace user's handler)
  (function interceptOnSignDetected() {
    const original = window.onSignDetected;
    window.onSignDetected = function (letter, confidence) {
      try {
        // update visual state
        if (typeof confidence === 'number') currentConfidence = confidence;
        lastEmittedLetter = letter;
        lastEmitTs = Date.now();
      } catch (e) {}
      // call original handler if present
      if (typeof original === 'function') {
        try { original(letter, confidence); } catch (e) { console.warn('user onSignDetected error', e); }
      } else {
        // default behavior helpful for local test
        // console.log('onSignDetected', letter, confidence);
      }
    };
  })();

  // Kick off initialization
  (async function boot() {
    try {
      const hands = await initHands();
      await startCamera(hands);
      // ready
      console.log('mediapipe.js ready: camera started, MediaPipe Hands initialized.');
    } catch (err) {
      console.error('mediapipe.js boot failed:', err);
    }
  })();

})();