<script setup>
// Log in or sign up (Continue with Google, or email and password, Spotify style; a new account is
// ready at once), choose a new password with a code sent by email, and your profile once logged in:
// photo, name, Wrapped, sync, password. One account works on every device (store/account.js).
// You can listen without an account; downloading needs one.
import { ref, reactive, computed, onMounted } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import Icon from '../components/Icon.vue';
import UserAvatar from '../components/UserAvatar.vue';
import {
  account,
  isLoggedIn,
  accountsReady,
  logIn,
  signUp,
  sendResetCode,
  resetWithCode,
  changePassword,
  continueWithGoogle,
  isGoogleReturn,
  finishGoogleLogin,
  updateProfile,
  sync,
} from '../store/account.js';
import { library, likedTracks, downloadedTracks } from '../store/library.js';
import { canMakeWrapped } from '../store/stats.js';
import { server } from '../store/net.js';
import { returnsToApp } from '../lib/native.js';
import { promptForm, toast, toastError, openMenu } from '../store/ui.js';
import { logout } from '../store/actions.js';
import { imageDataUrl } from '../lib/media.js';
import { plural, relativeDate } from '../lib/format.js';

const router = useRouter();
const route = useRoute();
const phone = returnsToApp; // the login goes through a browser outside the app
const MIN_PASSWORD = 8;

// ---------- log in / sign up / new password ----------
const mode = ref(route.query.signup ? 'signup' : 'login'); // login | signup | reset | code
const email = ref(account.lastEmail || '');
const password = ref('');
const name = ref('');
const code = ref('');
const showPassword = ref(false);
const touched = reactive({ email: false, password: false, name: false, code: false });
const busy = ref(false);
const googleBusy = ref(false);
const finishing = ref(false); // back from Google's page: logging in
const error = ref(''); // shown in the red banner at the top

const FIELDS = { login: ['email', 'password'], signup: ['email', 'password', 'name'], reset: ['email'], code: ['code', 'password'] };

const emailOk = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value.trim()));
const emailErr = computed(() => {
  if (!touched.email) return '';
  if (!email.value.trim()) return 'Enter your email address.';
  return emailOk.value ? '' : "This email is invalid. Make sure it's written like example@email.com";
});
const passwordErr = computed(() => {
  if (!touched.password) return '';
  if (mode.value === 'login') return password.value ? '' : 'Enter your password.';
  return password.value.length >= MIN_PASSWORD ? '' : `Your password must contain at least ${MIN_PASSWORD} characters.`;
});
const nameErr = computed(() => (touched.name && !name.value.trim() ? 'Enter a name for your profile.' : ''));
const codeErr = computed(() => (touched.code && !/^\d{6,10}$/.test(code.value.replace(/\s+/g, '')) ? 'Enter the code from the email (numbers only).' : ''));
const fieldErrors = { email: emailErr, password: passwordErr, name: nameErr, code: codeErr };

const heading = computed(
  () =>
    ({
      login: 'Log in to Mantify',
      signup: 'Sign up to start listening',
      reset: 'Reset your password',
      code: 'Choose a new password',
    })[mode.value],
);
const action = computed(() => ({ login: 'Log In', signup: 'Sign Up', reset: 'Send code', code: 'Save and log in' })[mode.value]);
const next = computed(() => {
  const n = String(route.query.next || '');
  return n.startsWith('/') && !n.startsWith('//') ? n : '/';
});

function switchMode(m) {
  mode.value = m;
  error.value = '';
  password.value = '';
  code.value = '';
  showPassword.value = false;
  Object.keys(touched).forEach((k) => (touched[k] = false));
}

function friendly(e) {
  if (!navigator.onLine) return "You're offline. Connect to the internet and try again.";
  return e?.message || 'Something went wrong. Please try again.';
}

