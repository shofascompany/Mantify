// Mantify accounts live on Supabase (supabase.com), so one account works on every device, the phone
// and the computer alike, with no Mantify server needed. Supabase signs people in (email and password)
// and keeps three tables (made by supabase/setup.sql): profiles (name, photo), libraries (playlists,
// Liked Songs, the Downloads list, followed artists) and listening (each device's plays, for Wrapped).
// Its address and public key come from .env when the app is built, and otherwise from the values
// baked into supabase.config.js (so the phone app and the web app have accounts with no extra setup):
//   VITE_SUPABASE_URL=https://<your project>.supabase.co
//   VITE_SUPABASE_KEY=<the project's publishable (anon) key>
// The publishable key is meant to be in apps: the tables only let people read and change their own rows.
import { SUPABASE_URL as BUILT_IN_URL, SUPABASE_KEY as BUILT_IN_KEY } from './supabase.config.js';

const URL_ = String(import.meta.env.VITE_SUPABASE_URL || BUILT_IN_URL || '').trim().replace(/\/+$/, '');
const KEY = String(import.meta.env.VITE_SUPABASE_KEY || BUILT_IN_KEY || '').trim();

/** False when this copy of Mantify was built without the Supabase settings (no accounts then). */
// (http only for a Supabase running on this computer, as `supabase start` makes for testing.)
export const accountsReady = /^(https:\/\/[^\s/]+|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/.test(URL_) && KEY.length > 20;

let client = null;
/** The Supabase client, loaded the first time it is needed (it isn't, for listening without an account). */
export function supabase() {
  if (!accountsReady) return Promise.reject(friendly({ code: 'not_set_up' }));
  client ||= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(URL_, KEY, {
      // pkce: "Continue with Google" comes back with a one-time code (store/account.js trades it for the login).
      auth: { storageKey: 'mantify.session', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'pkce' },
    }),
  );
  return client;
}

/** The project's public sign-in settings (which ways of logging in are switched on), or null. */
export function authSettings() {
  if (!accountsReady) return Promise.resolve(null);
  return fetch(`${URL_}/auth/v1/settings`, { headers: { apikey: KEY }, signal: AbortSignal.timeout(8000) })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
}

/** True for errors that only mean "no connection right now" (the account itself is fine). */
export function isNetworkError(e) {
  const m = String(e?.message || '');
  return !navigator.onLine || e?.name === 'AuthRetryableFetchError' || e?.status === 0 || /failed to fetch|network|load failed|timed? ?out|aborted/i.test(m);
}

const MESSAGES = {
  not_set_up: "Accounts aren't switched on in this copy of Mantify yet.",
  invalid_credentials: 'Incorrect email or password.',
  user_already_exists: 'This email is already connected to an account. Log in instead.',
  email_exists: 'This email is already connected to an account. Log in instead.',
  identity_already_exists: 'This email is already connected to an account. Log in instead.',
  email_not_confirmed: 'This account still has to be confirmed by email. Turn off "Confirm email" in Supabase (Authentication > Sign In / Providers > Email), then log in.',
  confirm_on: 'Your account is made, but Mantify still asks new accounts to confirm their email. Turn off "Confirm email" in Supabase (Authentication > Sign In / Providers > Email), then log in.',
  email_address_not_authorized: "Mantify can't send emails to this address yet.",
  bad_oauth_state: 'Logging in with Google took too long. Please try again.',
  flow_state_expired: 'Logging in with Google took too long. Please try again.',
  flow_state_not_found: 'Logging in with Google took too long. Please try again.',
  bad_code_verifier: 'Finish logging in with Google on this same device, then try again.',
  access_denied: 'Logging in with Google was cancelled. Try again, or log in with your email and password.',
  weak_password: 'Choose a stronger password: at least 8 characters, not one that is easy to guess.',
  same_password: 'Your new password must be different from your old one.',
  email_address_invalid: "This email is invalid. Make sure it's written like example@email.com",
  otp_expired: 'That code is wrong or has expired. Check the latest email from Mantify, or send a new code.',
  over_email_send_rate_limit: "We've sent too many emails to this address. Wait a while, then try again.",
  over_request_rate_limit: 'Too many attempts. Wait a few minutes, then try again.',
  signup_disabled: "New accounts can't be created right now.",
  email_provider_disabled: "Logging in with email isn't switched on for Mantify yet.",
  provider_disabled: "Logging in with Google isn't switched on for Mantify yet. Log in with your email and password.",
  user_banned: 'This account has been suspended.',
  session_not_found: 'You were logged out. Please log in again.',
  refresh_token_not_found: 'You were logged out. Please log in again.',
  missing_tables: "Mantify's account storage isn't set up yet. Run supabase/setup.sql in your Supabase project.",
  photo_rejected: 'That photo could not be used. Try another one.',
};

/** Turns a Supabase error into one clear sentence, Spotify style. Keeps .code (and .network). */
export function friendly(e) {
  const code = e?.code || '';
  let message = MESSAGES[code];
  if (!message && isNetworkError(e)) message = "Couldn't reach Mantify. Check your connection and try again.";
  // PostgREST: a table that does not exist (setup.sql was not run).
  if (!message && (code === 'PGRST205' || code === '42P01' || /could not find the table|does not exist/i.test(e?.message || ''))) message = MESSAGES.missing_tables;
  if (!message && e?.status === 429) message = MESSAGES.over_request_rate_limit;
  if (!message && /invalid login credentials/i.test(e?.message || '')) message = MESSAGES.invalid_credentials;
  if (!message && /already registered/i.test(e?.message || '')) message = MESSAGES.user_already_exists;
  if (!message && /password/i.test(e?.message || '') && /at least|characters|weak/i.test(e?.message || '')) message = MESSAGES.weak_password;
  if (!message && /provider/i.test(e?.message || '') && /not enabled|disabled|unsupported/i.test(e?.message || '')) message = MESSAGES.provider_disabled;
  // Anything else: Supabase's own sentence when it is a short one.
  const own = String(e?.message || '').trim();
  if (!message && own && own.length <= 160 && !/^(AuthApiError|TypeError|Error)\b/.test(own)) message = /[.!?]$/.test(own) ? own : `${own}.`;
  const out = new Error(message || 'Something went wrong. Please try again.');
  out.code = code;
  out.network = isNetworkError(e);
  out.status = e?.status;
  return out;
}
