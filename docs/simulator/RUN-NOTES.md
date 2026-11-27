# Official-simulator run — 27 Nov 2026

GlanceGram was run end-to-end in the **official Even Hub simulator**
(`@evenrealities/evenhub-simulator` 0.9.5, SDK 0.0.16) on a headless Linux
VM (Xvfb virtual display; WebKitGTK system libraries installed for the
simulator binary). The app was the production Vite build of `app/`,
served locally and pointed at the GlanceGram backend running in
simulation mode (no bot token), preloaded with the fixture updates from
`backend/fixtures/updates.json` plus one extra injected question.

The flow was driven through the simulator's automation HTTP API
(`--automation-port 9898`): digest → detail → confirm draft → one-tap
SEND → "Reply sent", twice:

1. Budi's "Makasih banyak buat bantuannya kemarin!" → draft
   *"Sama-sama! Senang bisa membantu."* → sent (simulated), recorded by
   the backend as a threaded reply to message 104.
2. Sari's "Invoice kemarin gimana? Udah dikirim ke klien?" → draft
   *"Baik, saya cek dulu ya. Saya kabari lagi sebentar lagi dengan
   jawabannya."* → sent (simulated), recorded as a threaded reply to
   message 101.

Screenshots in this folder are captures of the simulator window
(0 = full window with the digest; 1–4 = the invoice-question flow:
digest, detail, confirm, sent).

## Two simulator quirks worth knowing (headless Linux, v0.9.5)

- **Selection index:** click events only carry `currentSelectItemIndex`
  after a scroll (`up`/`down`) input has established a selection on the
  current page; a click before any scroll arrives with no index. On real
  firmware the focused row always exists, so the app treats an index-less
  list click as "refresh" — harmless on device, but it means automation
  scripts should scroll once before clicking.
- **Framebuffer export:** `GET /api/screenshot/glasses` returned a solid
  green 576×288 frame in this headless setup even while the simulator
  window rendered the app correctly, so the captures here were taken
  from the window itself. The app's own rendering was verified visually
  in the window and functionally via the backend's sent-log.
