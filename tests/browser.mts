import type { Browser, Page } from 'playwright';
import assert from 'node:assert/strict';
const { chromium, webkit } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const [base, mode] = process.argv.slice(2);
const errors = [];
const out = process.env.SCREENSHOTS;
async function snapshot(page, name) {
  if (out) await page.screenshot({ path: `${out}/${name}.png` });
}
async function tab(browser: Browser, width = 1320) {
  const page = await browser.newPage({
    viewport: { width, height: 850 },
    hasTouch: width < 768,
    colorScheme: 'light',
  });
  page.setDefaultTimeout(6000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') console.error('Console:', m.text().slice(0, 160));
  });
  page.on('response', (r) => {
    if (r.status() < 400) return;
    const path = r.url().replace(base, '');
    if (path === 'admin/memory' && [503, 409].includes(r.status())) return;
    if (path === 'admin/agents/files' && r.status() === 409) return;
    if (path === 'v1/skills' && mode === 'projects' && r.status() === 400) {
      console.log('Native draft skills HTTP 400 (before project selection)');
      return;
    }
    errors.push(`${r.status()} ${path}`);
  });
  await page.goto(base + '?new=1');
  return page;
}
const btn = (root, name) => root.getByRole('button', { name, exact: true });
const dialog = (p) => p.locator('.ta-sheet[open]');
async function pin(page, name, scope = '.ta-team:not(.ta-project)') {
  const area = page.locator(scope).first();
  await area.locator('.ta-tools button:last-child').click();
  await btn(dialog(page), name).click();
  await area.locator('.ta-chat').filter({ hasText: name }).first().waitFor();
}
const launch = () => chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const sid = (p) => p.evaluate(() => window.testHost.getContext().sessionId);
async function switched(p, old) {
  await p.waitForFunction((old) => {
    const id = window.testHost.getContext().sessionId;
    return id && id !== old && document.querySelector('#messages')?.dataset.sessionId === id;
  }, old);
  return sid(p);
}
async function send(p: Page, text: string, voice: string) {
  await p.locator('#promptInput').fill(text);
  await btn(p, 'Send message').click();
  await p
    .getByText('Answer: VOICE-' + voice, { exact: true })
    .first()
    .waitFor();
}
// Mobile Safari resizes the visual viewport, not necessarily the window.
async function keyboard(phone: Page, height?: number) {
  await phone.evaluate(async (height) => {
    if (height) Object.defineProperty(visualViewport, 'height', { configurable: true, value: height });
    else delete visualViewport.height;
    visualViewport.dispatchEvent(new Event('resize'));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, height);
}
async function mobileScroll(phone: Page) {
  const chat = phone.locator('#chatScroll');
  const replies = chat.getByText('Answer: VOICE-four', { exact: true });
  const count = await replies.count();
  const gap = () => chat.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop);
  await phone.locator('#promptInput').fill('An earlier line of the conversation.\n'.repeat(60));
  await keyboard(phone, 409);
  await btn(phone, 'Send message').tap();
  await replies.nth(count).waitFor();
  assert.ok((await chat.evaluate((el) => el.scrollTop)) > 850);
  assert.ok(Math.abs(await gap()) <= 1);
  // A single resize restores the rail after send. It must not hide the last line.
  await keyboard(phone);
  const missed = await gap();
  assert.ok(Math.abs(missed) <= 1, `Missed the last ${missed}px after keyboard dismissal`);
  const reading = await chat.evaluate((el) => (el.scrollTop -= 650));
  await keyboard(phone, 409);
  await keyboard(phone);
  assert.equal(await chat.evaluate((el) => el.scrollTop), reading);
}
async function mobile(engine: Browser, name: string, expected: string) {
  const phone = await tab(engine, 390);
  phone.on('dialog', (d) => d.accept());
  const tap = async (text) => btn(phone.locator('.ta-rail'), text).tap();
  try {
    await tap('Open Two');
    assert.equal(await switched(phone, ''), expected);
    await snapshot(phone, name + '-phone');
    await phone.locator('#promptInput').fill('draft on mobile');
    await tap('Open Four');
    const four = await switched(phone, expected);
    await tap('Open Two');
    assert.equal(await switched(phone, four), expected);
    await phone.waitForFunction(
      () => document.querySelector('#promptInput').value === 'draft on mobile',
    );
    await tap('Agents menu');
    await btn(dialog(phone), 'Edit Three').tap();
    await snapshot(phone, name + '-edit');
    await keyboard(phone, 409);
    assert.equal(await phone.locator('.ta-rail').isVisible(), false);
    assert.ok(
      await dialog(phone)
        .locator('.ta-actions')
        .evaluate((n) => n.getBoundingClientRect().bottom <= 410),
    );
    await keyboard(phone);

    await btn(dialog(phone), 'Happy').tap();
    await btn(dialog(phone), 'Star').tap();
    await dialog(phone)
      .getByLabel('Short description')
      .fill('Mobile tester ' + name);
    await phone.setViewportSize({ width: 390, height: 412 });
    await btn(dialog(phone), 'Save profile').tap();
    await dialog(phone).waitFor({ state: 'hidden' });
    await phone.setViewportSize({ width: 390, height: 844 });
    await tap('Agents menu');
    await dialog(phone)
      .getByText('Mobile tester ' + name, { exact: true })
      .waitFor();
    await btn(dialog(phone), 'Consult agents').tap();
    await btn(dialog(phone), 'One').tap();
    await btn(dialog(phone), 'Insert request').tap();
    assert.match(
      await phone.locator('#promptInput').inputValue(),
      /^draft on mobile\nConsult @agent:one/,
    );
    await tap('Open Six');
    const sixth = await switched(phone, expected);
    assert.ok(sixth);
    await tap('Open Two');
    assert.equal(await switched(phone, sixth), expected);
    await btn(phone, 'Open sidebar').tap();
    await btn(phone, 'Chat with Four').tap();
    assert.equal(await switched(phone, expected), four);
    await phone.locator('.sidebar.open').waitFor({ state: 'hidden' });
    for (const width of [320, 375, 390, 430]) {
      await phone.setViewportSize({ width, height: 760 });
      await phone.waitForTimeout(80);
      const sizes = await phone.evaluate(() => [
        document.documentElement.scrollWidth,
        innerWidth,
        document.querySelector('.ta-quick').clientHeight,
        document.querySelector('.ta-all').getBoundingClientRect().right,
      ]);
      assert.ok(
        sizes[0] <= width && sizes[1] === width && sizes[2] >= 44 && sizes[3] <= width,
        JSON.stringify(sizes),
      );
      await tap('Agents menu');
      await btn(dialog(phone), 'Edit Two').tap();
      assert.ok(
        await dialog(phone)
          .locator('.ta-body')
          .evaluate((e) => e.scrollWidth <= e.clientWidth),
      );
      await btn(dialog(phone), 'Close').tap();
    }
    await phone.emulateMedia({ colorScheme: 'dark' });
    await snapshot(phone, name + '-dark');
    await mobileScroll(phone);
    console.log(
      'PASS',
      name,
      'touch switching, post-send scroll, reading position, drafts, profile, short viewport, drawer, consultation, 320–430px',
    );
  } catch (e) {
    await snapshot(phone, name + '-mobile-fail');
    console.log(errors, (await phone.locator('body').innerText()).slice(-450));
    throw e;
  } finally {
    await phone.close();
  }
}
async function topics(page: Page) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  page.on('request', (req) => {
    if (req.url().endsWith('/title/refresh')) calls.push({ url: req.url(), body: req.postDataJSON() });
  });
  const supported = await page.evaluate(() => !!window.testHost.sessions.watchTitle);
  await btn(page, 'Chat with One').click();
  const id = await switched(page, '');
  const chat = btn(page, 'Chat with One');
  const topic = chat.locator('.ta-topic');
  async function turn(text: string, n: number) {
    await page.locator('#promptInput').fill(text);
    await btn(page, 'Send message').click();
    await page
      .locator('#messages')
      .getByText('Answer: VOICE-one', { exact: true })
      .nth(n - 1)
      .waitFor();
    await btn(page, 'Send message').waitFor({ state: 'attached' });
  }
  await turn('Museum hours?', 1);
  await topic.filter({ hasText: 'Museum opening hours' }).waitFor();
  await turn('Time to head home', 2);
  await turn('When is the last train?', 3);
  const expected = supported ? 'Evening train times' : 'Museum opening hours';
  await topic.filter({ hasText: expected }).waitFor();
  assert.equal(await chat.locator('strong').textContent(), 'One');
  await snapshot(page, 'titles-sidebar');
  await btn(page, 'New chat with One').click();
  await switched(page, id);
  await turn('Separate task', 1);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.ta-all').click();
  await btn(dialog(page), 'One').getByText(expected, { exact: true }).waitFor();
  assert.equal(await dialog(page).locator('.ta-topic').filter({ hasText: expected }).count(), 1);
  await snapshot(page, 'titles-drawer');
  const rename = await page.request.patch(`${base}v1/sessions/${id}`, {
    data: { name: 'My own title' },
  });
  assert.ok(rename.ok());
  await btn(dialog(page), 'One').getByText('My own title', { exact: true }).waitFor();
  await btn(dialog(page), 'One').click();
  await page.waitForFunction((id) => window.testHost.getContext().sessionId === id, id);
  await turn('Keep this label', 4);
  await btn(page, 'Open sidebar').click();
  assert.equal(await topic.textContent(), 'My own title');
  for (const { url, body } of calls) {
    assert.ok(url.endsWith(`/sessions/${id}/title/refresh`));
    assert.equal(body.lookback_hours, 5);
    assert.equal(body.max_turns, 10);
    assert.equal(body.min_new_turns, 2);
  }
  assert.equal(calls.length, supported ? 3 : 0);
  console.log(
    'PASS',
    supported ? 'recent title updates' : 'old host fallback',
    'ongoing only, sidebar, phone drawer and separate chat',
  );
}

