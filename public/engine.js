// Internal knowledge assistant demo: pure logic, no DOM, no network.
// "Answers" are extracted from approved passages by simple word matching and a small synonym list.
// A live assistant would use the client's own sources, permissions and (optionally) a language model with the same rules.

export const FIRM = 'Northbridge Engineering Services';
export const TODAY = '2026-12-01';
export const SOON_DAYS = 60;
export const MAX_QUESTION = 200;

export const SOURCES = {
  policies: { label: 'Policy library', kind: 'Documents' },
  wiki: { label: 'Team wiki', kind: 'Documents' },
  chat: { label: 'Team chat (approved channels)', kind: 'Messages' },
  support: { label: 'Support records', kind: 'Support' },
  uploads: { label: 'Added documents', kind: 'Documents' },
};
export const GROUPS = { all: 'All staff', engineering: 'Engineering', hr: 'HR only' };

export const USERS = {
  amira: { id: 'amira', name: 'Amira Khan', short: 'Amira', title: 'Sales coordinator', type: 'employee', groups: ['all'] },
  dev: { id: 'dev', name: 'Dev Patel', short: 'Dev', title: 'Engineer', type: 'employee', groups: ['all', 'engineering'] },
  hana: { id: 'hana', name: 'Hana Petrov', short: 'Hana', title: 'HR manager and document owner', type: 'owner', groups: ['all', 'hr'] },
  sam: { id: 'sam', name: 'Sam Rivera', short: 'Sam', title: 'Knowledge admin', type: 'admin', groups: ['all'] },
};

// ---- dates (UTC, so the result never depends on the visitor's time zone)
const D = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fmtDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
export const daysUntil = (iso) => Math.round((D(iso) - D(TODAY)) / 86400000);
export const addMonths = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); t.setUTCDate(Math.min(d, last)); return t.toISOString().slice(0, 10); };

// ---- text matching
const STOP = new Set(('a an the is are was were be been do does did i we you my our your me to of for in on at and or but with about how what when where who which can could should would will shall get got have has had it its this that there any some many much please tell show need want if from by as into than then so just also not no yes like policy guide am us they them take make use give find go').split(' '));
const PRE = [[/wi[- ]?fi/g, 'wifi'], [/on[- ]call/g, 'oncall'], [/fit note/g, 'fitnote'], [/sign[- ]?in/g, 'signin'], [/per diem/g, 'perdiem'], [/day off/g, 'holiday'], [/time off/g, 'holiday'], [/new (starter|hire|joiner)/g, 'onboarding']];
export function stem(w) {
  if (w.length > 4 && w.endsWith('ies')) w = w.slice(0, -3) + 'y';
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  if (w.length > 3 && /([^aeiou0-9])\1$/.test(w) && !w.endsWith('ss')) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1);
  return w;
}
const GROUPS_SYN = [
  ['leave', 'holiday', 'vacation', 'pto'], ['expense', 'reimburse', 'reimbursement', 'claim', 'receipt', 'spend'],
  ['meal', 'lunch', 'dinner', 'food', 'breakfast', 'perdiem'], ['remote', 'wfh', 'home', 'hybrid'],
  ['sick', 'ill', 'illness', 'unwell', 'absence', 'fitnote'], ['password', 'login', 'signin', 'credential', 'mfa'],
  ['vpn', 'tunnel'], ['laptop', 'computer', 'device', 'equipment', 'hardware'], ['salary', 'pay', 'wage', 'compensation', 'band'],
  ['incident', 'outage', 'downtime', 'sev1'], ['oncall', 'pager'], ['deploy', 'release', 'ship', 'rollout'], ['rollback', 'revert'],
  ['wifi', 'internet'], ['invoice', 'billing', 'bill'], ['dispute', 'chargeback', 'complaint'], ['onboarding', 'starter', 'induction', 'joiner'],
  ['gym', 'wellness', 'fitness'], ['parental', 'maternity', 'paternity'],
];
const SYN = new Map(); for (const g of GROUPS_SYN) { const head = stem(g[0]); for (const w of g) SYN.set(stem(w), head); }
const words = (text) => { let t = String(text).toLowerCase(); for (const [re, to] of PRE) t = t.replace(re, to); return t.replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean); };
export function concepts(text) {
  const out = new Set();
  for (const w of words(text)) { if (STOP.has(w)) continue; const s = stem(w); if (!s) continue; out.add(SYN.get(s) || s); }
  return out;
}
export const keyOf = (q) => [...concepts(q)].sort().join('+');

