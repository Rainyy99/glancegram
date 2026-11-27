/**
 * GlanceGram — Even G2 app (Even Hub SDK adapter).
 *
 * All UI decisions live in src/logic.js (SDK-free, unit-tested). This file
 * only translates between the Even Hub bridge and that brain:
 *   brain page  -> G2 containers (header text + list OR full-screen text)
 *   G2 events   -> brain actions (select / tap / doubleTap)
 *
 * Follows the official quickstart patterns:
 *  - waitForEvenAppBridge()
 *  - createStartUpPageContainer for the first page, rebuildPageContainer after
 *  - exactly one container with isEventCapture: 1 per page
 *  - CLICK_EVENT (0) is often normalized to undefined by the SDK -> treat
 *    undefined as a click
 *  - double-click on the root page -> shutDownPageContainer(1) (required)
 */

import {
  waitForEvenAppBridge,
  TextContainerProperty,
  ListContainerProperty,
  ListItemContainerProperty,
  CreateStartUpPageContainer,
  RebuildPageContainer,
  OsEventTypeList,
} from '@evenrealities/even_hub_sdk';

// Plain-JS modules shared with the browser preview.
// @ts-ignore
import { createGlanceUI } from './logic.js';
// @ts-ignore
import { createApi, resolveBackendBase } from './api.js';

const HEADER_ID = 2;
const MAIN_ID = 1;

const bridge = await waitForEvenAppBridge();
const api = createApi(resolveBackendBase());

let started = false;
let lastActionAt = 0;

function headerContainer(title: string) {
  return new TextContainerProperty({
    xPosition: 0,
    yPosition: 0,
    width: 576,
    height: 40,
    borderWidth: 0,
    borderColor: 5,
    paddingLength: 6,
    containerID: HEADER_ID,
    containerName: 'header',
    content: title,
    isEventCapture: 0,
  });
}

function renderPage(page: any) {
  const header = headerContainer(page.title);
  let payload: Record<string, any>;

  if (page.kind === 'list') {
    const list = new ListContainerProperty({
      xPosition: 0,
      yPosition: 44,
      width: 576,
      height: 244,
      borderWidth: 2,
      borderColor: 5,
      paddingLength: 6,
      containerID: MAIN_ID,
      containerName: 'main',
      itemContainer: new ListItemContainerProperty({
        itemCount: page.items.length,
        itemWidth: 0,
        isItemSelectBorderEn: 1,
        itemName: page.items.map((i: any) => i.label),
      }),
      isEventCapture: 1,
    });
    payload = { containerTotalNum: 2, textObject: [header], listObject: [list] };
  } else {
    const text = new TextContainerProperty({
      xPosition: 0,
      yPosition: 44,
      width: 576,
      height: 244,
      borderWidth: 2,
      borderColor: 5,
      paddingLength: 6,
      containerID: MAIN_ID,
      containerName: 'main',
      content: page.lines.join('\n'),
      isEventCapture: 1,
    });
    payload = { containerTotalNum: 2, textObject: [header, text] };
  }

  if (!started) {
    started = true;
    void bridge.createStartUpPageContainer(new CreateStartUpPageContainer(payload));
  } else {
    void bridge.rebuildPageContainer(new RebuildPageContainer(payload));
  }
}

const ui = createGlanceUI({
  fetchDigest: api.fetchDigest,
  sendReply: api.sendReply,
  render: renderPage,
});

bridge.onEvenHubEvent((event) => {
  const anyEvent: any = event.listEvent ?? event.textEvent ?? event.sysEvent;
  if (!anyEvent) return;
  const type = anyEvent.eventType;

  if (type === OsEventTypeList.FOREGROUND_ENTER_EVENT) {
    void ui.refresh();
    return;
  }

  // Debounce duplicate firings of the same gesture.
  const now = Date.now();
  if (now - lastActionAt < 200) return;

  const isClick = type === OsEventTypeList.CLICK_EVENT || type === undefined;
  if (isClick) {
    lastActionAt = now;
    if (event.listEvent && typeof event.listEvent.currentSelectItemIndex === 'number') {
      ui.select(event.listEvent.currentSelectItemIndex);
    } else {
      ui.tap();
    }
    return;
  }

  if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) {
    lastActionAt = now;
    if (ui.doubleTap() === 'exit') {
      // Required on the root page: show the system exit-confirmation dialog.
      void bridge.shutDownPageContainer(1);
    }
  }
  // SCROLL_TOP / SCROLL_BOTTOM on the list are handled natively by the
  // firmware (it tracks the selection); nothing to do here.
});

void ui.start();
