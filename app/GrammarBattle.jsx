"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const ROUNDS = 10;
const SECONDS = 20;
const IDLE_MS = 45000;

// ---------- local storage (this laptop only) ----------
const store = {
  get(k, d) {
    try { return JSON.parse(localStorage.getItem("gb:" + k)) ?? d; } catch { return d; }
  },
  set(k, v) {
    try { localStorage.setItem("gb:" + k, JSON.stringify(v)); } catch {}
  },
};

// ---------- sound ----------
let actx;
let muted = false;
function beep(freqs, dur = 0.12, type = "sine") {
  if (muted) return;
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)();
    freqs.forEach((f, i) => {
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = type;
      o.frequency.value = f;
      const t = actx.currentTime + i * dur;
      g.gain.setValueAtTime(0.1, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g).connect(actx.destination);
      o.start(t);
      o.stop(t + dur);
    });
  } catch {}
}
const sfx = {
  pick: () => beep([660], 0.04),
  lock: () => beep([440, 550], 0.07),
  good: () => beep([523, 659, 784], 0.09),
  bad: () => beep([260, 196], 0.14, "triangle"),
  tick: () => beep([880], 0.025),
};

async function api(path, opts) {
  const res = await fetch(path, { cache: "no-store", ...opts });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
}

const pad = (n) => String(n).padStart(2, "0");
const pct = (p) => `${(p * 100).toFixed(p < 0.1 ? 1 : 0)}%`;

// A red-pen circle drawn around its children.
function Circled({ children }) {
  return (
    <span className="circled">
      {children}
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
        <path
          pathLength="1"
          vectorEffect="non-scaling-stroke"
          d="M10 23 C6 10 38 3 62 4 C87 5 97 13 95 22 C93 33 61 38 40 37 C15 36 3 30 6 20 C8 13 21 8 32 7"
        />
      </svg>
    </span>
  );
}

// ---------- sentence with blank / marked answer ----------
function Sentence({ text, answer }) {
  if (text.includes("___")) {
    const [before, after] = text.split("___");
    return (
      <p className="sentence">
        {before}
        <span className={"blank" + (answer ? " filled" : "")}>
          {answer ? <Circled><span style={{ color: "var(--red)" }}>{answer}</span></Circled> : " "}
        </span>
        {after}
      </p>
    );
  }
  if (answer) {
    const esc = answer.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m = text.match(new RegExp(`(^|[^A-Za-z'-])(${esc})(?![A-Za-z'-])`));
    if (m) {
      const at = m.index + m[1].length;
      return (
        <p className="sentence">
          {text.slice(0, at)}
          <Circled>{m[2]}</Circled>
          {text.slice(at + m[2].length)}
        </p>
      );
    }
  }
  return <p className="sentence">{text}</p>;
}

// ---------- one answer option ----------
function Option({ index, value, selected, result, modelLabel, onPick }) {
  const isAnswer = result && value === result.answer;
  const struck = result && !isAnswer && (value === result.human.choice || value === result.ai.choice);
  let cls = "opt";
  if (!result && selected) cls += " selected";
  if (struck) cls += " struck";
  const p = result?.ai.probabilities?.[value];
  return (
    <li>
      <button className={cls} disabled={!!result} onClick={() => onPick(value)}>
        <span className="k">{index + 1}</span>
        <span className="w">{isAnswer ? <Circled>{value}</Circled> : value}</span>
        <span className="tags">
          {result && value === result.human.choice && <span className="tag you">You</span>}
          {result && value === result.ai.choice && <span className="tag ai">{modelLabel}</span>}
        </span>
        {typeof p === "number" && (
          <span className="conf">
            <span className="lbl">{modelLabel}</span>
            <span className="bar"><i style={{ transform: `scaleX(${p})` }} /></span>
            <span className="pct">{pct(p)}</span>
          </span>
        )}
      </button>
    </li>
  );
}

