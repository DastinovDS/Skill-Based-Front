import { describe, expect, it, vi } from 'vitest';
import {
  Api,
  ApiError,
  NEW_MAP,
  RANDOM_POOL,
  type Invite,
  type MapSummary,
  type PlayerProfile,
} from '../api/http.ts';
import { GUEST_STORAGE_KEY } from '../api/guestStore.ts';
import type { ChapterId, MapFile, MatchEndMsg, PlayerColour } from '../protocol.gen.ts';
import { AppState } from './appState.svelte.ts';

const invite = (code: string): Invite => ({
  code,
  state: 'joined',
  public: false,
  map_id: 'pass',
  map_ready: true,
  host_nick: 'Host',
  guest_nick: 'Guest',
  you_ready: false,
  opponent_ready: false,
  expires_in_s: 100,
  match_id: null,
});

function memory(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  } as unknown as Storage;
}

function setup(search: string, storage = memory(), api: Partial<Api> = {}, botTimeoutMs?: number) {
  const replaceUrl = vi.fn();
  const app = new AppState({
    api: api as Api,
    storage: () => storage,
    location: { search, pathname: '/', hash: '' },
    replaceUrl,
    ...(botTimeoutMs === undefined ? {} : { botTimeoutMs }),
  });
  return { app, storage, replaceUrl };
}

