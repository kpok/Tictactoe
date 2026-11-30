import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

import { loadPublicModeration } from './public-moderation.js';

class DeployError extends Error {}

const pending = new Set(['created', 'queued', 'build_in_progress', 'update_in_progress', 'pre_deploy_in_progress']);

export async function deployRender(env, { request = fetch, wait = sleep, attempts = 60 } = {}) {
  const { RENDER_API_KEY: key, RENDER_SERVICE_ID: service, THREEFOLD_API_URL: url, GITHUB_SHA: sha } = env;
  if (!key?.trim()) throw new DeployError('Missing RENDER_API_KEY');
  if (!/^srv-[a-z0-9]+$/.test(service ?? '')) throw new DeployError('Invalid RENDER_SERVICE_ID');
  if (!/^[a-f0-9]{40}$/.test(sha ?? '')) throw new DeployError('Invalid GITHUB_SHA');
  const base = new URL(url ?? 'invalid:');
  if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' || base.search || base.hash) {
    throw new DeployError('THREEFOLD_API_URL must be an HTTPS origin');
  }

  async function render(path, { method = 'GET', body } = {}) {
    const response = await request(`https://api.render.com/v1/services/${service}${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new DeployError(`Render API returned HTTP ${response.status}`);
    if (method === 'PUT') {
      await response.body?.cancel();
      return;
    }
    return response.json();
  }

  const target = await render('');
  if (target.type !== 'web_service' || target.serviceDetails?.plan !== 'free' ||
      new URL(target.serviceDetails.url).href !== base.href || (target.autoDeployTrigger ?? (target.autoDeploy === 'no' ? 'off' : undefined)) !== 'off') {
    throw new DeployError('Render target must be the configured Free web service with auto-deploy disabled');
  }
  let dictionary;
  try {
    dictionary = await loadPublicModeration(request);
  } catch (error) {
    throw new DeployError(error.message);
  }

  try {
    await render('/env-vars/CHAT_BLOCKED_TERMS', { method: 'PUT', body: { value: dictionary.config } });
  } catch {
    throw new DeployError('Render did not confirm saving CHAT_BLOCKED_TERMS. Verify its state before retrying.');
  }

  let deployId;
  try {
    const { id } = await render('/deploys', { method: 'POST', body: { commitId: sha } });
    if (!/^dep-[a-z0-9]+$/.test(id ?? '')) throw new DeployError('Render did not return a deployment ID');
    deployId = id;

    for (let attempt = 0; attempt < attempts; attempt++) {
      const release = await render(`/deploys/${id}`);
      if (release.id !== id || (release.commit?.id && release.commit.id !== sha)) {
        throw new DeployError('Render returned an unexpected deployment or commit');
      }
      if (release.status === 'live') {
        if (release.commit?.id !== sha) throw new DeployError('Render did not confirm the requested commit');
        const health = await request(new URL('/health', base), { redirect: 'error', signal: AbortSignal.timeout(75_000) });
        if (!health.ok || (await health.json()).ok !== true) throw new DeployError('Render health check failed');
        await verifyModeration(base, request);
        return { id, revisions: dictionary.revisions, count: dictionary.count };
      }
      if (!pending.has(release.status)) throw new DeployError('Render deployment failed or returned an unknown status');
      if (attempt + 1 < attempts) await wait(8_000);
    }
    throw new DeployError('Timed out waiting for Render deployment');
  } catch (error) {
    const reason = error instanceof DeployError ? error.message : 'Deployment verification request failed.';
    throw new DeployError(`${reason} CHAT_BLOCKED_TERMS was saved. Check ${deployId ?? 'the service deployment history'} before retrying.`);
  }
}

async function verifyModeration(base, request) {
  const post = (path, headers = {}) => request(new URL(path, base), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: '{}',
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  try {
    const response = await post('/api/rooms');
    if (response.status !== 201) throw new Error();
    const { code, token, room } = await response.json();
    if (!/^[A-Z2-9]{6}$/.test(code ?? '') || !/^[a-f0-9]{64}$/.test(token ?? '')) throw new Error();
    const cleanup = await post(`/api/rooms/${code}/leave`, { Authorization: `Bearer ${token}` });
    if (!cleanup.ok || room?.filterConfigured !== true) throw new Error();
    await cleanup.body?.cancel();
  } catch {
    throw new DeployError('Moderation smoke check failed');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { id, revisions, count } = await deployRender(process.env);
    console.log(`Imported ${count} moderation entries from ${revisions.map(({ repo, sha }) => `${repo}@${sha}`).join(', ')}.`);
    console.log(`Render deployment ${id} is live and the moderation dictionary is loaded.`);
  } catch (error) {
    console.error(error instanceof DeployError ? error.message : 'Render deployment request failed.');
    process.exitCode = 1;
  }
}
