/**
 * App-brain end-to-end test (all local):
 *   spawn the real backend (simulated Telegram) -> inject fixtures
 *   -> drive src/logic.js with src/api.js exactly like the glasses adapter:
 *      digest -> select the question -> detail -> tap -> confirm -> tap
 *      -> sent -> backend /api/sent must hold the reply.
 * Also checks back-navigation and the root double-tap "exit" intent.
 * Run from app/: npm test   (backend must be present at ../backend)
 */
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGlanceUI } from '../src/logic.js';
import { createApi } from '../src/api.js';

const here = dirname(fileURLToPath(import.meta.url));
const backendDir = join(here, '..', '..', 'backend');
const PORT = 18788;
const BASE = `http://localhost:${PORT}`;
let failures = 0;

function check(name, cond, extra = '') {
  if (cond) console.log(`  PASS ${name}`);
  else {
    failures += 1;
    console.log(`  FAIL ${name} ${extra}`);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, tries = 60) {
  for (let i = 0; i < tries; i++) {
    if (await fn()) return true;
    await sleep(50);
  }
  return false;
}

const dataDir = await mkdtemp(join(tmpdir(), 'glancegram-app-test-'));
const child = spawn('node', [join(backendDir, 'src', 'server.mjs')], {
  env: { ...process.env, PORT: String(PORT), SIMULATE_TELEGRAM: '1', DATA_DIR: dataDir },
  stdio: ['ignore', 'pipe', 'pipe'],
});
child.stderr.on('data', (d) => process.stderr.write(`[backend] ${d}`));

try {
  check('backend up', await until(() => fetch(`${BASE}/health`).then((r) => r.ok).catch(() => false)));

  const fixtures = JSON.parse(await readFile(join(backendDir, 'fixtures', 'updates.json'), 'utf8'));
  for (const u of fixtures) {
    await fetch(`${BASE}/dev/inject`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(u),
    });
  }

  const pages = [];
  const api = createApi(BASE);
  const ui = createGlanceUI({
    fetchDigest: api.fetchDigest,
    sendReply: api.sendReply,
    render: (p) => pages.push(p),
  });

  await ui.start();
  const digestPage = pages[pages.length - 1];
  check('digest page is a list', digestPage.kind === 'list', JSON.stringify(digestPage).slice(0, 120));
  check('digest lists 4 messages + refresh row', digestPage.items.length === 5, `items=${digestPage.items.length}`);
  check('all rows <= 63 UTF-8 bytes', digestPage.items.every((i) => new TextEncoder().encode(i.label).length <= 63));
  const qIndex = digestPage.items.findIndex((i) => i.label.includes('Invoice'));
  check('question row exists and is marked', qIndex >= 0 && digestPage.items[qIndex].label.startsWith('>'), digestPage.items[qIndex]?.label);

  ui.select(qIndex);
  const detailPage = pages[pages.length - 1];
  check('detail page shows full text', detailPage.kind === 'text' && detailPage.lines.join(' ').replace(/\s+/g, ' ').includes('Udah dikirim ke klien'));
  check('detail offers the draft step', detailPage.lines.join('\n').includes('draft reply'));

  check('double-tap on detail goes back', ui.doubleTap() === 'handled' && ui.getScreen() === 'digest');
  ui.select(qIndex);
  ui.tap(); // detail -> confirm
  const confirmPage = pages[pages.length - 1];
  check('confirm page shows the draft', confirmPage.lines.join('\n').includes('cek dulu'), confirmPage.lines.join(' | '));
  check('confirm page demands explicit SEND tap', confirmPage.lines.join('\n').includes('SEND NOW'));

  ui.tap(); // confirm -> send
  check('sent screen reached', await until(() => ui.getScreen() === 'sent'));
  const sentPage = pages[pages.length - 1];
  check('sent page notes the simulated send', sentPage.lines.join('\n').includes('simulated'), sentPage.lines.join(' | '));

  const sentRes = await fetch(`${BASE}/api/sent`);
  const sent = await sentRes.json();
  check('backend recorded exactly one send', sent.count === 1, `count=${sent.count}`);
  check('backend send replies to the question message', sent.sent[0]?.replyToMessageId === 101);

  ui.tap(); // sent -> digest
  check('tap on sent returns to digest', ui.getScreen() === 'digest');
  check('double-tap on root digest = exit intent', ui.doubleTap() === 'exit');
} finally {
  child.kill('SIGTERM');
}

console.log(failures === 0 ? '\nAPP E2E: ALL PASS' : `\nAPP E2E: ${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
