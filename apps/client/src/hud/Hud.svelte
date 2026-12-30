<script lang="ts">
  import { pageRect } from './pageRect.ts';
  import { t, tf } from '../i18n/index.ts';
  import type { OrderController } from '../match/orderController.ts';
  import { droppedToastKey, refusalLine, refusalToast } from '../match/rejects.ts';
  import { NO_ANCHORS, type MapAnchors } from '../render/anchors.ts';
  import type { Insets } from '../render/camera.ts';
  import { settings } from '../app/settingsState.svelte.ts';
  import type { HudChrome } from './chrome.svelte.ts';
  import type { DevControls } from './devControls.ts';
  import AlertStack from './AlertStack.svelte';
  import CityRadial from './CityRadial.svelte';
  import DevPanel from './DevPanel.svelte';
  import EdgeSigns from './EdgeSigns.svelte';
  import ExitDialog from './ExitDialog.svelte';
  import GroupRadial from './GroupRadial.svelte';
  import MatchSettings from './MatchSettings.svelte';
  import type { HudState } from './hudState.svelte.ts';
  import RadialMenu from './RadialMenu.svelte';
  import SelectionCard from './SelectionCard.svelte';
  import SplitMenu from './SplitMenu.svelte';
  import StackRadial from './StackRadial.svelte';
  import StartBanner from './StartBanner.svelte';
  import ToastStack from './ToastStack.svelte';
  import GroupTip from './GroupTip.svelte';
  import SignTip from './SignTip.svelte';
  import TerrainBanner from './TerrainBanner.svelte';
  import SplitTip from './SplitTip.svelte';
  import StatusBar from '../app/StatusBar.svelte';
  import StatusButton from '../app/StatusButton.svelte';
  import TopBar from './TopBar.svelte';
  import { FULL_GATE, type Gate } from '../tutorial/gate.ts';

  interface Props {
    rendererFailed: boolean;
    /** Reloads the page: offered next to the failed-renderer notice. */
    onreload?: (() => void) | undefined;
    /** The dev screen's pickers and frame rate; absent in a real match. */
    dev?: DevControls | undefined;
    /** The HUD numbers; replaced once per snapshot. */
    hud: HudState;
    /** Ordering with the mouse and keys; its selection is the HUD's. */
    orders: OrderController;
    /** Which overlay is open (help, exit dialog). */
    chrome: HudChrome;
    /** Where cities and groups are on screen: the radial menus of a city and a group sit on them. */
    anchors?: MapAnchors;
    /** The pause of a private match; without it (none left, or a rated match) the button is not shown. */
    onpause?: () => void;
    /** The match is paused (DEC-05): the clock shows it. */
    paused?: boolean;
    /** The part of the screen the HUD covers, reported whenever it changes (for "fit map"). */
    oninsets?: (insets: Insets) => void;
    /**
     * A tutorial chapter (#806): the pieces its beat shows (a hidden one is not drawn: the top-bar
     * pieces, the warnings at the top, the notices). A normal match shows everything.
     */
    gate?: Gate;
    /** A tutorial chapter: its kicker, for the exit dialog ("Leave the chapter?"); no start banner. */
    chapter?: string | null;
  }

  let {
    rendererFailed,
    onreload,
    dev,
    hud,
    orders,
    chrome,
    anchors = NO_ANCHORS,
    onpause,
    paused = false,
    oninsets,
    gate = FULL_GATE,
    chapter = null,
  }: Props = $props();

  let root: HTMLElement | undefined = $state();
  let top: HTMLElement | undefined = $state();
  let reported: Insets | null = null;
  // The height of the top bar: the signs at the screen edge keep below it.
  let topInset = $state(48);

  const data = $derived(hud.current);
  // A sign of the map is under the pointer: its line stands alone, the charge tag gives way.
  let onSign = $state(false);
  // What is selected, as a plain attribute (end-to-end tests wait for it).
  const selection = $derived(
    data?.group != null
      ? `group:${data.group.id}`
      : data?.node != null
        ? `node:${String(data.node.id)}`
        : 'none',
  );
  const mergeable = $derived(data === null ? 0 : orders.mergeCandidates().length);
  // A toast or an alert strip with a place takes the camera there on a click (#1004, item 14);
  // without a camera to move (a test without a canvas) they stay plain.
  const showPlace = $derived(
    orders.canShowPlace
      ? (node: number) => {
          orders.showPlace(node);
        }
      : undefined,
  );

  // "Fit map" keeps the map out of the top bar: measure it, its height depends on the zoom of the
  // page and the window.
  function measure(): void {
    if (root === undefined || top === undefined) {
      return;
    }
    const frame = root.getBoundingClientRect();
    const insets: Insets = {
      left: 0,
      top: Math.ceil(pageRect(top).bottom - frame.top),
      right: 0,
      bottom: 0,
      scale: settings.matchScale,
    };
    if (reported?.top !== insets.top || reported.scale !== insets.scale) {
      reported = insets;
      topInset = insets.top;
      oninsets?.(insets);
    }
  }

  $effect(() => {
    measure();
    if (typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const observer = new ResizeObserver(measure);
    for (const element of [root, top]) {
      if (element !== undefined) {
        observer.observe(element);
      }
    }
    return () => {
      observer.disconnect();
    };
  });

  // The answers to commands (#765): a split the server made (B4) and a group order that went
  // without some groups (B3) are toasts. A refused or lost command is not: the map answers it, the
  // console keeps a line, and only a code this client does not know is told (B5).
  $effect(() => {
    return orders.ui.onFeedback((feedback) => {
      if (feedback.kind === 'accepted') return;
      if (feedback.kind === 'split') {
        // DEC-48, item B4 (#913): the server split a group too big for the road; its part went.
        hud.toasts.push({
          tone: 'neutral',
          icon: 'info',
          text: tf('orders.split', { units: feedback.units, of: feedback.of }),
        });
        return;
      }
      if (feedback.kind === 'dropped') {
        // DEC-48, item B3: the groups a group order went without, by their code.
        const planned = feedback.cmd.type === 'group_move' && feedback.cmd.planned;
        hud.toasts.push({
          tone: 'warn',
          icon: 'alert',
          text: tf(droppedToastKey(feedback.code, feedback.count, planned), {
            count: feedback.count,
          }),
        });
        return;
      }
      const line = refusalLine(feedback);
      if (line !== null) console.warn(line);
      const toast = refusalToast(feedback);
      if (toast !== null) hud.toasts.push({ tone: 'warn', icon: 'alert', text: t(toast) });
    });
  });
</script>

<!-- The overlay lets pointer events through to the canvas; only panels catch them. -->
<div class="hud" bind:this={root} data-selection={selection}>
  <div class="top" bind:this={top}>
    <!-- Between a reset and the next snapshot (a reconnect) the bar keeps its last numbers, dimmed. -->
    <TopBar
      data={data ?? hud.held}
      stale={data === null && hud.held !== null}
      {orders}
      {chrome}
      {onpause}
      {paused}
      {anchors}
      names={hud.nodeName}
      {gate}
    />
  </div>
  {#if dev !== undefined}
    <DevPanel {dev} />
  {/if}
  {#if gate.has('alerts')}
    <EdgeSigns
      threats={hud.cityThreats}
      {anchors}
      top={topInset}
      names={hud.nodeName}
      alarm={() => hud.alerts.capital !== null}
      onshow={showPlace}
    />
    <div class="alerts" data-coach="alerts">
      <AlertStack alerts={hud.alerts} names={hud.nodeName} onshow={showPlace} />
    </div>
  {/if}
  {#if gate.has('notices')}
    <ToastStack toasts={hud.toasts} names={hud.nodeName} onshow={showPlace} />
  {/if}
  <!-- A chapter has no start banner: its first card takes its place (#806). -->
  {#if chapter === null}
    <StartBanner visible={hud.banner} />
  {/if}
  <RadialMenu {orders} stance={data?.stance ?? null} />
  <SplitMenu {orders} {anchors} names={hud.nodeName} />
  <CityRadial
    {orders}
    {anchors}
    names={hud.nodeName}
    queue={data?.node?.recruitQueue ?? null}
    city={data?.node ?? null}
  />
  <GroupRadial
    {orders}
    {anchors}
    group={data?.group ?? null}
    place={data?.node ?? null}
    {mergeable}
  />
  <SelectionCard {orders} groups={data?.groups ?? []} />
  <StackRadial {orders} {anchors} names={hud.nodeName} />
  <GroupTip group={onSign ? null : (data?.hovered ?? null)} {anchors} />
  <SignTip
    {anchors}
    onsign={(on: boolean) => {
      onSign = on;
    }}
  />
  <TerrainBanner {orders} />
  <SplitTip {orders} />
  <MatchSettings
    open={chrome.settingsOpen}
    groupOrder={hud.context.rules.group_order !== null}
    rallyPoint={hud.context.rules.recruit.rally_point}
    onclose={() => {
      chrome.settingsOpen = false;
    }}
  />
  <ExitDialog
    {chapter}
    open={chrome.exitOpen}
    onforfeit={() => {
      chrome.exitOpen = false;
      orders.forfeit();
    }}
    onstay={() => {
      chrome.exitOpen = false;
    }}
  />
  {#if rendererFailed}
    <div class="renderer">
      <StatusBar tone="alert" icon="alert" title={t('error.renderer')} role="alert">
        {#snippet actions()}
          {#if onreload !== undefined}
            <StatusButton primary onclick={onreload}>{t('match.reload')}</StatusButton>
          {/if}
        {/snippet}
      </StatusBar>
    </div>
  {/if}
</div>

<style>
  .hud {
    position: absolute;
    inset: 0;
    pointer-events: none;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
  }

  /* The interface scale of a match (ui-style 67): what is bound to no point of the map takes it. */
  .top {
    align-self: stretch;
    zoom: var(--match-scale, 1);
  }

  /* The warnings of the top keep their own place; the wrapper only names them for the coach. */
  .alerts {
    display: contents;
  }

  /* Bottom centre like the match status bar, which stands above it when both show. */
  .renderer {
    position: absolute;
    zoom: var(--match-scale, 1);
    left: 50%;
    bottom: 16px;
    transform: translateX(-50%);
    z-index: 10;
    display: flex;
    justify-content: center;
    width: max-content;
    max-width: calc(100% - 32px);
  }
</style>