// ---- the sample knowledge base
const P = (id, topic, keywords, text) => ({ id, topic, keywords, text });
const doc = (id, title, source, access, owner, updated, reviewMonths, passages) => ({ id, title, source, access, owner, updated, reviewMonths, passages, retired: false });
function seedDocs() {
  return [
    doc('d-leave', 'Annual leave policy', 'policies', 'all', 'Hana Petrov', '2026-03-10', 12, [
      P('leave-allowance', 'leave-allowance', 'holiday leave annual pto entitlement', 'Full-time staff get 25 days of paid annual leave each year, plus public holidays. The leave year runs from 1 January.'),
      P('leave-request', 'leave-request', 'request book approve approval holiday leave', 'Request leave in the HR portal at least two weeks ahead. Your manager approves it within three working days.'),
      P('leave-carry', 'leave-carry', 'carry over unused leave holiday', 'You can carry over up to 5 unused days into the next year. They must be used by 31 March.'),
    ]),
    doc('d-sick', 'Sick leave and absence', 'policies', 'all', 'Hana Petrov', '2026-06-02', 12, [
      P('sick-report', 'sick-report', 'sick ill absence fitnote doctor unwell report', 'Tell your manager before 9:30 on the first day you are sick. A fit note is needed after 7 calendar days.'),
    ]),
    doc('d-exp-new', 'Travel and expenses policy (2026)', 'policies', 'all', 'Marcus Webb', '2026-09-15', 12, [
      P('meal-limit', 'meal-limit', 'meal food dinner lunch perdiem expenses claim travel reimburse', 'Meals while travelling are reimbursed up to $75 per day, with a receipt.'),
      P('expense-deadline', 'expense-deadline', 'expenses claim submit deadline reimburse receipt', 'Submit expense claims within 30 days of spending. Claims older than 60 days need finance director approval.'),
      P('flights', 'flights', 'flight hotel book travel desk economy', 'Book flights and hotels through the travel desk. Economy class is standard for flights under 6 hours.'),
    ]),
    doc('d-exp-old', 'Expenses guide (2023)', 'wiki', 'all', 'Marcus Webb', '2023-04-20', 12, [
      P('meal-limit-old', 'meal-limit', 'meal food dinner lunch perdiem expenses claim travel reimburse', 'Meals while travelling are reimbursed up to $50 per day. Keep your receipts.'),
    ]),
    doc('d-wfh', 'Remote and hybrid working', 'policies', 'all', 'Hana Petrov', '2026-01-12', 12, [
      P('wfh-hybrid', 'wfh-hybrid', 'remote hybrid wfh home work office', 'Hybrid staff work from the office on Tuesdays and Thursdays. Fully remote work needs manager and HR approval.'),
      P('wfh-abroad', 'wfh-abroad', 'abroad overseas country', 'Working from abroad is limited to 20 days a year and needs approval from HR and IT security.'),
    ]),
    doc('d-vpn', 'VPN and password help', 'wiki', 'all', 'Ines Okafor', '2026-08-04', 12, [
      P('vpn-setup', 'vpn-setup', 'vpn install connect work account', 'Install the company VPN from the IT portal and sign in with your work account.'),
      P('password-reset', 'password-reset', 'password reset forgot login mfa phone', 'Reset a forgotten password on the self-service page. It sends a code to your phone. Passwords need at least 14 characters.'),
    ]),
    doc('d-laptop', 'Laptop and equipment requests', 'wiki', 'all', 'Ines Okafor', '2025-02-18', 12, [
      P('laptop-request', 'laptop-request', 'laptop equipment device request replacement new', 'New starters get a laptop on day one. For a replacement, make a request in the IT portal and allow 5 working days.'),
    ]),
    doc('d-onboard', 'New starter checklist', 'wiki', 'all', 'Sam Rivera', '2026-10-01', 12, [
      P('onboard-week1', 'onboard-week1', 'onboarding starter induction week buddy safety checklist', 'In week one you get IT set up, a safety induction and a buddy. Your manager books your 30-day check-in.'),
    ]),
    doc('d-incident', 'Production incident runbook', 'wiki', 'engineering', 'Ines Okafor', '2026-10-20', 6, [
      P('incident-sev1', 'incident-sev1', 'incident outage oncall severity runbook', 'For a severity 1 incident, page the on-call engineer, open the incident channel and post an update every 30 minutes. Write the review within 5 days.'),
    ]),
    doc('d-deploy', 'Release and deploy checklist', 'wiki', 'engineering', 'Ines Okafor', '2026-07-14', 6, [
      P('deploy-rules', 'deploy-rules', 'deploy release rollback pull request review checklist', 'Deploy on weekdays before 15:00. Every release needs a reviewed pull request and a rollback note.'),
    ]),
    doc('d-salary', 'Salary bands and pay review', 'policies', 'hr', 'Hana Petrov', '2026-05-05', 12, [
      P('salary-band', 'salary-band', 'salary pay band review bonus raise range', 'Pay reviews happen in April. Band 3 ranges from $62,000 to $78,000.'),
    ]),
    doc('d-wifi', '#ask-it digest: Wi-Fi and printers', 'chat', 'all', 'Ines Okafor', '2026-11-10', 6, [
      P('wifi-network', 'wifi-network', 'wifi internet guest network office', 'Use the Northbridge-Staff network in the office. The guest network password changes every Monday and is posted at reception.'),
    ]),
    doc('d-invoice', 'Support record: invoice disputes', 'support', 'all', 'Marcus Webb', '2026-10-28', 6, [
      P('invoice-dispute', 'invoice-dispute', 'invoice dispute billing customer escalate finance', 'Customers can dispute an invoice within 14 days. Escalate disputes over $5,000 to the finance team.'),
    ]),
  ];
}
const PASS = (d) => d.passages.map((p) => ({ ...p, docId: d.id }));
const idx = (p, d) => ({ kw: concepts(p.keywords), title: concepts(d.title), text: concepts(p.text) });
export function docState(d) {
  const due = addMonths(d.updated, d.reviewMonths); const days = daysUntil(due);
  return { due, days, state: days < 0 ? 'outdated' : days <= SOON_DAYS ? 'soon' : 'current' };
}
export const canRead = (S, user, d) => !d.retired && S.sources[d.source] && (d.access === 'all' || user.groups.includes(d.access));

