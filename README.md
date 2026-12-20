# Yalopa

<img src="brand/yalopa-mark.svg" alt="" width="96">

Review games for class and home.

One JSON file per review → one page with a **team game** for the classroom screen, a **class quiz** that students join on their phones, a **practice** link for home, and **Qree** flash cards for memorizing.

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
| `questions[].card` | no | `false` leaves the question out of the Qree flash cards. Use it when the question only makes sense with its options, e.g. "Which of these is NOT…". |
| `cards` | no | Extra Qree flash cards; see below. |

### Qree flash cards

Every question is already a flash card: the question on the front, the right answer and the explanation on the back. For things to memorize (terms, commands, definitions), add your own cards. They come before the questions, and students can choose to study only them:

```json
"cards": [
  { "topic": "variables", "front": "What does a variable store?", "back": "A value that can change while the program runs" },
  { "front": "What does this command do?", "code": "ls -l", "back": "Lists files with details" }
]
```

`topic` and `code` are optional. A topic can have only cards and no questions; it then appears in Qree but not in the games.

`npm run dev` shows mistakes straight away, and the build fails on them: an `answer` with no matching option, an unknown topic, a duplicate question, option or card, a topic with no questions or cards, a misspelt field name.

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

**Qree flash cards** (`/<review>/qree/`). For memorizing. Students read the front, answer in their head, flip the card, and mark it **I knew it** or **Not yet**. A card they don't know comes back three cards later, until every card is known. At the end they see the tricky cards and can study just those again. Keys: Space flips, ← / 1 not yet, → / 2 I knew it. Like practice, it runs in the browser and remembers where they were.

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

The site is live at <https://yalopa.ronnie-nissan.workers.dev>, and its database ID is already in `cloudflare.config.ts`.

To deploy a change: `npx cf auth login` if your login has expired (it lasts an hour), then `npm run deploy`.

If you add a file to `migrations/`, apply it **before** deploying the code that needs it:

```sh
npx cf d1 migrations apply d3c86ed2-118a-4df2-a5e1-23bc5f9b641b
```

To change the teacher password: `npx cf workers secrets update TEACHER_PASSWORD --worker yalopa` (12+ characters). This logs everyone out.

Setting it up from scratch (e.g. on another account):

1. `npx cf auth login`. Leave the two API-token scopes unticked; they aren't needed.
2. Put the password in a file outside the project, so it isn't typed on the command line:
   `read -rsp 'Password: ' p && printf 'TEACHER_PASSWORD=%s\n' "$p" > ~/.config/yalopa.secrets; unset p`
3. `npm run deploy -- --provision --secrets-file ~/.config/yalopa.secrets`. A new Worker can't be created without the secret. This creates the Worker and the D1 database.
4. `npx cf d1 list`. Copy the ID of `review-games` into `PRODUCTION_DB_ID` in `cloudflare.config.ts`.
5. `npx cf d1 migrations apply <that ID>` creates the tables. Then delete the secrets file.

Free plan: static pages don't count towards the Workers limits. A class quiz is a few hundred small requests and database writes, far below the daily free allowance.

## Brand

- `brand/yalopa-mark.svg`: the mark (book and star) as a vector. `src/components/Logo.astro` is the same drawing for pages.
- `brand/yalopa-logo-wip.jpeg`: the original work-in-progress logo.
- `public/favicon.svg`, `public/*.png`, `public/site.webmanifest`: tab and home-screen icons.
- Colours, from the logo: navy `#131a2c` / `#243348`, orange `#f39e0d`, sky blue `#39baf3`, star yellow `#fabd24`. They're at the top of `src/styles/global.css`.

## Files

- `src/content/quizzes/*.json`: the reviews
- `src/lib/schema.ts`: the JSON rules
- `src/lib/game.ts`: shuffling and scoring (unit-tested)
- `src/lib/cards.ts`: Qree decks and the "not yet" queue (unit-tested); `src/scripts/qree.ts`: its screens
- `src/scripts/app.ts`: team game and practice screens
- `src/scripts/join.ts`, `src/scripts/teacher.ts`, `src/scripts/dashboard.ts`: class quiz screens
- `src/server/`: the class quiz API (`api.ts`), its logic (`classquiz.ts`), security helpers and the 30-day clean-up
- `src/worker.ts`: the Worker entry (Astro + the daily clean-up)
- `migrations/`: database tables
- `cloudflare.config.ts`: Worker settings and bindings
- `legacy/`: the original single-file games, kept for reference
