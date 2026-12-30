/**
 * The HTTP API of the server (ID-01, SRV-05, SRV-06, LOB-01, MM-01, maps) as plain async functions. Types come
 * from `api.gen.ts` (generated from the FastAPI OpenAPI document, never edited by hand).
 * Plain TypeScript, no Svelte state. The token goes in the `Authorization` header only.
 */
import type { components } from '../api.gen.ts';
import type { MapFile, RulesetPublic } from '../protocol.gen.ts';

type Schemas = components['schemas'];
export type Invite = Schemas['InviteOut'];
export type ActiveMatch = Schemas['ActiveMatch'];
export type BotMatch = Schemas['BotMatchOut'];
export type TutorialMatch = Schemas['TutorialMatchOut'];
export type TutorialProgressWire = Schemas['TutorialProgress'];
export type TutorialFlagsWire = Schemas['TutorialFlags'];
export type LobbyEntry = Schemas['LobbyEntry'];
export type QueueStatus = Schemas['QueueStatus'];
export type MapSummary = Schemas['MapSummary'];

/**
 * The map choice of a new match: a map id, or where the server takes one (no map id starts with
 * `?`): a map made for this match (#884), the default of every unrated match; a random pool map;
 * a random stored generated map (#771).
 */
export const NEW_MAP = '?new';
export const RANDOM_POOL = '?pool';
export const RANDOM_GENERATED = '?generated';
type MapSource = NonNullable<Schemas['CreateMatch']['map_source']>;

const SOURCES: Readonly<Record<string, MapSource>> = {
  [NEW_MAP]: 'new',
  [RANDOM_POOL]: 'pool',
  [RANDOM_GENERATED]: 'generated',
};

/** The body fields of a choice: `map_source`, unless a map is named (the server refuses both). */
function mapChoice(pick: string): { map_id?: string; map_source?: MapSource } {
  const source = SOURCES[pick];
  return source === undefined ? { map_id: pick } : { map_source: source };
}
export type Leaderboard = Schemas['Leaderboard'];
export type PlayerProfile = Schemas['PlayerProfile'];
export type MatchEntry = Schemas['MatchEntry'];
export type ReplayLinkState = Schemas['ReplayLinkState'];
export type RecordTally = Schemas['Record'];
export type BotLevel = Schemas['CreateBotMatch']['level'];
export const BOT_LEVELS: readonly BotLevel[] = ['easy', 'normal', 'hard', 'expert'];

export type ApiErrorCode =
  /** 401: the token is unknown (the guest was removed): the saved identity is useless. */
  | 'unauthorized'
  /** 403: the account is blocked by the operator (MOD-01). */
  | 'blocked'
  /** 403 `wrong password`: the old password of a password change is wrong (#374). */
  | 'wrong_password'
  /** 404: no such invite, expired, or not yours; not in the matchmaking queue. */
  | 'not_found'
  /** 409: nick taken, own invite, invite full, waiting for the second player, bot match running. */
  | 'conflict'
  /** 422: nick, map or password rejected. */
  | 'invalid'
  /** 429: too many guests, matches created, nick or password changes, logins (MOD-01, #374). */
  | 'rate_limited'
  /** 429 with a `QueueBan` body: banned from the matchmaking queue for repeated resigns (DEC-34). */
  | 'queue_banned'
  /** 503: no maps or the server is restarting. */
  | 'unavailable'
  /** 503 "server is full" or "server is busy" (a cap of running matches #412, all password hashers busy): try again in a minute. */
  | 'full'
  /** The request did not reach the server, or the answer was not understood. */
  | 'network'
  | 'server';

export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    readonly status: number,
    /** 429, 503: seconds to wait, from `Retry-After` (or the ban body), when the server named them. */
    readonly retryAfterS: number | null = null,
  ) {
    super(`api error: ${code} (${String(status)})`);
    this.name = 'ApiError';
  }
}

const STATUS_CODES: Readonly<Record<number, ApiErrorCode>> = {
  401: 'unauthorized',
  403: 'blocked',
  404: 'not_found',
  409: 'conflict',
  422: 'invalid',
  429: 'rate_limited',
  503: 'unavailable',
};

/** `Retry-After` in seconds: the HTTP-date form is not used by the server and counts as unknown. */
export function parseRetryAfter(header: string | null): number | null {
  if (header === null || !/^\d+$/.test(header.trim())) return null;
  const seconds = Number(header);
  return seconds > 0 ? seconds : null;
}

