<script setup>
// First start of the Android app: connect it to the Mantify server on your computer. "Search my
// Wi-Fi" finds it by itself; the address can also be typed (it is shown on the computer when the
// server starts).
import { ref, onBeforeUnmount } from 'vue';
import Icon from './Icon.vue';
import { settings } from '../store/settings.js';
import { toast } from '../store/ui.js';
import { normalizeAddress, probe, scanNetwork, useServer } from '../store/serverSetup.js';

const address = ref('');
const busy = ref(false);
const scanning = ref(false);
const progress = ref(0);
const error = ref('');
let scanAbort = null;

async function connect() {
  const base = normalizeAddress(address.value);
  if (!base) return (error.value = 'Type the address shown on your computer, like 192.168.1.20:5000');
  busy.value = true;
  error.value = '';
  try {
    if (await probe(base)) {
      await useServer(base);
      toast('Connected to your Mantify server');
    } else {
      error.value = `No Mantify server answered at ${base}. Check that it is running on your computer and that this phone is on the same Wi-Fi.`;
    }
  } finally {
    busy.value = false;
  }
}

async function scan() {
  scanning.value = true;
  progress.value = 0;
  error.value = '';
  scanAbort = new AbortController();
  try {
    const found = await scanNetwork({ onProgress: (p) => (progress.value = p), signal: scanAbort.signal });
    if (scanAbort.signal.aborted) return;
    if (found) {
      await useServer(found);
      toast(`Connected to your Mantify server (${found.replace(/^https?:\/\//, '')})`);
    } else {
      error.value = "Couldn't find the server on this Wi-Fi. Make sure Mantify is running on your computer, then try again or type its address.";
    }
  } finally {
    scanning.value = false;
  }
}

function skip() {
  scanAbort?.abort();
  settings.serverPrompted = true;
}
onBeforeUnmount(() => scanAbort?.abort());
</script>

<template>
  <div class="connect" role="dialog" aria-modal="true" aria-labelledby="connect-title">
    <div class="inner">
      <img src="/icon.svg" alt="" class="logo" />
      <h1 id="connect-title">Connect to your computer</h1>
      <p class="lead">Mantify searches, streams and downloads music through the Mantify server on your computer. Start it there, and keep this phone on the same Wi-Fi.</p>

      <button class="btn btn-green btn-lg wide" :disabled="scanning || busy" @click="scan">
        <Icon name="search" :size="18" /> {{ scanning ? 'Searching your Wi-Fi…' : 'Search my Wi-Fi' }}
      </button>
      <div v-if="scanning" class="bar" role="progressbar" :aria-valuenow="Math.round(progress * 100)" aria-valuemin="0" aria-valuemax="100">
        <span :style="{ width: `${Math.max(4, progress * 100)}%` }"></span>
      </div>

      <div class="or"><span>or type its address</span></div>
      <form class="row" @submit.prevent="connect">
        <input
          v-model="address"
          type="text"
          inputmode="url"
          autocapitalize="off"
          autocomplete="off"
          spellcheck="false"
          placeholder="192.168.1.20:5000"
          aria-label="Server address"
          :disabled="scanning"
        />
        <button class="btn btn-white" type="submit" :disabled="busy || scanning || !address.trim()">{{ busy ? 'Checking…' : 'Connect' }}</button>
      </form>
      <p class="hint">The address is shown on your computer when the Mantify server starts.</p>

      <p v-if="error" class="error" role="alert">{{ error }}</p>

      <button class="skip" @click="skip">Skip for now</button>
      <p class="hint small">Songs you downloaded still play without the server. You can connect later in Settings.</p>
    </div>
  </div>
</template>

<style scoped>
.connect {
  position: fixed;
  inset: 0;
  z-index: 200;
  background: radial-gradient(120% 70% at 50% 0%, #0f3d22 0%, #000 60%);
  overflow-y: auto;
  padding: calc(var(--safe-t) + 32px) 24px calc(var(--safe-b) + 24px);
}
.inner {
  max-width: 420px;
  margin: 0 auto;
  text-align: center;
}
.logo {
  width: 72px;
  height: 72px;
  margin: 0 auto 20px;
  display: block;
}
h1 {
  font-size: 26px;
  font-weight: 800;
  letter-spacing: -0.02em;
}
.lead {
  color: #cfcfcf;
  font-size: 15px;
  line-height: 1.5;
  margin: 12px 0 28px;
}
.btn-lg {
  height: 52px;
  font-size: 16px;
  gap: 10px;
}
.wide {
  width: 100%;
}
.btn-green {
  background: var(--accent);
  color: #000;
  font-weight: 800;
  border-radius: 999px;
}
.btn-green:disabled {
  opacity: 0.7;
}
.bar {
  height: 4px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.15);
  margin-top: 12px;
  overflow: hidden;
}
.bar span {
  display: block;
  height: 100%;
  background: var(--accent);
  transition: width 0.2s;
}
.or {
  display: flex;
  align-items: center;
  gap: 12px;
  color: var(--muted);
  font-size: 13px;
  margin: 28px 0 16px;
}
.or::before,
.or::after {
  content: '';
  flex: 1;
  height: 1px;
  background: #333;
}
.row {
  display: flex;
  gap: 8px;
}
.row input {
  flex: 1;
  min-width: 0;
  height: 48px;
  border-radius: 6px;
  border: 1px solid #555;
  background: #121212;
  padding: 0 14px;
  font-size: 16px;
  color: #fff;
  outline: none;
}
.row input:focus {
  border-color: #fff;
}
.row .btn {
  height: 48px;
}
.hint {
  color: var(--muted);
  font-size: 13px;
  margin-top: 10px;
  line-height: 1.45;
}
.hint.small {
  font-size: 12px;
  margin-top: 6px;
}
.error {
  margin-top: 16px;
  padding: 12px 14px;
  border-radius: 8px;
  background: rgba(255, 92, 108, 0.12);
  color: #ffb3bb;
  font-size: 14px;
  line-height: 1.45;
  text-align: left;
}
.skip {
  margin-top: 28px;
  font-weight: 700;
  color: #fff;
  font-size: 15px;
}
</style>
