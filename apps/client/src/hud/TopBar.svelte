<script lang="ts">
  import { untrack } from 'svelte';
  import { settings } from '../app/settingsState.svelte.ts';
  import { sound } from '../audio/soundState.svelte.ts';
  import HelmetIcon from '../units/HelmetIcon.svelte';
  import { getLocale, t, tf } from '../i18n/index.ts';
  import { keyBindings } from '../app/keyBindingsState.svelte.ts';
  import type { OrderController } from '../match/orderController.ts';
  import type { HudChrome } from './chrome.svelte.ts';
  import CpGauge from './CpGauge.svelte';
  import { formatCentis } from './format.ts';
  import type { HudData } from './hudData.ts';
  import { LAST_MINUTE_S } from './hudState.svelte.ts';
  import Icon from './Icon.svelte';
  import MatchClock from './MatchClock.svelte';
  import type { IconName } from './icons.ts';
  import type { NodeNamer } from './nodeName.ts';
  import { NO_ANCHORS, type MapAnchors } from '../render/anchors.ts';
  import { reducedMotion } from '../render/motion.ts';
  import RollNum from './RollNum.svelte';
  import { atCap, railTicks, steppedShare, vpShare } from './topBar.ts';
  import BarGlyph from '../theme/BarGlyph.svelte';
  import CpMark from '../theme/CpMark.svelte';
  import { FULL_GATE, type Gate } from '../tutorial/gate.ts';

  interface Props {
    data: HudData | null;
    /** Opens the stance menu and the other overlays. */
    orders: OrderController;
    chrome: HudChrome;
    /** The pause of a private match; without it (none left, or a rated match) the button is not shown. */
    onpause?: () => void;
    /** The match is paused (DEC-05): the clock's cartouche is ruled dashed, its serifs hollow. */
    paused?: boolean;
    /** Where the cities are on screen: a paid rally walk flies its CP mark from its city (#930). */
    anchors?: MapAnchors;
    /** The name of a place by its id (the accessible name of a walk the CP do not pay). */
    names?: NodeNamer;
    /**
     * A tutorial chapter (#806): the pieces shown; a hidden one is not drawn (the CP gauge, the
     * factory counter, the stance chip, the VP rail, the clock). A normal match shows everything.
     */
    gate?: Gate;
    /**
     * The numbers are the last ones before a reconnect (#1069): the bar dims, and the stance chip
     * and the CP gauge take no click until the next snapshot.
     */
    stale?: boolean;
  }

  let {
    data,
    orders,
    chrome,
    onpause,
    paused = false,
    anchors = NO_ANCHORS,
    names = (node: number) => String(node),
    gate = FULL_GATE,
    stale = false,
  }: Props = $props();

  // A tutorial beat that shows the stance chip but allows no stance (#806): the chip is locked.
  const chipLocked = $derived(orders.locks !== null && orders.stanceChipLocked);

  const STANCE_ICONS: Record<'economy' | 'balance' | 'war', IconName> = {
    economy: 'economy',
    balance: 'balance',
    war: 'war',
  };

  const locale = $derived(getLocale());
  // The room of the bar in its own px (the window over the interface scale). Scaled up (ui-style
  // 67), or in a desktop window under 1200 px, the gauge and the tug give way (`.tight`).
  let windowWidth = $state(window.innerWidth);
  const tight = $derived(
    settings.matchScale > 1 || (windowWidth > 900 && windowWidth / settings.matchScale < 1200),
  );
  const full = $derived(data !== null && atCap(data.cp.value, data.cp.cap));
  const share = $derived(data === null ? 50 : vpShare(data.vp.mine, data.vp.enemy));
  const lastMinute = $derived(data !== null && data.secondsLeft <= LAST_MINUTE_S);
  // The CP do not pay for the move a click would give, or a move was just refused for its CP (#762).
  const short = $derived(orders.ui.current.cpShort);
  const price = $derived(orders.ui.current.cpPrice);
  const factories = $derived(data?.factories ?? null);
  const factoriesFull = $derived(factories !== null && factories.count >= factories.max);
  const next = $derived(data?.stanceProgress ?? null);

  // #1067, ui-style 80 (D "Supply rail" under the stance chip): the way to the capital's next
  // charge, the moment it is made, and another factory's charge lifting off the factory counter.
  const supply = $derived(data?.supply ?? null);
  const supplyShare = $derived(
    supply === null
      ? 0
      : reducedMotion()
        ? steppedShare(supply.share, supply.periodSeconds)
        : supply.share,
  );
  /** A charge made within the last two seconds of the snapshot plays its moment once (by `seq`). */
  const recent = (made: { readonly tick: number } | null): boolean =>
    data !== null && made !== null && data.tick - made.tick <= 2 * (data.vpNext.tickHz || 10);
  const capitalMade = $derived(recent(supply?.capital ?? null) ? (supply?.capital ?? null) : null);
  const factoryMade = $derived(recent(supply?.factory ?? null) ? (supply?.factory ?? null) : null);
  const stanceTip = $derived(
    data === null || next === null
      ? undefined
      : tf(orders.factoriesFollow ? 'bar.nextTipAll' : 'bar.nextTip', {
          amount: formatCentis(data.cp.quantum, locale),
          cp: next.cp.seconds,
          capital: next.capital.seconds,
        }),
  );

  // #930, W10: the walks to rally points the CP will pay (the accessible name of the gauge).
  const rally = $derived(data?.rally ?? null);
  const firstDue = $derived(rally?.dues[0] ?? null);
  const cpLabel = $derived.by(() => {
    if (data === null) return '';
    const value = formatCentis(data.cp.value, locale);
    const cap = formatCentis(data.cp.cap, locale);
    if (short) return tf('bar.cpLabelShort', { value, cap });
    if (rally !== null && firstDue !== null && rally.nextSeconds !== null) {
      if (firstDue.short) {
        return tf('bar.cpLabelDueShort', {
          value,
          cap,
          seconds: rally.nextSeconds,
          node: names(firstDue.node),
        });
      }
      return tf('bar.cpLabelDue', {
        value,
        cap,
        count: rally.dues.length,
        cost: formatCentis(rally.cost, locale),
        seconds: rally.nextSeconds,
      });
    }
    return tf(full ? 'bar.cpLabelMax' : 'bar.cpLabel', { value, cap });
  });

  // #930, P1 "Ruled rail": the way to the next VP credit, ruled in gilt under the tug; each side's
  // gain by its total, sliding into it at the credit as the totals roll.
  const vpNext = $derived(data?.vpNext ?? null);
  const countdown = $derived(vpNext?.countdown ?? null);
  const ticks = $derived(vpNext === null ? [] : railTicks(vpNext.period, vpNext.tickHz));
  // "Less motion": the rail steps once a second (it is information, not decoration).
  const railShare = $derived.by(() => {
    if (countdown === null) return 0;
    if (!reducedMotion() || vpNext === null) return countdown.share;
    const seconds = vpNext.period / vpNext.tickHz;
    return Math.floor(countdown.share * seconds + 1e-6) / seconds;
  });
  const railSeconds = $derived(
    countdown === null ? null : Math.max(1, Math.ceil(countdown.ticks / (vpNext?.tickHz ?? 10))),
  );
  // A credit seen while the bar is up rolls (`creditKey` > 0); the first one seen does not.
  let creditKey = $state(0);
  let creditSeen: number | null = null;
  const credit = $derived(vpNext?.credit ?? null);
  $effect(() => {
    const seq = credit?.seq ?? 0;
    if (data === null) return;
    if (creditSeen !== null && seq > creditSeen && !reducedMotion()) {
      creditKey = untrack(() => creditKey) + 1;
    }
    creditSeen = seq;
  });
  const scoreLabel = $derived.by(() => {
    if (data === null) return '';
    const base = {
      mine: data.nicks.mine,
      enemy: data.nicks.enemy,
      mineVp: data.vp.mine,
      enemyVp: data.vp.enemy,
    };
    if (vpNext === null || railSeconds === null) return tf('bar.scoreLabel', base);
    return tf('bar.scoreLabelNext', {
      ...base,
      seconds: railSeconds,
      mineGain: vpNext.gain.mine,
      enemyGain: vpNext.gain.enemy,
    });
  });