/** The error of a failed response; the body only tells some 403 and 429 answers apart. */
async function errorOf(response: Response): Promise<ApiError> {
  let code = STATUS_CODES[response.status] ?? 'server';
  let retryAfter =
    response.status === 429 || response.status === 503
      ? parseRetryAfter(response.headers.get('Retry-After'))
      : null;
  if (response.status === 503) {
    // The 503 bodies differ: a full or busy server says so, a restarting one has no maps or says "restarting".
    try {
      const body = (await response.json()) as { detail?: unknown };
      if (typeof body.detail === 'string' && /^server is (full|busy)\b/.test(body.detail)) {
        code = 'full';
      }
    } catch {
      // No readable body: a plain 503 is the server not being ready.
    }
  } else if (response.status === 403) {
    try {
      const body = (await response.json()) as { detail?: unknown };
      if (body.detail === 'wrong password') code = 'wrong_password';
    } catch {
      // No readable body: a plain 403 is the blocked account.
    }
  } else if (response.status === 429) {
    // A queue ban carries `{"detail": {"code": "queue_banned", "retry_after_s": N}}` (DEC-34).
    try {
      const body = (await response.json()) as { detail?: Partial<Schemas['QueueBan']> | string };
      const detail = body.detail;
      if (typeof detail === 'object' && detail.code === 'queue_banned') {
        code = 'queue_banned';
        if (typeof detail.retry_after_s === 'number' && detail.retry_after_s > 0) {
          retryAfter = detail.retry_after_s;
        }
      }
    } catch {
      // Only `Retry-After`: the entry rate limit.
    }
  }
  return new ApiError(code, response.status, retryAfter);
}

/** How often `patiently` sends again before it gives up. */
const PATIENT_RETRIES = 5;

/**
 * Sends a small change of the account and, when the server puts it off (429, or 503 "busy"), sends
 * it again after `Retry-After`: the change is not lost (#1215). `wanted` is asked after each wait:
 * false (a newer change, another account) gives up with the last error, as any other error does.
 */
export async function patiently<T>(send: () => Promise<T>, wanted: () => boolean): Promise<T> {
  for (let left = PATIENT_RETRIES; ; left--) {
    try {
      return await send();
    } catch (error) {
      const putOff =
        error instanceof ApiError && (error.code === 'rate_limited' || error.code === 'full');
      if (!putOff || left === 0) throw error;
      const waitMs = (error.retryAfterS ?? 1) * 1000;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      if (!wanted()) throw error;
    }
  }
}

export interface Guest {
  playerId: number;
  token: string;
}

export class Api {
  readonly #fetch: typeof fetch;

  constructor(fetchFn: typeof fetch = (...args) => fetch(...args)) {
    this.#fetch = fetchFn;
  }

  async createGuest(nick: string): Promise<Guest> {
    const body = await this.#request<Schemas['GuestCreated']>('POST', '/api/guest', null, { nick });
    return { playerId: body.player_id, token: body.token };
  }