// ---- state
export function newState() {
  const S = { docs: seedDocs(), sources: { policies: true, wiki: true, chat: true, support: true, uploads: true }, threads: {}, gaps: [], flagged: [], requests: [], stale: { 'd-exp-old': 6, 'd-laptop': 4 }, audit: [], seq: 0, clock: 9 * 60 + 14 };
  for (const u of Object.keys(USERS)) S.threads[u] = [];
  const q = 'Is there a gym or wellness allowance?'; S.gaps.push({ key: keyOf(q), q, asks: 3, askers: ['Amira Khan', 'Dev Patel'], status: 'open', first: 'Last week' });
  S.audit.push(
    { t: 'Yesterday 16:20', userId: 'amira', who: 'Amira Khan', kind: 'ask', text: 'Asked: "How do I reset my password?" Answered from VPN and password help.' },
    { t: 'Yesterday 11:05', userId: 'dev', who: 'Dev Patel', kind: 'ask', text: 'Asked: "Is there a gym or wellness allowance?" No approved answer, added to unanswered questions.' },
  );
  return S;
}
const stamp = (S) => { S.clock += 2; return `Today ${String(Math.floor(S.clock / 60)).padStart(2, '0')}:${String(S.clock % 60).padStart(2, '0')}`; };
const log = (S, user, kind, text) => { S.audit.unshift({ t: stamp(S), userId: user.id, who: user.name, kind, text }); };
const blocked = (S, user, text) => { log(S, user, 'blocked', text); return { ok: false, reason: text }; };
const isStaff = (u) => u.type !== 'employee';
const owns = (u, d) => u.type === 'admin' || (u.type === 'owner' && d.owner === u.name);

// ---- retrieval
function rank(S, user, q, visible) {
  const qc = concepts(q); const out = [];
  for (const d of S.docs) {
    const open = canRead(S, user, d); if (visible !== open) continue;
    if (!S.sources[d.source] || d.retired) continue;
    for (const p of d.passages) {
      const ix = idx(p, d); let score = 0, hit = 0;
      for (const c of qc) { const w = ix.kw.has(c) ? 3 : ix.title.has(c) ? 2 : ix.text.has(c) ? 1 : 0; if (w) { score += w; hit++; } }
      const ratio = qc.size ? hit / qc.size : 0;
      if (score >= 3 && ratio >= 0.6) out.push({ doc: d, p, score, ratio });
    }
  }
  return out.sort((a, b) => b.score - a.score || (b.doc.updated > a.doc.updated ? 1 : -1));
}
const srcView = (d, p) => ({ docId: d.id, title: d.title, source: d.source, sourceLabel: SOURCES[d.source].label, owner: d.owner, updated: d.updated, state: docState(d).state, passageId: p.id, text: p.text });

