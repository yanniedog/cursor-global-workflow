import { fetchReviewHistory } from './pr-review-history.mjs';
import { spawnSync } from 'node:child_process';
import {
  allKnownBotLogins,
  formatRequiredKeys,
  isGeminiCodeReviewBody,
  isQwenCodeReviewBody,
  blockingMissingRequiredKeys,
  missingRequiredKeysFromEvents,
  resolveRequiredKeys,
} from './bot-wait-config.mjs';

export const COMMENTS_QUERY =
  'query($owner:String!,$name:String!,$num:Int!){repository(owner:$owner,name:$name){pullRequest(number:$num){createdAt headRefOid reactions(content:THUMBS_UP,last:100){nodes{user{login}content createdAt}} comments(last:100){nodes{author{login}createdAt body reactions(content:THUMBS_UP,last:100){nodes{user{login}content createdAt}}}}reviews(last:30){nodes{author{login}submittedAt body}}reviewThreads(last:100){nodes{comments(last:10){nodes{author{login}createdAt body}}}}}}}';

function ghGraphql(owner, name, prNumber) {
  const r = spawnSync(
    'gh',
    [
      'api',
      'graphql',
      '-f',
      `query=${COMMENTS_QUERY}`,
      '-F',
      `owner=${owner}`,
      '-F',
      `name=${name}`,
      '-F',
      `num=${prNumber}`,
    ],
    { encoding: 'utf8' },
  );
  if (r.status !== 0) {
    throw new Error((r.stderr || r.stdout || 'gh api graphql failed').trim());
  }
  return JSON.parse(r.stdout || '{}');
}

export function reviewActivityEvents(prPayload) {
  const events = [];
  const pushEvent = (login, at, body) => {
    if (!login || !at) return;
    if (
      login.toLowerCase() === 'github-actions[bot]' &&
      !isQwenCodeReviewBody(body) &&
      !isGeminiCodeReviewBody(body)
    ) {
      return;
    }
    events.push({ login, at, body: body || '' });
  };
  const addReactions = (reactions) => {
    for (const reaction of reactions?.nodes || []) {
      if (reaction.content === 'THUMBS_UP') {
        pushEvent(reaction.user?.login, reaction.createdAt, 'Thumbs-up reaction');
      }
    }
  };
  addReactions(prPayload.reactions);
  for (const c of prPayload.comments?.nodes || []) {
    pushEvent(c.author?.login, c.createdAt, c.body);
    addReactions(c.reactions);
  }
  for (const rev of prPayload.reviews?.nodes || []) {
    pushEvent(rev.author?.login, rev.submittedAt, rev.body);
  }
  for (const t of prPayload.reviewThreads?.nodes || []) {
    for (const c of t.comments?.nodes || []) {
      pushEvent(c.author?.login, c.createdAt, c.body);
    }
  }
  return events;
}

export function collectBotEvents(prPayload, knownBots, anchorIso) {
  const anchorMs = new Date(anchorIso).getTime();
  return reviewActivityEvents(prPayload).filter(
    (e) => knownBots.has(e.login.toLowerCase()) && new Date(e.at).getTime() >= anchorMs,
  );
}

export function checkRequiredBotsOnPr(owner, name, prNumber, { requiredKeys, anchorIso } = {}) {
  const keys = requiredKeys || resolveRequiredKeys();
  if (!keys.length) return { requiredKeys: [], anchor: anchorIso || null, missing: [], botsSeen: [], ok: true, detail: 'Reviewers are advisory' };
  const knownBots = allKnownBotLogins(keys);
  const data = ghGraphql(owner, name, prNumber);
  const pr = data?.data?.repository?.pullRequest;
  if (!pr) throw new Error('GraphQL: pull request not found');
  pr.reviews = { nodes: fetchReviewHistory(owner, name, prNumber) };
  const anchor = anchorIso || pr.createdAt;
  const events = collectBotEvents(pr, knownBots, anchor);
  const seenLogins = [...new Set(events.map((e) => e.login))];
  const missing = blockingMissingRequiredKeys(
    missingRequiredKeysFromEvents(keys, events, {
      expectedHeadSha: pr.headRefOid,
    }),
    events,
    { expectedHeadSha: pr.headRefOid },
  );
  return {
    requiredKeys: keys,
    anchor,
    missing,
    botsSeen: seenLogins,
    ok: missing.length === 0,
    detail: formatRequiredKeys(keys),
  };
}
