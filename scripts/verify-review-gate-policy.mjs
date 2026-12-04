#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  blockingMissingRequiredKeys,
  eventSatisfiesRequiredKey,
  DEFAULT_REQUIRED_KEYS,
  formatRequiredKeys,
  missingRequiredKeysFromEvents,
  parseRequiredKeys,
  resolveRequiredKeys,
} from './lib/bot-wait-config.mjs';
import { collectBotEvents } from './lib/bot-wait-presence.mjs';
import { isBotNoise } from './lib/bot-noise.mjs';
import { BOT_GATE_CHECK_NAMES } from './lib/pr-gates-lib.mjs';
import {
  combineRequiredCheckState,
  evaluateRequiredCheckState,
} from './lib/required-ci-checks.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (path) => readFileSync(join(root, path), 'utf8');

const anchor = '2026-01-01T12:00:00Z';
const bot = 'chatgpt-codex-connector[bot]';
const reaction = { user: { login: bot }, content: 'THUMBS_UP', createdAt: anchor };
const reactions = { nodes: [
  reaction,
  { ...reaction, content: 'EYES' },
  { ...reaction, createdAt: '2025-12-31T23:00:00Z' },
  { ...reaction, user: { login: 'maintainer' } },
  { ...reaction, user: { login: 'github-actions[bot]' } },
] };
for (const payload of [{ reactions }, { comments: { nodes: [{ reactions }] } }]) {
  const events = collectBotEvents(payload, new Set([bot, 'github-actions[bot]']), anchor);
  assert.equal(events.length, 1);
  assert.deepEqual(missingRequiredKeysFromEvents(['codex', 'qwen'], events), ['qwen']);
}