function ask(S, user, q) {
  q = String(q ?? '').trim();
  if (!q) return { ok: false, reason: 'Type a question first.' };
  if (q.length > MAX_QUESTION) return { ok: false, reason: `Keep the question under ${MAX_QUESTION} characters.` };
  const id = `q${++S.seq}`; const key = keyOf(q);
  let res;
  const visible = rank(S, user, q, true);
  if (visible.length) {
    let best = visible[0];
    const same = visible.filter((v) => v.p.topic === best.p.topic);
    const newest = [...same].sort((a, b) => (b.doc.updated > a.doc.updated ? 1 : -1))[0]; best = newest;
    const older = same.filter((v) => v.doc.id !== best.doc.id);
    const extra = visible.find((v) => v.doc.id === best.doc.id && v.p.id !== best.p.id && v.score >= best.score * 0.9);
    const notes = []; const st = docState(best.doc);
    if (st.state === 'outdated') { notes.push({ kind: 'warn', text: `This document is past its review date (last reviewed ${fmtDate(best.doc.updated)}). Check with ${best.doc.owner} before relying on it.` }); S.stale[best.doc.id] = (S.stale[best.doc.id] || 0) + 1; }
    for (const o of older) { notes.push({ kind: 'warn', text: `An older document, "${o.doc.title}" (reviewed ${fmtDate(o.doc.updated)}), says something different. It was not used, and its owner has been flagged.` }); S.stale[o.doc.id] = (S.stale[o.doc.id] || 0) + 1; }
    const sources = [srcView(best.doc, best.p), ...(extra ? [srcView(extra.doc, extra.p)] : []), ...older.map((o) => ({ ...srcView(o.doc, o.p), superseded: true }))];
    res = { status: 'answered', answer: best.p.text + (extra ? ' ' + extra.p.text : ''), sources, notes, confidence: best.ratio >= 0.99 && best.score >= 6 ? 'High' : 'Medium' };
    const g = S.gaps.find((x) => x.key === key && x.status === 'open'); if (g) { g.status = 'resolved'; g.resolvedBy = 'Now answered by ' + best.doc.title; }
    log(S, user, 'ask', `Asked: "${q}" Answered from ${best.doc.title}${older.length ? ' (an older document disagreed)' : ''}.`);
  } else {
    const hidden = rank(S, user, q, false);
    if (hidden.length) {
      res = { status: 'restricted', answer: 'I found something that matches, but it is in a document you do not have access to, so I cannot share it.', sources: [], notes: [], group: GROUPS[hidden[0].doc.access] };
      log(S, user, 'blocked', `Asked: "${q}" A restricted document matched; nothing was shared.`);
    } else {
      res = { status: 'unanswered', answer: 'I could not find an approved answer to this, so I will not guess. I have added it to the unanswered questions for the owners.', sources: [], notes: [] };
      let g = S.gaps.find((x) => x.key === key && x.status === 'open');
      if (g) { g.asks++; if (!g.askers.includes(user.name)) g.askers.push(user.name); } else S.gaps.push({ key, q, asks: 1, askers: [user.name], status: 'open', first: 'Today' });
      log(S, user, 'gap', `Asked: "${q}" No approved answer, added to unanswered questions.`);
    }
  }
  S.threads[user.id].push({ id, q, res, feedback: null });
  return { ok: true, id, message: null, res };
}

export function openDoc(S, user, docId, passageId) {
  const d = S.docs.find((x) => x.id === docId);
  if (!d) return { ok: false, reason: 'That document does not exist.' };
  if (!canRead(S, user, d)) return blocked(S, user, `${user.short} tried to open a restricted or disconnected document. Access was refused.`);
  const st = docState(d);
  return { ok: true, doc: { id: d.id, title: d.title, source: d.source, sourceLabel: SOURCES[d.source].label, owner: d.owner, updated: d.updated, access: GROUPS[d.access], state: st, passages: d.passages.map((p) => ({ id: p.id, text: p.text, cited: p.id === passageId })) } };
}

// ---- views for each role
export const suggestionsFor = (user) => [
  'How many days of annual leave do I get?', 'What is the meal limit when travelling?', 'How do I request a new laptop?', 'What is the salary range for band 3?',
  ...(user.groups.includes('engineering') ? ['What do I do in a severity 1 incident?'] : []), 'Is there a parental leave policy?', 'What is the office Wi-Fi network?',
].slice(0, 6);

