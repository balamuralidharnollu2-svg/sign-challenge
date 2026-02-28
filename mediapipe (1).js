// mediapipe.js — v3.0
// Sets up MediaPipe Hands, draws landmarks, feeds classifyHandLandmarks().
// ─────────────────────────────────────────────────────────────────────────────

(function () {
  'use strict';

  const VIDEO_W = 640, VIDEO_H = 480;
  const MIN_DETECTION_CONF = 0.65;  // raised from typical 0.5 for fewer false positives
  const MIN_TRACKING_CONF  = 0.55;

  let videoEl = null, canvasEl = null, ctx = null;
  let handsInstance = null;
  let cameraInstance = null;
  let lastResult = null;

  // ── Visual confirm flash ──────────────────────────────────────────────────
  let flashLetter = '';
  let flashAlpha  = 0;

  window.__mediapipe_visual_confirm = function(letter, conf) {
    flashLetter = letter;
    flashAlpha  = 1.0;
  };

  // ── Draw utilities ────────────────────────────────────────────────────────
  function drawConnectors(ctx, landmarks, connections, style) {
    ctx.strokeStyle = style.color || '#00FF00';
    ctx.lineWidth   = style.lineWidth || 2;
    for (const [a, b] of connections) {
      ctx.beginPath();
      ctx.moveTo(landmarks[a].x * canvasEl.width, landmarks[a].y * canvasEl.height);
      ctx.lineTo(landmarks[b].x * canvasEl.width, landmarks[b].y * canvasEl.height);
      ctx.stroke();
    }
  }

  function drawLandmarkDots(ctx, landmarks) {
    for (let i = 0; i < landmarks.length; i++) {
      const x = landmarks[i].x * canvasEl.width;
      const y = landmarks[i].y * canvasEl.height;
      ctx.beginPath();
      ctx.arc(x, y, i === 0 ? 6 : 4, 0, Math.PI * 2);
      ctx.fillStyle   = i === 0 ? '#FF6B6B' : '#4ECDC4';
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth   = 1;
      ctx.stroke();
    }
  }

  const HAND_CONNECTIONS = [
    [0,1],[1,2],[2,3],[3,4],         // thumb
    [0,5],[5,6],[6,7],[7,8],         // index
    [0,9],[9,10],[10,11],[11,12],     // middle
    [0,13],[13,14],[14,15],[15,16],   // ring
    [0,17],[17,18],[18,19],[19,20],   // pinky
    [5,9],[9,13],[13,17]             // palm
  ];

  // ── On-canvas HUD ─────────────────────────────────────────────────────────
  function drawHUD(letter, conf) {
    const w = canvasEl.width, h = canvasEl.height;
    const mode = typeof window.getSignLanguageMode === 'function'
      ? window.getSignLanguageMode() : 'ASL';

    // Mode badge top-right
    ctx.fillStyle = mode === 'ISL' ? 'rgba(255,140,0,0.85)' : 'rgba(30,100,220,0.85)';
    ctx.beginPath();
    ctx.roundRect(w - 80, 8, 70, 32, 8);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(mode, w - 45, 29);

    if (!letter) return;

    // Letter box bottom-left
    const barH = 80;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, h - barH, 120, barH);

    ctx.fillStyle = '#fff';
    ctx.font = 'bold 52px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(letter, 60, h - 18);

    // Confidence bar
    const barW = 100;
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.fillRect(10, h - barH + 8, barW, 10);
    ctx.fillStyle = conf > 0.75 ? '#2ECC71' : conf > 0.55 ? '#F1C40F' : '#E74C3C';
    ctx.fillRect(10, h - barH + 8, barW * conf, 10);

    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText((conf * 100).toFixed(0) + '%', 10, h - barH + 26);

    // Flash confirm effect
    if (flashAlpha > 0) {
      ctx.fillStyle = `rgba(255,255,100,${flashAlpha * 0.35})`;
      ctx.fillRect(0, 0, w, h);
      flashAlpha -= 0.06;
    }
  }

  // ── MediaPipe result handler ──────────────────────────────────────────────
  function onResults(results) {
    ctx.save();
    ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    ctx.drawImage(results.image, 0, 0, canvasEl.width, canvasEl.height);

    let detectedLetter = null;
    let detectedConf   = 0;

    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
      const landmarks = results.multiHandLandmarks[0];

      drawConnectors(ctx, landmarks, HAND_CONNECTIONS,
        { color: 'rgba(100,200,255,0.7)', lineWidth: 2 });
      drawLandmarkDots(ctx, landmarks);

      if (typeof window.classifyHandLandmarks === 'function') {
        const res = window.classifyHandLandmarks(landmarks);
        if (res) {
          detectedLetter = res.letter;
          detectedConf   = res.conf;
        }
      }
    } else {
      // No hand → signal classifier
      if (typeof window.classifyHandLandmarks === 'function')
        window.classifyHandLandmarks(null);
      if (typeof window.onSignDetected === 'function')
        window.onSignDetected(null, 0);
    }

    drawHUD(detectedLetter, detectedConf);
    ctx.restore();

    lastResult = { letter: detectedLetter, conf: detectedConf };
  }

  // ── Init ──────────────────────────────────────────────────────────────────
  async function initMediaPipe() {
    videoEl  = document.getElementById('input_video');
    canvasEl = document.getElementById('output_canvas');
    if (!videoEl || !canvasEl) {
      console.error('[mediapipe] Missing #input_video or #output_canvas');
      return;
    }
    ctx = canvasEl.getContext('2d');
    canvasEl.width  = VIDEO_W;
    canvasEl.height = VIDEO_H;

    if (typeof Hands === 'undefined') {
      console.error('[mediapipe] MediaPipe Hands not loaded.');
      return;
    }

    handsInstance = new Hands({
      locateFile: file =>
        `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
    });

    handsInstance.setOptions({
      maxNumHands:           1,
      modelComplexity:       1,   // 0=lite, 1=full — use 1 for accuracy
      minDetectionConfidence: MIN_DETECTION_CONF,
      minTrackingConfidence:  MIN_TRACKING_CONF
    });

    handsInstance.onResults(onResults);

    if (typeof Camera !== 'undefined') {
      cameraInstance = new Camera(videoEl, {
        onFrame: async () => { await handsInstance.send({ image: videoEl }); },
        width:  VIDEO_W,
        height: VIDEO_H
      });
      await cameraInstance.start();
    } else {
      // Fallback: getUserMedia
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: VIDEO_W, height: VIDEO_H, facingMode: 'user' }
      });
      videoEl.srcObject = stream;
      videoEl.play();
      videoEl.addEventListener('loadeddata', () => {
        const loop = async () => {
          await handsInstance.send({ image: videoEl });
          requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
      });
    }

    console.log('[mediapipe] Ready v3.0');
  }

  // ── Public ────────────────────────────────────────────────────────────────
  window.initMediaPipe  = initMediaPipe;
  window.getLastResult  = () => lastResult;

  // Auto-init when DOM ready
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', initMediaPipe);
  else
    initMediaPipe();
})();