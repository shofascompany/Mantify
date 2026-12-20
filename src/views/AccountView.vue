<script setup>
// Sign in (email only, no password: the first time creates the account; or Google when it is set
// up), and your profile once signed in.
import { ref, computed, watch, nextTick, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../components/Icon.vue';
import UserAvatar from '../components/UserAvatar.vue';
import { account, isLoggedIn, signInWithEmail, signInWithGoogle, loadAccountConfig, renameAccount, sync } from '../store/account.js';
import { library, likedTracks, downloadedTracks } from '../store/library.js';
import { canReachServer, server } from '../store/net.js';
import { promptForm, toast } from '../store/ui.js';
import { logout } from '../store/actions.js';
import { googleAllowedHere, renderGoogleButton } from '../lib/google.js';
import { plural, relativeDate } from '../lib/format.js';

const router = useRouter();
const email = ref(account.lastEmail || '');
const busy = ref(false);
const error = ref('');
const googleBox = ref(null);
const googleError = ref('');

const emailOk = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value.trim()));
const googleHere = computed(() => Boolean(account.googleClientId) && googleAllowedHere());
const googleElsewhere = computed(() => Boolean(account.googleClientId) && !googleAllowedHere());

async function submit() {
  error.value = '';
  if (!emailOk.value) {
    error.value = 'Enter a valid email address.';
    return;
  }
  busy.value = true;
  try {
    await signInWithEmail(email.value);
    router.replace(router.currentRoute.value.query.next || '/');
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}

async function onGoogle(credential) {
  error.value = '';
  busy.value = true;
  try {
    await signInWithGoogle(credential);
    router.replace(router.currentRoute.value.query.next || '/');
  } catch (e) {
    error.value = e.message;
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
const syncText = computed(() => {
  if (account.status === 'syncing') return 'Syncing…';
  if (account.status === 'offline') return "Offline. Changes are saved here and sync when you're back.";
  if (account.status === 'error') return `Not synced: ${account.error}`;
  return account.lastSync ? `Synced ${relativeDate(account.lastSync)}` : 'Not synced yet';
});
const cloudCount = computed(() => Object.keys(account.cloud).length);

async function editName() {
  const v = await promptForm({ title: 'Profile details', confirmText: 'Save', fields: [{ key: 'name', label: 'Name', value: account.user?.name || '' }] });
  if (!v || !v.name.trim()) return;
  try {
    await renameAccount(v.name.trim());
    toast('Name updated');
  } catch (e) {
    toast(e.message);
  }
}
</script>

<template>
  <div class="page account">
    <!-- signed in: profile -->
    <template v-if="isLoggedIn">
      <header class="page-header prof" :style="{ '--tint': account.user.color || '#535353' }">
        <button class="prof-avatar" title="Edit name" @click="editName"><UserAvatar :size="200" /></button>
        <div class="prof-info">
          <span class="kind">Profile</span>
          <h1 class="prof-name" @click="editName">{{ account.user.name }}</h1>
          <p class="prof-meta">
            {{ account.user.email }} · {{ plural(library.playlists.length, 'playlist') }} · {{ plural(likedTracks.length, 'liked song') }} · {{ plural(downloadedTracks.length, 'download') }}
          </p>
        </div>
      </header>

      <div class="page-body" :style="{ '--tint': account.user.color || '#535353' }">
        <div class="cards">
          <section class="card">
            <h2><Icon name="cloud" :size="20" /> Sync</h2>
            <p :class="account.status === 'error' ? 'err' : 'muted'">{{ syncText }}</p>
            <p class="muted small">Your playlists, Liked Songs and Downloads are saved in your account on this Mantify server. Sign in with the same email on any device to get them.</p>
            <button class="btn btn-outline btn-sm" :disabled="account.status === 'syncing' || !canReachServer" @click="sync()">Sync now</button>
          </section>

          <section class="card">
            <h2><Icon name="download-done" :size="20" /> Songs in your account</h2>
            <p class="big-num">{{ cloudCount }}</p>
            <p class="muted small">
              Downloaded songs are kept in your account, so your other devices download them straight from there.
              <template v-if="account.uploading"> Saving {{ plural(account.uploading, 'song') }} from this device…</template>
            </p>
          </section>

          <section class="card">
            <h2><Icon name="user" :size="20" /> Account</h2>
            <p class="muted small">Signed in with {{ account.user.google ? 'Google and email' : 'email' }} as <strong class="white">{{ account.user.email }}</strong>.</p>
            <div class="row-btns">
              <button class="btn btn-outline btn-sm" @click="editName">Edit name</button>
              <button class="btn btn-white btn-sm" @click="logout"><Icon name="logout" :size="14" /> Sign out</button>
            </div>
          </section>
        </div>
      </div>
    </template>

    <!-- signed out: sign in -->
    <div v-else class="signin">
      <div class="signin-card">
        <img src="/icon.svg" alt="" class="logo" />
        <h1>Sign in to Mantify</h1>
        <p class="lead">Just your email. No password. The first time creates your account; after that the same email signs you straight in.</p>

        <div v-if="server.checked && !canReachServer" class="notice warn">
          <Icon name="alert" :size="18" /> Signing in needs the Mantify server. Start it on your computer and try again.
        </div>

        <div v-if="googleHere" class="google">
          <div ref="googleBox" class="g-box"></div>
          <p v-if="googleError" class="err small">{{ googleError }}</p>
          <div class="or"><span>or</span></div>
        </div>

        <form class="form" @submit.prevent="submit">
          <label for="email" class="label">Email address</label>
          <input
            id="email"
            v-model="email"
            class="input"
            type="email"
            inputmode="email"
            autocomplete="email"
            autocapitalize="off"
            spellcheck="false"
            placeholder="name@domain.com"
            required
            @input="error = ''"
          />
          <p v-if="error" class="err" role="alert"><Icon name="alert" :size="16" /> {{ error }}</p>
          <button class="btn btn-primary wide" type="submit" :disabled="busy || !canReachServer">
            <span v-if="busy" class="spinner dark"></span>
            <template v-else>Continue</template>
          </button>
        </form>

        <p v-if="googleElsewhere" class="muted small note">“Sign in with Google” works on the computer running Mantify (localhost). On this device, use your email: it opens the same account.</p>
        <p class="muted small note">Your playlists, Liked Songs and Downloads on this device are added to your account when you sign in.</p>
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
  border-radius: 50%;
  box-shadow: 0 4px 60px rgba(0, 0, 0, 0.5);
  flex: none;
}
.prof-avatar :deep(.avatar) {
  font-size: 80px !important;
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
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 16px;
  padding: 24px 0;
}
.card {
  background: rgba(0, 0, 0, 0.3);
  border-radius: 8px;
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
  display: flex;
  align-items: center;
  gap: 6px;
}
.row-btns {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.signin {
  display: flex;
  justify-content: center;
  padding: 72px 0 40px;
  min-height: 100%;
  background: linear-gradient(180deg, #2a2a2a 0%, #121212 70%);
  margin: 0 -24px;
}
.signin-card {
  width: min(440px, 100%);
  padding: 32px 24px;
  text-align: center;
}
.logo {
  width: 48px;
  height: 48px;
}
.signin-card h1 {
  font-size: 32px;
  font-weight: 800;
  letter-spacing: -0.02em;
  margin: 16px 0 8px;
}
.lead {
  color: var(--muted);
  font-size: 15px;
  line-height: 1.5;
  margin-bottom: 24px;
}
.notice {
  text-align: left;
  margin-bottom: 16px;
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
.wide {
  width: 100%;
  margin-top: 12px;
}
.spinner.dark {
  border-color: rgba(0, 0, 0, 0.2);
  border-top-color: #000;
}
.note {
  margin-top: 20px;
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
  .prof-name {
    font-size: 32px;
  }
  .signin {
    margin: 0 -16px;
    padding-top: calc(56px + var(--safe-t));
  }
}
</style>
