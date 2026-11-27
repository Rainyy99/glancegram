/**
 * GlanceGram UI brain — shared by the Even Hub SDK adapter (src/main.ts)
 * and the plain-browser preview (preview/preview.js).
 *
 * It is a tiny state machine that emits abstract "pages":
 *   { kind: 'list', title, items: [{ id, label }] }
 *   { kind: 'text', title, lines: [string] }
 * and consumes abstract actions: select(index), tap(), doubleTap().
 * Adapters translate pages -> G2 containers (or DOM) and hardware events
 * -> actions. Keeping the brain SDK-free means it is unit-testable in Node
 * and the preview runs in any browser with zero build step.
 */

const LIST_ITEM_MAX = 63; // bytes: firmware/simulator cap list item text at 63 bytes
const WRAP_WIDTH = 38; // chars per line on the 576px text canvas

export function wrapText(text, width = WRAP_WIDTH) {
  const words = String(text).replace(/\s+/g, ' ').trim().split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    if ((line + ' ' + word).trim().length > width) {
      if (line) lines.push(line);
      line = word;
    } else {
      line = (line + ' ' + word).trim();
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

const utf8Len = (s) => new TextEncoder().encode(s).length;

/** Truncate so the UTF-8 byte length stays within maxBytes (never splits a character). */
function truncateBytes(str, maxBytes) {
  if (utf8Len(str) <= maxBytes) return str;
  let out = '';
  for (const ch of str) {
    if (utf8Len(out + ch) > maxBytes - 3) break;
    out += ch;
  }
  return `${out}...`;
}

function listLabel(item) {
  const prefix = item.needsReply ? '> ' : '';
  const raw = `${prefix}${item.senderName}: ${item.preview}`;
  return truncateBytes(raw, LIST_ITEM_MAX);
}

/**
 * @param {object} deps
 * @param {() => Promise<Array>} deps.fetchDigest  resolves to digest items
 * @param {(id: string) => Promise<{simulated?: boolean}>} deps.sendReply
 * @param {(page: object) => void} deps.render
 */
export function createGlanceUI({ fetchDigest, sendReply, render }) {
  let screen = 'loading'; // loading | digest | detail | confirm | sending | sent | error
  let items = [];
  let currentId = null;
  let errorMessage = '';
  let lastSendSimulated = false;

  const current = () => items.find((i) => i.id === currentId) || null;

  function page() {
    switch (screen) {
      case 'loading':
        return { kind: 'text', title: 'GlanceGram', lines: ['Loading digest...'] };
      case 'error':
        return {
          kind: 'text',
          title: 'GlanceGram',
          lines: ['Something went wrong:', ...wrapText(errorMessage), '', 'Tap: retry'],
        };
      case 'digest': {
        if (!items.length) {
          return {
            kind: 'text',
            title: 'GlanceGram',
            lines: ['No messages yet.', '', 'Add the bot to a group and', 'send a message there.', '', 'Tap: refresh'],
          };
        }
        const rows = items.map((it) => ({ id: it.id, label: listLabel(it) }));
        rows.push({ id: '__refresh', label: 'Refresh digest' });
        return { kind: 'list', title: `GlanceGram - ${items.length} new`, items: rows };
      }
      case 'detail': {
        const it = current();
        if (!it) return pageFor('digest');
        return {
          kind: 'text',
          title: it.chatTitle,
          lines: [
            `${it.senderName}:`,
            ...wrapText(it.text),
            '',
            it.needsReply ? 'This one asks for a reply.' : 'FYI - no reply needed.',
            'Tap: draft reply',
            'Double-tap: back',
          ],
        };
      }
      case 'confirm': {
        const it = current();
        if (!it) return pageFor('digest');
        return {
          kind: 'text',
          title: 'Send this reply?',
          lines: [
            `To ${it.senderName}:`,
            ...wrapText(`"${it.draft}"`),
            '',
            'TAP: SEND NOW',
            'Double-tap: back',
          ],
        };
      }
      case 'sending':
        return { kind: 'text', title: 'GlanceGram', lines: ['Sending...'] };
      case 'sent':
        return {
          kind: 'text',
          title: 'GlanceGram',
          lines: ['Reply sent.', ...(lastSendSimulated ? ['(simulated - no bot token)'] : []), '', 'Tap: back to digest'],
        };
      default:
        return { kind: 'text', title: 'GlanceGram', lines: [''] };
    }
  }

  function pageFor(name) {
    const keep = screen;
    screen = name;
    const p = page();
    screen = keep;
    return p;
  }

  function emit() {
    render(page());
  }

  async function refresh() {
    screen = 'loading';
    emit();
    try {
      items = await fetchDigest();
      screen = 'digest';
    } catch (err) {
      errorMessage = String(err && err.message ? err.message : err);
      screen = 'error';
    }
    emit();
  }

  function select(index) {
    if (screen !== 'digest') return;
    const rows = page().items || [];
    const row = rows[index];
    if (!row) return;
    if (row.id === '__refresh') {
      void refresh();
      return;
    }
    currentId = row.id;
    screen = 'detail';
    emit();
  }

  async function doSend() {
    const it = current();
    if (!it) return;
    screen = 'sending';
    emit();
    try {
      const res = await sendReply(it.id);
      lastSendSimulated = !!res?.simulated;
      screen = 'sent';
    } catch (err) {
      errorMessage = String(err && err.message ? err.message : err);
      screen = 'error';
    }
    emit();
  }

  function tap() {
    switch (screen) {
      case 'error':
        void refresh();
        break;
      case 'digest':
        void refresh(); // text-variant (empty) digest page
        break;
      case 'detail':
        screen = 'confirm';
        emit();
        break;
      case 'confirm':
        void doSend();
        break;
      case 'sent':
        screen = 'digest';
        emit();
        break;
      default:
        break;
    }
  }

  /** @returns {'exit'|'handled'} 'exit' when the adapter should close the app (root page). */
  function doubleTap() {
    switch (screen) {
      case 'digest':
        return 'exit';
      case 'detail':
        screen = 'digest';
        emit();
        return 'handled';
      case 'confirm':
        screen = 'detail';
        emit();
        return 'handled';
      case 'sent':
        screen = 'digest';
        emit();
        return 'handled';
      default:
        return 'handled';
    }
  }

  return {
    start: refresh,
    refresh,
    select,
    tap,
    doubleTap,
    getScreen: () => screen,
  };
}
