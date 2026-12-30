<script lang="ts">
  import { settings } from '../app/settingsState.svelte.ts';
  import { t, tf } from '../i18n/index.ts';
  import { keyBindings } from '../app/keyBindingsState.svelte.ts';
  import type { GroupChoice, OrderController } from '../match/orderController.ts';
  import type { MapAnchors } from '../render/anchors.ts';
  import { placeFigure, type GroupInfo, type NodeInfo } from './hudData.ts';
  import Radial from './Radial.svelte';
  import { barClear, GROUP_RING, spreadAngles, type RadialItem } from './radial.ts';

  interface Props {
    orders: OrderController;
    anchors: MapAnchors;
    /** The selected group (the menu belongs to it). */
    group: GroupInfo | null;
    /** The place the group stands in; `null` on a road. */
    place?: NodeInfo | null;
    /** How many own groups could merge now (the selected one and those standing with it). */
    mergeable: number;
  }

  let { orders, anchors, group, place = null, mergeable }: Props = $props();

  const menu = $derived(orders.groupMenu.current);

  // Under the group order there is no release (DEC-48, items A7, K6): three sectors, not four.
  const angles = $derived(spreadAngles(orders.canRelease ? 4 : 3));
  const held = $derived(group !== null && orders.isHeldInFight(group) && !orders.canCancel(group));
  // The sector that lets a gathering plan go (DEC-41, item 10).
  const release = $derived<RadialItem>({
    id: 'release',
    icon: 'release',
    angle: angles[1] ?? 0,
    label: t('group.release'),
    lines:
      group?.gathering == null
        ? []
        : [tf('plan.gathered', { bonus: group.gathering.bonus, plan: group.gathering.plan })],
    key: keyBindings.label('release'),
    disabled: group?.gathering == null,
  });
  // Cut and ring (ui-style 54g): icons, the gathered bonus and the keys; the name is in the hub.
  // A tutorial beat (#806): split, merge and release are never in a chapter, a cancel only where
  // the beat allows it.
  const items = $derived.by<RadialItem[]>(() =>
    sectors.map((item) => ({
      ...item,
      compact: true,
      ...(group !== null && orders.groupChoiceLocked(item.id as GroupChoice, group.id)
        ? { locked: true }
        : {}),
    })),
  );
  const sectors = $derived<RadialItem[]>([
    {
      id: 'split',
      icon: 'split',
      angle: angles[0] ?? 270,
      label: t('group.split'),
      key: keyBindings.label('split'),
      // A group on a road (#765, B9) or waiting to depart (B10) cannot split: the item dims and the
      // cancel stays the one lit choice of its order.
      disabled: group === null || group.node === null || group.units < 2 || orders.isWaiting(group),
    },
    ...(orders.canRelease ? [release] : []),
    {
      id: 'cancel',
      icon: 'cancel',
      angle: angles[orders.canRelease ? 2 : 1] ?? 90,
      label: t('group.cancel'),
      key: keyBindings.label('cancel'),
      // Under `combat.retreat = "none"` a group in a fight cannot leave (DEC-40): say why.
      lines: held ? [t('group.stays')] : [],
      disabled: group === null || !orders.canCancel(group),
    },
    {
      id: 'merge',
      icon: 'merge',
      angle: angles[orders.canRelease ? 3 : 2] ?? 180,
      label: t('group.merge'),
      key: keyBindings.label('merge'),
      disabled: mergeable < 2,
    },
  ]);
</script>

<!-- A click on an own group (UI round 2): a small menu on its icon. S, F, X and G do the same. -->
{#if menu.open && menu.target !== null}
  {@const target = menu.target}
  <Radial
    {items}
    label={t('group.title')}
    at={() => anchors.group(target)}
    ring={GROUP_RING}
    figure={place !== null && place.mine.units >= place.capacity ? placeFigure(place) : null}
    top={barClear(settings.matchScale)}
    hover={menu.hover}
    onhover={(id: string | null) => {
      orders.groupMenu.hover(id as GroupChoice | null);
    }}
    onchoose={(id: string) => {
      orders.chooseGroup(id as GroupChoice);
    }}
    onclose={() => {
      orders.groupMenu.close();
    }}
    closeLabel={t('group.close')}
  />
{/if}
