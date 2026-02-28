/* integration.js
   Connect Member 1 (mediapipe/classifier), Member 2 (UI), and Member 3 (features/nlp)
   - Add this file after: mediapipe.js, classifier.js, features.js, nlp.js
*/
(function(){
  console.log('[integration] booting integration.js');

  /* State */
  let lastSignTimestamp = 0;
  let lastSeenLetter = null;
  let noHandSince = null;
  let noHandNotified = false;

  // Safety helpers
  const safeCall = (fnName, ...args) => {
    const fn = window[fnName];
    if(typeof fn === 'function'){
      try { return fn(...args); }
      catch(err){ console.error(`[integration] error calling ${fnName}:`, err); }
    } else {
      // not available - log
      console.warn(`[integration] ${fnName} is not defined`);
    }
  };

  /* ----- Connection 1: When sign detected (called by Member 1/classifier) ----- */
  window.onSignDetected = function(letter, confidence){
    // Defensive: letter may be null if no hand
    lastSignTimestamp = Date.now();
    lastSeenLetter = letter;
    noHandNotified = false;

    // Update UI (Member 2)
    safeCall('displayLetter', letter, confidence);
    safeCall('setHandStatus', !!letter);

    // Send to Member 3 (features confirmation pipeline)
    safeCall('processPrediction', letter, confidence);

    // Update suggestions from current word
    try {
      const currentWord = (window.getCurrentWord && window.getCurrentWord()) || '';
      if(currentWord && currentWord.length > 0 && window.getSuggestions){
        const suggestions = window.getSuggestions(currentWord);
        safeCall('showWordSuggestions', suggestions || []);
      } else {
        // if no current word, clear suggestions
        safeCall('showWordSuggestions', []);
      }
    } catch(e){
      console.error('[integration] suggestion update failed', e);
    }

    // Show hold steady message in UI if available and low confidence
    if(confidence != null && confidence < 0.6){
      // Member 2 should show message when confidence < 0.6; we can optionally expose an element
      const el = document.querySelector('#hold-steady');
      if(el){
        el.style.display = 'block';
      }
    } else {
      const el = document.querySelector('#hold-steady');
      if(el) el.style.display = 'none';
    }

    console.log('[integration] onSignDetected', letter, confidence);
  };

  /* ----- Connection 2: When letter confirmed (by Member 3) ----- */
  window.onLetterConfirmed = function(letter){
    console.log('[integration] onLetterConfirmed ->', letter);
    safeCall('addLetterToSentence', letter);

    // Update sentence UI
    const sentence = (window.getCurrentSentence && window.getCurrentSentence()) || '';
    safeCall('updateSentence', sentence);

    // Update suggestions based on current word
    const currentWord = (window.getCurrentWord && window.getCurrentWord()) || '';
    if(currentWord.length && window.getSuggestions){
      const suggestions = window.getSuggestions(currentWord);
      safeCall('showWordSuggestions', suggestions);
    } else {
      safeCall('showWordSuggestions', []);
    }

    // small delay to avoid duplicates (Member 3 should handle this too)
    setTimeout(()=>{}, 1000);
  };

  /* ----- Connection 3: Polling for no hand ----- */
  // Poll every 3s to detect if no hand (per spec)
  setInterval(()=> {
    const now = Date.now();
    const delta = now - lastSignTimestamp;
    // If we have not seen a sign for >= 5s, assume no hand
    if(delta > 5000){
      if(!noHandNotified){
        console.log('[integration] No hand detected for >=5s -> notifying UI and features');
        safeCall('setHandStatus', false);
        // Member 3: treat as blank palm/space if function exists
        safeCall('addSpaceToSentence');
        // Update displayed sentence
        safeCall('updateSentence', (window.getCurrentSentence && window.getCurrentSentence()) || '');
        noHandNotified = true;
      }
    } else {
      // hand present recently
      noHandNotified = false;
    }
  }, 3000);

  /* ----- Connection 4: Button handlers ----- */
  function wireButtons(){
    // Speak
    const speakBtn = document.getElementById('speak-btn');
    if(speakBtn){
      speakBtn.addEventListener('click', ()=> {
        const text = (window.getCurrentSentence && window.getCurrentSentence()) || '';
        if(!text) return alert('Nothing to speak');
        safeCall('speakText', text);
        console.log('[integration] Speak ->', text);
      });
    }

    // Clear
    const clearBtn = document.getElementById('clear-btn');
    if(clearBtn){
      clearBtn.addEventListener('click', () => {
        safeCall('clearSentence');
        safeCall('updateSentence', '');
        safeCall('showWordSuggestions', []);
        console.log('[integration] Clear sentence');
      });
    }

    // Backspace
    const backBtn = document.getElementById('backspace-btn') || document.getElementById('backspace');
    if(backBtn){
      backBtn.addEventListener('click', () => {
        safeCall('backspace');
        safeCall('updateSentence', (window.getCurrentSentence && window.getCurrentSentence()) || '');
        const cw = (window.getCurrentWord && window.getCurrentWord()) || '';
        if(cw && window.getSuggestions) safeCall('showWordSuggestions', window.getSuggestions(cw));
        console.log('[integration] Backspace');
      });
    }

    // Word suggestions (event delegation)
    const suggestionsContainer = document.querySelector('#word-suggestions') || document.querySelector('.word-suggestions');
    if(suggestionsContainer){
      suggestionsContainer.addEventListener('click', (ev) => {
        const btn = ev.target.closest('button[data-word]');
        if(!btn) return;
        const word = btn.getAttribute('data-word');
        // Append word to sentence (Member 3 should have a suitable function or we simulate)
        if(window.addWordToSentence){
          safeCall('addWordToSentence', word);
        } else {
          // fallback: add word letters and a space
          if(window.addLetterToSentence){
            for(const ch of word.toUpperCase()){
              safeCall('addLetterToSentence', ch);
            }
            safeCall('addSpaceToSentence');
          }
        }
        safeCall('updateSentence', (window.getCurrentSentence && window.getCurrentSentence()) || '');
        console.log('[integration] suggestion clicked ->', word);
      });
    }
  }

  // initial wire (in case buttons are present)
  document.addEventListener('DOMContentLoaded', wireButtons);
  // also try after a small delay (in case elements added later)
  setTimeout(wireButtons, 1200);

  /* ----- Connection 5: Error handling & UX messages ----- */
  // No webcam: check capability at load and warn if missing
  function checkWebcamSupport(){
    if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){
      alert('Please allow camera access or use a device with a camera. (No getUserMedia available)');
      console.warn('[integration] No getUserMedia support detected');
    }
  }
  checkWebcamSupport();

  // Low confidence message controller (if index.html exposes #low-confidence)
  // we already did small in onSignDetected; also try to periodically show hint if low-confidence persists
  let lowConfidenceCounter = 0;
  setInterval(()=>{
    // if there is a display function with last confidence (we don't have stored last confidence here),
    // we rely on UI to show "Hold steady" when confidence < 0.6 (Member 2).
    // This placeholder exists for future enhancements.
  }, 2000);

  /* Expose small debugging helpers */
  window._integration = {
    lastSeenLetter: () => lastSeenLetter,
    lastSignTs: () => lastSignTimestamp
  };

  console.log('[integration] ready');
})();