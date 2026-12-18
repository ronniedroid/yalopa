import { renderSVG } from 'uqr';
import type { Quiz } from '../lib/schema';
import {
  ALL,
  SOLO_POINTS,
  STEAL_POINTS,
  TEAM_POINTS,
  TIMER_CHOICES,
  buildRound,
  countChoices,
  decodeClassQuiz,
  encodeClassQuiz,
  pool,
  soloScore,
  type RoundQuestion,
  type Settings,
  type SoloLogEntry,
} from '../lib/game';

const SHAPES = ['▲', '◆', '●', '■', '★', '⬟'];
/** Clicks this soon after a question appears are ignored (stops a double tap answering the next question). */
const READY_DELAY_MS = 300;
/** In quiz mode, how long the chosen answer stays highlighted before the next question. */
const ADVANCE_DELAY_MS = 450;
/** Saved games older than this are thrown away. */
const MAX_AGE_MS = 6 * 60 * 60 * 1000;

type Phase = 'question' | 'feedback' | 'done';
interface Feedback {
  picked: number;
  msg: string;
}
interface Common {
  v: 1;
  qs: RoundQuestion[];
  i: number;
  /** Seconds per question; 0 = no timer. */
  timer: number;
  /** When the current question's time runs out (epoch ms), or null. */
  deadline: number | null;
  phase: Phase;
  fb?: Feedback;
}
interface TeamGame extends Common {
  kind: 'team';
  teams: { n: string; s: number }[];
  turn: number;
  steal: boolean;
  dimmed: number[];
}
interface SoloGame extends Common {
  kind: 'solo';
  /** Class quiz (from a QR code): settings locked, explanations at the end, no replay. */
  cls: boolean;
  /** Show the explanation after every answer. */
  review: boolean;
  name: string;
  log: SoloLogEntry[];
}
type Game = TeamGame | SoloGame;

const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const store = {
  get(key: string): any {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage full or blocked: the game still works, it just won't survive a refresh */
    }
  },
  del(key: string) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  },
};

