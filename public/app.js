import { FIRM, TODAY, USERS, SOURCES, GROUPS, SCENARIOS, MAX_QUESTION, MAX_DOCS, newState, act, library, attention, auditFor, suggestionsFor, fmtDate, runStep, addDocument, removeDocument, search, record, passageView, restrictedGroup } from './engine.js';
import { aiStatus, aiAnswer, readFileText, loadSaved, saveDocs, MAX_FILE_MB } from './ai-client.js';

const $ = (id) => document.getElementById(id);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((r) => setTimeout(r, reduce ? 0 : ms));

// tiny DOM builder: text always goes in as text, never as HTML
const h = (tag, props, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const k of kids.flat(Infinity)) { if (k == null || k === false) continue; e.append(k.nodeType ? k : document.createTextNode(String(k))); }
  return e;
};

const COLOURS = [['#1f5fbf', '#e8f0fc', 'Blue'], ['#0f766e', '#e2f4f1', 'Teal'], ['#6d4bc3', '#efeafa', 'Violet']];
let S = newState(), who = 'amira', tab = 'ask', toast = null, accent = 0, viewer = null, answering = null;
let token = 0, drafts = {}, focusKey = null, stick = true;
let AI = { live: false, label: null, checked: false }, busy = null, typingId = null, pasteOpen = false, adding = false;
const user = () => USERS[who];
const staff = () => user().type !== 'employee';

const EXAMPLE_DOC = { title: 'Office move FAQ (example)', text: `Office move FAQ\n\nNorthbridge moves to the Riverside building on Monday 18 January 2027. The old office closes at 5 pm on Friday 15 January.\n\nPack your desk into the labelled crates by Thursday 14 January. Crates are delivered to every desk on 11 January. The movers will not take loose items.\n\nParking at Riverside is in the basement car park. Staff permits are free and issued by reception from 18 January. Visitors use the street-level bays and sign in at the front desk.\n\nThe new office opens at 7:30 am. Desks are bookable through the desk app, and each team has a home zone shown on the floor plan.\n\nQuestions about the move go to the facilities team.` };

