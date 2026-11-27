# GlanceGram

**Your Telegram, at a glance.** GlanceGram puts a one-screen digest of your
Telegram groups and channels on Even Realities G2 smart glasses — sender +
gist, a few words per line — and lets you answer with **one tap**: the app
shows a short AI-drafted reply, you tap once (temple or R1 ring), and the
reply is sent into the chat for real.

Built for the **Heads Up: Even Realities Hackathon** (DoraHacks) —
Track 1 · Messaging & News, also entering the **Best Telegram Integration**
special prize.

![status](https://img.shields.io/badge/hackathon-build%20week-green)

## Why

Reading a message on G2 takes a glance. *Answering* one normally means
taking out your phone. GlanceGram closes that loop with the pattern the G2
is best at — **read and write**: read the digest at a glance, approve a
drafted reply with a single tap. No phone, no dictation, no menus.

## How it works

```
Telegram group/channel
        │  (bot is a member)
        ▼
┌──────────────────┐   GET /api/digest    ┌────────────────────┐
│ GlanceGram       │ ───────────────────▶ │ Even G2 app        │
│ backend (Node)   │                      │ (Even Hub SDK)     │
│  · Bot API hook  │ ◀─────────────────── │  digest → detail → │
│  · digest store  │   POST /api/reply    │  draft → ONE TAP   │
│  · draft engine  │                      └────────────────────┘
└──────────────────┘        ▲
        │ sendMessage       │ runs in the Even Realities App WebView,
        ▼                   │ renders via native G2 containers
   reply lands in chat
```

- **Backend** (`backend/`, Node ≥ 18, zero dependencies) receives Bot API
  updates (webhook, or long-polling with `POLL=1`), stores messages per
  chat, serves the digest, generates reply drafts, and sends approved
  replies via `sendMessage` (threaded to the original message).
- **Draft engine** works with **no paid AI key**: a rule-based drafter
  (questions, scheduling, thanks, urgency, approvals — Indonesian +
  English) is built in. If `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL`
  are set, drafts are upgraded through any OpenAI-compatible endpoint,
  with the rules as automatic fallback. Keys live only on the server —
  never in the app bundle (per Even Hub packaging rules).
- **G2 app** (`app/`) is a standard Even Hub app (Vite-style project,
  `@evenrealities/even_hub_sdk`). All UI decisions live in
  `app/src/logic.js` — a small, SDK-free state machine — so the exact same
  brain drives the glasses UI, the browser preview, and the Node tests.
  Screens: **digest** (native list, questions pinned first and marked
  `>`), **detail**, **confirm** (explicit `TAP: SEND NOW`), **sent**.
  Double-tap goes back; double-tap on the root shows the system exit
  dialog, as Even Hub requires.

## Quick start

### 1. Create the bot (2 minutes, your Telegram account)

1. Talk to [@BotFather](https://t.me/BotFather) → `/newbot` → copy the token.
2. Create (or pick) a Telegram **group** and add the bot as a member.
   For groups, also disable the bot's *Group Privacy* in BotFather
   (`/setprivacy` → Disable) or promote it to admin, so it can read
   messages. (Bots only see messages sent *after* they join.)

### 2. Run the backend

```bash
cd backend
cp .env.example .env   # paste BOT_TOKEN into .env
npm start              # http://localhost:8787
```

No public server handy? Run with long-polling instead of a webhook —
set `POLL=1` in `.env` (the backend pulls updates itself; works behind
NAT and through tunnels). For a public webhook deployment, expose the
port over HTTPS and call Telegram `setWebhook` for
`https://<your-host>/webhook` (set `WEBHOOK_SECRET` and pass the same
value as `secret_token`).

No bot yet? Run fully simulated: leave `BOT_TOKEN` empty — sends are
recorded instead of delivered, and you can inject realistic Bot API
updates from `backend/fixtures/updates.json` via `POST /dev/inject`.

#### Token-free mode: via the Muse connector (what the live demo uses)

The live demo backend never holds the bot token — there is no token in
its env, its files, or this repo. With `TG_VIA_CONNECTOR=1`, every Bot
API call is routed through the `custom.telegram-bot` connector helper
(`tg.py`); the token lives in Muse's Secure Vault and is swapped in
only on egress to `api.telegram.org`.

```
G2 app ──> GlanceGram backend (this repo, :8787)
              │  getUpdates / sendMessage
              ▼  child process, JSON args (no shell, no credential)
           tg.py  (connector helper — holds only an hsurr: surrogate)
              │  HTTPS, real credential swapped in by the runtime
              ▼
           api.telegram.org ──> @glancegram_bot
```

Run it (long-polling; live data kept in `data-live/` so the simulated
fixtures stay untouched):

```bash
cd backend
TG_VIA_CONNECTOR=1 POLL=1 DATA_DIR=./data-live node src/server.mjs
# -> backend on http://localhost:8787 (simulate=false, poll=true, transport=connector)
```

Notes: only one poller may call `getUpdates` at a time (Telegram
confirms updates by offset, so a second poller would race the first).
`SIMULATE_TELEGRAM=1` still forces full simulation. The helper path
defaults to `~/workspace/custom-connectors/custom.telegram-bot/bin/tg.py`
and can be overridden with `TG_HELPER`.

### 3. Open the app

**On the glasses / simulator** (official tooling):

```bash
npm install -g @evenrealities/evenhub-cli @evenrealities/evenhub-simulator
cd app && npm install
npm run typecheck   # main.ts against the installed SDK typings
npm run build       # Vite -> dist/
evenhub pack app.json dist --sdk-ver 0.0.16 -o glancegram.ehpk
# run the built app in the simulator (it loads the app from a URL):
npm run build && npx vite preview --port 4173
evenhub-simulator http://localhost:4173 --automation-port 9898
```

Point the app at your backend with `?backend=https://<your-host>` (or the
in-app default `http://localhost:8787` for local development) and add that
origin to the `network` whitelist in `app/app.json`.

**In a plain browser** (no simulator needed — a clickable 576×288 mock
running the same UI logic):

```bash
cd app && npm run preview     # http://localhost:5173/preview/
```

## Tests

```bash
cd backend && npm test   # 17 checks: inject → digest → draft → simulated send
cd app && npm test       # 16 checks: full glasses flow against the real backend
```

Both suites run entirely locally with simulated Telegram traffic shaped
like real Bot API payloads (`backend/fixtures/updates.json`).

## What existed before the hackathon

**Nothing.** GlanceGram was designed and built entirely during the
hackathon build week (from 23 Nov 2026). The app project was scaffolded
by hand following Even Realities' official *Your First App* guide and the
`@evenrealities/even_hub_sdk` typings — no third-party template code was
copied. Telegram Bot API and the Even Hub SDK are the only external APIs.

## Honest build status

- Backend + UI brain: **done and end-to-end tested** (see above).
- Browser preview at exactly 576×288: **done** (a DOM mock of the display,
  not the Even Hub simulator).
- The SDK adapter (`app/src/main.ts`): **typechecks clean** against the
  installed SDK 0.0.16 typings (`npm run typecheck`) — no adapter changes
  were needed.
- Packaging: **done** — Vite production build → `evenhub pack` produced
  `glancegram.ehpk` (35,367 bytes; packer-stamped `min_app_version`
  2.2.10, the SDK 0.0.16 floor). The `.ehpk` is an opaque `EHPK`
  container (not a zip), so its contents are verified by the packer
  itself rather than by unzipping.
- Official simulator: **run end-to-end** on 27 Nov 2026 — the full
  digest → detail → confirm → one-tap-send flow was driven through the
  simulator's automation API against the local backend in simulation
  mode, and both sends were recorded by the backend as threaded
  replies. Screenshots + two headless-simulator quirks are documented
  in `docs/simulator/RUN-NOTES.md`. Not yet done: sideloading to real
  G2 hardware (none available). See `docs-notes.md` for the doc trail.
- Live bot: **connected** on 27 Nov 2026 — the backend polls the real
  `@glancegram_bot` through the Muse connector (token in the Secure
  Vault, never on this machine; see "Token-free mode" above) and serves
  its digest on `:8787` with `transport=connector`. Still to do: the
  live end-to-end demo recording with real group messages.

## Feature requests for the APIs we used

(Per the hackathon submission format — up to 5, for the teams behind the
integrated services.)

1. **Telegram Bot API — chat history for bots.** A digest bot that restarts
   misses everything said while it was down; a bounded `getChatHistory`
   (e.g. last N messages after join, with user consent) would make
   digest/notification bots far more reliable.
2. **Telegram Bot API — a "digest" permission scope.** Group Privacy is
   all-or-nothing; a scoped permission ("this bot may read messages to
   build you a digest") would be clearer for users than disabling privacy
   or granting admin.
3. **Telegram Bot API — per-chat unread/read state for bots**, so glance
   apps can show what is actually new instead of re-deriving it.
4. **Even Hub — two-line list items.** Digest rows want "sender" and "gist"
   on separate visual lines; single-line 64-char rows force truncation.
5. **Even Hub — built-in speech-to-text or TTS.** Voice replies currently
   require shipping raw audio to our own server; an on-device STT API
   would unlock hands-free replies for every messaging app on G2.

## Privacy & safety

- The bot only sees chats it is added to, and only messages sent after it
  joined. It never holds user funds and never sends anything without the
  explicit one-tap approval on the confirm screen.
- The bot token and any LLM key live only in the backend's environment —
  never in the app bundle, never in this repository.

## License

MIT — see [LICENSE](LICENSE).
