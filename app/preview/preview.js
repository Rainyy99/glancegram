/**
 * GlanceGram browser preview — renders the exact same UI brain
 * (src/logic.js) into a 576x288 DOM "glasses screen", so anyone can click
 * through the real flows without the Even Hub simulator or hardware:
 *   click a list row  = temple tap / R1 ring tap on that row
 *   click text page   = tap
 *   double-click      = double-tap (back / exit on root)
 * Data comes from the real backend (src/api.js). If the backend is not
 * reachable, clearly-labeled offline demo data is used instead.
 */

import { createGlanceUI } from '../src/logic.js';
import { createApi, resolveBackendBase } from '../src/api.js';
import { DEMO_ITEMS } from './demo-data.js';

const screenEl = document.getElementById('screen');
const titleEl = document.getElementById('screen-title');
const bodyEl = document.getElementById('screen-body');
const statusEl = document.getElementById('status');

const base = resolveBackendBase();
const api = createApi(base);
let offline = false;

async function fetchDigest() {
  try {
    const items = await Promise.race([
      api.fetchDigest(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 2500)),
    ]);
    offline = false;
    statusEl.textContent = `backend: ${base} (live data)`;
    return items;
  } catch {
    offline = true;
    statusEl.textContent = `backend unreachable — showing OFFLINE DEMO DATA (start backend/ to go live)`;
    return DEMO_ITEMS;
  }
}

async function sendReply(id) {
  if (offline) return { ok: true, simulated: true };
  return api.sendReply(id);
}

function render(page) {
  titleEl.textContent = page.title;
  bodyEl.innerHTML = '';
  if (page.kind === 'list') {
    page.items.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'row';
      row.textContent = item.label;
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        ui.select(idx);
      });
      bodyEl.appendChild(row);
    });
  } else {
    const pre = document.createElement('div');
    pre.className = 'textpage';
    pre.textContent = page.lines.join('\n');
    bodyEl.appendChild(pre);
  }
}

const ui = createGlanceUI({ fetchDigest, sendReply, render });

screenEl.addEventListener('click', () => ui.tap());
screenEl.addEventListener('dblclick', () => {
  if (ui.doubleTap() === 'exit') {
    statusEl.textContent = 'double-tap on root = exit dialog on the real glasses (shutDownPageContainer(1))';
  }
});
document.getElementById('btn-tap').addEventListener('click', () => ui.tap());
document.getElementById('btn-double').addEventListener('click', () => ui.doubleTap());
document.getElementById('btn-refresh').addEventListener('click', () => ui.refresh());

void ui.start();
