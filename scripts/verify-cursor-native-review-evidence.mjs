#!/usr/bin/env node
// Read-only verification against actual public GitHub review/check evidence.
// No model invocation, synthetic event, mocked transport, or review request.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { readReviewActivity } from './lib/pr-review-activity.mjs';
import { fetchReviewHistory, fetchCursorBugbotChecks } from './lib/pr-review-history.mjs';
import { reviewActivityEvents } from './lib/bot-wait-presence.mjs';
import { isCursorRequiredKey, eventSatisfiesRequiredKey, missingRequiredKeysFromEvents, blockingMissingRequiredKeys } from './lib/bot-wait-config.mjs';

const sha = body => createHash('sha256').update(body).digest('hex');
const keys = ['cursor', 'cursor[bot]'];

function nativeEvents(owner, name, number, observedHead) {
  const pr = readReviewActivity(owner, name, number);
  assert.equal(pr.headRefOid, observedHead, 'Public evidence head changed; refresh genuine evidence before verification');
  pr.reviews = { nodes: fetchReviewHistory(owner, name, number) };
  pr.cursorChecks = fetchCursorBugbotChecks(owner, name, observedHead);
  return { pr, events: reviewActivityEvents(pr).filter(e => isCursorRequiredKey(e.login)) };
}

function eventByBody(events, digest, kind) {
  const matches = events.filter(e => e.kind === kind && sha(e.body) === digest);
  assert.equal(matches.length, 1, 'Pinned native evidence changed or absent');
  return matches[0];
}

function accepted(event, expectedHeadSha) {
  const answers = keys.map(key => eventSatisfiesRequiredKey(event.login, event.body, key, { expectedHeadSha, event }));
  assert.equal(answers[0], answers[1], 'Cursor aliases must use the same typed predicate');
  return answers[0];
}

function remainsMissing(events, expectedHeadSha) {
  return blockingMissingRequiredKeys(missingRequiredKeysFromEvents(keys, events, { expectedHeadSha }), events, { expectedHeadSha });
}

export async function verifyCursorNativeEvidence() {
  // Owner's real operational Cursor comments and reply/blank-review negative controls.
  const ar = nativeEvents('yanniedog', 'AR-local', 1260, 'ac86b228c2dc5f11733d24123c20a69fda01ba26');
  for (const digest of [
    '4aa936bf63e9331246d15ce4f98a6e243379e4d181e515e0b24a0752edfe32de',
    'da2ec47c8f3f4dfccae8f0a221784bb07ca6aa2d46cbbe69fed0c8f2bba74ab4',
    'b8ad44a4cdecb9ae0e7aa4aa9418b795842732cffe188c88f7e99b9375fd8cbc',
  ]) assert.equal(accepted(eventByBody(ar.events, digest, 'issue_comment'), ar.pr.headRefOid), false);
  assert.deepEqual(remainsMissing(ar.events, ar.pr.headRefOid), keys);

  // Genuine Cursor Bugbot GitHub review envelopes and native successful newer-head check.
  const old = '7e62cb9b556182102418009fb0d1a3e7baa25a0f';
  const newer = 'abca01aa50be83a1464445409cc791c9d993a7af';
  const mm = nativeEvents('MetaMask', 'contract-metadata', 1856, newer);
  for (const [kind, digest] of [
    ['review', '757c85f03c6600015e46dac51a969ad4495b35dfceec75dd33c637dde303b541'],
    ['inline_comment', '624a7a930bc8962758197bd37f2ce43bf213b2093d685577f5facbcaa5b9df29'],
  ]) {
    const event = eventByBody(mm.events, digest, kind);
    assert.equal(accepted(event, old), true, 'Actual historical reviewed commit should qualify');
    assert.equal(accepted(event, newer), false, 'Historical review must not qualify newer observed commit');
    assert.deepEqual(remainsMissing([event], newer), keys);
  }
  const success = mm.events.filter(e => e.kind === 'check_run' && e.check?.id === 85011134587);
  assert.equal(success.length, 1);
  assert.equal(accepted(success[0], newer), true);
  assert.equal(accepted(success[0], old), false);
  assert.deepEqual(remainsMissing(mm.events, newer), []);

  const oldChecks = fetchCursorBugbotChecks('MetaMask', 'contract-metadata', old);
  const neutral = reviewActivityEvents({ cursorChecks: oldChecks }).filter(e => e.check?.id === 85009059574);
  assert.equal(neutral.length, 1);
  assert.equal(neutral[0].check.conclusion, 'neutral');
  assert.equal(accepted(neutral[0], old), false);
  assert.deepEqual(remainsMissing(neutral, old), keys);

  // Independent second actual repository and earlier review/current check identity.
  const chiaOld = '4be6090287792b3129d338cad0f6b2eec304bfd2';
  const chiaNew = '5e62a34aba34b2553e50b2d63d7e37cc8e56460c';
  const chia = nativeEvents('Chia-Network', 'chips', 198, chiaNew);
  for (const [kind, digest] of [
    ['review', '881680f8a638d12dba14e8d5914efb0f4ad3650542fa2d8316b912c19e8bea05'],
    ['inline_comment', '93b47394f43b9d885814c7514f2ef1e163c391afe4bd74c2e7c9ae7ce0e28356'],
    ['inline_comment', '055925e08150cfb26ba1830bad100b06b17ad57cefcd7cde1c0065bf4a256d6f'],
  ]) {
    const event = eventByBody(chia.events, digest, kind);
    assert.equal(accepted(event, chiaOld), true);
    assert.equal(accepted(event, chiaNew), false);
    assert.deepEqual(remainsMissing([event], chiaNew), keys);
  }
  const check = chia.events.filter(e => e.kind === 'check_run' && e.check?.id === 147577531634);
  assert.equal(check.length, 1);
  assert.equal(accepted(check[0], chiaNew), true);
  assert.deepEqual(remainsMissing(chia.events, chiaNew), []);
  console.log('Actual native Cursor evidence verified: owner negative events, two genuine historical review heads, two newer-head successful checks, neutral rejection, both aliases.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await verifyCursorNativeEvidence();
}
