/**
 * Circuit definitions: closed loops of control points on the XZ plane.
 * Zones are lap fractions [from, to) that give each stretch its own road width and scenery.
 */
export const CIRCUITS = {
  /**
   * Kyneta Highlands: a nature circuit through meadows, pine forest, a hill ridge and a rock
   * canyon, back along a lake. Control points are [x, z, height]; heights are metres and are not
   * scaled. `bumps` add smooth crests along the lap (fraction, height m, length m): taken fast,
   * the road drops away under the car and it flies.
   */
  'kyneta-highlands': {
    id: 'kyneta-highlands',
    name: 'Kyneta Highlands',
    kind: 'nature',
    scale: 1.3,
    halfWidth: 13,
    points: [
      [-350, 0, 0], [-100, 0, 0], [150, -10, 0.5],          // start/finish straight along the lake
      [330, -60, 3], [420, -180, 9],                       // sweeping right-hander, climbing
      [380, -320, 17], [250, -380, 23],                    // into the pines
      [120, -330, 21], [20, -380, 27],                     // forest esses up to the summit
      [-120, -450, 20], [-260, -420, 14],                  // the long downhill
      [-380, -500, 10], [-520, -430, 6],                   // rock canyon
      [-600, -300, 4], [-560, -170, 2],                    // the whoops
      [-470, -60, 0.5],
    ],
    zones: [
      { id: 'meadow', from: 0.0, to: 0.17, halfWidth: 15 },
      { id: 'forest', from: 0.17, to: 0.52, halfWidth: 12.5 },
      { id: 'ridge', from: 0.52, to: 0.66, halfWidth: 12.5 },
      { id: 'canyon', from: 0.66, to: 0.82, halfWidth: 11.5 },
      { id: 'lake', from: 0.82, to: 1.0, halfWidth: 14 },
    ],
    // Crests: a kicker after the meadow ramp, the forest crest, the summit drop, the whoops
    // (a run of small humps out of the canyon) and a last crest by the lake.
    bumps: [
      { at: 0.15, height: 2.2, length: 38 },
      { at: 0.47, height: 2.6, length: 36 },
      { at: 0.578, height: 3.2, length: 42 },
      { at: 0.742, height: 1.3, length: 20 }, { at: 0.758, height: 1.4, length: 20 }, { at: 0.774, height: 1.3, length: 20 },
      { at: 0.885, height: 1.8, length: 30 },
    ],
    pickups: [0.07, 0.19, 0.3, 0.41, 0.53, 0.66, 0.79, 0.9],
    boosts: [0.05, 0.525, 0.86, 0.965],
    jumps: [0.11, 0.553, 0.925],
  },

  'kyneta-bay': {
    id: 'kyneta-bay',
    name: 'Kyneta Bay',
    kind: 'city',
    scale: 1.25,
    halfWidth: 13,
    points: [
      [-300, -200], [-100, -205], [100, -200],                 // downtown start/finish straight (east)
      [260, -170], [330, -80], [300, 20],                      // tunnel bend heading south
      [360, 110], [300, 190], [360, 270],                      // harbor chicane between the stacks
      [260, 340], [80, 350], [-120, 330], [-320, 355],         // coastal highway heading west
      [-480, 320], [-540, 220],                                // lighthouse bend
      [-470, 130], [-560, 40], [-480, -60], [-540, -150],      // hillside switchbacks heading north
      [-440, -200],
    ],
    zones: [
      { id: 'downtown', from: 0.0, to: 0.2, halfWidth: 15 },
      { id: 'tunnel', from: 0.2, to: 0.31, halfWidth: 11 },
      { id: 'harbor', from: 0.31, to: 0.5, halfWidth: 12.5 },
      { id: 'coast', from: 0.5, to: 0.78, halfWidth: 16 },
      { id: 'hills', from: 0.78, to: 0.955, halfWidth: 12 },
      { id: 'downtown', from: 0.955, to: 1.0, halfWidth: 15 },
    ],
    /** Repair pad positions as fractions of the lap. */
    pickups: [0.07, 0.19, 0.3, 0.41, 0.53, 0.66, 0.79, 0.9],
    /** Boost strips: drive over one for a burst of speed. */
    boosts: [0.035, 0.245, 0.5, 0.585, 0.7, 0.965],
    /** Jump ramps: the lip of each ramp as a fraction of the lap. */
    jumps: [0.105, 0.455, 0.605, 0.805, 0.893],
  },
};

export const DEFAULT_CIRCUIT = 'kyneta-highlands';
