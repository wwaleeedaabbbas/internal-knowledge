# Internal knowledge assistant demo

Interactive workflow demo for the **Internal Knowledge Assistant** service by [Pixel AI Solutions](https://pixelaisolutions.com).
It is linked from the Services page next to the overview video.

## What it shows

- **Answers are written by AI**, only from the approved passages the person asking is allowed to open, with inline citation numbers that open the exact source. Restricted documents are never sent to the AI.
- **Ranked search** (BM25 over word stems and synonyms) picks the passages first; the AI then writes a short answer and two follow-up questions, or says the documents do not cover it.
- **Add your own documents**: upload PDF, Word, text or Markdown, or paste text, choose who can open it, and ask about it straight away. Added documents stay in the browser.

An assistant for a fictional company, **Northbridge Engineering Services**, with four people: two employees (one in Engineering), an HR document owner and a knowledge admin.
The sample date is fixed at 1 Dec 2026 so review dates are always the same.

- **Plain-words questions** answered from approved passages, matched by word stems and a small synonym list ("time off" finds the leave policy)
- **Source links** on every answer: open the exact document and see the cited passage highlighted
- **Permissions**: a restricted document is never quoted. The person is told access is needed and can request it; the request goes to the owner. Even the admin can see that a restricted document exists but not what it says
- **Out-of-date documents**: answers from a document past its review date carry a warning, and owners get a list with how often answers relied on it
- **Conflicting documents**: when an old and a new document disagree, the newer one is used and the older one is flagged
- **Unanswered questions**: logged once and counted, then closed when an owner publishes an approved answer
- **Connected sources**: the admin can disconnect a source (for example team chat) and its content leaves the answers at once
- **Feedback**: "not helpful" answers reach the owners
- **Activity record**: each person sees their own questions; the admin sees every question, blocked attempt and change
- **Brand colour** switcher

Five guided walk-throughs play real actions through the same rules as a click.

## What it is not

Invented sample data, and a public demo: please do not paste confidential material. The AI only sees what each feature sends it (described above), and a person stays in control of every action.

## AI setup (Gemini, with OpenRouter as fallback)

The page calls `/api/ai`, a small Vercel function in `api/ai.js` (shared provider code in `api/_llm.js`). Keys are set in Vercel, never in the code:

| Variable | Where to get it | Notes |
| --- | --- | --- |
| `GEMINI_API_KEY` | Google AI Studio | Primary. Model: `GEMINI_MODEL` (optional, default `gemini-flash-latest`) |
| `OPENROUTER_API_KEY` | openrouter.ai | Used when Gemini fails or is rate limited. Model: `OPENROUTER_MODEL` (optional, default `openrouter/free`) |

Vercel: Project → Settings → Environment Variables → add the keys for Production → redeploy. With no keys the demo still works: it shows "AI off" and uses its built-in engine.

Safeguards: prompts are fixed on the server and user content is treated as data; inputs are size-capped; only same-site requests are accepted; a best-effort rate limit applies per visitor; nothing is logged.

Local preview with the AI: put the keys in `.env.local` (git-ignored) and run `npm start`. To test the screens without keys, run with `AI_MOCK=1`, which returns canned answers (never set this on Vercel).

## Run it

```sh
npm test        # engine and AI-integration tests (Node 20+)
npm start       # http://127.0.0.1:5180  (set PORT to change)
```

No dependencies and no build step. The site is the `public/` folder; `vercel.json` tells Vercel to serve it as plain static files.

## Files

| File | Purpose |
| --- | --- |
| `public/engine.js` | Matching, permissions, review dates, conflicts, unanswered questions, sources, feedback, activity record, walk-throughs |
| `api/ai.js`, `api/_llm.js` | The AI endpoint: fixed prompts, validation, Gemini then OpenRouter, rate limit |
| `public/ai-client.js` | Browser side of the AI calls |
| `public/app.js` | Builds the page with safe DOM calls (typed text is never inserted as HTML) |
| `public/index.html`, `public/styles.css` | The page, in the Pixel AI Solutions style |
| `tests/engine.test.mjs` | Checks matching, source links, permissions, review dates, conflicts, gaps, sources, feedback, access requests and every walk-through |
| `scripts/dev-server.mjs` | Local preview server only |