</script>

<svelte:window bind:innerWidth={windowWidth} />

<!-- The Engraved top bar (ui-style 53, the round 5 Combined view): a dark strip under a double rule,
     numbers and signs only; the words are the accessible names and the tooltips. -->
<header class="bar" class:stale class:tight>
  <div class="left">
    {#if data !== null && gate.has('cp')}
      <div
        class="cp"
        data-coach="cp"
        class:short
        role="img"
        title={short ? t('bar.cpShortHint') : full ? t('bar.cpMaxHint') : undefined}
        aria-label={cpLabel}
      >
        <!-- The CP mark (#841): the sign of command points, never the charge lozenge. -->
        <span class="term"><CpMark size={16} /></span>
        <!-- The Double frame (ui-style 57a): the scale, the next quantum ruled in, the frame at the cap. -->
        <CpGauge
          value={data.cp.value}
          cap={data.cp.cap}
          next={next?.cp.share ?? null}
          quantum={data.cp.quantum}
          {short}
          {price}
          text={formatCentis(data.cp.value, locale)}
          dues={data.rally.dues}
          walkCost={data.rally.cost}
          paid={data.rally.paid}
          {anchors}
        />
      </div>
    {/if}
    {#if data !== null}
      <!-- DEC-41, item 2; #762: own factories, builds under way counted, of the max. -->
      {#if factories !== null && gate.has('factories')}
        <span
          class="factories"
          data-coach="factories"
          class:full={factoriesFull}
          role="img"
          title={factoriesFull ? t('bar.factoriesFull') : t('bar.factories')}
          aria-label={tf(factoriesFull ? 'bar.factoriesLabelFull' : 'bar.factoriesLabel', {
            count: factories.count,
            max: factories.max,
          })}
        >
          <Icon name="factory" size={22} cut />
          <span class="num">{factories.count}/{factories.max}</span>
          {#if factoryMade !== null}
            {#key factoryMade.seq}
              <!-- Another factory made its charge (DEC-47): a small lozenge lifts off the counter. -->
              <svg class="fpop" width="16" height="16" viewBox="-8 -8 16 16" aria-hidden="true">
                <path class="loz-casing" d="M0 -5.4L5.4 0L0 5.4L-5.4 0Z" />
                <path class="fpop-body" d="M0 -3.8L3.8 0L0 3.8L-3.8 0Z" />
              </svg>
            {/key}
          {/if}
        </span>
      {/if}
      <!-- The stance (DEC-44) as its icon and the key; under it the supply rail (#1067): the
           capital's next charge, ruled in the own colour up to now, a tick every 5 s, the charge
           lozenge past its end. -->
      {#if gate.has('stance')}
        <span class="stance" class:railed={supply !== null} data-coach="stance">
          <button
            type="button"
            class="chip"
            class:locked={chipLocked}
            aria-disabled={chipLocked || stale}
            aria-label={tf('orders.stanceOpen', {
              stance: t(`stance.${data.stance}`),
              stanceKey: keyBindings.label('stance'),
            })}
            title={chipLocked ? t('tutorial.locked') : stanceTip}
            onclick={() => {
              if (!stale) orders.openRadial(true);
            }}
          >
            <Icon name={STANCE_ICONS[data.stance]} size={20} cut />
            <kbd>{keyBindings.label('stance')}</kbd>
            {#if chipLocked}
              <!-- Locked by a tutorial beat (#806): the chip dims, a small padlock at its corner. -->
              <svg class="padlock" width="12" height="14" viewBox="-7 -8 14 17" aria-hidden="true">
                <path class="pl-case" d="M-5.5 -1h11v9h-11z" />
                <path class="pl-shackle-case" d="M-3.2 -1v-3.2a3.2 3.2 0 0 1 6.4 0v3.2" />
                <path class="pl-body" d="M-5.5 -1h11v9h-11z" />
                <path class="pl-shackle" d="M-3.2 -1v-3.2a3.2 3.2 0 0 1 6.4 0v3.2" />
              </svg>
            {/if}
          </button>
          {#if supply !== null}
            <span
              class="srail"
              role="img"
              aria-label={tf('bar.supplyLabel', { seconds: supply.seconds })}
              title={stanceTip}
            >
              {#key supply.cycle}
                <span class="sfill" class:still={reducedMotion()} style:width="{supplyShare * 100}%"
                ></span>
              {/key}
              {#each supply.ticks as tick, i (i)}
                <i class:end={i === 0 || i === supply.ticks.length - 1} style:left="{tick * 100}%"
                ></i>
              {/each}
              <span class="sloz" class:ready={supply.ready}>
                <svg width="18" height="18" viewBox="-9 -9 18 18" aria-hidden="true">
                  <path class="loz-casing" d="M0 -7.4L7.4 0L0 7.4L-7.4 0Z" />
                  <path class="sloz-plate" d="M0 -5.6L5.6 0L0 5.6L-5.6 0Z" />
                  {#if capitalMade !== null}
                    {#key capitalMade.seq}
                      <!-- The charge made: it sets solid, flashes ivory and stamps a ring. -->
                      <g class="made">
                        <path class="made-ring casing" d="M0 -7.4L7.4 0L0 7.4L-7.4 0Z" />
                        <path class="made-ring ink" d="M0 -7.4L7.4 0L0 7.4L-7.4 0Z" />
                        <path class="made-body" d="M0 -5.6L5.6 0L0 5.6L-5.6 0Z" />
                        <path class="made-flash" d="M0 -5.6L5.6 0L0 5.6L-5.6 0Z" />
                      </g>
                    {/key}
                  {/if}
                  <path class="sloz-rim" d="M0 -5.6L5.6 0L0 5.6L-5.6 0Z" />
                </svg>
              </span>
            </span>
          {/if}
        </span>
      {/if}
    {/if}
  </div>

  {#if data !== null && gate.has('vp')}
    <div
      class="score"
      class:railed={countdown !== null}
      data-coach="vp"
      role="img"
      aria-label={scoreLabel}
    >
      <HelmetIcon side="own" size={22} engraved />
      <span class="total mine" aria-hidden="true">
        {#if vpNext !== null && countdown !== null}
          {#key creditKey}
            {#if creditKey > 0 && credit !== null}
              <span class="gain mine slide">+{credit.mine}</span>
            {/if}
            <span class="gain mine" class:after={creditKey > 0}>
              <RollNum text="+{vpNext.gain.mine}" travel={8} />
            </span>
          {/key}
        {/if}
        <span class="vp mine-vp"><RollNum text={String(data.vp.mine)} delayMs={300} /></span>
      </span>
      <span class="tugbox" aria-hidden="true">
        <span class="tug">
          <span class="tug-mine" style:flex-basis="{share}%"></span>
          <span class="tug-enemy"></span>
        </span>
        {#if countdown !== null}
          <!-- P1: the period ruled in gilt up to now, a tick every 5 s, the gilt lozenge at the
               credit. A new period is a new fill: it does not run back. -->
          <span class="rail" title={t('bar.railTip')}>
            {#key countdown.round}
              <span class="rail-fill" class:still={reducedMotion()} style:width="{railShare * 100}%"
              ></span>
            {/key}
            {#each ticks as tick, i (i)}
              <i
                class="rail-tick"
                class:end={i === 0 || i === ticks.length - 1}
                style:left="{tick * 100}%"
              ></i>
            {/each}
            <span class="rail-loz" class:full={railShare > 0.985} title={t('bar.railTip')}></span>
          </span>
        {/if}
      </span>
      <span class="total enemy" aria-hidden="true">
        <span class="vp enemy-vp"><RollNum text={String(data.vp.enemy)} delayMs={300} /></span>
        {#if vpNext !== null && countdown !== null}
          {#key creditKey}
            {#if creditKey > 0 && credit !== null}
              <span class="gain enemy slide">+{credit.enemy}</span>
            {/if}
            <span class="gain enemy" class:after={creditKey > 0}>
              <RollNum text="+{vpNext.gain.enemy}" travel={8} />
            </span>
          {/key}
        {/if}
      </span>
      <HelmetIcon side="enemy" size={22} engraved />
    </div>
  {:else}
    <div></div>
  {/if}

  <div class="right">
    {#if data !== null && gate.has('clock')}
      <span class="timer" class:last={lastMinute} data-coach="clock">
        <MatchClock seconds={data.secondsLeft} last={lastMinute} {paused} />
      </span>
    {/if}
    {#if onpause !== undefined}
      <button
        type="button"
        class="icon-button"
        aria-label={t('match.pause')}
        title={t('match.pause')}
        onclick={onpause}
      >
        <BarGlyph name="pause" />
      </button>
    {/if}
    <button
      type="button"
      class="icon-button"
      aria-label={sound.muted ? t('bar.soundOff') : t('bar.soundOn')}
      aria-pressed={sound.muted}
      title={tf('bar.soundTip', {
        tip: sound.muted ? t('bar.soundOff') : t('bar.soundOn'),
        muteKey: keyBindings.label('mute'),
      })}
      onclick={() => {
        sound.toggleMute();
      }}
    >
      <BarGlyph name={sound.muted ? 'soundOff' : 'soundOn'} />
    </button>
    <button
      type="button"
      class="icon-button"
      aria-label={t('bar.help')}
      aria-expanded={chrome.settingsOpen}
      title={t('bar.help')}
      onclick={() => {
        chrome.settingsOpen = !chrome.settingsOpen;
      }}
    >
      <BarGlyph name="help" />
    </button>
    <button
      type="button"
      class="icon-button"
      aria-label={t('bar.exit')}
      title={t('bar.exit')}
      onclick={() => {
        chrome.openExit();
      }}
    >
      <BarGlyph name="exit" />
    </button>
  </div>
</header>

<style>
  .bar {
    pointer-events: auto;
    box-sizing: border-box;
    height: 52px;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    padding: 0 18px;
    /* The double rule under the strip: a rule, a dark gap, a faint second rule. */
    border-bottom: 1px solid rgb(236 228 209 / 55%);
    background: rgb(14 12 9 / 96%);
    box-shadow:
      0 3px 0 rgb(14 12 9 / 96%),
      0 4px 0 rgb(236 228 209 / 22%);
    color: var(--ink);
    font: 18px/1 var(--font-text);
    font-variant-numeric: lining-nums tabular-nums;
  }

  .left,
  .right {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }

  .right {
    justify-content: flex-end;
    gap: 8px;
  }

  /* A framed control: one rule, a dark gap and a faint inner rule (ui-style 53). */
  button {
    box-sizing: border-box;
    height: 30px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    padding: 0 9px;
    border: 1px solid rgb(236 228 209 / 60%);
    border-radius: 0;
    background: none;
    box-shadow:
      inset 0 0 0 2px var(--plate),
      inset 0 0 0 3px rgb(236 228 209 / 22%);
    color: var(--ink);
    font: inherit;
    cursor: pointer;
  }

  button:hover {
    border-color: var(--ink);
    background: rgb(236 228 209 / 6%);
  }

  button:focus-visible {
    outline: 2px solid var(--ink);
    outline-offset: 2px;
  }

  .icon-button {
    width: 30px;
    padding: 0;
  }

  /* The stance chip locked by a tutorial beat (#806): at 40 %, a padlock at its corner, no hover. */
  .chip.locked {
    position: relative;
    cursor: default;
  }

  .chip.locked > :global(:not(.padlock)) {
    opacity: 0.4;
  }

  .chip.locked:hover {
    border-color: rgb(236 228 209 / 60%);
    background: none;
  }

  .padlock {
    position: absolute;
    top: -6px;
    right: -6px;
  }

  .pl-case {
    fill: var(--casing);
    stroke: var(--casing);
    stroke-width: 2.6;
    stroke-linejoin: round;
  }

  .pl-shackle-case {
    fill: none;
    stroke: var(--casing);
    stroke-width: 4;
  }

  .pl-body {
    fill: var(--ink-dim);
  }

  .pl-shackle {
    fill: none;
    stroke: var(--ink-dim);
    stroke-width: 1.8;
  }

  .cp {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .term {
    display: inline-flex;
  }

  .num {
    white-space: nowrap;
  }

  /* The factory counter: the cut factory and own/max; at the max a dashed frame (shape, not colour). */
  .factories {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 19px;
  }

  .factories.full {
    outline: 1px dashed rgb(236 228 209 / 50%);
    outline-offset: 3px;
    color: var(--ink-dim);
  }

  /* The stance chip with the supply rail under it (#1067): one piece, the rail as wide as the chip
     and its lozenge hanging past the end. */
  .stance {
    position: relative;
    display: inline-grid;
    row-gap: 4px;
  }

  /* The padding keeps the lozenge inside the piece (the tutorial's ring takes it in too). */
  .stance.railed {
    padding-right: 15px;
    transform: translateY(2px);
  }

  .stance.railed .chip {
    height: 26px;
    min-width: 64px;
  }

  /* The rail: the VP rail's grammar (P1) in the own colour. A casing, the period ruled upright to
     now behind a burin edge with a soft ivory light, an ink hairline with a tick every 5 s hanging
     down, the charge lozenge past its end. */
  .srail {
    position: relative;
    height: 11px;
  }

  .srail::before {
    content: '';
    position: absolute;
    left: -1px;
    right: -1px;
    top: 0;
    height: 8px;
    background: var(--casing);
  }

  .srail::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    top: 7px;
    height: 1px;
    background: var(--ink);
  }

  .sfill {
    position: absolute;
    left: 0;
    top: 1px;
    height: 6px;
    background: repeating-linear-gradient(90deg, var(--own) 0 1.2px, transparent 1.2px 2.4px);
    transition: width 100ms linear;
  }

  .sfill.still {
    transition: none;
  }

  /* The burin edge of the fill. */
  .sfill::after {
    content: '';
    position: absolute;
    right: -0.8px;
    top: -0.5px;
    width: 1.6px;
    height: 7px;
    background: var(--ink);
    box-shadow: 0 0 4px 1px rgb(236 228 209 / 35%);
  }

  .srail i {
    position: absolute;
    top: 7px;
    width: 1px;
    height: 3px;
    margin-left: -0.5px;
    background: var(--ink);
    opacity: 0.85;
  }

  .srail i.end {
    height: 4px;
    opacity: 1;
  }

  /* The charge lozenge past the rail's end: the store rows' lozenge (a dark casing, the plate, a
     rim in the own colour); the last seconds ink its rim and light it softly (shape and light, not
     only the hue). */
  .sloz {
    position: absolute;
    right: -17px;
    top: -5px;
    width: 18px;
    height: 18px;
  }

  .sloz::before {
    content: '';
    position: absolute;
    inset: -3px;
    border-radius: 50%;
    background: radial-gradient(closest-side, rgb(236 228 209 / 55%), rgb(236 228 209 / 0%));
    opacity: 0;
    transition: opacity 400ms var(--ease-engrave);
  }

  .sloz.ready::before {
    opacity: 0.9;
  }

  .sloz svg {
    position: relative;
    display: block;
    overflow: visible;
  }

  .loz-casing {
    fill: var(--casing);
  }

  .sloz-plate {
    fill: var(--plate);
  }

  .sloz-rim {
    fill: none;
    stroke: var(--own);
    stroke-width: 1;
  }

  .sloz.ready .sloz-rim {
    stroke: var(--ink);
    stroke-width: 1.3;
  }

  /* The moment (the mockup's timing): the lozenge sets solid at once and holds 0.3 s, then eases
     out by 0.8 s; an ivory flash peaks at 0.07 s; a ring stamps out from the casing in 0.62 s. */
  .made-body {
    fill: var(--own);
    animation: made-set 800ms linear both;
  }

  .made-flash {
    fill: var(--ink);
    animation: made-flash 420ms linear both;
  }

  .made-ring {
    fill: none;
    vector-effect: non-scaling-stroke;
    transform-origin: 0 0;
    animation: made-ring 620ms cubic-bezier(0.33, 1, 0.68, 1) both;
  }

  .made-ring.casing {
    stroke: var(--casing);
    stroke-width: 3;
  }

  .made-ring.ink {
    stroke: var(--ink);
    stroke-width: 1.1;
  }

  @keyframes made-set {
    0%,
    37% {
      opacity: 1;
      animation-timing-function: var(--ease-engrave);
    }
    100% {
      opacity: 0;
    }
  }

  @keyframes made-flash {
    0% {
      opacity: 0;
    }
    17% {
      opacity: 0.85;
      animation-timing-function: cubic-bezier(0.33, 1, 0.68, 1);
    }
    100% {
      opacity: 0;
    }
  }

  @keyframes made-ring {
    0% {
      opacity: 0.95;
      transform: scale(1);
    }
    100% {
      opacity: 0;
      transform: scale(1.88);
    }
  }

  /* Another factory's charge: a small lozenge in the own colour lifts off the counter and fades. */
  .fpop {
    position: absolute;
    left: 3px;
    top: -2px;
    overflow: visible;
    pointer-events: none;
    animation: fpop 900ms linear both;
  }

  .fpop-body {
    fill: var(--own);
    stroke: var(--ink);
    stroke-width: 0.8;
  }

  @keyframes fpop {
    0% {
      opacity: 1;
      transform: translateY(0);
      animation-timing-function: cubic-bezier(0.33, 1, 0.68, 1);
    }
    55% {
      opacity: 1;
      transform: translateY(-7px);
      animation-timing-function: linear;
    }
    100% {
      opacity: 0;
      transform: translateY(-9px);
    }
  }

  /* Less motion: no flash, ring or lift; the made charge stands solid for a second, the factory's
     lozenge stands over the counter for a second. */
  :global(:root[data-motion='reduced']) .made-body {
    animation: made-stand 1000ms steps(1, end) both;
  }

  :global(:root[data-motion='reduced']) .made-flash,
  :global(:root[data-motion='reduced']) .made-ring {
    display: none;
  }

  :global(:root[data-motion='reduced']) .fpop {
    animation: fpop-stand 1000ms steps(1, end) both;
  }

  :global(:root[data-motion='reduced']) .sloz::before {
    transition: none;
  }

  @keyframes made-stand {
    0% {
      opacity: 1;
    }
    100% {
      opacity: 0;
    }
  }

  @keyframes fpop-stand {
    0% {
      opacity: 1;
      transform: translateY(-5px);
    }
    100% {
      opacity: 0;
      transform: translateY(-5px);
    }
  }

  kbd {
    padding: 0 4px;
    border: 1px solid rgb(236 228 209 / 40%);
    color: var(--ink-dim);
    font: 500 12px/14px var(--font-display);
    letter-spacing: 0.06em;
  }

  .score {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .total {
    position: relative;
    display: inline-flex;
  }

  /* Room for the gain beside the total, on its outer side (P1). */
  .railed .total.mine {
    margin-left: 22px;
  }

  .railed .total.enemy {
    margin-right: 22px;
  }

  /* The gain each side gets at the next credit, high by its total, in its side's colour (the side
     tells it, not only the hue: it stands by its own total and helmet). */
  .gain {
    position: absolute;
    bottom: 58%;
    display: inline-flex;
    font: 600 16px/1 var(--font-text);
    font-variant-numeric: lining-nums tabular-nums;
    white-space: nowrap;
  }

  .gain.mine {
    right: calc(100% + 1px);
    color: var(--own);
  }

  .gain.enemy {
    left: calc(100% + 1px);
    color: var(--enemy);
  }

  /* At the credit the gains slide into their totals and fade (0.55 s), the totals roll up after
     0.3 s, and the next gains ink in from 1.2 s (the mockup's roll). */
  .gain.slide.mine {
    animation: slide-mine 550ms var(--ease-engrave) both;
  }

  .gain.slide.enemy {
    animation: slide-enemy 550ms var(--ease-engrave) both;
  }

  .gain.after {
    animation: gain-in 1600ms linear both;
  }

  @keyframes slide-mine {
    0% {
      transform: none;
      opacity: 1;
    }
    45% {
      opacity: 1;
    }
    100% {
      transform: translate(13px, 7px);
      opacity: 0;
    }
  }

  @keyframes slide-enemy {
    0% {
      transform: none;
      opacity: 1;
    }
    45% {
      opacity: 1;
    }
    100% {
      transform: translate(-13px, 7px);
      opacity: 0;
    }
  }

  @keyframes gain-in {
    0%,
    75% {
      opacity: 0;
    }
    100% {
      opacity: 1;
    }
  }

  .vp {
    min-width: 1.2ch;
    font-size: 27px;
    font-weight: 500;
    text-align: center;
  }

  .mine-vp {
    color: var(--own);
  }

  .enemy-vp {
    color: var(--enemy);
  }

  /* The tug over the rail: the pair stands a little low, so the tug sits above the bar's middle. */
  .tugbox {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .railed .tugbox {
    transform: translateY(3px);
    /* The gilt lozenge hangs 14 px past the rail's end: this and the score's gap keep it clear of
       the opponent's total, whatever its width (#940). */
    margin-right: 10px;
  }

  /* P1, the Ruled rail: a casing, the period ruled upright in gilt to now behind a burin edge, an
     ink hairline under it with a tick every 5 s hanging down, the gilt lozenge of the credit. */
  .rail {
    position: relative;
    box-sizing: border-box;
    height: 10px;
    margin-right: 0;
  }

  .rail::before {
    content: '';
    position: absolute;
    left: -1px;
    right: -1px;
    top: 0;
    height: 6px;
    background: var(--casing);
  }

  .rail::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    top: 5px;
    height: 1px;
    background: var(--ink);
  }

  .rail-fill {
    position: absolute;
    left: 0;
    top: 1px;
    height: 4px;
    background: repeating-linear-gradient(90deg, var(--vp) 0 1px, transparent 1px 2.4px);
    transition: width 100ms linear;
  }

  .rail-fill.still {
    transition: none;
  }

  /* The burin edge of the fill. */
  .rail-fill::after {
    content: '';
    position: absolute;
    right: -0.8px;
    top: -0.5px;
    width: 1.4px;
    height: 5px;
    background: var(--ink);
  }

  .rail-tick {
    position: absolute;
    top: 5px;
    width: 1px;
    height: 3px;
    margin-left: -0.5px;
    background: var(--ink);
    opacity: 0.85;
  }

  .rail-tick.end {
    height: 5px;
    opacity: 1;
  }

  .rail-loz {
    position: absolute;
    right: -11px;
    top: -1px;
    box-sizing: border-box;
    width: 6.5px;
    height: 6.5px;
    border: 1px solid var(--vp);
    background: var(--plate);
    box-shadow: 0 0 0 1.4px var(--casing);
    transform: rotate(45deg);
  }

  .rail-loz.full {
    background: var(--vp);
  }

  /* A wider target for the tooltip of the lozenge (#1069); the lozenge itself is 6 px. */
  .rail-loz::before {
    content: '';
    position: absolute;
    inset: -6px;
  }

  /* The tug of war: a ruled band, mine solid, the enemy's hatched at 45 degrees, a tick at the half. */
  .tug {
    position: relative;
    display: flex;
    box-sizing: content-box;
    width: clamp(80px, calc(14vw / var(--match-scale, 1)), 190px);
    height: 8px;
    padding: 1px 0;
    border-top: 1px solid var(--ink);
    border-bottom: 1px solid var(--ink);
  }

  .tug::after {
    content: '';
    position: absolute;
    left: 50%;
    top: -5px;
    bottom: -5px;
    width: 1px;
    background: var(--ink);
    opacity: 0.55;
  }

  .tug-mine {
    flex: 0 0 auto;
    background: var(--own);
    /* The share eases after a credit, behind the totals' roll. */
    transition: flex-basis 700ms var(--ease-engrave) 300ms;
  }

  .tug-enemy {
    flex: 1 1 0;
    background: var(--hatch-enemy);
  }

  /* No column is narrower than its pieces: the score leaves the middle before anything lies over
     its neighbour. At 900 px and under every piece is smaller instead. */
  @media (min-width: 901px) {
    .bar {
      grid-template-columns: minmax(max-content, 1fr) auto minmax(max-content, 1fr);
    }
  }

  .score {
    min-width: max-content;
  }

  /* Little room (scaled up, ui-style 67, or a small desktop window): between 1240 and 910 px of it
     the gauge and the tug give way, never a piece. */
  .tight {
    --room: calc(100vw / var(--match-scale, 1));
    /* The last 40 px of room before 910: the spaces close up by 2 px, so the widest bar (a private
       match, a key with a long name on the stance) still fits. */
    --snug: clamp(0px, calc((950px - var(--room)) * 0.05), 2px);
    gap: calc(10px - var(--snug));
    padding: 0 calc(12px - var(--snug));
  }

  .tight .left {
    gap: calc(10px - var(--snug));
  }

  .tight .right {
    gap: 6px;
  }

  .tight .cp :global(.gauge > svg) {
    width: clamp(118px, calc(118px + (var(--room) - 910px) * 0.176), 176px);
    height: auto;
  }

  .tight .score {
    gap: calc(7px - var(--snug) / 2);
  }

  .tight .tug {
    width: clamp(64px, calc(64px + (var(--room) - 910px) * 0.33), 190px);
  }

  .tight .timer {
    margin-right: calc(2px - var(--snug));
  }

  /* At 960 px of window and under the factory counter and the CP mark are gone: the gauge and the
     tug keep more of their length. */
  @media (max-width: 960px) {
    .tight .cp :global(.gauge > svg) {
      width: clamp(118px, calc(118px + (var(--room) - 910px) * 1.2), 176px);
    }

    .tight .tug {
      width: clamp(64px, calc(64px + (var(--room) - 910px) * 0.7), 100px);
    }
  }

  /* The match clock (#1005, T3 "Cartouche"): a fixed box, so nothing beside it moves. */
  .timer {
    display: flex;
    margin-right: 8px;
  }

  :global(:root[data-motion='reduced']) .gain.slide {
    display: none;
  }

  :global(:root[data-motion='reduced']) .gain.after,
  :global(:root[data-motion='reduced']) .tug-mine {
    animation: none !important;
    transition: none !important;
  }

  /* After a reset (a reconnect) the bar keeps the last numbers, dimmed, until the next snapshot. */
  .bar.stale .left,
  .bar.stale .score,
  .bar.stale .timer {
    opacity: 0.45;
  }

  .bar.stale .chip {
    pointer-events: none;
  }

  @media (max-width: 960px) {
    .bar {
      padding: 0 10px;
    }

    .factories,
    .term {
      display: none;
    }
  }

  /* A narrow window (a split screen): the gauge, the tug and the clock shrink, the key cap goes, so
     the chip, the CP scale, the score and the timer never lie over each other (#1069). */
  @media (max-width: 900px) {
    .bar,
    .left,
    .right {
      gap: 8px;
    }

    .right {
      gap: 6px;
    }

    .cp :global(svg) {
      width: 118px;
      height: auto;
    }

    kbd {
      display: none;
    }

    /* Without the key cap the chip is the icon alone: the rail keeps 52 px (6.5 px a tick in War). */
    .stance.railed .chip {
      min-width: 52px;
    }

    .score {
      gap: 6px;
    }

    .tug {
      width: 64px;
    }

    .timer {
      margin-right: 0;
    }
  }

  @media (max-width: 640px) {
    .bar,
    .left,
    .right {
      gap: 4px;
    }

    .cp :global(svg) {
      width: 84px;
    }

    .score {
      gap: 4px;
    }

    .tug {
      width: 36px;
    }

    .timer :global(svg) {
      width: 80px;
      height: auto;
    }

    .score :global(.helmet-icon) {
      display: none;
    }
  }
</style>
