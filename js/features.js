/* features.js
   Member 3: Letter confirmation, sentence builder, text-to-speech.
   Exposes functions on window exactly as required.
*/

// ====== Config ======
const CONFIRM_HOLD_MS = 1500; // 1.5s continuous hold
const POST_CONFIRM_COOLDOWN_MS = 1000; // 1s wait after confirm
const NULL_HAND_SPACE_DEBOUNCE_MS = 600; // how long a null needs to persist to trigger space

// ====== Internal state ======
let candidateLetter = null;      // current candidate from incoming frames
let candidateSince = 0;          // timestamp when candidate started holding
let lastConfirmedAt = 0;         // timestamp of last confirmation
let nullSince = 0;               // when null (no hand) started
let isInCooldown = false;

// Sentence builder state
let _currentWord = []; // array of letters for current word
let _sentenceWords = []; // array of completed words

// TTS state
let synth = window.speechSynthesis;
let currentUtterance = null;

// Optional UI hook: integration can assign a function to animate confirmation
// e.g., window.onLetterConfirmVisual = (letter) => animateConfirm(letter)
window.onLetterConfirmVisual = window.onLetterConfirmVisual || function(letter){};

// ====== Helper time ======
function now(){ return Date.now(); }

// ====== Letter confirmation logic ======
/**
 * Called every frame with the best letter & confidence (or letter==null if classifier reports none)
 * - letter: single uppercase character or null
 * - confidence: number 0..1
 */
window.processPrediction = function(letter, confidence){
  // log for debugging
  // console.log("processPrediction", letter, confidence);

  const t = now();

  // If confidence is too low, treat as unstable (do not start hold)
  if(letter && (typeof confidence !== 'number' || confidence < 0.6)) {
    // treat as no stable letter (but do not immediately create space)
    // reset candidate but do not fire space (space is triggered by null-hand)
    candidateLetter = null;
    candidateSince = 0;
    // Reset null timer too — keep waiting for explicit null
    nullSince = 0;
    return;
  }

  // Handle null (no hand detected)
  if(letter === null){
    // start null timer if not already
    if(nullSince === 0) nullSince = t;
    // if null persisted long enough -> treat as space (blank palm)
    if(t - nullSince >= NULL_HAND_SPACE_DEBOUNCE_MS){
      // only add space if there's something in the current word
      if(_currentWord.length > 0){
        window.addSpaceToSentence();
        // also inform UI via confirmed letter event? We call onLetterConfirmed with ' ' (optional)
        try { if(typeof window.onLetterConfirmed === 'function') window.onLetterConfirmed(' '); } catch(e){}
        // reset timers
        candidateLetter = null; candidateSince = 0;
        nullSince = 0;
        lastConfirmedAt = t;
        isInCooldown = true;
        setTimeout(()=>{ isInCooldown = false; }, POST_CONFIRM_COOLDOWN_MS);
      }
    }
    return;
  }

  // Non-null letter path
  nullSince = 0; // reset null timer

  // If cooldown from previous confirm, ignore new confirmations
  if(isInCooldown && t - lastConfirmedAt < POST_CONFIRM_COOLDOWN_MS) {
    // still in cooldown; ignore
    candidateLetter = null;
    candidateSince = 0;
    return;
  }

  // If the candidate letter changed, reset the timer
  if(candidateLetter !== letter){
    candidateLetter = letter;
    candidateSince = t;
    // console.log("New candidate:", letter);
    return;
  }

  // Candidate same as previous: check duration
  if(t - candidateSince >= CONFIRM_HOLD_MS){
    // Confirm
    lastConfirmedAt = t;
    isInCooldown = true;
    setTimeout(()=>{ isInCooldown = false; }, POST_CONFIRM_COOLDOWN_MS);

    // Fire global event for integration
    try {
      if(typeof window.onLetterConfirmed === 'function'){
        window.onLetterConfirmed(letter);
      }
    } catch(e){ console.error("onLetterConfirmed handler error:", e); }

    // Also optional visual hook
    try { window.onLetterConfirmVisual(letter); } catch(e){}

    // Reset candidate to avoid duplicate confirms until next input
    candidateLetter = null;
    candidateSince = 0;
  }
};

// ====== Sentence builder API ======
window.addLetterToSentence = function(letter){
  if(!letter) return;
  // normalize letter to uppercase single-letter string
  const L = String(letter).toUpperCase().charAt(0);
  _currentWord.push(L);
  console.log("addLetterToSentence -> currentWord:", window.getCurrentWord());
};

window.addSpaceToSentence = function(){
  const word = _currentWord.join('');
  if(word.length > 0){
    _sentenceWords.push(word);
    _currentWord = [];
    console.log("addSpaceToSentence -> sentence:", window.getCurrentSentence());
  }
};

window.getCurrentSentence = function(){
  // join completed words and the current word (not yet completed) as a string
  const words = _sentenceWords.slice();
  const cur = _currentWord.join('');
  if(cur.length > 0) words.push(cur);
  return words.join(' ');
};

window.getCurrentWord = function(){
  return _currentWord.join('');
};

window.clearSentence = function(){
  _currentWord = [];
  _sentenceWords = [];
  console.log("clearSentence -> cleared");
};

window.backspace = function(){
  if(_currentWord.length > 0){
    _currentWord.pop();
  } else if(_sentenceWords.length > 0){
    // remove last finished word and set it as current word for editing
    const last = _sentenceWords.pop();
    _currentWord = last.split('');
  }
  console.log("backspace -> currentWord:", window.getCurrentWord(), " sentence:", window.getCurrentSentence());
};

// ====== Text to Speech ======
window.speakText = function(text){
  if(!text) return;
  // stop any existing speech
  window.stopSpeaking();

  const utter = new SpeechSynthesisUtterance(String(text));
  utter.rate = 0.9;
  utter.pitch = 1;
  // pick first english-ish voice if possible
  const voices = synth.getVoices ? synth.getVoices() : [];
  let chosen = null;
  for(const v of voices){
    const n = (v.lang || '').toLowerCase();
    if(n.startsWith('en')) { chosen = v; break; }
  }
  if(chosen) utter.voice = chosen;
  currentUtterance = utter;
  synth.speak(utter);
  console.log("speakText:", text);
};

window.stopSpeaking = function(){
  if(synth && synth.speaking){
    synth.cancel();
  }
  currentUtterance = null;
  console.log("stopSpeaking");
};

// ====== Small export check for integration testing ======
console.log("features.js loaded -> exports: processPrediction, addLetterToSentence, addSpaceToSentence, getCurrentSentence, getCurrentWord, clearSentence, backspace, speakText, stopSpeaking");