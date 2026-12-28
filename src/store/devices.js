// Mantify Connect: one account, one song, one device making the sound. Every device logged in to the
// account shows the same song at the same moment, and any of them can control it or move it.
//
// The devices talk over a live channel (Supabase Realtime), so a tap on one arrives on the other in a
// fraction of a second. Nothing is stored. The channel's name is a long random secret kept in the
// account itself, so only devices logged in to the account can find it.
//
// Messages:
//   state  the playing device tells the others what it plays (with the queue when that changed)
//   hello  a device that just arrived asks for the state
//   do     a control for the playing device: play, next, volume...
//   give   "you play now": the music moves to that device
//   bye    the playing device is closing
//   board  another device as a DJ controller (store/boards.js)
// `term` settles who plays: it goes up by one each time a device takes over, and the highest wins.
import { reactive, computed, ref, watch } from 'vue';
import { supabase, accountsReady } from '../lib/supabase.js';
import { account } from './account.js';
import * as P from './player.js';
import { player, currentTrack, isRemote } from './player.js';
import { getTrack, resolveTrack, transient } from './library.js';
import { audioOutput } from './audioOutput.js';
import { thisDevice } from './stats.js';
import { toast, ui } from './ui.js';
import { isNative, desktop } from '../lib/native.js';

const NAME_KEY = 'mantify.deviceName';
const SECRET_KEY = 'mantify.connect';
const WINDOW = 250; // songs of the queue that are shared, around the one playing
const BEHIND = 20;
const ANSWER_MS = 4000; // how long a device gets to answer
const GONE_MS = 8000; // a connection may drop for a moment
const SILENT_MS = 35000; // playing, but nothing heard from it
const BEAT_MS = 5000;
const LONG_PAUSE_MS = 10 * 60e3; // after this, play starts here instead of on the other device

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
  const big = Math.min(screen.width, screen.height) >= 600; // (also in the app: an Android tablet)
  if (os === 'iPadOS' || (/Tablet/.test(ua) && touch > 0) || (os === 'Android' && big)) kind = 'tablet';
  if (isNative) return { kind, name: os === 'iOS' ? 'iPhone' : `Android ${kind}` };
  if (desktop) return { kind: 'computer', name: 'Mantify on Windows' };
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return { kind, name: os ? `${browser} on ${os}` : browser };
}
const detected = detect();
export const thisDeviceKind = detected.kind;

const randomId = (bytes) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
const me = randomId(8); // this open copy of Mantify

export const connect = reactive({
  online: false, // the live connection is up
  activeId: '', // the device with the music ('' when none has played yet)
  active: null, // what is known about it: { name, kind, out }
  moving: '', // the device the music is moving to
  others: [], // [{ id, name, kind, device }]
  name: readName(),
});

function readName() {
  return (localStorage.getItem(NAME_KEY) || '').trim() || detected.name;
}
export function renameThisDevice(name) {
  const v = String(name || '').trim().slice(0, 40);
  if (v) localStorage.setItem(NAME_KEY, v);
  else localStorage.removeItem(NAME_KEY);
  connect.name = readName();
  announce();
  soon();
}

/** The device with the music when it isn't this one: { id, name, kind, out }, or null. */
export const activeElsewhere = computed(() => {
  const id = connect.activeId;
  return id && id !== me ? { id, name: 'Another device', kind: 'computer', ...connect.active, ...connect.others.find((d) => d.id === id) } : null;
});
/** The devices the music can move to (the one with the music now is not in it). */
export const otherDevices = computed(() => {
  const list = connect.others.filter((d) => d.id !== connect.activeId);
  return activeElsewhere.value ? [{ id: me, name: connect.name, kind: thisDeviceKind, isThis: true }, ...list] : list;
});
const nameOf = (id) => connect.others.find((d) => d.id === id)?.name || connect.active?.name || 'That device';

// ---------- songs, as they travel between devices ----------
// Songs from the catalog can play anywhere. A file that is only on one device can't: the others
// show it, but can't take it over (unless its catalog version is known, see store/phoneVideos.js).
const isThere = (id) => String(id).startsWith('there:');
const sharedId = (t) => t?.youtubeId || t?.videoId || null;
const keyOf = (t) => (sharedId(t) ? `yt:${sharedId(t)}` : isThere(t.id) ? t.id : `there:${t.id}`);

