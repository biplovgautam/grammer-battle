// Generates data/questions.json: a bank of multiple-choice grammar questions.
//
// Every templated question is correct by construction: each word in a template
// slot comes from a word list of a single, unambiguous part of speech, and
// every distractor is checked to be wrong for that frame. A small hand-written
// "challenge" set adds trickier questions (words whose part of speech changes
// with use).
//
// Run:  node scripts/generate-questions.mjs [targetCount]
// Same seed -> same file, so the bank is reproducible.

import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const TARGET = Number(process.argv[2] || 600);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// ---------- deterministic randomness ----------
let seed = 20261208;
function rand() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);

// ---------- word lists (each word has one clear part of speech here) ----------
const ADJ = ["brave", "tiny", "clever", "hungry", "beautiful", "angry", "quiet", "happy",
  "old", "shiny", "lazy", "curious", "gentle", "noisy", "proud", "sleepy", "friendly",
  "tall", "kind", "little", "honest", "playful", "smart", "busy"];
const SUBJ_NOUN = ["boy", "girl", "farmer", "teacher", "dog", "cat", "monkey", "baby",
  "king", "doctor", "student", "rabbit", "sailor", "child", "parrot", "soldier", "queen",
  "puppy", "driver", "elephant"];
const VERB_PAST = ["walked", "jumped", "danced", "slept", "waited", "sat", "played",
  "rested", "stood", "laughed", "sang", "cried", "hid", "smiled", "talked", "shouted"];
const ADV = ["slowly", "quickly", "happily", "quietly", "loudly", "carefully",
  "suddenly", "proudly", "softly", "calmly", "silently", "patiently", "nervously"];
const PREP = ["near", "behind", "under", "beside", "inside", "around"];
const PLACE = ["river", "house", "tree", "bridge", "garden", "school", "market",
  "wall", "temple", "hill", "pond", "gate"];

const NAMES = [
  ["Ram", "m"], ["Sita", "f"], ["Hari", "m"], ["Gita", "f"], ["Anish", "m"], ["Priya", "f"],
  ["Rohan", "m"], ["Maya", "f"], ["Arjun", "m"], ["Asha", "f"], ["Bikash", "m"], ["Sabina", "f"],
  ["Suman", "m"], ["Anita", "f"], ["Kiran", "m"], ["Puja", "f"],
];
const PRON = { m: { subj: "he", obj: "him", poss: "his", refl: "himself", pp: "his" },
               f: { subj: "she", obj: "her", poss: "her", refl: "herself", pp: "hers" } };

const POS_EXPLAIN = {
  noun: (w) => `"${w}" names a person, animal, place or thing, so it is a noun.`,
  verb: (w) => `"${w}" shows the action in the sentence, so it is a verb.`,
  adjective: (w, n) => `"${w}" describes the ${n}, so it is an adjective.`,
  adverb: (w, v) => `"${w}" tells us how the action "${v}" happened, so it is an adverb.`,
  preposition: (w, n) => `"${w}" shows where the action happened in relation to the ${n}, so it is a preposition.`,
  pronoun: (w, n) => `"${w}" takes the place of the noun "${n}", so it is a pronoun.`,
  conjunction: (w) => `"${w}" joins two parts of the sentence, so it is a conjunction.`,
  interjection: (w) => `"${w}" expresses a sudden feeling, so it is an interjection.`,
};

const out = [];
const seen = new Set();
function add(q) {
  const key = q.sentence + "|" + q.prompt;
  if (seen.has(key)) return false;
  const opts = new Set(q.options.map((o) => o.toLowerCase()));
  if (opts.size !== q.options.length) throw new Error("duplicate options: " + key);
  if (!q.options.includes(q.answer)) throw new Error("answer not in options: " + key);
  seen.add(key);
  out.push(q);
  return true;
}

