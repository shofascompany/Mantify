// Your other devices as DJ boards: the device with the DJ page (the desk) asks one, and when that says yes it
// becomes a controller for the decks. This part finds the devices, connects them and carries the messages; what
// is in them is up to store/djBoard.js.
//
// One phone gets both decks, two phones one each, and a tablet (or another computer) gets everything, alone.
// Messages go over the shared Wi-Fi directly (lib/directLine.js), and over the account's live channel when that
// isn't possible.
import { reactive, watch } from 'vue';
import { directLine } from '../lib/directLine.js';
import { connect, sendBoard, onBoard, onDevicesSeen, thisDeviceKind } from './devices.js';
import { standDown } from './player.js';
import { toast } from './ui.js';

const ASK_MS = 45000; // how long somebody gets to say yes
const LOST_MS = 60000; // a board that is gone for so long isn't coming back
const QUIET_MS = 3000; // nothing heard over the direct line: it is broken
const CLOUD_MS = 80; // the live channel gets one message in this time at most

export const boards = reactive({
  asked: null, // another device wants this one as its board: { id, name }
  desk: null, // this device is a board of: { id, name, here (connected right now), direct }
  list: [], // the desk's boards: { id, device, name, kind, state: 'asking' | 'on' | 'lost', deck (null: both), direct }
});
export const boardsOn = () => boards.list.filter((b) => b.state !== 'asking');
const wide = (b) => b.kind !== 'phone';

// ---------- the lines ----------
// id -> { id, lead, run, direct, heard, soon: Map, timer, sentAt }
const lines = new Map();
/** What to do with what arrives: { heard(id, message), up(id) (connected, or connected in another way), gone(id) } */
let service = null;
export const serveBoards = (s) => (service = s);

let runs = 0;
function openLine(id, lead) {
  shut(id);
  const l = { id, lead, run: 0, direct: null, heard: performance.now(), soon: new Map(), timer: null, sentAt: 0 };
  lines.set(id, l);
  if (lead) dial(l);
  return l;
}
/** Tries to reach it directly. The desk does this, and again after the line broke. */
function dial(l, run = Date.now() * 10 + (++runs % 10)) {
  l.direct?.close();
  l.run = run;
  l.dialled = performance.now();
  l.direct = directLine({
    lead: l.lead,
    note: (n) => lines.get(l.id) === l && l.run === run && sendBoard(l.id, 'note', { run, n }),
    heard: (m) => {
      if (l.run !== run) return;
      l.heardDirect = performance.now();
      take(l, m);
    },
    changed: (open) => {
      if (l.run !== run || lines.get(l.id) !== l) return;
      l.heardDirect = performance.now();
      show(l);
      if (open) service?.up(l.id);
    },
  });
}
function shut(id) {
  const l = lines.get(id);
  if (!l) return;
  lines.delete(id);
  clearTimeout(l.timer);
  l.direct?.close();
}
const direct = (l) => Boolean(l.direct?.open);
export const isDirect = (id) => Boolean(lines.get(id) && direct(lines.get(id)));
function show(l) {
  const b = boards.desk?.id === l.id ? boards.desk : boards.list.find((x) => x.id === l.id);
  if (b) b.direct = direct(l);
}
function take(l, m) {
  l.heard = performance.now();
  if (boards.desk?.id === l.id) boards.desk.here = true;
  const b = boards.list.find((x) => x.id === l.id);
  if (b?.state === 'lost') b.state = 'on';
  if (!m.beat) service?.heard(l.id, m);
}
/** quick: a name for something that keeps changing; only its newest value has to arrive. */
export function post(id, message, quick = '') {
  const l = lines.get(id);
  if (!l) return;
  if (l.direct?.send(message, Boolean(quick))) return;
  l.soon.set(quick || Symbol(), message);
  l.timer ||= setTimeout(() => flush(l), Math.max(quick ? 20 : 0, l.sentAt + CLOUD_MS - performance.now()));
}
function flush(l) {
  l.timer = null;
  l.sentAt = performance.now();
  if (lines.get(l.id) !== l) return;
  // (one message may not be too big)
  const all = [...l.soon.values()];
  l.soon.clear();
  let some = [];
  let size = 0;
  for (const m of all) {
    const n = JSON.stringify(m).length;
    if (some.length && size + n > 90000) {
      sendBoard(l.id, 'say', { m: some });
      [some, size] = [[], 0];
    }
    some.push(m);
    size += n;
  }
  if (some.length) sendBoard(l.id, 'say', { m: some });
}

