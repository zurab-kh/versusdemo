/**
 * Circuit definitions: closed loops of control points on the XZ plane.
 * Zones are lap fractions [from, to) that give each stretch its own road width and scenery.
 */
export const CIRCUITS = {
  'kyneta-bay': {
    id: 'kyneta-bay',
    name: 'Kyneta Bay',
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

export const DEFAULT_CIRCUIT = 'kyneta-bay';
