<script lang="ts">
  import { keyBindings } from '../app/keyBindingsState.svelte.ts';
  import { t } from '../i18n/index.ts';
  import type { Anchor, MapAnchors, SignHit } from '../render/anchors.ts';
  import { richText, type Segment } from '../tutorial/rich.ts';
  import MapTip from './MapTip.svelte';
  import RichText from './RichText.svelte';

  interface Props {
    anchors: MapAnchors;
    /** A sign is under the pointer (or gone from under it): other tags give way to its line. */
    onsign?: (on: boolean) => void;
  }

  let { anchors, onsign = () => undefined }: Props = $props();

  let hit = $state.raw<SignHit | null>(null);

  function set(next: SignHit | null): void {
    if (next?.key === hit?.key) {
      hit = next;
      return;
    }
    hit = next;
    onsign(next !== null);
  }

  /** The sign of the map under the pointer; a tap asks as a resting pointer does. */
  function look(event: PointerEvent): void {
    const overMap =
      event.target instanceof Element && event.target.closest('.game-canvas') !== null;
    set(
      overMap && event.buttons === 0
        ? (anchors.signAt?.(event.clientX, event.clientY) ?? null)
        : null,
    );
  }

  const say = $derived<Segment[]>(
    hit === null
      ? []
      : richText(t(`sign.${hit.sign}`), {
          label: (action) => keyBindings.label(action),
          shift: t('tutorial.shift'),
          esc: t('tutorial.esc'),
        }),
  );

  /** The tag stands clear of the sign it explains. */
  function subject(): Anchor | null {
    if (hit === null) return null;
    const [x0, y0, x1, y1] = hit.box;
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, r: Math.max(x1 - x0, y1 - y0) / 2 };
  }
</script>

<svelte:window
  onpointermove={look}
  onpointerup={(event: PointerEvent) => {
    if (event.pointerType === 'touch') look(event);
  }}
  onwheel={() => {
    set(null);
  }}
/>

<!-- One line on a sign of the map (#1092): the warehouse diamonds, the chevron of the ground. -->
<MapTip identity={hit?.key ?? null} clear={subject} touch>
  <p class="line"><RichText segments={say} /></p>
</MapTip>

<style>
  .line {
    max-width: 260px;
    margin: 0;
    text-wrap: pretty;
  }
</style>
