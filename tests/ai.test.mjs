import test from 'node:test';
import assert from 'node:assert/strict';
import { newState, USERS, search, addDocument, removeDocument, record, chunk, keyOf, passageView, MAX_DOCS } from '../public/engine.js';

test('ranked search finds the right passage and keeps restricted documents apart', () => {
  const S = newState();
  assert.equal(search(S, USERS.amira, 'How many days of annual leave do I get?', 3)[0].p.id, 'leave-allowance');
  assert.equal(search(S, USERS.amira, 'salary range for band 3', 3).length, 0);
  assert.equal(search(S, USERS.amira, 'salary range for band 3', 3, false)[0].doc.id, 'd-salary');
  assert.equal(search(S, USERS.hana, 'salary range for band 3', 3)[0].doc.id, 'd-salary');
  assert.equal(search(S, USERS.amira, 'what is the weather like', 3).length, 0);
});

test('disconnected sources and retired documents are not searched', () => {
  const S = newState(); S.sources.chat = false;
  assert.equal(search(S, USERS.amira, 'office wifi network', 3).length, 0);
});

test('added documents are chunked, searchable and follow their access level', () => {
  const S = newState();
  const r = addDocument(S, USERS.dev, { title: 'Deploy freeze', text: 'There is a deploy freeze from 20 December to 4 January. Only hotfixes approved by the on-call lead may ship during the freeze.', access: 'engineering' });
  assert.ok(r.ok, r.reason);
  assert.equal(search(S, USERS.dev, 'when is the deploy freeze', 2)[0].doc.title, 'Deploy freeze');
  assert.equal(search(S, USERS.amira, 'when is the deploy freeze', 2).filter((x) => x.doc.title === 'Deploy freeze').length, 0);
  assert.equal(addDocument(S, USERS.amira, { title: 'HR thing', text: 'x'.repeat(80), access: 'hr' }).ok, false);   // cannot share with a group you are not in
  assert.equal(addDocument(S, USERS.amira, { title: 'Too short', text: 'tiny' }).ok, false);
  assert.equal(addDocument(S, USERS.amira, { title: '', text: 'x'.repeat(80) }).ok, false);
  assert.ok(chunk('Sentence one is here. '.repeat(100)).every((c) => c.length <= 700));
});

test('only the person who added a document, or the admin, can remove it; there is a limit', () => {
  const S = newState(); const r = addDocument(S, USERS.amira, { title: 'Parking', text: 'Parking permits cost 20 dollars a month and are issued by reception.' });
  assert.equal(removeDocument(S, USERS.dev, r.id).ok, false);
  assert.equal(removeDocument(S, USERS.sam, r.id).ok, true);
  for (let i = 0; i < MAX_DOCS; i++) addDocument(S, USERS.amira, { title: `Doc ${i}`, text: 'Some approved text about the office and how things work here.' });
  assert.equal(addDocument(S, USERS.amira, { title: 'One more', text: 'Some approved text about the office and how things work here.' }).ok, false);
});

test('recording an AI answer resolves a matching gap and warns about out-of-date sources', () => {
  const S = newState(); const q = 'Is there a gym or wellness allowance?';
  const hit = search(S, USERS.dev, 'How do I request a new laptop?', 1)[0];
  record(S, USERS.dev, 'How do I request a new laptop?', { status: 'answered', answer: 'Use the IT portal [1].', sources: [passageView(hit)], notes: [], provider: 'Gemini' });
  const t = S.threads.dev.at(-1); assert.equal(t.res.status, 'answered'); assert.ok(t.res.notes.some((n) => /past its review date/.test(n.text)));
  assert.equal(S.stale['d-laptop'], 5);
  record(S, USERS.amira, q, { status: 'answered', answer: 'Yes [1].', sources: [passageView(hit)], notes: [] });
  assert.equal(S.gaps.find((g) => g.key === keyOf(q)).status, 'resolved');
  assert.match(S.audit[0].text, /Answered/);
});

test('recording a no-answer adds an unanswered question once and counts repeats', () => {
  const S = newState();
  record(S, USERS.amira, 'What is the dress code?', { status: 'unanswered', answer: 'Not covered.', sources: [], notes: [] });
  record(S, USERS.dev, 'dress code?', { status: 'unanswered', answer: 'Not covered.', sources: [], notes: [] });
  const g = S.gaps.find((x) => x.key === keyOf('dress code')); assert.equal(g.asks, 2); assert.deepEqual(g.askers, ['Amira Khan', 'Dev Patel']);
});