// ---------- 1. Parts of speech: identify the X ----------
function posQuestion() {
  const adj = pick(ADJ), noun = pick(SUBJ_NOUN), verb = pick(VERB_PAST), adv = pick(ADV),
    prep = pick(PREP), place = pick(PLACE);
  const sentence = `The ${adj} ${noun} ${verb} ${adv} ${prep} the ${place}.`;
  const target = pick(["noun", "verb", "adjective", "adverb", "preposition"]);
  const words = { adjective: adj, noun: rand() < 0.5 ? noun : place, verb, adverb: adv, preposition: prep };
  const answer = words[target];
  // Distractors: other parts of speech from the same sentence (never the second noun).
  const others = Object.entries(words).filter(([k]) => k !== target).map(([, w]) => w);
  const distractors = shuffle(others).slice(0, 3);
  const explain = {
    noun: POS_EXPLAIN.noun(answer),
    verb: POS_EXPLAIN.verb(answer),
    adjective: POS_EXPLAIN.adjective(answer, noun),
    adverb: POS_EXPLAIN.adverb(answer, verb),
    preposition: POS_EXPLAIN.preposition(answer, place),
  }[target];
  const difficulty = { noun: 1, verb: 1, adjective: 1, adverb: 2, preposition: 2 }[target];
  return {
    topic: target, kind: "identify", difficulty,
    prompt: `Which word is the ${target}?`,
    sentence, options: shuffle([answer, ...distractors]), answer, why: explain,
  };
}

const STATE_ADJ = ["tired", "sleepy", "sick", "exhausted"];
const FUN_VERB = ["play", "dance", "swim", "sing", "paint"];
function pronConjQuestion() {
  const [name, g] = pick(NAMES);
  const p = PRON[g].subj;
  const adj = pick(STATE_ADJ);
  const frames = [
    { s: `${name} was very ${adj}, so ${p} went to bed early.`, conj: "so", verb: "went", adv: "very", extra: "early" },
    { s: `${name} stayed at home because ${p} was ${adj}.`, conj: "because", verb: "stayed", adv: null, extra: "home" },
    { s: `${name} wanted to ${pick(FUN_VERB)}, but ${p} was too ${adj}.`, conj: "but", verb: "wanted", adv: "too", extra: null },
  ];
  const f = pick(frames);
  const target = pick(["pronoun", "conjunction"]);
  let answer, distractors, why;
  if (target === "pronoun") {
    answer = p;
    distractors = [name, f.conj, adj];
    why = POS_EXPLAIN.pronoun(p, name);
  } else {
    answer = f.conj;
    distractors = [p, f.verb, adj];
    why = POS_EXPLAIN.conjunction(f.conj);
  }
  return {
    topic: target, kind: "identify", difficulty: 2,
    prompt: `Which word is the ${target}?`,
    sentence: f.s, options: shuffle([answer, ...distractors]), answer, why,
  };
}

const INTERJECTIONS = [
  ["Wow", "The", "team", "won", "the", "match"],
  ["Oops", "I", "dropped", "my", "pencil"],
  ["Hurray", "We", "passed", "the", "exam"],
  ["Ouch", "The", "needle", "hurt", "my", "finger"],
  ["Alas", "The", "old", "tree", "fell", "down"],
  ["Hey", "Your", "bag", "is", "open"],
  ["Oh", "The", "bus", "left", "early"],
  ["Bravo", "You", "sang", "beautifully"],
  ["Yikes", "A", "snake", "crawled", "past"],
  ["Hooray", "The", "holidays", "begin", "tomorrow"],
];
// [interjection, ...sentence words] with chosen distractors that are clearly not interjections
const INTERJ_DISTRACT = {
  Wow: ["team", "won", "match"], Oops: ["dropped", "my", "pencil"],
  Hurray: ["passed", "exam", "We"], Ouch: ["needle", "hurt", "finger"],
  Alas: ["old", "tree", "fell"], Hey: ["bag", "is", "open"],
  Oh: ["bus", "left", "early"], Bravo: ["You", "sang", "beautifully"],
  Yikes: ["snake", "crawled", "past"], Hooray: ["holidays", "begin", "tomorrow"],
};
function interjectionQuestions() {
  for (const [ij, ...rest] of INTERJECTIONS) {
    const sentence = `${ij}! ${rest.join(" ")}${ij === "Hey" ? "." : rest.at(-1) === "past" ? "." : "."}`
      .replace(/\s+\./, ".");
    add({
      topic: "interjection", kind: "identify", difficulty: 2,
      prompt: "Which word is the interjection?",
      sentence, options: shuffle([ij, ...INTERJ_DISTRACT[ij]]), answer: ij,
      why: POS_EXPLAIN.interjection(ij),
    });
  }
}

