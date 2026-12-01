import { createPrivateKey, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSuspensionStore } from '../server/chat-suspensions.js';
import { isReportApiKey, parseReportDestination } from '../server/chat-reports.js';
import { internalAds } from './internal-ads.js';

const env = process.env;
let failed = false;

async function check(label, run, skipped = false) {
  if (skipped) {
    console.log(`SKIP ${label}`);
    return false;
  }
  try {
    if (!await run()) throw new Error();
    console.log(`PASS ${label}`);
    return true;
  } catch {
    failed = true;
    console.log(`FAIL ${label}`);
    return false;
  }
}

function httpsOrigin(value) {
  const url = new URL(value);
  return url.protocol === 'https:' && url.href === url.origin + '/' ? url : null;
}

async function renderChecks() {
  const key = await check('RENDER_API_KEY is set', () => isReportApiKey(env.RENDER_API_KEY));
  const service = await check('RENDER_SERVICE_ID format', () => /^srv-[a-z0-9]+$/.test(env.RENDER_SERVICE_ID ?? ''));
  const api = await check('THREEFOLD_API_URL HTTPS origin', () => httpsOrigin(env.THREEFOLD_API_URL));
  await check('Render read access and target match (Free, auto-deploy off)', async () => {
    const response = await fetch(`https://api.render.com/v1/services/${env.RENDER_SERVICE_ID}`, {
      headers: { Authorization: `Bearer ${env.RENDER_API_KEY}` },
      redirect: 'error', signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return false;
    const target = await response.json();
    return target.type === 'web_service' && target.serviceDetails?.plan === 'free' &&
      new URL(target.serviceDetails.url).origin === httpsOrigin(env.THREEFOLD_API_URL).origin &&
      (target.autoDeployTrigger ?? (target.autoDeploy === 'no' ? 'off' : undefined)) === 'off';
  }, !(key && service && api));
  await check('CHAT_REPORT_WEBHOOK_URL Make HTTPS format', () => {
    const url = parseReportDestination(env.CHAT_REPORT_WEBHOOK_URL);
    return url && /^hook\.[a-z0-9-]+\.make\.com$/.test(url.hostname) &&
      !url.port && !url.search && /^\/[a-zA-Z0-9_-]+$/.test(url.pathname);
  });
  await check('CHAT_REPORT_WEBHOOK_API_KEY format (delivery not exercised)', () => isReportApiKey(env.CHAT_REPORT_WEBHOOK_API_KEY));
  const redisUrl = await check('CHAT_SUSPENSIONS_REDIS_URL HTTPS origin', () => httpsOrigin(env.CHAT_SUSPENSIONS_REDIS_URL));
  const redisToken = await check('CHAT_SUSPENSIONS_REDIS_READ_TOKEN format', () => isReportApiKey(env.CHAT_SUSPENSIONS_REDIS_READ_TOKEN));
  await check('Redis authentication and read access (TTL only)', async () => {
    const store = createSuspensionStore(env.CHAT_SUSPENSIONS_REDIS_URL, env.CHAT_SUSPENSIONS_REDIS_READ_TOKEN);
    return await store.remaining(randomBytes(32).toString('hex')) === 0;
  }, !(redisUrl && redisToken));
}

async function androidChecks() {
  const names = ['ANDROID_UPLOAD_KEYSTORE_BASE64', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD'];
  const present = await Promise.all(names.map(name => check(`${name} is set`, () => !!env[name]?.trim())));
  await check('Android upload keystore, alias and both passwords (local key access)', () => {
    const directory = mkdtempSync(join(tmpdir(), 'threefold-release-'));
    try {
      const keystore = join(directory, 'upload.jks');
      const encoded = env.ANDROID_UPLOAD_KEYSTORE_BASE64.replace(/\s/g, '');
      const decoded = Buffer.from(encoded, 'base64');
      if (decoded.toString('base64').replace(/=+$/, '') !== encoded.replace(/=+$/, '')) return false;
      writeFileSync(keystore, decoded, { mode: 0o600 });
      const probe = join(directory, 'CheckKey.java');
      writeFileSync(probe, [
        'import java.io.File;',
        'import java.security.KeyStore;',
        'import java.security.PrivateKey;',
        'class CheckKey {',
        '  public static void main(String[] args) throws Exception {',
        '    var store = KeyStore.getInstance(new File(args[0]), System.getenv("ANDROID_KEYSTORE_PASSWORD").toCharArray());',
        '    var alias = System.getenv("ANDROID_KEY_ALIAS");',
        '    var key = store.getKey(alias, System.getenv("ANDROID_KEY_PASSWORD").toCharArray());',
        '    if (!(key instanceof PrivateKey) || store.getCertificate(alias) == null) System.exit(1);',
        '  }',
        '}',
      ].join('\n'), { mode: 0o600 });
      return spawnSync('java', [probe, keystore], {
        cwd: directory, stdio: 'ignore', timeout: 15_000,
      }).status === 0;
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }, !present.every(Boolean));
  await check('Google Play service account JSON and RSA key format (optional for manual upload)', () => {
    const account = JSON.parse(env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON);
    return account.type === 'service_account' && /^[^\s@]+@[^\s@]+\.gserviceaccount\.com$/.test(account.client_email ?? '') &&
      account.token_uri === 'https://oauth2.googleapis.com/token' &&
      createPrivateKey(account.private_key).asymmetricKeyType === 'rsa';
  }, !env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON);
  await check('Optional AdMob and privacy URL settings (internal defaults apply)', () => internalAds(env));
}

switch (process.argv[2]) {
  case 'render': await renderChecks(); break;
  case 'android': await androidChecks(); break;
  default: failed = true;
}
process.exitCode = failed ? 1 : 0;
