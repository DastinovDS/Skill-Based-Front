import { flushSync, mount, unmount } from 'svelte';
import { describe, expect, it } from 'vitest';
import VersusLine from './VersusLine.svelte';

describe('VersusLine', () => {
  it('keeps the full text of both nicks, on hover too, however much of them shows', async () => {
    const target = document.createElement('div');
    document.body.appendChild(target);
    const nicks = ['Konstantinopolis', 'WWWWWWWWWWWWWWWW'] as const;
    const line = mount(VersusLine, { target, props: { you: nicks[0], opponent: nicks[1] } });
    flushSync();
    const shown = [...target.querySelectorAll('.nm')];
    expect(shown.map((el) => el.textContent)).toEqual(nicks);
    expect(shown.map((el) => el.getAttribute('title'))).toEqual(nicks);
    await unmount(line);
    target.remove();
  });
});
