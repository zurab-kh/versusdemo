/** Driver names come from untrusted clients: keep letters, digits and a few separators. */
export function sanitizeName(raw) {
  const name = String(raw || '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 14);
  return name || 'Driver' + Math.floor(100 + Math.random() * 900);
}
