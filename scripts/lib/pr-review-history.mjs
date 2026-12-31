import { spawnSync } from 'node:child_process';

export function fetchReviewHistory(owner, name, number) {
  const result = spawnSync('gh', ['api', '--paginate', '--slurp',
    `repos/${owner}/${name}/pulls/${number}/reviews?per_page=100`],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (result.error || result.status !== 0) {
    throw new Error(result.error?.message || result.stderr || 'Cannot fetch review history');
  }
  return JSON.parse(result.stdout).flat().map(review => ({
    author: { login: review.user?.login, type: review.user?.type }, submittedAt: review.submitted_at, body: review.body, state: review.state, commitOid: review.commit_id,
  }));
}

/** Read existing native Bugbot checks only for an explicitly opted-in Cursor key. */
export function fetchCursorBugbotChecks(owner, name, headSha) {
  if (!/^[0-9a-f]{40}$/.test(headSha || '')) throw new Error('Cursor Bugbot check requires exact head SHA');
  const result = spawnSync('gh', ['api', '--paginate', '--slurp',
    `repos/${owner}/${name}/commits/${headSha}/check-runs?filter=all&per_page=100`],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (result.error || result.status !== 0) {
    throw new Error(result.error?.message || result.stderr || 'Cannot fetch Cursor Bugbot checks');
  }
  const pages = JSON.parse(result.stdout);
  if (!Array.isArray(pages) || pages.some(page => !Array.isArray(page.check_runs))) {
    throw new Error('Invalid Cursor Bugbot check response');
  }
  return pages.flatMap(page => page.check_runs)
    .filter(check => check.name === 'Cursor Bugbot' && check.app?.id === 1210556 && check.app?.slug === 'cursor');
}
