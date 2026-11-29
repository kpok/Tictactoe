import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const pending = new Set(['created', 'queued', 'build_in_progress', 'update_in_progress', 'pre_deploy_in_progress']);

export async function deployRender(env, { request = fetch, wait = sleep, attempts = 60 } = {}) {
  const { RENDER_API_KEY: key, RENDER_SERVICE_ID: service, THREEFOLD_API_URL: url, GITHUB_SHA: sha } = env;
  if (!key?.trim()) throw new Error('Missing RENDER_API_KEY');
  if (!/^srv-[a-z0-9]+$/.test(service ?? '')) throw new Error('Invalid RENDER_SERVICE_ID');
  if (!/^[a-f0-9]{40}$/.test(sha ?? '')) throw new Error('Invalid GITHUB_SHA');
  const base = new URL(url ?? 'invalid:');
  if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' || base.search || base.hash) {
    throw new Error('THREEFOLD_API_URL must be an HTTPS origin');
  }

  async function render(path, body) {
    const response = await request(`https://api.render.com/v1/services/${service}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Render API returned HTTP ${response.status}`);
    return response.json();
  }

  const target = await render('');
  if (target.type !== 'web_service' || target.serviceDetails?.plan !== 'free' ||
      new URL(target.serviceDetails.url).href !== base.href || (target.autoDeployTrigger ?? (target.autoDeploy === 'no' ? 'off' : undefined)) !== 'off') {
    throw new Error('Render target must be the configured Free web service with auto-deploy disabled');
  }
  const { id } = await render('/deploys', { commitId: sha });
  if (!/^dep-[a-z0-9]+$/.test(id ?? '')) throw new Error('Render did not return a deployment ID');

  for (let attempt = 0; attempt < attempts; attempt++) {
    const release = await render(`/deploys/${id}`);
    if (release.id !== id || (release.commit?.id && release.commit.id !== sha)) {
      throw new Error('Render returned an unexpected deployment or commit');
    }
    if (release.status === 'live') {
      if (release.commit?.id !== sha) throw new Error('Render did not confirm the requested commit');
      const health = await request(new URL('/health', base), { redirect: 'error', signal: AbortSignal.timeout(75_000) });
      if (!health.ok || (await health.json()).ok !== true) throw new Error('Render health check failed');
      return id;
    }
    if (!pending.has(release.status)) throw new Error('Render deployment failed or returned an unknown status');
    if (attempt + 1 < attempts) await wait(8_000);
  }
  throw new Error('Timed out waiting for Render deployment');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await deployRender(process.env);
    console.log('Verified commit is live and healthy on Render.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