export function library(S, user) {
  return S.docs.map((d) => {
    const open = canRead(S, user, d); const st = docState(d);
    return { id: d.id, title: d.title, source: d.source, sourceLabel: SOURCES[d.source].label, owner: d.owner, updated: d.updated, access: GROUPS[d.access], state: st, retired: d.retired, open, connected: S.sources[d.source], passages: d.passages.length, stale: S.stale[d.id] || 0 };
  }).filter((x) => (isStaff(user) ? true : x.open)).sort((a, b) => a.title.localeCompare(b.title));
}
export function attention(S, user) {
  if (!isStaff(user)) return null;
  const docs = S.docs.filter((d) => !d.retired && owns(user, d)).map((d) => ({ d, st: docState(d) })).filter((x) => x.st.state !== 'current').sort((a, b) => a.st.days - b.st.days);
  return {
    outdated: docs.map(({ d, st }) => ({ id: d.id, title: d.title, owner: d.owner, updated: d.updated, state: st.state, days: st.days, due: st.due, hits: S.stale[d.id] || 0, sourceLabel: SOURCES[d.source].label })),
    gaps: S.gaps.filter((g) => g.status === 'open').sort((a, b) => b.asks - a.asks),
    resolved: S.gaps.filter((g) => g.status !== 'open'),
    flagged: S.flagged, requests: S.requests,
  };
}
export function auditFor(S, user) {
  if (user.type === 'admin') return S.audit;
  const staffKinds = new Set(['review', 'retire', 'source', 'publish']);
  return S.audit.filter((e) => e.userId === user.id || (user.type === 'owner' && staffKinds.has(e.kind)));
}

// ---- actions
export function act(S, userId, action, payload = {}) {
  const user = typeof userId === 'string' ? USERS[userId] : userId;
  switch (action) {
    case 'ask': return ask(S, user, payload.q);
    case 'open': return openDoc(S, user, payload.docId, payload.passageId);
    case 'feedback': {
      const e = S.threads[user.id].find((t) => t.id === payload.id); if (!e || e.res.status === 'unanswered') return { ok: false, reason: 'There is nothing to rate here.' };
      e.feedback = payload.helpful ? 'yes' : 'no';
      if (!payload.helpful) { S.flagged.unshift({ id: e.id, q: e.q, who: user.name, titles: e.res.sources.filter((s) => !s.superseded).map((s) => s.title), t: stamp(S) }); log(S, user, 'feedback', `Marked an answer to "${e.q}" as not helpful.`); return { ok: true, message: 'Thanks. The owners will see this answer.' }; }
      log(S, user, 'feedback', `Marked an answer to "${e.q}" as helpful.`); return { ok: true, message: 'Thanks for the feedback.' };
    }
    case 'request': {
      const e = S.threads[user.id].find((t) => t.id === payload.id); if (!e || e.res.status !== 'restricted') return { ok: false, reason: 'There is no restricted answer to request access for.' };
      if (S.requests.some((r) => r.userId === user.id && r.q === e.q)) return { ok: false, reason: 'You have already asked for access to this.' };
      S.requests.unshift({ id: `a${++S.seq}`, userId: user.id, who: user.name, q: e.q, group: e.res.group, t: stamp(S), status: 'waiting' });
      log(S, user, 'access', `Asked for access to the ${e.res.group} documents (question: "${e.q}"). Waiting for the document owner.`);
      return { ok: true, message: 'Request sent to the document owner. They decide; the assistant never shares the content on its own.' };
    }
    case 'review': {
      const d = S.docs.find((x) => x.id === payload.docId); if (!d) return { ok: false, reason: 'That document does not exist.' };
      if (!owns(user, d)) return blocked(S, user, `${user.short} tried to mark "${d.title}" as reviewed. Only its owner or the knowledge admin can.`);
      d.updated = TODAY; delete S.stale[d.id]; log(S, user, 'review', `Marked "${d.title}" as reviewed. The next review is due ${fmtDate(docState(d).due)}.`);
      return { ok: true, message: `"${d.title}" is marked as reviewed. Next review ${fmtDate(docState(d).due)}.` };
    }
    case 'retire': {
      const d = S.docs.find((x) => x.id === payload.docId); if (!d) return { ok: false, reason: 'That document does not exist.' };
      if (!owns(user, d)) return blocked(S, user, `${user.short} tried to retire "${d.title}". Only its owner or the knowledge admin can.`);
      d.retired = true; delete S.stale[d.id]; log(S, user, 'retire', `Retired "${d.title}". It no longer appears in answers.`);
      return { ok: true, message: `"${d.title}" is retired and will not appear in answers.` };
    }
    case 'source': {
      if (user.type !== 'admin') return blocked(S, user, `${user.short} tried to change a connected source. Only the knowledge admin can.`);
      if (!SOURCES[payload.source]) return { ok: false, reason: 'Unknown source.' };
      S.sources[payload.source] = !!payload.on; log(S, user, 'source', `${payload.on ? 'Connected' : 'Disconnected'} ${SOURCES[payload.source].label}. ${payload.on ? 'Its content can appear in answers again.' : 'Its content no longer appears in answers.'}`);
      return { ok: true, message: `${SOURCES[payload.source].label} ${payload.on ? 'connected' : 'disconnected'}.` };
    }
    case 'answerGap': {
      if (!isStaff(user)) return blocked(S, user, `${user.short} tried to publish an answer. Only owners and the knowledge admin can.`);
      const key = payload.key || keyOf(payload.q || ''); const g = S.gaps.find((x) => x.key === key && x.status === 'open');
      if (!g) return { ok: false, reason: 'That question is no longer open.' };
      const text = String(payload.text ?? '').trim();
      if (text.length < 20) return { ok: false, reason: 'Write a fuller answer (at least 20 characters).' };
      if (text.length > 500) return { ok: false, reason: 'Keep the answer under 500 characters.' };
      const id = `d-new${++S.seq}`;
      S.docs.push({ id, title: `Answer: ${g.q.replace(/\?$/, '')}`, source: 'wiki', access: 'all', owner: user.name, updated: TODAY, reviewMonths: 12, retired: false,
        passages: [{ id: `${id}-p`, topic: id, keywords: g.q, text }] });
      g.status = 'resolved'; g.resolvedBy = `Answered by ${user.name}`;
      log(S, user, 'publish', `Published an approved answer to "${g.q}" in the team wiki. Owner: ${user.name}.`);
      return { ok: true, message: 'Published to the team wiki for all staff. The next review is in 12 months.' };
    }
    default: return { ok: false, reason: 'Unknown action.' };
  }
}

