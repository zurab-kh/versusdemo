import { t, onLangChange } from '../core/i18n.js';

/** True on phones and tablets (a finger is the primary pointer). */
export const isTouchDevice = () => window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window;

/**
 * On-screen driving controls for phones and tablets. The car accelerates by itself, so two
 * thumbs are enough: left thumb steers, right thumb fires, boosts, brakes and launches. The
 * machine gun also opens up on its own when an enemy sits in the sights.
 */
export class TouchControls {
  constructor() {
    this.state = { left: false, right: false, brake: false, drift: false, nitro: false, fire: false, rocket: false, mine: false };
    this.root = document.createElement('div');
    this.root.id = 'touch';
    this.root.hidden = true;
    document.body.appendChild(this.root);
    this.render();
    onLangChange(() => this.render());

    // Each button tracks its own finger, so steering and boosting work at the same time.
    const set = (event, down) => {
      const button = event.target.closest('[data-key]');
      if (!button) return;
      event.preventDefault();
      this.state[button.dataset.key] = down;
      button.classList.toggle('down', down);
      if (down) button.setPointerCapture?.(event.pointerId);
    };
    this.root.addEventListener('pointerdown', (e) => set(e, true));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) this.root.addEventListener(type, (e) => set(e, false));
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  render() {
    this.root.innerHTML = `
      <div class="pad steer">
        <button class="tbtn big" data-key="left" aria-label="${t('touchLeft')}">◀</button>
        <button class="tbtn big" data-key="right" aria-label="${t('touchRight')}">▶</button>
      </div>
      <div class="pad actions">
        <button class="tbtn" data-key="mine" data-slot="mine">✹<small>${t('touchMine')}</small></button>
        <button class="tbtn" data-key="rocket" data-slot="rocket">➤<small>${t('touchRocket')}</small></button>
        <button class="tbtn" data-key="drift">⟲<small>${t('touchDrift')}</small></button>
        <button class="tbtn brake" data-key="brake">■<small>${t('touchBrake')}</small></button>
        <button class="tbtn big fire" data-key="fire">⁍<small>${t('touchFire')}</small></button>
        <button class="tbtn big nitro" data-key="nitro">▲<small>${t('nitro')}</small></button>
      </div>`;
  }

  show(visible) { this.root.hidden = !visible; if (!visible) this.release(); }

  /** Grey out launch buttons the car cannot use right now. */
  setAvailable(rocket, mine, nitro = true) {
    this.root.querySelector('.tbtn.nitro')?.classList.toggle('off', !nitro);
    this.root.querySelector('[data-slot="rocket"]')?.classList.toggle('off', !rocket);
    this.root.querySelector('[data-slot="mine"]')?.classList.toggle('off', !mine);
  }

  release() {
    for (const key of Object.keys(this.state)) this.state[key] = false;
    this.root.querySelectorAll('.down').forEach((el) => el.classList.remove('down'));
  }
}