describe('AppState', () => {
  it('opens the nick form for a new visitor', async () => {
    const { app } = setup('');
    await app.start();
    expect(app.screen.name).toBe('welcome');
  });

  it('link, nick, waiting room: the invite is joined right after the nick form', async () => {
    const joinInvite = vi.fn(() => Promise.resolve(invite('abc')));
    const { app, replaceUrl, storage } = setup('?m=abc&x=1', memory(), {
      createGuest: () => Promise.resolve({ playerId: 2, token: 'tok' }),
      joinInvite,
    });
    await app.start();
    expect(app.screen.name).toBe('welcome');
    expect(app.pendingInvite).toBe('abc');
    // The code leaves the address bar, other parameters stay.
    expect(replaceUrl).toHaveBeenCalledWith('/?x=1');
    await app.register('Guest');
    expect(joinInvite).toHaveBeenCalledWith('tok', 'abc');
    expect(app.screen).toEqual({ name: 'invite', code: 'abc' });
    expect(app.pendingInvite).toBeNull();
    expect(storage.getItem(GUEST_STORAGE_KEY)).toContain('tok');
  });

  it('keeps the nick form and shows why when the nick is taken', async () => {
    const { app } = setup('', memory(), {
      createGuest: () => Promise.reject(new ApiError('conflict', 409)),
    });
    await app.start();
    await app.register('Taken');
    expect(app.screen.name).toBe('welcome');
    expect(app.notice).toBe('error.api.conflict');
  });

  it('goes straight to the menu with a saved guest, and checks it with the server', async () => {
    const storage = memory({ [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Old"}' });
    const { app } = setup('', storage, {
      me: () =>
        Promise.resolve({ player_id: 1, nick: 'Old', has_password: false, colour: 'lapis' }),
    });
    await app.start();
    expect(app.screen.name).toBe('menu');
    expect(app.guest?.nick).toBe('Old');
  });

  it('knows the colour of the player from the server and saves a new one (DEC-49)', async () => {
    const storage = memory({ [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Old"}' });
    const changeColour = vi.fn((_token: string, colour: string) =>
      Promise.resolve({ player_id: 1, nick: 'Old', has_password: false, colour }),
    );
    const { app } = setup('', storage, {
      me: () =>
        Promise.resolve({ player_id: 1, nick: 'Old', has_password: false, colour: 'glacier' }),
      changeColour: changeColour as Api['changeColour'],
    });
    await app.start();
    expect(app.colour).toBe('glacier');
    const pending = app.changeColour('violet');
    // Shown at once, before the server answers.
    expect(app.colour).toBe('violet');
    expect(await pending).toBeNull();
    expect(changeColour).toHaveBeenCalledWith('t', 'violet');
    expect(app.colour).toBe('violet');
  });

  it('puts the colour back and says why when the server refuses it', async () => {
    const storage = memory({ [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Old"}' });
    const { app } = setup('', storage, {
      me: () =>
        Promise.resolve({ player_id: 1, nick: 'Old', has_password: false, colour: 'shell' }),
      changeColour: () => Promise.reject(new ApiError('invalid', 422)),
    });
    await app.start();
    expect(await app.changeColour('madder')).toBe('error.api.invalid');
    expect(app.colour).toBe('shell');
  });

  it('settles on the answer to the latest of two quick choices', async () => {
    const storage = memory({ [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Old"}' });
    const answers: ((colour: string) => void)[] = [];
    const { app } = setup('', storage, {
      me: () =>
        Promise.resolve({ player_id: 1, nick: 'Old', has_password: false, colour: 'lapis' }),
      changeColour: (_token: string, colour: PlayerColour) =>
        new Promise((resolve) => {
          answers.push(() => {
            resolve({ player_id: 1, nick: 'Old', has_password: false, colour });
          });
        }),
    });
    await app.start();
    const first = app.changeColour('minium');
    const second = app.changeColour('glacier');
    answers[1]?.('glacier');
    await second;
    answers[0]?.('minium');
    await first;
    expect(app.colour).toBe('glacier');
  });

  it('keeps a colour the server puts off with 429 and sends it again after the wait', async () => {
    vi.useFakeTimers();
    try {
      const storage = memory({ [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Old"}' });
      const me = (colour: PlayerColour) => ({
        player_id: 1,
        nick: 'Old',
        has_password: false,
        colour,
      });
      const changeColour = vi.fn((_token: string, colour: PlayerColour) =>
        Promise.resolve(me(colour)),
      );
      changeColour.mockRejectedValueOnce(new ApiError('rate_limited', 429, 30));
      const { app } = setup('', storage, { me: () => Promise.resolve(me('lapis')), changeColour });
      await app.start();
      const pending = app.changeColour('violet');
      await vi.advanceTimersByTimeAsync(29_000);
      expect(app.colour).toBe('violet');
      expect(changeColour).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await pending).toBeNull();
      expect(changeColour).toHaveBeenCalledTimes(2);
      expect(app.colour).toBe('violet');
    } finally {
      vi.useRealTimers();
    }
  });

  it('forgets a guest the server does not know', async () => {
    const storage = memory({ [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Old"}' });
    const { app } = setup('', storage, {
      me: () => Promise.reject(new ApiError('unauthorized', 401)),
    });
    await app.start();
    expect(app.screen.name).toBe('welcome');
    expect(storage.getItem(GUEST_STORAGE_KEY)).toBeNull();
  });

  it('opens your own invite link as the waiting room instead of failing the join', async () => {
    const storage = memory({ [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Host"}' });
    const { app } = setup('?m=abc', storage, {
      me: () =>
        Promise.resolve({ player_id: 1, nick: 'Host', has_password: false, colour: 'lapis' }),
      joinInvite: () => Promise.reject(new ApiError('conflict', 409)),
      invite: () => Promise.resolve(invite('abc')),
    });
    await app.start();
    expect(app.screen).toEqual({ name: 'invite', code: 'abc' });
  });

  it('falls back to the menu with a message when the invite is full or gone', async () => {
    const storage = memory({ [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Me"}' });
    const full = setup('?m=abc', storage, {
      me: () => Promise.resolve({ player_id: 1, nick: 'Me', has_password: false, colour: 'lapis' }),
      joinInvite: () => Promise.reject(new ApiError('conflict', 409)),
      invite: () => Promise.reject(new ApiError('not_found', 404)),
    });
    await full.app.start();
    expect(full.app.screen.name).toBe('menu');
    expect(full.app.notice).toBe('error.invite.full');
    const gone = setup('?m=abc', storage, {
      me: () => Promise.resolve({ player_id: 1, nick: 'Me', has_password: false, colour: 'lapis' }),
      joinInvite: () => Promise.reject(new ApiError('not_found', 404)),
    });
    await gone.app.start();
    expect(gone.app.screen.name).toBe('menu');
    expect(gone.app.notice).toBe('error.api.not_found');
  });

  it('returns to the running match after a reload, before the invite and the menu (#189)', async () => {
    const storage = memory({ [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Me"}' });
    const joinInvite = vi.fn(() => Promise.resolve(invite('abc')));
    const activeMatch = vi.fn(() => Promise.resolve({ match_id: '42', map_id: 'pass' }));
    const { app } = setup('?m=abc', storage, {
      me: () => Promise.resolve({ player_id: 1, nick: 'Me', has_password: false, colour: 'lapis' }),
      activeMatch,
      joinInvite,
    });
    await app.start();
    expect(activeMatch).toHaveBeenCalledWith('t');
    expect(app.screen).toEqual({ name: 'match', matchId: '42', mapId: 'pass' });
    expect(joinInvite).not.toHaveBeenCalled();
    expect(app.pendingInvite).toBeNull();
  });

  it('opens the menu when there is no running match or the question fails', async () => {
    const storage = memory({ [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Me"}' });
    const me = () =>
      Promise.resolve({ player_id: 1, nick: 'Me', has_password: false, colour: 'lapis' as const });
    const none = setup('', storage, { me, activeMatch: () => Promise.resolve(null) });
    await none.app.start();
    expect(none.app.screen.name).toBe('menu');
    expect(none.app.activeMatch).toBeNull();
    const down = setup('', storage, {
      me,
      activeMatch: () => Promise.reject(new ApiError('network', 0)),
    });
    await down.app.start();
    expect(down.app.screen.name).toBe('menu');
  });

  it('remembers the running match for the menu and resumes it', async () => {
    const storage = memory({ [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Me"}' });
    const running = { match_id: '7', map_id: 'line3' };
    const activeMatch = vi
      .fn<() => Promise<typeof running | null>>()
      .mockResolvedValueOnce(null)
      .mockResolvedValue(running);
    const { app } = setup('', storage, {
      me: () => Promise.resolve({ player_id: 1, nick: 'Me', has_password: false, colour: 'lapis' }),
      activeMatch,
    });
    await app.start();
    expect(app.screen.name).toBe('menu');
    await app.refreshActiveMatch();
    expect(app.activeMatch).toEqual(running);
    app.resumeMatch(running);
    expect(app.screen).toEqual({ name: 'match', matchId: '7', mapId: 'line3' });
  });

  it('creates an invite and a bot match, and moves on to the right screens', async () => {
    const storage = memory({ [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Me"}' });
    const createBotMatch = vi.fn(() =>
      Promise.resolve({ match_id: 'm1', map_id: 'pass', level: 'hard' as const, player: 0 }),
    );
    const { app } = setup('', storage, {
      me: () => Promise.resolve({ player_id: 1, nick: 'Me', has_password: false, colour: 'lapis' }),
      createInvite: () => Promise.resolve(invite('xyz')),
      createBotMatch,
    });
    await app.start();
    await app.createInvite(NEW_MAP);
    expect(app.screen).toEqual({ name: 'invite', code: 'xyz' });
    await app.playBot('hard', 'pass');
    expect(createBotMatch).toHaveBeenCalledWith('t', 'hard', 'pass', expect.any(AbortSignal));
    expect(app.screen).toEqual({ name: 'match', matchId: 'm1', mapId: 'pass' });
  });

  it('the first match keeps its mark across a reload and marks the tutorial finished at its end (#806)', async () => {
    const storage = memory({ [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Me"}' });
    const api = {
      me: () =>
        Promise.resolve({
          player_id: 1,
          nick: 'Me',
          has_password: false,
          colour: 'lapis' as const,
        }),
      createBotMatch: vi.fn(() =>
        Promise.resolve({ match_id: 'm1', map_id: 'narrows', level: 'easy' as const, player: 0 }),
      ),
      activeMatch: () => Promise.resolve(null),
      // The server keeps the progress of the account: a new app on the same account reads it.
      tutorialProgress: () => Promise.resolve({ ...account }),
      saveTutorialFlags: (_token: string, flags: Record<string, unknown>) => {
        account = { ...account, ...flags };
        return Promise.resolve({ ...account });
      },
    } as const;
    let account: Record<string, unknown> = {
      done: [],
      offer_off: false,
      first_match: false,
      first_match_id: null,
      hints: [],
      hints_off: false,
    };
    const { app } = setup('', storage, api as unknown as Partial<Api>);
    await app.start();
    await app.playFirstMatch();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.createBotMatch).toHaveBeenCalledWith(
      't',
      'easy',
      'narrows',
      expect.any(AbortSignal),
    );
    expect(app.tutorial.isFirstMatch('m1')).toBe(true);
    // A reload: a new app on the same account still knows the match (its hints, its mark).
    const again = setup('', storage, api as unknown as Partial<Api>).app;
    await again.start();
    expect(again.tutorial.isFirstMatch('m1')).toBe(true);
    expect(again.tutorial.isFirstMatch('m2')).toBe(false);
    const end: MatchEndMsg = {
      type: 'match_end',
      tick: 9000,
      reason: 'timer',
      winner: 0,
      vp: [10, 4],
      rating: null,
      rated: false,
      unrated_reason: 'casual',
      calibration: null,
      stats: null,
    };
    again.finishMatch('m1', 'narrows', 0, end);
    expect(again.tutorial.current.firstMatch).toBe(true);
    expect(again.tutorial.isFirstMatch('m1')).toBe(false);
    // Another bot match is not the first match.
    again.finishMatch('m3', 'narrows', 0, end);
    expect(again.tutorial.current.firstMatchId).toBeNull();
  });

  it('Get the link asks for an invite on a map made for it (#919) and opens its waiting room', async () => {
    const createInvite = vi.fn(() => Promise.resolve(invite('new')));
    const storage = memory({ [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Old"}' });
    const { app } = setup('', storage, {
      me: () =>
        Promise.resolve({ player_id: 1, nick: 'Old', has_password: false, colour: 'lapis' }),
      createInvite,
    });
    await app.start();
    await app.createInvite();
    expect(createInvite).toHaveBeenCalledWith('t', NEW_MAP);
    expect(app.screen).toEqual({ name: 'invite', code: 'new' });
  });

  it('keeps a failed create or bot start on its screen and answers the line to show (#473)', async () => {
    const storage = memory({ [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Me"}' });
    const { app } = setup('', storage, {
      me: () => Promise.resolve({ player_id: 1, nick: 'Me', has_password: false, colour: 'lapis' }),
      createInvite: () => Promise.reject(new ApiError('unavailable', 503)),
      createBotMatch: () => Promise.reject(new ApiError('network', 0)),
    });
    await app.start();
    app.go({ name: 'menu', way: 'friend' });
    expect(await app.createInvite(RANDOM_POOL)).toBe('error.api.unavailable');
    expect(app.screen).toEqual({ name: 'menu', way: 'friend' });
    app.go({ name: 'menu', way: 'bot' });
    expect(await app.playBot('easy', NEW_MAP)).toBe('error.api.network');
    expect(app.screen).toEqual({ name: 'menu', way: 'bot' });
    expect(app.notice).toBeNull();
  });

  it('gives up a bot match that hangs while its map is drawn, and says the map took too long (#889)', async () => {
    const storage = memory({ [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Me"}' });
    const { app } = setup(
      '',
      storage,
      {
        me: () =>
          Promise.resolve({ player_id: 1, nick: 'Me', has_password: false, colour: 'lapis' }),
        // Like fetch: the request ends only when its signal is aborted.
        createBotMatch: (_token, _level, _pick, signal) =>
          new Promise((_resolve, reject) => {
            signal?.addEventListener('abort', () => {
              reject(new ApiError('network', 0));
            });
          }),
      },
      20,
    );
    await app.start();
    app.go({ name: 'menu', way: 'bot' });
    expect(await app.playBot('easy', NEW_MAP)).toBe('error.bot.slow');
    expect(app.screen).toEqual({ name: 'menu', way: 'bot' });
  });

  it('starts over from the menu when the session is lost during a create (401)', async () => {
    const storage = memory({ [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Me"}' });
    const { app } = setup('', storage, {
      me: () => Promise.resolve({ player_id: 1, nick: 'Me', has_password: false, colour: 'lapis' }),
      createInvite: () => Promise.reject(new ApiError('unauthorized', 401)),
    });
    await app.start();
    expect(await app.createInvite(NEW_MAP)).toBeNull();
    expect(app.screen.name).toBe('welcome');
    expect(app.notice).toBe('error.api.unauthorized');
  });

  it('"Back" from a replay opened on the result screen returns to that result screen (#259)', () => {
    const { app } = setup('');
    const end: MatchEndMsg = {
      type: 'match_end',
      tick: 100,
      reason: 'timer',
      winner: 0,
      vp: [3, 5],
      rating: null,
      rated: false,
      unrated_reason: 'casual',
      calibration: null,
      stats: null,
    };
    app.finishMatch('7', 'ridge', 0, end);
    const result = app.screen;
    app.openReplay('7');
    expect(app.screen).toMatchObject({ name: 'replay', matchId: '7' });
    app.closeReplay();
    expect(app.screen).toBe(result); // the same result: the verdict and the rating are not lost
  });

  it('"Back" from a replay opened from nowhere goes to the menu', () => {
    const { app } = setup('');
    app.go({ name: 'replay', matchId: '7' });
    app.closeReplay();
    expect(app.screen.name).toBe('welcome'); // no guest here: the nick form is the menu's stand-in
  });

  describe('accounts (#374)', () => {
    const me = (nick: string, hasPassword: boolean) => () =>
      Promise.resolve({ player_id: 1, nick, has_password: hasPassword, colour: 'lapis' as const });
    const saved = (storage: Storage): unknown =>
      JSON.parse(storage.getItem(GUEST_STORAGE_KEY) ?? 'null');

    it('login: keeps the token and the real nick of the account, then opens the menu', async () => {
      const login = vi.fn(() => Promise.resolve({ playerId: 1, token: 'fresh' }));
      const { app, storage } = setup('', memory(), {
        login,
        me: me('RealNick', true),
        activeMatch: () => Promise.resolve(null),
      });
      await app.start();
      expect(await app.login('realnick', 'a long password')).toBeNull();
      expect(login).toHaveBeenCalledWith('realnick', 'a long password');
      expect(app.guest).toEqual({ token: 'fresh', nick: 'RealNick', hasPassword: true });
      expect(saved(storage)).toEqual({ token: 'fresh', nick: 'RealNick', hasPassword: true });
      expect(app.screen.name).toBe('menu');
    });

    it('login: a wrong nick or password stays on the form and saves nothing', async () => {
      const { app, storage } = setup('', memory(), {
        login: () => Promise.reject(new ApiError('unauthorized', 401)),
      });
      await app.start();
      expect(await app.login('nick', 'bad password')).toEqual({ key: 'error.account.wrongLogin' });
      expect(app.guest).toBeNull();
      expect(app.screen.name).toBe('welcome');
      expect(storage.getItem(GUEST_STORAGE_KEY)).toBeNull();
    });

    it('login: an invite link opened before it is joined right after', async () => {
      const joinInvite = vi.fn(() => Promise.resolve(invite('abc')));
      const { app } = setup('?m=abc', memory(), {
        login: () => Promise.resolve({ playerId: 1, token: 'fresh' }),
        me: me('Nick', true),
        activeMatch: () => Promise.resolve(null),
        joinInvite,
      });
      await app.start();
      await app.login('Nick', 'a long password');
      expect(joinInvite).toHaveBeenCalledWith('fresh', 'abc');
      expect(app.screen).toEqual({ name: 'invite', code: 'abc' });
    });

    it('login: works with the typed nick when the nick lookup fails', async () => {
      const { app } = setup('', memory(), {
        login: () => Promise.resolve({ playerId: 1, token: 'fresh' }),
        me: () => Promise.reject(new ApiError('network', 0)),
        activeMatch: () => Promise.resolve(null),
      });
      await app.start();
      await app.login('Typed', 'a long password');
      expect(app.guest).toEqual({ token: 'fresh', nick: 'Typed', hasPassword: true });
    });

    it('registration: a guest, then its password; the NEW token is the one kept', async () => {
      const setPassword = vi.fn(() => Promise.resolve({ playerId: 2, token: 'renewed' }));
      const { app, storage } = setup('', memory(), {
        createGuest: () => Promise.resolve({ playerId: 2, token: 'first' }),
        setPassword,
        activeMatch: () => Promise.resolve(null),
      });
      await app.start();
      expect(await app.registerAccount('Newbie', 'a long password')).toBeNull();
      expect(setPassword).toHaveBeenCalledWith('first', 'a long password');
      expect(app.guest).toEqual({ token: 'renewed', nick: 'Newbie', hasPassword: true });
      expect(saved(storage)).toEqual({ token: 'renewed', nick: 'Newbie', hasPassword: true });
      expect(app.screen.name).toBe('menu');
    });

    it('registration: a taken nick fails before any password is sent', async () => {
      const setPassword = vi.fn();
      const { app, storage } = setup('', memory(), {
        createGuest: () => Promise.reject(new ApiError('conflict', 409)),
        setPassword,
      });
      await app.start();
      expect(await app.registerAccount('Taken', 'a long password')).toEqual({
        key: 'error.api.conflict',
      });
      expect(setPassword).not.toHaveBeenCalled();
      expect(storage.getItem(GUEST_STORAGE_KEY)).toBeNull();
      expect(app.screen.name).toBe('welcome');
    });

    it('registration: if only the password fails, the guest stays and the menu says so', async () => {
      const { app, storage } = setup('', memory(), {
        createGuest: () => Promise.resolve({ playerId: 2, token: 'first' }),
        setPassword: () => Promise.reject(new ApiError('rate_limited', 429, 60)),
        activeMatch: () => Promise.resolve(null),
      });
      await app.start();
      expect(await app.registerAccount('Newbie', 'a long password')).toBeNull();
      expect(app.guest).toEqual({ token: 'first', nick: 'Newbie', hasPassword: false });
      expect(saved(storage)).toEqual({ token: 'first', nick: 'Newbie', hasPassword: false });
      expect(app.screen.name).toBe('menu');
      expect(app.notice).toBe('error.account.registerNoPassword');
    });

    it('sets the password of a guest without an old one and saves the new token', async () => {
      const setPassword = vi.fn(() => Promise.resolve({ playerId: 1, token: 'renewed' }));
      const storage = memory({ [GUEST_STORAGE_KEY]: '{"token":"old","nick":"Me"}' });
      const { app } = setup('', storage, {
        me: me('Me', false),
        activeMatch: () => Promise.resolve(null),
        setPassword,
      });
      await app.start();
      expect(await app.setPassword('a long password', 'ignored')).toBeNull();
      expect(setPassword).toHaveBeenCalledWith('old', 'a long password', undefined);
      expect(app.guest).toEqual({ token: 'renewed', nick: 'Me', hasPassword: true });
      expect(saved(storage)).toEqual({ token: 'renewed', nick: 'Me', hasPassword: true });
    });

    it('changes the password with the old one; a wrong old one keeps the token', async () => {
      const setPassword = vi
        .fn<
          (
            token: string,
            password: string,
            old?: string,
          ) => Promise<{ playerId: number; token: string }>
        >()
        .mockRejectedValueOnce(new ApiError('wrong_password', 403))
        .mockResolvedValueOnce({ playerId: 1, token: 'renewed' });
      const storage = memory({
        [GUEST_STORAGE_KEY]: '{"token":"old","nick":"Me","hasPassword":true}',
      });
      const { app } = setup('', storage, {
        me: me('Me', true),
        activeMatch: () => Promise.resolve(null),
        setPassword,
      });
      await app.start();
      expect(await app.setPassword('another long one', 'wrong')).toEqual({
        key: 'error.api.wrong_password',
      });
      expect(app.guest?.token).toBe('old');
      expect(await app.setPassword('another long one', 'right one')).toBeNull();
      expect(setPassword).toHaveBeenLastCalledWith('old', 'another long one', 'right one');
      expect(app.guest?.token).toBe('renewed');
      expect(saved(storage)).toMatchObject({ token: 'renewed', hasPassword: true });
    });

    it('a password change with an unknown token forgets the guest', async () => {
      const storage = memory({ [GUEST_STORAGE_KEY]: '{"token":"old","nick":"Me"}' });
      const { app } = setup('', storage, {
        me: me('Me', false),
        activeMatch: () => Promise.resolve(null),
        setPassword: () => Promise.reject(new ApiError('unauthorized', 401)),
      });
      await app.start();
      expect(await app.setPassword('a long password', '')).toBeNull();
      expect(app.guest).toBeNull();
      expect(app.screen.name).toBe('welcome');
      expect(storage.getItem(GUEST_STORAGE_KEY)).toBeNull();
    });

    it('logout: the device forgets the token and shows the welcome screen', async () => {
      const storage = memory({
        [GUEST_STORAGE_KEY]: '{"token":"old","nick":"Me","hasPassword":true}',
      });
      const { app } = setup('', storage, {
        me: me('Me', true),
        activeMatch: () => Promise.resolve({ match_id: '1', map_id: 'pass' }),
      });
      await app.start();
      app.go({ name: 'menu' });
      app.logout();
      expect(app.guest).toBeNull();
      expect(app.activeMatch).toBeNull();
      expect(app.screen.name).toBe('welcome');
      expect(storage.getItem(GUEST_STORAGE_KEY)).toBeNull();
    });

    it('the token replaced by a login elsewhere is refused at the start: back to welcome with a note', async () => {
      const storage = memory({
        [GUEST_STORAGE_KEY]: '{"token":"stale","nick":"Me","hasPassword":true}',
      });
      const { app } = setup('', storage, {
        me: () => Promise.reject(new ApiError('unauthorized', 401)),
      });
      await app.start();
      expect(app.screen.name).toBe('welcome');
      expect(app.notice).toBe('error.api.unauthorized');
      expect(storage.getItem(GUEST_STORAGE_KEY)).toBeNull();
    });

    it('with the server unreachable at the start, the saved guest and its password flag stay', async () => {
      const storage = memory({
        [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Me","hasPassword":true}',
      });
      const { app } = setup('', storage, {
        me: () => Promise.reject(new ApiError('network', 0)),
        activeMatch: () => Promise.resolve(null),
      });
      await app.start();
      expect(app.guest).toEqual({ token: 't', nick: 'Me', hasPassword: true });
    });
  });
  describe('the main screen (#919)', () => {
    const saved = () =>
      memory({ [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Me","hasPassword":true}' });
    const me = () =>
      Promise.resolve({ player_id: 7, nick: 'Me', has_password: true, colour: 'lapis' as const });

    it('learns the own id and colour when the menu opens, and asks for no rating', async () => {
      const player = vi.fn(() => Promise.resolve({ player_id: 7 } as PlayerProfile));
      const { app } = setup('', saved(), {
        me,
        activeMatch: () => Promise.resolve(null),
        player,
      });
      await app.start();
      await app.refreshProfile();
      expect(app.playerId).toBe(7);
      expect(app.colour).toBe('lapis');
      expect(player).not.toHaveBeenCalled();
    });

    it('counts the queue ban from now, and a logout forgets it', async () => {
      const { app } = setup('', saved(), { me, activeMatch: () => Promise.resolve(null) });
      await app.start();
      const before = Date.now();
      app.banQueue(287);
      expect(app.queueBanUntil).toBeGreaterThanOrEqual(before + 287_000);
      expect(app.queueBanUntil).toBeLessThanOrEqual(Date.now() + 287_000);
      app.logout();
      expect(app.queueBanUntil).toBeNull();
      expect(app.playerId).toBeNull();
    });

    it('goes back to the plinth with the way of the place it left', async () => {
      const { app } = setup('', saved(), { me, activeMatch: () => Promise.resolve(null) });
      await app.start();
      app.menu('error.invite.expired', 'friend');
      expect(app.screen).toEqual({ name: 'menu', way: 'friend' });
      expect(app.notice).toBe('error.invite.expired');
      app.menu();
      expect(app.screen).toEqual({ name: 'menu' });
    });

    it('the rules and the password open over the screen and go back to it', async () => {
      const { app } = setup('', saved(), {
        me,
        activeMatch: () => Promise.resolve(null),
        map: () => Promise.reject(new ApiError('network', 0)),
        mapSummary: () => Promise.reject(new ApiError('network', 0)),
      });
      await app.start();
      app.openTutorial('match');
      app.openPage('rules');
      expect(app.screen).toEqual({ name: 'rules', back: { name: 'tutorial', sel: 'match' } });
      // "Back to chapters".
      app.closePage();
      expect(app.screen).toEqual({ name: 'tutorial', sel: 'match' });
      app.go({ name: 'menu', way: 'bot', start: 'normal' });
      app.openPage('password');
      expect(app.screen).toEqual({
        name: 'password',
        back: { name: 'menu', way: 'bot', start: 'normal' },
      });
      // Coming back does not start the bot offer again.
      app.closePage();
      expect(app.screen).toEqual({ name: 'menu', way: 'bot' });
      app.openAccountPage('settings');
      app.openPage('password');
      app.closePage();
      expect(app.screen.name).toBe('settings');
    });

    it('draws the bundled menu map behind the screens without a request (#474)', async () => {
      const maps = vi.fn(() => Promise.resolve([]));
      const { app } = setup('', memory(), { maps });
      expect(app.backdrop.meta.name).toBe('marches');
      await app.start();
      expect(app.screen.name).toBe('welcome');
      expect(maps).not.toHaveBeenCalled();
    });
  });

  describe('the profile and the settings (#871, #919)', () => {
    async function inMenu(api: Partial<Api> = {}) {
      const storage = memory({ [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Old"}' });
      const { app } = setup('', storage, {
        me: () =>
          Promise.resolve({ player_id: 4, nick: 'Old', has_password: false, colour: 'lapis' }),
        activeMatch: () => Promise.resolve(null),
        ...api,
      });
      await app.start();
      return { app, storage };
    }

    it('opens from the current screen; the settings open from the profile and go back to it', async () => {
      const { app } = await inMenu();
      app.go({ name: 'menu', way: 'friend' });
      app.openAccountPage('profile');
      expect(app.screen).toEqual({ name: 'profile', back: { name: 'menu', way: 'friend' } });
      app.openAccountPage('settings');
      expect(app.screen).toEqual({
        name: 'settings',
        back: { name: 'profile', back: { name: 'menu', way: 'friend' } },
      });
      app.closeAccountPage();
      expect(app.screen).toEqual({ name: 'profile', back: { name: 'menu', way: 'friend' } });
      app.closeAccountPage();
      expect(app.screen).toEqual({ name: 'menu', way: 'friend' });
      app.go({ name: 'settings' });
      app.closeAccountPage();
      expect(app.screen).toEqual({ name: 'menu' });
    });

    it('a replay opened from the profile comes back to it', async () => {
      const { app } = await inMenu();
      app.openAccountPage('profile');
      app.openReplay('17');
      app.closeReplay();
      expect(app.screen).toEqual({ name: 'profile', back: { name: 'menu' } });
    });
  });
});

/** The tutorial's screens (#1104, docs/design/tutorial.md, section 1, round 7). */
describe('AppState: chapters', () => {
  const me = () =>
    Promise.resolve({ player_id: 1, nick: 'Me', has_password: false, colour: 'lapis' as const });
  const wire = (done: ChapterId[] = []) => ({
    done,
    offer_off: false,
    first_match: false,
    first_match_id: null,
    hints: [],
    hints_off: false,
  });
  const chapterMatch = vi.fn((_token: string, chapter: ChapterId) =>
    Promise.resolve({ match_id: `m-${chapter}`, map_id: 'tut-move', chapter }),
  );

  async function open(api: Partial<Api> = {}, tutorialTimeoutMs?: number): Promise<AppState> {
    const app = new AppState({
      api: {
        me,
        activeMatch: () => Promise.resolve(null),
        tutorialProgress: () => Promise.resolve(wire()),
        saveTutorialFlags: vi.fn(() => Promise.resolve(wire())),
        createTutorialMatch: chapterMatch,
        map: () => Promise.reject(new ApiError('network', 0)),
        mapSummary: () => Promise.reject(new ApiError('network', 0)),
        ...api,
      } as unknown as Api,
      storage: () => memory({ [GUEST_STORAGE_KEY]: '{"token":"t","nick":"Me"}' }),
      location: { search: '', pathname: '/', hash: '' },
      replaceUrl: vi.fn(),
      ...(tutorialTimeoutMs === undefined ? {} : { tutorialTimeoutMs }),
    });
    await app.start();
    return app;
  }

  it('the popup starts chapter I at once, without the chapter select', async () => {
    const app = await open();
    app.offer = true;
    expect(await app.acceptOffer(true)).toBeNull();
    expect(app.offer).toBe(false);
    expect(app.tutorial.current.offerOff).toBe(true);
    expect(app.screen).toEqual({
      name: 'match',
      matchId: 'm-units',
      mapId: 'tut-move',
      chapter: 'units',
    });
  });

  it('the popup stays with the line of a failure, and "Not now" still closes it', async () => {
    const app = await open({
      createTutorialMatch: () => Promise.reject(new ApiError('full', 503)),
    });
    app.offer = true;
    expect(await app.acceptOffer(false)).toBe('error.api.full');
    expect(app.offer).toBe(true);
    expect(app.screen.name).toBe('menu');
    app.dismissOffer(false);
    expect(app.offer).toBe(false);
    expect(app.tutorial.current.offerOff).toBe(false);
  });

  it('a failed start stays on its screen: the network, a match that still runs', async () => {
    let error = new ApiError('network', 0);
    const app = await open({ createTutorialMatch: () => Promise.reject(error) });
    app.openTutorial('units');
    expect(await app.startSeat('units')).toBe('error.api.network');
    error = new ApiError('conflict', 409);
    expect(await app.startSeat('units')).toBe('error.tutorial.running');
    expect(app.screen).toEqual({ name: 'tutorial', sel: 'units' });
  });

  it('gives up a start that hangs', async () => {
    const app = await open(
      {
        createTutorialMatch: (_token, _chapter, signal) =>
          new Promise((_resolve, reject) => {
            signal?.addEventListener('abort', () => {
              reject(new ApiError('network', 0));
            });
          }),
      },
      20,
    );
    app.openTutorial();
    expect(await app.startSeat('units')).toBe('error.api.network');
    expect(app.screen.name).toBe('tutorial');
  });

  it('"All chapters" tells a chapter done for the first time, once', async () => {
    const app = await open();
    await app.startChapter('units');
    app.chapterDone('units');
    app.leaveChapter('units');
    expect(app.screen).toEqual({ name: 'tutorial', justDone: 'units' });
    // The rules and back: the seal is not pressed again.
    app.openPage('rules');
    app.closePage();
    expect(app.screen).toEqual({ name: 'tutorial' });
    // Played again: nothing new opened, so nothing is told.
    await app.startChapter('units');
    app.chapterDone('units');
    app.leaveChapter('units');
    expect(app.screen).toEqual({ name: 'tutorial' });
  });

  it('a chapter left or lost on the way is chosen again', async () => {
    const app = await open({ tutorialProgress: () => Promise.resolve(wire(['units'])) });
    await app.startChapter('economy');
    app.leaveChapter('economy');
    expect(app.screen).toEqual({ name: 'tutorial', sel: 'economy' });
  });

  it('the rules come back to the chapter that was chosen', async () => {
    const app = await open();
    app.openTutorial();
    app.chooseSeat('defence');
    app.openAccountPage('profile');
    app.closePage();
    expect(app.screen).toEqual({ name: 'tutorial', sel: 'defence' });
  });

  it('takes the map of the first match from the server, once', async () => {
    const file = { meta: { name: 'narrows' } } as MapFile;
    const map = vi.fn(() => Promise.resolve(file));
    const app = await open({
      map,
      mapSummary: () => Promise.resolve({ background_url: '/bg.webp' } as MapSummary),
    });
    app.openTutorial();
    await vi.waitFor(() => {
      expect(app.firstMatchMap).toEqual({ file, ground: '/bg.webp' });
    });
    app.openTutorial();
    expect(map).toHaveBeenCalledExactlyOnceWith('narrows');
  });
});
