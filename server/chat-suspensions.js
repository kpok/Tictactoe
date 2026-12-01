import { createHash } from 'node:crypto';

export const validInstallationId = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const installationReference = credential => createHash('sha256').update(credential).digest('hex');

export function createSuspensionStore(value, token, request = fetch) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.href !== url.origin + '/' ||
      typeof token !== 'string' || !/^[!-~]{1,512}$/.test(token)) return null;

  async function command(name, id, ...args) {
    if (!validInstallationId(id)) throw new Error('Invalid installation reference');
    const response = await request(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify([name, `threefold:chat:suspension:${id}`, ...args]),
      redirect: 'error',
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) throw new Error('Suspension store request failed');
    const data = await response.json();
    if (data.error || !Object.hasOwn(data, 'result')) throw new Error('Suspension store command failed');
    return data.result;
  }
  return {
    async remaining(id) {
      const seconds = await command('TTL', id);
      if (!Number.isSafeInteger(seconds) || seconds < -2) throw new Error('Invalid suspension expiry');
      return seconds === -2 ? 0 : seconds === -1 ? 86_400 : Math.max(1, seconds);
    },
    async suspend(id, seconds) {
      if (!Number.isSafeInteger(seconds) || seconds < 60 || seconds > 30 * 86_400) {
        throw new Error('Suspension must last between one minute and 30 days');
      }
      if (await command('SET', id, '1', 'EX', String(seconds)) !== 'OK') throw new Error('Suspension was not saved');
    },
    async lift(id) {
      const removed = await command('DEL', id);
      if (removed !== 0 && removed !== 1) throw new Error('Suspension removal was not confirmed');
    },
  };
}
