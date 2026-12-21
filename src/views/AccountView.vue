<script setup>
// Sign in (just your email, no password: the first time creates the account; or Google on a
// computer when it is set up), and your profile once signed in: photo, name, Wrapped, sync.
// You can listen without an account; downloading needs one.
import { ref, computed, watch, nextTick, onMounted } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import Icon from '../components/Icon.vue';
import UserAvatar from '../components/UserAvatar.vue';
import { account, isLoggedIn, isPhoneAccount, signInWithEmail, signInWithGoogle, loadAccountConfig, updateProfile, sync } from '../store/account.js';
import { library, likedTracks, downloadedTracks } from '../store/library.js';
import { canReachServer, server, onPhone } from '../store/net.js';
import { promptForm, toast, toastError, openMenu } from '../store/ui.js';
import { logout } from '../store/actions.js';
import { imageDataUrl } from '../lib/media.js';
import { googleAllowedHere, renderGoogleButton } from '../lib/google.js';
import { plural, relativeDate } from '../lib/format.js';

const router = useRouter();
const route = useRoute();
const phone = onPhone();
const email = ref(account.lastEmail || '');
const touched = ref(false);
const busy = ref(false);
const error = ref(''); // shown in the red banner at the top
const googleBox = ref(null);
const googleError = ref('');
const photoInput = ref(null);
const photoBusy = ref(false);

const emailOk = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value.trim()));
const emailBad = computed(() => touched.value && email.value.trim() !== '' && !emailOk.value);
const googleHere = computed(() => !phone && Boolean(account.googleClientId) && googleAllowedHere());
// On a computer the account lives on the Mantify server; in the Android app it lives on the phone.
const serverDown = computed(() => !phone && server.checked && !canReachServer.value);
const next = computed(() => {
  const n = String(route.query.next || '');
  return n.startsWith('/') && !n.startsWith('//') ? n : '/';
});

function friendly(e) {
  const m = String(e?.message || e || '');
  if (!navigator.onLine) return "You're offline. Connect to the internet and try again.";
  if (/fetch|network|timed? ?out|reach/i.test(m)) return "Couldn't reach Mantify. Check your connection and try again.";
  return m || 'Something went wrong. Please try again.';
}

async function submit() {
  touched.value = true;
  error.value = '';
  if (!email.value.trim()) {
    error.value = 'Please enter your email address.';
    return;
  }
  if (!emailOk.value) return; // the field explains it
  if (serverDown.value) {
    error.value = "Couldn't reach Mantify. Check your connection and try again.";
    return;
  }
  busy.value = true;
  try {
    await signInWithEmail(email.value);
    router.replace(next.value);
  } catch (e) {
    error.value = friendly(e);
  } finally {
    busy.value = false;
  }
}

async function onGoogle(credential) {
  error.value = '';
  busy.value = true;
  try {
    await signInWithGoogle(credential);
    router.replace(next.value);
  } catch (e) {
    error.value = friendly(e);
  } finally {
    busy.value = false;
  }
}

async function drawGoogle() {
  if (!googleHere.value || isLoggedIn.value) return;
  await nextTick();
  if (!googleBox.value) return;
  try {
    googleError.value = '';
    await renderGoogleButton(googleBox.value, account.googleClientId, onGoogle, { width: Math.min(324, googleBox.value.clientWidth || 324) });
  } catch (e) {
    googleError.value = e.message;
  }
}
onMounted(() => loadAccountConfig().then(drawGoogle));
watch([googleHere, isLoggedIn], drawGoogle);

