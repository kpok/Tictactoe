import assert from 'node:assert/strict';
import test from 'node:test';
import { createSuspensionStore, installationReference } from '../server/chat-suspensions.js';

test('stores expiring suspensions externally under the report reference and supports lifting', async () => {
  const credential = 'a'.repeat(64);
  const reference = installationReference(credential);
  const values = new Map();
  const request = async (url, options) => {
    assert.equal(url.origin, 'https://redis.example');
    const [command, key, value, expiry, seconds] = JSON.parse(options.body);
    assert.equal(key, `threefold:chat:suspension:${reference}`);
    assert.notEqual(reference, credential);
    if (command === 'SET') {
      assert.equal(value, '1');
      assert.equal(expiry, 'EX');
      values.set(key, Number(seconds));
      return Response.json({ result: 'OK' });
    }
    if (command === 'DEL') return Response.json({ result: Number(values.delete(key)) });
    return Response.json({ result: values.get(key) ?? -2 });
  };
  const writer = createSuspensionStore('https://redis.example', 'write-token', request);
  const reader = createSuspensionStore('https://redis.example', 'read-token', request);
  await assert.rejects(writer.suspend(reference, 59));
  await writer.suspend(reference, 3600);
  assert.equal(await reader.remaining(reference), 3600);
  await writer.lift(reference);
  assert.equal(await reader.remaining(reference), 0);
});
