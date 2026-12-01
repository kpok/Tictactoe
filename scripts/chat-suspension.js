import { createSuspensionStore, validInstallationId } from '../server/chat-suspensions.js';

const [action, id, minutes] = process.argv.slice(2);
const store = createSuspensionStore(process.env.CHAT_SUSPENSIONS_REDIS_URL, process.env.CHAT_SUSPENSIONS_ADMIN_TOKEN);
try {
  if (!store) throw new Error();
  if (!validInstallationId(id)) throw new Error();
  if (action === 'suspend') {
    if (!/^\d+$/.test(minutes ?? '')) throw new Error();
    await store.suspend(id, Number(minutes) * 60);
  } else if (action === 'lift') {
    await store.lift(id);
  } else {
    throw new Error();
  }
  console.log(action === 'suspend' ? 'Chat suspension saved.' : 'Chat suspension lifted.');
} catch {
  console.error('Operation failed. Check Redis configuration, the installation reference, and the duration in minutes (1–43200).');
  process.exitCode = 1;
}
