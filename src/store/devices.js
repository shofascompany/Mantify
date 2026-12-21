// Mantify Connect: your account's devices, which one is playing, and controlling one from another.
// Each device keeps a row in Supabase (the presence table in supabase/setup.sql) up to date while
// Mantify is open: its name, kind, and what it's playing. To control another of your devices, this
// one writes a command into that device's row; that device checks its row a few times a second, runs
// the command (play, pause, next, previous, seek) and clears it. All rows belong to the one account,
// so your devices can drive each other, and no one else's.
import { reactive, computed, watch } from 'vue';
import { supabase, accountsReady } from '../lib/supabase.js';
import { account } from './account.js';
import { player, currentTrack, play, pause, next, prev, seek } from './player.js';
import { thisDevice } from './stats.js';
import { isNative } from '../lib/native.js';

const NAME_KEY = 'mantify.deviceName';
const HEARTBEAT_MS = 20000; // keep this device's row fresh
const COMMAND_MS = 2500; // how often a device checks for a control sent to it
const ONLINE_MS = 70000; // a row older than this means the device is offline

// ---------- this device's name and kind ----------
function detect() {
  const ua = navigator.userAgent || '';
  const touch = navigator.maxTouchPoints || 0;
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPod/.test(ua)
        ? 'iOS'
        : /iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1)
          ? 'iPadOS'
          : /Mac/.test(ua)
            ? 'Mac'
            : /Linux/.test(ua)
              ? 'Linux'
              : '';
  let kind = 'computer';
  if (isNative || /Android|iPhone|iPod/.test(ua) || (/Mobile/.test(ua) && touch > 0)) kind = 'phone';
  if (os === 'iPadOS' || (/Tablet/.test(ua) && touch > 0)) kind = 'tablet';
  let name;
  if (isNative) name = kind === 'tablet' ? 'Android tablet' : os === 'iOS' ? 'iPhone' : 'Android phone';
  else {
    const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    name = os ? `${browser} on ${os}` : browser;
  }
  return { kind, name };
}
const detected = detect();
export const thisDeviceKind = detected.kind;

export function deviceName() {
  return (localStorage.getItem(NAME_KEY) || '').trim() || detected.name;
}
export function renameThisDevice(name) {
  const v = String(name || '').trim().slice(0, 80);
  if (v) localStorage.setItem(NAME_KEY, v);
  else localStorage.removeItem(NAME_KEY);
  push();
}

// ---------- the account's devices ----------
export const presence = reactive({ list: [], ready: false });

function selfRow(device) {
  return {
    device,
    name: deviceName(),
    kind: thisDeviceKind,
    playing: Boolean(player.playing && currentTrack.value),
    title: currentTrack.value?.title || null,
    artist: currentTrack.value?.artist || null,
    updatedAt: Date.now(),
    online: true,
    isThis: true,
  };
}

export const devices = computed(() => presence.list);
export const activeDevice = computed(() => presence.list.find((d) => d.isThis && d.playing) || presence.list.find((d) => d.playing && d.online) || null);
export const playingElsewhere = computed(() => presence.list.find((d) => d.playing && d.online && !d.isThis) || null);
/** Other devices (not this one) that are online and can be controlled. */
export const otherDevices = computed(() => presence.list.filter((d) => !d.isThis && d.online));

let myDevice = null;

async function push() {
  if (!accountsReady || !account.user) return;
  const me = account.user;
  try {
    const sb = await supabase();
    const device = (myDevice ||= await thisDevice());
    await sb.from('presence').upsert({
      user_id: me.id,
      device,
      name: deviceName(),
      kind: thisDeviceKind,
      playing: Boolean(player.playing && currentTrack.value),
      title: currentTrack.value?.title ? String(currentTrack.value.title).slice(0, 300) : null,
      artist: currentTrack.value?.artist ? String(currentTrack.value.artist).slice(0, 300) : null,
      updated_at: new Date().toISOString(),
    });
  } catch {
    // The presence table may not be set up yet: the list just shows this device until it is.
  }
}

