<script setup>
// Desktop top bar: back / forward, Home, the search box (with suggestions and recent searches),
// downloads in progress, and your account.
import { ref, computed, watch, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Icon from './Icon.vue';
import UserAvatar from './UserAvatar.vue';
import { ui, openMenu } from '../store/ui.js';
import { server, onPhone } from '../store/net.js';
import { settings, forgetSearch } from '../store/settings.js';
import { getSuggestions, searchState } from '../store/catalog.js';
import { activeDownloads } from '../store/downloads.js';
import { account, isLoggedIn } from '../store/account.js';
import { logout } from '../store/actions.js';
import { unreadCount } from '../store/artists.js';

const route = useRoute();
const router = useRouter();
const input = ref(null);
const focused = ref(false);
const suggestions = ref([]);
const active = ref(-1);

const canBack = computed(() => route.path !== '/' || Boolean(window.history.state?.back));
function back() {
  if (window.history.state?.back) router.back();
  else router.push('/');
}

// Typing searches straight away (like the desktop app); Enter searches now.
let typingTimer = null;
watch(
  () => ui.searchText,
  (q) => {
    clearTimeout(typingTimer);
    active.value = -1;
    if (!focused.value) return;
    loadSuggestions(q);
    typingTimer = setTimeout(() => go(q, { replace: route.name === 'search' }), 450);
  },
);
watch(
  () => route.query.q,
  (q) => {
    if (route.name === 'search' && typeof q === 'string' && q !== ui.searchText && !focused.value) ui.searchText = q;
  },
  { immediate: true },
);

let sugToken = 0;
async function loadSuggestions(q) {
  const mine = ++sugToken;
  const list = q.trim().length >= 2 ? await getSuggestions(q) : [];
  if (mine === sugToken) suggestions.value = list.slice(0, 8);
}

function go(q, { replace = false } = {}) {
  q = String(q || '').trim();
  const to = q ? { name: 'search', query: { q } } : { name: 'search' };
  if (route.name === 'search' && (route.query.q || '') === q) return;
  if (replace) router.replace(to);
  else router.push(to);
}

function submit(q = ui.searchText) {
  clearTimeout(typingTimer);
  ui.searchText = q;
  focused.value = false;
  input.value?.blur();
  go(q, { replace: route.name === 'search' });
}

const recent = computed(() => (ui.searchText.trim() ? [] : settings.recentSearches.slice(0, 8)));
const list = computed(() => (ui.searchText.trim() ? suggestions.value : recent.value));
const open = computed(() => focused.value && list.value.length > 0);

function onKey(e) {
  if (e.key === 'ArrowDown' && list.value.length) {
    e.preventDefault();
    active.value = (active.value + 1) % list.value.length;
  } else if (e.key === 'ArrowUp' && list.value.length) {
    e.preventDefault();
    active.value = (active.value - 1 + list.value.length) % list.value.length;
  } else if (e.key === 'Enter') {
    e.preventDefault();
    submit(active.value >= 0 ? list.value[active.value] : ui.searchText);
  } else if (e.key === 'Escape') {
    input.value?.blur();
  }
}

function focusSearch() {
  focused.value = true;
  if (route.name !== 'search') router.push(ui.searchText.trim() ? { name: 'search', query: { q: ui.searchText.trim() } } : { name: 'search' });
}
function clear() {
  ui.searchText = '';
  suggestions.value = [];
  nextTick(() => input.value?.focus());
  if (route.name === 'search') router.replace({ name: 'search' });
}
function blurLater() {
  setTimeout(() => (focused.value = false), 150);
}

// Ctrl+K / "/" focus the search box
window.addEventListener('keydown', (e) => {
  const tag = (e.target.tagName || '').toLowerCase();
  if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && tag !== 'input' && tag !== 'textarea')) {
    e.preventDefault();
    input.value?.focus();
  }
});

function accountMenu(e) {
  openMenu(
    e,
    [
      { label: 'Account', icon: 'user', run: () => router.push('/account') },
      { label: 'Settings', icon: 'settings', run: () => router.push('/settings') },
      { divider: true },
      { label: 'Sign out', icon: 'logout', run: logout },
    ],
    { title: account.user?.name, subtitle: account.user?.email },
  );
}
</script>

