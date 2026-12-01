import assert from 'node:assert/strict';
import test from 'node:test';
import { deployRender } from '../scripts/deploy-render.js';

const sha = 'a'.repeat(40);
const env = { GITHUB_SHA: sha, RENDER_API_KEY: 'fake', RENDER_SERVICE_ID: 'srv-test', THREEFOLD_API_URL: 'https://threefold.example' };

const configBodyDefault = 'syntetyczny żółty robot';

function scenario({ configBody = configBodyDefault, malformedArray = false, configStatus = 200, saveStatus = 200, chatEnabled = false, filterConfigured = true, statuses = ['queued', 'live'], commit = sha, plan = 'free', healthy = true } = {}) {
  const calls = [];
  const request = async (url, options) => {
    calls.push({ url: String(url), options });
    let body;
    if (String(url).startsWith('https://api.github.com/')) return Response.json({ commit: { sha } }, { status: configStatus });
    if (String(url).startsWith('https://raw.githubusercontent.com/')) {
      if (String(url).endsWith('/lib/array.js')) {
        return new Response(malformedArray ? 'throw new Error()' : 'module.exports = ["synthetic Filipino entry"];');
      }
      return new Response(configBody);
    }
    if (String(url).includes('/env-vars/')) return new Response(configBody, { status: saveStatus });
    if (String(url).endsWith('/api/rooms')) return Response.json({
      code: 'ABC234', token: 'b'.repeat(64), room: { filterConfigured, chatEnabled, chatAccepted: { O:chatEnabled } },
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
  const result = await deployRender(env, options);
  assert.equal(result.id, 'dep-test');
  assert.equal(result.revisions.length, 3);
  const external = calls.filter(call => /https:\/\/(?:api\.github\.com|raw\.githubusercontent\.com)\//.test(call.url));
  assert.equal(external.length, 33);
  assert.ok(external.every(call => call.options.headers === undefined));
  assert.ok(external.filter(call => call.url.includes('raw.githubusercontent.com')).every(call => call.url.includes(sha)));
  const save = calls.find(call => call.options.method === 'PUT');
  const config = JSON.parse(JSON.parse(save.options.body).value);
  assert.deepEqual(config.languages.en, [configBodyDefault]);
  assert.deepEqual(config.languages.fil, [configBodyDefault, 'synthetic Filipino entry']);
  assert.equal(save.options.headers.Authorization, 'Bearer fake');
  assert.deepEqual(JSON.parse(calls.find(call => call.url.endsWith('/deploys')).options.body), { commitId: sha });
  assert.equal(calls.at(-3).url, 'https://threefold.example/health');
  assert.equal(calls.at(-3).options.headers, undefined);
  assert.equal(calls.at(-2).options.headers.Authorization, undefined);
  assert.equal(calls.at(-1).options.headers.Authorization, `Bearer ${'b'.repeat(64)}`);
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
    [{ filterConfigured: false }, /Moderation smoke check failed/],
    [{ chatEnabled: true }, /Moderation smoke check failed/],
  ]) {
    await assert.rejects(deployRender(env, scenario(input).options), expected);
  }
});


test('stops before deployment on public source and env update errors', async () => {
  for (const [input, message, attemptedWrite] of [
    [{ configStatus: 404 }, /Could not import public moderation data/, false],
    [{ configBody: '---' }, /Could not import public moderation data/, false],
    [{ malformedArray: true }, /Could not import public moderation data from jromest/, false],
    [{ configBody: Array.from({length: 200}, (_, index) => `synthetic ${index}`).join('\n') }, /exceeded its limits/, false],
    [{ saveStatus: 403 }, /Render did not confirm saving CHAT_BLOCKED_TERMS/, true],
  ]) {
    const { calls, options } = scenario(input);
    await assert.rejects(deployRender(env, options), message);
    assert.equal(calls.some(call => call.options.method === 'PUT'), attemptedWrite);
    assert.ok(calls.every(call => call.options.method !== 'POST'));
  }
});

test('reports saved config and deploy ID when deploy fails after the environment update', async () => {
  const { options } = scenario({ statuses: ['build_failed'] });
  await assert.rejects(deployRender(env, options), /Render settings were saved. Check dep-test/);
});


test('chat credentials are required only for activation and are sent exclusively to the target Render settings', async () => {
  const enabled = { ...env, CHAT_FREEFORM_ENABLED: 'true' };
  const secretUrl = 'https://hook.example/secret-url';
  const secretKey = 'test-secret-key';
  const { calls, options } = scenario({ chatEnabled: true });
  await assert.rejects(deployRender(enabled, options), /Missing or invalid CHAT_REPORT_WEBHOOK_URL/);
  await assert.rejects(deployRender({ ...enabled, CHAT_REPORT_WEBHOOK_URL: secretUrl }, options), /Missing or invalid CHAT_REPORT_WEBHOOK_API_KEY/);
  assert.equal(calls.length, 0);
  const credentials = { ...enabled, CHAT_REPORT_WEBHOOK_URL: secretUrl, CHAT_REPORT_WEBHOOK_API_KEY: secretKey };
  await assert.rejects(deployRender(credentials, options), /read-only chat suspension store/);
  assert.equal(calls.length, 0);
  const redisUrl = 'https://redis.example';
  const readToken = 'test-redis-read-token';
  await deployRender({ ...credentials, CHAT_SUSPENSIONS_REDIS_URL: redisUrl, CHAT_SUSPENSIONS_REDIS_READ_TOKEN: readToken }, options);
  const smoke = calls.find(call => call.url.endsWith('/api/rooms'));
  assert.match(JSON.parse(smoke.options.body).installationCredential, /^[a-f0-9]{64}$/);
  for (const [secret, setting] of [[secretUrl, 'CHAT_REPORT_WEBHOOK_URL'], [secretKey, 'CHAT_REPORT_WEBHOOK_API_KEY'], [redisUrl, 'CHAT_SUSPENSIONS_REDIS_URL'], [readToken, 'CHAT_SUSPENSIONS_REDIS_READ_TOKEN']]) {
    const destinations = calls.filter(call => call.options.body?.includes(secret));
    assert.deepEqual(destinations.map(call => call.url), [`https://api.render.com/v1/services/srv-test/env-vars/${setting}`]);
  }
  assert.equal(JSON.parse(calls.find(call => call.url.endsWith('/env-vars/CHAT_FREEFORM_ENABLED')).options.body).value, 'true');
});
