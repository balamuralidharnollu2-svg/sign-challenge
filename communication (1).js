// communication.js — v3.0
// Sentence builder | confirmation timing | speech synthesis | word suggestions
// ISL common phrases added | improved multi-frame confidence smoothing
// ─────────────────────────────────────────────────────────────────────────────

(function () {
  'use strict';

  // ── Config ────────────────────────────────────────────────────────────────
  const CONFIRM_MS          = 1200;  // slightly snappier than v2
  const NO_HAND_SPACE_MS    = 800;
  const POST_CONFIRM_COOL   = 800;
  const MIN_CONF_TO_CONFIRM = 0.62;  // raised for fewer false confirms
  const SPEECH_RATE         = 0.92;
  const SPEECH_PITCH        = 1.05;

  // ── Confidence smoothing ──────────────────────────────────────────────────
  // Track per-letter sustained confidence instead of a single sample.
  const CONF_WINDOW = 5;
  let confHistory = [];  // last N confidence values for current letter

  // ── State ─────────────────────────────────────────────────────────────────
  let lastLetter    = null;
  let lastConf      = 0;
  let holdSince     = 0;
  let coolUntil     = 0;
  let noHandSince   = null;

  let currentWord     = '';
  let currentSentence = '';
  let autoSpeak       = false;
  let currentUtterance = null;

  // Emergency
  const EMERGENCY_WINDOW = 5000;
  let helpTimestamps = [];

  // ── Word dictionary (ASL + ISL common phrases merged) ────────────────────
  const WORD_DICT = [
    // Common English
    'hello','help','hi','how','are','you','i','am','fine','thank','please',
    'yes','no','need','want','water','food','hungry','tired','pain','here',
    'bathroom','doctor','emergency','call','phone','home','school','work',
    'name','good','bad','sorry','okay','stop','go','come','wait','more',
    'love','family','friend','happy','sad','sick','hot','cold','time','day',
    'the','and','but','for','not','can','this','that','with','have','what',
    'where','when','who','why','understanding','beautiful','different',
    'important','together','always','never','sometimes','maybe','really',
    'very','much',
    // ISL-context additions
    'namaste','paani','khaana','ghar','madad','dard','theek','nahi',
    'haan','kya','kaise','main','tum','aap','mujhe','chahiye',
    'hospital','ambulance','police','bus','train','bhaiya','didi',
    'bilkul','shukriya','maafi','samajh','boliye','suniye','dekho',
    'jaldi','dhire','bahut','thoda','zyada'
  ];

  // ── Utility ───────────────────────────────────────────────────────────────
  function now() { return Date.now(); }
  function log(...a) { try { console.log('[comm]', ...a); } catch(e) {} }

  function averageConf(arr) {
    if (!arr.length) return 0;
    return arr.reduce((s,v) => s+v, 0) / arr.length;
  }

  // ── Word Suggestions ──────────────────────────────────────────────────────
  function getSuggestions(prefix) {
    if (!prefix || prefix.length < 2) return [];
    const p = prefix.toLowerCase();
    const matches = WORD_DICT.filter(w => w.startsWith(p) && w !== p);
    matches.sort((a, b) => a.length - b.length);
    return matches.slice(0, 4);
  }
  window.getSuggestions = getSuggestions;

  // ── processPrediction ─────────────────────────────────────────────────────
  function processPrediction(letter, confidence) {
    const t = now();

    if (typeof letter === 'string') letter = letter.toUpperCase().trim();
    else letter = null;

    if (letter !== lastLetter) {
      lastLetter  = letter;
      lastConf    = typeof confidence === 'number' ? clamp01(confidence) : 0;
      holdSince   = t;
      confHistory = [lastConf];
      if (letter === null) { if (!noHandSince) noHandSince = t; }
      else noHandSince = null;
    } else {
      const c = typeof confidence === 'number' ? clamp01(confidence) : lastConf;
      confHistory.push(c);
      if (confHistory.length > CONF_WINDOW) confHistory.shift();
      lastConf = averageConf(confHistory); // smoothed average
    }

    if (lastLetter === null) {
      if (noHandSince && (t - noHandSince) >= NO_HAND_SPACE_MS) {
        if (currentWord.length > 0) finaliseWord();
        noHandSince = null;
      }
      return;
    }

    if (t < coolUntil) return;
    if (lastConf < MIN_CONF_TO_CONFIRM) return;

    if (t - holdSince >= CONFIRM_MS) {
      confirmLetter(lastLetter, lastConf);
      coolUntil = t + POST_CONFIRM_COOL;
      holdSince = t + 5;
      noHandSince = null;
    }
  }

  // ── Confirm Letter ────────────────────────────────────────────────────────
  function confirmLetter(letter, confidence) {
    if (!letter) return;

    try {
      if (typeof window.onLetterConfirmed === 'function') window.onLetterConfirmed(letter);
      if (typeof window.__mediapipe_visual_confirm === 'function')
        window.__mediapipe_visual_confirm(letter, confidence);
    } catch(e) {}

    addLetter(letter);
    if (currentWord.toUpperCase().endsWith('HELP')) triggerEmergency();
    refreshSuggestions();
  }

  // ── Sentence Operations ───────────────────────────────────────────────────
  function addLetter(letter) {
    if (!letter || typeof letter !== 'string') return;
    currentWord += letter;
    broadcast();
  }

  function finaliseWord() {
    if (!currentWord.length) return;
    currentSentence = currentSentence
      ? currentSentence + ' ' + currentWord
      : currentWord;
    currentWord = '';
    broadcast();
    if (autoSpeak) speakText(currentSentence, { interrupt: false });
  }

  function addSpace()   { finaliseWord(); }

  function backspace() {
    if (currentWord.length > 0) {
      currentWord = currentWord.slice(0, -1);
    } else if (currentSentence.length > 0) {
      const parts = currentSentence.split(' ');
      if (parts[parts.length-1] === '') parts.pop();
      else parts[parts.length-1] = parts[parts.length-1].slice(0,-1);
      if (!parts[parts.length-1]) parts.pop();
      currentSentence = parts.join(' ');
    }
    broadcast();
    refreshSuggestions();
  }

  function clearSentence() {
    currentWord = '';
    currentSentence = '';
    broadcast();
    refreshSuggestions();
  }

  function getCurrentSentence() {
    const sep = (currentSentence && currentWord) ? ' ' : '';
    return currentSentence + sep + currentWord;
  }

  function getCurrentWord() { return currentWord; }

  function broadcast() {
    const text = getCurrentSentence();
    try { if (typeof window.updateSentence === 'function') window.updateSentence(text); }
    catch(e) {}
  }

  function refreshSuggestions() {
    try {
      if (typeof window.showWordSuggestions === 'function') {
        window.showWordSuggestions(
          currentWord.length >= 2 ? getSuggestions(currentWord) : []
        );
      }
    } catch(e) {}
  }

  // ── Speech ────────────────────────────────────────────────────────────────
  function speakText(text, opts = {}) {
    if (!text || !text.trim()) return;
    if (opts.interrupt !== false) stopSpeaking();
    try {
      const utter    = new SpeechSynthesisUtterance(text);
      utter.rate     = SPEECH_RATE;
      utter.pitch    = SPEECH_PITCH;
      const voices   = window.speechSynthesis.getVoices();
      const preferred = voices.find(v => v.lang.startsWith('en') && v.localService)
                     || voices.find(v => v.lang.startsWith('en'))
                     || voices[0];
      if (preferred) utter.voice = preferred;
      utter.onend = utter.onerror = () => { currentUtterance = null; };
      currentUtterance = utter;
      window.speechSynthesis.speak(utter);
    } catch(e) { log('Speech error:', e); }
  }

  function stopSpeaking() {
    try {
      if (window.speechSynthesis.speaking) window.speechSynthesis.cancel();
      currentUtterance = null;
    } catch(e) {}
  }

  function quickSpeak(text) { speakText(text, { interrupt: true }); }
  function setAutoSpeak(v)  { autoSpeak = !!v; }

  // ── Emergency ─────────────────────────────────────────────────────────────
  function triggerEmergency() {
    helpTimestamps.push(now());
    helpTimestamps = helpTimestamps.filter(ts => now() - ts <= EMERGENCY_WINDOW);
    if (helpTimestamps.length >= 2) {
      speakText('Emergency! I need help immediately!');
      try {
        if (typeof window.onEmergencyDetected === 'function')
          window.onEmergencyDetected({ type:'help', count: helpTimestamps.length });
      } catch(e) {}
      helpTimestamps = [];
    }
  }

  // ── Helper ────────────────────────────────────────────────────────────────
  function clamp01(v) { return Math.min(1, Math.max(0, v)); }

  // ── Wrap onSignDetected ───────────────────────────────────────────────────
  (function wrapOnSignDetected() {
    const orig = window.onSignDetected;
    window.onSignDetected = function(letter, confidence) {
      try { processPrediction(letter, confidence); } catch(e) { log('error:', e); }
      if (typeof orig === 'function') try { orig(letter, confidence); } catch(e) {}
    };
  })();

  window._comm_setSentenceDirect = function(s) {
    currentSentence = String(s || '').trim();
    currentWord = '';
    broadcast();
    refreshSuggestions();
  };

  Object.assign(window, {
    processPrediction,
    processPredictionFrame: processPrediction,
    addLetterToSentence:    addLetter,
    addSpaceToSentence:     finaliseWord,
    getCurrentSentence,
    getCurrentWord,
    clearSentence,
    backspace,
    speakText,
    stopSpeaking,
    quickSpeak,
    setAutoSpeak,
    triggerEmergency,
    _comm_debug_state: () => ({
      currentWord, currentSentence, lastLetter, lastConf,
      holdSince, coolUntil, autoSpeak, confHistory
    })
  });

  log('Ready v3.0');
})();