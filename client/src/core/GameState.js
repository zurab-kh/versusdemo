import { PHASE, DEMO_START_BALANCE } from '@shared/constants.js';

/** Client-side mirror of what the server has told us. UI and renderer only read from here. */
export function createGameState() {
  return {
    connected: false,
    myId: 0,
    room: '',
    phase: PHASE.LOBBY,
    timer: 0,
    raceTime: 0,
    ping: 0,
    /** id → slow roster info (name, colour, level, kills, lap, place, upgrades…). */
    roster: new Map(),
    order: [],
    /** Demo prize pool: equal buy-in per seat, winner takes the pot minus the house rake. */
    pool: { open: true, buyIn: 100, seats: 0, pot: 0, rake: 0.1, rakeAmount: 0, prize: 0 },
    ownerId: 0,
    /** Private progression + demo wallet. */
    me: { xp: 0, need: 70, lvl: 1, choices: null, pending: 0, up: {}, cdr: 0, cdm: 0, balance: DEMO_START_BALANCE, staked: false, buff: 'vulcan', buffTime: 0, streak: 0, heat: 0, overheated: false, charge: 0 },
    /** id → live car view (interpolated or predicted transform + vitals). */
    cars: new Map(),
    /** Car the next rocket would chase (0 = none), computed locally for the reticle. */
    lockId: 0,
    /** The pod's lock as the server sees it, and the strongest lock anyone holds on us. */
    lock: { id: 0, progress: 0 },
    lockedBy: { id: 0, progress: 0 },
    rockets: [],
    mines: [],
    pads: 0,
    /** Two bits per pad: 0 repair, 1 nitro, 2 weapon. */
    padKinds: 0,
    results: null,
  };
}

export const myCar = (state) => state.cars.get(state.myId) || null;
export const myInfo = (state) => state.roster.get(state.myId) || null;
