/**
 * The coach of a tutorial chapter (`docs/design/tutorial.md`, sections 4.0 and 7.7): which card
 * shows, what is shown and what is allowed, from the `tutorial` messages of the server. The server
 * walks the beats (triggers, pauses, locks, the goal); the client only walks the UI beats (a
 * selection, between two server beats) and the clicks of an order (`UiFacts`), and keeps the last
 * card of a goal before the result. No rule is decided here (`AGENTS.md` 7.1).
 *
 * `current` is replaced on a change only (a beat, a pause, a selection that starts a UI beat), not
 * per snapshot: the HUD and the map read it once per beat.
 *
 * Review 4 (#1047): a beat shows only once the map has drawn its tick (`TutorialMsg.tick`, P1: the
 * card speaks about what is seen; the map reports its tick through `onRender`); a card goes once
 * the player did what it asks (P2: the click of a stop, or the orders it asks for standing); a
 * focus beat shows no card, only the places it lights (P5).
 *
 * Review 5 (#1054): the chapter's `always` commands are allowed at every beat (the stance after
 * chapter III), and the chapter's clock (IV.10) is the tick it runs out (`clockEnd`).
 *
 * #1092: a stop goes on with a click anywhere; an order of several clicks keeps one card, whose
 * marks move to the next click; a text beside the running game goes at its own end (`ended`).
 */
import type {
  Allow,
  Area,
  Beat,
  Chapter,
  Command,
  HudPiece,
  Mark,
  MenuItem,
  Stance,
  TutorialMsg,
  UiFlag,
} from '../protocol.gen.ts';
import { admits, commandAllowed, type AllowContext, type CommandFacts } from './allow.ts';
import { beatAt, nodeNamed } from './chapters.ts';
import type { StepPlaces } from '../match/orderController.ts';
import { allowOf, gateOf, gateWith, NO_GATE, type Gate } from './gate.ts';

/** The card on screen. */
export interface CoachCard {
  /** The beat shown (a UI beat the client walked included). */
  readonly id: string;
  /** The dictionary key of its text, `tutorial.<chapter>.<beat>`. */
  readonly key: string;
  /** 1-based place among the chapter's beats (the step lozenges); 0 for the failure card. */
  readonly step: number;
  readonly steps: number;
  /** The failure card (IV.F): "Try again" in its head instead of the steps. */
  readonly fail: boolean;
  /** What is lit now: the marks of the whole card and those of the next click of its order. */
  readonly marks: readonly Mark[];
  /** The marks of all its clicks: the card stays clear of the ones to come too. */
  readonly allMarks: readonly Mark[];
  /** What the card is about without a mark on it. */
  readonly subjects: readonly Mark[];
  /** The terrains it speaks of (I.7). */
  readonly areas: readonly Area[];
  /** The next click of an order of several, from 1. */
  readonly click: number;
  /** A click anywhere goes on: a `continue` pause, or the last card of a goal (A1.5). */
  readonly canContinue: boolean;
}

/** What the player has open or selected: which click of an order comes next (nodes by id). */
export interface UiFacts {
  /** The node the selected own group stands in; null: none, or it walks. */
  readonly group: number | null;
  /** The node whose menu is open. */
  readonly menu: number | null;
  /** The node a road is being picked for ("Fortify road"). */
  readonly fort: number | null;
  /** The stance menu is open. */
  readonly stance: boolean;
}

const NO_FACTS: UiFacts = { group: null, menu: null, fort: null, stance: false };

export interface CoachView {
  readonly card: CoachCard | null;
  /** A focus phase (P5): no card, the map lights these places; null otherwise. */
  readonly focus: readonly Mark[] | null;
  /** The simulation waits for the card (Continue shows, nothing moves behind it). */
  readonly paused: boolean;
  /** The pieces shown. */
  readonly gate: Gate;
  /** The `allow` in force and the server's counts of it. */
  readonly allow: readonly Allow[];
  readonly used: readonly number[];
  /** The goal holds: the chapter ends with the next tick. */
  readonly done: boolean;
  /** The tick the chapter's clock runs out (IV.10), or null: the match timer shows the time to it. */
  readonly clockEnd: number | null;
  /** The chapter ended because its clock ran out: won by VP (the Seal says so). */
  readonly byClock: boolean;
  /** Bumped whenever another card shows: the card and the marks start their motion again. */
  readonly seq: number;
}

