// A line straight from one of your devices to another, over the Wi-Fi they share: what you touch on one is on
// the other within a few thousandths of a second. Two ways side by side: `sure` (everything arrives, in order)
// and `fast` (only the newest counts: knobs, faders, the record under your hand).
// They find each other through the account's live channel (store/boards.js passes the notes along).
import { MantifyDevice } from './native.js';

/** lead: this side makes the offer. note(n): give this to the other side. heard(message). changed(open). */
export function directLine({ lead, note, heard, changed }) {
  if (!window.RTCPeerConnection) return { open: false, note() {}, send: () => false, close() {} };
  const pc = new RTCPeerConnection();
  const sure = pc.createDataChannel('sure', { negotiated: true, id: 1 });
  const fast = pc.createDataChannel('fast', { negotiated: true, id: 2, ordered: false, maxRetransmits: 0 });
  const line = { open: false, note: take, send, close };
  let over = false;
  let waiting = []; // addresses that came before the offer
  const tell = () => {
    const open = !over && sure.readyState === 'open' && fast.readyState === 'open' && !['failed', 'closed'].includes(pc.connectionState);
    if (open !== line.open) changed((line.open = open));
  };
  for (const c of [sure, fast]) {
    c.onopen = c.onclose = tell;
    c.onmessage = (e) => {
      if (!over) heard(JSON.parse(e.data));
    };
  }
  pc.onconnectionstatechange = tell;
  pc.onicecandidate = ({ candidate }) => {
    if (!candidate?.candidate || over) return;
    const c = candidate.toJSON();
    note({ ice: c });
    // Browsers hide this device's address behind a name that some routers don't pass on. The app knows the address.
    const [, name] = /\s([\w-]+\.local)\s/.exec(c.candidate) || [];
    if (name && MantifyDevice)
      MantifyDevice.localAddresses()
        .then(({ addresses }) => addresses.forEach((a) => !over && note({ ice: { ...c, candidate: c.candidate.replace(name, a.split('/')[0]) } })))
        .catch(() => {});
  };
  const describe = async (d) => {
    await pc.setLocalDescription(d);
    note({ sdp: pc.localDescription.toJSON() });
  };
  async function take(n) {
    if (over) return;
    try {
      if (n.sdp) {
        await pc.setRemoteDescription(n.sdp);
        const early = waiting;
        waiting = [];
        for (const c of early) await pc.addIceCandidate(c).catch(() => {});
        if (n.sdp.type === 'offer') await describe(await pc.createAnswer());
      } else if (n.ice) {
        if (pc.remoteDescription) await pc.addIceCandidate(n.ice).catch(() => {});
        else waiting.push(n.ice);
      }
    } catch {
      // the live channel carries everything instead
    }
  }
  /** -> false when the line isn't there (then it goes another way). */
  function send(message, quick = false) {
    if (!line.open) return false;
    try {
      if (quick) {
        if (fast.bufferedAmount < 30000) fast.send(JSON.stringify(message)); // (otherwise the next one says it)
      } else sure.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }
  function close() {
    over = true;
    line.open = false;
    pc.close();
  }
  if (lead) pc.createOffer().then(describe).catch(() => {});
  return line;
}
