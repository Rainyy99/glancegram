/**
 * End-to-end test (all local, simulated Telegram):
 *   start server -> inject fixture updates via /dev/inject
 *   -> GET /api/digest (messages stored, drafts generated, question flagged)
 *   -> POST /api/reply (simulated sendMessage recorded)
 *   -> GET /api/sent (record present)
 * Run: npm test
 */
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = 18787;
const BASE = `http://localhost:${PORT}`;
let failures = 0;

function check(name, cond, extra = '') {
  if (cond) {
    console.log(`  PASS ${name}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${name} ${extra}`);
  }
}

async function waitForHealth(tries = 50) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(`${BASE}/health`);
      if (r.ok) return true;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

const dataDir = await mkdtemp(join(tmpdir(), 'glancegram-test-'));
const child = spawn('node', [join(here, '..', 'src', 'server.mjs')], {
  env: { ...process.env, PORT: String(PORT), SIMULATE_TELEGRAM: '1', DATA_DIR: dataDir },
  stdio: ['ignore', 'pipe', 'pipe'],
});
child.stderr.on('data', (d) => process.stderr.write(`[server] ${d}`));

try {
  check('server becomes healthy', await waitForHealth());

  const fixtures = JSON.parse(await readFile(join(here, '..', 'fixtures', 'updates.json'), 'utf8'));
  for (const update of fixtures) {
    const r = await fetch(`${BASE}/dev/inject`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(update),
    });
    const j = await r.json();
    check(`inject update ${update.update_id} accepted`, r.ok && j.added === true, JSON.stringify(j));
  }

  const digestRes = await fetch(`${BASE}/api/digest`);
  const digest = await digestRes.json();
  check('digest returns all 4 messages', digest.count === 4, `count=${digest.count}`);

  const question = digest.items.find((i) => i.text.includes('Invoice'));
  check('question message present in digest', !!question);
  check('question flagged needsReply', question?.needsReply === true);
  check('every item has a non-empty draft', digest.items.every((i) => typeof i.draft === 'string' && i.draft.length > 5));
  check('draft for the question is a checking-back promise', /cek dulu|let me check/i.test(question?.draft || ''), question?.draft);
  check('preview is glanceable (<= 64 chars)', digest.items.every((i) => i.preview.length <= 64));

  const deploy = digest.items.find((i) => i.text.includes('deploy'));
  check('scheduling draft echoes the time (jam 3)', /jam 3/.test(deploy?.draft || ''), deploy?.draft);

  const replyRes = await fetch(`${BASE}/api/reply`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: question.id }),
  });
  const reply = await replyRes.json();
  check('reply accepted', replyRes.ok && reply.ok === true, JSON.stringify(reply));
  check('reply recorded as simulated sendMessage', reply.simulated === true && reply.sent?.via?.includes('sendMessage'));
  check('reply targets the right chat + message', reply.sent?.chatId === -1001234567890 && reply.sent?.replyToMessageId === 101);

  const sentRes = await fetch(`${BASE}/api/sent`);
  const sent = await sentRes.json();
  check('sent log holds exactly the one reply', sent.count === 1 && sent.sent[0].text === reply.sent.text);

  const missing = await fetch(`${BASE}/api/reply`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'nope:1' }),
  });
  check('reply to unknown message -> 404', missing.status === 404);
} finally {
  child.kill('SIGTERM');
}

console.log(failures === 0 ? '\nE2E: ALL PASS' : `\nE2E: ${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
