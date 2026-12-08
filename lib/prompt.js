// Shared by the app and scripts/benchmark.mjs (plain Node, no bundler).

export const API_URL = "https://api.systemonemodels.ai/v1/systemone";

// strategy:
//  "verify" - one true/false ("noul") question per option, pick the option the
//             model is most sure is true. Costs one decision per option.
//             Laya scored ~40% this way vs ~23% with a single choice question.
//  "choice" - one "choice" question over all options. One decision.
//             Julia scored ~25% (chance) with every phrasing we tried.
export const MODELS = {
  laya: { key: "laya", id: "convai-innovations/laya", label: "Laya", by: "Convai Innovations", strategy: "verify" },
  julia: { key: "julia", id: "supersonic-labs/julia-1", label: "Julia 1", by: "Supersonic Labs", strategy: "choice" },
};

// Accept either name for the key.
export function apiKey() {
  return process.env.SYSTEMONE_API_KEY || process.env.SOM_API || "";
}

const fillIn = (q, option) => q.sentence.replace("___", option);
const partOfSpeech = (q) => q.prompt.match(/is the ([\w-]+)\?/)?.[1];

function claim(q, option) {
  if (q.kind === "fill") return `This sentence is grammatically correct English: "${fillIn(q, option)}"`;
  const pos = partOfSpeech(q);
  return pos
    ? `In the sentence "${q.sentence}", the word "${option}" is used as the ${pos}.`
    : `"${option}" is the correct answer to: ${q.prompt}`;
}

// Turn one quiz question into a SystemOne request.
export function buildRequest(model, q, options) {
  if (model.strategy === "verify") {
    return {
      model: model.id,
      state: q.sentence,
      questions: Object.fromEntries(options.map((o, i) => [`o${i}`, { type: "noul", instructions: claim(q, o) }])),
    };
  }
  const fill = q.kind === "fill";
  return {
    model: model.id,
    state: fill
      ? `English grammar quiz. Sentence with a blank: "${q.sentence}"`
      : `English grammar quiz. Sentence: "${q.sentence}"`,
    questions: {
      answer: {
        type: "choice",
        instructions: fill
          ? `${q.prompt} Pick the option that makes the sentence grammatically correct when it replaces ___.`
          : `${q.prompt} Pick the word from the sentence that has this part of speech.`,
        criteria: options,
      },
    },
  };
}

// Read the model's pick out of a response. probabilities: per option, how
// likely the model thinks it is right ("verify": P(true) for each claim, so
// they need not sum to 1).
export function parseAnswer(model, options, body) {
  const answers = body?.answers || {};
  let choice = null;
  let probabilities = null;
  if (model.strategy === "verify") {
    probabilities = {};
    let best = -1;
    options.forEach((o, i) => {
      const p = answers[`o${i}`]?.noul;
      if (typeof p !== "number") return;
      probabilities[o] = p;
      if (p > best) { best = p; choice = o; }
    });
  } else {
    choice = answers.answer?.choice ?? null;
    probabilities = answers.answer?.probabilities || null;
  }
  if (!options.includes(choice)) return null;
  return {
    choice,
    probabilities,
    latency_ms: typeof body.latency_ms === "number" ? Math.round(body.latency_ms) : null,
  };
}