async function project(page: Page) {
  const project = (await (await page.request.get(base + 'v1/projects')).json()).data[0];
  assert.ok(project);
  const group = page.locator(`[data-project-id="${project.id}"]`);
  if (!(await group.count())) await page.locator('[data-sidebar-view="projects"]').click();
  if (!(await group.locator('.ta-project').count()))
    await group.locator('.project-group-toggle').click();
  await pin(page, 'one', '.ta-project');
  await btn(group, 'Chat with One').click();
  const id = await switched(page, '');
  await send(page, 'Work chat', 'one');
  await btn(page.locator('.ta-team:not(.ta-project)'), 'Chat with One').click();
  const home = await switched(page, id);
  await group.locator(`[data-session-id="${id}"][data-session-agent="one"]`).waitFor();
  await page.locator(`.session-row[data-session-id="${home}"][data-session-agent="one"]`).waitFor();
  assert.equal(await group.locator(`[data-session-id="${home}"]`).count(), 0);
  await btn(group, 'Chat with One').click();
  assert.equal(await switched(page, home), id);
  await snapshot(page, 'project');
  await page.locator('[data-sidebar-view="recent"]').click();
  await page.locator('.ta-project').waitFor({ state: 'detached' });
  await btn(page, 'Settings for One').click();
  await dialog(page).getByText('Project · one', { exact: true }).waitFor();
  await btn(dialog(page), 'Close').click();
  assert.equal(await page.locator('.ta-team:not(.ta-project) .ta-on').count(), 0);

  console.log('PASS project and personal chats separate');
}
async function inspectors(page: Page) {
  const p = dialog(page);
  const click = (name) => btn(p, name).click();
  await btn(page, 'Edit Two').click();
  await click('Tools');
  await click('agent.yaml');
  await p.getByLabel('agent.yaml').waitFor();
  await click('Prompt');
  await p.getByLabel('system.md').fill('VOICE-edited');
  await click('Save file');
  await p.waitFor({ state: 'hidden' });
  await btn(page, 'Edit Two').click();
  await click('Memory');
  await click('New memory');
  await p.locator('input').fill('fragments/notes/check.md');
  await p.getByLabel('Markdown').fill('edit this');
  await click('Save memory');
  await click('notes/check');
  await p.getByLabel('Markdown').fill('stale edit');
  await page.evaluate(async () => {
    const key = { agent: 'two', path: 'fragments/notes/check.md' };
    const note = await window.testHost.memory.read(key);
    await window.testHost.memory.update({
      ...key,
      content: 'changed elsewhere',
      ifMatch: note.revision,
    });
  });
  await click('Save memory');
  await p
    .locator('.ta-warning')
    .getByText(/Changed elsewhere/)
    .waitFor();
  assert.equal(await p.getByLabel('Markdown').inputValue(), 'stale edit');
  await click('Back');
  await click('notes/check');
  assert.equal(await p.getByLabel('Markdown').inputValue(), 'changed elsewhere');
  await p.getByLabel('Markdown').fill('memory rhubarb');
  await click('Save memory');
  await p.getByLabel('Search memory').fill('rhubarb');
  await click('Search');
  await p.getByText('memory rhubarb', { exact: true }).waitFor();
  await click('notes/check');
  await click('Delete');
  await p.getByText('No matches.').waitFor();
  await click('Close');
  await btn(page, 'Scheduled jobs').click();
  await click('Daily digest');
  await p.getByText('No runs yet.').waitFor();
  await click('Close');
  await btn(page, 'Add agent').click();
  await click('Create agent');
  await p.locator('input').first().fill('seven');
  await p.getByLabel('System prompt').fill('New agent');
  await click('Create and add');
  await btn(page, 'Edit Seven').click();
  await click('Remove from team');
  await btn(page, 'Edit Seven').waitFor({ state: 'detached' });
  assert.ok(await page.evaluate(() => window.testHost.agents.list().includes('seven')));
  console.log('PASS native files, creation and removal, memory CRUD/search and jobs');
}
async function concurrency(browser: Browser, page: Page) {
  const other = await tab(browser);
  other.on('dialog', (d) => d.accept());
  try {
    const old = await sid(page);
    await Promise.all([btn(page, 'Chat with Five').click(), btn(other, 'Chat with Five').click()]);
    const id = await switched(page, old);
    assert.equal(await switched(other, ''), id);
    const pane = dialog(other);
    await btn(other, 'Edit Five').click();
    await btn(page, 'Edit Five').click();
    await pane.getByLabel('Short description').fill('stale seat');
    await dialog(page).getByLabel('Short description').fill('new seat');
    await btn(dialog(page), 'Save profile').click();
    await dialog(page).waitFor({ state: 'hidden' });
    await btn(pane, 'Save profile').click();
    await pane.getByText(/roster changed/i).waitFor();
    assert.equal(await pane.getByLabel('Short description').inputValue(), 'stale seat');
    await btn(pane, 'Close').click();
    assert.ok(
      await other.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))),
    );
    await btn(other, 'Edit Five').click();
    await btn(pane, 'Prompt').click();
    await pane.getByLabel('system.md').fill('stale prompt');
    await page.evaluate(async () => {
      const host = window.testHost.agents;
      const file = await host.read('five', 'system.md');
      await host.update(
        'five',
        { 'system.md': 'latest prompt' },
        { ifMatch: { 'system.md': file.revision } },
      );
    });
    await btn(pane, 'Save file').click();
    await pane.getByText(/Changed elsewhere/).waitFor();
    assert.equal(await pane.getByLabel('system.md').inputValue(), 'stale prompt');
    await btn(pane, 'Close').click();
    console.log(
      'PASS simultaneous opens converge; stale file, memory and profile writes preserve drafts',
    );
  } finally {
    await other.close();
  }
}
const browser = await launch();
const page = await tab(browser);
page.on('dialog', (d) => d.accept());
try {
  await page.locator('.ta-empty').first().waitFor();
  for (const name of ['one', 'two', 'three', 'four', 'five', 'six']) await pin(page, name);
  if (mode === 'titles') await topics(page);
  else if (mode === 'projects') await project(page);
  else {
    await snapshot(page, 'desktop');
    await btn(page, 'Edit Two').click();
    await snapshot(page, 'profile');
    await dialog(page).getByLabel('Conversation starters').fill('Choose a paper\nRead it critically');
    await btn(page, 'Save profile').click();
    await btn(page, 'Chat with Two').click();
    await btn(page, 'Choose a paper').waitFor();
    await snapshot(page, 'second');
    const two = await sid(page);
    await btn(page, 'Choose a paper').click();
    assert.equal(await page.locator('#promptInput').inputValue(), 'Choose a paper');
    await send(page, 'Verify the agent', 'two');
    await btn(page, 'New chat with Two').click();
    const fresh = await switched(page, two);
    await btn(page, 'Chat with Two').click();
    assert.equal(await switched(page, fresh), two);
    await page.reload();
    await btn(page, 'Chat with Two').click();
    await page.waitForFunction((id) => window.testHost.getContext().sessionId === id, two);
    await inspectors(page);
    await send(page, 'Check updated agent', 'edited');
    await btn(page, 'Edit Three').click();
    await dialog(page).locator('.ta-toggle').click();
    await btn(page, 'Save profile').click();
    await btn(page, 'Chat with Three').click();
    const three = await switched(page, two);
    await btn(page, 'Chat with Three').click();
    await switched(page, three);
    await page.locator('.sidebar-panel .new-chat-btn').click();
    await page.locator('.new-chat-agent-trigger').waitFor();
    await send(page, 'Default question', 'one');
    console.log('PASS ongoing vs fresh, reload, toggle, independent native turns, default agent');
    await concurrency(browser, page);
    await mobile(browser, 'chromium', two);
    if (!process.env.SKIP_WEBKIT) {
      const safari = await webkit.launch();
      try {
        await mobile(safari, 'webkit', two);
      } finally {
        await safari.close();
      }
    }
  }
  assert.deepEqual(errors, []);
} catch (e) {
  await snapshot(page, 'failure');
  console.log(errors, (await page.locator('body').innerText()).slice(-500));
  throw e;
} finally {
  await browser.close();
}