async function submit() {
  error.value = '';
  const fields = FIELDS[mode.value];
  fields.forEach((k) => (touched[k] = true));
  if (fields.some((k) => fieldErrors[k].value)) return;
  if (!accountsReady) return (error.value = "Accounts aren't switched on in this copy of Mantify yet.");
  if (!navigator.onLine) return (error.value = "You're offline. Connect to the internet and try again.");
  busy.value = true;
  try {
    if (mode.value === 'login') {
      await logIn(email.value, password.value);
      router.replace(next.value);
    } else if (mode.value === 'signup') {
      await signUp(email.value, password.value, name.value);
      router.replace(next.value);
    } else if (mode.value === 'reset') {
      await sendResetCode(email.value);
      switchMode('code');
    } else if (mode.value === 'code') {
      await resetWithCode(email.value, code.value, password.value);
      router.replace(next.value);
    }
  } catch (e) {
    error.value = friendly(e);
  } finally {
    busy.value = false;
  }
}

async function resend() {
  error.value = '';
  busy.value = true;
  try {
    await sendResetCode(email.value);
    toast('We sent you a new code');
  } catch (e) {
    error.value = friendly(e);
  } finally {
    busy.value = false;
  }
}

// Continue with Google: Google's page opens (in your own browser in the apps) and comes back here.
async function google() {
  error.value = '';
  if (!accountsReady) return (error.value = "Accounts aren't switched on in this copy of Mantify yet.");
  if (!navigator.onLine) return (error.value = "You're offline. Connect to the internet and try again.");
  googleBusy.value = true;
  try {
    await continueWithGoogle(next.value);
    // On a computer the page is now going to Google. In the app the browser opened: the app logs in
    // by itself when Google sends you back.
    if (phone) setTimeout(() => (googleBusy.value = false), 3000);
  } catch (e) {
    error.value = friendly(e);
    googleBusy.value = false;
  }
}

// Back on a computer from Google's page (/account?code=...): finish logging in.
onMounted(async () => {
  if (phone || !isGoogleReturn(location.href)) return;
  finishing.value = true;
  try {
    router.replace(await finishGoogleLogin(location.href));
  } catch (e) {
    error.value = friendly(e);
    router.replace({ path: '/account' });
  } finally {
    finishing.value = false;
  }
});

// ---------- profile ----------
const photoInput = ref(null);
const photoBusy = ref(false);
const tint = computed(() => account.user?.color || '#535353');
const syncText = computed(() => {
  if (account.status === 'syncing') return 'Syncing…';
  if (account.status === 'offline' || !server.online) return "Offline. Your changes are kept here and sync by themselves when you're back online.";
  if (account.status === 'error') return `Couldn't sync: ${account.error}. Mantify keeps trying.`;
  return account.lastSync ? `Everything's in sync. Last checked ${relativeDate(account.lastSync)}.` : 'Syncing automatically…';
});
// Sync runs by itself (after every change, on reconnect and in the background). This stays only as a
// nudge for the impatient, and when something is waiting to go up.
const canSyncNow = computed(() => server.online && account.status !== 'syncing');
const year = new Date().getFullYear();

async function editName() {
  const v = await promptForm({ title: 'Profile details', confirmText: 'Save', fields: [{ key: 'name', label: 'Name', value: account.user?.name || '' }] });
  if (!v || !v.name.trim()) return;
  try {
    await updateProfile({ name: v.name.trim().slice(0, 60) });
    toast('Name updated');
  } catch (e) {
    toastError(friendly(e));
  }
}

async function editPassword() {
  const v = await promptForm({
    title: 'Change password',
    confirmText: 'Save',
    fields: [{ key: 'password', label: `New password (at least ${MIN_PASSWORD} characters)`, value: '', type: 'password' }],
  });
  if (!v) return;
  if (v.password.length < MIN_PASSWORD) return toastError(`Your password must contain at least ${MIN_PASSWORD} characters.`);
  try {
    await changePassword(v.password);
    toast('Password changed');
  } catch (e) {
    toastError(friendly(e));
  }
}

