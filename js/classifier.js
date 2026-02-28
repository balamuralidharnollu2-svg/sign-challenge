// ============================================
// classifier.js
// Member 1 - ASL Classifier + Stability Engine
// ============================================

// Rolling prediction buffer
const BUFFER_SIZE = 10;
const predictionBuffer = [];

let lastStableLetter = null;
let cooldownActive = false;
let cooldownTimer = null;

// ===============================
// Main Classification Function
// ===============================
window.classifyLandmarks = function(landmarks) {

  if (!landmarks || landmarks.length !== 21) {
    pushToBuffer(null);
    return;
  }

  // Finger state detection (as required)
  const thumb  = landmarks[4].x  < landmarks[3].x;
  const index  = landmarks[8].y  < landmarks[6].y;
  const middle = landmarks[12].y < landmarks[10].y;
  const ring   = landmarks[16].y < landmarks[14].y;
  const pinky  = landmarks[20].y < landmarks[18].y;

  // Convert to bitmask
  const mask =
    (thumb  ? 16 : 0) +
    (index  ? 8  : 0) +
    (middle ? 4  : 0) +
    (ring   ? 2  : 0) +
    (pinky  ? 1  : 0);

  const letter = mapMaskToLetter(mask);

  pushToBuffer(letter);
};

// ===============================
// Map Mask to ASL Letters
// ===============================
function mapMaskToLetter(mask) {

  switch(mask) {
    case 0:  return "A";  // fist
    case 30: return "B";  // four fingers up
    case 24: return "L";  // thumb + index
    case 1:  return "I";  // pinky only
    case 3:  return "Y";  // thumb + pinky
    case 12: return "V";  // index + middle
    case 28: return "W";  // index middle ring
    case 8:  return "D";  // index only
    case 16: return "S";  // thumb only (approx)
    case 4:  return "R";  // middle only (approx)
    case 2:  return "U";  // ring only (approx)
    default: return null;
  }
}

// ===============================
// Buffer & Smoothing
// ===============================
function pushToBuffer(letter) {

  predictionBuffer.push(letter);
  if (predictionBuffer.length > BUFFER_SIZE) {
    predictionBuffer.shift();
  }

  evaluateBuffer();
}

function evaluateBuffer() {

  const counts = {};

  predictionBuffer.forEach(l => {
    counts[l] = (counts[l] || 0) + 1;
  });

  let topLetter = null;
  let maxCount = 0;

  for (let key in counts) {
    if (counts[key] > maxCount) {
      maxCount = counts[key];
      topLetter = key;
    }
  }

  const confidence = maxCount / predictionBuffer.length;

  // Sync confidence to mediapipe halo
  if (typeof window.updateConfidence === "function") {
    window.updateConfidence(confidence);
  }

  // Stability threshold
  if (confidence >= 0.6 && topLetter !== null) {

    if (cooldownActive) return;

    if (topLetter !== lastStableLetter) {

      lastStableLetter = topLetter;

      if (typeof window.onSignDetected === "function") {
        window.onSignDetected(topLetter, confidence);
      }

      triggerCinematicLock(topLetter);

      activateCooldown();
    }
  }
}

// ===============================
// Prevent Duplicate Spam
// ===============================
function activateCooldown() {
  cooldownActive = true;

  clearTimeout(cooldownTimer);
  cooldownTimer = setTimeout(() => {
    cooldownActive = false;
  }, 800);
}

// ===============================
// WOW EFFECT: Cinematic Lock-In
// ===============================
function triggerCinematicLock(letter) {

  const canvas = document.getElementById("landmark-canvas");
  if (!canvas) return;

  const ctx = canvas.getContext("2d");

  ctx.save();
  ctx.font = "bold 80px Arial";
  ctx.fillStyle = "rgba(0,255,136,0.8)";
  ctx.textAlign = "center";
  ctx.fillText(letter, canvas.width / 2, canvas.height / 2);
  ctx.restore();
}