// ---------------------------------------------------------------- added documents survive a refresh (this browser only)
function persist() { saveDocs(S.docs.filter((d) => d.source === 'uploads').map((d) => ({ id: d.id, title: d.title, access: d.access, text: d.added?.text || d.passages.map((p) => p.text).join('\n\n'), owner: d.added?.by || 'amira' }))); }
function restore(state) { for (const x of loadSaved()) { const u = USERS[x.owner] || USERS.amira; addDocument(state, u, { title: x.title, text: x.text, access: x.access, id: x.id }); } state.audit = state.audit.filter((e) => !(e.kind === 'publish' && /^Added "/.test(e.text))); return state; }
S = restore(newState());

function renderControls() {
  $('roles').replaceChildren(...Object.values(USERS).map((u) => h('button', { type: 'button', class: 'pxd-role', 'aria-pressed': String(who === u.id), onclick: () => { stopWalk(); who = u.id; tab = 'ask'; toast = null; viewer = null; answering = null; stick = true; render(); } },
    h('strong', null, `${u.short} · ${u.title}`), h('span', null, { employee: 'Asks questions', owner: 'Owns documents, answers gaps', admin: 'Sources, reviews and the full record' }[u.type]))));
  $('role-note').textContent = { employee: 'An employee only gets answers from documents they are allowed to open, and sees only their own history.', owner: 'An owner can also review the documents they own and answer unanswered questions.', admin: 'The admin manages sources and review dates. Restricted documents stay unreadable, even to the admin.' }[user().type];
  $('swatches').replaceChildren(...COLOURS.map(([c, , name], i) => h('button', { type: 'button', class: 'pxd-sw', style: `background:${c}`, 'aria-label': name + ' brand colour', 'aria-pressed': String(accent === i), onclick: () => { accent = i; render(); } })));
  $('scenarios').replaceChildren(...SCENARIOS.map((sc) => h('button', { type: 'button', class: 'pxd-record', onclick: () => walk(sc) }, h('strong', null, sc.title), h('span', null, sc.blurb))));
}

function field(key, props, tag = 'input', kids = []) {
  const el = h(tag, { ...props, 'data-key': key, oninput: (e) => { drafts[key] = e.target.value; focusKey = key; }, onfocus: () => { focusKey = key; }, onblur: () => { if (focusKey === key) focusKey = null; } }, kids);
  el.value = drafts[key] ?? props.default ?? ''; return el;
}
const chip = (cls, text) => h('span', { class: 'ka-chip ' + cls }, text);
const run = (action, payload, after) => { const r = act(S, who, action, payload); toast = { ok: r.ok, text: r.ok ? r.message : r.reason }; if (!r.ok || !r.message) toast = r.ok ? null : toast; if (r.ok) after?.(r); render(); return r; };
const stateChip = (st) => st.state === 'outdated' ? chip('bad', 'Out of date') : st.state === 'soon' ? chip('warn', 'Review due soon') : chip('ok', 'Current');
const reviewText = (st) => st.state === 'outdated' ? `Review was due ${fmtDate(st.due)} (${-st.days} days ago)` : `Review due ${fmtDate(st.due)}${st.days >= 0 ? ` (in ${st.days} days)` : ''}`;
const docCount = () => S.docs.filter((d) => !d.retired && S.sources[d.source]).length;

function openSource(s) { const r = act(S, who, 'open', { docId: s.docId, passageId: s.passageId }); if (r.ok) { viewer = r.doc; toast = null; } else toast = { ok: false, text: r.reason }; render(); }

function aiBadge() {
  if (!AI.checked) return chip('plain', 'Checking AI…');
  return AI.live ? chip('ok', `AI on · ${AI.label}`) : chip('plain', 'AI off · built-in engine');
}

function render() {
  const u = user(); const att = staff() ? attention(S, u) : null; const count = att ? att.outdated.filter((d) => d.state === 'outdated').length + att.gaps.length + att.flagged.length : 0;
  const tabs = [['ask', 'Ask'], ['library', 'Library'], ...(staff() ? [['attention', 'Needs attention']] : []), ['activity', 'Activity']];
  if (!tabs.some(([k]) => k === tab)) tab = 'ask';
  const portal = $('portal'); portal.style.setProperty('--accent', COLOURS[accent][0]); portal.style.setProperty('--accent-soft', COLOURS[accent][1]);
  const keepScroll = portal.querySelector('.ka-thread'); const wasBottom = !keepScroll || stick || keepScroll.scrollTop + keepScroll.clientHeight >= keepScroll.scrollHeight - 30;
  portal.replaceChildren(...[
    h('div', { class: 'ka-top' }, h('div', { class: 'ka-logo', 'aria-hidden': 'true' }, 'N'), h('div', { class: 'ka-brand' }, h('strong', null, FIRM), h('span', null, 'Ask Northbridge')),
      h('div', { class: 'ka-user' }, `${u.name} · ${u.title}`, h('br'), `Can open: ${u.groups.map((g) => ({ all: 'All staff', engineering: 'Engineering', hr: 'HR' }[g])).join(', ')} · sample date ${fmtDate(TODAY)}`)),
    h('div', { class: 'ka-tabs', role: 'tablist' }, tabs.map(([k, label]) => h('button', { type: 'button', class: 'ka-tab', role: 'tab', 'aria-selected': String(tab === k), onclick: () => { tab = k; toast = null; answering = null; render(); } }, label, k === 'attention' && count ? h('span', { class: 'ka-badge', 'aria-label': `${count} items` }, count) : null)),
      h('span', { class: 'ka-ai' }, aiBadge())),
    toast ? h('div', { class: 'ka-toast ' + (toast.ok ? 'ok' : 'bad'), role: 'status' }, toast.text) : null,
    h('div', { class: 'ka-body', role: 'tabpanel' }, panel(att))].filter(Boolean));
  renderControls();
  const th = portal.querySelector('.ka-thread'); if (th && wasBottom) th.scrollTop = th.scrollHeight; stick = false;
  if (focusKey) { const el = document.querySelector(`[data-key="${CSS.escape(focusKey)}"]`); if (el) { el.focus(); const n = el.value?.length; try { el.setSelectionRange?.(n, n); } catch { /* not a text field */ } } }
  if (typingId) animateTyping();
}

function panel(att) {
  if (tab === 'ask') return askPanel();
  if (tab === 'library') return libraryPanel();
  if (tab === 'attention') return attentionPanel(att);
  return activityPanel();
}

// ---------------------------------------------------------------- Ask (AI grounded in permitted passages, built-in engine as fallback)
function offlineAnswer(u, q, hits, note) {
  // built-in engine; documents people added are answered from their best passage
  if (hits.length && hits[0].doc.source === 'uploads') {
    const top = hits[0]; const sents = top.p.text.split(/(?<=[.!?])\s+/); const qw = q.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
    const best = sents.map((s, i) => ({ s, i, sc: qw.filter((w) => s.toLowerCase().includes(w)).length })).sort((a, b) => b.sc - a.sc || a.i - b.i).slice(0, 2).sort((a, b) => a.i - b.i).map((x) => x.s).join(' ');
    return record(S, u, q, { status: 'answered', answer: best + ' [1]', sources: [passageView(top)], notes: note ? [{ kind: 'info', text: note }] : [], confidence: 'Medium', provider: null });
  }
  const r = act(S, u.id, 'ask', { q }); if (r.ok && note) r.res.notes.push({ kind: 'info', text: note }); return r;
}

async function submitQuestion(q) {
  q = String(q || '').trim(); if (!q || busy) return;
  if (q.length > MAX_QUESTION) { toast = { ok: false, text: `Keep the question under ${MAX_QUESTION} characters.` }; render(); return; }
  const u = user(); drafts.q = ''; focusKey = 'q'; toast = null; stick = true;
  const hits = search(S, u, q, 6, true);
  if (!hits.length) {
    const hidden = search(S, u, q, 3, false);
    busy = { q, step: `Searching ${docCount()} documents…` }; render(); await wait(450);
    busy = null;
    if (hidden.length) record(S, u, q, { status: 'restricted', answer: 'I found something that matches, but it is in a document you do not have access to, so I cannot share it. Nothing from it was sent to the AI.', sources: [], notes: [], group: restrictedGroup(hidden[0]) });
    else record(S, u, q, { status: 'unanswered', answer: 'I could not find anything in the approved documents about this, so I will not guess. I have added it to the unanswered questions for the owners.', sources: [], notes: [] });
    stick = true; render(); return;
  }
  if (!AI.live) { busy = { q, step: 'Searching approved documents…' }; render(); await wait(500); busy = null; const r = offlineAnswer(u, q, hits); typingId = r.id; stick = true; render(); return; }
  const steps = [`Searching ${docCount()} documents…`, `Found ${hits.length} relevant passage${hits.length === 1 ? '' : 's'} you can open`, `Writing the answer with ${AI.label}…`]; let si = 0;
  busy = { q, step: steps[0] }; render();
  const ticker = setInterval(() => { si = Math.min(steps.length - 1, si + 1); if (busy) { busy.step = steps[si]; updateBusy(); } }, 900);
  const history = S.threads[u.id].filter((t) => t.res.status === 'answered').slice(-2).map((t) => ({ q: t.q, a: t.res.answer.replace(/\[\d+\]/g, '') }));
  try {
    const out = await aiAnswer({ question: q, history, passages: hits.map((x) => ({ title: x.doc.title, source: SOURCES[x.doc.source].label, reviewed: fmtDate(x.doc.updated), text: x.p.text })) });
    clearInterval(ticker); busy = null;
    if (out.not_found) {
      const r = record(S, u, q, { status: 'unanswered', answer: out.answer || 'The approved documents do not cover this, so I will not guess. I have added it to the unanswered questions for the owners.', sources: [], notes: [], provider: out.provider });
      typingId = r.id;
    } else {
      const map = new Map(); out.citations.forEach((n, i) => map.set(n, i + 1));
      const answer = out.answer.replace(/\[(\d+)\]/g, (m, n) => (map.has(Number(n)) ? `[${map.get(Number(n))}]` : ''));
      const sources = out.citations.map((n) => passageView(hits[n - 1]));
      const conf = { high: 'High', medium: 'Medium', low: 'Low' }[out.confidence] || 'Medium';
      const r = record(S, u, q, { status: 'answered', answer, sources, notes: [], confidence: conf, provider: out.provider, follow: out.follow_ups || [] });
      typingId = r.id;
    }
  } catch (e) {
    clearInterval(ticker); busy = null;
    const note = e.reason === 'rate_limited' ? 'The AI is busy (rate limit), so the built-in engine answered.' : 'The AI did not respond, so the built-in engine answered.';
    const r = offlineAnswer(u, q, hits, note); typingId = r.id;
  }
  stick = true; render();
}

function updateBusy() { const el = document.querySelector('[data-busy-step]'); if (el && busy) el.textContent = busy.step; }

function animateTyping() {
  const el = document.querySelector('[data-typing]'); const id = typingId; typingId = null; if (!el || reduce) return;
  const full = [...el.childNodes]; const text = el.textContent; el.replaceChildren(); let n = 0; const total = text.length;
  const step = () => {
    n = Math.min(total, n + Math.max(2, Math.round(total / 60))); let left = n; el.replaceChildren();
    for (const node of full) { if (left <= 0) break; const t = node.textContent; if (node.nodeType === 3) { el.append(t.slice(0, left)); } else if (t.length <= left) el.append(node); left -= t.length; }
    const th = document.querySelector('.ka-thread'); if (th) th.scrollTop = th.scrollHeight;
    if (n < total) requestAnimationFrame(() => setTimeout(step, 16)); else el.removeAttribute('data-typing');
  };
  step(); void id;
}

function answerBody(t) {
  const r = t.res; const parts = []; let last = 0; const re = /\[(\d+)\]/g; let m;
  while ((m = re.exec(r.answer))) {
    if (m.index > last) parts.push(r.answer.slice(last, m.index));
    const s = r.sources[Number(m[1]) - 1];
    parts.push(s ? h('button', { type: 'button', class: 'ka-cite', title: s.title, onclick: () => openSource(s) }, m[1]) : '');
    last = m.index + m[0].length;
  }
  parts.push(r.answer.slice(last));
  return h('p', t.id === typingId ? { 'data-typing': '1' } : null, parts);
}

function askPanel() {
  const thread = S.threads[who];
  return [
    thread.length || busy ? h('div', { class: 'ka-thread', role: 'log', 'aria-label': 'Conversation', 'aria-live': 'polite' }, thread.map(message), busy ? [h('div', { class: 'ka-q' }, busy.q), h('div', { class: 'ka-a pending' }, h('div', { class: 'ka-dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('span', { 'data-busy-step': '1' }, busy.step))] : null)
      : h('div', { class: 'ka-empty-state' }, h('strong', null, 'Ask anything about how Northbridge works.'), h('span', null, AI.live ? `${AI.label} writes each answer only from approved passages you are allowed to open, and cites them.` : 'Answers come from approved passages you are allowed to open, with the source shown.')),
    h('form', { class: 'ka-ask', onsubmit: (e) => { e.preventDefault(); submitQuestion((drafts.q || '').trim()); } },
      field('q', { type: 'text', maxlength: MAX_QUESTION, placeholder: 'e.g. How many days of annual leave do I get?', 'aria-label': 'Your question', autocomplete: 'off', disabled: !!busy }),
      h('button', { type: 'submit', class: 'ka-btn', disabled: !!busy }, busy ? 'Thinking…' : 'Ask')),
    h('div', { class: 'ka-chips', 'aria-label': 'Try one of these' }, suggestionsFor(user()).concat(S.docs.some((d) => d.id && d.title === EXAMPLE_DOC.title) ? ['Where do I park at the new office?'] : []).slice(0, 7).map((s) => h('button', { type: 'button', class: 'ka-sugg', disabled: !!busy, onclick: () => submitQuestion(s) }, s))),
    viewerCard(),
    h('p', { class: 'ka-hint' }, AI.live ? `Answers are written by ${AI.label} from the passages shown as sources, never from outside knowledge. Restricted documents are never sent to the AI. Every question is recorded.` : 'The AI is not connected right now, so the built-in engine answers with the best approved passage. Every question is recorded.'),
  ];
}

function message(t) {
  const r = t.res; const asked = S.requests.some((x) => x.userId === who && x.q === t.q);
  return [h('div', { class: 'ka-q' }, t.q),
    h('div', { class: 'ka-a ' + r.status },
      h('div', { class: 'ka-a-head' }, r.status === 'answered' ? chip('ok', 'Answered') : r.status === 'restricted' ? chip('warn', 'Access needed') : chip('plain', 'No approved answer'),
        r.confidence ? chip(r.confidence === 'High' ? 'info' : 'plain', r.confidence + ' confidence') : null, r.group ? chip('plain', r.group) : null,
        r.status !== 'restricted' ? h('span', { class: 'ka-by' }, r.provider ? `Written by ${r.provider}` : 'Built-in engine') : null),
      answerBody(t),
      r.notes.map((n) => h('div', { class: 'ka-note' + (n.kind === 'info' ? ' info' : '') }, n.text)),
      r.sources.length ? h('div', { class: 'ka-srcs' }, h('h4', null, 'Sources'), r.sources.map((s, i) => h('button', { type: 'button', class: 'ka-src' + (s.superseded ? ' old' : ''), onclick: () => openSource(s) },
        h('strong', null, `${i + 1}. ${s.title}`), h('small', null, `${s.sourceLabel} · owner ${s.owner} · reviewed ${fmtDate(s.updated)}${s.superseded ? ' · older, not used' : ''}`)))) : null,
      r.follow?.length ? h('div', { class: 'ka-follow' }, r.follow.map((f) => h('button', { type: 'button', class: 'ka-sugg', disabled: !!busy, onclick: () => submitQuestion(f) }, f))) : null,
      r.status === 'restricted' ? h('div', { class: 'ka-fb' }, asked ? chip('plain', 'Access requested') : h('button', { type: 'button', class: 'ka-btn small', onclick: () => run('request', { id: t.id }) }, 'Request access'), 'The owner decides. The content is never shared by the assistant.') : null,
      r.status === 'answered' ? h('div', { class: 'ka-fb' }, t.feedback ? `You said this was ${t.feedback === 'yes' ? '' : 'not '}helpful.` : ['Was this helpful?',
        h('button', { type: 'button', class: 'ka-btn ghost small', onclick: () => run('feedback', { id: t.id, helpful: true }) }, 'Helpful'),
        h('button', { type: 'button', class: 'ka-btn ghost small', onclick: () => run('feedback', { id: t.id, helpful: false }) }, 'Not helpful')]) : null)];
}

function viewerCard() {
  if (!viewer) return null; const d = viewer;
  return h('div', { class: 'ka-viewer' }, h('div', { class: 'ka-row', style: 'border:0;padding:0' }, h('div', { class: 'grow' }, h('h3', null, d.title), h('small', null, `${d.sourceLabel} · owner ${d.owner} · reviewed ${fmtDate(d.updated)} · open to ${d.access}`)),
    stateChip(d.state), h('button', { type: 'button', class: 'ka-btn ghost small', onclick: () => { viewer = null; render(); } }, 'Close')),
    d.passages.map((p) => h('div', { class: 'ka-psg' + (p.cited ? ' cited' : '') }, p.text)));
}

// ---------------------------------------------------------------- Library (connected sources, all documents, and adding your own)
async function addFiles(files) {
  const u = user(); let added = 0; adding = true; toast = { ok: true, text: 'Reading the file…' }; render();
  for (const f of [...files].slice(0, 5)) {
    try {
      const text = await readFileText(f); const r = addDocument(S, u, { title: f.name.replace(/\.[a-z0-9]+$/i, ''), text, access: drafts.access || 'all' });
      if (!r.ok) { toast = { ok: false, text: r.reason }; break; }
      added++; toast = { ok: true, text: r.message };
    } catch (e) { toast = { ok: false, text: `${f.name}: ${e.message}` }; break; }
  }
  adding = false; if (added) persist(); render();
}
function addPasted() {
  const r = addDocument(S, user(), { title: drafts.ptitle, text: drafts.ptext, access: drafts.access || 'all' }); toast = { ok: r.ok, text: r.ok ? r.message : r.reason };
  if (r.ok) { drafts.ptitle = ''; drafts.ptext = ''; pasteOpen = false; persist(); } render();
}

function addCard() {
  const u = user(); const mine = S.docs.filter((d) => d.source === 'uploads');
  const groups = Object.entries(GROUPS).filter(([g]) => g === 'all' || u.groups.includes(g) || u.type === 'admin');
  return h('div', { class: 'ka-card ka-add' }, h('h3', null, 'Add your own documents'),
    h('p', { class: 'ka-sub' }, `Upload a PDF, Word, text or Markdown file (up to ${MAX_FILE_MB} MB), or paste text. It is split into passages and becomes searchable straight away, with the access you choose.`),
    h('div', { class: 'ka-add-row' },
      h('label', { class: 'ka-drop' + (adding ? ' busy' : ''), ondragover: (e) => { e.preventDefault(); e.currentTarget.classList.add('over'); }, ondragleave: (e) => e.currentTarget.classList.remove('over'), ondrop: (e) => { e.preventDefault(); e.currentTarget.classList.remove('over'); addFiles(e.dataTransfer.files); } },
        h('input', { type: 'file', accept: '.pdf,.docx,.txt,.md,.markdown,.csv', multiple: true, onchange: (e) => addFiles(e.target.files) }), h('strong', null, adding ? 'Reading…' : 'Choose files or drop them here'), h('small', null, 'PDF · DOCX · TXT · MD')),
      h('div', { class: 'ka-add-side' },
        h('label', { class: 'ka-sub', for: 'acc' }, 'Who can open it'), field('access', { id: 'acc', class: 'ka-select', default: 'all' }, 'select', groups.map(([g, l]) => h('option', { value: g }, l))),
        h('button', { type: 'button', class: 'ka-btn ghost small', onclick: () => { pasteOpen = !pasteOpen; render(); } }, pasteOpen ? 'Close paste box' : 'Paste text instead'),
        h('button', { type: 'button', class: 'ka-btn ghost small', disabled: mine.some((d) => d.title === EXAMPLE_DOC.title), onclick: () => { const r = addDocument(S, user(), { ...EXAMPLE_DOC, access: 'all' }); toast = { ok: r.ok, text: r.ok ? `${r.message} Try asking: "Where do I park at the new office?"` : r.reason }; if (r.ok) persist(); render(); } }, 'Add an example document'))),
    pasteOpen ? h('div', { class: 'ka-form' }, field('ptitle', { type: 'text', class: 'ka-input', placeholder: 'Title, e.g. Travel booking guide', maxlength: 90, 'aria-label': 'Document title' }),
      field('ptext', { placeholder: 'Paste the document text here', 'aria-label': 'Document text', rows: 7 }, 'textarea'),
      h('button', { type: 'button', class: 'ka-btn small', onclick: addPasted }, 'Add document')) : null,
    mine.length ? h('div', null, h('p', { class: 'ka-sub', style: 'margin:14px 0 4px' }, `Added documents (${mine.length} of ${MAX_DOCS})`), mine.map((d) => h('div', { class: 'ka-row' }, h('div', { class: 'grow' }, h('strong', null, d.title), h('small', null, `${d.passages.length} passage${d.passages.length === 1 ? '' : 's'} · open to ${GROUPS[d.access]} · added by ${d.owner}`)),
      (d.access === 'all' || u.groups.includes(d.access)) ? h('button', { type: 'button', class: 'ka-btn ghost small', onclick: () => openSource({ docId: d.id }) }, 'Open') : chip('plain', 'Restricted'),
      h('button', { type: 'button', class: 'ka-btn ghost small', onclick: () => { const r = removeDocument(S, user(), d.id); toast = { ok: r.ok, text: r.ok ? r.message : r.reason }; if (r.ok) persist(); render(); } }, 'Remove')))) : null,
    h('p', { class: 'ka-hint' }, 'Added documents stay in this browser. When you ask a question, only the few passages that match are sent to the AI provider to write the answer. Please do not add confidential documents to this public demo.'));
}

function libraryPanel() {
  const rows = library(S, user()); const admin = user().type === 'admin';
  return [
    addCard(),
    h('div', { class: 'ka-card' }, h('h3', null, 'Connected sources'), h('p', { class: 'ka-sub' }, admin ? 'Turn a source off and its content leaves the answers straight away.' : 'Only connected, approved sources can answer questions.'),
      Object.entries(SOURCES).map(([id, s]) => { const n = S.docs.filter((d) => d.source === id && !d.retired).length; return h('div', { class: 'ka-row', 'data-item': id }, h('div', { class: 'grow' }, h('strong', null, s.label), h('small', null, `${s.kind} · ${n} item${n === 1 ? '' : 's'}`)),
        chip(S.sources[id] ? 'ok' : 'bad', S.sources[id] ? 'Connected' : 'Disconnected'),
        admin ? h('button', { type: 'button', class: 'ka-btn ghost small', onclick: () => run('source', { source: id, on: !S.sources[id] }) }, S.sources[id] ? 'Disconnect' : 'Connect') : null); })),
    h('div', { class: 'ka-card' }, h('h3', null, staff() ? 'All documents' : 'Documents you can open'), staff() ? h('p', { class: 'ka-sub' }, 'You can see that restricted documents exist, but not what they say.') : null,
      rows.map((d) => h('div', { class: 'ka-row' }, h('div', { class: 'grow' }, h('strong', null, d.title), h('small', null, `${d.sourceLabel} · owner ${d.owner} · open to ${d.access} · reviewed ${fmtDate(d.updated)}`),
        !d.open ? h('small', null, d.retired ? 'Retired: not used in answers.' : !d.connected ? 'Source disconnected: content hidden.' : 'Content hidden: you do not have access.') : null),
        d.retired ? chip('plain', 'Retired') : stateChip(d.state),
        d.open ? h('button', { type: 'button', class: 'ka-btn ghost small', onclick: () => openSource({ docId: d.id }) }, 'Open') : null))),
    viewerCard(),
  ];
}

// ---------------------------------------------------------------- Needs attention
function attentionPanel(a) {
  const u = user();
  return [
    h('div', { class: 'ka-card' }, h('h3', null, 'Documents to review'), h('p', { class: 'ka-sub' }, u.type === 'admin' ? 'Past their review date, or due soon.' : 'Documents you own that are past their review date, or due soon.'),
      a.outdated.length ? a.outdated.map((d) => h('div', { class: 'ka-row' }, h('div', { class: 'grow' }, h('strong', null, d.title), h('small', null, `${d.sourceLabel} · owner ${d.owner} · ${reviewText(d)}`), d.hits ? h('small', null, `Answers used it ${d.hits} time${d.hits === 1 ? '' : 's'} while out of date.`) : null),
        stateChip(d), h('button', { type: 'button', class: 'ka-btn small', onclick: () => run('review', { docId: d.id }) }, 'Mark as reviewed'), h('button', { type: 'button', class: 'ka-btn ghost small', onclick: () => run('retire', { docId: d.id }) }, 'Retire'))) : h('p', { class: 'ka-empty' }, 'Nothing to review.')),
    h('div', { class: 'ka-card' }, h('h3', null, 'Unanswered questions'), h('p', { class: 'ka-sub' }, 'Asked, but no approved document answers them. Write an answer and it is published to the team wiki.'),
      a.gaps.length ? a.gaps.map((g) => h('div', { class: 'ka-row' }, h('div', { class: 'grow' }, h('strong', null, g.q), h('small', null, `Asked ${g.asks} time${g.asks === 1 ? '' : 's'} by ${g.askers.join(', ')}`)),
        h('button', { type: 'button', class: 'ka-btn small', onclick: () => { answering = answering === g.key ? null : g.key; render(); } }, answering === g.key ? 'Cancel' : 'Write an answer'),
        answering === g.key ? h('div', { class: 'ka-form' }, field('gap:' + g.key, { placeholder: 'Write the approved answer (20 to 500 characters)', maxlength: 500, 'aria-label': 'Approved answer' }, 'textarea'),
          h('button', { type: 'button', class: 'ka-btn small', onclick: () => run('answerGap', { key: g.key, text: drafts['gap:' + g.key] }, () => { delete drafts['gap:' + g.key]; answering = null; }) }, 'Publish answer')) : null)) : h('p', { class: 'ka-empty' }, 'No open questions.'),
      a.resolved.length ? [h('p', { class: 'ka-sub', style: 'margin-top:12px' }, 'Closed'), a.resolved.map((g) => h('div', { class: 'ka-row' }, h('div', { class: 'grow' }, h('strong', null, g.q), h('small', null, g.resolvedBy)), chip('ok', 'Closed')))] : null),
    h('div', { class: 'ka-card' }, h('h3', null, 'Answers marked not helpful'),
      a.flagged.length ? a.flagged.map((f) => h('div', { class: 'ka-row' }, h('div', { class: 'grow' }, h('strong', null, f.q), h('small', null, `${f.who} · ${f.t} · from ${f.titles.join(', ') || 'no source'}`)))) : h('p', { class: 'ka-empty' }, 'None yet.')),
    h('div', { class: 'ka-card' }, h('h3', null, 'Access requests'), h('p', { class: 'ka-sub' }, 'Sent to the owner of the restricted document. A live assistant routes these into your approval flow.'),
      a.requests.length ? a.requests.map((r) => h('div', { class: 'ka-row' }, h('div', { class: 'grow' }, h('strong', null, `${r.who} asked for ${r.group} access`), h('small', null, `${r.t} · from the question "${r.q}"`)), chip('warn', 'Waiting for the owner'))) : h('p', { class: 'ka-empty' }, 'None yet.')),
    viewerCard(),
  ];
}

// ---------------------------------------------------------------- Activity
function activityPanel() {
  const list = auditFor(S, user());
  return [list.length ? h('ul', { class: 'ka-log' }, list.map((e) => h('li', null, h('time', null, e.t), h('span', { class: e.kind }, h('strong', null, e.who + ': '), e.text)))) : h('p', { class: 'ka-empty' }, 'Nothing here yet.'),
    h('p', { class: 'ka-hint' }, { employee: 'You see only your own questions.', owner: 'You see your own questions and the review, source and publishing changes.', admin: 'The admin sees every question, blocked attempt and change.' }[user().type])];
}

// ---------------------------------------------------------------- guided walk-throughs: each step runs through the same rules as a click
function stopWalk() { token++; $('caption').hidden = true; }
async function walk(sc) {
  token++; const my = token; S = restore(newState()); drafts = {}; toast = null; viewer = null; answering = null;
  for (let i = 0; i < sc.steps.length; i++) {
    const st = sc.steps[i]; who = st.as; tab = st.tab || tab; toast = null; viewer = null; stick = true;
    const cap = $('caption'); cap.hidden = false; cap.replaceChildren(h('small', null, `${sc.title} · step ${i + 1} of ${sc.steps.length}`), st.caption);
    render(); await PXT.lead(st); if (my !== token) return;
    const res = runStep(S, st);
    if (res.ok && res.doc) viewer = res.doc; else if (st.action && st.action !== 'ask') toast = { ok: res.ok, text: res.ok ? res.message : res.reason };
    if (!res.ok && st.action) toast = { ok: false, text: res.reason };
    stick = true; render(); await PXT.hold(); if (my !== token) return;
  }
  const cap = $('caption'); cap.replaceChildren(h('small', null, 'Walk-through finished'), 'Now try it yourself: ask your own question, add a document in the Library, or switch people.'); render();
}

$('reset').addEventListener('click', () => { stopWalk(); S = restore(newState()); who = 'amira'; tab = 'ask'; toast = null; viewer = null; answering = null; drafts = {}; stick = true; busy = null; render(); });
render();
aiStatus().then((s) => { AI = { ...s, checked: true }; render(); });
addEventListener('pxt:stop', stopWalk);