const pack = (id) => packTrack(getTrack(id));
export function packTrack(t) {
  if (!t) return null;
  const x = { title: t.title, artist: t.artist, album: t.album || '', duration: t.duration || null, color: t.color || null };
  const shared = sharedId(t);
  if (!shared) return { ...x, there: keyOf(t) };
  const own = Boolean(t.youtubeId);
  return {
    ...x,
    id: shared,
    kind: own ? t.kind : 'song',
    artists: t.artists || null,
    albumId: t.albumId || null,
    explicit: Boolean(t.explicit),
    cover: (own && t.artUrl) || null,
  };
}
/** The song as this device knows it, or null: a file that only the other device has. */
export function unpackTrack(x) {
  if (!x) return null;
  if (x.there) return getTrack(String(x.there).replace(/^there:/, '')) || null;
  return getTrack(unpack(x));
}
export const showTrack = (x) => (x ? getTrack(unpack(x)) : null);
function unpack(x) {
  if (!x) return null;
  if (x.there) {
    transient[x.there] ||= { ...x, id: x.there, source: 'remote', kind: 'song', liked: false, downloaded: false, cover: null, playCount: 0 };
    return x.there;
  }
  const t = resolveTrack(x);
  if (x.color && !t.color) t.color = x.color;
  return t.id;
}
const packAll = (ids) => ids.map(pack).filter(Boolean);
const unpackAll = (list) => (Array.isArray(list) ? list.map(unpack).filter(Boolean) : []);

// ---------- the live channel ----------
let channel = null;
let client = null;
let userId = null;
let joinRun = 0;
let myDevice = '';
let term = 0;
let unsure = false; // took over before hearing whether another device was playing
let heardBack = false;

const say = (event, payload) => {
  if (!channel || !connect.online) return;
  channel.send({ type: 'broadcast', event, payload: JSON.parse(JSON.stringify({ from: me, ...payload })) }).catch(() => {});
};
const announce = () => connect.online && channel?.track({ name: connect.name, kind: thisDeviceKind, device: myDevice }).catch(() => {});

/** The account's channel name. Made once, by the first device; the others read it. */
async function secretFor(sb, uid) {
  const good = (s) => /^[0-9a-f]{32}$/.test(s || '');
  const read = async () => {
    const { data, error } = await sb.auth.getUser();
    if (error) throw error;
    return data.user?.user_metadata?.connect;
  };
  let secret = await read();
  if (!good(secret)) {
    const { error } = await sb.auth.updateUser({ data: { connect: randomId(16) } });
    if (error) throw error;
    // Two devices may do this at once: the one saved last counts for both.
    await new Promise((r) => setTimeout(r, 1200));
    secret = await read();
  }
  if (!good(secret)) throw new Error('no channel');
  localStorage.setItem(SECRET_KEY, JSON.stringify({ uid, secret }));
  return secret;
}
function savedSecret(uid) {
  try {
    const s = JSON.parse(localStorage.getItem(SECRET_KEY));
    return s?.uid === uid ? s.secret : null;
  } catch {
    return null;
  }
}

let retryTimer = null;
async function join(uid) {
  const run = ++joinRun;
  clearTimeout(retryTimer);
  drop();
  userId = uid;
  if (!uid || !accountsReady) return;
  try {
    client = await supabase();
    myDevice ||= await thisDevice();
    const known = savedSecret(uid);
    const secret = known || (await secretFor(client, uid));
    if (run !== joinRun) return;
    open(secret, run);
    // Joined with the name kept from last time (that is quicker): make sure it is still the right one.
    if (known) {
      const now = await secretFor(client, uid);
      if (run === joinRun && now !== known) join(uid);
    }
  } catch {
    if (run !== joinRun || channel) return;
    retryTimer = setTimeout(() => join(uid), 15000);
    letGo();
  }
}

