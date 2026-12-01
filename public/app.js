import { FIRM, TODAY, USERS, SOURCES, SCENARIOS, MAX_QUESTION, newState, act, library, attention, auditFor, suggestionsFor, fmtDate, runStep } from './engine.js';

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
const user = () => USERS[who];
const staff = () => user().type !== 'employee';

function renderControls() {
  $('roles').replaceChildren(...Object.values(USERS).map((u) => h('button', { type: 'button', class: 'pxd-role', 'aria-pressed': String(who === u.id), onclick: () => { stopWalk(); who = u.id; tab = 'ask'; toast = null; viewer = null; answering = null; stick = true; render(); } },
    h('strong', null, `${u.short} · ${u.title}`), h('span', null, { employee: 'Asks questions', owner: 'Owns documents, answers gaps', admin: 'Sources, reviews and the full record' }[u.type]))));
  $('role-note').textContent = { employee: 'An employee only gets answers from documents they are allowed to open, and sees only their own history.', owner: 'An owner can also review the documents they own and answer unanswered questions.', admin: 'The admin manages sources and review dates. Restricted documents stay unreadable, even to the admin.' }[user().type];
  $('swatches').replaceChildren(...COLOURS.map(([c, , name], i) => h('button', { type: 'button', class: 'pxd-sw', style: `background:${c}`, 'aria-label': name + ' brand colour', 'aria-pressed': String(accent === i), onclick: () => { accent = i; render(); } })));
  $('scenarios').replaceChildren(...SCENARIOS.map((sc) => h('button', { type: 'button', class: 'pxd-record', onclick: () => walk(sc) }, h('strong', null, sc.title), h('span', null, sc.blurb))));
}

function field(key, props, tag = 'input') {
  const el = h(tag, { ...props, 'data-key': key, oninput: (e) => { drafts[key] = e.target.value; focusKey = key; }, onfocus: () => { focusKey = key; }, onblur: () => { if (focusKey === key) focusKey = null; } });
  el.value = drafts[key] ?? ''; return el;
}
const chip = (cls, text) => h('span', { class: 'ka-chip ' + cls }, text);
const run = (action, payload, after) => { const r = act(S, who, action, payload); toast = { ok: r.ok, text: r.ok ? r.message : r.reason }; if (!r.ok || !r.message) toast = r.ok ? null : toast; if (r.ok) after?.(r); render(); return r; };
const stateChip = (st) => st.state === 'outdated' ? chip('bad', 'Out of date') : st.state === 'soon' ? chip('warn', 'Review due soon') : chip('ok', 'Current');
const reviewText = (st) => st.state === 'outdated' ? `Review was due ${fmtDate(st.due)} (${-st.days} days ago)` : `Review due ${fmtDate(st.due)}${st.days >= 0 ? ` (in ${st.days} days)` : ''}`;

function openSource(s) { const r = act(S, who, 'open', { docId: s.docId, passageId: s.passageId }); if (r.ok) { viewer = r.doc; toast = null; } else toast = { ok: false, text: r.reason }; render(); }

function render() {
  const u = user(); const att = staff() ? attention(S, u) : null; const count = att ? att.outdated.filter((d) => d.state === 'outdated').length + att.gaps.length + att.flagged.length : 0;
  const tabs = [['ask', 'Ask'], ['library', 'Library'], ...(staff() ? [['attention', 'Needs attention']] : []), ['activity', 'Activity']];
  if (!tabs.some(([k]) => k === tab)) tab = 'ask';
  const portal = $('portal'); portal.style.setProperty('--accent', COLOURS[accent][0]); portal.style.setProperty('--accent-soft', COLOURS[accent][1]);
  const keepScroll = portal.querySelector('.ka-thread'); const wasBottom = !keepScroll || stick || keepScroll.scrollTop + keepScroll.clientHeight >= keepScroll.scrollHeight - 30;
  portal.replaceChildren(...[
    h('div', { class: 'ka-top' }, h('div', { class: 'ka-logo', 'aria-hidden': 'true' }, 'N'), h('div', { class: 'ka-brand' }, h('strong', null, FIRM), h('span', null, 'Ask Northbridge')),
      h('div', { class: 'ka-user' }, `${u.name} · ${u.title}`, h('br'), `Can open: ${u.groups.map((g) => ({ all: 'All staff', engineering: 'Engineering', hr: 'HR' }[g])).join(', ')} · sample date ${fmtDate(TODAY)}`)),
    h('div', { class: 'ka-tabs', role: 'tablist' }, tabs.map(([k, label]) => h('button', { type: 'button', class: 'ka-tab', role: 'tab', 'aria-selected': String(tab === k), onclick: () => { tab = k; toast = null; answering = null; render(); } }, label, k === 'attention' && count ? h('span', { class: 'ka-badge', 'aria-label': `${count} items` }, count) : null))),
    toast ? h('div', { class: 'ka-toast ' + (toast.ok ? 'ok' : 'bad'), role: 'status' }, toast.text) : null,
    h('div', { class: 'ka-body', role: 'tabpanel' }, panel(att))].filter(Boolean));
  renderControls();
  const th = portal.querySelector('.ka-thread'); if (th && wasBottom) th.scrollTop = th.scrollHeight; stick = false;
  if (focusKey) { const el = document.querySelector(`[data-key="${CSS.escape(focusKey)}"]`); if (el) { el.focus(); const n = el.value.length; el.setSelectionRange?.(n, n); } }
}

