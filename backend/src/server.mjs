/**
 * GlanceGram backend server (Node >= 18, zero dependencies).
 *
 * Responsibilities:
 *  - Receive Telegram Bot API updates (webhook, or long-polling with POLL=1,
 *    or /dev/inject when SIMULATE_TELEGRAM=1 for local demos/tests).
 *  - Store messages per chat (in memory + JSON file persistence).
 *  - Serve the glasses app a glanceable digest: GET /api/digest.
 *  - Draft replies (rules by default; optional OpenAI-compatible LLM via
 *    LLM_BASE_URL / LLM_API_KEY / LLM_MODEL env — never hardcoded).
 *  - Send approved replies: POST /api/reply -> Telegram sendMessage, or a
 *    recorded simulated send when SIMULATE_TELEGRAM=1 or no BOT_TOKEN.
 *
 * Env:
 *  PORT              default 8787
 *  BOT_TOKEN         Telegram bot token (from BotFather). Absent = simulate,
 *                    unless TG_VIA_CONNECTOR is set.
 *  TG_VIA_CONNECTOR  "1" routes all Bot API calls through the
 *                    custom.telegram-bot connector helper (tg.py) instead
 *                    of a local token — the token stays in the Secure
 *                    Vault and never exists on this machine. Use with
 *                    POLL=1. SIMULATE_TELEGRAM=1 still wins (full sim).
 *  TG_HELPER         path to tg.py (default ~/workspace/custom-connectors/
 *                    custom.telegram-bot/bin/tg.py).
 *  WEBHOOK_SECRET    if set, /webhook requires header
 *                    x-telegram-bot-api-secret-token to match.
 *  SIMULATE_TELEGRAM "1" forces simulated sends + enables /dev/inject.
 *  POLL              "1" long-polls getUpdates instead of using a webhook.
 *  DATA_DIR          default ./data (relative to backend/)
 *  LLM_BASE_URL / LLM_API_KEY / LLM_MODEL  optional draft upgrade.
 */

import http from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateDraft, needsReply } from './draft.mjs';
import { sendMessage, getUpdates, sendMessageViaConnector, getUpdatesViaConnector } from './telegram.mjs';

const PORT = Number(process.env.PORT || 8787);
const BOT_TOKEN = process.env.BOT_TOKEN || '';
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || '';
const VIA_CONNECTOR = process.env.TG_VIA_CONNECTOR === '1';
const SIMULATE = process.env.SIMULATE_TELEGRAM === '1' || (!BOT_TOKEN && !VIA_CONNECTOR);
const TRANSPORT = VIA_CONNECTOR ? 'connector' : BOT_TOKEN ? 'token' : 'simulate';
const POLL = process.env.POLL === '1';
const DATA_DIR = process.env.DATA_DIR || join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const MESSAGES_FILE = join(DATA_DIR, 'messages.json');
const SENT_FILE = join(DATA_DIR, 'sent-log.json');

/** @type {Map<string, object>} id -> stored message */
const messages = new Map();
/** @type {object[]} simulated + real send records */
const sentLog = [];
let lastUpdateId = 0;

async function persist() {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(MESSAGES_FILE, JSON.stringify([...messages.values()], null, 2));
  await writeFile(SENT_FILE, JSON.stringify(sentLog, null, 2));
}

async function loadPersisted() {
  try {
    const arr = JSON.parse(await readFile(MESSAGES_FILE, 'utf8'));
    for (const m of arr) messages.set(m.id, m);
  } catch { /* first run */ }
  try {
    const arr = JSON.parse(await readFile(SENT_FILE, 'utf8'));
    sentLog.push(...arr);
  } catch { /* first run */ }
}

/** Normalize a Bot API message/channel_post into our stored shape. */
function normalizeMessage(msg) {
  const chat = msg.chat || {};
  const from = msg.from || {};
  const senderName = from.is_bot
    ? (from.username ? `@${from.username}` : 'bot')
    : [from.first_name, from.last_name].filter(Boolean).join(' ') || from.username || 'Unknown';
  const text = msg.text || msg.caption || '';
  return {
    id: `${chat.id}:${msg.message_id}`,
    chatId: chat.id,
    chatTitle: chat.title || chat.username || 'Private chat',
    chatType: chat.type || 'group',
    messageId: msg.message_id,
    senderName,
    senderUsername: from.username || null,
    isBotSender: !!from.is_bot,
    text,
    date: msg.date ? new Date(msg.date * 1000).toISOString() : new Date().toISOString(),
  };
}

function handleUpdate(update) {
  if (typeof update.update_id === 'number') {
    lastUpdateId = Math.max(lastUpdateId, update.update_id);
  }
  const msg = update.message || update.channel_post;
  if (!msg || !(msg.text || msg.caption)) return false;
  const stored = normalizeMessage(msg);
  // Never digest our own bot's messages (reply echoes).
  if (stored.isBotSender) return false;
  if (!messages.has(stored.id)) {
    messages.set(stored.id, stored);
    persist().catch(() => {});
    return true;
  }
  return false;
}

/** Optional LLM draft upgrade; falls back to rules on any failure. */
async function draftFor(message) {
  const ruleDraft = generateDraft(message);
  const { LLM_BASE_URL, LLM_API_KEY, LLM_MODEL } = process.env;
  if (!LLM_BASE_URL || !LLM_API_KEY || !LLM_MODEL) return ruleDraft;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    const res = await fetch(`${LLM_BASE_URL.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${LLM_API_KEY}`,
      },
      body: JSON.stringify({
        model: LLM_MODEL,
        messages: [
          {
            role: 'system',
            content:
              'You draft very short (max 25 words) polite chat replies for approval on smart glasses. Reply in the same language as the message. Output only the reply text.',
          },
          { role: 'user', content: `${message.senderName} wrote: ${message.text}` },
        ],
        temperature: 0.4,
      }),
    });
    clearTimeout(timer);
    const json = await res.json();
    const out = json?.choices?.[0]?.message?.content?.trim();
    return out ? out.slice(0, 240) : ruleDraft;
  } catch {
    return ruleDraft;
  }
}