  /** Log in with nick and password (#374). The previous token of the player stops working. */
  async login(nick: string, password: string): Promise<Guest> {
    const body = await this.#request<Schemas['GuestCreated']>('POST', '/api/login', null, {
      nick,
      password,
    });
    return { playerId: body.player_id, token: body.token };
  }

  /**
   * Set the password of a guest, or change it (`oldPassword` is needed then). The answer carries a
   * NEW token and the old one is dead at once: the caller must store the new one (#374).
   */
  async setPassword(token: string, password: string, oldPassword?: string): Promise<Guest> {
    const body = await this.#request<Schemas['GuestCreated']>(
      'POST',
      '/api/account/password',
      token,
      { password, ...(oldPassword === undefined ? {} : { old_password: oldPassword }) },
    );
    return { playerId: body.player_id, token: body.token };
  }

  /** The player of a saved token; `unauthorized` if the server does not know it any more. */
  me(token: string): Promise<Schemas['Me']> {
    return this.#request('GET', '/api/me', token);
  }

  /**
   * Set the colour the player asks for in the next matches (DEC-49): one of the set, `invalid`
   * (422) otherwise. A running match keeps the colours it started with.
   */
  changeColour(token: string, colour: Schemas['PlayerColour']): Promise<Schemas['Me']> {
    return this.#request('PUT', '/api/me/colour', token, { colour });
  }

  /** The running match of the guest (after a page reload or in another tab), `null` if none. */
  activeMatch(token: string): Promise<ActiveMatch | null> {
    return this.#request('GET', '/api/me/active-match', token);
  }

  /** The top 100 (LB-01, #78). Public: no token; a 429 is the per-IP limit of public reads. */
  leaderboard(signal?: AbortSignal): Promise<Leaderboard> {
    return this.#request('GET', '/api/leaderboard', null, undefined, signal);
  }

  /**
   * The profile of a player, a guest or an account (LB-01, #78); `not_found` for an unknown or
   * blocked one. The token is optional: with it the replay links of the caller's own unrated
   * matches open, for anyone else those are `private`.
   */
  player(id: number, token: string | null, signal?: AbortSignal): Promise<PlayerProfile> {
    return this.#request('GET', `/api/players/${String(id)}`, token, undefined, signal);
  }

  maps(): Promise<MapSummary[]> {
    return this.#request('GET', '/api/maps', null);
  }

  /** The public numbers of the main ruleset, without map tempo: the rules reference (#806). */
  ruleset(): Promise<RulesetPublic> {
    return this.#request('GET', '/api/ruleset', null);
  }

  map(id: string): Promise<MapFile> {
    return this.#request('GET', `/api/maps/${encodeURIComponent(id)}`, null);
  }

  /** What the list says of a map, for any map the server serves, a per-match one too (#884). */
  mapSummary(id: string): Promise<MapSummary> {
    return this.#request('GET', `/api/maps/${encodeURIComponent(id)}/summary`, null);
  }

  /** The vector file of a map's geography, at the URL its summary states (`geo_url`). */
  mapGeo(url: string): Promise<unknown> {
    return this.#request('GET', url, null);
  }

  createInvite(token: string, pick: string, isPublic = false): Promise<Invite> {
    return this.#request('POST', '/api/matches', token, {
      ...mapChoice(pick),
      ...(isPublic ? { public: true } : {}),
    });
  }

  /** Open public matches of other players (LOB-01). */
  async lobby(token: string, signal?: AbortSignal): Promise<LobbyEntry[]> {
    return (await this.#request<Schemas['LobbyOut']>('GET', '/api/lobby', token, undefined, signal))
      .matches;
  }

  /** Leave the waiting room: the server drops an invite that has not started. */
  async cancelInvite(token: string, code: string): Promise<void> {
    await this.#request('DELETE', `/api/matches/${encodeURIComponent(code)}`, token);
  }

  invite(token: string, code: string, signal?: AbortSignal): Promise<Invite> {
    return this.#request(
      'GET',
      `/api/matches/${encodeURIComponent(code)}`,
      token,
      undefined,
      signal,
    );
  }

  joinInvite(token: string, code: string): Promise<Invite> {
    return this.#request('POST', `/api/matches/${encodeURIComponent(code)}/join`, token);
  }

  readyInvite(token: string, code: string): Promise<Invite> {
    return this.#request('POST', `/api/matches/${encodeURIComponent(code)}/ready`, token);
  }

  /** Enter the matchmaking queue (MM-01); the status if already in it. */
  joinQueue(token: string, signal?: AbortSignal): Promise<QueueStatus> {
    return this.#request('POST', '/api/queue', token, undefined, signal);
  }

  /** The queue status; `not_found` once the player is out of the queue. Also the heartbeat. */
  queueStatus(token: string, signal?: AbortSignal): Promise<QueueStatus> {
    return this.#request('GET', '/api/queue', token, undefined, signal);
  }

  /** Confirm the found opponent; the second confirmation starts the match. */
  confirmQueue(token: string): Promise<QueueStatus> {
    return this.#request('POST', '/api/queue/confirm', token);
  }

  /** Leave the queue, or decline the found opponent. */
  async leaveQueue(token: string): Promise<void> {
    await this.#request('DELETE', '/api/queue', token);
  }

  /**
   * Starts a bot match. The server answers once the map is there: a new map takes a few seconds,
   * at most about a minute (#884); `signal` gives up earlier.
   */
  createBotMatch(
    token: string,
    level: BotLevel,
    pick: string,
    signal?: AbortSignal,
  ): Promise<BotMatch> {
    return this.#request('POST', '/api/bot-matches', token, { level, ...mapChoice(pick) }, signal);
  }

  /** A tutorial chapter (#806): a scripted match on its map; 503 when the server has no tutorial. */
  createTutorialMatch(
    token: string,
    chapter: Schemas['ChapterId'],
    signal?: AbortSignal,
  ): Promise<TutorialMatch> {
    return this.#request('POST', '/api/tutorial-matches', token, { chapter }, signal);
  }

  /** The tutorial progress of the account (a guest has its own; #806, section 7.8). */
  tutorialProgress(token: string): Promise<TutorialProgressWire> {
    return this.#request('GET', '/api/me/tutorial', token);
  }

  /** Replaces the interface flags of the progress; the chapters done stay the server's. */
  saveTutorialFlags(token: string, flags: TutorialFlagsWire): Promise<TutorialProgressWire> {
    return this.#request('PUT', '/api/me/tutorial', token, flags);
  }

  /**
   * A report of the client diagnostics into the server log (#810, `diagnostics.ts`): `true` when
   * the server took it, never throws. `keepalive` lets a report sent while the page closes finish.
   */
  async clientLog(
    token: string,
    report: Schemas['ClientReport'],
    keepalive = false,
  ): Promise<boolean> {
    try {
      const response = await this.#fetch('/api/client-log', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(report),
        keepalive,
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  async #request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    token: string | null,
    body?: unknown,
    /** Aborts the request (a poll that took too long): it ends as a `network` error. */
    signal?: AbortSignal,
  ): Promise<T> {
    const headers: Record<string, string> = {};
    if (token !== null) headers['Authorization'] = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let response: Response;
    try {
      response = await this.#fetch(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        ...(signal === undefined ? {} : { signal }),
      });
    } catch {
      throw new ApiError('network', 0);
    }
    if (!response.ok) {
      throw await errorOf(response);
    }
    if (response.status === 204) return undefined as T;
    try {
      return (await response.json()) as T;
    } catch {
      throw new ApiError('network', response.status);
    }
  }
}
