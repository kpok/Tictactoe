import assert from 'node:assert/strict';
import test from 'node:test';
import { deployRender } from '../scripts/deploy-render.js';

const sha = 'a'.repeat(40);
const env = { GITHUB_SHA: sha, RENDER_API_KEY: 'fake', CHAT_CONFIG_READ_TOKEN: 'config-fake', RENDER_SERVICE_ID: 'srv-test', THREEFOLD_API_URL: 'https://threefold.example' };

const config = JSON.stringify({
  schemaVersion: 1, version: 'test', matching: { mode: 'exact', fuzzy: false },
  languages: { pl: ['syntetyczny żółty robot'] },
}, null, 2);

function scenario({ configBody = config, configStatus = 200, saveStatus = 200, chatEnabled = true, statuses = ['queued', 'live'], commit = sha, plan = 'free', healthy = true } = {}) {
  const calls = [];
  const request = async (url, options) => {
    calls.push({ url: String(url), options });
    let body;
    if (String(url).startsWith('https://api.github.com/')) return new Response(configBody, { status: configStatus });
    if (String(url).endsWith('/env-vars/CHAT_BLOCKED_TERMS')) return new Response(configBody, { status: saveStatus });
    if (String(url).endsWith('/api/rooms')) return Response.json({
      code: 'ABC234', token: 'b'.repeat(64), room: { chatEnabled },
    }, { status: 201 });
    if (String(url).endsWith('/leave')) return Response.json({ ok: true });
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
  assert.match(calls[1].url, /tictactoe-conf.*blocked-terms/);
  assert.equal(calls[1].options.headers.Authorization, 'Bearer config-fake');
  assert.equal(calls[2].options.method, 'PUT');
  assert.deepEqual(JSON.parse(calls[2].options.body), { value: config });
  assert.equal(calls[2].options.headers.Authorization, 'Bearer fake');
  assert.deepEqual(JSON.parse(calls[3].options.body), { commitId: sha });
  assert.equal(calls.length, 9);
  assert.equal(calls[6].url, 'https://threefold.example/health');
  assert.equal(calls[6].options.headers, undefined);
  assert.equal(calls[7].options.headers.Authorization, undefined);
  assert.equal(calls[8].options.headers.Authorization, `Bearer ${'b'.repeat(64)}`);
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
    [{ chatEnabled: false }, /Moderation smoke check failed/],
  ]) {
    await assert.rejects(deployRender(env, scenario(input).options), expected);
  }
});


test('stops before deployment on private config and env update errors without echoing response bodies', async () => {
  for (const [input, count, message] of [
    [{ configStatus: 404 }, 2, 'Could not read private moderation configuration from GitHub'],
    [{ configBody: 'synthetic private invalid content' }, 2, 'Private moderation configuration is invalid or empty'],
    [{ saveStatus: 403 }, 3, 'Render did not confirm saving CHAT_BLOCKED_TERMS. Verify its state before retrying.'],
  ]) {
    const { calls, options } = scenario(input);
    await assert.rejects(deployRender(env, options), { message });
    assert.equal(calls.length, count);
    assert.ok(calls.every(call => call.options.method !== 'POST'));
  }
});

test('reports saved config and deploy ID when deploy fails after the environment update', async () => {
  const { options } = scenario({ statuses: ['build_failed'] });
  await assert.rejects(deployRender(env, options), /CHAT_BLOCKED_TERMS was saved. Check dep-test/);
});
