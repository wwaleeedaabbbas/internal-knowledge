import test from 'node:test';
import assert from 'node:assert/strict';
import { newState, act, concepts, keyOf, docState, library, attention, auditFor, SCENARIOS, runStep, TODAY, USERS } from '../public/engine.js';

const ask = (S, u, q) => { const r = act(S, u, 'ask', { q }); assert.ok(r.ok, r.reason); return r.res; };

test('plain words match through stems and synonyms', () => {
  assert.deepEqual([...concepts('time off')], [...concepts('holiday')]);
  assert.equal(keyOf('Is there a gym or wellness allowance?'), keyOf('gym allowance'));
  assert.deepEqual([...concepts('travelling')], [...concepts('travel')]);
  assert.deepEqual([...concepts('reimbursed')], [...concepts('reimburse')]);
  assert.deepEqual([...concepts('Wi-Fi')], [...concepts('wifi')]);
});

test('an answer is extracted from an approved passage and cites its source', () => {
  const S = newState();
  const r = ask(S, 'amira', 'How many days of annual leave do I get?');
  assert.equal(r.status, 'answered');
  assert.match(r.answer, /25 days/);
  assert.equal(r.sources[0].docId, 'd-leave');
  assert.equal(r.sources[0].passageId, 'leave-allowance');
  assert.equal(r.confidence, 'High');
  assert.equal(r.notes.length, 0);
});

test('synonyms find the right document', () => {
  const S = newState();
  assert.equal(ask(S, 'amira', 'How do I book time off?').sources[0].docId, 'd-leave');
  assert.equal(ask(S, 'amira', 'I forgot my login').sources[0].passageId, 'password-reset');
  assert.equal(ask(S, 'amira', 'Can I work from home on Fridays?').sources[0].docId, 'd-wfh');
  assert.equal(ask(S, 'amira', 'wifi password for guests').sources[0].docId, 'd-wifi');
});

test('two documents that disagree: the newer one is used and the older one is flagged', () => {
  const S = newState();
  const before = S.stale['d-exp-old'];
  const r = ask(S, 'amira', 'What is the meal limit when travelling?');
  assert.match(r.answer, /\$75/);
  assert.doesNotMatch(r.answer, /\$50/);
  assert.equal(r.sources[0].docId, 'd-exp-new');
  assert.ok(r.sources.some((s) => s.docId === 'd-exp-old' && s.superseded));
  assert.ok(r.notes.some((n) => /older document/.test(n.text)));
  assert.equal(S.stale['d-exp-old'], before + 1);
});

test('permissions: restricted content is never shared, only the fact that access is needed', () => {
  const S = newState();
  const r = ask(S, 'amira', 'What is the salary range for band 3?');
  assert.equal(r.status, 'restricted');
  assert.equal(r.group, 'HR only');
  assert.doesNotMatch(JSON.stringify(r), /62,000|78,000|Salary bands/);
  assert.equal(r.sources.length, 0);
  assert.equal(ask(S, 'hana', 'What is the salary range for band 3?').status, 'answered');
  assert.equal(ask(S, 'dev', 'What do I do in a severity 1 incident?').status, 'answered');
  assert.equal(ask(S, 'amira', 'What do I do in a severity 1 incident?').status, 'restricted');
});

test('opening a restricted document is refused and recorded', () => {
  const S = newState();
  const r = act(S, 'amira', 'open', { docId: 'd-salary' });
  assert.equal(r.ok, false);
  assert.equal(auditFor(S, USERS.amira)[0].kind, 'blocked');
  assert.equal(act(S, 'hana', 'open', { docId: 'd-salary' }).ok, true);
  assert.equal(act(S, 'amira', 'open', { docId: 'nope' }).ok, false);
});

test('employees do not see restricted documents in the library; the admin sees only their details', () => {
  const S = newState();
  assert.ok(!library(S, USERS.amira).some((d) => d.id === 'd-salary'));
  assert.ok(!library(S, USERS.amira).some((d) => d.id === 'd-incident'));
  assert.ok(library(S, USERS.dev).some((d) => d.id === 'd-incident'));
  const row = library(S, USERS.sam).find((d) => d.id === 'd-salary');
  assert.equal(row.open, false);
  assert.equal(act(S, 'sam', 'open', { docId: 'd-salary' }).ok, false);
});

