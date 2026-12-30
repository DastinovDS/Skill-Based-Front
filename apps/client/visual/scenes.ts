// The dev scenes the screenshot tools open (`/?scene=<id>`), each with the tick it is frozen at
// (src/dev/scenarios.ts). Shared by the reference test (scenes.spec.ts) and `mise run shots`
// (shots.spec.ts); src/dev/sceneList.test.ts fails when a scene of scenarios.ts is missing here.
export const SCENES: readonly {
  readonly id: string;
  readonly tick: number;
  /** Keys the player presses before the frame is taken (`terrain`: `T` opens the terrain mode). */
  readonly keys?: readonly string[];
  /** What the scene shows is the HUD's: the map alone has no reference (`scenes.spec.ts`). */
  readonly hud?: true;
}[] = [
  { id: 'snapshot', tick: 120 },
  { id: 'snapshot_fog', tick: 300 },
  { id: 'fog_road', tick: 300 },
  { id: 'snapshot_clash', tick: 400 },
  { id: 'overflow', tick: 120 },
  { id: 'ranges', tick: 600 },
  { id: 'fights', tick: 400 },
  { id: 'fights_colours', tick: 400 },
  { id: 'fight_plains', tick: 2457 },
  { id: 'fight_planned', tick: 2449 },
  { id: 'fight_two', tick: 2560 },
  { id: 'fight_capital', tick: 2517 },
  { id: 'fight_road', tick: 2434 },
  { id: 'fight_front', tick: 2457 },
  { id: 'fight_far', tick: 2457 },
  { id: 'fight_won', tick: 2508 },
  { id: 'fight_held', tick: 2512 },
  { id: 'fight_bounce', tick: 2512 },
  { id: 'fight_unpaid', tick: 2500 },
  { id: 'fallen_city', tick: 2630 },
  { id: 'fallen_road', tick: 2521 },
  { id: 'fallen_far', tick: 2555 },
  { id: 'fallen_fog', tick: 2550 },
  { id: 'relief_city', tick: 2456 },
  { id: 'relief_road', tick: 2450 },
  { id: 'fights_many', tick: 2427 },
  { id: 'artery', tick: 2400 },
  { id: 'artery_colours', tick: 2400 },
  { id: 'badges', tick: 2400 },
  { id: 'provinces', tick: 1200 },
  { id: 'signs', tick: 1200 },
  { id: 'signs_reach', tick: 1200 },
  { id: 'shoulder', tick: 2400 },
  { id: 'shoulder_far', tick: 2400 },
  { id: 'progress', tick: 2400 },
  { id: 'recruit', tick: 2400 },
  { id: 'recruit_one', tick: 2424 },
  { id: 'recruit_three', tick: 2428 },
  { id: 'recruit_full', tick: 2560 },
  { id: 'recruit_rally', tick: 2584 },
  { id: 'recruit_build', tick: 2604 },
  { id: 'recruit_capital', tick: 2615 },
  { id: 'recruit_road', tick: 2616 },
  { id: 'recruit_many', tick: 2716 },
  { id: 'recruit_far', tick: 2716 },
  { id: 'recruit_fight', tick: 2478 },
  { id: 'recruit_lost', tick: 2474 },
  { id: 'recruit_side', tick: 2442 },
  { id: 'edge_war', tick: 2612, hud: true },
  { id: 'edge_near', tick: 2620, hud: true },
  { id: 'edge_beside', tick: 2570, hud: true },
  { id: 'edge_many', tick: 2620, hud: true },
  { id: 'capital_coming', tick: 2470 },
  { id: 'capital_fight', tick: 2590 },
  { id: 'capital_edge', tick: 2590 },
  { id: 'capital_far', tick: 2590 },
  { id: 'capital_busy', tick: 2480 },
  { id: 'capital_road', tick: 2500 },
  { id: 'capital_signs', tick: 2580, hud: true },
  { id: 'bounce_near', tick: 2432 },
  { id: 'bounce_ways', tick: 2432 },
  { id: 'bounce_short', tick: 2432 },
  { id: 'bounce_far', tick: 2456 },
  { id: 'bounce_longest', tick: 2470 },
  { id: 'figures', tick: 2400 },
  { id: 'orders', tick: 2400 },
  { id: 'group_select', tick: 2400 },
  { id: 'group_plan', tick: 2400 },
  { id: 'group_order', tick: 2400 },
  { id: 'rally_due', tick: 2580 },
  { id: 'terrain', tick: 2400, keys: ['KeyT'] },
  { id: 'economy', tick: 2400 },
  { id: 'build_pay', tick: 2400 },
  { id: 'build_work', tick: 2400 },
  { id: 'flow', tick: 2400 },
  { id: 'stances', tick: 2400 },
  { id: 'forts', tick: 2400 },
  { id: 'forts_toll', tick: 2400 },
  { id: 'forts_geo', tick: 1200 },
];

/**
 * The screens before a match (`/?menu=<id>`, src/dev/menuScenes.ts, #471): shot by `mise run shots`
 * as `screen-<id>.png` (and in grey scale); they have no reference screenshots.
 */