// Every second: is everybody still there?
let clock = null;
function look() {
  if (!lines.size) return (clearInterval(clock), (clock = null));
  const now = performance.now();
  for (const l of lines.values()) {
    if (direct(l) && now - l.heardDirect > QUIET_MS) {
      l.direct.close();
      show(l);
      service?.up(l.id);
    }
    if (l.lead && !direct(l) && now - l.dialled > 9000 && connect.online) dial(l);
    post(l.id, { beat: 1 }, 'beat');
    const quiet = now - l.heard;
    if (boards.desk?.id === l.id && quiet > QUIET_MS + 1000) boards.desk.here = false;
    const b = boards.list.find((x) => x.id === l.id);
    if (b?.state === 'on' && quiet > QUIET_MS + 1000) {
      b.state = 'lost';
      service?.gone(b.id);
    }
    if (b && quiet > LOST_MS) {
      remove(b.id);
      toast(`${b.name} is no longer connected`);
    }
  }
}
const watchOver = () => (clock ||= setInterval(look, 1000));

// ---------- the desk ----------
const trusted = new Set(); // devices that have said yes: they may come back by themselves
const timers = new Map();
let open = false; // the DJ page is open
/** The DJ page opens or closes. */
export function deskOpen(on) {
  open = on;
  if (on) return;
  for (const b of [...boards.list]) dropBoard(b.id, 'closed');
  trusted.clear();
}
/** Which deck each board has. deck: the one people hear now, for whoever was there first. */
let frontDeck = () => 0;
export const tellFront = (fn) => (frontDeck = fn);
function share() {
  const on = boardsOn();
  if (on.length < 2) on.forEach((b) => (b.deck = null));
  else {
    const [a, b] = on;
    if (a.deck == null && b.deck == null) a.deck = frontDeck();
    if (a.deck == null) a.deck = 1 - b.deck;
    if (b.deck == null || b.deck === a.deck) b.deck = 1 - a.deck;
  }
  on.forEach((b) => service?.up(b.id));
}
export function swapBoards() {
  const on = boardsOn();
  if (on.length !== 2) return;
  on.forEach((b) => (b.deck = 1 - b.deck));
  on.forEach((b) => service?.up(b.id));
}
export function askBoard(d) {
  if (boards.list.some((b) => b.id === d.id)) return;
  if (d.kind === 'phone' && boards.list.filter((b) => !wide(b)).length >= 2) return toast('Two phones are connected already. Disconnect one first');
  boards.list.push({ id: d.id, device: d.device, name: d.name, kind: d.kind, state: 'asking', deck: null, direct: false });
  sendBoard(d.id, 'ask', { name: connect.name });
  timers.set(
    d.id,
    setTimeout(() => {
      if (boards.list.find((b) => b.id === d.id)?.state !== 'asking') return;
      dropBoard(d.id, 'late');
      toast(`${d.name} didn't answer. Open Mantify on it and try again`);
    }, ASK_MS),
  );
}
function remove(id) {
  clearTimeout(timers.get(id));
  shut(id);
  service?.gone(id);
  boards.list = boards.list.filter((b) => b.id !== id);
}
export function dropBoard(id, why = 'desk') {
  const b = boards.list.find((x) => x.id === id);
  if (!b) return;
  trusted.delete(b.device);
  sendBoard(id, 'off', { why });
  remove(id);
  share();
}
function joined(b) {
  clearTimeout(timers.get(b.id));
  b.state = 'on';
  trusted.add(b.device);
  // A tablet has it all to itself; and a phone takes over from a tablet.
  for (const x of boardsOn()) if (x.id !== b.id && (wide(b) || wide(x))) dropBoard(x.id, 'other');
  openLine(b.id, true);
  watchOver();
  share();
}

