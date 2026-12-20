// "Sign in with Google" button (Google Identity Services). Only used when GOOGLE_CLIENT_ID is set
// in mantify/.env. Google only allows it on localhost or a real web address, never on a home
// network address like 192.168.1.20, so the email box is always there as well.
import { isNative } from './native.js';

let loading = null;

function loadScript() {
  if (window.google?.accounts?.id) return Promise.resolve();
  loading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      reject(new Error('Could not load Google sign-in.'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/** True when Google allows its button on this address. */
export function googleAllowedHere() {
  if (isNative) return false; // the Android app's page is not a web address Google accepts
  const h = location.hostname;
  if (h === 'localhost' || h === '127.0.0.1' || h.endsWith('.localhost')) return true;
  if (/^[\d.]+$/.test(h) || h.includes(':')) return false; // IP address
  if (!h.includes('.') || /\.(local|lan|home|internal)$/i.test(h)) return false;
  return location.protocol === 'https:';
}

let initializedFor = '';
let handler = null;

/** Draws Google's button into `el`; onCredential(credential) runs after the user picks an account. */
export async function renderGoogleButton(el, clientId, onCredential, { width = 300, text = 'continue_with' } = {}) {
  await loadScript();
  handler = onCredential;
  if (initializedFor !== clientId) {
    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: (r) => r?.credential && handler?.(r.credential),
      ux_mode: 'popup',
      auto_select: false,
      cancel_on_tap_outside: true,
    });
    initializedFor = clientId;
  }
  el.innerHTML = '';
  window.google.accounts.id.renderButton(el, { theme: 'filled_black', size: 'large', shape: 'pill', text, width });
}

export function googleSignedOut() {
  try {
    window.google?.accounts?.id?.disableAutoSelect();
  } catch {
    /* not loaded */
  }
}
