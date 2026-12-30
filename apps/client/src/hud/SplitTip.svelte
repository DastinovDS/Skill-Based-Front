<script lang="ts">
  import { t } from '../i18n/index.ts';
  import type { OrderController } from '../match/orderController.ts';
  import Icon from './Icon.svelte';
  import MapTip from './MapTip.svelte';

  interface Props {
    orders: OrderController;
  }

  let { orders }: Props = $props();

  // The node comes from the server's `reach` answer (`split`): the group is too big for the way
  // there, and a planned order is not given there (#940).
  const node = $derived(orders.ui.current.closedHover);
</script>

<!-- A planned order is refused here (#1100): the split icon and the words carry it. -->
<MapTip identity={node}>
  {#if node !== null}
    <div class="split" data-node={node}>
      <Icon name="split" size={18} />
      <span>{t('split.tipPlanned')}</span>
    </div>
  {/if}
</MapTip>

<style>
  .split {
    display: flex;
    align-items: center;
    gap: 8px;
    max-width: 260px;
  }

  .split :global(.icon) {
    flex: none;
    color: var(--warn);
  }
</style>