// ---------- 2. Fill in the blank ----------
// verb: [base, 3rd-person-s, -ing, past participle, past, object phrase]
const VERBS = [
  ["go", "goes", "going", "gone", "went", "to school"],
  ["eat", "eats", "eating", "eaten", "ate", "rice"],
  ["drink", "drinks", "drinking", "drunk", "drank", "milk"],
  ["write", "writes", "writing", "written", "wrote", "a letter"],
  ["ride", "rides", "riding", "ridden", "rode", "a bicycle"],
  ["speak", "speaks", "speaking", "spoken", "spoke", "English"],
  ["sing", "sings", "singing", "sung", "sang", "a song"],
  ["take", "takes", "taking", "taken", "took", "the bus"],
  ["draw", "draws", "drawing", "drawn", "drew", "pictures"],
  ["swim", "swims", "swimming", "swum", "swam", "in the pond"],
];
const SING_SUBJ = () => {
  const r = rand();
  if (r < 0.4) return pick(NAMES)[0];
  if (r < 0.7) return pick(["He", "She", "It"].slice(0, 2));
  return pick(["My brother", "My sister", "The teacher", "Our neighbour", "The girl", "The boy"]);
};
const PLUR_SUBJ = () => pick(["They", "We", "I", "You", "My friends", "The children", "The students", "My parents"]);
const BE = (s) => (s === "I" ? "am" : ["They", "We", "You"].includes(s) || /s$|children|people/.test(s) ? "are" : "is");

function agreementQuestion() {
  const [base, s3, ing, pp, , obj] = pick(VERBS);
  const singular = rand() < 0.55;
  const subj = singular ? SING_SUBJ() : PLUR_SUBJ();
  const answer = singular ? s3 : base;
  return {
    topic: "subject-verb agreement", kind: "fill", difficulty: 2,
    prompt: "Choose the correct word to fill in the blank.",
    sentence: `${subj} ___ ${obj} every day.`,
    options: shuffle([s3, base, ing, pp]), answer,
    why: singular
      ? `"${subj}" is singular, so in the simple present the verb takes -s/-es: "${s3}".`
      : `"${subj}" ${subj === "I" || subj === "You" ? "takes" : "is plural, so it takes"} the base form of the verb in the simple present: "${base}".`,
  };
}

function tenseQuestion() {
  const [base, s3, ing, pp, past, obj] = pick(VERBS);
  const singular = rand() < 0.5;
  const subj = singular ? SING_SUBJ() : PLUR_SUBJ();
  const mode = pick(["past", "future", "continuous"]);
  if (mode === "past") {
    return {
      topic: "tense", kind: "fill", difficulty: 2,
      prompt: "Choose the correct word to fill in the blank.",
      sentence: `${subj} ___ ${obj} yesterday.`,
      options: shuffle([past, `will ${base}`, ing, pp]), answer: past,
      why: `"Yesterday" tells us the action is finished, so we use the simple past: "${past}".`,
    };
  }
  if (mode === "future") {
    return {
      topic: "tense", kind: "fill", difficulty: 2,
      prompt: "Choose the correct word to fill in the blank.",
      sentence: `${subj} ___ ${obj} tomorrow.`,
      options: shuffle([`will ${base}`, past, pp, ing]), answer: `will ${base}`,
      why: `"Tomorrow" points to the future, so we use "will" + base verb: "will ${base}".`,
    };
  }
  const be = BE(subj);
  const wrongBe = be === "is" ? "are" : "is";
  return {
    topic: "tense", kind: "fill", difficulty: 2,
    prompt: "Choose the correct word to fill in the blank.",
    sentence: `Look! ${subj} ___ ${obj} right now.`,
    options: shuffle([`${be} ${ing}`, `${wrongBe} ${ing}`, s3 === base ? past : (singular ? s3 : base), past]),
    answer: `${be} ${ing}`,
    why: `"Look!" and "right now" show the action is happening now, so we use the present continuous: "${subj} ${be} ${ing}".`,
  };
}

