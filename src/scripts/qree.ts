/**
 * Qree flash cards (student, offline). Logic in src/lib/cards.ts; nothing is sent to the server.
 * The round is saved in the browser so a refresh, or closing the tab, doesn't lose it.
 */
import { buildDeck, finished, mark, startStudy, tricky, type Card, type Source, type Study } from '../lib/cards';
import { ALL } from '../lib/game';
import type { Quiz } from '../lib/schema';
import { esc, store } from './ui';

/** Saved rounds older than this are thrown away. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

interface Saved {
  v: 1;
  study: Study;
  flipped: boolean;
  savedAt?: number;
}

export function mount() {
  const app = document.getElementById('app')!;
  const quiz = JSON.parse(document.getElementById('quiz-data')!.textContent!) as Quiz;
  const id = app.dataset.id!;
  const key = `rg:${id}:qree`;
  // `cards` can be missing when Astro reuses review data cached before the field existed.
  const hasOwnCards = (quiz.cards ?? []).length > 0;

  let S: Saved | null = null;

  const $ = <T extends HTMLElement>(sel: string) => app.querySelector<T>(sel);
  const save = () => S && store.set(key, { ...S, savedAt: Date.now() });
  const loadSaved = (): Saved | null => {
    const s = store.get(key);
    const ok =
      s && s.v === 1 && typeof s.savedAt === 'number' && Date.now() - s.savedAt < MAX_AGE_MS && Array.isArray(s.study?.cards) && Array.isArray(s.study?.queue);
    if (!ok) {
      if (s) store.del(key);
      return null;
    }
    return s as Saved;
  };

  const header = `<div class="qree-head">${stackIcon()}<div><h1>Qree</h1><p class="mut">Flash cards · ${esc(quiz.title)}</p></div></div>`;

  // ---------- setup ----------
  function setup(): void {
    const saved = loadSaved();
    const resume =
      saved && !finished(saved.study)
        ? `<div class="card"><h2>Continue?</h2><p>You have learned ${saved.study.known} of ${saved.study.cards.length} cards.</p>
           <button data-act="resume">Continue</button> <button class="alt" data-act="discard">Start over</button></div>`
        : '';
    app.innerHTML = `${header}${resume}<div class="card"><h2>Study</h2>
      <p>Read the front and answer in your head. Then flip the card and be honest: did you know it? Cards you didn't know come back until you do.</p>
      <div class="row">${topicField()}${sourceField()}</div>
      <button data-act="start">Start</button></div>
      <p><a href="/${esc(id)}/play/">Practice with the quiz instead →</a></p>`;
  }

  const sourceValue = () => ($<HTMLSelectElement>('#source')?.value ?? 'all') as Source;
  const topicValue = () => $<HTMLSelectElement>('#topic')?.value ?? ALL;

  function topicField(source: Source = 'all'): string {
    const topics = Object.entries(quiz.topics)
      .map(([k, v]) => [k, v, buildDeck(quiz, k, source).length] as const)
      .filter(([, , n]) => n > 0);
    if (!topics.length) return '';
    return `<label>Topics<select id="topic"><option value="${ALL}">All topics (${buildDeck(quiz, ALL, source).length})</option>${topics
      .map(([k, v, n]) => `<option value="${esc(k)}">${esc(v)} (${n})</option>`)
      .join('')}</select></label>`;
  }

  function sourceField(): string {
    if (!hasOwnCards) return '';
    const n = (s: Source) => buildDeck(quiz, ALL, s).length;
    return `<label>Cards<select id="source"><option value="all">Everything (${n('all')})</option><option value="cards">Key cards only (${n('cards')})</option><option value="questions">Quiz questions only (${n('questions')})</option></select></label>`;
  }

  function start(cards: Card[]) {
    if (!cards.length) return;
    S = { v: 1, study: startStudy(cards), flipped: false };
    save();
    render();
  }

  // ---------- studying ----------
  function render(): void {
    if (!S) return setup();
    const s = S.study;
    if (finished(s)) return done(s);
    const card = s.cards[s.queue[0]!]!;
    const total = s.cards.length;
    const again = s.misses[s.queue[0]!]! > 0 ? '<span class="tag">Again</span>' : '';
    app.innerHTML = `${header}
      <div class="mut" id="progress">${s.known} of ${total} learned</div>
      <div class="bar"><i style="width:${(s.known / total) * 100}%"></i></div>
      <div class="flash${S.flipped ? ' flipped' : ''}" data-act="flip">
        <div class="flash-inner">
          <div class="face front"${S.flipped ? ' aria-hidden="true"' : ''}><span class="lbl">Front ${again}</span>
            <div class="big">${esc(card.front)}</div>${card.code ? `<pre class="code">${esc(card.code)}</pre>` : ''}</div>
          <div class="face back"${S.flipped ? '' : ' aria-hidden="true"'}><span class="lbl">Back</span>
            <p class="mut asked">${esc(card.front)}</p><div class="big">${esc(card.back)}</div>${card.explain ? `<p class="mut">${esc(card.explain)}</p>` : ''}</div>
        </div>
      </div>
      <div id="actions" aria-live="polite">${actions()}</div>
      <p class="mut keys">Keys: Space flips · 1 or ← not yet · 2 or → I knew it</p>
      <p><button class="alt" data-act="quit">Quit</button></p>`;
    $<HTMLButtonElement>(S.flipped ? '#knew' : '#flip')?.focus();
  }

  const actions = () =>
    S!.flipped
      ? `<div class="row qree-actions"><button class="alt" id="notyet" data-act="notyet">↺ Not yet</button><button id="knew" data-act="knew">✓ I knew it</button></div>`
      : `<div class="row qree-actions"><button id="flip" data-act="flip">Show answer</button></div>`;

  function flip() {
    if (!S || S.flipped || finished(S.study)) return;
    S.flipped = true;
    save();
    // Turn the card in place (so it animates) instead of drawing the page again.
    const flash = $('.flash');
    flash?.classList.add('flipped');
    $('.face.front')?.setAttribute('aria-hidden', 'true');
    $('.face.back')?.removeAttribute('aria-hidden');
    $('#actions')!.innerHTML = actions();
    $<HTMLButtonElement>('#knew')?.focus();
  }

  function answer(knew: boolean) {
    if (!S || !S.flipped) return;
    S = { ...S, study: mark(S.study, knew), flipped: false };
    save();
    render();
  }

  function done(s: Study) {
    const hard = tricky(s);
    const firstTry = s.cards.length - hard.length;
    app.innerHTML = `${header}<div class="card"><h2>All ${s.cards.length} cards learned ✓</h2>
      <p>${firstTry} of ${s.cards.length} on the first try.</p></div>
      ${
        hard.length
          ? `<h2>The tricky ones</h2>${hard
              .map(
                ({ card, misses }) => `<div class="card"><b>${esc(card.front)}</b>${card.code ? `<pre class="code">${esc(card.code)}</pre>` : ''}
                  <p class="good">${esc(card.back)}</p><p class="mut">Not yet ${misses} ${misses === 1 ? 'time' : 'times'}</p></div>`,
              )
              .join('')}
             <p class="row actions"><button data-act="tricky">Study the tricky ones again</button><button class="alt" data-act="restart">Start over</button></p>`
          : `<p class="row actions"><button data-act="restart">Start over</button></p>`
      }`;
  }

  // ---------- events ----------
  app.addEventListener('change', (e) => {
    if ((e.target as HTMLElement).id !== 'source') return;
    const topic = topicValue();
    const label = $('#topic')?.closest('label');
    const html = topicField(sourceValue());
    if (label) label.outerHTML = html || '';
    const sel = $<HTMLSelectElement>('#topic');
    if (sel && [...sel.options].some((o) => o.value === topic)) sel.value = topic;
  });

  app.addEventListener('click', (e) => {
    const el = (e.target as Element).closest<HTMLElement>('[data-act]');
    if (!el) return;
    switch (el.dataset.act) {
      case 'start':
        return start(buildDeck(quiz, topicValue(), sourceValue()));
      case 'resume':
        S = loadSaved();
        return render();
      case 'discard':
        store.del(key);
        return setup();
      case 'flip':
        return flip();
      case 'notyet':
        return answer(false);
      case 'knew':
        return answer(true);
      case 'tricky':
        return start(tricky(S!.study).map((x) => x.card));
      case 'restart':
        store.del(key);
        S = null;
        return setup();
      case 'quit':
        if (!confirm('Stop studying? Your progress will be lost.')) return;
        store.del(key);
        S = null;
        return setup();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (!S || finished(S.study) || (e.target as Element).closest('input, select, textarea')) return;
    // Space and Enter on a focused button or link already click it.
    const onControl = !!(e.target as Element).closest('button, a');
    if (!S.flipped && !onControl && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault();
      flip();
    } else if (S.flipped && (e.key === '1' || e.key === 'ArrowLeft')) answer(false);
    else if (S.flipped && (e.key === '2' || e.key === 'ArrowRight')) answer(true);
  });

  render();
}

/** Two cards, orange behind and sky blue in front, with the Yalopa star. */
function stackIcon(): string {
  return `<svg class="qree-icon" viewBox="0 0 48 48" width="56" height="56" aria-hidden="true" focusable="false">
    <rect x="6" y="10" width="26" height="32" rx="4" transform="rotate(-10 19 26)" fill="#f39e0d"/>
    <rect x="16" y="8" width="26" height="32" rx="4" transform="rotate(8 29 24)" fill="#39baf3"/>
    <path fill="#fabd24" d="M29 15q1 5 5 6q-4 1-5 6q-1-5-5-6q4-1 5-6z"/></svg>`;
}