assert.deepEqual(DEFAULT_REQUIRED_KEYS, []);
assert.deepEqual(
  blockingMissingRequiredKeys(
    ['gemini', 'codex', 'sourcery', 'qwen'],
    [
      { login: 'gemini-code-assist[bot]', body: 'ERROR: Gemini API quota exceeded' },
      { login: 'sourcery-ai[bot]', body: 'Sorry, I could not review this pull request — rate limit' },
    ],
  ),
  ['codex'],
);
assert.deepEqual(blockingMissingRequiredKeys(['gemini-code-assist[bot]'], []), []);
assert.equal(
  eventSatisfiesRequiredKey('chatgpt-codex-connector[bot]', 'Thanks!', 'codex'),
  false,
);
assert.deepEqual(
  blockingMissingRequiredKeys(
    missingRequiredKeysFromEvents(
      ['codex'],
      [{ login: 'chatgpt-codex-connector[bot]', body: 'Thanks!' }],
    ),
    [{ login: 'chatgpt-codex-connector[bot]', body: 'Thanks!' }],
  ),
  ['codex'],
);
const codexFailureNotice = 'Sorry, I could not review this pull request — rate limit';
assert.deepEqual(
  blockingMissingRequiredKeys(
    missingRequiredKeysFromEvents(
      ['codex'],
      [
        { login: 'chatgpt-codex-connector[bot]', body: 'Thanks!' },
        { login: 'chatgpt-codex-connector[bot]', body: codexFailureNotice },
      ],
    ),
    [
      { login: 'chatgpt-codex-connector[bot]', body: 'Thanks!' },
      { login: 'chatgpt-codex-connector[bot]', body: codexFailureNotice },
    ],
  ),
  [],
);
const fencedQwenFailure = [
  '<!-- qwen-code-review -->',
  'Review outcome: failed',
  'Qwen review did not complete successfully.',
  '',
  '```text',
  'ERROR',
  '```',
].join('\n');
assert.equal(isBotNoise(fencedQwenFailure), true);
assert.equal(isBotNoise('<!-- gemini-code-review -->\n503 Service Unavailable'), true);
assert.deepEqual(parseRequiredKeys('github-actions[bot],codex'), ['codex']);
const codexPhraseFinding = 'The parser could not review an empty review body and this function should reject it.';
assert.equal(
  eventSatisfiesRequiredKey('chatgpt-codex-connector[bot]', codexPhraseFinding, 'codex'),
  true,
);
assert.deepEqual(
  blockingMissingRequiredKeys(
    missingRequiredKeysFromEvents(
      ['codex'],
      [{ login: 'chatgpt-codex-connector[bot]', body: codexPhraseFinding }],
    ),
    [{ login: 'chatgpt-codex-connector[bot]', body: codexPhraseFinding }],
  ),
  [],
);
assert.deepEqual(blockingMissingRequiredKeys(['qwen'], []), []);
assert.deepEqual(blockingMissingRequiredKeys(['cursor'], []), ['cursor']);
assert.deepEqual(blockingMissingRequiredKeys(['sourcery'], []), ['sourcery']);
assert.deepEqual(blockingMissingRequiredKeys(['copilot'], []), ['copilot']);
assert.equal(
  eventSatisfiesRequiredKey(
    'cursor[bot]',
    'This reachable branch drops the release artifact before the copy finishes.',
    'cursor',
  ),
  true,
);
assert.equal(
  eventSatisfiesRequiredKey(
    'cursor[bot]',
    'implemented in abc123 — removed the privileged trigger',
    'cursor',
  ),
  false,
);
assert.deepEqual(
  blockingMissingRequiredKeys(
    ['cursor'],
    [{
      login: 'cursor[bot]',
      body: 'implemented in abc123 — removed the privileged trigger',
    }],
  ),
  ['cursor'],
);
assert.deepEqual(
  blockingMissingRequiredKeys(
    missingRequiredKeysFromEvents(
      ['cursor'],
      [{
        login: 'cursor[bot]',
        body: 'This reachable branch drops the release artifact before the copy finishes.',
      }],
    ),
    [{
      login: 'cursor[bot]',
      body: 'This reachable branch drops the release artifact before the copy finishes.',
    }],
  ),
  [],
);
assert.deepEqual(
  blockingMissingRequiredKeys(
    ['qwen'],
    [{
      login: 'github-actions[bot]',
      body: '<!-- qwen-code-review -->\nReview outcome: findings\nReviewed commit: `abc`\nThe finding discusses HTTP 429 rate limit handling.',
    }],
  ),
  [],
);
assert.deepEqual(
  blockingMissingRequiredKeys(
    ['qwen'],
    [{
      login: 'github-actions[bot]',
      body: '<!-- qwen-code-review -->\nReview outcome: failed\nReviewed commit: `aaaaaaa`\nQwen review did not complete successfully.',
    }],
    { expectedHeadSha: 'bbbbbbb' },
  ),
  [],
);
assert.deepEqual(
  blockingMissingRequiredKeys(
    ['qwen'],
    [{
      login: 'github-actions[bot]',
      body: '<!-- qwen-code-review -->\nReview outcome: failed\nReviewed commit: `bbbbbbb`\nQwen review did not complete successfully.',
    }],
    { expectedHeadSha: 'bbbbbbb' },
  ),
  [],
);
assert.deepEqual(
  blockingMissingRequiredKeys(
    missingRequiredKeysFromEvents(
      ['codex'],
      [{ login: 'chatgpt-codex-connector[bot]', body: 'This reachable branch drops the release artifact.' }],
    ),
    [{ login: 'chatgpt-codex-connector[bot]', body: 'This reachable branch drops the release artifact.' }],
  ),
  [],
);
assert.deepEqual(parseRequiredKeys(undefined), []);
assert.deepEqual(parseRequiredKeys('off'), []);
assert.deepEqual(parseRequiredKeys('none'), []);
assert.deepEqual(parseRequiredKeys('codex,coderabbit'), ['codex', 'coderabbit']);
assert.deepEqual(parseRequiredKeys('codex,qwen,sourcery'), ['codex', 'sourcery']);
assert.deepEqual(parseRequiredKeys('qwen'), []);
assert.deepEqual(resolveRequiredKeys(['codex', 'qwen', 'cursor'], 'sourcery'), ['codex', 'cursor']);
assert.deepEqual(parseRequiredKeys('codex,sourcery,copilot,cursor,qwen'), ['codex', 'sourcery', 'copilot', 'cursor']);
assert.deepEqual(resolveRequiredKeys([], 'codex,qwen'), []);
assert.equal(formatRequiredKeys([]), 'none (reviewers advisory)');
assert.deepEqual(BOT_GATE_CHECK_NAMES, ['bot-feedback-gate']);

const protection = read('scripts/apply-branch-protection.mjs');
assert.match(protection, /const DEFAULT_CHECKS = \['bot-feedback-gate'\]/);
assert.match(protection, /PR_REQUIRED_CHECKS/);
for (const retired of ['bot-presence-gate', 'qwen-code-review', 'local-llm-review']) {
  assert.ok(protection.includes(`'${retired}'`), `${retired} must be retired`);
}

