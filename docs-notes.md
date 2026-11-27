# GlanceGram — Even Hub docs notes

Everything below was read from the official Even Realities documentation
(hub.evenrealities.com) and the official npm SDK typings
(`@evenrealities/even_hub_sdk@0.0.16`, `dist/index.d.ts`) on 27 Nov 2026.
Only what is written there is used — no guessed APIs.

## Sources

- Hackathon page: https://dorahacks.io/hackathon/even-realities/detail
  (build = web app HTML/CSS/JS/TS in a WebView inside the Even Realities App,
  talking to G2 over Bluetooth through the Even Hub SDK; display monochrome
  green 576×288 per eye; no access to other apps' notifications — talk to the
  service directly through its API; external calls must be whitelisted in
  `app.json` and pass CORS; route API calls through your own server, never
  ship API keys inside the app; bring your own speech-to-text; Google sign-in
  does not work inside the WebView — use a pairing code / separate login page.)
- Packaging & Deployment: https://hub.evenrealities.com/docs/ship/packaging
- Your First App: https://hub.evenrealities.com/docs/get-started/quickstart/first-app
- Device APIs: https://hub.evenrealities.com/docs/build/device-apis
- SDK typings: `@evenrealities/even_hub_sdk@0.0.16` (`minAppVersion` 2.2.10)

## Tooling (per hackathon page + docs)

```
npm install -g @evenrealities/evenhub-cli
npm install -g @evenrealities/evenhub-simulator
npm install @evenrealities/even_hub_sdk   # in the app project
evenhub init                              # generates app.json
evenhub pack app.json dist -o myapp.ehpk  # after `npm run build`
```

## app.json manifest (packaging doc, field reference)

| Field | Rule |
|---|---|
| `package_id` | Reverse-domain, ≥2 segments, each segment starts with a lowercase letter, lowercase letters/digits only, **no hyphens** |
| `edition` | Must be `"202601"` |
| `name` | ≤ 20 characters |
| `version` | Semver `x.y.z` |
| `min_app_version` | Optional — derived at pack time from the SDK and stamped into the .ehpk (SDK 0.0.16 → floor 2.2.10) |
| `min_sdk_version` | Required — match installed SDK (`"0.0.16"`) |
| `entrypoint` | File that must exist inside the build folder, e.g. `"index.html"` |
| `permissions` | **Array of objects** `{name, desc, whitelist?}` — not a map. Names: `network`, `location`, `g2-microphone`, `phone-microphone`, `album`, `camera`. `whitelist` only for `network`. Declare only what you use. |
| `supported_languages` | From: `en de fr es it zh ja ko` |

Packing notes: never bundle secrets/API keys into the `.ehpk` (anyone can
extract a published build) — keys live behind your own server. Pack command:
`evenhub pack app.json dist -o <name>.ehpk`; pass `--sdk-ver <version>`
matching the installed SDK for a reproducible `min_app_version` floor.

## SDK programming model (quickstart + typings)

- `const bridge = await waitForEvenAppBridge()` — the bridge talks to the
  host app through `window.flutter_inappwebview`; outside the Even App /
  simulator there is no bridge (GlanceGram's browser preview exists for
  exactly this reason).
- First page: `bridge.createStartUpPageContainer(new CreateStartUpPageContainer({ containerTotalNum, textObject, listObject, imageObject }))`.
  Later pages: `bridge.rebuildPageContainer(new RebuildPageContainer({ ...same shape... }))`.
  Constraints: `containerTotalNum` 1–12, text objects ≤ 8, image objects ≤ 4.
- Text updates without a rebuild: `bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID, containerName, content }))`.
- Containers: `TextContainerProperty` (xPosition, yPosition, width, height,
  borderWidth, borderColor, paddingLength, containerID, containerName,
  content, isEventCapture) and `ListContainerProperty` with
  `itemContainer: ListItemContainerProperty { itemCount, itemWidth,
  isItemSelectBorderEn, itemName[] }`. Canvas is 576×288.
- Input: one subscription, `bridge.onEvenHubEvent((event) => …)`; the event
  carries exactly one of `listEvent` / `textEvent` / `sysEvent` /
  `audioEvent`. Routing depends on which container has `isEventCapture: 1`
  (list capture → `listEvent`, text capture → `textEvent`). Only one
  container per page captures events.
- `OsEventTypeList`: CLICK_EVENT 0, SCROLL_TOP_EVENT 1, SCROLL_BOTTOM_EVENT 2,
  DOUBLE_CLICK_EVENT 3, FOREGROUND_ENTER_EVENT 4, FOREGROUND_EXIT_EVENT 5,
  ABNORMAL_EXIT_EVENT 6, SYSTEM_EXIT_EVENT 7, LONG_PRESS_EVENT 9,
  LONG_PRESS_RELEASE_EVENT 10. **SDK quirk (documented in the quickstart):
  CLICK_EVENT (0) is often normalized to `undefined` — treat
  `eventType === undefined` as a click.**
- List events carry `currentSelectItemIndex` and `currentSelectItemName`.
  List scrolling itself is native (the firmware tracks selection); only
  boundary scroll events reach the app.
- Exit: `bridge.shutDownPageContainer(1)` shows the system exit-confirmation
  dialog and is **required on the root page** (double-click on root →
  `shutDownPageContainer(1)`; silent exit mode 0 is rejected in QA).
- R1 ring input (tap / double-tap / slide) arrives on the same event stream
  as glasses touchpad input — one handler serves both, which is why
  GlanceGram's "one tap" works with a temple tap or the ring.
- Local storage on device: `bridge.setLocalStorage` / `getLocalStorage`.

## Design consequences for GlanceGram

- One screen = one page of containers: a small header text container +
  either a list container (digest) or a full-screen text container
  (detail / confirm / sent). Navigation = `rebuildPageContainer`.
- Digest lines must fit the list widget: short single lines
  (`Sender: gist`), newest first, plus a final "Refresh" row.
- No push notifications to the glasses (one app on screen at a time, no
  access to other apps' notifications) → the app fetches the digest from
  our own backend when opened / on foreground-enter / on manual refresh.
- All Telegram traffic goes through our backend (Bot API token never enters
  the app bundle); the backend origin must be listed in the `network`
  permission whitelist in `app.json`.
- Voice replies would need our own speech-to-text (SDK gives raw mic audio);
  GlanceGram v1 ships tap-only and lists STT as future work — the one-tap
  AI-draft approval is the "write" action.
