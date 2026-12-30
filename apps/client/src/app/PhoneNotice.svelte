<script lang="ts">
  import { t } from '../i18n/index.ts';
  import type { MapFile } from '../protocol.gen.ts';
  import LapisButton from '../theme/LapisButton.svelte';
  import ScreenFrame from './ScreenFrame.svelte';

  interface Props {
    /** The map drawn behind the window, as behind the other screens before a match. */
    map: MapFile;
    onpass: () => void;
  }

  let { map, onpass }: Props = $props();

  const uid = $props.id();
</script>

<!-- The first screen on a phone (owner, 2026-12-30; `phoneNotice.ts`): one line and one button in
     the stone window of the menu. Nothing runs behind it, so an invite link waits in the address. -->
<ScreenFrame {map} entry label={t('phone.label')}>
  <div class="centre">
    <div class="stone-window rule-frame notice" role="dialog" aria-labelledby="{uid}-line">
      <h1 class="line" id="{uid}-line">{t('phone.line')}</h1>
      <div class="dlg-acts acts">
        <LapisButton variant="primary" onclick={onpass}>{t('phone.continue')}</LapisButton>
      </div>
    </div>
  </div>
</ScreenFrame>

<style>
  .centre {
    display: grid;
    place-items: center;
    box-sizing: border-box;
    min-height: 100dvh;
    padding: 24px 16px;
  }

  .notice {
    box-sizing: border-box;
    width: min(400px, 100%);
    padding: 30px 28px;
    text-align: center;
  }

  .line {
    margin: 0;
    font: 500 21px/1.35 var(--font-text);
    color: var(--ink);
    text-wrap: balance;
  }

  .acts {
    justify-content: center;
    margin-top: 22px;
  }
</style>
