# Review games

One JSON file per review → one page with a **team game** for the classroom screen, a **class quiz** that students join on their phones, and a **practice** link for home.

Built with Astro and served by a Cloudflare Worker, with class quiz results in a D1 database.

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
| `title` | yes | |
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

Editing a review never breaks past class quizzes: each student's questions are saved when they join.

## How it plays

**Team game** (your laptop on the projector). Teams take turns. Right answer = 100 points; a wrong answer passes to the next team for a 50-point steal (except on True/False questions, where the other answer would be a giveaway). Optional timer per question; running out counts as wrong. Survives a page refresh. Nothing is sent to the server.

**Class quiz** (students' phones).
1. On a review page choose **Class quiz → Start class quiz** (you log in the first time).
2. The dashboard shows a join code (e.g. `K7QF`) and a QR code. Students scan it, or go to `<your site>/join` and type the code, then type their name.
3. Each student gets the questions and the choices in their own random order, one at a time, at their own pace. The correct answers stay on the server, which marks every answer; with a timer, the server enforces it.
4. The dashboard updates every few seconds: who has joined, how far each student is, scores, and the questions the class found hardest.
5. **End quiz** stops it. **Download results (CSV)** for your gradebook.

If a student's phone dies, they can't just join again under the same name (that stops others answering as them). Press **Let rejoin** next to their name and they can continue on another device. **Remove** deletes a player (e.g. a joke name).

**Practice at home** (`/<review>/play/`). Students choose their own settings, with an explanation after every answer or at the end. It runs entirely in their browser: nothing is saved on the server.

Scoring: 100 points per correct answer.

## Privacy

- Class quizzes store each student's typed name and answers. Students see a note about this before they start.
- Everything is deleted automatically after **30 days** (a daily job at 03:00 UTC). You can delete a quiz sooner from its dashboard.
- Practice and team games store nothing on the server.

## Teacher login

The teacher pages (`/teacher/`) and their API need the password in the `TEACHER_PASSWORD` secret, at least 12 characters. Logging in sets a signed, HttpOnly cookie that lasts 12 hours. Changing the password logs everyone out. Login is limited to 10 attempts a minute per address.

Why not Cloudflare Access? On a `workers.dev` address, Access can only protect the whole site, which would lock students out too. If you move the site to your own domain, Access could protect just `/teacher/*` and `/api/teacher/*`.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Local dev server, with a local database |
| `npm test` | Unit tests: game logic, schema rules, quiz files, security helpers, API routing |
| `npm run test:e2e` | Browser and API tests (desktop and phone) against a test build served by the Cloudflare runtime |
| `npm run check` | Type checks + all tests |
| `npm run preview` | Build in test mode and serve it as Cloudflare will |
| `npm run deploy` | Type checks, unit tests, build and deploy |

First-time setup:

```sh
npm install
cp .dev.vars.example .dev.vars        # then choose a local teacher password
npx playwright install chromium-headless-shell
```

Database changes live in `migrations/`. `npm run dev` applies them to the local database.

## Deploying

The first time:

1. `npx cf auth login`
2. `npm run deploy -- --provision`. This creates the Worker and the D1 database, and publishes the site at `https://review-games.<your-subdomain>.workers.dev`.
3. `npx cf d1 list`. Copy the ID of `review-games` into `PRODUCTION_DB_ID` in `cloudflare.config.ts`.
4. `npx cf d1 migrations apply <that ID>` creates the tables.
5. `npx cf workers secrets update TEACHER_PASSWORD --worker review-games` sets the teacher password (12+ characters).

After that, `npm run deploy` is enough. If you add a file to `migrations/`, run step 4 again **before** deploying the code that needs it.

Free plan: static pages don't count towards the Workers limits. A class quiz is a few hundred small requests and database writes, far below the daily free allowance.

## Files

- `src/content/quizzes/*.json`: the reviews
- `src/lib/schema.ts`: the JSON rules
- `src/lib/game.ts`: shuffling and scoring (unit-tested)
- `src/scripts/app.ts`: team game and practice screens
- `src/scripts/join.ts`, `src/scripts/teacher.ts`, `src/scripts/dashboard.ts`: class quiz screens
- `src/server/`: the class quiz API (`api.ts`), its logic (`classquiz.ts`), security helpers and the 30-day clean-up
- `src/worker.ts`: the Worker entry (Astro + the daily clean-up)
- `migrations/`: database tables
- `cloudflare.config.ts`: Worker settings and bindings
- `legacy/`: the original single-file games, kept for reference
