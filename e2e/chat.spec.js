import { test, expect } from 'playwright/test';
import { createApp } from '../server/app.js';

test('two players accept the rules, report abuse and keep playing after blocking chat', async ({ browser }) => {
  const reports = [];
  const suspended = new Set();
  const blockedTerms = JSON.stringify({
    schemaVersion: 1, version: 'test', matching: { mode: 'exact', fuzzy: false },
    languages: { pl: ['żółtybot'] },
  });
  const server = createApp({ blockedTerms, allowFreeform: true, suspensions: { remaining: async id => suspended.has(id) ? 60 : 0 }, reportChat: async report => reports.push(report) });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const hostContext = await browser.newContext({ locale: 'pl-PL' });
  const host = await hostContext.newPage();
  const guest = await browser.newPage({ locale: 'pl-PL' });

  try {
    for (const [page, nickname] of [[host, 'Host'], [guest, 'Guest']]) {
      page.on('dialog', dialog => dialog.accept());
      await page.goto(origin);
      await page.locator('[data-mode=online]').click();
      await expect(page.locator('#room-name')).toBeDisabled();
      await page.locator('#chat-accept').check();
      await page.locator('#room-name').fill(nickname);
    }
    await host.locator('#create-room').click();
    await host.waitForURL(/room=/);
    await guest.locator('#join-code').fill(new URL(host.url()).searchParams.get('room'));
    await guest.locator('#join-form button').click();
    await guest.waitForURL(/room=/);
    await expect(guest.locator('#chat-form button')).toBeEnabled();

    await host.locator('#chat-text').fill('żółtybot');
    await host.locator('#chat-form button').click();
    await expect(host.locator('#chat-status')).toContainText('niedozwolone');
    await host.locator('#chat-text').fill('Cześć!');
    await host.locator('#chat-form button').click();
    await expect(guest.locator('#chat-messages')).toContainText('Cześć!');

    await guest.locator('#chat-report-message').click();
    await expect(guest.locator('#chat-report-status')).toHaveText('Zgłoszenie wysłane.');
    expect(reports).toHaveLength(1);
    expect(Object.keys(reports[0]).sort()).toEqual(['category', 'id', 'reportedInstallation', 'reportedSeat', 'room']);

    await guest.locator('#chat-block-player').click();
    await expect(host.locator('#chat-status')).toContainText('zablokowany');
    await expect(host.locator('#chat-form')).toBeHidden();
    await host.locator('.cell').first().click();
    await expect(guest.locator('.cell').first().locator('svg')).toBeVisible();

    suspended.add(reports[0].reportedInstallation);
    const newRoom = await hostContext.newPage();
    await newRoom.goto(origin);
    await newRoom.locator('[data-mode=online]').click();
    await newRoom.locator('#chat-accept').check();
    await newRoom.locator('#create-room').click();
    await expect(newRoom.locator('#online-error')).toContainText('czasowo zawieszony');
    await newRoom.locator('#chat-accept').uncheck();
    await newRoom.locator('#create-room').click();
    await newRoom.waitForURL(/room=/);

  } finally {
    await Promise.all([hostContext.close(), guest.close()]);
    await new Promise(resolve => server.close(resolve));
  }
});