// a / an: [noun phrase, correct article, reason]
const ARTICLE_NOUNS = [
  ["apple", "an", "starts with a vowel sound"],
  ["egg", "an", "starts with a vowel sound"],
  ["orange", "an", "starts with a vowel sound"],
  ["umbrella", "an", "starts with a vowel sound"],
  ["elephant", "an", "starts with a vowel sound"],
  ["owl", "an", "starts with a vowel sound"],
  ["onion", "an", "starts with a vowel sound"],
  ["ant", "an", "starts with a vowel sound"],
  ["igloo", "an", "starts with a vowel sound"],
  ["honest man", "an", "starts with a vowel sound (the 'h' in honest is silent)"],
  ["banana", "a", "starts with a consonant sound"],
  ["book", "a", "starts with a consonant sound"],
  ["cat", "a", "starts with a consonant sound"],
  ["pen", "a", "starts with a consonant sound"],
  ["horse", "a", "starts with a consonant sound"],
  ["mango", "a", "starts with a consonant sound"],
  ["university", "a", "starts with a 'yoo' (consonant) sound, even though it begins with the letter u"],
  ["uniform", "a", "starts with a 'yoo' (consonant) sound, even though it begins with the letter u"],
  ["one-rupee coin", "a", "starts with a 'w' (consonant) sound, even though it begins with the letter o"],
  ["European city", "a", "starts with a 'yoo' (consonant) sound, even though it begins with the letter E"],
];
function articleQuestions() {
  const frames = ["I can see ___ {n} in the picture.", "There is ___ {n} in this story.", "My cousin drew ___ {n} yesterday."];
  for (const [n, art, reason] of ARTICLE_NOUNS) {
    for (const f of frames) {
      const tricky = /university|uniform|one-rupee|European|honest/.test(n);
      add({
        topic: "articles", kind: "fill", difficulty: tricky ? 3 : 1,
        prompt: "Choose the correct article to fill in the blank.",
        sentence: f.replace("{n}", n),
        options: shuffle(["a", "an", "some"]), answer: art,
        why: `We use "${art}" because "${n}" ${reason}. "Some" is not used with a single countable noun.`,
      });
    }
  }
}

// in / on / at with time
const TIMES = [
  ["7 o'clock", "at", "an exact clock time"], ["noon", "at", "a point in the day"],
  ["midnight", "at", "a point in the day"], ["night", "at", "the fixed phrase 'at night'"],
  ["Monday", "on", "a day of the week"], ["Friday", "on", "a day of the week"],
  ["my birthday", "on", "a particular day"], ["New Year's Day", "on", "a particular day"],
  ["15 March", "on", "a date"],
  ["July", "in", "a month"], ["December", "in", "a month"], ["2027", "in", "a year"],
  ["the morning", "in", "a part of the day"], ["the evening", "in", "a part of the day"],
  ["winter", "in", "a season"], ["summer", "in", "a season"],
];
function prepTimeQuestions() {
  const frames = ["The party is ___ {t}.", "Our exam starts ___ {t}.", "We will meet ___ {t}."];
  for (const [t, p, reason] of TIMES) {
    for (const f of frames) {
      add({
        topic: "prepositions of time", kind: "fill", difficulty: 2,
        prompt: "Choose the correct preposition to fill in the blank.",
        sentence: f.replace("{t}", t),
        options: shuffle(["in", "on", "at", "of"]), answer: p,
        why: `We use "${p}" with ${reason}: "${p} ${t}".`,
      });
    }
  }
}