function digestItem(m, draft) {
  const oneLine = m.text.replace(/\s+/g, ' ').trim();
  return {
    id: m.id,
    chatId: m.chatId,
    chatTitle: m.chatTitle,
    senderName: m.senderName,
    text: m.text,
    preview: oneLine.length > 64 ? `${oneLine.slice(0, 61)}...` : oneLine,
    date: m.date,
    needsReply: needsReply(m),
    draft,
  };
}

async function buildDigest(limit = 20) {
  const all = [...messages.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
  // Priority: messages needing a reply first (still newest-first inside),
  // then the rest newest-first. Cap at the list widget's practical size.
  const sorted = [
    ...all.filter((m) => needsReply(m)),
    ...all.filter((m) => !needsReply(m)),
  ].slice(0, limit);
  const items = [];
  for (const m of sorted) items.push(digestItem(m, await draftFor(m)));
  return { generatedAt: new Date().toISOString(), count: items.length, items };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function json(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (req.method === 'OPTIONS') return json(res, 204, {});

    if (req.method === 'GET' && url.pathname === '/health') {
      return json(res, 200, { ok: true, simulate: SIMULATE, transport: TRANSPORT, messages: messages.size });
    }

    if (req.method === 'POST' && url.pathname === '/webhook') {
      if (WEBHOOK_SECRET && req.headers['x-telegram-bot-api-secret-token'] !== WEBHOOK_SECRET) {
        return json(res, 401, { ok: false, error: 'bad secret' });
      }
      const update = await readBody(req);
      const added = handleUpdate(update);
      return json(res, 200, { ok: true, added });
    }

    // Local demo/test injection — only in simulate mode.
    if (req.method === 'POST' && url.pathname === '/dev/inject') {
      if (!SIMULATE) return json(res, 403, { ok: false, error: 'inject disabled (not simulating)' });
      const update = await readBody(req);
      const added = handleUpdate(update);
      return json(res, 200, { ok: true, added });
    }

    if (req.method === 'GET' && url.pathname === '/api/digest') {
      const limit = Math.min(Number(url.searchParams.get('limit') || 20), 20);
      return json(res, 200, await buildDigest(limit));
    }

    if (req.method === 'GET' && url.pathname === '/api/sent') {
      return json(res, 200, { count: sentLog.length, sent: sentLog });
    }

    if (req.method === 'POST' && url.pathname === '/api/reply') {
      const body = await readBody(req);
      const stored = messages.get(body.id);
      if (!stored) return json(res, 404, { ok: false, error: 'message not found' });
      const text = (body.text || (await draftFor(stored))).trim();
      if (!text) return json(res, 400, { ok: false, error: 'empty reply text' });

      if (SIMULATE) {
        const record = {
          simulated: true,
          at: new Date().toISOString(),
          via: 'sendMessage (simulated)',
          chatId: stored.chatId,
          replyToMessageId: stored.messageId,
          text,
        };
        sentLog.push(record);
        await persist();
        return json(res, 200, { ok: true, simulated: true, sent: record });
      }

      const result = VIA_CONNECTOR
        ? await sendMessageViaConnector({
            chatId: stored.chatId,
            text,
            replyToMessageId: stored.messageId,
          })
        : await sendMessage(BOT_TOKEN, {
            chatId: stored.chatId,
            text,
            replyToMessageId: stored.messageId,
          });
      const record = {
        simulated: false,
        at: new Date().toISOString(),
        via: 'sendMessage',
        transport: TRANSPORT,
        chatId: stored.chatId,
        replyToMessageId: stored.messageId,
        text,
        telegramMessageId: result.message_id,
      };
      sentLog.push(record);
      await persist();
      return json(res, 200, { ok: true, simulated: false, sent: record });
    }

    return json(res, 404, { ok: false, error: 'not found' });
  } catch (err) {
    return json(res, 500, { ok: false, error: String(err && err.message ? err.message : err) });
  }
});

async function pollLoop() {
  let offset = lastUpdateId ? lastUpdateId + 1 : undefined;
  for (;;) {
    try {
      const updates = VIA_CONNECTOR
        ? await getUpdatesViaConnector(offset, 10)
        : await getUpdates(BOT_TOKEN, offset, 20);
      for (const u of updates) {
        handleUpdate(u);
        offset = u.update_id + 1;
      }
    } catch (err) {
      console.error('[glancegram] poll error:', err.message);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

await loadPersisted();
server.listen(PORT, () => {
  const polling = POLL && (!!BOT_TOKEN || VIA_CONNECTOR);
  console.log(`[glancegram] backend on http://localhost:${PORT} (simulate=${SIMULATE}, poll=${polling}, transport=${TRANSPORT})`);
  if (!BOT_TOKEN && !VIA_CONNECTOR) console.log('[glancegram] no BOT_TOKEN set — sends are simulated and /dev/inject is enabled.');
  if (VIA_CONNECTOR && !SIMULATE) console.log('[glancegram] Bot API via custom.telegram-bot connector helper (token stays in the Secure Vault).');
  if (polling) pollLoop();
});
