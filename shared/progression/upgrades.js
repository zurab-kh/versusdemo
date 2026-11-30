/**
 * Upgrade catalogue. Each level-up offers three of these; tiers stack.
 * `cat` drives card colour and HUD grouping; names/descriptions live in the client locales.
 */
export const UPGRADES = Object.freeze({
  mg_damage:  { cat: 'weapon',  max: 3, icon: '✦' },
  mg_rate:    { cat: 'weapon',  max: 3, icon: '≋' },
  rockets:    { cat: 'weapon',  max: 3, icon: '➤' },
  mines:      { cat: 'weapon',  max: 3, icon: '✹' },
  tesla:      { cat: 'weapon',  max: 3, icon: 'ϟ' },
  plating:    { cat: 'armor',   max: 4, icon: '▣' },
  reactive:   { cat: 'armor',   max: 3, icon: '◈' },
  shield:     { cat: 'armor',   max: 3, icon: '◯' },
  nanobots:   { cat: 'armor',   max: 3, icon: '✚' },
  turbo:      { cat: 'engine',  max: 4, icon: '»' },
  slicks:     { cat: 'engine',  max: 2, icon: '◎' },
  nitro:      { cat: 'engine',  max: 3, icon: '▲' },
  ram:        { cat: 'utility', max: 2, icon: '◢' },
  salvager:   { cat: 'utility', max: 2, icon: '⬢' },
});

export const UPGRADE_IDS = Object.keys(UPGRADES);

export const tierOf = (owned, id) => owned[id] || 0;

/** Pick up to `count` distinct upgrades that still have tiers left. */
export function rollChoices(owned, rng, count = 3) {
  const pool = UPGRADE_IDS.filter((id) => tierOf(owned, id) < UPGRADES[id].max);
  const picks = [];
  while (picks.length < count && pool.length) {
    picks.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  }
  return picks;
}
