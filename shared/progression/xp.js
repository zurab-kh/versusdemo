/** Experience rules. */
export const XP = Object.freeze({
  perDamage: 0.7,
  kill: 90,
  assistWindow: 6,
  lap: 60,
  finishBase: 150,
  pickup: 15,
  /** Extra XP for ending a rival's kill streak, per kill in that streak. */
  bounty: 35,
  drift: 12,
});

/** XP needed to go from `level` to `level + 1`. */
export const xpToNext = (level) => 70 + 55 * (level - 1);