// comparatives / superlatives: [adj, comparative, superlative, wrongComp, wrongSup]
const COMPARE = [
  ["tall", "taller", "tallest", "more tall", "most tall"],
  ["short", "shorter", "shortest", "more short", "most short"],
  ["fast", "faster", "fastest", "more fast", "most fast"],
  ["strong", "stronger", "strongest", "more strong", "most strong"],
  ["big", "bigger", "biggest", "more big", "most big"],
  ["small", "smaller", "smallest", "more small", "most small"],
  ["old", "older", "oldest", "more old", "most old"],
  ["kind", "kinder", "kindest", "more kind", "most kind"],
  ["good", "better", "best", "gooder", "goodest"],
  ["bad", "worse", "worst", "badder", "baddest"],
  ["beautiful", "more beautiful", "most beautiful", "beautifuler", "beautifullest"],
  ["intelligent", "more intelligent", "most intelligent", "intelligenter", "intelligentest"],
  ["famous", "more famous", "most famous", "famouser", "famousest"],
  ["careful", "more careful", "most careful", "carefuler", "carefullest"],
];
function compareQuestions() {
  for (const [adj, comp, sup, wComp, wSup] of COMPARE) {
    const [a, b] = shuffle(NAMES).slice(0, 2).map((n) => n[0]);
    const [c] = shuffle(NAMES).slice(0, 1).map((n) => n[0]);
    const long = comp.startsWith("more");
    const irregular = adj === "good" || adj === "bad";
    add({
      topic: "comparison", kind: "fill", difficulty: irregular || long ? 3 : 2,
      prompt: "Choose the correct word to fill in the blank.",
      sentence: `${a} is ___ than ${b}.`,
      options: shuffle([comp, sup, wComp, adj]), answer: comp,
      why: `"Than" compares two people, so we use the comparative form: "${comp}".` +
        (irregular ? ` "${cap(adj)}" is irregular.` : long ? " Long adjectives use \"more\"." : ""),
    });
    add({
      topic: "comparison", kind: "fill", difficulty: irregular || long ? 3 : 2,
      prompt: "Choose the correct word to fill in the blank.",
      sentence: `${c} is the ___ student in our class.`,
      options: shuffle([sup.replace(/^most /, "most "), comp, wSup, adj]), answer: sup,
      why: `"The ... in our class" compares one person with the whole group, so we use the superlative: "the ${sup}".` +
        (irregular ? ` "${cap(adj)}" is irregular.` : long ? " Long adjectives use \"most\"." : ""),
    });
  }
}

// plurals: [singular, plural, wrong1, wrong2, frame]
const PLURALS = [
  ["child", "children", "childs", "childrens", "I saw three ___ in the park."],
  ["mouse", "mice", "mouses", "mices", "The cat chased two ___ into the kitchen."],
  ["tooth", "teeth", "tooths", "teeths", "Brush your ___ every morning."],
  ["foot", "feet", "foots", "feets", "My ___ hurt after the long walk."],
  ["man", "men", "mans", "mens", "Four ___ were waiting at the bus stop."],
  ["woman", "women", "womans", "womens", "Five ___ won the race."],
  ["goose", "geese", "gooses", "geeses", "Some ___ were swimming in the lake."],
  ["box", "boxes", "boxs", "boxies", "We packed our books in two ___."],
  ["baby", "babies", "babys", "babyes", "The two ___ were sleeping."],
  ["leaf", "leaves", "leafs", "leafes", "Many ___ fall in autumn."],
  ["knife", "knives", "knifes", "knive", "Put the ___ in the drawer."],
  ["sheep", "sheep", "sheeps", "sheepes", "The farmer has ten ___."],
  ["bus", "buses", "bus's", "busies", "Three ___ arrived at the station."],
  ["city", "cities", "citys", "cityes", "Kathmandu and Pokhara are big ___."],
  ["potato", "potatoes", "potatos", "potatoies", "Mother bought five ___."],
  ["fish", "fish", "fishs", "fishies", "We saw many ___ in the pond."],
];
function pluralQuestions() {
  for (const [sg, pl, w1, w2, frame] of PLURALS) {
    const options = sg === pl ? [pl, w1, w2, sg + "en"] : [pl, w1, w2, sg];
    add({
      topic: "plurals", kind: "fill", difficulty: ["sheep", "fish", "geese", "knife", "leaf"].includes(sg) ? 3 : 2,
      prompt: "Choose the correct plural to fill in the blank.",
      sentence: frame, options: shuffle(options), answer: pl,
      why: sg === pl
        ? `"${cap(sg)}" stays the same in the plural: one ${sg}, many ${pl}.`
        : `The plural of "${sg}" is "${pl}".`,
    });
  }
}