function Leaderboard({ rows, limit = 8 }) {
  if (!rows.length) return <p className="empty">No games yet. Be the first name on the board.</p>;
  return (
    <table className="board">
      <thead>
        <tr><th>#</th><th>Player</th><th>Opponent</th><th className="r">Score</th></tr>
      </thead>
      <tbody>
        {rows.slice(0, limit).map((b, i) => (
          <tr key={b.id} className={b.score > b.ai ? "win" : ""}>
            <td>{i + 1}</td>
            <td>{b.name}</td>
            <td className="muted">{b.model}</td>
            <td className="r">{b.score}–{b.ai}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function GrammarBattle() {
  const [screen, setScreen] = useState("start");
  const [config, setConfig] = useState(null);
  const [configError, setConfigError] = useState(null);
  const [model, setModel] = useState(null);
  const [name, setName] = useState("");
  const [tally, setTally] = useState({ human: 0, ai: 0 });
  const [board, setBoard] = useState([]);
  const [boardError, setBoardError] = useState(null);
  const [boardLoading, setBoardLoading] = useState(true);

  const [roundNo, setRoundNo] = useState(0);
  const [scores, setScores] = useState({ human: 0, ai: 0 });
  const [current, setCurrent] = useState(null);
  const [selected, setSelected] = useState(null);
  const [result, setResult] = useState(null);
  const [timedOut, setTimedOut] = useState(false);
  const [aiState, setAiState] = useState("thinking");
  const [timeLeft, setTimeLeft] = useState(1);
  const [locking, setLocking] = useState(false);
  const [pops, setPops] = useState({ human: 0, ai: 0 });
  const [history, setHistory] = useState([]);
  const [toast, setToast] = useState(null);
  const [starting, setStarting] = useState(false);

  // Refs mirror state that timers and key handlers need to read fresh.
  const r = useRef({});
  r.current = { screen, model, current, selected, result, locking, roundNo, scores, name, config };
  const nextRef = useRef(null);
  const timerRef = useRef(null);
  const idleRef = useRef(null);
  const toastRef = useRef(null);
  const seenRef = useRef([]);
  const missesRef = useRef(0);
  const nameInput = useRef(null);
  const nextBtn = useRef(null);
  const againBtn = useRef(null);

  const showToast = useCallback((msg, ms = 4000) => {
    setToast(msg);
    clearTimeout(toastRef.current);
    toastRef.current = setTimeout(() => setToast(null), ms);
  }, []);

  const refreshBoard = useCallback(async () => {
    setTally(store.get("tally", { human: 0, ai: 0 }));
    setBoardLoading(true);
    try {
      const { scores: dailyScores } = await api("/api/leaderboard");
      setBoard(dailyScores);
      setBoardError(null);
    } catch (e) {
      setBoard([]);
      setBoardError(e.message);
    } finally {
      setBoardLoading(false);
    }
  }, []);

  // ---------- rounds ----------
  const fetchRound = useCallback((m) => {
    const seen = seenRef.current.slice(-300).join(",");
    const p = api(`/api/round?model=${encodeURIComponent(m)}&seen=${seen}`).then((d) => ({ ...d, fetchedAt: Date.now() }));
    p.catch(() => {});
    return p;
  }, []);

  const prefetch = useCallback((m = r.current.model) => {
    if (m) nextRef.current = { model: m, promise: fetchRound(m) };
  }, [fetchRound]);

  const takeRound = useCallback(async () => {
    const m = r.current.model;
    const pending = nextRef.current;
    nextRef.current = null;
    let d = pending && pending.model === m ? await pending.promise.catch(() => null) : null;
    if (!d || Date.now() - d.fetchedAt > 10 * 60 * 1000 || d.question.id === r.current.current?.question.id) {
      d = await fetchRound(m);
    }
    return d;
  }, [fetchRound]);

  const lock = useCallback(async (fromTimer = false) => {
    const { current: cur, selected: sel, result: res, locking: busy } = r.current;
    if (!cur || res || busy) return;
    clearInterval(timerRef.current);
    setLocking(true);
    sfx.lock();
    const noAnswer = fromTimer && !sel;
    let data;
    try {
      data = await api("/api/reveal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: cur.token, choice: noAnswer ? null : sel }),
      });
    } catch (e) {
      showToast("Reveal failed: " + e.message);
      setLocking(false);
      return;
    }
    setLocking(false);
    setTimedOut(noAnswer);
    setResult(data);
    setScores((s) => ({ human: s.human + data.human.points, ai: s.ai + data.ai.points }));
    setPops((p) => ({ human: p.human + data.human.points, ai: p.ai + data.ai.points }));
    setHistory((h) => [...h, { sentence: cur.question.sentence, answer: data.answer, human: data.human.correct, ai: data.ai.correct }]);
    (data.human.correct ? sfx.good : sfx.bad)();
    if (data.ai.choice) missesRef.current = 0;
    else if (++missesRef.current >= 2) showToast("The AI is not answering. Check the API key and model status.", 6000);
    setTimeout(() => nextBtn.current?.focus(), 50);
  }, [showToast]);

  const startTimer = useCallback(() => {
    clearInterval(timerRef.current);
    const deadline = Date.now() + SECONDS * 1000;
    let lastSec = SECONDS;
    setTimeLeft(1);
    timerRef.current = setInterval(() => {
      const left = Math.max(0, deadline - Date.now());
      setTimeLeft(left / (SECONDS * 1000));
      const sec = Math.ceil(left / 1000);
      if (sec !== lastSec && sec <= 5 && sec > 0) sfx.tick();
      lastSec = sec;
      if (left <= 0) {
        clearInterval(timerRef.current);
        lock(true);
      }
    }, 100);
  }, [lock]);

  const loadRound = useCallback(async (n) => {
    setRoundNo(n);
    setCurrent(null);
    setSelected(null);
    setResult(null);
    setTimedOut(false);
    setAiState("thinking");
    clearInterval(timerRef.current);
    setTimeLeft(1);

    let d;
    for (let attempt = 0; ; attempt++) {
      try {
        d = await takeRound();
        break;
      } catch (e) {
        showToast(`Could not load a question (${e.message}). Retrying…`);
        await new Promise((res) => setTimeout(res, Math.min(2000 * (attempt + 1), 8000)));
      }
    }
    seenRef.current = [...seenRef.current, d.question.id].slice(-500);
    store.set("seen", seenRef.current);
    setCurrent(d);

    // The AI already answered on the server. Show a short "thinking" beat, then "sealed".
    const beat = Math.min(1200, Math.max(500, d.ai.latency_ms || 600));
    setTimeout(() => {
      if (r.current.current !== d) return;
      setAiState(d.ai.ready ? "sealed" : "down");
    }, beat);

    prefetch();
    startTimer();
  }, [takeRound, prefetch, startTimer, showToast]);

  // ---------- screens ----------
  const backToStart = useCallback(() => {
    clearTimeout(idleRef.current);
    clearInterval(timerRef.current);
    setName("");
    refreshBoard();
    setScreen("start");
    setTimeout(() => nameInput.current?.focus(), 50);
  }, [refreshBoard]);

  const startGame = useCallback(async () => {
    if (!r.current.config || !r.current.model) return;
    setStarting(true);
    setScores({ human: 0, ai: 0 });
    setPops({ human: 0, ai: 0 });
    setHistory([]);
    missesRef.current = 0;
    setScreen("game");
    await loadRound(1);
    setStarting(false);
  }, [loadRound]);

  const endGame = useCallback(async () => {
    clearInterval(timerRef.current);
    const { scores: s, name: n, model: m, config: cfg } = r.current;
    const label = cfg.models.find((x) => x.key === m)?.label || "AI";
    const t = store.get("tally", { human: 0, ai: 0 });
    store.set("tally", { human: t.human + s.human, ai: t.ai + s.ai });
    s.human >= s.ai ? sfx.good() : sfx.bad();
    setScreen("end");
    setTimeout(() => againBtn.current?.focus(), 50);
    clearTimeout(idleRef.current);
    idleRef.current = setTimeout(backToStart, IDLE_MS);
    try {
      await api("/api/leaderboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: n.trim() || "Player", score: s.human, aiScore: s.ai, model: label }),
      });
      await refreshBoard();
    } catch (e) {
      setBoardError(e.message);
      showToast("Score not saved to leaderboard: " + e.message, 6000);
    }
  }, [backToStart, refreshBoard, showToast]);

  const advance = useCallback(() => {
    if (r.current.roundNo >= ROUNDS) endGame();
    else loadRound(r.current.roundNo + 1);
  }, [endGame, loadRound]);

  const pick = useCallback((value) => {
    if (r.current.result || r.current.locking || !r.current.current) return;
    setSelected(value);
    sfx.pick();
  }, []);

  const chooseModel = useCallback((key) => {
    setModel(key);
    store.set("model", key);
    prefetch(key);
  }, [prefetch]);

  // ---------- boot ----------
  useEffect(() => {
    muted = store.get("muted", false);
    seenRef.current = store.get("seen", []);
    refreshBoard();
    api("/api/config")
      .then((cfg) => {
        setConfig(cfg);
        const saved = store.get("model", null);
        const m = cfg.models.some((x) => x.key === saved) ? saved : cfg.defaultModel;
        setModel(m);
        prefetch(m);
      })
      .catch((e) => setConfigError(e.message));
    nameInput.current?.focus();
    return () => {
      clearInterval(timerRef.current);
      clearTimeout(idleRef.current);
    };
  }, [refreshBoard, prefetch]);

  // ---------- keyboard ----------
  useEffect(() => {
    function onKey(e) {
      const s = r.current;
      if (e.key === "Enter") {
        e.preventDefault();
        if (s.screen === "start") startGame();
        else if (s.screen === "end") backToStart();
        else if (!s.result && s.selected) lock(false);
        else if (s.result) advance();
        return;
      }
      if (s.screen === "game" && !s.result && /^[1-9]$/.test(e.key)) {
        const opt = s.current?.question.options[Number(e.key) - 1];
        if (opt) pick(opt);
      }
      if (e.target.tagName === "INPUT") return;
      if (e.key === "m" || e.key === "M") {
        muted = !muted;
        store.set("muted", muted);
        showToast(muted ? "Sound off" : "Sound on", 1200);
      }
      // Organiser reset: Shift+R on the start screen
      if (s.screen === "start" && e.key === "R" && e.shiftKey && confirm("Reset local stats and used questions in this browser?")) {
        store.set("tally", { human: 0, ai: 0 });
        store.set("seen", []);
        seenRef.current = [];
        refreshBoard();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [startGame, backToStart, lock, advance, pick, showToast, refreshBoard]);

  const modelInfo = config?.models.find((x) => x.key === model);
  const modelLabel = modelInfo?.label || "AI";
  const playerName = name.trim() || "Player";
  const q = current?.question;

  return (
    <div className="page">
      <header className="masthead">
        <span className="title">Grammar Battle</span>
        <span className="mono muted mid">Human vs machine · English grammar</span>
        <span className="mono muted">
          {screen === "game" ? `Question ${pad(roundNo)} / ${ROUNDS}` : (
            <a
              className="systemone-link"
              href="https://systemonemodels.ai/system-one-models"
              target="_blank"
              rel="noopener noreferrer"
            >
              SystemOne models
            </a>
          )}
        </span>
      </header>

      {screen === "start" && (
        <main className="cover">
          <section className="cover-main">
            <h1 className="headline">Can you beat a machine at <em>grammar?</em></h1>
            <p className="lede">
              Ten questions. You and an AI answer the same one. The AI commits first, in secret; you lock in
              your answer, then both are marked.
            </p>

            <label className="field">
              <span className="mono muted">Your name</span>
              <input
                ref={nameInput}
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={18}
                placeholder="write it here"
                autoComplete="off"
              />
            </label>

            <div className="field">
              <span className="mono muted">Opponent</span>
              <div className="opponents" role="radiogroup">
                {config?.models.map((m) => (
                  <button key={m.key} type="button" role="radio" aria-checked={m.key === model} className="opponent" onClick={() => chooseModel(m.key)}>
                    <span className="dot" />
                    <span><span className="nm">{m.label}</span><span className="by">{m.by}</span></span>
                    <span className="acc">
                      {m.benchmark ? `${Math.round((100 * m.benchmark.correct) / m.benchmark.total)}% in testing` : ""}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="start-row">
              <button className="btn" onClick={startGame} disabled={!config || starting}>
                Begin <kbd>Enter</kbd>
              </button>
              {configError ? (
                <span className="status warn">Server unreachable: {configError}</span>
              ) : !config ? (
                <span className="status">Connecting…</span>
              ) : config.live ? (
                <span className="status">{config.questions} questions · key set</span>
              ) : (
                <span className="status warn">No API key set: AI uses saved answers only</span>
              )}
            </div>

            <p className="rules">A right answer scores one point. Both of you can score on the same question. Twenty seconds each.</p>
          </section>

          <aside className="cover-side">
            <div>
              <div className="mono muted" style={{ marginBottom: 10 }}>All games on this browser</div>
              <div className="ledger">
                <div className="h"><div className="mono muted">Humans</div><div className="n">{tally.human}</div></div>
                <div><div className="mono muted">Machines</div><div className="n">{tally.ai}</div></div>
              </div>
            </div>
            <div>
              <div className="mono muted" style={{ marginBottom: 10 }}>Today's leaderboard · Nepal time</div>
              {boardError ? (
                <p className="status warn">{boardError}</p>
              ) : boardLoading ? (
                <p className="status">Loading leaderboard…</p>
              ) : (
                <Leaderboard rows={board} />
              )}
            </div>
          </aside>
        </main>
      )}

      {screen === "game" && (
        <>
          <div className={"timer" + (timeLeft < 0.25 && !result ? " low" : "")}>
            <i style={{ transform: `scaleX(${result ? 0 : timeLeft})` }} />
          </div>
          <main className="desk">
            <aside className="side human">
              <span className="mono muted">Human</span>
              <span className="who">{playerName}</span>
              <span className="score">{scores.human}</span>
              {pops.human > 0 && <span key={"h" + pops.human + roundNo} className="plus">+1</span>}
            </aside>

            <section className="paper">
              {!q ? (
                <p className="prompt">Setting the next question…</p>
              ) : (
                <>
                  <div className="q-head mono">
                    <span>§ {q.topic}</span>
                    <span>{["", "Easy", "Medium", "Hard"][q.difficulty]}</span>
                  </div>
                  <p className="prompt">{q.prompt}</p>
                  <Sentence text={q.sentence} answer={result?.answer} />
                  <ol className={"options" + (result ? " revealed" : "")}>
                    {q.options.map((opt, i) => (
                      <Option key={opt} index={i} value={opt} selected={selected === opt} result={result} modelLabel={modelLabel} onPick={pick} />
                    ))}
                  </ol>

                  {result && (
                    <div className="marking">
                      <div>
                        <div className="mono muted">You</div>
                        <div className={"v " + (result.human.correct ? "ok" : "no")}>
                          {timedOut ? "Time ran out" : `${result.human.correct ? "✓" : "✗"} ${result.human.choice}`}
                        </div>
                      </div>
                      <div>
                        <div className="mono muted">{result.ai.model}</div>
                        {result.ai.choice ? (
                          <>
                            <div className={"v " + (result.ai.correct ? "ok" : "no")}>
                              {result.ai.correct ? "✓" : "✗"} {result.ai.choice}
                            </div>
                            <div className="sub">
                              {[
                                result.ai.latency_ms != null ? `${result.ai.latency_ms} ms` : null,
                                result.ai.source === "cache" ? "saved answer" : null,
                              ].filter(Boolean).join(" · ")}
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="v no">No answer</div>
                            <div className="sub">AI unreachable</div>
                          </>
                        )}
                      </div>
                      <div>
                        <div className="mono muted">Why</div>
                        <div className="why"><b>{result.answer}.</b> {result.why}</div>
                      </div>
                    </div>
                  )}

                  <div className="actions">
                    {!result ? (
                      <button className="btn" disabled={!selected || locking} onClick={() => lock(false)}>
                        Lock answer <kbd>Enter</kbd>
                      </button>
                    ) : (
                      <button ref={nextBtn} className="btn" onClick={advance}>
                        {roundNo >= ROUNDS ? "See result" : "Next question"} <kbd>Enter</kbd>
                      </button>
                    )}
                    <span className="hint">Press 1–4 to choose · Enter to confirm</span>
                  </div>
                </>
              )}
            </section>

            <aside className="side ai">
              <span className="mono muted">Machine</span>
              <span className="who">{modelLabel}</span>
              <span className="score">{scores.ai}</span>
              {pops.ai > 0 && <span key={"a" + pops.ai + roundNo} className="plus">+1</span>}
              {aiState === "thinking" && <span className="ai-status thinking">Thinking</span>}
              {aiState === "sealed" && (
                <span className="ai-status sealed">
                  Answer sealed
                  {current?.ai.latency_ms != null && <><br />in {current.ai.latency_ms} ms</>}
                  {current?.ai.source === "cache" && <><br />(saved answer)</>}
                </span>
              )}
              {aiState === "down" && <span className="ai-status down">Unavailable<br />this round</span>}
            </aside>
          </main>
        </>
      )}

      {screen === "end" && (
        <main className="final">
          <section className="final-main">
            <span className="mono muted">Final score</span>
            <div className="big-score">
              <div><span className="n h">{scores.human}</span><span className="cap">{playerName}</span></div>
              <span className="dash">–</span>
              <div><span className="n">{scores.ai}</span><span className="cap">{modelLabel}</span></div>
            </div>
            <h2 className="verdict">
              {scores.human > scores.ai ? <>You beat <em>{modelLabel}.</em></> : scores.human < scores.ai ? <><em>{modelLabel}</em> wins this one.</> : <>A draw.</>}
            </h2>
            <div className="start-row">
              <button ref={againBtn} className="btn" onClick={backToStart}>
                Next player <kbd>Enter</kbd>
              </button>
            </div>
          </section>
          <aside className="recap">
            <div className="mono muted" style={{ marginBottom: 10 }}>Question by question</div>
            <table className="board">
              <thead>
                <tr><th>#</th><th>Answer</th><th className="r">You</th><th className="r">{modelLabel}</th></tr>
              </thead>
              <tbody>
                {history.map((h, i) => (
                  <tr key={i}>
                    <td className="s">{i + 1}</td>
                    <td>{h.answer}</td>
                    <td className={"r " + (h.human ? "ok" : "no")}>{h.human ? "✓" : "✗"}</td>
                    <td className={"r " + (h.ai ? "ok" : "no")}>{h.ai ? "✓" : "✗"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </aside>
        </main>
      )}

      <footer className="site-footer">
        Built with 🎀 by <strong>Sudikshya Dhakal</strong> · Horizon EBS Kapilvastu
      </footer>

      <div className={"toast" + (toast ? " show" : "")} role="status">{toast}</div>
    </div>
  );
}
