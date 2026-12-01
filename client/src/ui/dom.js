/** Tiny DOM helpers shared by the UI modules. */
export const $ = (selector, root = document) => root.querySelector(selector);

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ESC[c]);

/** Only touch the DOM when the rendered string actually changed. */
export function setHtml(el, html) {
  if (el.__html !== html) { el.innerHTML = html; el.__html = html; }
}

export function setText(el, text) {
  if (el.__text !== text) { el.textContent = text; el.__text = text; }
}

export function toast(text, tone = 'cyan') {
  const host = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast ' + tone;
  el.textContent = text;
  host.appendChild(el);
  // One message at a time: a new one replaces whatever is still showing.
  while (host.children.length > 1) host.firstChild.remove();
  setTimeout(() => el.remove(), 2300);
}

export const formatTime = (seconds) => {
  if (seconds == null) return '—';
  const m = Math.floor(seconds / 60), s = seconds - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
};
