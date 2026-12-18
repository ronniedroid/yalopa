# Review games

One JSON file per review → one page with a **team game**, a **class quiz** (students join by QR code) and a **practice** link for home.

Built with Astro and served as a static site by a Cloudflare Worker.

## Adding a review

Create `src/content/quizzes/<name>.json`. The file name becomes the URL: `week-12-unit-5.json` → `/week-12-unit-5/`.

```json
{
  "title": "C++ Review",
  "subtitle": "Variables and if / else",
  "course": "C++",
  "week": 12,
  "topics": {
    "variables": "Variables",
    "if-else": "if / else"
  },
  "questions": [
    {
      "topic": "variables",
      "q": "Which data type stores whole numbers?",
      "options": ["int", "double", "char", "bool"],
      "answer": 0,
      "explain": "int stores whole numbers; double stores decimal numbers."
    },
    {
      "topic": "if-else",
      "q": "What is displayed?",
      "code": "int x = 5;\nif (x > 3) cout << \"big\";\nelse cout << \"small\";",
      "options": ["big", "small", "Nothing", "An error"],
      "answer": 0,
      "explain": "5 > 3 is true, so the if branch runs."
    },
    {
      "q": "A question without a topic only appears under \"All topics\".",
      "options": ["True", "False"],
      "answer": 0,
      "explain": "Leave out \"topic\" for mixed questions."
    }
  ]
}
```

| Field | Required | Notes |
|---|---|---|
| `title` | yes | Also used in the student's result code. |
| `subtitle` | no | |
| `course` | yes | Groups reviews on the home page. |
| `week` | no | Sorts reviews within a course; reviews without a week come last. |
| `topics` | no | `key: label`. Keys use lowercase letters, digits and hyphens. |
| `questions[].topic` | no | A key from `topics`. Leave it out for mixed questions. |
| `questions[].q` | yes | |
| `questions[].code` | no | Shown as a code block. Use `\n` for new lines. |
| `questions[].options` | yes | 2–6 choices. Two-choice questions (True/False) keep their order; the rest are shuffled. |
| `questions[].answer` | yes | Index of the right option, **counting from 0**. |
| `questions[].explain` | yes | Shown after answering. |

`npm run dev` shows mistakes straight away, and the build fails on them: an `answer` with no matching option, an unknown topic, a duplicate question or option, a topic with no questions, a misspelt field name.

## How it plays

- **Team game** (teacher's laptop): teams take turns. Right answer = 100 points; a wrong answer passes to the next team for a 50-point steal. An optional timer per question; running out counts as a wrong answer. The game survives a page refresh.
- **Class quiz**: choose topics, number of questions and timer, then show the QR code. The settings are in the link, so every student gets the same rules, but each phone shuffles its own question and option order. Students must enter a name. Explanations are shown at the end, with a result code to show the teacher. Refreshing resumes the quiz instead of restarting it.
- **Practice** (`/<review>/play/`): students choose their own settings, with an explanation after every answer, or at the end.

Solo scoring is a flat 100 points per correct answer.

Note: without a server, a student who clears their browser data can restart a class quiz or edit their result code.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Local dev server with live reload |
| `npm test` | Unit tests: game logic, schema rules, every quiz file |
| `npm run test:e2e` | Browser tests (desktop and phone) against the built site in `wrangler dev` |
| `npm run check` | Type check + all tests |
| `npm run preview` | Build and serve exactly as Cloudflare will |
| `npm run deploy` | Check, test, build and deploy to Cloudflare |

First-time setup: `npm install`, then `npx playwright install chromium-headless-shell` for the browser tests.

## Deploying

1. `npx wrangler login` (once).
2. `npm run deploy`. The site is published at `https://review-games.<your-subdomain>.workers.dev`. Change `name` in `wrangler.jsonc` to rename it, or add a custom domain in the Cloudflare dashboard.

## Files

- `src/content/quizzes/*.json`: the reviews
- `src/lib/schema.ts`: the JSON rules
- `src/lib/game.ts`: shuffling, scoring and class-quiz links (unit-tested)
- `src/scripts/app.ts`: the game screens
- `legacy/`: the original single-file games, kept for reference