function open(secret, run) {
  heardBack = false;
  const ch = client.channel(`connect:${secret}`, { config: { broadcast: { self: false, ack: false }, presence: { key: me } } });
  channel = ch;
  const on = (event, fn) => ch.on('broadcast', { event }, ({ payload }) => channel === ch && payload?.from && payload.from !== me && fn(payload));
  on('state', onState);
  on('hello', () => connect.activeId === me && publish(true));
  on('do', onDo);
  on('give', onGive);
  on('bye', (m) => m.from === connect.activeId && letGo());
  on('board', (m) => m.to === me && boardHeard(m.from, m.type, m));
  ch.on('presence', { event: 'sync' }, () => channel === ch && onPresence(ch.presenceState()));
  ch.subscribe((status) => {
    if (run !== joinRun || channel !== ch) return;
    connect.online = status === 'SUBSCRIBED';
    clearTimeout(lostTimer);
    if (connect.online) {
      announce();
      if (connect.activeId === me) publish(true);
      else say('hello', {});
      setTimeout(() => {
        if (channel !== ch || !connect.online) return;
        heardBack = true;
        unsure = false;
      }, 2500);
    } else {
      heardBack = false;
      if (isRemote()) lostTimer = setTimeout(letGo, GONE_MS + 4000);
    }
  });
}

function drop() {
  connect.online = false;
  connect.others = [];
  clearTimeout(lostTimer);
  clearTimeout(goneTimer);
  const old = channel;
  channel = null;
  if (old) client?.removeChannel(old).catch(() => {});
}

/** Logging out: this device stops taking part. */
export function leaveDevices() {
  if (connect.activeId === me) say('bye', {});
  joinRun++;
  clearTimeout(retryTimer);
  localStorage.removeItem(SECRET_KEY);
  localStorage.removeItem(DEVICES_KEY);
  knownDevices.value = [];
  drop();
  userId = null;
  P.endRemote();
  term = 0;
  Object.assign(connect, { activeId: '', active: null, moving: '' });
}

