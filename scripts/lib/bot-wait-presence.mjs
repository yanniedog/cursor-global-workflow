import { fetchReviewHistory, fetchCursorBugbotChecks } from './pr-review-history.mjs';
import { readReviewActivity } from './pr-review-activity.mjs';
import {
  allKnownBotLogins,
  formatRequiredKeys,
  isGeminiCodeReviewBody,
  isCursorRequiredKey,
  isQwenCodeReviewBody,
  blockingMissingRequiredKeys,
  missingRequiredKeysFromEvents,
  resolveRequiredKeys,
} from './bot-wait-config.mjs';



export function reviewActivityEvents(prPayload) {
  const events = [];
  const pushEvent = (login, at, body, evidence = {}) => {
    if (!login || !at) return;
    if (
      login.toLowerCase() === 'github-actions[bot]' &&
      !isQwenCodeReviewBody(body) &&
      !isGeminiCodeReviewBody(body)
    ) {
      return;
    }
    events.push({ login, at, body: body || '', ...evidence });
  };
  const addReactions = (reactions) => {
    for (const reaction of reactions?.nodes || []) {
      if (reaction.content === 'THUMBS_UP') {
        pushEvent(reaction.user?.login, reaction.createdAt, 'Thumbs-up reaction', { kind: 'reaction' });
      }
    }
  };
  addReactions(prPayload.reactions);
  for (const c of prPayload.comments?.nodes || []) {
    pushEvent(c.author?.login, c.createdAt, c.body, { kind: 'issue_comment' });
    addReactions(c.reactions);
  }
  for (const rev of prPayload.reviews?.nodes || []) {
    pushEvent(rev.author?.login, rev.submittedAt, rev.body, { kind: 'review', authorType: rev.author?.type, reviewState: rev.state, reviewCommit: rev.commitOid });
  }
  for (const t of prPayload.reviewThreads?.nodes || []) {
    for (const c of t.comments?.nodes || []) {
      pushEvent(c.author?.login, c.createdAt, c.body, { kind: 'inline_comment', authorType: c.author?.__typename, rootComment: Object.hasOwn(c, 'replyTo') && c.replyTo === null, reviewState: c.pullRequestReview?.state, reviewCommit: c.pullRequestReview?.commit?.oid, originalCommit: c.originalCommit?.oid });
    }
  }
  for (const check of prPayload.cursorChecks || []) {
    pushEvent('cursor[bot]', check.completed_at, '', { kind: 'check_run', check });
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
  const pr = readReviewActivity(owner, name, prNumber);
  pr.reviews = { nodes: fetchReviewHistory(owner, name, prNumber) };
  if (keys.some(isCursorRequiredKey)) pr.cursorChecks = fetchCursorBugbotChecks(owner, name, pr.headRefOid);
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
