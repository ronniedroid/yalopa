/** Browser helpers shared by the game, join and teacher pages. */
import { renderSVG } from 'uqr';

/** Dot patterns that mark options 1–6 (one dot, a colon, a triangle, a square, then dice five and six), so they don't rely on colour alone. */
const DOTS: [number, number][][] = [
  [[12, 12]],
  [[12, 6], [12, 18]],
  [[12, 5], [5, 18], [19, 18]],
  [[6, 6], [18, 6], [6, 18], [18, 18]],
  [[6, 6], [18, 6], [12, 12], [6, 18], [18, 18]],
  [[6, 5], [18, 5], [6, 12], [18, 12], [6, 19], [18, 19]],
];

export function dotsSVG(k: number): string {
  const dots = DOTS[k] ?? [];
  return `<svg class="dots" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${dots.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.2"/>`).join('')}</svg>`;
}
/** Clicks this soon after a question appears are ignored (stops a double tap answering the next question). */
export const READY_DELAY_MS = 300;

export const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const store = {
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
      /* storage full or blocked: things still work, they just won't survive a refresh */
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

/** The buttons for a question's options. `cls(k)` adds classes such as ' right' or ' dim'. */
export function optionsHTML(options: string[], cls: (k: number) => string = () => '', disabled: (k: number) => boolean = () => false): string {
  return options
    .map((o, k) => {
      const c = cls(k);
      return `<button class="opt c${k}${c}" data-act="pick" data-k="${k}"${disabled(k) ? ' disabled' : ''}>${dotsSVG(k)}<span>${esc(o)}</span></button>`;
    })
    .join('');
}

export function questionHTML(q: { q: string; code?: string }): string {
  return `<div class="q">${esc(q.q)}</div>${q.code ? `<pre class="code">${esc(q.code)}</pre>` : ''}`;
}

/** A missed question on a results screen. picked: chosen index, -1 = time ran out, null = not answered. */
export function missedHTML(q: { q: string; code?: string; options: string[]; answer: number; explain: string }, picked: number | null): string {
  const yours =
    picked === null ? '<p class="mut">Not answered</p>' : picked < 0 ? '<p class="badc">⏱ Time ran out</p>' : `<p class="badc">✘ ${esc(q.options[picked])}</p>`;
  return `<div class="card"><b>${esc(q.q)}</b>${q.code ? `<pre class="code">${esc(q.code)}</pre>` : ''}${yours}
    <p class="good">✔ ${esc(q.options[q.answer])}</p><p class="mut">${esc(q.explain)}</p></div>`;
}

const isLocal = () => /^(localhost|127\.|\[::1\])/.test(location.hostname);

/** Full-screen QR code. `detail` is trusted HTML. */
export function showQR(url: string, title: string, detail = '', caption = url.replace(/^https?:\/\//, '')) {
  closeQR();
  const box = document.createElement('div');
  box.className = 'qr';
  box.id = 'qr';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', title);
  const local = isLocal() ? '<p class="badc">This is a local address: phones cannot open it. Use the deployed site in class.</p>' : '';
  box.innerHTML = `<h1>${esc(title)}</h1>${detail ? `<p>${detail}</p>` : ''}<div class="code-box">${renderSVG(url, { border: 1 })}</div>
    <div class="url">${esc(caption)}</div>${local}<button data-act="close-qr">Close</button>`;
  box.addEventListener('click', (e) => {
    if ((e.target as Element).closest('[data-act="close-qr"]')) closeQR();
  });
  document.body.append(box);
  box.querySelector<HTMLButtonElement>('button')!.focus();
}

export function closeQR() {
  document.getElementById('qr')?.remove();
}

addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeQR();
});

export async function copyFrom(target: string, button: HTMLElement) {
  const input = document.querySelector<HTMLInputElement>(target);
  if (!input) return;
  try {
    await navigator.clipboard.writeText(input.value);
    button.textContent = 'Copied';
  } catch {
    input.select();
  }
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Call the site's API. Throws HttpError with the server's message, or TypeError when offline. */
export async function api<T>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(res.status, (data as { error?: string }).error ?? `Request failed (${res.status}).`);
  return data as T;
}

export const describeQuiz = (questions: number, timer: number, topic: string) =>
  `${questions} questions · ${timer ? `${timer} seconds each` : 'no time limit'} · ${esc(topic)}`;
