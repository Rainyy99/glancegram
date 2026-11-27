/**
 * Minimal Telegram Bot API client (fetch-based, no dependencies).
 * Only the two calls GlanceGram needs: sendMessage and getUpdates.
 *
 * Two transports:
 *  - Direct: caller passes a BotFather token, we fetch api.telegram.org.
 *  - Connector: no token on this machine at all. Each call shells out to
 *    the custom.telegram-bot connector helper (tg.py), which holds only a
 *    surrogate; the real credential lives in the Secure Vault and is
 *    swapped in on egress to api.telegram.org. See
 *    ~/workspace/custom-connectors/custom.telegram-bot/CONNECTOR.md
 *    (helper path overridable via env TG_HELPER).
 */

import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';

const API_BASE = 'https://api.telegram.org/bot';

const TG_HELPER =
  process.env.TG_HELPER ||
  join(homedir(), 'workspace', 'custom-connectors', 'custom.telegram-bot', 'bin', 'tg.py');

/** Call one Bot API method through the connector helper (tg.py). */
function callConnector(method, params, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(
      'python3',
      [TG_HELPER, method, JSON.stringify(params)],
      { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout, stderr) => {
        let json = null;
        try {
          json = JSON.parse(String(stdout).trim().split('\n').pop() || '');
        } catch { /* fall through to error below */ }
        if (json && json.ok) return resolve(json.result);
        const detail = json
          ? JSON.stringify(json).slice(0, 200)
          : `${err ? err.message : 'no output'}${stderr ? ` ${String(stderr).slice(0, 200)}` : ''}`;
        reject(new Error(`Telegram connector ${method} failed: ${detail}`));
      },
    );
  });
}

export async function sendMessageViaConnector({ chatId, text, replyToMessageId }) {
  const params = {
    chat_id: chatId,
    text,
    ...(replyToMessageId ? { reply_to_message_id: replyToMessageId } : {}),
  };
  return callConnector('sendMessage', params, 45_000);
}

export async function getUpdatesViaConnector(offset, timeoutSec = 10) {
  const params = { timeout: timeoutSec, allowed_updates: ['message', 'channel_post'] };
  if (offset) params.offset = offset;
  // tg.py caps its own HTTP wait at 35s; keep the Telegram long-poll short
  // (default 10s) and give the child process generous headroom on top.
  return callConnector('getUpdates', params, (timeoutSec + 30) * 1000);
}

export async function sendMessage(token, { chatId, text, replyToMessageId }) {
  const body = {
    chat_id: chatId,
    text,
    ...(replyToMessageId ? { reply_to_message_id: replyToMessageId } : {}),
  };
  const res = await fetch(`${API_BASE}${token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.ok) {
    throw new Error(`Telegram sendMessage failed: ${res.status} ${JSON.stringify(json).slice(0, 200)}`);
  }
  return json.result;
}

export async function getUpdates(token, offset, timeoutSec = 20) {
  const url = `${API_BASE}${token}/getUpdates?timeout=${timeoutSec}&allowed_updates=${encodeURIComponent('["message","channel_post"]')}${offset ? `&offset=${offset}` : ''}`;
  const res = await fetch(url);
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.ok) {
    throw new Error(`Telegram getUpdates failed: ${res.status}`);
  }
  return json.result;
}