export interface CoachOptions {
  /** The click of a `continue` card: the `resume` message. */
  resume: () => void;
  /** The places of the chapter's map and the node an own group stands in. */
  context: AllowContext;
  /**
   * A beat whose tick the map has not drawn after this long (ms) shows anyway: a map that draws
   * nothing (no WebGL) never holds the chapter. Default `BEAT_FALLBACK_MS`.
   */
  fallbackMs?: number;
}

/** How long a beat waits for the map to draw its tick before it shows anyway (ms). */
export const BEAT_FALLBACK_MS = 3000;
/** An order lets its group go too: so long the server may take to say that it stands, ms. */
export const LET_GO_MS = 700;

/**
 * The orders of `allow` that stand: the accepted commands of every entry, a cancel taking one back
 * (I.5: the army sent, called back, sent again).
 */
export function standingOrders(allow: readonly Allow[], used: readonly number[]): number {
  let n = 0;
  allow.forEach((entry, i) => {
    const count = used[i] ?? 0;
    n += entry.cancel_order != null ? -count : count;
  });
  return n;
}

/**
 * The events that are the walk of the player's own order (A2.3: the first recruit's walk is paid):
 * a card with no pause that begins on one answers the order, like one that begins on its
 * acceptance (A1.3, IV.4).
 */
const ORDER_WALK_EVENTS: readonly string[] = ['rally_walk_paid'];

/** The beat begins with the player's order accepted, or with the walk that order starts. */
function answersOrder(beat: Beat): boolean {
  const on = beat.on;
  return on.accepted != null || (on.event != null && ORDER_WALK_EVENTS.includes(on.event));
}

/** The beats of a chapter that show a card (a focus beat does not): the step lozenges. */
function cardBeats(chapter: Chapter): readonly Beat[] {
  return chapter.beats.filter((b) => b.focus == null);
}

/** A selection the UI beats look at: the node the selected own group stands in, or none. */
export type SelectedGroup = { readonly node: number | null } | null;

export class TutorialCoach {
  readonly chapter: Chapter;
  current = $state.raw<CoachView>({
    card: null,
    focus: null,
    paused: false,
    gate: NO_GATE,
    allow: [],
    used: [],
    done: false,
    clockEnd: null,
    byClock: false,
    seq: 0,
  });
  /** Bumped when a control or a command was refused by the lock: the action line pulses. */
  pulse = $state(0);
  /** The result (Seal) shows: the goal held, the match ended and the last card was continued. */
  sealed = $state(false);

  readonly #o: CoachOptions;
  /** The latest message of the server. */
  #msg: TutorialMsg | null = null;
  /** The message whose beat is shown: the latest once the map has drawn its tick. */
  #shown: TutorialMsg | null = null;
  /** The tick the map has drawn (the base snapshot of its frame). */
  #rendered = -Infinity;
  #fallback: ReturnType<typeof setTimeout> | undefined;
  #letGo: ReturnType<typeof setTimeout> | undefined;
  /** What is open or selected now. */
  #facts: UiFacts = NO_FACTS;
  /** The UI beat shown between two server beats (a selection), or null. */
  #uiBeat: string | null = null;
  /** The last main beat the server named: a failure card does not move it. */
  #lastMain: string | null = null;
  /** The pieces the failure beats seen in this session unlocked. */
  #failUi: UiFlag[] = [];
  #seq = 0;
  #cardId: string | null = null;
  #ended = false;
  #goalContinued = false;

  constructor(chapter: Chapter, options: CoachOptions) {
    this.chapter = chapter;
    this.#o = options;
    this.#publish();
  }

  /** A `tutorial` message of the server. */
  onMessage(msg: TutorialMsg): void {
    this.#msg = msg;
    this.#settle();
  }