function photoMenu(e) {
  if (!account.user?.picture) return pickPhoto();
  openMenu(e, [
    { label: 'Choose photo', icon: 'image', run: pickPhoto },
    { label: 'Remove photo', icon: 'trash', danger: true, run: removePhoto },
  ]);
}
function pickPhoto() {
  photoInput.value?.click();
}
async function photoChosen(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  if (!/^image\//.test(file.type)) return toastError('Choose a photo (JPG, PNG or WebP).');
  photoBusy.value = true;
  try {
    let picture = await imageDataUrl(file, 320, 0.85);
    if (picture && picture.length > 88000) picture = await imageDataUrl(file, 240, 0.75);
    if (!picture) throw new Error("That photo couldn't be opened. Try another one.");
    await updateProfile({ picture });
    toast('Profile photo updated');
  } catch (err) {
    toastError(friendly(err));
  } finally {
    photoBusy.value = false;
  }
}
async function removePhoto() {
  try {
    await updateProfile({ picture: null });
    toast('Profile photo removed');
  } catch (e) {
    toastError(friendly(e));
  }
}
</script>

<template>
  <div class="page account">
    <!-- logged in: profile -->
    <template v-if="isLoggedIn">
      <header class="page-header prof" :style="{ '--tint': tint }">
        <button class="prof-avatar" :class="{ busy: photoBusy }" title="Change photo" aria-label="Change profile photo" @click="photoMenu">
          <UserAvatar :size="200" />
          <span class="prof-edit"><Icon name="edit" :size="40" /><span>Choose photo</span></span>
          <span v-if="photoBusy" class="prof-spin"><span class="spinner"></span></span>
        </button>
        <input ref="photoInput" type="file" accept="image/jpeg,image/png,image/webp,image/*" hidden @change="photoChosen" />
        <div class="prof-info">
          <span class="kind">Profile</span>
          <h1 class="prof-name" title="Edit name" @click="editName">{{ account.user.name }}</h1>
          <p class="prof-meta">
            {{ plural(library.playlists.length, 'playlist') }} · {{ plural(likedTracks.length, 'liked song') }} · {{ plural(downloadedTracks.length, 'download') }}
          </p>
        </div>
      </header>

      <div class="page-body" :style="{ '--tint': tint }">
        <div class="prof-actions">
          <button class="btn btn-outline btn-sm" @click="editName"><Icon name="edit" :size="14" /> Edit name</button>
          <button class="btn btn-outline btn-sm" @click="photoMenu"><Icon name="image" :size="14" /> {{ account.user.picture ? 'Change photo' : 'Add photo' }}</button>
        </div>

        <div class="cards">
          <RouterLink v-if="canMakeWrapped" to="/wrapped" class="card wrapped-card">
            <span class="w-kicker">Mantify Wrapped</span>
            <strong class="w-title">Your {{ year }} in music</strong>
            <span class="w-sub">Your top songs, artists and genres of the year, from all your devices.</span>
            <span class="w-go"><Icon name="arrow-right" :size="18" /></span>
          </RouterLink>

          <section class="card glass-card">
            <h2><Icon name="cloud" :size="20" /> On all your devices</h2>
            <p :class="account.status === 'error' ? 'err' : 'muted'">
              <span v-if="account.status === 'syncing'" class="spinner tiny"></span>{{ syncText }}
            </p>
            <p class="muted small">
              Your playlists, Liked Songs, Downloads list, the artists you follow and your Wrapped sync automatically, so they're always up to date. Log in with the same email on
              your phone or computer to get them there too.
            </p>
            <button class="btn btn-ghost btn-sm" :disabled="!canSyncNow" @click="sync()">Check now</button>
          </section>

          <section class="card glass-card">
            <h2><Icon name="user" :size="20" /> Account</h2>
            <p class="muted small">Logged in as <strong class="white">{{ account.user.email }}</strong>.</p>
            <div class="row-btns">
              <button class="btn btn-outline btn-sm" @click="editPassword"><Icon name="lock" :size="14" /> Change password</button>
              <button class="btn btn-white btn-sm" @click="logout"><Icon name="logout" :size="14" /> Log out</button>
            </div>
          </section>
        </div>
      </div>
    </template>

    <!-- logged out: log in, sign up, new password -->
    <div v-else class="signin">
      <div class="signin-card">
        <img src="/icon.svg" alt="" class="logo" />
        <h1>{{ heading }}</h1>
        <p v-if="mode === 'reset'" class="sub-head">Enter the email of your Mantify account and we'll send you a code to choose a new password.</p>
        <p v-else-if="mode === 'code'" class="sub-head">
          We sent a code to <strong class="white">{{ email.trim() }}</strong>. Enter it below with your new password.
        </p>

        <div v-if="error" class="banner" role="alert">
          <Icon name="alert" :size="20" />
          <span>{{ error }}</span>
        </div>
        <div v-else-if="!accountsReady" class="banner" role="alert">
          <Icon name="alert" :size="20" />
          <span>Accounts aren't switched on in this copy of Mantify yet. You can keep listening without one.</span>
        </div>

        <div v-if="finishing" class="finishing"><span class="spinner"></span> Logging you in…</div>

        <template v-else>
          <template v-if="mode === 'login' || mode === 'signup'">
            <button class="btn-google" type="button" :disabled="busy || googleBusy" @click="google">
              <span v-if="googleBusy" class="spinner"></span>
              <svg v-else class="g-logo" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              <span>{{ mode === 'signup' ? 'Sign up with Google' : 'Continue with Google' }}</span>
            </button>
            <div class="or"><span>or</span></div>
          </template>

          <form class="form" novalidate @submit.prevent="submit">
            <template v-if="mode !== 'code'">
              <label for="email" class="label">Email address</label>
              <input
                id="email"
                v-model="email"
                class="input"
                :class="{ invalid: emailErr }"
                type="email"
                inputmode="email"
                autocomplete="email"
                autocapitalize="off"
                spellcheck="false"
                placeholder="name@domain.com"
                :aria-invalid="Boolean(emailErr)"
                aria-describedby="email-err"
                @input="error = ''"
                @blur="touched.email = true"
              />
              <p v-if="emailErr" id="email-err" class="field-err"><Icon name="alert" :size="16" /> {{ emailErr }}</p>
            </template>

            <template v-if="mode === 'code'">
              <label for="code" class="label">Code</label>
              <input
                id="code"
                v-model="code"
                class="input code"
                :class="{ invalid: codeErr }"
                inputmode="numeric"
                autocomplete="one-time-code"
                maxlength="12"
                placeholder="123456"
                :aria-invalid="Boolean(codeErr)"
                @input="error = ''"
                @blur="touched.code = true"
              />
              <p v-if="codeErr" class="field-err"><Icon name="alert" :size="16" /> {{ codeErr }}</p>
            </template>

            <template v-if="mode !== 'reset'">
              <label for="password" class="label">{{ mode === 'login' ? 'Password' : mode === 'signup' ? 'Create a password' : 'New password' }}</label>
              <div class="pw">
                <input
                  id="password"
                  v-model="password"
                  class="input"
                  :class="{ invalid: passwordErr }"
                  :type="showPassword ? 'text' : 'password'"
                  :autocomplete="mode === 'login' ? 'current-password' : 'new-password'"
                  autocapitalize="off"
                  spellcheck="false"
                  placeholder="Password"
                  :aria-invalid="Boolean(passwordErr)"
                  @input="error = ''"
                  @blur="touched.password = true"
                />
                <button type="button" class="pw-eye" :aria-label="showPassword ? 'Hide password' : 'Show password'" @click="showPassword = !showPassword">
                  <Icon :name="showPassword ? 'eye-off' : 'eye'" :size="20" />
                </button>
              </div>
              <p v-if="passwordErr" class="field-err"><Icon name="alert" :size="16" /> {{ passwordErr }}</p>
              <p v-else-if="mode !== 'login'" class="hint">Use at least {{ MIN_PASSWORD }} characters.</p>
            </template>

            <template v-if="mode === 'signup'">
              <label for="name" class="label">Name</label>
              <input
                id="name"
                v-model="name"
                class="input"
                :class="{ invalid: nameErr }"
                autocomplete="nickname"
                maxlength="60"
                placeholder="What should we call you?"
                :aria-invalid="Boolean(nameErr)"
                @input="error = ''"
                @blur="touched.name = true"
              />
              <p v-if="nameErr" class="field-err"><Icon name="alert" :size="16" /> {{ nameErr }}</p>
              <p v-else class="hint">This appears on your profile.</p>
            </template>

            <button class="btn btn-primary wide" type="submit" :disabled="busy">
              <span v-if="busy" class="spinner dark"></span>
              <template v-else>{{ action }}</template>
            </button>
          </form>

          <button v-if="mode === 'login'" class="link" type="button" @click="switchMode('reset')">Forgot your password?</button>
          <button v-else-if="mode === 'code'" class="link" type="button" :disabled="busy" @click="resend">Send a new code</button>

          <div class="divider"></div>
          <p v-if="mode === 'login'" class="switch">
            Don't have an account? <button class="link inline" type="button" @click="switchMode('signup')">Sign up for Mantify</button>
          </p>
          <p v-else class="switch">
            {{ mode === 'signup' ? 'Already have an account?' : 'Remembered your password?' }}
            <button class="link inline" type="button" @click="switchMode('login')">Log in</button>
          </p>
        </template>

        <RouterLink to="/" class="later">Not now, keep listening</RouterLink>
      </div>
    </div>
  </div>
</template>

<style scoped>
.prof {
  display: flex;
  align-items: flex-end;
  gap: 24px;
  padding-top: 80px;
  padding-bottom: 24px;
  min-height: 340px;
}
.prof-avatar {
  position: relative;
  display: block;
  line-height: 0;
  padding: 0;
  border-radius: 50%;
  box-shadow: 0 4px 60px rgba(0, 0, 0, 0.5);
  flex: none;
  overflow: hidden;
}
.prof-avatar :deep(.avatar) {
  display: grid;
  line-height: 1;
  font-size: 80px !important;
}
.prof-edit,
.prof-spin {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  background: rgba(0, 0, 0, 0.6);
  color: #fff;
  font-size: 14px;
  font-weight: 700;
  opacity: 0;
  transition: opacity 0.2s;
}
.prof-spin {
  opacity: 1;
}
.prof-avatar:hover .prof-edit,
.prof-avatar:focus-visible .prof-edit {
  opacity: 1;
}
.prof-avatar.busy .prof-edit {
  display: none;
}
.prof-info {
  min-width: 0;
}
.kind {
  font-size: 14px;
}
.prof-name {
  font-size: clamp(32px, 6vw, 96px);
  font-weight: 900;
  letter-spacing: -0.04em;
  line-height: 1.05;
  margin: 8px 0 12px;
  cursor: pointer;
  word-break: break-word;
}
.prof-meta {
  font-size: 14px;
}
.prof-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  padding-top: 24px;
}
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 16px;
  padding: 24px 0;
}
.card {
  border-radius: 14px;
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  align-items: flex-start;
}
.card h2 {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 18px;
  font-weight: 700;
}
.row-btns {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.wrapped-card {
  position: relative;
  min-height: 170px;
  justify-content: flex-end;
  color: #fff;
  text-decoration: none;
  overflow: hidden;
  background: radial-gradient(circle at 85% 15%, #ff4632 0, transparent 45%), radial-gradient(circle at 10% 90%, #1ed760 0, transparent 50%), linear-gradient(135deg, #2d46b9, #8d67ab);
  transition: transform 0.2s;
}
.wrapped-card:hover {
  transform: translateY(-2px);
}
.w-kicker {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  opacity: 0.85;
}
.w-title {
  font-size: 26px;
  font-weight: 900;
  letter-spacing: -0.03em;
  line-height: 1.1;
}
.w-sub {
  font-size: 13px;
  opacity: 0.9;
}
.w-go {
  position: absolute;
  top: 16px;
  right: 16px;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.35);
  display: grid;
  place-items: center;
}
.small {
  font-size: 13px;
  line-height: 1.5;
}
.white {
  color: #fff;
}
.err {
  color: #ff8a96;
  font-size: 14px;
}

/* ---------- log in ---------- */
.account:has(> .signin) {
  padding-bottom: 0;
  display: flex;
  flex-direction: column;
}
.signin {
  flex: 1;
  display: flex;
  justify-content: center;
  padding: 64px 0 40px;
  min-height: 100%;
  background: radial-gradient(ellipse at 50% -10%, rgba(30, 215, 96, 0.22), transparent 55%), linear-gradient(180deg, #232323 0%, #121212 70%);
  margin: 0 -24px;
}
.signin-card {
  width: min(440px, 100%);
  padding: 32px 24px;
  text-align: center;
}
.logo {
  width: 52px;
  height: 52px;
}
.signin-card h1 {
  font-size: 32px;
  font-weight: 800;
  letter-spacing: -0.02em;
  margin: 16px 0 24px;
}
.sub-head {
  margin: -12px 0 24px;
  color: var(--muted);
  font-size: 14px;
  line-height: 1.5;
}
/* Spotify-style error: a solid red bar with an icon */
.banner {
  display: flex;
  align-items: center;
  gap: 12px;
  text-align: left;
  background: #e91429;
  color: #fff;
  border-radius: 6px;
  padding: 12px 16px;
  margin-bottom: 20px;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.4;
  animation: shake 0.35s ease;
}
@keyframes shake {
  20%, 60% { transform: translateX(-4px); }
  40%, 80% { transform: translateX(4px); }
}
.finishing {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 32px 0;
  font-weight: 700;
}
/* Spotify's "Continue with Google": an outlined pill with Google's G */
.btn-google {
  width: 100%;
  min-height: 48px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  border-radius: 999px;
  border: 1px solid #727272;
  background: transparent;
  color: #fff;
  font-size: 16px;
  font-weight: 700;
  transition: border-color 0.2s, transform 0.1s;
}
.btn-google:hover:not(:disabled) {
  border-color: #fff;
}
.btn-google:active:not(:disabled) {
  transform: scale(0.98);
}
.btn-google:disabled {
  opacity: 0.7;
}
.g-logo {
  width: 22px;
  height: 22px;
  flex: none;
}
.or {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  margin: 20px 0 8px;
  color: var(--muted);
  font-size: 13px;
}
.or::before,
.or::after {
  content: '';
  flex: 1;
  border-top: 1px solid #333;
}
.form {
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 8px;
}
.label {
  font-size: 14px;
  font-weight: 700;
  margin-top: 8px;
}
.input.invalid {
  box-shadow: inset 0 0 0 2px #f15e6c;
}
.input.code {
  letter-spacing: 0.3em;
  font-variant-numeric: tabular-nums;
}
.pw {
  position: relative;
}
.pw .input {
  width: 100%;
  padding-right: 48px;
}
.pw-eye {
  position: absolute;
  top: 50%;
  right: 6px;
  transform: translateY(-50%);
  width: 38px;
  height: 38px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: var(--muted);
}
.pw-eye:hover {
  color: #fff;
}
.field-err {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  color: #f15e6c;
  font-size: 13px;
  line-height: 1.4;
}
.field-err .icon {
  margin-top: 1px;
}
.hint {
  color: var(--muted);
  font-size: 12px;
}
.wide {
  width: 100%;
  margin-top: 16px;
  min-height: 48px;
  font-size: 16px;
}
.spinner.dark {
  border-color: rgba(0, 0, 0, 0.2);
  border-top-color: #000;
}
.spinner.tiny {
  width: 13px;
  height: 13px;
  border-width: 2px;
  margin-right: 8px;
  vertical-align: -1px;
  display: inline-block;
}
.link {
  display: inline-block;
  margin-top: 16px;
  color: #fff;
  font-weight: 700;
  font-size: 14px;
  text-decoration: underline;
  text-underline-offset: 3px;
}
.link.inline {
  margin: 0;
}
.link:disabled {
  opacity: 0.5;
}
.divider {
  border-top: 1px solid #2a2a2a;
  margin: 24px 0 20px;
}
.switch {
  color: var(--muted);
  font-size: 14px;
}
.later {
  display: inline-block;
  margin-top: 20px;
  color: var(--muted);
  font-weight: 700;
  font-size: 14px;
  text-decoration: underline;
  text-underline-offset: 3px;
}
@media (max-width: 899px) {
  .prof {
    flex-direction: column;
    align-items: flex-start;
    padding-top: calc(56px + var(--safe-t));
    min-height: 0;
  }
  .prof-avatar :deep(.avatar) {
    width: 128px !important;
    height: 128px !important;
    font-size: 52px !important;
  }
  .prof-edit {
    opacity: 0;
  }
  .prof-name {
    font-size: 32px;
  }
  .signin {
    margin: 0 -16px;
    padding-top: calc(40px + var(--safe-t));
  }
}
</style>