// ---------- profile ----------
const tint = computed(() => account.user?.color || '#535353');
const syncText = computed(() => {
  if (account.status === 'syncing') return 'Syncing…';
  if (account.status === 'offline') return "Offline. Changes are kept here and sync when you're back.";
  if (account.status === 'error') return `Not synced: ${account.error}`;
  return account.lastSync ? `Synced ${relativeDate(account.lastSync)}` : 'Not synced yet';
});
const cloudCount = computed(() => Object.keys(account.cloud).length);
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
    <!-- signed in: profile -->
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
          <RouterLink to="/wrapped" class="card wrapped-card">
            <span class="w-kicker">Mantify Wrapped</span>
            <strong class="w-title">Your {{ year }} in music</strong>
            <span class="w-sub">Your top songs, artists and genres of the year.</span>
            <span class="w-go"><Icon name="arrow-right" :size="18" /></span>
          </RouterLink>

          <section v-if="isPhoneAccount" class="card glass-card">
            <h2><Icon name="phone" :size="20" /> On this phone</h2>
            <p class="muted small">Your account, downloads, playlists and Wrapped are kept on this phone, so everything works offline too.</p>
          </section>

          <template v-else>
            <section class="card glass-card">
              <h2><Icon name="cloud" :size="20" /> Sync</h2>
              <p :class="account.status === 'error' ? 'err' : 'muted'">{{ syncText }}</p>
              <p class="muted small">Your playlists, Liked Songs and Downloads are saved in your account. Sign in with the same email on another computer to get them.</p>
              <button class="btn btn-outline btn-sm" :disabled="account.status === 'syncing' || !canReachServer" @click="sync()">Sync now</button>
            </section>

            <section class="card glass-card">
              <h2><Icon name="download-done" :size="20" /> Songs in your account</h2>
              <p class="big-num">{{ cloudCount }}</p>
              <p class="muted small">
                Downloaded songs are kept in your account, so your other devices get them straight away.
                <template v-if="account.uploading"> Saving {{ plural(account.uploading, 'song') }} from this device…</template>
              </p>
            </section>
          </template>

          <section class="card glass-card">
            <h2><Icon name="user" :size="20" /> Account</h2>
            <p class="muted small">Signed in as <strong class="white">{{ account.user.email }}</strong>.</p>
            <button class="btn btn-white btn-sm" @click="logout"><Icon name="logout" :size="14" /> Sign out</button>
          </section>
        </div>
      </div>
    </template>

    <!-- signed out: sign in -->
    <div v-else class="signin">
      <div class="signin-card">
        <img src="/icon.svg" alt="" class="logo" />
        <h1>Log in to Mantify</h1>

        <div v-if="error" class="banner" role="alert">
          <Icon name="alert" :size="20" />
          <span>{{ error }}</span>
        </div>
        <div v-else-if="serverDown" class="banner" role="alert">
          <Icon name="alert" :size="20" />
          <span>Couldn't reach Mantify right now. Check your connection and try again.</span>
        </div>

        <div v-if="googleHere" class="google">
          <div ref="googleBox" class="g-box"></div>
          <p v-if="googleError" class="field-err"><Icon name="alert" :size="16" /> {{ googleError }}</p>
          <div class="or"><span>or</span></div>
        </div>

        <form class="form" novalidate @submit.prevent="submit">
          <label for="email" class="label">Email address</label>
          <input
            id="email"
            v-model="email"
            class="input"
            :class="{ invalid: emailBad }"
            type="email"
            inputmode="email"
            autocomplete="email"
            autocapitalize="off"
            spellcheck="false"
            placeholder="name@domain.com"
            :aria-invalid="emailBad"
            aria-describedby="email-err"
            @input="error = ''"
            @blur="touched = true"
          />
          <p v-if="emailBad" id="email-err" class="field-err"><Icon name="alert" :size="16" /> This email is invalid. Make sure it's written like example@email.com</p>
          <button class="btn btn-primary wide" type="submit" :disabled="busy">
            <span v-if="busy" class="spinner dark"></span>
            <template v-else>Continue</template>
          </button>
        </form>

        <ul class="perks">
          <li><Icon name="download" :size="18" /> Download songs to play offline</li>
          <li><Icon name="sparkle" :size="18" /> Get your Mantify Wrapped every year</li>
          <li><Icon name="image" :size="18" /> Your own profile photo and playlist covers</li>
        </ul>

        <p class="muted small note">
          No password needed. The first time creates your account; after that the same email signs you straight in.
          <template v-if="phone"> Your account is kept on this phone.</template>
        </p>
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
.big-num {
  font-size: 40px;
  font-weight: 800;
  line-height: 1;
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

/* ---------- sign in ---------- */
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
.google {
  display: flex;
  flex-direction: column;
  align-items: center;
}
.g-box {
  min-height: 44px;
  width: 100%;
  display: flex;
  justify-content: center;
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
}
.input.invalid {
  box-shadow: inset 0 0 0 2px #f15e6c;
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
.wide {
  width: 100%;
  margin-top: 12px;
  min-height: 48px;
  font-size: 16px;
}
.spinner.dark {
  border-color: rgba(0, 0, 0, 0.2);
  border-top-color: #000;
}
.perks {
  list-style: none;
  margin: 28px 0 0;
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  text-align: left;
  font-size: 14px;
  border-radius: 14px;
  background: var(--glass);
  border: 1px solid var(--glass-edge);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
}
.perks li {
  display: flex;
  align-items: center;
  gap: 12px;
}
.perks .icon {
  color: var(--accent);
}
.note {
  margin-top: 20px;
}
.later {
  display: inline-block;
  margin-top: 16px;
  color: #fff;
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
