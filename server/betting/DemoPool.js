import { BUY_INS, DEFAULT_BUY_IN, DEMO_START_BALANCE, HOUSE_RAKE } from '../../shared/constants.js';

/**
 * DEMO prize pool. Every seat on the grid pays the same buy-in into one pot; the race winner
 * takes the pot minus the house rake. It only moves virtual credits held in memory — there is no
 * payment, wallet or real-money logic here.
 *
 * In production this module is the seam for the licensed betting partner: `collect` becomes
 * "reserve the stake on each player's partner wallet", `settle` becomes "report the signed race
 * result and let the partner pay out". Bot seats are a demo convenience so a solo player still has
 * a pot to race for; a real-money table would seat staked humans only.
 */
export class DemoPool {
  constructor() {
    this.buyIn = DEFAULT_BUY_IN;
    this.rake = HOUSE_RAKE;
    this.open = true;       // buy-in can still be changed
    this.seats = 0;
    this.pot = 0;
    this.paid = new Set();  // players whose stake is in the pot
  }

  /** New race: back to the table-setting stage. */
  reset(seats) {
    this.open = true;
    this.seats = seats;
    this.pot = 0;
    this.paid.clear();
  }

  setSeats(seats) { if (this.open) this.seats = seats; }

  /** Only the table owner may change the stake, and only before the countdown. */
  setBuyIn(amount) {
    if (!this.open) return 'closed';
    if (!BUY_INS.includes(amount)) return 'bad-amount';
    this.buyIn = amount;
    return null;
  }

  /** Lock the table and take the buy-in from every seat. */
  collect(players, seats) {
    this.open = false;
    this.seats = seats;
    this.pot = this.buyIn * seats;
    this.paid.clear();
    for (const player of players) this.charge(player);
  }

  /** Take one player's stake (also used when someone takes over a seat mid-race). */
  charge(player) {
    if (this.paid.has(player)) return;
    // Demo wallet never blocks play: a broke driver is topped back up.
    if (player.balance < this.buyIn) player.balance = Math.max(DEMO_START_BALANCE, this.buyIn * 2);
    player.balance -= this.buyIn;
    this.paid.add(player);
  }

  get rakeAmount() { return Math.round(this.projectedPot * this.rake); }
  get projectedPot() { return this.open ? this.buyIn * this.seats : this.pot; }
  get prize() { return this.projectedPot - this.rakeAmount; }

  /** Pay the winner. `winner` is the winning car's human driver, or null when a bot won. */
  settle(winner) {
    const result = { pot: this.pot, rake: this.rakeAmount, prize: this.prize, buyIn: this.buyIn };
    if (winner && this.paid.has(winner)) winner.balance += result.prize;
    this.paid.clear();
    return result;
  }

  staked(player) { return this.paid.has(player); }

  view() {
    return { open: this.open, buyIn: this.buyIn, seats: this.seats, pot: this.projectedPot, rake: this.rake, rakeAmount: this.rakeAmount, prize: this.prize };
  }
}