<template>
  <header class="topbar">
    <div class="left">
      <router-link to="/" class="logo" aria-label="Mantify home"><img src="/icon.svg" alt="" /></router-link>
      <button class="icon-btn solid nav" aria-label="Go back" :disabled="!canBack" @click="back"><Icon name="chevron-left" :size="20" /></button>
      <button class="icon-btn solid nav" aria-label="Go forward" @click="router.forward()"><Icon name="chevron-right" :size="20" /></button>
    </div>

    <div class="center">
      <router-link to="/" class="home-btn" :class="{ on: route.name === 'home' }" aria-label="Home" title="Home">
        <Icon :name="route.name === 'home' ? 'home-fill' : 'home'" :size="24" />
      </router-link>
      <div class="search" :class="{ focused, open }">
        <Icon name="search" :size="22" class="s-icon" />
        <input
          ref="input"
          v-model="ui.searchText"
          type="search"
          placeholder="What do you want to play?"
          aria-label="Search"
          autocomplete="off"
          enterkeyhint="search"
          spellcheck="false"
          @focus="focusSearch"
          @blur="blurLater"
          @keydown="onKey"
        />
        <button v-if="ui.searchText" class="icon-btn clear" aria-label="Clear search" @mousedown.prevent @click="clear"><Icon name="close" :size="20" /></button>
        <span class="divider"></span>
        <router-link :to="{ name: 'search' }" class="icon-btn browse" :class="{ on: route.name === 'search' && !searchState.query }" title="Browse" aria-label="Browse" @click="ui.searchText = ''">
          <Icon name="browse" :size="22" />
        </router-link>

        <div v-if="open" class="drop" @mousedown.prevent>
          <div v-if="!ui.searchText.trim()" class="drop-head">Recent searches</div>
          <div v-for="(s, i) in list" :key="s" class="drop-row" :class="{ active: i === active }" @click="submit(s)">
            <Icon :name="ui.searchText.trim() ? 'search' : 'clock'" :size="16" class="muted" />
            <span class="ellipsis">{{ s }}</span>
            <button v-if="!ui.searchText.trim()" class="icon-btn x" aria-label="Remove" @click.stop="forgetSearch(s)"><Icon name="close" :size="14" /></button>
          </div>
        </div>
      </div>
    </div>

    <div class="right">
      <span v-if="server.checked && !server.ok" class="offline" title="Downloaded songs still play. Searching and streaming need the Mantify server.">Offline</span>
      <router-link v-if="activeDownloads" to="/downloads" class="dl-pill" title="Downloads in progress">
        <span class="spinner small"></span>{{ activeDownloads }}
      </router-link>
      <router-link to="/whats-new" class="icon-btn bell" :class="{ on: route.name === 'whats-new' }" title="What's New" :aria-label="unreadCount ? `What's New: ${unreadCount} new` : `What's New`">
        <Icon name="bell" :size="20" />
        <span v-if="unreadCount" class="badge">{{ unreadCount > 9 ? '9+' : unreadCount }}</span>
      </router-link>
      <router-link to="/settings" class="icon-btn" title="Settings" aria-label="Settings"><Icon name="settings" :size="20" /></router-link>
      <button v-if="isLoggedIn" class="avatar-btn" :title="account.user?.name" aria-label="Account" @click="accountMenu">
        <UserAvatar :size="32" />
      </button>
      <template v-else-if="!onPhone()">
        <router-link to="/account" class="btn btn-white btn-md">Sign in</router-link>
      </template>
    </div>
  </header>
</template>

<style scoped>
.topbar {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 0 8px 0 16px;
  height: var(--topbar-h);
  position: relative;
  z-index: 30;
}
.left,
.right {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.right {
  justify-content: flex-end;
  gap: 12px;
}
.logo img {
  width: 32px;
  height: 32px;
  display: block;
  margin-right: 12px;
}
.nav {
  width: 32px;
  height: 32px;
}
.center {
  flex: 0 1 560px;
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.home-btn {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: #1f1f1f;
  display: grid;
  place-items: center;
  color: var(--muted);
  flex: none;
  transition: transform 0.1s, color 0.1s, background 0.1s;
}
.home-btn:hover {
  transform: scale(1.04);
  color: #fff;
  background: #2a2a2a;
}
.home-btn.on {
  color: #fff;
}
.search {
  position: relative;
  flex: 1;
  min-width: 0;
  height: 48px;
  border-radius: 500px;
  background: #1f1f1f;
  display: flex;
  align-items: center;
  transition: background 0.15s, box-shadow 0.15s;
}
.search:hover {
  background: #2a2a2a;
  box-shadow: inset 0 0 0 1px #333;
}
.search.focused {
  box-shadow: inset 0 0 0 2px #fff;
  background: #2a2a2a;
}
.search.open {
  border-radius: 24px 24px 0 0;
}
.s-icon {
  margin: 0 8px 0 12px;
  color: var(--muted);
  flex: none;
}
.search input {
  flex: 1;
  min-width: 0;
  height: 100%;
  background: none;
  border: 0;
  outline: none;
  font-size: 16px;
}
.search input::placeholder {
  color: #757575;
}
.search input::-webkit-search-cancel-button {
  display: none;
}
.clear {
  color: var(--muted);
}
.divider {
  width: 1px;
  height: 24px;
  background: #7c7c7c;
  margin: 0 4px;
  flex: none;
}
.browse {
  width: 40px;
  height: 40px;
  margin-right: 6px;
}
.browse.on {
  color: #fff;
}
.drop {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  background: #282828;
  border-radius: 0 0 16px 16px;
  padding: 4px 0 8px;
  box-shadow: 0 16px 24px rgba(0, 0, 0, 0.5);
}
.drop-head {
  font-size: 13px;
  font-weight: 700;
  color: var(--muted);
  padding: 8px 18px 4px;
}
.drop-row {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 0 10px 0 18px;
  height: 40px;
  cursor: pointer;
  font-size: 15px;
}
.drop-row:hover,
.drop-row.active {
  background: #3e3e3e;
}
.drop-row .x {
  margin-left: auto;
  width: 28px;
  height: 28px;
}
.offline {
  font-size: 12px;
  font-weight: 700;
  color: #ff8a96;
  background: rgba(255, 92, 108, 0.15);
  padding: 6px 10px;
  border-radius: 999px;
}
.dl-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  padding: 0 12px;
  border-radius: 16px;
  background: #1f1f1f;
  font-weight: 700;
  font-size: 13px;
}
.dl-pill:hover {
  background: #2a2a2a;
}
.spinner.small {
  width: 14px;
  height: 14px;
  border-width: 2px;
  border-top-color: var(--accent);
}
.bell {
  position: relative;
}
.bell.on {
  color: #fff;
}
.badge {
  position: absolute;
  top: 0;
  right: -2px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 8px;
  background: var(--accent);
  color: #000;
  font-size: 10px;
  font-weight: 800;
  display: grid;
  place-items: center;
}
.avatar-btn {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: #1f1f1f;
  display: grid;
  place-items: center;
  transition: transform 0.1s;
}
.avatar-btn:hover {
  transform: scale(1.04);
}
@media (max-width: 1100px) {
  .logo img {
    margin-right: 0;
  }
  .nav {
    display: none;
  }
}
</style>
