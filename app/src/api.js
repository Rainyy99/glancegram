/**
 * GlanceGram backend client + backend-base resolution.
 * Used by both the SDK app (main.ts) and the browser preview.
 *
 * Backend base resolution order:
 *   1. ?backend=<url> query parameter
 *   2. localStorage "glancegram.backend"
 *   3. http://localhost:8787 (local development default)
 * On a real deployment you point this at your own GlanceGram backend
 * (and whitelist that origin in app.json).
 */

export function resolveBackendBase() {
  try {
    const q = new URLSearchParams(window.location.search).get('backend');
    if (q) return q.replace(/\/$/, '');
  } catch { /* not in a browser */ }
  try {
    const saved = window.localStorage.getItem('glancegram.backend');
    if (saved) return saved.replace(/\/$/, '');
  } catch { /* storage unavailable */ }
  return 'http://localhost:8787';
}

export function createApi(base) {
  async function fetchDigest() {
    const res = await fetch(`${base}/api/digest`);
    if (!res.ok) throw new Error(`digest failed: HTTP ${res.status}`);
    const json = await res.json();
    return json.items || [];
  }

  async function sendReply(id) {
    const res = await fetch(`${base}/api/reply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok) {
      throw new Error(json.error || `reply failed: HTTP ${res.status}`);
    }
    return json;
  }

  return { fetchDigest, sendReply };
}