export function mount() {
  const app = document.getElementById('app')!;
  const quiz = JSON.parse(document.getElementById('quiz-data')!.textContent!) as Quiz;
  const id = app.dataset.id!;
  const view = app.dataset.view as 'host' | 'play';
  const prefsKey = 'rg:prefs';
  const teamKey = `rg:${id}:team`;
  const practiceKey = `rg:${id}:practice`;
  const classSettings = view === 'play' ? decodeClassQuiz(location.search, quiz) : null;
  const classKey = classSettings ? `rg:${id}:class:${encodeClassQuiz(classSettings)}` : '';

  let G: Game | null = null;
  let gameKey = '';
  let ticker: ReturnType<typeof setInterval> | undefined;
  let readyAt = 0;

  // ---------- persistence ----------
  const save = () => {
    if (G && gameKey) store.set(gameKey, { ...G, savedAt: Date.now() });
  };
  const load = <K extends Game['kind']>(key: string, kind: K): Extract<Game, { kind: K }> | null => {
    const g = store.get(key);
    const fresh = g && typeof g.savedAt === 'number' && Date.now() - g.savedAt < MAX_AGE_MS;
    const valid = fresh && g.v === 1 && g.kind === kind && Array.isArray(g.qs) && g.qs.length > 0 && Number.isInteger(g.i);
    if (!valid) {
      if (g) store.del(key);
      return null;
    }
    return g as Extract<Game, { kind: K }>;
  };
  const prefs = (): { teams?: number; timer?: number } => store.get(prefsKey) ?? {};
  const setPrefs = (p: { teams?: number; timer?: number }) => store.set(prefsKey, { ...prefs(), ...p });

  // ---------- small helpers ----------
  const $ = <T extends HTMLElement>(sel: string) => app.querySelector<T>(sel);
  const topicLabel = (t: string) => (t === ALL ? 'All topics' : quiz.topics[t] ?? t);
  const playUrl = (query = '') => `${location.origin}/${id}/play/${query ? `?${query}` : ''}`;
  const header = (back: boolean) =>
    `${back ? '<a class="back" href="/">← All reviews</a>' : ''}<h1>${esc(quiz.title)}</h1>${quiz.subtitle ? `<p class="mut">${esc(quiz.subtitle)}</p>` : ''}`;
  const describe = (s: Settings) => {
    const size = pool(quiz, s.topic).length;
    const n = s.count > 0 ? Math.min(s.count, size) : size;
    return `${n} questions · ${s.timer ? `${s.timer} seconds each` : 'no time limit'} · ${esc(topicLabel(s.topic))}`;
  };

  // ---------- settings form ----------
  const hasTopics = Object.keys(quiz.topics).length > 0;
  const topicField = () =>
    hasTopics
      ? `<label>Topics<select id="topic"><option value="${ALL}">All topics (${quiz.questions.length})</option>${Object.entries(quiz.topics)
          .map(([k, v]) => `<option value="${esc(k)}">${esc(v)} (${pool(quiz, k).length})</option>`)
          .join('')}</select></label>`
      : '';
  const countOptions = (topic: string) => {
    const size = pool(quiz, topic).length;
    const choices = countChoices(size);
    const preferred = choices.includes(15) ? 15 : 0;
    return choices.map((n) => `<option value="${n}"${n === preferred ? ' selected' : ''}>${n || `All (${size})`}</option>`).join('');
  };
  const timerField = () => {
    const current = prefs().timer ?? 0;
    return `<label>Timer per question<select id="timer">${TIMER_CHOICES.map(
      (t) => `<option value="${t}"${t === current ? ' selected' : ''}>${t ? `${t} seconds` : 'Off'}</option>`,
    ).join('')}</select></label>`;
  };
  const settingsFields = () =>
    `${topicField()}<label>Questions<select id="count">${countOptions(ALL)}</select></label>${timerField()}`;
  const readSettings = (): Settings => {
    const topic = $<HTMLSelectElement>('#topic')?.value ?? ALL;
    const count = Number($<HTMLSelectElement>('#count')!.value);
    const timer = Number($<HTMLSelectElement>('#timer')!.value);
    setPrefs({ timer });
    return { topic, count, timer };
  };

  // ---------- views: teacher ----------
  function hostHome(): void {
    stop();
    const saved = load(teamKey, 'team');
    const resume =
      saved && saved.phase !== 'done'
        ? `<div class="card"><h2>Game in progress</h2><p>Question ${saved.i + 1} of ${saved.qs.length} · ${saved.teams.length} teams</p>
           <button data-act="resume-team">Resume</button> <button class="alt" data-act="discard-team">Discard</button></div>`
        : '';
    const link = playUrl();
    app.innerHTML = `${header(true)}${resume}
      <div class="row">
        <div class="card"><h2>Team game</h2><p>One screen for the whole class. Teams take turns; a wrong answer can be stolen by the next team.</p><button data-act="team-setup">Set up teams</button></div>
        <div class="card"><h2>Class quiz</h2><p>Students scan a QR code and answer on their own phones. Each phone gets the questions and choices in a different order.</p><button data-act="class-setup">Set up quiz</button></div>
      </div>
      <div class="card"><h2>Practice at home</h2><p>Share this link. Students play alone and see an explanation after every answer.</p>
        <div class="copy"><input id="practice-link" readonly value="${esc(link)}"><button class="alt" data-act="copy" data-target="#practice-link">Copy</button><button class="alt" data-act="qr" data-url="${esc(link)}" data-title="Practice at home">QR</button></div></div>`;
  }

  function teamSetup() {
    const current = prefs().teams ?? 3;
    app.innerHTML = `${header(false)}<h2>Team game</h2><div class="card"><div class="row">
      <label>Teams<select id="teams">${[2, 3, 4, 5, 6, 7, 8].map((n) => `<option${n === current ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      ${settingsFields()}</div>
      <button data-act="team-start">Start</button> <button class="alt" data-act="home">Back</button></div>`;
  }

  function classSetup() {
    app.innerHTML = `${header(false)}<h2>Class quiz</h2><div class="card"><div class="row">${settingsFields()}</div>
      <p class="mut">Explanations are shown at the end of the quiz.</p>
      <button data-act="class-qr">Show QR code</button> <button class="alt" data-act="home">Back</button></div>`;
  }

  function startTeam() {
    const n = Number($<HTMLSelectElement>('#teams')!.value);
    setPrefs({ teams: n });
    const s = readSettings();
    gameKey = teamKey;
    G = {
      v: 1,
      kind: 'team',
      qs: buildRound(quiz, s),
      i: 0,
      timer: s.timer,
      deadline: null,
      phase: 'question',
      teams: Array.from({ length: n }, (_, k) => ({ n: `Team ${k + 1}`, s: 0 })),
      turn: 0,
      steal: false,
      dimmed: [],
    };
    save();
    render();
  }

  // ---------- views: student ----------
  function playHome(): void {
    stop();
    if (classSettings) {
      const saved = load(classKey, 'solo');
      if (saved) {
        G = saved;
        gameKey = classKey;
        return render();
      }
      app.innerHTML = `${header(false)}<div class="card"><h2>Class quiz</h2><p>${describe(classSettings)}</p>
        <label>Your name<input id="name" autocomplete="name" maxlength="40" required></label>
        <p id="name-error" class="badc" hidden>Type your name so your teacher knows whose result it is.</p>
        <button data-act="class-start">Start</button></div>`;
      return;
    }
    const saved = load(practiceKey, 'solo');
    const resume =
      saved && saved.phase !== 'done'
        ? `<div class="card"><h2>Continue?</h2><p>You were on question ${saved.i + 1} of ${saved.qs.length}.</p>
           <button data-act="resume-practice">Continue</button> <button class="alt" data-act="discard-practice">Start over</button></div>`
        : '';
    app.innerHTML = `${header(false)}${resume}<div class="card"><h2>Practice</h2><div class="row">
      <label>Your name<input id="name" autocomplete="name" maxlength="40" placeholder="Name"></label>${settingsFields()}</div>
      <label>Mode<select id="mode"><option value="review">Review: explanation after every answer</option><option value="quiz">Quiz: explanations at the end</option></select></label>
      <button data-act="practice-start">Start</button></div>`;
  }

  function startSolo(cls: boolean) {
    const nameInput = $<HTMLInputElement>('#name')!;
    const name = nameInput.value.trim();
    if (cls && !name) {
      $('#name-error')!.hidden = false;
      nameInput.focus();
      return;
    }
    const s = cls ? classSettings! : readSettings();
    gameKey = cls ? classKey : practiceKey;
    G = {
      v: 1,
      kind: 'solo',
      cls,
      review: !cls && $<HTMLSelectElement>('#mode')!.value === 'review',
      name: name || 'Player',
      qs: buildRound(quiz, s),
      i: 0,
      timer: s.timer,
      deadline: null,
      phase: 'question',
      log: [],
    };
    save();
    render();
  }

  // ---------- playing ----------
  function render(): void {
    stop();
    if (!G) return view === 'host' ? hostHome() : playHome();
    if (G.phase === 'done') return G.kind === 'team' ? teamEnd(G) : soloEnd(G);
    const g = G;
    const q = g.qs[g.i]!;
    const fb = g.phase === 'feedback' ? g.fb : undefined;
    const top =
      g.kind === 'team'
        ? `<div class="teams">${g.teams
            .map((t, k) => `<div class="team${k === g.turn ? ' on' : ''}">${esc(t.n)}<b>${t.s}</b></div>`)
            .join('')}</div><p>${fb ? '' : g.steal ? `🔁 Steal chance for <b>${esc(g.teams[g.turn]!.n)}</b> (${STEAL_POINTS} points)` : `🎯 <b>${esc(g.teams[g.turn]!.n)}</b> to answer (${TEAM_POINTS} points)`}</p>`
        : `<div class="mut">Score <b>${soloScore(g.log)}</b></div>`;
    const timer = g.timer && !fb ? `<div class="bar" id="bar"><i></i></div><div class="mut time" id="left"></div>` : '';
    const opts = q.options
      .map((o, k) => {
        let cls = '';
        if (fb) cls = k === q.answer ? ' right' : k === fb.picked ? ' wrong' : ' dim';
        else if (g.kind === 'team' && g.dimmed.includes(k)) cls = ' dim';
        const off = fb || cls ? ' disabled' : '';
        return `<button class="opt c${k}${cls}" data-act="pick" data-k="${k}"${off}><b>${SHAPES[k]}</b> ${esc(o)}</button>`;
      })
      .join('');
    const feedback = fb
      ? `<div class="card"><h2>${fb.msg}</h2><p>${esc(q.explain)}</p><button data-act="next" id="next">${g.i + 1 < g.qs.length ? 'Next question' : 'See results'}</button></div>`
      : '';
    const quit = g.kind === 'team' || !g.cls ? `<button class="alt" data-act="quit">${g.kind === 'team' ? 'End game' : 'Quit'}</button>` : '';
    app.innerHTML = `<div class="mut">Question ${g.i + 1} of ${g.qs.length}</div>${top}${timer}
      <div class="q">${esc(q.q)}</div>${q.code ? `<pre class="code">${esc(q.code)}</pre>` : ''}
      <div class="opts">${opts}</div><div id="fb">${feedback}</div><p>${quit}</p>`;
    readyAt = performance.now() + READY_DELAY_MS;
    if (fb) $<HTMLButtonElement>('#next')?.focus();
    else startTimer();
  }

  function startTimer() {
    const g = G;
    if (!g || g.phase !== 'question' || !g.timer) return;
    if (g.deadline === null) {
      g.deadline = Date.now() + g.timer * 1000;
      save();
    }
    const bar = $('#bar'),
      fill = bar?.querySelector('i'),
      left = $('#left');
    const update = () => {
      const ms = Math.max(0, g.deadline! - Date.now());
      if (fill) fill.style.width = `${(ms / (g.timer * 1000)) * 100}%`;
      bar?.classList.toggle('low', ms <= 5000);
      if (left) left.textContent = `${Math.ceil(ms / 1000)} s left`;
      if (ms <= 0) {
        stop();
        answer(-1);
      }
    };
    ticker = setInterval(update, 250);
    update();
  }

  function stop() {
    if (ticker) clearInterval(ticker);
    ticker = undefined;
  }

  /** k = chosen option, or -1 when time ran out. */
  function answer(k: number) {
    const g = G;
    if (!g || g.phase !== 'question') return;
    if (k >= 0 && performance.now() < readyAt) return;
    stop();
    const q = g.qs[g.i]!;
    const ok = k === q.answer;
    g.deadline = null;

    if (g.kind === 'team') {
      const t = g.teams[g.turn]!;
      if (ok) {
        const pts = g.steal ? STEAL_POINTS : TEAM_POINTS;
        t.s += pts;
        return showFeedback(g, k, `✅ ${esc(t.n)} scores ${pts}!`);
      }
      if (!g.steal && g.teams.length > 1) {
        g.steal = true;
        g.turn = (g.turn + 1) % g.teams.length;
        if (k >= 0) g.dimmed.push(k);
        save();
        return render();
      }
      return showFeedback(g, k, k < 0 ? '⏱ Time is up. Nobody got it.' : '❌ Nobody got it.');
    }

    g.log.push({ picked: k, ok });
    if (g.review) return showFeedback(g, k, ok ? `✅ +${SOLO_POINTS} points` : k < 0 ? '⏱ Time is up' : '❌ Not quite');

    // Quiz mode: no feedback now. Save the move first, then show the next question after a short pause.
    g.i++;
    g.phase = g.i < g.qs.length ? 'question' : 'done';
    save();
    app.querySelectorAll<HTMLButtonElement>('.opt').forEach((b, j) => {
      b.disabled = true;
      if (j === k) b.classList.add('picked');
    });
    setTimeout(render, k < 0 ? 0 : ADVANCE_DELAY_MS);
  }

  function showFeedback(g: Game, picked: number, msg: string) {
    g.phase = 'feedback';
    g.fb = { picked, msg };
    save();
    render();
  }

  function next() {
    const g = G;
    if (!g || g.phase !== 'feedback') return;
    g.i++;
    delete g.fb;
    if (g.kind === 'team') {
      g.steal = false;
      g.dimmed = [];
      g.turn = g.i % g.teams.length;
    }
    g.phase = g.i < g.qs.length ? 'question' : 'done';
    save();
    render();
  }

  function teamEnd(g: TeamGame) {
    const ranked = [...g.teams].sort((a, b) => b.s - a.s);
    app.innerHTML = `<h1>🏆 Final scores</h1>${ranked
      .map((t, k) => `<div class="card"><h2>${['🥇', '🥈', '🥉'][k] ?? '🎖️'} ${esc(t.n)}: ${t.s} points</h2></div>`)
      .join('')}<button data-act="new-team">New game</button> <a class="back" href="/">All reviews</a>`;
  }

  function soloEnd(g: SoloGame) {
    const correct = g.log.filter((x) => x.ok).length;
    const n = g.qs.length;
    const score = soloScore(g.log);
    const date = new Date(typeof (g as any).savedAt === 'number' ? (g as any).savedAt : Date.now()).toLocaleDateString();
    const code = `${quiz.title} | ${g.name} | ${score} pts | ${correct}/${n} correct | ${date}`;
    const missed = g.qs
      .map((q, i) => ({ q, e: g.log[i] }))
      .filter((x) => x.e && !x.e.ok)
      .map(
        ({ q, e }) => `<div class="card"><b>${esc(q.q)}</b>${q.code ? `<pre class="code">${esc(q.code)}</pre>` : ''}
          ${e!.picked >= 0 ? `<p class="badc">✘ ${esc(q.options[e!.picked])}</p>` : '<p class="badc">⏱ Time ran out</p>'}
          <p class="good">✔ ${esc(q.options[q.answer])}</p><p class="mut">${esc(q.explain)}</p></div>`,
      )
      .join('');
    app.innerHTML = `<h1>🏁 Well done, ${esc(g.name)}!</h1><div class="card"><h2>${score} points</h2><p>${correct} of ${n} correct</p>
      <p class="mut">Result code (show your teacher):</p>
      <div class="copy"><input id="result" readonly value="${esc(code)}"><button class="alt" data-act="copy" data-target="#result">Copy</button></div></div>
      <h2>${missed ? 'Review these' : 'Perfect round! 🎉'}</h2>${missed}
      ${g.cls ? '' : '<button data-act="again">Play again</button>'}`;
  }

  // ---------- QR overlay ----------
  function showQR(url: string, title: string, detail = '') {
    closeQR();
    const box = document.createElement('div');
    box.className = 'qr';
    box.id = 'qr';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', title);
    const local = /^(localhost|127\.|\[::1\])/.test(location.hostname)
      ? '<p class="badc">This is a local address: phones cannot open it. Use the deployed site in class.</p>'
      : '';
    box.innerHTML = `<h1>${esc(title)}</h1>${detail ? `<p>${detail}</p>` : ''}<div class="code-box">${renderSVG(url, { border: 1 })}</div>
      <div class="url">${esc(url.replace(/^https?:\/\//, ''))}</div>${local}<button data-act="close-qr">Close</button>`;
    box.addEventListener('click', (e) => {
      if ((e.target as Element).closest('[data-act="close-qr"]')) closeQR();
    });
    document.body.append(box);
    box.querySelector<HTMLButtonElement>('button')!.focus();
  }
  function closeQR() {
    document.getElementById('qr')?.remove();
  }

  async function copy(target: string, button: HTMLElement) {
    const input = document.querySelector<HTMLInputElement>(target);
    if (!input) return;
    try {
      await navigator.clipboard.writeText(input.value);
      button.textContent = 'Copied';
    } catch {
      input.select();
    }
  }

  // ---------- events ----------
  app.addEventListener('change', (e) => {
    const el = e.target as HTMLElement;
    if (el.id === 'topic') $('#count')!.innerHTML = countOptions((el as HTMLSelectElement).value);
  });

  app.addEventListener('click', (e) => {
    const el = (e.target as Element).closest<HTMLElement>('[data-act]');
    if (!el || (el as HTMLButtonElement).disabled) return;
    switch (el.dataset.act) {
      case 'pick':
        return answer(Number(el.dataset.k));
      case 'next':
        return next();
      case 'home':
        return hostHome();
      case 'team-setup':
        return teamSetup();
      case 'team-start':
        return startTeam();
      case 'resume-team':
        G = load(teamKey, 'team');
        gameKey = teamKey;
        return render();
      case 'discard-team':
        store.del(teamKey);
        return hostHome();
      case 'new-team':
        store.del(teamKey);
        G = null;
        return teamSetup();
      case 'class-setup':
        return classSetup();
      case 'class-qr': {
        const s = readSettings();
        return showQR(playUrl(encodeClassQuiz(s)), 'Scan to join the quiz', describe(s));
      }
      case 'qr':
        return showQR(el.dataset.url!, el.dataset.title ?? '');
      case 'copy':
        return void copy(el.dataset.target!, el);
      case 'class-start':
        return startSolo(true);
      case 'practice-start':
        return startSolo(false);
      case 'resume-practice':
        G = load(practiceKey, 'solo');
        gameKey = practiceKey;
        return render();
      case 'discard-practice':
        store.del(practiceKey);
        return playHome();
      case 'again':
        store.del(practiceKey);
        G = null;
        return playHome();
      case 'quit': {
        const what = G?.kind === 'team' ? 'End this game? Scores will be lost.' : 'Quit this practice round?';
        if (!confirm(what)) return;
        store.del(gameKey);
        G = null;
        return render();
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return closeQR();
    if (!G || document.getElementById('qr') || e.target !== document.body) return;
    if (G.phase === 'question' && /^[1-6]$/.test(e.key)) {
      const k = Number(e.key) - 1;
      const b = app.querySelector<HTMLButtonElement>(`.opt[data-k="${k}"]`);
      if (b && !b.disabled) answer(k);
    } else if (G.phase === 'feedback' && e.key === 'Enter') next();
  });

  render();
}