// ---- guided walk-throughs
export const SCENARIOS = [
  { id: 'ask', title: 'Ask and get a sourced answer', blurb: 'Plain words in, an answer and its source out.', steps: [
    { as: 'amira', tab: 'ask', action: 'ask', payload: { q: 'How many days of annual leave do I get?' }, caption: 'Amira asks in plain words. The answer is taken from the leave policy, and says so.' },
    { as: 'amira', tab: 'ask', action: 'open', payload: { docId: 'd-leave', passageId: 'leave-allowance' }, caption: 'Every answer links to its source, so she can check the exact wording.' },
    { as: 'amira', tab: 'ask', action: 'ask', payload: { q: 'What is the meal limit when travelling?' }, caption: 'Two documents answer this differently. The assistant uses the newer one and flags the older one.' },
  ] },
  { id: 'access', title: 'Permissions in action', blurb: 'People only get what they are allowed to see.', steps: [
    { as: 'amira', tab: 'ask', action: 'ask', payload: { q: 'What is the salary range for band 3?' }, caption: 'Amira is not in HR. The assistant will not share what the restricted document says.' },
    { as: 'amira', tab: 'ask', action: 'request', payload: { last: true }, caption: 'She can ask for access. It goes to the document owner, who decides.' },
    { as: 'dev', tab: 'ask', action: 'ask', payload: { q: 'What do I do in a severity 1 incident?' }, caption: 'Dev is an engineer, so the incident runbook is open to him.' },
    { as: 'amira', tab: 'ask', action: 'ask', payload: { q: 'What do I do in a severity 1 incident?' }, caption: 'The same question from Amira: no access, so no content.' },
    { as: 'hana', tab: 'ask', action: 'ask', payload: { q: 'What is the salary range for band 3?' }, caption: 'Hana owns the HR documents, so she gets the answer.' },
  ] },
  { id: 'stale', title: 'Out-of-date documents', blurb: 'Answers warn you, and owners get a to-do list.', steps: [
    { as: 'dev', tab: 'ask', action: 'ask', payload: { q: 'How do I request a new laptop?' }, caption: 'The answer comes from a document past its review date, and says so.' },
    { as: 'sam', tab: 'attention', caption: 'Sam, the knowledge admin, sees which documents are out of date and how often answers relied on them.' },
    { as: 'sam', tab: 'attention', action: 'review', payload: { docId: 'd-laptop' }, caption: 'The owner confirms it is still right and marks it reviewed.' },
    { as: 'dev', tab: 'ask', action: 'ask', payload: { q: 'How do I request a new laptop?' }, caption: 'The same question again: the warning is gone.' },
  ] },
  { id: 'gaps', title: 'Unanswered questions', blurb: 'Gaps are logged, then closed by an owner.', steps: [
    { as: 'amira', tab: 'ask', action: 'ask', payload: { q: 'What is our parental leave policy?' }, caption: 'Nothing approved covers this. It is logged instead of guessed.' },
    { as: 'hana', tab: 'attention', caption: 'Hana owns HR documents. She sees the gap and how many people asked.' },
    { as: 'hana', tab: 'attention', action: 'answerGap', payload: { q: 'What is our parental leave policy?', text: 'Parental leave: up to 26 weeks of paid leave for either parent. Tell HR at least 15 weeks before the due date.' }, caption: 'She writes an approved answer. It is published to the wiki with her as the owner.' },
    { as: 'amira', tab: 'ask', action: 'ask', payload: { q: 'What is our parental leave policy?' }, caption: 'Amira asks again and gets the approved answer, with its source.' },
  ] },
  { id: 'sources', title: 'Connected sources', blurb: 'Turn a source off and it leaves the answers.', steps: [
    { as: 'amira', tab: 'ask', action: 'ask', payload: { q: 'What is the office Wi-Fi network?' }, caption: 'This answer comes from an approved team chat digest.' },
    { as: 'sam', tab: 'library', action: 'source', payload: { source: 'chat', on: false }, caption: 'Sam disconnects the team chat source.' },
    { as: 'amira', tab: 'ask', action: 'ask', payload: { q: 'What is the office Wi-Fi network?' }, caption: 'Its content stops appearing in answers straight away.' },
    { as: 'sam', tab: 'library', action: 'source', payload: { source: 'chat', on: true }, caption: 'Sam reconnects it.' },
    { as: 'amira', tab: 'ask', action: 'ask', payload: { q: 'What is the office Wi-Fi network?' }, caption: 'The answer is back, and the open gap closes by itself.' },
  ] },
];

