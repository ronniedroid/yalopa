/** /teacher/: log in, then see recent class quizzes. */
import type { SessionSummary } from '../lib/api';
import { HttpError, api, esc } from './ui';

/** Only follow ?next= to a page on this site. */
function nextPath(): string | null {
  const next = new URLSearchParams(location.search).get('next');
  return next && /^\/(?!\/)[\w\-./?=&%]*$/.test(next) ? next : null;
}

export function mountTeacher() {
  const app = document.getElementById('app')!;

  function loginForm(error = '') {
    app.innerHTML = `<a class="back" href="/">← All reviews</a><h1>Teacher</h1>
      <form class="card" id="login"><label>Password<input id="password" type="password" autocomplete="current-password" required></label>
      ${error ? `<p class="badc" role="alert">${esc(error)}</p>` : ''}<button>Log in</button></form>`;
    app.querySelector<HTMLInputElement>('#password')!.focus();
  }

  async function sessions() {
    let list: SessionSummary[];
    try {
      list = await api<SessionSummary[]>('GET', '/api/teacher/sessions');
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) return loginForm();
      app.innerHTML = `<h1>Teacher</h1><p class="badc">${esc(e instanceof Error ? e.message : 'Could not load.')}</p>`;
      return;
    }
    const rows = list
      .map(
        (s) => `<tr><td>${esc(new Date(s.createdAt).toLocaleString())}</td><td><a href="/teacher/session/?code=${esc(s.code)}">${esc(s.title)}</a></td>
          <td>${esc(s.code)}</td><td>${s.players}</td><td>${s.status === 'open' ? 'Open' : 'Ended'}</td></tr>`,
      )
      .join('');
    app.innerHTML = `<a class="back" href="/">← All reviews</a><h1>Class quizzes</h1>
      <p class="mut">To start a new class quiz, open a review and choose <b>Class quiz</b>. Results are deleted after 30 days.</p>
      ${
        list.length
          ? `<div class="scroll"><table class="table"><thead><tr><th>Started</th><th>Review</th><th>Code</th><th>Students</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>`
          : '<div class="card"><p>No class quizzes yet.</p><a href="/">Choose a review</a></div>'
      }
      <p><button class="alt" data-act="logout">Log out</button></p>`;
  }

  app.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = app.querySelector<HTMLButtonElement>('#login button')!;
    button.disabled = true;
    try {
      await api('POST', '/api/teacher/login', { password: app.querySelector<HTMLInputElement>('#password')!.value });
      const next = nextPath();
      if (next) location.href = next;
      else void sessions();
    } catch (err) {
      loginForm(err instanceof HttpError ? err.message : 'Could not reach the server.');
    }
  });

  app.addEventListener('click', async (e) => {
    if ((e.target as Element).closest('[data-act="logout"]')) {
      await api('POST', '/api/teacher/logout').catch(() => {});
      loginForm();
    }
  });

  void sessions();
}