for (const workflow of [
  '.github/workflows/pr-bot-feedback-check.yml',
  'workflows/pr-bot-feedback-check.yml',
  'templates/.github/workflows/pr-bot-feedback-check.yml',
]) {
  const yaml = read(workflow);
  assert.match(yaml, /^\s{2}bot-feedback-gate:/m);
  assert.doesNotMatch(yaml, /^\s{2}pr-bot-feedback-check:/m);
  assert.match(yaml, /persist-credentials: false/);
  assert.match(
    yaml,
    /ref:\s*\$\{\{\s*github\.event\.pull_request\.base\.sha\s*\|\|\s*github\.event\.repository\.default_branch\s*\}\}/,
  );
  assert.doesNotMatch(yaml, /^concurrency:/m);
  assert.doesNotMatch(yaml, /pull_request\.head\.sha/);
  assert.doesNotMatch(yaml, /queue:\s*max/);
  assert.match(yaml, /timeout-minutes:\s*5/);
  assert.match(yaml, /PR_STATE=\$\(gh api/);
  assert.doesNotMatch(yaml, /seq\s+1\s+40|sleep\s+60/);
  assert.match(yaml, /types:\s*\[created, edited, deleted\]/);
  assert.match(yaml, /for attempt in 1 2 3 4/);
  assert.match(yaml, /sleep 5/);
}

assert.deepEqual(
  evaluateRequiredCheckState({
    requiredNames: ['repo-ci', 'bot-feedback-gate'],
    prChecks: [],
    headCheckRuns: [{
      id: 10,
      name: 'repo-ci',
      status: 'queued',
      started_at: '2026-01-01T00:00:00Z',
    }],
  }),
  {
    pending: true,
    failed: false,
    failedNames: [],
    pendingNames: ['repo-ci', 'bot-feedback-gate'],
    missingNames: ['bot-feedback-gate'],
    checks: [{ name: 'repo-ci', state: 'pending' }],
  },
);
assert.equal(
  evaluateRequiredCheckState({
    requiredNames: ['repo-ci'],
    prChecks: [{
      name: 'repo-ci',
      bucket: 'pass',
      startedAt: '2026-01-01T00:00:00Z',
    }],
    headCheckRuns: [{
      id: 11,
      name: 'repo-ci',
      status: 'in_progress',
      started_at: '2026-01-01T00:01:00Z',
    }],
  }).pending,
  true,
);
assert.deepEqual(
  combineRequiredCheckState({
    protectionOk: false,
    rulesOk: false,
    fallbackRequiredNames: ['repo-ci', 'bot-feedback-gate'],
  }).values,
  ['repo-ci', 'bot-feedback-gate'],
);
assert.deepEqual(
  combineRequiredCheckState({
    protectionOk: false,
    rulesOk: true,
    rules: [],
    fallbackRequiredNames: ['repo-ci', 'bot-feedback-gate'],
  }).values,
  ['repo-ci', 'bot-feedback-gate'],
);
assert.equal(
  evaluateRequiredCheckState({
    requiredChecks: [{ context: 'repo-ci', appId: 100 }],
    headCheckRuns: [{
      id: 20,
      name: 'repo-ci',
      app: { id: 200 },
      conclusion: 'success',
      completed_at: '2026-01-01T00:00:00Z',
    }],
  }).pending,
  true,
);
assert.equal(
  evaluateRequiredCheckState({
    requiredChecks: [{ context: 'repo-ci', appId: 100 }],
    headCheckRuns: [{
      id: 21,
      name: 'repo-ci',
      app: { id: 100 },
      conclusion: 'success',
      completed_at: '2026-01-01T00:00:00Z',
    }],
  }).pending,
  false,
);

const bootstrap = read('scripts/lib/repo-bootstrap.mjs');
assert.match(bootstrap, /pr-bot-feedback-check\.yml/);
assert.doesNotMatch(bootstrap, /cursor-auto-pr-review\.yml/);
assert.match(bootstrap, /bugbot\.yaml/);
assert.doesNotMatch(bootstrap, /gemini-review\.yml/);
assert.doesNotMatch(bootstrap, /qwen-pr-review\.mjs/);

const creator = read('scripts/create-standard-repo.mjs');
assert.match(creator, /writeFileSync\(join\(target, 'WORKFLOW\.md'\)/);
assert.match(creator, /test: 'node --test'/);
assert.match(creator, /'--package-lock-only', '--ignore-scripts'/);
assert.match(creator, /process\.env\.ComSpec \|\| 'cmd\.exe'/);
assert.match(creator, /\['\/d', '\/s', '\/c', 'npm', \.\.\.args\]/);

const installer = read('install.sh');
assert.match(installer, /cp -R "\$ROOT\/templates\/\." "\$TEMPLATES_DEST\/"/);

const waiter = read('scripts/wait_for_bots.mjs');
assert.match(waiter, /git', \['rev-parse', '--git-path', relative\]/);
assert.match(waiter, /--required/);

console.log('review gate policy verification passed');