// ---------- the DJ's controllers (store/boards.js) ----------
let boardHeard = () => {};
export const onBoard = (fn) => (boardHeard = fn);
export const sendBoard = (to, type, more) => say('board', { to, type, ...more });
const seenFns = new Set();
export const onDevicesSeen = (fn) => seenFns.add(fn);
/** The devices that have been open with this account, newest first: [{ device, name, kind, at }] */
const DEVICES_KEY = 'mantify.devices';
export const knownDevices = ref(readDevices());
function readDevices() {
  try {
    const list = JSON.parse(localStorage.getItem(DEVICES_KEY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
function noteDevices() {
  const now = connect.others.filter((d) => d.device && d.device !== myDevice).map(({ device, name, kind }) => ({ device, name, kind, at: Date.now() }));
  if (now.length) {
    const ids = new Set(now.map((d) => d.device));
    knownDevices.value = [...now, ...knownDevices.value.filter((d) => !ids.has(d.device) && Date.now() - d.at < 60 * 864e5)].slice(0, 12);
    localStorage.setItem(DEVICES_KEY, JSON.stringify(knownDevices.value));
  }
  for (const fn of seenFns) fn();
}

let lostTimer = null; // our own connection is down
let goneTimer = null; // the playing device's is
function onPresence(state) {
  connect.others = Object.entries(state)
    .filter(([id, metas]) => id !== me && metas.length && !(isNative && metas[0].device === myDevice)) // (this phone, before it was reopened)
    .map(([id, metas]) => ({ id, name: String(metas.at(-1).name || 'Device').slice(0, 40), kind: metas.at(-1).kind || 'computer', device: metas.at(-1).device || '' }))
    .sort((a, b) => a.name.localeCompare(b.name));
  noteDevices();
  clearTimeout(goneTimer);
  if (isRemote() && !connect.others.some((d) => d.id === connect.activeId)) goneTimer = setTimeout(letGo, GONE_MS);
}

// ---------- this device has the music: tell the others ----------
let queueNo = 0;
let sentQueue = '';
let lastSent = 0;
let sendTimer = null;
const answered = {}; // device -> the number of its last control that was done here

function describe(withQueue) {
  const base = Math.max(0, Math.floor((player.index - BEHIND) / 50) * 50);
  const key = `${me}:${queueNo}:${base}`;
  const s = {
    term,
    name: connect.name,
    kind: thisDeviceKind,
    out: audioOutput.known ? { type: audioOutput.type, name: audioOutput.name } : null,
    playing: player.playing,
    loading: player.loading || player.waiting,
    needsTap: player.needsTap,
    at: player.currentTime,
    duration: player.duration,
    i: player.index,
    base,
    key,
    volume: player.volume,
    muted: player.muted,
    shuffle: player.shuffle,
    smart: player.smart,
    repeat: player.repeat,
    speed: player.speed,
    context: player.context,
    sleepAt: player.sleepAt,
    sleepEnd: player.sleepEndOfTrack,
    answered,
  };
  if (withQueue || key !== sentQueue) {
    // Positions must stay the same for everyone, so a song that can't be described still takes its place.
    s.queue = player.queue.slice(base, base + WINDOW).map((id) => pack(id) || { there: `there:${id}`, title: 'Unknown song', artist: '' });
    s.recommended = s.queue.map((x, n) => (player.recommended.includes(player.queue[base + n]) ? n : -1)).filter((n) => n >= 0);
  }
  return s;
}

function publish(withQueue = false) {
  clearTimeout(sendTimer);
  sendTimer = null;
  if (connect.activeId !== me || !connect.online || !currentTrack.value) return;
  if (!withQueue && !connect.others.length) return; // nobody is listening: a newcomer says hello
  lastSent = Date.now();
  const s = describe(withQueue);
  if (s.queue) sentQueue = s.key;
  say('state', s);
}
function soon(ms = 30) {
  if (sendTimer || connect.activeId !== me) return;
  sendTimer = setTimeout(publish, Math.max(ms, lastSent + 120 - Date.now()));
}

/** From now on the music is on this device. */
function claim() {
  term++;
  unsure = !heardBack;
  sentQueue = '';
  clearTimeout(goneTimer);
  Object.assign(connect, { activeId: me, active: null, moving: '' });
  soon();
}

function onDo({ from, to, n, action, value }) {
  if (to !== me || connect.activeId !== me) return;
  answered[from] = n;
  const wasOpen = ui.nowPlaying;
  const at = (v) => {
    const same = (i) => player.queue[i] && keyOf(getTrack(player.queue[i]) || { id: player.queue[i] }) === v.key;
    return same(v.i) ? v.i : player.queue.findIndex((_, i) => same(i));
  };
  const run = {
    play: () => P.play(),
    pause: () => P.pause(),
    next: () => P.next(),
    prev: () => P.prev(),
    seek: () => P.seek(value),
    volume: () => P.setSound(value),
    speed: () => P.setSpeed(value),
    shuffle: () => P.toggleShuffle(),
    repeat: () => (player.repeat = value),
    sleep: () => (value == null ? P.cancelSleep(false) : P.setSleepTimer(value)),
    jump: () => P.jumpTo(at(value)),
    remove: () => P.removeFromQueue(at(value)),
    move: () => P.moveInQueue(at(value), value.to),
    clear: () => P.clearUpNext(),
    add: () => P.addToQueue(unpackAll(value).map(getTrack)),
    playnext: () => P.playNext(unpackAll(value).map(getTrack)),
    list: () => {
      if (value.shuffle) player.shuffle = true;
      P.playList(unpackAll(value.songs), value.i, value.context);
    },
  }[action];
  run?.();
  ui.nowPlaying = wasOpen; // a song chosen on another device doesn't open the player here
  // The player reports playing and paused a moment later: answer once it has.
  setTimeout(publish, 150);
}

// ---------- another device has the music: show it, and control it ----------
const shown = { at: 0, since: 0, heard: 0, base: 0, key: '', pausedSince: 0 };
let count = 0; // controls sent
let confirmed = 0; // the last one that was answered
let sentAt = 0;
let answerTimer = null;
let askedAt = 0;
let tapTold = false;

function askQueue() {
  if (Date.now() - askedAt < 1000) return;
  askedAt = Date.now();
  say('hello', {});
}

function onState(s) {
  if (connect.activeId === me) {
    const theirs = s.term > term || (s.term === term && s.from > me);
    if (!theirs) return soon(); // it missed that the music is here now
    if (unsure) {
      // Pressed play here right after opening, before knowing another device was playing: this one counts.
      unsure = false;
      term = s.term;
      claim();
      return;
    }
  } else if (connect.activeId && (s.term < term || (s.term === term && s.from < connect.activeId))) return;
  term = Math.max(term, s.term);
  heardBack = true;
  clearTimeout(goneTimer);
  if (connect.activeId !== s.from) {
    clearTimeout(answerTimer);
    confirmed = count;
    shown.key = '';
    tapTold = false;
    connect.activeId = s.from;
    connect.moving = '';
  }
  connect.active = { name: s.name, kind: s.kind, out: s.out };
  if (!isRemote()) {
    if (!s.queue) {
      if (player.playing) P.pause();
      return askQueue();
    }
    P.startRemote(control);
    shown.pausedSince = s.playing ? 0 : Date.now();
  }
  confirmed = Math.max(confirmed, s.answered?.[me] || 0);
  if (confirmed >= count) clearTimeout(answerTimer);
  // What was just tapped here is shown already; anything sent before it arrived there is old news.
  if (pendingSound || (confirmed < count && Date.now() - sentAt < ANSWER_MS)) return;
  show(s);
}

function show(s) {
  if (s.queue) {
    shown.key = s.key;
    shown.base = s.base;
    player.queue = unpackAll(s.queue);
    player.original = null;
    player.recommended = (s.recommended || []).map((n) => player.queue[n]).filter(Boolean);
  } else if (s.key !== shown.key) return askQueue();
  if (s.playing) shown.pausedSince = 0;
  else shown.pausedSince ||= Date.now();
  shown.at = s.at || 0;
  shown.since = shown.heard = performance.now();
  Object.assign(player, {
    index: s.i - s.base,
    playing: Boolean(s.playing),
    loading: Boolean(s.loading),
    waiting: false,
    duration: s.duration || 0,
    currentTime: shown.at,
    volume: s.volume,
    muted: Boolean(s.muted),
    shuffle: Boolean(s.shuffle),
    smart: Boolean(s.smart),
    repeat: s.repeat,
    speed: s.speed || 1,
    context: s.context || null,
    sleepAt: s.sleepAt || null,
    sleepEndOfTrack: Boolean(s.sleepEnd),
  });
  if (s.needsTap && !tapTold) toast(`Tap Mantify once on ${s.name} to allow sound there`);
  tapTold = Boolean(s.needsTap);
}

// The position moves along by itself between messages.
function moveOn() {
  if (!isRemote() || !player.playing || player.loading) return;
  const now = performance.now();
  if (now - shown.heard > SILENT_MS && connect.online) return letGo();
  const t = shown.at + ((now - shown.since) / 1000) * player.speed;
  player.currentTime = player.duration ? Math.min(t, player.duration) : t;
}
function jumpClock(t) {
  shown.at = player.currentTime = t;
  shown.since = performance.now();
}

/** The playing device is gone: the song stays here, paused where it was. */
function letGo() {
  if (!connect.activeId || connect.activeId === me) return;
  const { playing } = player;
  const name = connect.active?.name || 'The other device';
  clearTimeout(answerTimer);
  if (isRemote()) {
    dropThere();
    P.endRemote();
    if (playing) toast(`${name} went offline. Press play to go on here.`);
  }
  Object.assign(connect, { activeId: '', active: null, moving: '' });
}

/** Songs that only exist on the other device can't play here. */
function dropThere() {
  if (!player.queue.some(isThere)) return;
  const current = player.queue[player.index];
  const after = player.queue.slice(player.index).find((id) => !isThere(id));
  player.queue = player.queue.filter((id) => !isThere(id));
  player.index = player.queue.length ? Math.max(0, player.queue.indexOf(after)) : -1;
  if (isThere(current)) player.currentTime = 0;
}

/** Brings the music to this device (it is loaded by whoever called this). */
function takeOver() {
  dropThere();
  P.endRemote();
  claim();
}

function send(action, value) {
  count++;
  sentAt = Date.now();
  say('do', { to: connect.activeId, n: count, action, value });
  const mine = count;
  const to = connect.activeId;
  clearTimeout(answerTimer);
  answerTimer = setTimeout(() => {
    if (confirmed >= mine || connect.activeId !== to || !isRemote()) return;
    const name = nameOf(to);
    if (['play', 'list', 'jump', 'next', 'prev'].includes(action) && !isThere(player.queue[player.index])) {
      // It doesn't answer (asleep, or no connection): the music shouldn't wait for it.
      toast(`${name} isn't answering. Playing here instead.`);
      const at = action === 'play' ? player.currentTime : 0;
      takeOver();
      P.playHere({ play: true, at });
    } else {
      toast(`${name} isn't answering`);
      askQueue();
    }
  }, ANSWER_MS);
}

// Dragging the volume: at most ten messages a second, always ending on the last value.
let pendingSound = null;
let soundTimer = null;
function sendSound(value) {
  pendingSound = value;
  soundTimer ||= setTimeout(() => {
    soundTimer = null;
    const v = pendingSound;
    pendingSound = null;
    if (v && isRemote()) send('volume', v);
  }, 100);
}

const pausedLong = () => !player.playing && shown.pausedSince && Date.now() - shown.pausedSince > LONG_PAUSE_MS;

/** Every control of the player comes here while another device plays. The change is shown at once and
 *  sent. -> true when that is all; false when the player should do it on this device after all. */
function control(action, value) {
  const go = (i) => {
    player.index = i;
    player.duration = currentTrack.value?.duration || 0;
    player.loading = true;
    jumpClock(0);
  };
  const shareable = (ids) => packAll(ids).filter((x) => !x.there);
  switch (action) {
    case 'video':
      takeOver();
      return false;
    case 'play':
      if (pausedLong() && !isThere(player.queue[player.index])) {
        moveTo(me, true);
        return true;
      }
      player.playing = true;
      jumpClock(player.currentTime);
      send(action);
      return true;
    case 'pause':
      player.playing = false;
      shown.pausedSince = Date.now();
      send(action);
      return true;
    case 'next':
      if (player.index < player.queue.length - 1) go(player.index + 1);
      send(action);
      return true;
    case 'prev':
      if (player.currentTime > 3 || player.index <= 0) jumpClock(0);
      else go(player.index - 1);
      send(action);
      return true;
    case 'seek':
      jumpClock(player.duration ? Math.min(value, player.duration) : value);
      send(action, player.currentTime);
      return true;
    case 'jump': {
      const key = keyOf(getTrack(player.queue[value]));
      go(value);
      send(action, { i: value + shown.base, key });
      return true;
    }
    case 'remove': {
      const key = keyOf(getTrack(player.queue[value]));
      player.queue.splice(value, 1);
      if (value < player.index) player.index--;
      send(action, { i: value + shown.base, key });
      return true;
    }
    case 'move': {
      const key = keyOf(getTrack(player.queue[value.from]));
      player.queue.splice(value.to, 0, ...player.queue.splice(value.from, 1));
      send(action, { i: value.from + shown.base, key, to: value.to + shown.base });
      return true;
    }
    case 'clear':
      player.queue.splice(player.index + 1);
      send(action);
      return true;
    case 'add':
    case 'playnext': {
      const songs = shareable(value);
      if (songs.length < value.length) toast(songs.length ? 'Songs that are only on this device were left out' : `This song is only on this device. Move the music here to play it.`);
      if (!songs.length) return true;
      player.queue.splice(action === 'add' ? player.queue.length : player.index + 1, 0, ...unpackAll(songs));
      send(action, songs);
      return true;
    }
    case 'list': {
      const chosen = value.ids[value.i];
      const can = sharedId(getTrack(chosen));
      // A video, a file only this device has, or a device left alone for long: play it here.
      if (value.video || !can || pausedLong()) {
        takeOver();
        return false;
      }
      let ids = value.ids;
      if (ids.length > WINDOW) {
        if (value.shuffle || player.shuffle) ids = [chosen, ...ids.filter((_, i) => i !== value.i).sort(() => Math.random() - 0.5).slice(0, WINDOW - 1)];
        else ids = ids.slice(Math.max(0, value.i - BEHIND)).slice(0, WINDOW);
      }
      ids = ids.filter((id) => sharedId(getTrack(id)));
      const i = value.ids === ids ? value.i : Math.max(0, ids.indexOf(chosen));
      const songs = packAll(ids);
      player.queue = unpackAll(songs);
      player.recommended = [];
      player.context = value.context;
      player.playing = true;
      go(i);
      send(action, { songs, i, context: value.context, shuffle: value.shuffle });
      return true;
    }
    case 'volume':
      sendSound(value);
      return true;
    default: // shuffle, repeat, speed, sleep
      send(action, value);
      return true;
  }
}

// ---------- moving the music ----------
let moveTimer = null;
/** Moves the music to one of your devices: same song, same second, same queue. */
export function moveTo(id, play = player.playing) {
  if (!id || id === connect.activeId) return;
  const t = currentTrack.value;
  if (!t) return toast('Play a song first, then choose a device');
  if (id !== me ? !sharedId(t) : isThere(t.id)) return toast(`“${t.title}” is only on ${id === me ? nameOf(connect.activeId) : 'this device'}, so it can't move`);
  const at = player.currentTime;
  if (id === me) {
    takeOver();
    P.playHere({ play, at });
    return;
  }
  connect.moving = id;
  const s = describe(true);
  say('give', { to: id, state: { ...s, playing: play, term, at } });
  clearTimeout(moveTimer);
  moveTimer = setTimeout(() => {
    if (connect.moving !== id) return;
    connect.moving = '';
    toast(`${nameOf(id)} isn't answering. Open Mantify on it and try again.`);
  }, ANSWER_MS + 1000);
}

function onGive({ to, state: s }) {
  if (to !== me || !Array.isArray(s?.queue)) return;
  term = Math.max(term, s.term || 0);
  const current = unpack(s.queue[s.i - s.base]);
  P.endRemote();
  // (The songs only the other device has are left out.)
  player.queue = unpackAll(s.queue);
  player.index = Math.max(0, s.i - s.base);
  player.original = null;
  player.recommended = (s.recommended || []).map((n) => player.queue[n]).filter(Boolean);
  Object.assign(player, { shuffle: Boolean(s.shuffle), smart: Boolean(s.smart), repeat: s.repeat || 'off', context: s.context || null, video: false });
  dropThere();
  if (!current || !player.queue.length) return;
  P.setSpeed(s.speed || 1);
  claim();
  P.playHere({ play: Boolean(s.playing), at: s.at || 0 });
}

// ---------- start ----------
export function initDevices() {
  watch(
    () => account.user?.id || null,
    (id) => {
      if (id === userId) return;
      if (!id) return leaveDevices();
      join(id);
    },
    { immediate: true },
  );
  // Sound starts here: this is the device now, and the one that was playing stops.
  watch(
    () => player.playing,
    (playing) => playing && !isRemote() && connect.activeId !== me && claim(),
    { flush: 'sync' },
  );
  watch(
    () => (isRemote() ? '' : player.queue.join()),
    (q) => q && queueNo++,
    { flush: 'sync' },
  );
  watch(
    () => [player.playing, player.loading, player.waiting, player.index, player.queue.length, queueNo, player.seeks, Math.round(player.duration), player.volume, player.muted, player.shuffle, player.smart, player.repeat, player.speed, player.context, player.sleepAt, player.sleepEndOfTrack, player.needsTap, audioOutput.name],
    () => soon(),
  );
  setInterval(moveOn, 250);
  setInterval(() => player.playing && !isRemote() && publish(), BEAT_MS);

  // Back from the background after a while: the connection may have died without saying so.
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return (hiddenAt = Date.now());
    if (userId && (!connect.online || Date.now() - hiddenAt > 60000)) join(userId);
  });
  window.addEventListener('online', () => userId && join(userId));
  window.addEventListener('pagehide', () => connect.activeId === me && say('bye', {}));
}
