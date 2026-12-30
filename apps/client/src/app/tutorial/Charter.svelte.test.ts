// The chapter select (docs/design/ui-style.md, section 95; docs/design/tutorial.md, section 1).
import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MessageKey } from '../../i18n/index.ts';
import { MAIN_CHAPTERS } from '../../tutorial/chapters.ts';
import { EMPTY_PROGRESS } from '../../tutorial/progress.ts';
import Charter from './Charter.svelte';

// jsdom lays nothing out and has no ResizeObserver: a window of 1280 x 772 is told as it is read.
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe(): void {
      /* the size never changes here */
    }
    unobserve(): void {
      /* nothing observed */
    }
    disconnect(): void {
      /* nothing observed */
    }
  },
);
Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 1280 });
Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 772 });

type Props = ComponentProps<typeof Charter>;

describe('Charter', () => {
  let component: Record<string, unknown> | undefined;
  beforeEach(() => {
    document.documentElement.dataset['motion'] = 'reduced';
    Element.prototype.scrollIntoView = () => undefined;
  });
  afterEach(() => {
    if (component !== undefined) void unmount(component);
    component = undefined;
    document.body.innerHTML = '';
    delete document.documentElement.dataset['motion'];
  });

  function show(props: Partial<Props> = {}) {
    const spies = {
      onselect: vi.fn(),
      onstart: vi.fn(() => Promise.resolve<MessageKey | null>(null)),
      onrules: vi.fn(),
      onprofile: vi.fn(),
      onmenu: vi.fn(),
    };
    component = mount(Charter, {
      target: document.body,
      props: {
        progress: { ...EMPTY_PROGRESS, done: ['units', 'economy', 'building'] },
        nick: 'Ember',
        hasPassword: false,
        map: null,
        matchMap: null,
        ...spies,
        ...props,
      },
    });
    flushSync();
    return spies;
  }
  const seat = (id: string) => document.querySelector<HTMLElement>(`[data-seat="${id}"]`);
  const go = () => document.querySelector<HTMLElement>('.go');

  it('says the state of every seal, which it writes nowhere', () => {
    show();
    const labels = [...document.querySelectorAll('[data-seat]')].map((e) =>
      e.getAttribute('aria-label'),
    );
    expect(labels).toEqual([
      'Chapter I: Units and movement, Done',
      'Chapter II: Map and economy, Done',
      'Chapter III: Building, Done',
      'Chapter IV: Attack and fight, Next',
      'Chapter V: Defence, Locked. Opens after Attack and fight.',
      'First match, Locked. Opens after Defence.',
      'Advanced I: Group orders, Locked. Opens after Defence.',
      'Advanced II: Supply distribution, Locked. Opens after Defence.',
    ]);
  });

  it('chooses the next chapter and gives it the focus', async () => {
    show();
    expect(seat('attack')?.getAttribute('aria-checked')).toBe('true');
    expect(go()?.textContent.trim()).toBe('Start');
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(seat('attack'));
    });
  });

  it('starts the chosen chapter at once and says so while the match is made', async () => {
    let answer: (line: MessageKey | null) => void = () => undefined;
    const onstart = vi.fn(() => new Promise<MessageKey | null>((resolve) => (answer = resolve)));
    const { onselect } = show({ onstart });
    go()?.click();
    flushSync();
    expect(onstart).toHaveBeenCalledExactlyOnceWith('attack');
    expect(go()?.textContent.trim()).toBe('Starting…');
    // One start at a time, and no other chapter meanwhile.
    go()?.click();
    seat('units')?.click();
    flushSync();
    expect(onstart).toHaveBeenCalledTimes(1);
    expect(onselect).not.toHaveBeenCalled();
    answer('error.api.full');
    await vi.waitFor(() => {
      flushSync();
      expect(document.querySelector('[role="alert"]')?.textContent.trim()).not.toBe('');
      expect(document.querySelector('[role="alert"]')).not.toBeNull();
    });
    expect(go()?.textContent.trim()).toBe('Start');
    // Another seat: the line goes.
    seat('units')?.click();
    flushSync();
    expect(onselect).toHaveBeenCalledWith('units');
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(go()?.textContent.trim()).toBe('Play again');
  });

  it('shows a locked chapter but does not start it', () => {
    const { onstart } = show();
    seat('defence')?.click();
    flushSync();
    expect(go()?.getAttribute('aria-disabled')).toBe('true');
    expect(document.body.textContent).toContain('Opens after Attack and fight.');
    go()?.click();
    expect(onstart).not.toHaveBeenCalled();
  });

  it('goes along the seals by the arrow keys, round both ends', () => {
    const { onselect } = show({ progress: EMPTY_PROGRESS });
    const press = (id: string, key: string) =>
      seat(id)?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    press('units', 'ArrowRight');
    flushSync();
    press('economy', 'End');
    flushSync();
    press('supply-distribution', 'ArrowDown');
    flushSync();
    expect(onselect.mock.calls).toEqual([['economy'], ['supply-distribution'], ['units']]);
  });

  it('offers the first match after V', () => {
    const { onstart } = show({ progress: { ...EMPTY_PROGRESS, done: MAIN_CHAPTERS } });
    expect(seat('match')?.getAttribute('aria-label')).toBe('First match, Next');
    expect(go()?.textContent.trim()).toBe('Play');
    go()?.click();
    expect(onstart).toHaveBeenCalledWith('match');
  });
});
