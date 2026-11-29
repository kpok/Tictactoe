import assert from 'node:assert/strict';
import test from 'node:test';
import { deployRender } from '../scripts/deploy-render.js';

const sha = 'a'.repeat(40);
const env = { GITHUB_SHA: sha, RENDER_API_KEY: 'fake', RENDER_SERVICE_ID: 'srv-test', THREEFOLD_API_URL: 'https://threefold.example' };

function scenario({ statuses = ['queued', 'live'], commit = sha, plan = 'free', healthy = true } = {}) {
  const calls = [];
  const request = async (url, options) => {
    calls.push({ url: String(url), options });
    let body;
    if (String(url).endsWith('/health')) body = { ok: healthy };
    else if (String(url).endsWith('/srv-test')) body = { type: 'web_service', autoDeploy: 'no', serviceDetails: { plan, url: env.THREEFOLD_API_URL } };
    else if (options.method === 'POST') body = { id: 'dep-test' };
    else body = { id: 'dep-test', status: statuses.shift(), commit: { id: commit } };
    return Response.json(body);
  };
  return { calls, options: { request, wait: async () => {}, attempts: 2 } };
}

test('deploys the selected SHA, waits for live, and checks health without credentials', async () => {
  const { calls, options } = scenario();
  assert.equal(await deployRender(env, options), 'dep-test');
  assert.deepEqual(JSON.parse(calls[1].options.body), { commitId: sha });
  assert.equal(calls[1].options.headers.Authorization, 'Bearer fake');
  assert.equal(calls.length, 5);
  assert.equal(calls.at(-1).url, 'https://threefold.example/health');
  assert.equal(calls.at(-1).options.headers, undefined);
});

test('rejects missing credentials and paid targets before deploying', async () => {
  const { calls, options } = scenario({ plan: 'paid' });
  await assert.rejects(deployRender({ ...env, RENDER_API_KEY: '' }, options), /Missing RENDER_API_KEY/);
  assert.equal(calls.length, 0);
  await assert.rejects(deployRender(env, options), /configured Free web service/);
  assert.equal(calls.length, 1);
});

test('rejects the wrong revision, failed deploys, timeouts and unhealthy service', async () => {
  for (const [input, expected] of [
    [{ commit: 'b'.repeat(40) }, /unexpected deployment or commit/],
    [{ statuses: ['build_failed'] }, /deployment failed/],
    [{ statuses: ['queued', 'queued'] }, /Timed out/],
    [{ healthy: false }, /health check failed/],
  ]) {
    await assert.rejects(deployRender(env, scenario(input).options), expected);
  }
});
