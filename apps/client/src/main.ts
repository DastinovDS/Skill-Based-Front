// PixiJS is not imported here: the match, the replay and the dev scenes load it lazily, and
// `render/boot.ts` sets it up for the CSP before any renderer starts (ARC-C05, #482).
import { mount, unmount } from 'svelte';
import RootApp from './app/RootApp.svelte';
import LegalPage from './legal/LegalPage.svelte';
import LegalFooter from './legal/LegalFooter.svelte';
import PhoneNotice from './app/PhoneNotice.svelte';
import { needsPhoneNotice, passPhoneNotice } from './app/phoneNotice.ts';
import { MENU_MAP } from './app/menuMap.ts';
import { loadGuest } from './api/guestStore.ts';
import { Api } from './api/http.ts';
import { installErrorLog } from './errorLog.ts';
import { diagnostics, installDiagnostics } from './diagnostics.ts';
// The display settings of the viewer (#871): the scale and the motion choice go on the root
// before the first screen mounts.
import './app/settingsState.svelte.ts';
import { sound } from './audio/soundState.svelte.ts';
import './app.css';

// What nothing else catches (an uncaught error, an unhandled rejection) is logged, without tokens.
installErrorLog(window);
// The first click or key of the page lets Safari play sound later (#71).
sound.listen(document);

const target = document.getElementById('app');
if (target === null) {
  throw new Error('#app element is missing in index.html');
}

// `/?replay=<match id>` opens the replay viewer (CLI-10); `?replay=dev` plays the bundled sample in
// a dev build. In a dev build `?scene=<id>` and `?dev` open the dev screen (a bundled map with
// protocol fixtures, the Playwright reference screenshots use it). Everything else is the
// application with its screens (CLI-09); an invite link is `/?m=<code>`.
const params = new URLSearchParams(window.location.search);
const replayId = params.get('replay');
const devScreen = import.meta.env.DEV && (params.has('scene') || params.has('dev'));
// `?menu=<id>`: a screen before a match with fixed data (dev build, `mise run shots`, #471).
const devMenus = import.meta.env.DEV && params.has('menu');

// The console errors and warnings, stalls and snapshot gaps go to the server log too (#810); not
// from the dev screens, whose fixtures warn on purpose.
if (!devScreen && !devMenus) installDiagnostics(diagnostics, window);

// `/impressum` and `/privacy` are the static legal pages (LEG-01); Caddy serves index.html for them.
const legalPage =
  window.location.pathname === '/impressum'
    ? 'impressum'
    : window.location.pathname === '/privacy'
      ? 'privacy'
      : null;

// Every screen of the game carries the links to the legal pages (the pages themselves do not).
if (legalPage === null && !devScreen) {
  mount(LegalFooter, { target: document.body });
}

// The dev screen is imported only in a dev build: its modules read protocol fixtures from
// `packages/protocol/fixtures`, which the production image build does not copy, so a static
// import would throw at load time and leave the production page blank (QA-01, #68).
async function start(target: HTMLElement) {
  if (legalPage !== null) return mount(LegalPage, { target, props: { page: legalPage } });
  if (replayId !== null) {
    // A direct link has no screen to go back to: "Back" opens the start page. The saved guest
    // opens the replay of their own private or bot match (those are for the players only).
    const guest = loadGuest(() => window.localStorage);
    const token = guest?.token ?? null;
    const onback = () => {
      window.location.assign('/');
    };
    const { default: ReplayScreen } = await import('./replay/ReplayScreen.svelte');
    return mount(ReplayScreen, {
      target,
      props: { api: new Api(), matchId: replayId, token, nick: guest?.nick ?? null, onback },
    });
  }
  if (devMenus) {
    const { default: DevMenus } = await import('./dev/DevMenus.svelte');
    return mount(DevMenus, { target });
  }
  if (import.meta.env.DEV && devScreen) {
    const { default: DevScreen } = await import('./dev/DevScreen.svelte');
    return mount(DevScreen, { target });
  }
  return mount(RootApp, { target });
}

// On a phone a notice stands before everything but the legal pages, and nothing runs behind it: an
// invite link stays in the address until the notice is passed (owner, 2026-12-30).
const storage = () => window.localStorage;
if (!devScreen && !devMenus && legalPage === null && needsPhoneNotice(window, storage)) {
  const notice = mount(PhoneNotice, {
    target,
    props: {
      map: MENU_MAP,
      onpass: () => {
        passPhoneNotice(storage);
        void unmount(notice);
        void start(target);
      },
    },
  });
} else {
  await start(target);
}
