/**
 * Student side of a class quiz: enter the code (or scan the QR), type a name,
 * then answer one question at a time. The server keeps the answers and marks them.
 */
import type { PlayState, PublicSession } from '../lib/api';
import { HttpError, READY_DELAY_MS, api, describeQuiz, esc, missedHTML, optionsHTML, questionHTML, store } from './ui';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const cleanCode = (s: string) => {
  const c = s.trim().toUpperCase().replace(/\s+/g, '');
  return c.length === 4 && [...c].every((ch) => CODE_ALPHABET.includes(ch)) ? c : null;
};

export function mountJoin() {
  const app = document.getElementById('app')!;
  const $ = <T extends HTMLElement>(sel: string) => app.querySelector<T>(sel);

  let code: string | null = cleanCode(new URLSearchParams(location.search).get('code') ?? '');
  let session: PublicSession | null = null;
  let token: string | null = null;
  let state: PlayState | null = null;
  let ticker: ReturnType<typeof setInterval> | undefined;
  let readyAt = 0;
  let busy = false;

  const tokenKey = () => `rg:join:${code}`;
  const stopTimer = () => {
    if (ticker) clearInterval(ticker);
    ticker = undefined;
  };

  /** Run a request; on a dropped connection keep retrying, showing a notice. */
  async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await fn();
        document.getElementById('offline')?.remove();
        return r;
      } catch (e) {
        if (e instanceof HttpError) throw e;
        if (!document.getElementById('offline')) {
          const n = document.createElement('p');
          n.id = 'offline';
          n.className = 'badc';
          n.setAttribute('role', 'status');
          n.textContent = 'Connection problem. Trying again…';
          app.prepend(n);
        }
        await new Promise((r) => setTimeout(r, Math.min(10_000, 1000 * 2 ** attempt)));
      }
    }
  }

  function showError(msg: string) {
    app.innerHTML = `<h1>Class quiz</h1><div class="card"><p class="badc">${esc(msg)}</p><button data-act="restart">Enter a code</button></div>`;
  }

  // ---------- step 1: code ----------
  function codeForm(error = '', typed = '') {
    stopTimer();
    app.innerHTML = `<h1>Join a class quiz</h1><form class="card" id="code-form">
      <label>Code from the board<input id="code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="6" inputmode="text" required value="${esc(typed)}"></label>
      ${error ? `<p class="badc" role="alert">${esc(error)}</p>` : ''}
      <button>Next</button></form>`;
    $<HTMLInputElement>('#code')!.focus();
  }

  async function openSession() {
    if (!code) return codeForm();
    try {
      session = await withRetry(() => api<PublicSession>('GET', `/api/play/${code}`));
    } catch (e) {
      return codeForm(e instanceof HttpError ? e.message : 'Could not reach the quiz.', code);
    }
    history.replaceState(null, '', `?code=${code}`);
    token = store.get(tokenKey());
    if (token) return refresh();
    if (session.status !== 'open') return showError('This quiz has ended.');
    nameForm();
  }

  // ---------- step 2: name ----------
  function nameForm(error = '', typed = '') {
    const s = session!;
    app.innerHTML = `<h1>${esc(s.title)}</h1>${s.subtitle ? `<p class="mut">${esc(s.subtitle)}</p>` : ''}
      <form class="card" id="name-form"><p>${describeQuiz(s.questions, s.timer, s.topic)}</p>
      <label>Your name<input id="name" autocomplete="name" maxlength="40" required value="${esc(typed)}"></label>
      ${error ? `<p class="badc" role="alert">${esc(error)}</p>` : ''}
      <p class="mut">Your teacher will see your name and your answers. They are deleted after 30 days.</p>
      <button>Start</button></form>`;
    $<HTMLInputElement>('#name')!.focus();
  }

  async function joinAs(name: string) {
    try {
      const r = await withRetry(() => api<{ token: string }>('POST', `/api/play/${code}/join`, { name }));
      token = r.token;
      store.set(tokenKey(), token);
      await refresh();
    } catch (e) {
      nameForm(e instanceof HttpError ? e.message : 'Could not join.', name);
    }
  }

  // ---------- step 3: questions ----------
  async function refresh() {
    try {
      state = await withRetry(() => api<PlayState>('GET', `/api/play/${code}/state`, undefined, token!));
      render();
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) {
        store.del(tokenKey());
        token = null;
        return session?.status === 'open' ? nameForm(e.message) : showError(e.message);
      }
      showError(e instanceof HttpError ? e.message : 'Something went wrong.');
    }
  }

  function render() {
    stopTimer();
    busy = false;
    const s = state!;
    if (s.phase === 'done') return results(s);
    const timer = s.timer ? `<div class="bar" id="bar"><i></i></div><div class="mut time" id="left"></div>` : '';
    app.innerHTML = `<div class="mut">Question ${s.i + 1} of ${s.questions}</div>${timer}${questionHTML(s)}
      <div class="opts">${optionsHTML(s.options)}</div>`;
    readyAt = performance.now() + READY_DELAY_MS;
    if (s.timer && s.remainingMs !== null) startTimer(s.timer, s.remainingMs);
  }

  function startTimer(seconds: number, remainingMs: number) {
    const end = performance.now() + remainingMs;
    const bar = $('#bar'),
      fill = bar?.querySelector('i'),
      left = $('#left');
    const update = () => {
      const ms = Math.max(0, end - performance.now());
      if (fill) fill.style.width = `${(ms / (seconds * 1000)) * 100}%`;
      bar?.classList.toggle('low', ms <= 5000);
      if (left) left.textContent = `${Math.ceil(ms / 1000)} s left`;
      if (ms <= 0) {
        stopTimer();
        void send(-1);
      }
    };
    ticker = setInterval(update, 250);
    update();
  }

  async function send(choice: number) {
    const s = state;
    if (!s || s.phase !== 'question' || busy) return;
    if (choice >= 0 && performance.now() < readyAt) return;
    busy = true;
    stopTimer();
    app.querySelectorAll<HTMLButtonElement>('.opt').forEach((b, k) => {
      b.disabled = true;
      if (k === choice) b.classList.add('picked');
    });
    try {
      state = await withRetry(() => api<PlayState>('POST', `/api/play/${code}/answer`, { i: s.i, choice }, token!));
      render();
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) return refresh();
      showError(e instanceof HttpError ? e.message : 'Something went wrong.');
    }
  }

  function results(s: Extract<PlayState, { phase: 'done' }>) {
    const r = s.result;
    const note = s.ended && r.answered < r.questions ? '<p class="mut">Your teacher ended the quiz before you finished.</p>' : '';
    const missed = r.missed.map((q) => missedHTML(q, q.picked)).join('');
    app.innerHTML = `<h1>🏁 Well done, ${esc(r.name)}!</h1><div class="card"><h2>${r.score} points</h2>
      <p>${r.correct} of ${r.questions} correct</p>${note}<p class="mut">Your teacher has your result.</p></div>
      <h2>${missed ? 'Review these' : 'Perfect round! 🎉'}</h2>${missed}`;
  }

  // ---------- events ----------
  app.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    if (form.id === 'code-form') {
      const c = cleanCode($<HTMLInputElement>('#code')!.value);
      if (!c) return codeForm('A code has 4 letters and numbers, like K7QF.', $<HTMLInputElement>('#code')!.value);
      code = c;
      void openSession();
    } else if (form.id === 'name-form') {
      const name = $<HTMLInputElement>('#name')!.value.trim();
      if (!name) return nameForm('Type your name.');
      form.querySelector('button')!.disabled = true;
      void joinAs(name);
    }
  });

  app.addEventListener('click', (e) => {
    const el = (e.target as Element).closest<HTMLElement>('[data-act]');
    if (!el || (el as HTMLButtonElement).disabled) return;
    if (el.dataset.act === 'pick') void send(Number(el.dataset.k));
    else if (el.dataset.act === 'restart') {
      code = null;
      history.replaceState(null, '', location.pathname);
      codeForm();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (state?.phase !== 'question' || e.target !== document.body || !/^[1-6]$/.test(e.key)) return;
    const k = Number(e.key) - 1;
    if (k < state.options.length) void send(k);
  });

  void openSession();
}