export function runStep(S, st) {
  if (!st.action) return { ok: true };
  const payload = { ...(st.payload || {}) };
  if (st.action === 'request') { const t = S.threads[st.as].at(-1); payload.id = t?.id; }
  return act(S, st.as, st.action, payload);
}


// ---- documents people add (pasted or uploaded), chunked into passages
export const MAX_DOC_CHARS = 60000;
export const MAX_DOCS = 12;
export function chunk(text, size = 700) {
  const clean = String(text).replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  const paras = clean.split(/\n\s*\n/).map((x) => x.replace(/\n/g, ' ').trim()).filter(Boolean); const out = []; let cur = '';
  for (const para of paras) {
    const sents = para.length > size ? para.split(/(?<=[.!?])\s+/) : [para];
    for (const s_ of sents) {
      if ((cur + ' ' + s_).trim().length > size && cur) { out.push(cur.trim()); cur = ''; }
      if (s_.length > size) { for (let i = 0; i < s_.length; i += size) out.push(s_.slice(i, i + size)); continue; }
      cur = (cur + ' ' + s_).trim();
    }
    if (cur.length > size * .6) { out.push(cur.trim()); cur = ''; }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export function addDocument(S, user, { title, text, access = 'all', id = null }) {
  title = String(title ?? '').trim().slice(0, 90); text = String(text ?? '');
  if (title.length < 2) return { ok: false, reason: 'Give the document a title.' };
  if (text.trim().length < 40) return { ok: false, reason: 'The document needs some text (at least 40 characters).' };
  if (text.length > MAX_DOC_CHARS) text = text.slice(0, MAX_DOC_CHARS);
  if (!GROUPS[access]) return { ok: false, reason: 'Choose who can open it.' };
  if (access !== 'all' && !user.groups.includes(access) && user.type !== 'admin') return { ok: false, reason: 'You can only share documents with groups you belong to.' };
  if (S.docs.filter((d) => d.source === 'uploads').length >= MAX_DOCS) return { ok: false, reason: `This demo keeps up to ${MAX_DOCS} added documents. Remove one first.` };
  const docId = id || `u-${Date.now().toString(36)}-${++S.seq}`;
  const parts = chunk(text).map((t, i) => ({ id: `${docId}-p${i + 1}`, topic: `${docId}-p${i + 1}`, keywords: '', text: t }));
  S.docs.push({ id: docId, title, source: 'uploads', access, owner: user.name, updated: TODAY, reviewMonths: 12, passages: parts, retired: false, added: { by: user.id, chars: text.length, text } });
  log(S, user, 'publish', `Added "${title}" (${parts.length} passage${parts.length === 1 ? '' : 's'}), open to ${GROUPS[access]}.`);
  return { ok: true, id: docId, message: `"${title}" added: ${parts.length} passage${parts.length === 1 ? '' : 's'}, open to ${GROUPS[access]}.` };
}

export function removeDocument(S, user, docId) {
  const i = S.docs.findIndex((d) => d.id === docId && d.source === 'uploads');
  if (i < 0) return { ok: false, reason: 'That document is not one of the added documents.' };
  const d = S.docs[i];
  if (user.type !== 'admin' && d.owner !== user.name) return blocked(S, user, `${user.short} tried to remove "${d.title}". Only the person who added it or the admin can.`);
  S.docs.splice(i, 1); log(S, user, 'retire', `Removed the added document "${d.title}".`);
  return { ok: true, message: `"${d.title}" removed.` };
}

// ---- ranked search (BM25 over stems and synonyms), used to pick the passages the AI may read
function conceptList(text) { const out = []; for (const w of words(text)) { if (STOP.has(w)) continue; const s_ = stem(w); if (s_) out.push(SYN.get(s_) || s_); } return out; }

export function search(S, user, q, k = 6, visible = true) {
  const qc = [...new Set(conceptList(q))]; if (!qc.length) return [];
  const pool = [];
  for (const d of S.docs) {
    if (!S.sources[d.source] || d.retired) continue;
    const open = d.access === 'all' || user.groups.includes(d.access);
    if (open !== visible) continue;
    for (const p of d.passages) pool.push({ doc: d, p, toks: conceptList(`${d.title} ${p.keywords} ${p.keywords} ${p.text}`) });
  }
  if (!pool.length) return [];
  const N = pool.length, avg = pool.reduce((a, x) => a + x.toks.length, 0) / N, df = new Map();
  for (const x of pool) for (const c of new Set(x.toks)) df.set(c, (df.get(c) || 0) + 1);
  const k1 = 1.4, b = 0.7, out = [];
  for (const x of pool) {
    let sc = 0, hit = 0; const tf = new Map();
    for (const c of x.toks) tf.set(c, (tf.get(c) || 0) + 1);
    for (const c of qc) {
      const f = tf.get(c) || 0; if (!f) continue; hit++;
      const idf = Math.log(1 + (N - df.get(c) + 0.5) / (df.get(c) + 0.5));
      sc += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * x.toks.length / avg));
    }
    if (hit) out.push({ doc: x.doc, p: x.p, score: sc, coverage: hit / qc.length });
  }
  return out.filter((x) => x.coverage >= 0.34 && x.score >= 0.8)
    .sort((a, b_) => b_.score - a.score || (b_.doc.updated > a.doc.updated ? 1 : -1)).slice(0, k);
}