// ---------- the board ----------
const KEPT = 'mantify.dj.desk'; // the page was loaded again: connect again
const keep = (d) => (d ? sessionStorage.setItem(KEPT, JSON.stringify(d)) : sessionStorage.removeItem(KEPT));
export function answer(yes) {
  const a = boards.asked;
  boards.asked = null;
  if (!a) return false;
  sendBoard(a.id, yes ? 'yes' : 'no', { kind: thisDeviceKind });
  if (yes) become(a);
  return yes;
}
function become({ id, name }) {
  standDown(); // this one is a controller now: the music is on the desk
  if (boards.desk && boards.desk.id !== id) leaveDesk();
  boards.desk = { id, name, here: false, direct: false };
  keep({ id, name });
  openLine(id, false);
  watchOver();
}
export function leaveDesk() {
  const d = boards.desk;
  if (!d) return;
  sendBoard(d.id, 'off', {});
  over(d.id);
}
function over(id) {
  boards.desk = null;
  keep(null);
  shut(id);
  service?.gone(id);
}
/** After loading the page again. -> is there a desk to go back to? */
export function backToDesk() {
  if (boards.desk) return true;
  try {
    const d = JSON.parse(sessionStorage.getItem(KEPT));
    if (!d) return false;
    become(d);
    const hello = () => boards.desk?.id === d.id && !boards.desk.here && (sendBoard(d.id, 'back', { kind: thisDeviceKind }), setTimeout(hello, 2500));
    if (connect.online) hello();
    else {
      const stop = watch(
        () => connect.online,
        (on) => on && (stop(), hello()),
      );
    }
    return true;
  } catch {
    return false;
  }
}

// ---------- what comes in over the live channel ----------
const WHY = { closed: 'The DJ was closed on', desk: 'Disconnected by', other: 'Another device took over from', late: '' };
onBoard((from, type, m) => {
  const b = boards.list.find((x) => x.id === from);
  switch (type) {
    case 'ask':
      if (boards.asked && boards.asked.id !== from) sendBoard(from, 'no', {});
      else boards.asked = { id: from, name: String(m.name || 'Another device').slice(0, 40) };
      return;
    case 'yes':
      if (b?.state === 'asking') joined(b);
      else if (!b) sendBoard(from, 'off', { why: 'late' });
      return;
    case 'no':
      if (b?.state === 'asking') {
        remove(from);
        toast(`${b.name} said no`);
      }
      return;
    case 'back': {
      if (b?.state === 'on' || b?.state === 'lost') return joined(b);
      const d = connect.others.find((x) => x.id === from);
      if (!open || !d || !trusted.has(d.device)) return sendBoard(from, 'off', { why: 'closed' });
      const was = boards.list.find((x) => x.device === d.device); // the same phone, before it was loaded again
      if (was) remove(was.id);
      boards.list.push({ id: from, device: d.device, name: d.name, kind: d.kind, state: 'on', deck: was?.deck ?? null, direct: false });
      return joined(boards.list.at(-1));
    }
    case 'off':
      if (boards.asked?.id === from) boards.asked = null;
      if (boards.desk?.id === from) {
        const { name } = boards.desk;
        over(from);
        if (WHY[m.why]) toast(`${WHY[m.why]} ${name}`);
      } else if (b) {
        trusted.delete(b.device);
        remove(from);
        share();
        toast(`${b.name} is no longer a controller`);
      }
      return;
    case 'note': {
      const l = lines.get(from);
      if (!l || !m.n) return;
      if (!l.lead && m.run > l.run) dial(l, m.run);
      if (m.run === l.run) l.direct?.note(m.n);
      return;
    }
    case 'say': {
      const l = lines.get(from);
      if (l && Array.isArray(m.m)) for (const x of m.m) take(l, x);
    }
  }
});
// A device that asked is gone again.
onDevicesSeen(() => {
  if (boards.asked && !connect.others.some((d) => d.id === boards.asked.id)) boards.asked = null;
});
// The desk closes: its boards know at once.
window.addEventListener('pagehide', () => {
  for (const b of boards.list) sendBoard(b.id, 'off', { why: 'closed' });
});
