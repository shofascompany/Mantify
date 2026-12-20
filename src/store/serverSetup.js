// The optional server address in Settings (the Android app runs on its own, or uses Mantify on a
// computer when you type its address).

export const DEFAULT_PORT = '5000';

/** "192.168.1.20" -> "http://192.168.1.20:5000"; full addresses are kept as typed. */
export function normalizeAddress(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  const hadScheme = /^https?:\/\//i.test(raw);
  try {
    const u = new URL(hadScheme ? raw : `http://${raw}`);
    const local = /^(\d{1,3}\.){3}\d{1,3}$/.test(u.hostname) || !u.hostname.includes('.') || /\.(local|lan|home)$/i.test(u.hostname);
    if (!hadScheme && !u.port && local) u.port = DEFAULT_PORT;
    return u.origin;
  } catch {
    return '';
  }
}
