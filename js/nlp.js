/* nlp.js
   Member 3: 200-word dictionary, frequency map, suggestion + next-word hints.
*/

// ===== Words (200 common words) =====
const WORDS = [
  // top common words first (greetings, common verbs, pronouns, basic nouns)
  "hello","hi","yes","no","please","thanks","thank","you","ok","okay",
  "i","you","we","they","he","she","me","my","your","yours",
  "good","bad","morning","night","today","tomorrow","now","later","soon","again",
  "help","water","food","bathroom","home","school","work","hospital","money","stop",
  "go","come","want","need","like","love","have","do","does","did",
  "what","where","when","how","why","who","which","this","that","these",
  "those","name","please","sorry","excuse","friend","family","mother","father","brother",
  "sister","child","children","man","woman","people","someone","anyone","everyone","nothing",
  "something","everything","today","yesterday","week","month","year","soon","always","never",
  "maybe","sure","right","left","up","down","inside","outside","here","there",
  "open","close","on","off","yesplease","nope","fine","goodbye","bye","see",
  "again","later","busy","tired","happy","sad","angry","sick","hot","cold",
  "hungry","thirsty","sleep","awake","ready","wait","watch","look","listen","speak",
  "say","tell","ask","answer","call","helpme","pleasehelp","urgent","important","danger",
  // add more to reach ~200 (continue with common words)
  "today","tonight","morning","afternoon","evening","soon","already","almost","maybe","perhaps",
  "always","sometimes","rarely","often","usually","still","yet","ever","never","before",
  "again","again","stop","start","begin","finish","end","close","open","push",
  "pull","bring","take","give","show","hide","find","lose","remember","forget",
  "learn","teach","study","read","write","type","email","phone","message","chat",
  "word","sentence","letter","spell","correct","wrong","try","helping","patient","kind",
  "friendship","team","group","people","person","place","thing","object","item","tool",
  "money","price","cheap","expensive","buy","sell","pay","cost","free","ticket",
  "travel","trip","visit","arrive","leave","stay","sleep","sleepy","awake","wake",
  "workshop","project","code","program","computer","phone","device","internet","network","signal",
  "map","direction","left","right","straight","near","far","closeby","behind","front",
  "inside","outside","room","kitchen","bathroom","door","window","school","office","store"
];

// ensure list is at least 200 long (if short, duplicate safe common words to fill)
while(WORDS.length < 200){
  WORDS.push("word"+(WORDS.length+1));
}

// ===== Frequency map =====
// We'll give higher score to earlier entries (100..1), clamped to 1..100
const FREQUENCY = {};
for(let i=0;i<WORDS.length;i++){
  // top item -> 100, next 99, ... down to 1
  const score = Math.max(1, 100 - i);
  FREQUENCY[WORDS[i]] = score;
}

// ===== Next word hints (hardcoded pairs; include the required list plus extras) =====
const NEXT_WORD_HINTS = {
  "THANK": ["you"],
  "GOOD": ["morning","night","bye","job"],
  "I": ["am","need","want","love","have"],
  "HOW": ["are","is","was","do"],
  "NICE": ["to","meet","day","work"],
  "MY": ["name","home","friend","family"],
  "WHAT": ["is","are","time","your"],
  "WHERE": ["is","are","am","were"],
  "HELP": ["me","please","you","needed"],
  "CAN": ["you","we","i","help"],
  "DO": ["you","we","not","like"],
  "ARE": ["you","we","they","okay"],
  "IS": ["it","he","she","okay","good"],
  "YES": ["please","sure","okay","thank"],
  "SORRY": ["for","about","i","that"]
};

// add more hints to reach about 30 pairs:
const moreHints = {
  "PLEASE": ["help","thank","wait","stop"],
  "WHERE": ["can","is","are","did"],
  "WHO": ["is","are","was","did"],
  "I'M": ["fine","tired","busy","happy"],
  "HELP": ["me","please","now","urgent"],
  "LET": ["me","us","go","try"],
  "CALL": ["me","someone","help","police"],
  "WANT": ["water","food","help","go"],
  "NEED": ["help","water","food","rest"],
  "SEE": ["you","later","now","this"]
};
Object.assign(NEXT_WORD_HINTS, moreHints);

// ====== Utility: normalize input ======
function normPrefix(letters){
  if(!letters) return "";
  return String(letters).trim().toLowerCase();
}

// ====== getSuggestions: returns up to top 3 words matching prefix ======
window.getSuggestions = function(letters){
  const prefix = normPrefix(letters);
  if(prefix.length === 0){
    // return top 3 by frequency
    const top = Object.keys(FREQUENCY)
      .sort((a,b)=>FREQUENCY[b]-FREQUENCY[a])
      .slice(0,3);
    console.log("getSuggestions(empty) ->", top);
    return top;
  }
  // filter words starting with prefix
  const matches = Object.keys(FREQUENCY).filter(w => w.toLowerCase().startsWith(prefix));
  // score: base frequency, boost exact prefix length match slightly
  matches.sort((a,b)=>{
    let sa = FREQUENCY[a], sb = FREQUENCY[b];
    // boost those with shorter remainder (i.e., closer match)
    if(a.toLowerCase() === prefix) sa += 15;
    if(b.toLowerCase() === prefix) sb += 15;
    return sb - sa;
  });
  const top3 = matches.slice(0,3);
  console.log("getSuggestions(",letters,") ->", top3);
  return top3;
};

// ====== getNextWord: return hint array or empty array ======
window.getNextWord = function(word){
  if(!word) return [];
  const W = String(word).toUpperCase();
  const hints = NEXT_WORD_HINTS[W];
  console.log("getNextWord(",word,") ->", hints || []);
  return hints ? hints.slice(0,5) : [];
};

// ====== Export check ======
console.log("nlp.js loaded -> WORDS:", WORDS.length, "FREQUENCY keys:", Object.keys(FREQUENCY).length);