function pronounFillQuestion() {
  const [name, g] = pick(NAMES);
  const P = PRON[g];
  const r = rand();
  if (r < 0.34) {
    return {
      topic: "pronoun usage", kind: "fill", difficulty: 2,
      prompt: "Choose the correct pronoun to fill in the blank.",
      sentence: `${name} is my best friend. I like ___ very much.`,
      options: shuffle([P.obj, P.subj, P.pp, P.refl]), answer: P.obj,
      why: `The pronoun is the object of "like", so we use the object pronoun "${P.obj}".`,
    };
  }
  if (r < 0.67) {
    return {
      topic: "pronoun usage", kind: "fill", difficulty: 2,
      prompt: "Choose the correct pronoun to fill in the blank.",
      sentence: `This bag belongs to ${name}. It is ___ bag.`,
      options: shuffle(g === "m" ? [P.poss, P.subj, P.obj, P.refl] : [P.poss, P.subj, P.pp, P.refl]),
      answer: P.poss,
      why: `We need a possessive word before the noun "bag", so we use "${P.poss}".`,
    };
  }
  return {
    topic: "pronoun usage", kind: "fill", difficulty: 3,
    prompt: "Choose the correct pronoun to fill in the blank.",
    sentence: `${name} looked at ___ in the mirror.`,
    options: shuffle([P.refl, P.obj, P.subj, g === "m" ? "hisself" : "herselves"]), answer: P.refl,
    why: `The person doing the action and receiving it is the same (${name}), so we use the reflexive pronoun "${P.refl}".`,
  };
}

