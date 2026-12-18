/** /teacher/session/?code=XXXX: join code and QR for the board, live progress, results. */
import type { Dashboard } from '../lib/api';
import { HttpError, api, describeQuiz, esc, showQR } from './ui';

/** How often the dashboard refreshes while the quiz is open. */
const POLL_MS = 3000;

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

export function mountDashboard() {
  const app = document.getElementById('app')!;
  const code = (new URLSearchParams(location.search).get('code') ?? '').toUpperCase();
  const joinUrl = `${location.origin}/join/?code=${encodeURIComponent(code)}`;
  const shortUrl = `${location.host}/join`;
  let data: Dashboard | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let error = '';

  const login = () => (location.href = `/teacher/?next=${encodeURIComponent(location.pathname + location.search)}`);

  async function load() {
    clearTimeout(timer);
    try {
      data = await api<Dashboard>('GET', `/api/teacher/sessions/${encodeURIComponent(code)}`);
      error = '';
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) return login();
      if (e instanceof HttpError && e.status === 404) {
        app.innerHTML = `<a class="back" href="/teacher/">← Class quizzes</a><h1>Quiz not found</h1><p>It may have been deleted, or it is more than 30 days old.</p>`;
        return;
      }
      error = 'Connection problem. Trying again…';
    }
    render();
    // Keep refreshing while the quiz is open and this tab is visible.
    if ((!data || data.session.status === 'open') && !document.hidden) timer = setTimeout(load, POLL_MS);
  }

  function render() {
    if (!data) {
      app.innerHTML = `<p class="mut">${esc(error || 'Loading…')}</p>`;
      return;
    }
    const { session: s, players, questions } = data;
    const open = s.status === 'open';
    const finished = players.filter((p) => p.finished).length;
    const avg = players.length ? Math.round(players.reduce((t, p) => t + pct(p.correct, p.questions), 0) / players.length) : 0;
    const qn = players[0]?.questions ?? s.count;

    const playerRows = players
      .map((p) => {
        const state = p.finished ? '<span class="good">Finished</span>' : open ? 'Playing' : 'Stopped';
        const actions = [
          p.allowRejoin ? '<span class="mut">Can rejoin</span>' : open && !p.finished ? `<button class="alt small" data-act="rejoin" data-id="${p.id}" data-name="${esc(p.name)}">Let rejoin</button>` : '',
          `<button class="alt small" data-act="remove" data-id="${p.id}" data-name="${esc(p.name)}">Remove</button>`,
        ].join(' ');
        return `<tr><td>${esc(p.name)}</td><td><div class="bar thin"><i style="width:${pct(p.answered, p.questions)}%"></i></div>${p.answered} / ${p.questions}</td>
          <td>${p.correct}</td><td>${pct(p.correct, p.questions)}%</td><td>${state}</td><td>${actions}</td></tr>`;
      })
      .join('');

    const questionRows = questions
      .map(
        (q) => `<tr><td>${esc(q.q)}</td><td><div class="bar thin${pct(q.correct, q.answered) < 50 ? ' low' : ''}"><i style="width:${pct(q.correct, q.answered)}%"></i></div>${pct(q.correct, q.answered)}%</td>
          <td>${q.answered}</td><td>${q.timeouts || ''}</td></tr>`,
      )
      .join('');

    app.innerHTML = `<a class="back" href="/teacher/">← Class quizzes</a>
      <h1>${esc(s.title)}</h1><p class="mut">${describeQuiz(qn, s.timer, s.topic)} · started ${esc(new Date(s.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</p>
      ${error ? `<p class="badc" role="status">${esc(error)}</p>` : ''}
      ${
        open
          ? `<div class="card join"><div><p class="mut">Go to <b>${esc(shortUrl)}</b> and enter</p><p class="join-code" id="join-code">${esc(s.code)}</p></div>
             <div class="row actions"><button data-act="qr">Show QR code</button><button class="alt" data-act="end">End quiz</button></div></div>`
          : `<div class="card"><h2>Quiz ended</h2><p class="mut">Students can still see their own results.</p></div>`
      }
      <div class="stats"><div class="card"><b>${players.length}</b>joined</div><div class="card"><b>${finished}</b>finished</div><div class="card"><b>${avg}%</b>average</div></div>
      <h2>Students</h2>
      ${players.length ? `<div class="scroll"><table class="table"><thead><tr><th>Name</th><th>Progress</th><th>Correct</th><th>Percent</th><th>Status</th><th></th></tr></thead><tbody>${playerRows}</tbody></table></div>` : '<p class="mut">Nobody has joined yet.</p>'}
      <h2>Questions, hardest first</h2>
      ${questions.length ? `<div class="scroll"><table class="table"><thead><tr><th>Question</th><th>Correct</th><th>Answers</th><th>Timed out</th></tr></thead><tbody>${questionRows}</tbody></table></div>` : '<p class="mut">No answers yet.</p>'}
      <p class="row actions"><a class="button alt" href="/api/teacher/sessions/${esc(s.code)}/results.csv" download>Download results (CSV)</a>
      <button class="alt danger" data-act="delete">Delete this quiz and its results</button></p>`;
  }

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) return login();
      alert(e instanceof Error ? e.message : 'That did not work.');
    }
    void load();
  }

  app.addEventListener('click', (e) => {
    const el = (e.target as Element).closest<HTMLElement>('[data-act]');
    if (!el || !data) return;
    const base = `/api/teacher/sessions/${encodeURIComponent(code)}`;
    switch (el.dataset.act) {
      case 'qr':
        return showQR(joinUrl, 'Scan to join the quiz', `Or go to <b>${esc(shortUrl)}</b> and enter <b class="join-code-inline">${esc(code)}</b>`, '');
      case 'end':
        if (confirm('End the quiz now? Students who have not finished will be stopped.')) void act(() => api('POST', `${base}/end`));
        return;
      case 'rejoin':
        if (confirm(`Let ${el.dataset.name} join again from another device? They keep their answers so far.`)) void act(() => api('POST', `${base}/players/${el.dataset.id}/rejoin`));
        return;
      case 'remove':
        if (confirm(`Remove ${el.dataset.name} and their answers?`)) void act(() => api('DELETE', `${base}/players/${el.dataset.id}`));
        return;
      case 'delete':
        if (!confirm('Delete this quiz and all its results? This cannot be undone.')) return;
        api('DELETE', base)
          .then(() => (location.href = '/teacher/'))
          .catch((err) => alert(err instanceof Error ? err.message : 'That did not work.'));
        return;
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && data?.session.status === 'open') void load();
  });

  if (!/^[A-Z0-9]{4}$/.test(code)) {
    app.innerHTML = '<a class="back" href="/teacher/">← Class quizzes</a><h1>Quiz not found</h1>';
    return;
  }
  void load();
}
