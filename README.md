# Grammar Battle: Human vs AI

An exhibition game built with Next.js. A visitor and a SystemOne AI model answer
the same English grammar question. The AI answers first, in secret. The visitor
picks an answer and locks it in. Then both answers are shown with the correct
one, and each correct answer scores +1.

- 600 multiple-choice questions in `data/questions.json`, each with its correct answer and a short explanation
- AI opponent: `convai-innovations/laya` or `supersonic-labs/julia-1` through the [SystemOne inference API](https://systemonemodels.ai/docs/inference)
- Shared daily leaderboard backed by Neon Postgres; the board rolls over at midnight Nepal time

## Run locally

```bash
npm install
cp .env.example .env
```

Fill in `SYSTEMONE_API_KEY` and `DATABASE_URL` in `.env`, then run
`npm run dev`. `DATABASE_URL` should be the connection string from your Neon
project. The app creates the leaderboard table automatically the first time it
is used. For backwards compatibility, local development also accepts the
existing lowercase `database` variable.

The key goes in `SYSTEMONE_API_KEY` (`SOM_API` also works). Use an **API key**
created at https://systemonemodels.ai/settings/api. A sign-in token is
rejected with `insufficient_scope`.

## Deploy to Vercel

1. Import `biplovgautam/grammer-battle` in Vercel. The app is at the repository root, so keep **Root Directory** set to `.`. Vercel detects Next.js on its own.
2. Under **Settings → Environment Variables**, add `SYSTEMONE_API_KEY` and `DATABASE_URL` from Neon. Add `DEFAULT_MODEL` (`laya` or `julia`) if you want to change the default.
3. Deploy. Or deploy from the CLI with `npx vercel --prod`.

The leaderboard shows today's top 50 human scores. A higher human score ranks
first; ties are ordered by the time Neon recorded the score, so the earlier
player ranks higher. The day boundary is midnight in Nepal (`Asia/Kathmandu`).

## How it works

```
app/page.js               page
app/GrammarBattle.jsx     game UI (start, battle and result screens), a client component
app/globals.css           styles
app/api/config/route.js   GET  /api/config   models, key status, question count
app/api/round/route.js    GET  /api/round    picks a question, shuffles options, asks the AI,
                                             returns the question and an encrypted token holding the AI's answer
app/api/reveal/route.js   POST /api/reveal   opens the token, checks both answers, returns scores and explanation
app/api/leaderboard/route.js GET/POST /api/leaderboard reads today's scores and records completed games in Neon
lib/leaderboard.js        Neon queries and Nepal-time leaderboard ordering
lib/prompt.js             model list and how a question becomes a SystemOne "choice" request
lib/systemone.js          API call; falls back to data/ai-cache.json
lib/token.js              AES-256-GCM token, so the browser can't peek at the AI's answer
lib/questions.js          question bank (server only)
data/questions.json       questions + answers
data/ai-cache.json        saved benchmark answers (offline backup)
```

The question bank and the API key are only imported in server code
(`server-only`), so neither reaches the browser. The browser sees the correct
answer and the AI's answer only after the visitor locks in.

The daily leaderboard is shared across all visitors and stored in Neon. The
all-time "Humans vs AI" tally and the list of questions already seen are kept
in the browser. Press **Shift+R** on the start screen to reset those local
stats and the seen-question list; it does not delete the shared leaderboard.

Keys: **1–4** pick an answer · **Enter** locks it in and moves on · **M** turns sound on or off.

## Question bank

```bash
npm run questions         # regenerate data/questions.json (deterministic)
```

`scripts/generate-questions.mjs` builds the questions from templates and word
lists in which every word has only one part of speech, so each answer is correct
by construction. It adds 40 hand-written "challenge" questions. Topics: nouns,
verbs, adjectives, adverbs, prepositions, pronouns, conjunctions, interjections,
subject-verb agreement, tenses, articles, prepositions of time, comparison and
plurals.

## How well the models do (benchmark, 8 Dec 2026, all 600 questions)

| Model | How it is asked | Correct |
|---|---|---|
| Laya | one true/false check per option ("verify") | 184/600 (30.7%) |
| Julia 1 | one choice question over all options | 160/600 (26.7%) |

Most questions have 4 options, so guessing at random scores about 25%. Laya
does best on interjections (90%), verbs (59%) and adverbs (58%), and worst on
nouns and conjunctions (0%). Julia did no better than chance with any phrasing
we tried. `lib/prompt.js` sets how each model is asked.

## Before the exhibition: benchmark and offline backup

```bash
npm run benchmark -- laya 200     # model, number of questions
npm run benchmark -- julia
```

The benchmark prints the model's accuracy by topic and saves every answer to
`data/ai-cache.json`. Commit that file and redeploy. If the live API is
unreachable on the day, the game uses the saved answer and marks it "saved
answer". It never makes one up. The free plan allows 500 decisions a day.