// ---- record an answer written outside the engine (the AI), with the same checks and audit trail as a rule-based answer
export function record(S, user, q, res) {
  q = String(q ?? '').trim(); const id = `q${++S.seq}`; const key = keyOf(q);
  if (res.status === 'answered') {
    const used = [...new Set(res.sources.filter((s_) => !s_.superseded).map((s_) => s_.docId))].map((i) => S.docs.find((d) => d.id === i)).filter(Boolean);
    for (const d of used) {
      if (docState(d).state !== 'outdated') continue;
      S.stale[d.id] = (S.stale[d.id] || 0) + 1;
      if (!res.notes.some((n) => n.doc === d.id)) res.notes.push({ kind: 'warn', doc: d.id, text: `"${d.title}" is past its review date (last reviewed ${fmtDate(d.updated)}). Check with ${d.owner} before relying on it.` });
    }
    const g = S.gaps.find((x) => x.key === key && x.status === 'open');
    if (g) { g.status = 'resolved'; g.resolvedBy = 'Now answered by ' + (used[0]?.title || 'an approved document'); }
    log(S, user, 'ask', `Asked: "${q}" Answered${res.provider ? ` by ${res.provider}` : ''} from ${used.map((d) => d.title).join(', ') || 'approved documents'}.`);
  } else if (res.status === 'restricted') {
    log(S, user, 'blocked', `Asked: "${q}" A restricted document matched; nothing was shared.`);
  } else {
    const g = S.gaps.find((x) => x.key === key && x.status === 'open');
    if (g) { g.asks++; if (!g.askers.includes(user.name)) g.askers.push(user.name); }
    else S.gaps.push({ key, q, asks: 1, askers: [user.name], status: 'open', first: 'Today' });
    log(S, user, 'gap', `Asked: "${q}" No approved answer, added to unanswered questions.`);
  }
  S.threads[user.id].push({ id, q, res, feedback: null });
  return { ok: true, id, res };
}

export const passageView = (x) => srcView(x.doc, x.p);
export const restrictedGroup = (x) => GROUPS[x.doc.access];
