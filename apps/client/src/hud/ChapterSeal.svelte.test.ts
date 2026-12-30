// The result of a chapter (Seal; docs/design/tutorial.md, section 1, round 7).
import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MessageKey } from '../i18n/index.ts';
import { chapterOf } from '../tutorial/chapters.ts';
import ChapterSeal from './ChapterSeal.svelte';

type Props = ComponentProps<typeof ChapterSeal>;

describe('ChapterSeal', () => {
  let component: Record<string, unknown> | undefined;
  afterEach(() => {
    if (component !== undefined) void unmount(component);
    component = undefined;
    document.body.innerHTML = '';
  });

  function show(props: Partial<Props> = {}) {
    const spies = {
      onnext: vi.fn(() => Promise.resolve<MessageKey | null>(null)),
      onchapters: vi.fn(),
      onagain: vi.fn(() => Promise.resolve<MessageKey | null>(null)),
    };
    component = mount(ChapterSeal, {
      target: document.body,
      props: { chapter: chapterOf('units'), next: 'chapter', ...spies, ...props },
    });
    flushSync();
    return spies;
  }
  const buttons = () =>
    [...document.querySelectorAll('button')].map((button) => button.textContent.trim());
  const button = (name: string) =>
    [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === name);

  it('leads on to the next chapter, with the focus on it', async () => {
    const { onnext } = show();
    expect(document.body.textContent).toContain('Chapter I · Units and movement');
    expect(buttons()).toEqual(['Next chapter', 'All chapters', 'Play again']);
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(button('Next chapter'));
    });
    button('Next chapter')?.click();
    expect(onnext).toHaveBeenCalledTimes(1);
  });

  it('offers the first match after V, and only all chapters when nothing is next', () => {
    show({ chapter: chapterOf('defence'), next: 'match' });
    expect(buttons()).toEqual(['First match', 'All chapters', 'Play again']);
    if (component !== undefined) void unmount(component);
    document.body.innerHTML = '';
    show({ chapter: chapterOf('supply-distribution'), next: null });
    expect(buttons()).toEqual(['All chapters', 'Play again']);
  });

  it('says that the clock ran out (#1054)', () => {
    show({ chapter: chapterOf('attack'), byClock: true });
    expect(document.body.textContent).toContain('Time ran out, and you won on victory points.');
  });

  it('is busy while the match is made: no other way, not even Escape', async () => {
    let answer: (line: MessageKey | null) => void = () => undefined;
    const { onchapters, onagain } = show({
      onnext: () => new Promise((resolve) => (answer = resolve)),
    });
    button('Next chapter')?.click();
    flushSync();
    expect(buttons()).toEqual(['Starting…', 'All chapters', 'Play again']);
    button('All chapters')?.click();
    button('Play again')?.click();
    document
      .querySelector('[role="dialog"]')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onchapters).not.toHaveBeenCalled();
    expect(onagain).not.toHaveBeenCalled();
    // It failed: the line, and every way is open again.
    answer('error.api.network');
    await vi.waitFor(() => {
      flushSync();
      expect(document.querySelector('[role="alert"]')).not.toBeNull();
    });
    button('All chapters')?.click();
    expect(onchapters).toHaveBeenCalledTimes(1);
  });
});