export const MENU_SCENES = [
  'welcome',
  'welcome-notice',
  'welcome-invited',
  'welcome-intro',
  'menu-guest',
  'menu-account',
  'menu-resume',
  'menu-banned',
  'menu-error',
  'menu-bot',
  'menu-friend',
  'queue-search',
  'queue-long',
  'queue-found',
  'queue-confirmed',
  'queue-drawing',
  'bot-starting',
  'bot-random',
  'bot-error',
  'bot-timeout',
  'invite-creating',
  'invite-link',
  'invite-waiting',
  'invite-joined',
  'invite-opp-ready',
  'invite-you-ready',
  'invite-starting',
  'invite-drawing-start',
  'password-set',
  'password-change',
  'rules',
  'result-guest',
  'result-defeat',
  'result-draw',
  'result-forfeit',
  'result-disconnect',
  'result-rated',
  'boot',
  'exit-dialog',
  'match-loading-map',
  'match-loading-connect',
  'match-loading-frame',
  'match-error-map',
  'crash',
  'profile',
  'profile-guest',
  'profile-long',
  'profile-empty',
  'profile-loading',
  'profile-network',
  'settings',
  'settings-guest',
  'style',
  'style-overlay',
  // The tutorial (#806, #1104): the entry popup, the chapter select (Charter) and the result (Seal).
  'tutorial-offer',
  'tutorial-charter-first',
  'tutorial-charter-progress',
  'tutorial-charter-other',
  'tutorial-charter-locked',
  'tutorial-charter-match',
  'tutorial-charter-finished',
  'tutorial-charter-all',
  'tutorial-charter-early',
  'tutorial-seal-next',
  'tutorial-seal-clock',
  'tutorial-seal-match',
  'tutorial-seal-last',
] as const;

/**
 * The main-screen scenes (#919) that need clicks to reach their state: the names of the buttons
 * to press in order (a start that waits or fails, a random map, a link being made).
 */
export const DOCK_CLICKS: Readonly<Record<string, readonly string[]>> = {
  'bot-starting': ['Start'],
  'bot-random': ['Random map', 'Start'],
  'bot-error': ['Start'],
  'bot-timeout': ['Start'],
  'invite-creating': ['Get the link'],
};

/**
 * The in-match status bars (`/?scene=overflow&status=<id>`, src/dev/statusScenes.ts, #602): shot by
 * `mise run shots` as `status-<id>.png` (and in grey scale); they have no reference screenshots.
 */
export const STATUS_SCENES = [
  'reconnecting',
  'failed',
  'gone',
  'version',
  'replaced',
  'paused-you',
  'paused-enemy',
  'renderer',
] as const;

/**
 * The hints of a match pinned over a frozen scene (#806, docs/design/tutorial.md section 5;
 * `/?scene=<id>&hint=<id>[,<node>]`, src/dev/hintPin.ts): `mise run shots` takes `hint-<name>.png`.
 * On `artery`: the capital Stonegate (0), the own city Watchpost (3), the fight in Forkway (4), the
 * own city Wood Hollow (6). No `visual` references (the scene without a hint is the reference).
 */
export const HINT_SHOTS: readonly { name: string; scene: string; tick: number; hint: string }[] = [
  { name: 'H1', scene: 'artery', tick: 2400, hint: 'H1,0' },
  { name: 'H2', scene: 'artery', tick: 2400, hint: 'H2,3' },
  { name: 'H3', scene: 'artery', tick: 2400, hint: 'H3' },
  { name: 'H3cp', scene: 'artery', tick: 2400, hint: 'H3cp' },
  { name: 'H4', scene: 'artery', tick: 2400, hint: 'H4,4' },
  { name: 'H6', scene: 'artery', tick: 2400, hint: 'H6,4' },
  { name: 'H7', scene: 'artery', tick: 2400, hint: 'H7,4' },
  { name: 'H8', scene: 'artery', tick: 2400, hint: 'H8,6' },
  { name: 'H9', scene: 'artery', tick: 2400, hint: 'H9,3' },
];

/**
 * A tutorial beat's gate on a frozen scene (#806, docs/design/tutorial.md 4.9; `/?scene=<id>&gate=`):
 * `mise run shots` takes `gate-<name>.png` with only the pieces of that beat shown, on the HUD and
 * the map. No `visual` references (the same scenes without a gate are the references).
 */
export const GATE_SHOTS: readonly { name: string; scene: string; tick: number; gate: string }[] = [
  // Chapter I: the map alone (no CP, no warehouses, no charges on the roads, no buildings, no VP).
  { name: 'chapter-1', scene: 'economy', tick: 2400, gate: 'none' },
  // II.3: the CP, the notices, the charges on the roads and the warehouses.
  {
    name: 'chapter-2',
    scene: 'economy',
    tick: 2400,
    gate: 'terrainMode,cp,notices,supply,warehouse',
  },
  // Chapter IV's start: the buildings, the factory counter and the stance chip (locked by its beat).
  {
    name: 'chapter-4',
    scene: 'economy',
    tick: 2400,
    gate: 'terrainMode,cp,notices,supply,warehouse,buildings,factories,recruit,stance,planned',
  },
  // Chapter V before V.4: the VP, no road forts, no terrain chevrons.
  {
    name: 'chapter-5',
    scene: 'forts',
    tick: 2400,
    gate: 'terrainMode,cp,notices,supply,warehouse,buildings,factories,recruit,stance,planned,vp',
  },
];