// ---------- 3. Hand-written challenge questions ----------
// Words whose part of speech depends on how they are used.
const CHALLENGE = [
  ["She runs fast every morning.", "Which word is the adverb?", ["fast", "runs", "She", "morning"], "fast", "\"Fast\" tells us how she runs, so here it is an adverb."],
  ["He drove a fast car.", "Which word is the adjective?", ["fast", "drove", "car", "He"], "fast", "\"Fast\" describes the car, so here it is an adjective."],
  ["Please light the candle.", "Which word is the verb?", ["light", "candle", "Please", "the"], "light", "\"Light\" is the action we are asked to do, so here it is a verb."],
  ["This bag is very light.", "Which word is the adjective?", ["light", "bag", "very", "is"], "light", "\"Light\" describes the bag, so here it is an adjective."],
  ["The light in the room is bright.", "Which word is the noun?", ["light", "bright", "in", "is"], "light", "\"Light\" is the thing that is bright, so here it is a noun."],
  ["We watch the match every Sunday.", "Which word is the verb?", ["watch", "match", "every", "We"], "watch", "\"Watch\" is the action, so here it is a verb."],
  ["My watch stopped working.", "Which word is the noun?", ["watch", "stopped", "My", "working"], "watch", "\"Watch\" is the thing that stopped, so here it is a noun."],
  ["She works hard every day.", "Which word is the adverb?", ["hard", "works", "every", "day"], "hard", "\"Hard\" tells us how she works, so here it is an adverb."],
  ["The exam was hard.", "Which word is the adjective?", ["hard", "exam", "was", "The"], "hard", "\"Hard\" describes the exam, so here it is an adjective."],
  ["He came after lunch.", "Which word is the preposition?", ["after", "came", "lunch", "He"], "after", "\"After\" links \"lunch\" to the action and is followed by a noun, so here it is a preposition."],
  ["He came after we had left.", "Which word is the conjunction?", ["after", "came", "left", "we"], "after", "\"After\" joins two clauses (each with its own verb), so here it is a conjunction."],
  ["She has a friendly smile.", "Which word is the adjective?", ["friendly", "smile", "has", "She"], "friendly", "\"Friendly\" ends in -ly but describes the noun \"smile\", so it is an adjective, not an adverb."],
  ["The early bird catches the worm.", "Which word is the adjective?", ["early", "bird", "catches", "worm"], "early", "\"Early\" describes the bird, so here it is an adjective."],
  ["We reached the station early.", "Which word is the adverb?", ["early", "reached", "station", "We"], "early", "\"Early\" tells us when we reached, so here it is an adverb."],
  ["Swimming keeps you very healthy.", "Which word is the noun?", ["Swimming", "keeps", "very", "healthy"], "Swimming", "\"Swimming\" is the name of an activity and the subject of the sentence, so here it is a noun (a gerund)."],
  ["Everyone enjoyed the show.", "Which word is the pronoun?", ["Everyone", "enjoyed", "show", "the"], "Everyone", "\"Everyone\" stands for all the people, so it is a pronoun."],
  ["Neither of the answers ___ correct.", "Choose the correct word to fill in the blank.", ["is", "are", "were", "be"], "is", "In formal grammar \"neither\" is singular, so it takes \"is\"."],
  ["Each of the boys ___ a pencil.", "Choose the correct word to fill in the blank.", ["has", "have", "having", "are having"], "has", "\"Each\" is singular, so the verb is \"has\"."],
  ["The news ___ good today.", "Choose the correct word to fill in the blank.", ["is", "are", "were", "be"], "is", "\"News\" looks plural but is uncountable and singular, so we use \"is\"."],
  ["Mathematics ___ my favourite subject.", "Choose the correct word to fill in the blank.", ["is", "are", "were", "have"], "is", "\"Mathematics\" is a single subject, so it takes the singular verb \"is\"."],
  ["My scissors ___ very sharp.", "Choose the correct word to fill in the blank.", ["are", "is", "was", "has"], "are", "\"Scissors\" is always plural, so it takes \"are\"."],
  ["She has lived here ___ 2019.", "Choose the correct word to fill in the blank.", ["since", "for", "from", "at"], "since", "We use \"since\" with a starting point in time (2019)."],
  ["She has lived here ___ five years.", "Choose the correct word to fill in the blank.", ["for", "since", "from", "at"], "for", "We use \"for\" with a length of time (five years)."],
  ["If I ___ a bird, I would fly.", "Choose the correct word to fill in the blank.", ["were", "am", "is", "be"], "were", "In an imaginary (unreal) condition we use \"were\" for all subjects."],
  ["The book is ___ the table.", "Choose the correct word to fill in the blank.", ["on", "at", "of", "since"], "on", "Something resting on a surface is \"on\" it."],
  ["I have ___ bread left.", "Choose the correct word to fill in the blank.", ["a little", "a few", "many", "a"], "a little", "\"Bread\" is uncountable, so we use \"a little\", not \"a few\"."],
  ["There are ___ apples in the basket.", "Choose the correct word to fill in the blank.", ["a few", "a little", "much", "an"], "a few", "\"Apples\" is countable and plural, so we use \"a few\"."],
  ["He is good ___ mathematics.", "Choose the correct word to fill in the blank.", ["at", "in", "on", "of"], "at", "We say \"good at\" a subject or skill."],
  ["She is afraid ___ dogs.", "Choose the correct word to fill in the blank.", ["of", "from", "with", "at"], "of", "We say \"afraid of\" something."],
  ["Neither Ram nor his friends ___ late.", "Choose the correct word to fill in the blank.", ["were", "was", "is", "has"], "were", "With \"neither ... nor\", the verb agrees with the nearer subject, \"friends\" (plural), so \"were\"."],
  ["Hari, along with his sisters, ___ to school.", "Choose the correct word to fill in the blank.", ["goes", "go", "going", "are going"], "goes", "The real subject is \"Hari\" (singular); \"along with his sisters\" does not change it, so \"goes\"."],
  ["I ___ my homework already.", "Choose the correct word to fill in the blank.", ["have finished", "finish", "will finish", "finishing"], "have finished", "\"Already\" with a finished action that matters now uses the present perfect: \"have finished\"."],
  ["By the time we arrived, the train ___.", "Choose the correct word to fill in the blank.", ["had left", "leaves", "has left", "will leave"], "had left", "The train left before another past action (we arrived), so we use the past perfect: \"had left\"."],
  ["Who ___ this beautiful picture?", "Choose the correct word to fill in the blank.", ["painted", "paint", "painting", "painten"], "painted", "The picture already exists, so the question uses the simple past \"painted\"."],
  ["This is the boy ___ won the prize.", "Choose the correct word to fill in the blank.", ["who", "which", "whom", "whose"], "who", "\"Who\" refers to a person and is the subject of \"won\"."],
  ["This is the pen ___ I bought yesterday.", "Choose the correct word to fill in the blank.", ["which", "who", "whom", "whose"], "which", "\"Which\" refers to a thing (the pen)."],
  ["The girl ___ bag was stolen is crying.", "Choose the correct word to fill in the blank.", ["whose", "who", "which", "whom"], "whose", "\"Whose\" shows possession (the girl's bag)."],
  ["Both Sita and Gita ___ good singers.", "Choose the correct word to fill in the blank.", ["are", "is", "was", "has"], "are", "Two subjects joined by \"both ... and\" are plural, so \"are\"."],
  ["Five kilometres ___ a long distance to walk.", "Choose the correct word to fill in the blank.", ["is", "are", "were", "have"], "is", "A distance is treated as one amount, so it takes the singular verb \"is\"."],
  ["One of my friends ___ in Pokhara.", "Choose the correct word to fill in the blank.", ["lives", "live", "living", "are living"], "lives", "The subject is \"one\" (singular), not \"friends\", so \"lives\"."],
];
function challengeQuestions() {
  for (const [sentence, prompt, options, answer, why] of CHALLENGE) {
    const fill = sentence.includes("___");
    // Skip malformed entries rather than ship them.
    if (new Set(options).size !== options.length || !options.includes(answer)) continue;
    add({
      topic: "challenge", kind: fill ? "fill" : "identify", difficulty: 3,
      prompt, sentence, options: shuffle(options), answer, why,
    });
  }
}

// ---------- build ----------
interjectionQuestions();
articleQuestions();
prepTimeQuestions();
compareQuestions();
pluralQuestions();
challengeQuestions();

// Fill the rest from the open-ended generators, balanced by weight.
const generators = [
  [posQuestion, 5], [pronConjQuestion, 2], [agreementQuestion, 2],
  [tenseQuestion, 2], [pronounFillQuestion, 1],
];
const pool = generators.flatMap(([g, w]) => Array(w).fill(g));
let guard = 0;
while (out.length < TARGET && guard++ < TARGET * 50) add(pick(pool)());

const final = shuffle(out).map((q, i) => ({ id: i + 1, ...q }));
mkdirSync(join(root, "data"), { recursive: true });
writeFileSync(join(root, "data", "questions.json"), JSON.stringify(final, null, 1) + "\n");

const byTopic = {};
for (const q of final) byTopic[q.topic] = (byTopic[q.topic] || 0) + 1;
console.log(`Wrote ${final.length} questions to data/questions.json`);
console.table(byTopic);
