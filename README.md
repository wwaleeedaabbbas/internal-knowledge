# Internal knowledge assistant demo

Interactive workflow demo for the **Internal Knowledge Assistant** service by [Pixel AI Solutions](https://pixelaisolutions.com).
It is linked from the Services page next to the overview video.

## What it shows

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

Fixed rules on invented data. The assistant matches words and shows approved passages; it writes no new text and is not a language model.
There is no server, login, database or real connection to documents, chat or support tools. Nothing leaves the browser.
A live assistant connects the client's own sources, follows their existing permissions, and can use a language model with the same review and permission rules.

## Run it

```sh
npm test        # engine tests (Node 20+)
npm start       # http://127.0.0.1:5180  (set PORT to change)
```

No dependencies and no build step. The site is the `public/` folder; `vercel.json` tells Vercel to serve it as plain static files.

## Files

| File | Purpose |
| --- | --- |
| `public/engine.js` | Matching, permissions, review dates, conflicts, unanswered questions, sources, feedback, activity record, walk-throughs |
| `public/app.js` | Builds the page with safe DOM calls (typed text is never inserted as HTML) |
| `public/index.html`, `public/styles.css` | The page, in the Pixel AI Solutions style |
| `tests/engine.test.mjs` | Checks matching, source links, permissions, review dates, conflicts, gaps, sources, feedback, access requests and every walk-through |
| `scripts/dev-server.mjs` | Local preview server only |
