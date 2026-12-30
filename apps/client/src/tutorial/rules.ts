/**
 * The rules reference (`docs/design/tutorial.md`, section 6): five short sections that keep what
 * the map does not show. Every number is from the main ruleset (`GET /api/ruleset`, no map tempo:
 * what the tempo scales per map is said as such). Plain TypeScript; no rule is worked out here.
 */
import { formatCentis } from '../hud/format.ts';
import { tf, t, type MessageKey } from '../i18n/index.ts';
import type { RulesetPublic } from '../protocol.gen.ts';

export interface RulesSection {
  readonly id: string;
  readonly title: string;
  readonly text: string;
}

/** The sections of the reference, in order. */
export function rulesSections(rules: RulesetPublic, locale: string): RulesSection[] {
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const plural = new Intl.PluralRules(locale);
  const seconds = (ticks: number): string =>
    tf('rules.seconds', { n: number.format(ticks / rules.tick_hz) });
  const counted = (n: number, one: MessageKey, other: MessageKey): string =>
    tf(plural.select(n) === 'one' ? one : other, { n: number.format(n) });
  const section = (id: string, title: MessageKey, text: string): RulesSection => ({
    id,
    title: t(title),
    text,
  });

  const { combat, fort, stances } = rules;
  const mod = combat.terrain_defense_mod;
  const economy = tf(
    stances.factories_follow ? 'rules.numbers.factories' : 'rules.numbers.capital',
    {
      cp: formatCentis(rules.cp.per_period, locale),
      cpEvery: seconds(stances.cp_period_ticks.balance),
      cap: formatCentis(rules.cp.cap, locale),
      chargeEvery: seconds(stances.capital_period_ticks.balance),
    },
  );
  const rest = tf('rules.numbers.rest', {
    round: seconds(combat.round_ticks),
    bonus: seconds(rules.orders.plan_ticks_per_bonus),
    vp: seconds(rules.victory.vp_period_ticks),
    length: tf('rules.minutes', { n: number.format(rules.match_ticks / rules.tick_hz / 60) }),
  });

  return [
    section('supply', 'rules.supply.title', t('rules.supply.text')),
    section(
      'fights',
      'rules.fights.title',
      tf('rules.fights.text', {
        shots: counted(combat.shots_per_round, 'rules.shots.one', 'rules.shots.other'),
      }),
    ),
    section(
      'terrain',
      'rules.terrain.title',
      tf('rules.terrain.text', {
        bonus: counted(mod.mountains, 'rules.bonusShots.one', 'rules.bonusShots.other'),
        burn: counted(-mod.plains, 'rules.charges.one', 'rules.charges.other'),
        charges: counted(fort.toll_charges, 'rules.charges.one', 'rules.charges.other'),
        units: counted(fort.toll_units, 'rules.units.one', 'rules.units.other'),
      }),
    ),
    section('numbers', 'rules.numbers.title', `${economy} ${rest}`),
    section('rare', 'rules.rare.title', t('rules.rare.text')),
  ];
}