export async function refreshDevices() {
  if (!accountsReady || !account.user) {
    presence.list = [];
    presence.ready = true;
    return;
  }
  const me = account.user;
  const device = (myDevice ||= await thisDevice());
  try {
    const sb = await supabase();
    const { data, error } = await sb.from('presence').select('device, name, kind, playing, title, artist, updated_at').eq('user_id', me.id);
    if (error) throw error;
    if (account.user?.id !== me.id) return;
    const now = Date.now();
    const rows = (data || []).map((r) => {
      const at = Date.parse(r.updated_at) || 0;
      const isThis = r.device === device;
      return {
        device: r.device,
        name: (isThis ? deviceName() : r.name) || 'Device',
        kind: r.kind || 'computer',
        playing: isThis ? Boolean(player.playing && currentTrack.value) : Boolean(r.playing),
        title: isThis ? currentTrack.value?.title || null : r.title,
        artist: isThis ? currentTrack.value?.artist || null : r.artist,
        updatedAt: isThis ? now : at,
        online: isThis || now - at < ONLINE_MS,
        isThis,
      };
    });
    if (!rows.some((r) => r.isThis)) rows.push(selfRow(device));
    rows.sort((a, b) => Number(b.isThis) - Number(a.isThis) || Number(b.online) - Number(a.online) || Number(b.playing) - Number(a.playing) || b.updatedAt - a.updatedAt);
    presence.list = rows;
    presence.ready = true;
  } catch {
    presence.list = [selfRow(device)];
    presence.ready = true;
  }
}

// ---------- controlling another device ----------
const ALLOWED = new Set(['play', 'pause', 'next', 'prev', 'seek']);

/** Sends a control to one of your other devices (it runs it within a second or two). */
export async function controlDevice(targetDevice, action, position = null) {
  if (!accountsReady || !account.user || !targetDevice || !ALLOWED.has(action)) return;
  try {
    const sb = await supabase();
    const command = { action, at: Date.now() };
    if (action === 'seek' && Number.isFinite(position)) command.position = position;
    await sb.from('presence').update({ command, command_at: new Date().toISOString() }).eq('user_id', account.user.id).eq('device', targetDevice);
  } catch {
    /* the other device will catch up on its next check */
  }
}

let lastHandled = 0;
async function pollCommands() {
  if (!accountsReady || !account.user) return;
  const me = account.user;
  try {
    const sb = await supabase();
    const device = (myDevice ||= await thisDevice());
    const { data, error } = await sb.from('presence').select('command, command_at').eq('user_id', me.id).eq('device', device).maybeSingle();
    if (error || !data?.command || account.user?.id !== me.id) return;
    const at = Date.parse(data.command_at) || 0;
    if (at <= lastHandled) return; // already run
    lastHandled = at;
    runCommand(data.command);
    // Clear the mailbox and report the new state back.
    await sb.from('presence').update({ command: null, command_at: null }).eq('user_id', me.id).eq('device', device);
    setTimeout(push, 400);
  } catch {
    /* try again on the next tick */
  }
}

function runCommand(cmd) {
  if (!cmd || !ALLOWED.has(cmd.action)) return;
  if (cmd.action === 'play') play();
  else if (cmd.action === 'pause') pause();
  else if (cmd.action === 'next') next();
  else if (cmd.action === 'prev') prev();
  else if (cmd.action === 'seek' && Number.isFinite(cmd.position)) seek(cmd.position);
}

// ---------- keeping it up to date ----------
let heartbeat = null;
let commandLoop = null;
let pushTimer = null;
const pushSoon = () => {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(push, 400);
};

export function initDevices() {
  watch(
    () => account.user?.id,
    (id) => {
      clearInterval(heartbeat);
      clearInterval(commandLoop);
      if (!id) {
        presence.list = [];
        return;
      }
      lastHandled = Date.now(); // ignore any stale command from before this run
      push();
      refreshDevices();
      heartbeat = setInterval(() => !document.hidden && push(), HEARTBEAT_MS);
      commandLoop = setInterval(() => !document.hidden && pollCommands(), COMMAND_MS);
    },
    { immediate: true },
  );
  // Play, pause or a new song: tell the account straight away (so the other devices' list is current).
  watch(
    () => [player.playing, currentTrack.value?.id],
    () => account.user && pushSoon(),
  );
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && account.user) {
      push();
      refreshDevices();
      pollCommands();
    }
  });
  window.addEventListener('online', () => {
    if (account.user) {
      push();
      refreshDevices();
    }
  });
}