test('review dates: outdated, due soon and current documents', () => {
  const S = newState();
  const st = (id) => docState(S.docs.find((d) => d.id === id));
  assert.equal(st('d-laptop').state, 'outdated');
  assert.equal(st('d-exp-old').state, 'outdated');
  assert.equal(st('d-wfh').state, 'soon');
  assert.equal(st('d-leave').state, 'current');
  assert.equal(TODAY, '2026-12-01');
});

test('an answer from an out-of-date document carries a warning and counts a hit', () => {
  const S = newState(); const before = S.stale['d-laptop'];
  const r = ask(S, 'dev', 'How do I request a new laptop?');
  assert.equal(r.status, 'answered');
  assert.ok(r.notes.some((n) => /past its review date/.test(n.text)));
  assert.equal(S.stale['d-laptop'], before + 1);
  assert.ok(attention(S, USERS.sam).outdated.some((d) => d.id === 'd-laptop' && d.hits === before + 1));
});

test('only the owner or the admin can mark a document reviewed or retire it', () => {
  const S = newState();
  assert.equal(act(S, 'dev', 'review', { docId: 'd-laptop' }).ok, false);
  assert.equal(act(S, 'hana', 'review', { docId: 'd-laptop' }).ok, false);
  assert.equal(act(S, 'dev', 'retire', { docId: 'd-exp-old' }).ok, false);
  assert.equal(auditFor(S, USERS.dev)[0].kind, 'blocked');
  assert.equal(act(S, 'sam', 'review', { docId: 'd-laptop' }).ok, true);
  assert.equal(docState(S.docs.find((d) => d.id === 'd-laptop')).state, 'current');
  assert.equal(S.stale['d-laptop'], undefined);
  assert.equal(act(S, 'hana', 'review', { docId: 'd-wfh' }).ok, true);
  assert.equal(ask(S, 'dev', 'How do I request a new laptop?').notes.length, 0);
});

test('a retired document no longer appears in answers', () => {
  const S = newState();
  assert.equal(act(S, 'sam', 'retire', { docId: 'd-exp-old' }).ok, true);
  const r = ask(S, 'amira', 'What is the meal limit when travelling?');
  assert.equal(r.notes.length, 0);
  assert.equal(r.sources.length, 1);
  assert.equal(act(S, 'amira', 'open', { docId: 'd-exp-old' }).ok, false);
});

test('unanswered questions are logged once, counted, and closed when an owner answers', () => {
  const S = newState();
  const r = ask(S, 'amira', 'What is our parental leave policy?');
  assert.equal(r.status, 'unanswered');
  assert.equal(ask(S, 'dev', 'parental leave policy please').status, 'unanswered');
  const g = attention(S, USERS.hana).gaps.find((x) => x.key === keyOf('parental leave'));
  assert.equal(g.asks, 2);
  assert.deepEqual(g.askers, ['Amira Khan', 'Dev Patel']);
  assert.equal(act(S, 'amira', 'answerGap', { q: 'What is our parental leave policy?', text: 'Up to 26 weeks of paid parental leave.' }).ok, false);
  assert.equal(act(S, 'hana', 'answerGap', { q: 'What is our parental leave policy?', text: 'short' }).ok, false);
  assert.equal(act(S, 'hana', 'answerGap', { q: 'What is our parental leave policy?', text: 'Up to 26 weeks of paid parental leave for either parent.' }).ok, true);
  const r2 = ask(S, 'amira', 'What is our parental leave policy?');
  assert.equal(r2.status, 'answered');
  assert.match(r2.answer, /26 weeks/);
  assert.equal(r2.sources[0].owner, 'Hana Petrov');
  assert.ok(!attention(S, USERS.hana).gaps.some((x) => x.key === keyOf('parental leave')));
});

test('the seeded gym question counts toward the same gap', () => {
  const S = newState();
  ask(S, 'amira', 'gym allowance');
  const g = attention(S, USERS.sam).gaps.find((x) => x.key === keyOf('gym allowance'));
  assert.equal(g.asks, 4);
});

