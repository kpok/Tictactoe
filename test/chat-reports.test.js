import assert from 'node:assert/strict';
import test from 'node:test';
import { createChatReporter } from '../server/chat-reports.js';

test('report webhook uses Make authentication and sends only the supplied report', async () => {
  const report = { id: 'test', room: 'ABC234', category: 'chat', reportedSeat: 'X' };
  const send = createChatReporter('https://hook.example/abc', 'test-key', async (url, options) => {
    assert.equal(url.href, 'https://hook.example/abc');
    assert.equal(options.headers['x-make-apikey'], 'test-key');
    assert.equal(options.redirect, 'error');
    assert.deepEqual(JSON.parse(options.body), report);
    return new Response(null, { status: 204 });
  });
  await send(report);
  assert.equal(createChatReporter('http://hook.example', 'test-key'), null);
  assert.equal(createChatReporter('https://hook.example', ''), null);
  assert.equal(createChatReporter('https://hook.example', 'injected\nheader'), null);
});
