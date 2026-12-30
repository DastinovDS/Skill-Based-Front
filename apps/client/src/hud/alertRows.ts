/**
 * The stack of alerts under the top bar (ui-style 10.4 and 12): one row per kind of alert, with
 * the count when several cities are concerned. Pure: `AlertStack.svelte` only draws the rows.
 */
import { getLocale, tf } from '../i18n/index.ts';
import type { CapitalAlert } from '../match/alerts.svelte.ts';
import type { IncomingAlert } from '../match/incoming.ts';
import type { OverflowAlert } from '../match/overflow.ts';
import { formatSeconds } from './format.ts';
import type { NodeNamer } from './nodeName.ts';

/** Overcrowded cities: the one whose unit dies first, and how many there are. */
interface OverflowRow {
  readonly kind: 'overflow';
  readonly cities: number;
  readonly first: OverflowAlert;
}

/** Cities that enemy planned orders aim at: the first one, and the counts. */
interface IncomingRow {
  readonly kind: 'incoming';
  readonly cities: number;
  /** Orders in all. */
  readonly orders: number;
  readonly first: IncomingAlert;
}

/** The own capital in danger (#1089), and the other cities planned orders aim at. */
interface CapitalRow {
  readonly kind: 'capital';
  /** The cities in all, the capital with them. */
  readonly cities: number;
  /** Planned orders at the capital. */
  readonly orders: number;
  readonly first: CapitalAlert;
}

export type AlertRow = CapitalRow | OverflowRow | IncomingRow;

/**
 * The rows to show: the capital in danger first (losing it ends the match), then overcrowding (it costs
 * a unit), then the incoming attacks; the capital's row speaks for those too.
 */
export function alertRows(
  overflow: readonly OverflowAlert[],
  incoming: readonly IncomingAlert[],
  capital: CapitalAlert | null = null,
): AlertRow[] {
  const rows: AlertRow[] = [];
  if (capital !== null) {
    const others = incoming.filter((alert) => alert.node !== capital.node);
    rows.push({
      kind: 'capital',
      cities: 1 + others.length,
      orders: incoming.find((alert) => alert.node === capital.node)?.count ?? 0,
      first: capital,
    });
  }
  const hot = overflow[0];
  if (hot !== undefined) rows.push({ kind: 'overflow', cities: overflow.length, first: hot });
  const near = incoming[0];
  if (near !== undefined && capital === null) {
    rows.push({
      kind: 'incoming',
      cities: incoming.length,
      orders: incoming.reduce((total, alert) => total + alert.count, 0),
      first: near,
    });
  }
  return rows;
}

/** The line of a row, in the language of the page. */
export function alertRowText(row: AlertRow, tickHz: number, names: NodeNamer): string {
  const seconds = (ticks: number): string => formatSeconds(ticks, tickHz, getLocale());
  if (row.kind === 'overflow') {
    const { first } = row;
    const when =
      first.attritionIn !== null
        ? tf('alert.overflowIn', { seconds: seconds(first.attritionIn) })
        : tf('alert.overflowGrace', { seconds: seconds(first.graceLeft ?? 0) });
    return row.cities === 1
      ? tf('alert.overflow', {
          node: names(first.node),
          units: first.units,
          capacity: first.capacity,
          when,
        })
      : tf('alert.overflowMany', { count: row.cities, node: names(first.node), when });
  }
  if (row.kind === 'capital') {
    const { node, danger } = row.first;
    const text = tf(danger === 'fighting' ? 'alert.capitalFighting' : 'alert.capitalComing', {
      node: names(node),
    });
    return row.cities === 1 ? text : tf('alert.capitalMore', { text, count: row.cities - 1 });
  }
  const node = names(row.first.node);
  return row.cities === 1
    ? tf('alert.incoming', { node, count: row.first.count })
    : tf('alert.incomingMany', { count: row.cities, node });
}