test('disconnecting a source removes its content from answers at once', () => {
  const S = newState();
  assert.equal(ask(S, 'amira', 'What is the office Wi-Fi network?').status, 'answered');
  assert.equal(act(S, 'amira', 'source', { source: 'chat', on: false }).ok, false);
  assert.equal(act(S, 'sam', 'source', { source: 'chat', on: false }).ok, true);
  assert.equal(ask(S, 'amira', 'What is the office Wi-Fi network?').status, 'unanswered');
  assert.equal(act(S, 'sam', 'source', { source: 'chat', on: true }).ok, true);
  assert.equal(ask(S, 'amira', 'What is the office Wi-Fi network?').status, 'answered');
  assert.ok(!attention(S, USERS.sam).gaps.some((x) => x.key === keyOf('office wifi network')));
});

test('feedback: a not-helpful answer reaches the owners', () => {
  const S = newState();
  const r = act(S, 'amira', 'ask', { q: 'How many days of annual leave do I get?' });
  assert.equal(act(S, 'amira', 'feedback', { id: r.id, helpful: false }).ok, true);
  const f = attention(S, USERS.sam).flagged[0];
  assert.equal(f.q, 'How many days of annual leave do I get?');
  assert.deepEqual(f.titles, ['Annual leave policy']);
  const u = act(S, 'amira', 'ask', { q: 'gym' });
  assert.equal(act(S, 'amira', 'feedback', { id: u.id, helpful: true }).ok, false);
});

test('access requests are recorded once and cannot be made for answerable questions', () => {
  const S = newState();
  const a = act(S, 'amira', 'ask', { q: 'What is the salary range for band 3?' });
  assert.equal(act(S, 'amira', 'request', { id: a.id }).ok, true);
  assert.equal(act(S, 'amira', 'request', { id: a.id }).ok, false);
  assert.equal(attention(S, USERS.hana).requests.length, 1);
  const b = act(S, 'amira', 'ask', { q: 'How many days of annual leave do I get?' });
  assert.equal(act(S, 'amira', 'request', { id: b.id }).ok, false);
});

test('question checks, and employees get no attention list', () => {
  const S = newState();
  assert.equal(act(S, 'amira', 'ask', { q: '   ' }).ok, false);
  assert.equal(act(S, 'amira', 'ask', { q: 'x'.repeat(201) }).ok, false);
  assert.equal(attention(S, USERS.amira), null);
  assert.equal(act(S, 'amira', 'nope').ok, false);
});

test('each person has their own conversation and history', () => {
  const S = newState();
  ask(S, 'amira', 'How many days of annual leave do I get?');
  assert.equal(S.threads.amira.length, 1);
  assert.equal(S.threads.dev.length, 0);
  assert.ok(auditFor(S, USERS.amira).every((e) => e.userId === 'amira'));
  assert.ok(auditFor(S, USERS.sam).some((e) => e.userId === 'amira'));
  assert.ok(!auditFor(S, USERS.dev).some((e) => e.userId === 'amira'));
});

test('typed markup stays text and a long clock is deterministic', () => {
  const S = newState();
  const r = ask(S, 'amira', '<b>annual leave</b>');
  assert.equal(S.threads.amira[0].q, '<b>annual leave</b>');
  assert.equal(r.status, 'answered');
  assert.match(S.audit[0].t, /^Today \d\d:\d\d$/);
});

test('every guided walk-through runs and ends as described', () => {
  const expect = {
    ask: (S) => { assert.match(S.threads.amira.at(-1).res.answer, /\$75/); },
    access: (S) => { assert.equal(S.threads.amira.at(-1).res.status, 'restricted'); assert.equal(S.threads.hana.at(-1).res.status, 'answered'); assert.equal(S.requests.length, 1); },
    stale: (S) => { assert.equal(S.threads.dev.at(0).res.notes.length, 1); assert.equal(S.threads.dev.at(-1).res.notes.length, 0); },
    gaps: (S) => { assert.equal(S.threads.amira[0].res.status, 'unanswered'); assert.equal(S.threads.amira.at(-1).res.status, 'answered'); },
    sources: (S) => { assert.deepEqual(S.threads.amira.map((t) => t.res.status), ['answered', 'unanswered', 'answered']); },
  };
  for (const sc of SCENARIOS) {
    const S = newState();
    for (const st of sc.steps) { const r = runStep(S, st); if (st.action) assert.ok(r.ok, `${sc.id}: ${r.reason}`); }
    expect[sc.id](S);
  }
});