  /**
   * The map drew the snapshot of `tick` (every frame; cheap when nothing waits): a beat waiting
   * for its tick shows now.
   */
  onRender(tick: number): void {
    if (tick <= this.#rendered) return;
    this.#rendered = tick;
    const msg = this.#msg;
    if (msg !== null && msg !== this.#shown && msg.tick <= tick) this.#settle();
  }

  /** The beat of the latest message shows when the map has drawn its tick (or the wait ran out). */
  #settle(force = false): void {
    const msg = this.#msg;
    if (msg === null) return;
    const sameBeat = this.#shown !== null && this.#shown.beat === msg.beat;
    if (!sameBeat && !force && msg.tick > this.#rendered) {
      clearTimeout(this.#fallback);
      this.#fallback = setTimeout(() => {
        if (this.#msg === msg) this.#settle(true);
      }, this.#o.fallbackMs ?? BEAT_FALLBACK_MS);
      // The pause and the locks are the server's now; the card waits.
      this.#publish();
      return;
    }
    clearTimeout(this.#fallback);
    const beatChanged = this.#shown?.beat !== msg.beat;
    this.#shown = msg;
    if (beatChanged) {
      this.#uiBeat = null;
      this.#keep();
    }
    const at = beatAt(this.chapter, msg.beat);
    if (at !== null && !at.fail) this.#lastMain = msg.beat;
    if (at?.fail === true && beatChanged) this.#failUi = [...this.#failUi, ...(at.beat.ui ?? [])];
    this.#publish();
  }

  /**
   * The selection changed: a UI beat after the current one begins when the selected own group
   * stands where its trigger says (any own group when it names none). It stays until the server
   * names another beat, or until the group it names is let go and no order came of it: then the
   * card before it asks for the group again.
   */
  onSelection(selected: SelectedGroup): void {
    const named = this.chapter.beats.find((b) => b.id === this.#uiBeat)?.on.group;
    if (named != null) {
      if (selected?.node === nodeNamed(this.#o.context.map, named)) this.#keep();
      else
        this.#letGo ??= setTimeout(() => {
          this.#letGo = undefined;
          if (this.current.card === null) return;
          this.#uiBeat = null;
          this.#publish();
        }, LET_GO_MS);
      return;
    }
    if (this.#uiBeat !== null || selected === null || this.#shown === null) return;
    const after = beatAt(this.chapter, this.#lastMain);
    if (after === null) return;
    const next = this.chapter.beats[after.index + 1];
    if (next?.on.ui !== 'select') return;
    const want = next.on.group;
    if (want !== null && want !== undefined) {
      if (selected.node === null || nodeNamed(this.#o.context.map, want) !== selected.node) return;
    }
    this.#uiBeat = next.id;
    this.#publish();
  }

  /** The group of the UI beat is selected again, or another beat came. */
  #keep(): void {
    clearTimeout(this.#letGo);
    this.#letGo = undefined;
  }

  /** What is open or selected changed: the marks of an order of several clicks move on or back. */
  onFacts(facts: UiFacts): void {
    const was = this.#facts;
    this.#facts = facts;
    if (
      was.group === facts.group &&
      was.menu === facts.menu &&
      was.fort === facts.fort &&
      was.stance === facts.stance
    )
      return;
    const card = this.current.card;
    if (card !== null && this.#clickOf(card.allMarks) !== card.click) this.#publish();
  }

  /** The next click of an order: the first one whose thing is not selected or open yet. */
  #clickOf(marks: readonly Mark[]): number {
    const last = Math.max(1, ...marks.map((mark) => mark.click ?? 1));
    let click = 1;
    while (click < last && marks.some((mark) => mark.click === click && this.#clicked(mark)))
      click += 1;
    return click;
  }

  /** The thing of a mark was clicked: its group is selected, its menu open, its road being picked. */
  #clicked(mark: Mark): boolean {
    const facts = this.#facts;
    const at = (name: string | null | undefined, node: number | null): boolean =>
      name != null && node !== null && nodeNamed(this.#o.context.map, name) === node;
    if (mark.group != null) return at(mark.group, facts.group);
    if (mark.node != null) return at(mark.node, facts.menu) || at(mark.node, facts.fort);
    if (mark.menu === 'fortify') return at(mark.at, facts.fort);
    return mark.hud === 'stance' && facts.stance;
  }

  /** How long the picture runs on at the stop `msg` begins, ticks (`Beat.still`); null: to its end. */
  stillOf(msg: TutorialMsg): number | null {
    return beatAt(this.chapter, msg.beat)?.beat.still ?? null;
  }

  /** The click of a stop: the server resumes; on the last card of a goal the result shows. */
  continue(): void {
    const card = this.current.card;
    if (card === null || !card.canContinue) return;
    const beat = beatAt(this.chapter, card.id)?.beat;
    if (beat?.with_goal === true && this.current.done) {
      this.#goalContinued = true;
      if (this.#ended) this.sealed = true;
      this.#publish();
      return;
    }
    this.#o.resume();
  }

  /**
   * The match ended with the goal: the result shows now, or after Continue on a card that fires
   * with the goal (A1.5).
   */
  finish(): void {
    this.#ended = true;
    // The match is over, so the map draws no later tick: a beat still waiting for its tick shows
    // now. A1.5 begins one tick before the end and the map stays two ticks behind the last
    // snapshot, so without this the result covered it (#1075).
    if (this.#msg !== null && this.#msg !== this.#shown) this.#settle(true);
    const card = this.current.card;
    const beat = card === null ? undefined : beatAt(this.chapter, card.id)?.beat;
    if (beat?.with_goal === true && !this.#goalContinued) {
      this.#publish();
      return;
    }
    this.sealed = true;
  }

  /** A control or a command the beat does not allow was used: the action line pulses. */
  refused(): void {
    this.pulse += 1;
  }

  /** The piece is shown. */
  shows(flag: UiFlag): boolean {
    return this.current.gate.has(flag);
  }

  /** The command is allowed now (leaving always is, and the chapter's `always` commands). */
  allows(cmd: Command): boolean {
    const view = this.current;
    const always = this.chapter.always ?? [];
    return (
      commandAllowed(always, [], cmd, this.#o.context) ||
      commandAllowed(view.allow, view.used, cmd, this.#o.context)
    );
  }

  /** A command of these facts (unknown fields match any) is allowed now: a menu item's probe. */
  allowsFacts(facts: CommandFacts): boolean {
    const view = this.current;
    const map = this.#o.context.map;
    return (
      admits(this.chapter.always ?? [], [], facts, map) || admits(view.allow, view.used, facts, map)
    );
  }

  /** The HUD pieces the card (or the focus phase) marks. */
  hudMarks(): readonly HudPiece[] {
    const out: HudPiece[] = [];
    const marks = this.current.card?.marks ?? this.current.focus ?? [];
    for (const mark of marks) if (mark.hud != null) out.push(mark.hud);
    return out;
  }

  /** The item of the stance menu the card marks, or null. */
  stanceMark(): Stance | null {
    return this.current.card?.marks.find((mark) => mark.stance != null)?.stance ?? null;
  }

  /** The menu items the card marks, with the node whose menu holds each. */
  menuMarks(): readonly { readonly item: MenuItem; readonly node: number }[] {
    const out: { item: MenuItem; node: number }[] = [];
    for (const mark of this.current.card?.marks ?? []) {
      if (mark.menu == null || mark.at == null) continue;
      const node = nodeNamed(this.#o.context.map, mark.at);
      if (node !== undefined) out.push({ item: mark.menu, node });
    }
    return out;
  }

  /**
   * The places the next click of the card is for (#1145): the cities whose menu it asks for (until
   * the item is chosen), the places whose own group it marks now and the places it marks themselves.
   */
  places(): StepPlaces {
    const card = this.current.card;
    const named = (names: (string | null | undefined)[]): number[] =>
      names.flatMap((name) => {
        const node = name == null ? undefined : nodeNamed(this.#o.context.map, name);
        return node === undefined ? [] : [node];
      });
    if (card === null) return { menus: [], groups: [], nodes: [] };
    return {
      menus: named(
        card.allMarks.flatMap((m) =>
          m.menu != null && (m.click ?? 1) >= card.click ? [m.at] : [],
        ),
      ),
      groups: named(this.#groupMarks(card).map((m) => m.group)),
      nodes: named(card.marks.map((m) => m.node)),
    };
  }

  /**
   * The marks that name the groups to click: the card's own; after "select any group" (A1.2,
   * "Shift-click the other group") those of the card before it, either may be the other.
   */
  #groupMarks(card: CoachCard): readonly Mark[] {
    const on = beatAt(this.chapter, card.id)?.beat.on;
    if (on?.ui !== 'select' || on.group != null) return card.marks;
    return beatAt(this.chapter, this.#shown?.beat ?? null)?.beat.mark ?? [];
  }

  /**
   * The city menu open on `node` stays when the card on screen asks for something in it; any other
   * card closes it (review 6, pass 2: III.5 asked to open Millbrook's menu while Fernhill's stayed
   * open from the recruit).
   */
  keepsMenu(node: number): boolean {
    const card = this.current.card;
    if (card === null) return true;
    return card.allMarks.some(
      (mark) => mark.at != null && nodeNamed(this.#o.context.map, mark.at) === node,
    );
  }

  #shownBeat(): { beat: Beat; index: number; fail: boolean } | null {
    const msg = this.#shown;
    if (msg === null) return null;
    if (this.#uiBeat !== null) return beatAt(this.chapter, this.#uiBeat);
    return beatAt(this.chapter, msg.beat);
  }

  /**
   * The card goes: a text with its own end has reached it, or the player did what the card asks
   * (P2): the click of a stop, or the orders it asks for stand (`acts`, a cancel takes one back).
   * Its marks go with it.
   */
  #done(beat: Beat, msg: TutorialMsg): boolean {
    if (msg.paused || beat.with_goal === true) return false;
    if (beat.until != null || beat.lasts != null) return msg.ended;
    // A card with no pause that answers the player's order is shown while the army walks: P2 hides
    // it, the same as the card that asked for the order (the orders it follows allow no cancel).
    if (beat.pause == null && answersOrder(beat)) return true;
    // A UI beat asks for the command of the server beat it stands in.
    const server = beatAt(this.chapter, msg.beat)?.beat ?? beat;
    const allow = allowOf(this.chapter, msg.beat);
    const asks = server.allow != null && server.allow.length > 0;
    if (asks) return standingOrders(allow, msg.used) >= (server.acts ?? 1);
    return server.pause === 'continue';
  }

  #publish(): void {
    const msg = this.#shown;
    const latest = this.#msg;
    const shown = this.#shownBeat();
    const gateBeat = this.#uiBeat ?? (shown?.fail === true ? this.#lastMain : (msg?.beat ?? null));
    const gate = gateWith(gateOf(this.chapter, gateBeat), [
      ...this.#failUi,
      ...(shown?.fail === true ? (shown.beat.ui ?? []) : []),
    ]);
    let card: CoachCard | null = null;
    let focus: readonly Mark[] | null = null;
    // A beat that waits for its tick shows nothing yet.
    const waiting = latest !== null && latest !== msg && latest.beat !== msg?.beat;
    if (shown !== null && msg !== null && !waiting) {
      const { beat } = shown;
      if (beat.focus != null) {
        focus = beat.mark ?? [];
      } else if (!this.#done(beat, msg)) {
        // A UI beat keeps the pause of the server beat before it: it never has a Continue.
        const ui = this.#uiBeat !== null;
        const goalCard = beat.with_goal === true && msg.done && !this.#goalContinued;
        const cards = cardBeats(this.chapter);
        const allMarks = beat.mark ?? [];
        const click = this.#clickOf(allMarks);
        card = {
          id: beat.id,
          key: `tutorial.${this.chapter.id}.${beat.id}`,
          step: shown.fail ? 0 : cards.indexOf(beat) + 1,
          steps: cards.length,
          fail: shown.fail,
          marks: allMarks.filter((mark) => mark.click == null || mark.click === click),
          allMarks,
          subjects: beat.subject ?? [],
          areas: beat.areas ?? [],
          click,
          canContinue: (!ui && beat.pause === 'continue' && msg.paused) || goalCard,
        };
      }
    }
    // A card or a focus phase that begins starts its motion again (a focus beat's id is its own).
    const showing = card?.id ?? (focus !== null ? (shown?.beat.id ?? null) : null);
    if (showing !== this.#cardId) {
      this.#cardId = showing;
      this.#seq += 1;
    }
    this.current = {
      card,
      focus,
      paused: latest?.paused ?? false,
      gate,
      allow: allowOf(this.chapter, latest?.beat ?? null),
      used: latest?.used ?? [],
      done: latest?.done ?? false,
      clockEnd: latest?.clock_end ?? null,
      byClock: latest?.by_clock ?? false,
      seq: this.#seq,
    };
  }
}