function panel(att) {
  if (tab === 'ask') return askPanel();
  if (tab === 'library') return libraryPanel();
  if (tab === 'attention') return attentionPanel(att);
  return activityPanel();
}

// ---- Ask
function submitQuestion(q) { run('ask', { q }, () => { drafts.q = ''; stick = true; }); }
function askPanel() {
  const thread = S.threads[who];
  return [
    thread.length ? h('div', { class: 'ka-thread', role: 'log', 'aria-label': 'Conversation' }, thread.map(message)) : h('p', { class: 'ka-empty' }, `Ask ${user().short === 'Amira' ? 'anything' : 'a question'} in plain words. Answers come from approved documents only, and always show where they came from.`),
    h('form', { class: 'ka-ask', onsubmit: (e) => { e.preventDefault(); submitQuestion((drafts.q || '').trim()); } },
      field('q', { type: 'text', maxlength: MAX_QUESTION, placeholder: 'e.g. How many days of annual leave do I get?', 'aria-label': 'Your question', autocomplete: 'off' }),
      h('button', { type: 'submit', class: 'ka-btn' }, 'Ask')),
    h('div', { class: 'ka-chips', 'aria-label': 'Try one of these' }, suggestionsFor(user()).map((s) => h('button', { type: 'button', class: 'ka-sugg', onclick: () => submitQuestion(s) }, s))),
    viewerCard(),
    h('p', { class: 'ka-hint' }, 'Answers are approved passages found by simple word matching. Nothing is written or guessed, and every question is recorded.'),
  ];
}
function message(t) {
  const r = t.res; const asked = S.requests.some((x) => x.userId === who && x.q === t.q);
  return [h('div', { class: 'ka-q' }, t.q),
    h('div', { class: 'ka-a ' + r.status },
      h('div', { class: 'ka-a-head' }, r.status === 'answered' ? chip('ok', 'Answered') : r.status === 'restricted' ? chip('warn', 'Access needed') : chip('plain', 'No approved answer'),
        r.confidence ? chip(r.confidence === 'High' ? 'info' : 'plain', r.confidence + ' match') : null, r.group ? chip('plain', r.group) : null),
      h('p', null, r.answer),
      r.notes.map((n) => h('div', { class: 'ka-note' }, n.text)),
      r.sources.length ? h('div', { class: 'ka-srcs' }, h('h4', null, 'Sources'), r.sources.map((s) => h('button', { type: 'button', class: 'ka-src' + (s.superseded ? ' old' : ''), onclick: () => openSource(s) },
        h('strong', null, s.title), h('small', null, `${s.sourceLabel} · owner ${s.owner} · reviewed ${fmtDate(s.updated)}${s.superseded ? ' · older, not used' : ''}`)))) : null,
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

// ---- Library
function libraryPanel() {
  const rows = library(S, user()); const admin = user().type === 'admin';
  return [
    h('div', { class: 'ka-card' }, h('h3', null, 'Connected sources'), h('p', { class: 'ka-sub' }, admin ? 'Turn a source off and its content leaves the answers straight away.' : 'Only connected, approved sources can answer questions.'),
      Object.entries(SOURCES).map(([id, s]) => { const n = S.docs.filter((d) => d.source === id && !d.retired).length; return h('div', { class: 'ka-row' }, h('div', { class: 'grow' }, h('strong', null, s.label), h('small', null, `${s.kind} · ${n} approved item${n === 1 ? '' : 's'}`)),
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

// ---- Needs attention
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

// ---- Activity
function activityPanel() {
  const list = auditFor(S, user());
  return [list.length ? h('ul', { class: 'ka-log' }, list.map((e) => h('li', null, h('time', null, e.t), h('span', { class: e.kind }, h('strong', null, e.who + ': '), e.text)))) : h('p', { class: 'ka-empty' }, 'Nothing here yet.'),
    h('p', { class: 'ka-hint' }, { employee: 'You see only your own questions.', owner: 'You see your own questions and the review, source and publishing changes.', admin: 'The admin sees every question, blocked attempt and change.' }[user().type])];
}

// ---- guided walk-throughs: each step runs through the same rules as a click
function stopWalk() { token++; $('caption').hidden = true; }
async function walk(sc) {
  token++; const my = token; S = newState(); drafts = {}; toast = null; viewer = null; answering = null;
  for (let i = 0; i < sc.steps.length; i++) {
    const st = sc.steps[i]; who = st.as; tab = st.tab || tab; toast = null; viewer = null; stick = true;
    const cap = $('caption'); cap.hidden = false; cap.replaceChildren(h('small', null, `${sc.title} · step ${i + 1} of ${sc.steps.length}`), st.caption);
    render(); await wait(1500); if (my !== token) return;
    const res = runStep(S, st);
    if (res.ok && res.doc) viewer = res.doc; else if (st.action && st.action !== 'ask') toast = { ok: res.ok, text: res.ok ? res.message : res.reason };
    if (!res.ok && st.action) toast = { ok: false, text: res.reason };
    stick = true; render(); await wait(2400); if (my !== token) return;
  }
  const cap = $('caption'); cap.replaceChildren(h('small', null, 'Walk-through finished'), 'Now try it yourself: ask your own question, switch people on the left, or open Needs attention as Sam or Hana.'); render();
}

$('reset').addEventListener('click', () => { stopWalk(); S = newState(); who = 'amira'; tab = 'ask'; toast = null; viewer = null; answering = null; drafts = {}; stick = true; render(); });
render();
