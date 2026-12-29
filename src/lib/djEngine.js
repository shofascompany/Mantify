// The DJ's sound: two decks (public/dj-deck.js, on the audio thread), each through its own equalizer,
// filter, three effects (lib/djEffects.js) and fader, then the crossfader, the master volume and a limiter.
// Plus the sampler, the spoken shouts and recording. The logic (what plays when) is in store/dj.js.
import { makeSlot, makeFilter, warmUp } from './djEffects.js';
export { EFFECT_NAMES, FX, FX_GROUPS } from './djEffects.js';

const EQ_KILL = -42;

/** Ways to scratch the song itself (the hand is in public/dj-deck.js). */
export const SCRATCHES = { baby: 'Baby scratch', double: 'Double', chirp: 'Chirp', flare: 'Flare', transform: 'Transform', tear: 'Tear', scribble: 'Scribble', drag: 'Drag' };

/** The boosters of a deck: name, what it does, how many decibels all the way up or down. */
export const BOOSTS = {
  bass: ['Bass', 'The kick and the bass line', 12],
  warm: ['Warmth', 'The body of the music', 8],
  voice: ['Vocals', 'Brings the singing forward, or back', 8],
  treble: ['Treble', 'Cymbals, hats and air', 10],
  loud: ['Loudness', 'The whole song', 6],
};
/** How the crossfader lets the two decks through: name, what it does, [deck A, deck B] at x (0..1). */
export const CURVES = {
  smooth: ['Smooth', 'The music stays equally loud all the way across', (x) => [Math.cos((x * Math.PI) / 2), Math.sin((x * Math.PI) / 2)]],
  straight: ['Straight', 'As far as you push it, that is what you hear', (x) => [1 - x, x]],
  open: ['Open', 'Both songs are at full volume in the middle', (x) => [Math.min(1, 2 - 2 * x), Math.min(1, 2 * x)]],
  dip: ['Dip', 'The one steps back before the other comes up', (x) => [(1 - x) ** 2, x * x]],
  sharp: ['Sharp', 'Both stay loud until the very end, for cuts and scratches', (x) => [Math.min(1, (1 - x) * 12), Math.min(1, x * 12)]],
};
export const SLOTS = 3; // effects at once, one after the other
const FEW = (navigator.hardwareConcurrency || 4) <= 4 || /Android|iPhone|iPad/i.test(navigator.userAgent);

/** Short sounds, in public/dj-sounds (most are real recordings; see README there). */
export const SAMPLE_NAMES = {
  horn: 'Air horn', siren: 'Siren', whistle: 'Whistle', crowd: 'Crowd', scratch: 'Scratch', rise: 'Riser', swell: 'Cymbal swell', fall: 'Fall',
  boom: 'Boom', crash: 'Crash', roll: 'Snare roll', chimes: 'Chimes', gong: 'Gong', laser: 'Laser', kick: 'Kick', snare: 'Snare',
  clap: 'Clap', hat: 'Hi-hat', open: 'Open hat', shaker: 'Shaker', tamb: 'Tambourine', conga: 'Conga', bongo: 'Bongo', tom: 'Tom',
  rim: 'Rimshot', cowbell: 'Cowbell', log: 'Log drum', stab: 'Stab',
};

export async function createEngine() {
  const AC = window.AudioContext || window.webkitAudioContext;
  // A longer buffer: a busy computer or phone may be late now and then without a gap in the sound.
  // 44100 is how the songs are made, so nothing has to be converted.
  const ctx = new AC({ latencyHint: FEW ? 0.2 : 0.1, sampleRate: 44100 });
  setTimeout(() => warmUp(ctx), 1500);
  if (!ctx.audioWorklet) {
    ctx.close();
    throw new Error('This browser has no DJ sound engine. Use the Mantify app, or Chrome or Edge on your computer.');
  }
  await ctx.audioWorklet.addModule(`${import.meta.env.BASE_URL}dj-deck.js`);
  const sr = ctx.sampleRate;
  const gain = (v = 1) => {
    const g = ctx.createGain();
    g.gain.value = v;
    return g;
  };
  let pace = 0; // the page was busy: what comes next is a bigger step, so it takes a little longer
  const to = (param, v, t = 0.03) => param.setTargetAtTime(v, ctx.currentTime, Math.max(t, pace));

  // The clock as you hear it, for the pictures: the time of this screen frame, moved to the engine's time. That
  // difference is measured all the time, but it may only creep, or the pictures would shake.
  let ahead = null;
  let odd = 0;
  let frame = -1;
  let shownAt = 0;
  const clock = () => {
    const real = (document.timeline?.currentTime ?? performance.now()) / 1000;
    if (real === frame) return shownAt; // everything on one frame shows the same moment
    const late = Math.min(0.4, ctx.outputLatency || ctx.baseLatency || 0);
    const plain = ctx.currentTime - performance.now() / 1000 - late;
    const ts = ctx.getOutputTimestamp?.();
    const exact = ts?.performanceTime > 0 ? ts.contextTime - ts.performanceTime / 1000 : plain;
    const off = Math.abs(exact - plain) < 0.3 ? exact : plain;
    // One odd reading (a busy moment) is not believed; when it stays that way, the sound really did move.
    odd = ahead != null && Math.abs(off - ahead) > 0.12 ? odd + 1 : 0;
    if (ahead == null || ctx.state !== 'running' || odd > 12) [ahead, odd] = [off, 0];
    else if (!odd) ahead += Math.max(-0.0004, Math.min(0.0004, (off - ahead) * 0.03));
    frame = real;
    return (shownAt = real + ahead);
  };

  let volume = 0.97;
  const master = gain(0.9);
  const music = gain(1); // both decks: goes down a little while somebody speaks
  music.connect(master);
  const limiter = new AudioWorkletNode(ctx, 'dj-limit', { outputChannelCount: [2] });
  const meter = ctx.createAnalyser();
  meter.fftSize = 2048;
  meter.smoothingTimeConstant = 0.75;
  master.connect(limiter).connect(ctx.destination);
  limiter.connect(meter);

  const scope = new Float32Array(512);
  const peak = (node) => {
    node.getFloatTimeDomainData(scope);
    let m = 0;
    for (const v of scope) if (v > m) m = v;
    else if (-v > m) m = -v;
    return m;
  };

  function makeDeck() {
    const node = new AudioWorkletNode(ctx, 'dj-deck', { numberOfInputs: 0, outputChannelCount: [2] });
    const trim = gain();
    const [low, mid, high, lp, hp] = Array.from({ length: 5 }, () => makeFilter(ctx));
    low.type = 'lowshelf';
    low.frequency.value = 220;
    mid.type = 'peaking';
    mid.frequency.value = 1000;
    mid.Q.value = 0.6;
    high.type = 'highshelf';
    high.frequency.value = 3600;
    lp.type = 'lowpass';
    lp.frequency.value = Math.min(20000, sr / 2.1);
    hp.type = 'highpass';
    hp.frequency.value = 12;
    // the boosters
    const boosts = [['bass', 'lowshelf', 110, 0.7], ['warm', 'peaking', 320, 0.7], ['voice', 'peaking', 2300, 0.7], ['treble', 'highshelf', 7000, 0.7]].map(([key, type, hz, q]) => {
      const f = makeFilter(ctx);
      f.type = type;
      f.frequency.value = hz;
      f.Q.value = q;
      f.key = key;
      return f;
    });
    const loud = gain();
    const slots = Array.from({ length: SLOTS }, () => makeSlot(ctx));
    const fader = gain();
    const cross = gain();
    const vu = ctx.createAnalyser();
    vu.fftSize = 512;
    node.connect(trim).connect(low).connect(mid).connect(high).connect(lp).connect(hp);
    let end = hp;
    // (the boosters are only in the way while they do something: that saves work)
    const after = gain();
    [...boosts, loud, after].reduce((a, f) => (a.connect(f), f));
    // The channel's gate, for cuts and fader moves on the beat. It sits before the effects, so an echo rings on.
    const gate = gain();
    end.connect(after).connect(gate);
    end = gate;
    let lifted = false;
    let flat = null;
    for (const s of slots) {
      end.connect(s.input);
      end = s.output;
    }
    end.connect(fader).connect(cross).connect(music);
    fader.connect(vu);

    // Where this deck is heard: with the other one, on one side only, or on a speaker of its own.
    let own = null; // { stop(), master(v) }
    const main = () => fader.connect(cross);
    async function output(kind, id) {
      own?.stop();
      own = null;
      if (kind === 'left' || kind === 'right') {
        const mono = gain();
        mono.channelCount = 1;
        mono.channelCountMode = 'explicit';
        const side = ctx.createChannelMerger(2);
        fader.disconnect(cross);
        fader.connect(mono).connect(side, 0, kind === 'left' ? 0 : 1);
        side.connect(music);
        own = { stop: () => (fader.disconnect(mono), side.disconnect(), main()), master() {} };
      } else if (kind === 'device') {
        const dest = ctx.createMediaStreamDestination();
        const el = new Audio();
        el.srcObject = dest.stream;
        await el.setSinkId(id); // (says no when the device has gone)
        await el.play();
        const vol = gain(volume);
        const top = new AudioWorkletNode(ctx, 'dj-limit', { outputChannelCount: [2] });
        fader.disconnect(cross);
        fader.connect(vol).connect(top).connect(dest);
        own = {
          stop() {
            fader.disconnect(vol);
            top.disconnect();
            el.pause();
            el.srcObject = null;
            main();
          },
          master: (v) => to(vol.gain, v),
        };
      }
    }

    const still = (o = {}) => ({ pos: 0, at: ctx.currentTime, rate: 1, playing: false, slip: null, ...o });
    let last = still();
    let pacing = 1; // as set (while pieces are tapped, nothing reports how fast the song runs)
    let began = 0; // when a timed start is due
    let length = 0;
    let loop = null;
    let seq = 0;
    let taps = null; // [{ at, pos (samples) }]: tapped pieces that are still to come, or sound just now
    const press = (m, move) => {
      if (['load', 'unload', 'play', 'pause', 'seek', 'scratch'].includes(m.type)) taps = null;
      node.port.postMessage({ ...m, seq: ++seq }, move || []);
    };
    const deck = {
      onended: null,
      output,
      own: (v) => own?.master(v),
      /** values: { bass, warm, voice, treble, loud }, each -1..1 */
      boost(values) {
        let most = 0;
        for (const f of boosts) {
          const db = (values[f.key] || 0) * BOOSTS[f.key][2];
          most = Math.max(most, db);
          to(f.gain, db, 0.06);
        }
        // Room for what is lifted, so it gets fuller and not just louder (and never crackles).
        to(loud.gain, 10 ** (((values.loud || 0) * BOOSTS.loud[2] - most * 0.4) / 20), 0.06);
        clearTimeout(flat);
        const any = Object.values(values).some((v) => v);
        const way = (on) => {
          if (on === lifted) return;
          lifted = on;
          hp.disconnect();
          hp.connect(on ? boosts[0] : after);
        };
        if (any) way(true);
        else flat = setTimeout(way, 600, false); // back to even first: then nobody hears the change
      },
      /** The song goes on from another place at exactly this moment. */
      leap: (at, pos) => node.port.postMessage({ type: 'play', at, pos: pos * sr }),
      load({ left, right }, { speed, keylock, vocal, pitch = 1 }) {
        length = left.length;
        loop = null;
        pacing = speed;
        last = still({ rate: speed });
        press({ type: 'load', left, right, speed, keylock, vocal, pitch }, [left.buffer, ...(right ? [right.buffer] : [])]);
      },
      unload() {
        length = 0;
        loop = null;
        last = still();
        press({ type: 'unload' });
      },
      /** at: the moment (engine clock) it must start; pos: from where in the song (seconds). */
      play({ at = null, pos = null } = {}) {
        began = at ?? ctx.currentTime;
        last = { ...last, at: began, pos: pos == null ? last.pos : pos * sr, playing: true };
        press({ type: 'play', at, pos: pos == null ? null : pos * sr });
      },
      /** brake: seconds to slow down in; spin: seconds to spin back in. */
      pause({ brake = 0, spin = 0 } = {}) {
        if (!brake && !spin) last = { ...last, pos: deck.now() * sr, at: ctx.currentTime, playing: false };
        press({ type: 'pause', brake, spin });
      },
      seek(pos) {
        last = { ...last, pos: pos * sr, at: ctx.currentTime };
        press({ type: 'seek', pos: pos * sr });
      },
      speed(value, glide) {
        pacing = value;
        node.port.postMessage({ type: 'speed', value, glide });
      },
      keylock: (value) => node.port.postMessage({ type: 'keylock', value }),
      hand: (value) => node.port.postMessage({ type: 'hand', value }),
      pitch: (steps) => node.port.postMessage({ type: 'pitch', value: steps ? 2 ** (steps / 12) : 1 }),
      vocal: (value) => node.port.postMessage({ type: 'vocal', value }),
      /** Loop rolls: the song goes on underneath, and is back in its place afterwards. */
      slip(on) {
        if (on) last = { ...last, pos: deck.now() * sr, slip: deck.under() * sr, at: ctx.currentTime };
        else if (last.slip != null) last = { ...last, pos: deck.under() * sr, slip: null, at: ctx.currentTime };
        press({ type: 'slip', on });
      },
      /** rounds: how often it goes round (0: until it is taken off). */
      loop(from, until, wait = false, rounds = 0) {
        const at = ctx.currentTime;
        if (at > last.at) last = { ...last, pos: deck.now(at) * sr, slip: last.slip == null ? null : deck.under(at) * sr, at };
        loop = from == null ? null : { from: from * sr, to: until * sr };
        if (loop && !wait && last.pos >= loop.to) last.pos = loop.from + ((last.pos - loop.from) % (loop.to - loop.from));
        press({ type: 'loop', ...(loop || {}), wait, rounds });
      },
      /** Scratches the song where it is. at: when; beat: seconds; back: afterwards it is where it would have been. */
      scratch({ at = ctx.currentTime, kind = 'baby', len, beat, back = true }) {
        press({ type: 'scratch', at, kind, len: Math.round(len * sr), beat: beat * sr, back });
      },
      /** Taps the song in: from `pos`, at each of these moments. back: at the last one it is where it would have been. */
      cues(times, pos, back = false) {
        if (!back) {
          began = times.at(-1);
          last = { ...last, pos: pos * sr, at: began, playing: true };
        }
        press({ type: 'cues', times, pos: pos * sr, back });
      },
      /**
       * Finger drumming: at each moment another piece of the song, at its own pitch. The last one runs on.
       * list: [{ at, pos (seconds), pitch (half steps), len (seconds; none: until the next) }], pitch: the deck's own.
       */
      taps(list, pitch = 0) {
        const own = (p) => 2 ** (((p || 0) + pitch) / 12);
        const end = list.at(-1);
        began = end.at;
        last = { ...last, rate: pacing, pos: end.pos * sr, at: end.at, playing: true, slip: null };
        press({ type: 'cues', times: list.map((x) => x.at), pos: end.pos * sr, back: false, all: list.map((x) => ({ pos: x.pos * sr, pitch: own(x.pitch), len: x.len ? Math.round(x.len * sr) : 0 })) });
        taps = list.map((x) => ({ at: x.at, pos: x.pos * sr, len: x.len || Infinity }));
      },
      /** The tempo climbs (or falls) evenly between two moments. */
      ramp: (at, until, value) => node.port.postMessage({ type: 'ramp', at, until, to: value }),
      /** From this exact moment: heard alone with everything open, or no more (what its effect still says rings on). */
      switchAt(when, on) {
        if (!on) return void trim.gain.setTargetAtTime(0, when, 0.006);
        cross.gain.setTargetAtTime(1, when, 0.004);
        low.gain.setTargetAtTime(0, when, 0.004);
        lp.frequency.setTargetAtTime(Math.min(20000, sr / 2.1), when, 0.006);
        hp.frequency.setTargetAtTime(12, when, 0.006);
      },
      /** The same, but gently: it is all there on this beat, after so many seconds. */
      softAt(when, on, secs) {
        const from = Math.max(ctx.currentTime, when - secs);
        low.gain.setTargetAtTime(on ? 0 : EQ_KILL, Math.max(ctx.currentTime, on ? when - secs / 2 : when - secs / 6), secs / (on ? 6 : 3));
        if (!on) return;
        cross.gain.setTargetAtTime(1, from, secs / 4);
        lp.frequency.setTargetAtTime(Math.min(20000, sr / 2.1), from, secs / 5);
        hp.frequency.setTargetAtTime(12, from, secs / 5);
      },
      /** Fader moves, timed: [[when, level, glide in seconds]] */
      gates(list) {
        for (const [when, v, glide] of list) gate.gain.setTargetAtTime(v, Math.max(ctx.currentTime, when), glide || 0.005);
      },
      open: () => to(gate.gain, 1, 0.01),
      bassAt: (when, on) => low.gain.setTargetAtTime(on ? 0 : EQ_KILL, when, 0.006),
      /** The songs take turns: around this beat it comes up, or steps back to `rest`. glide: seconds. */
      turnAt(when, on, rest, glide) {
        const t = Math.max(ctx.currentTime, when - glide);
        cross.gain.setTargetAtTime(on ? 1 : rest, t, glide / 2);
        mid.gain.setTargetAtTime(on ? 0 : -9, t, glide / 2);
        low.gain.setTargetAtTime(on ? 0 : EQ_KILL, Math.max(ctx.currentTime, when - 0.012), 0.012);
      },
      /** The song is over; the echo it leaves fades away in its own time. */
      ring(secs) {
        trim.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
        cross.gain.cancelScheduledValues(ctx.currentTime);
        cross.gain.setTargetAtTime(0, ctx.currentTime, secs / 4);
      },
      /** Forgets what was planned with switchAt, turnAt, bassAt and gates. */
      calm: () => [gate.gain, trim.gain, mid.gain, cross.gain, low.gain, lp.frequency, hp.frequency].forEach((p) => p.cancelScheduledValues(ctx.currentTime)),
      /** Where the deck is (seconds), now or at a moment soon. */
      now(when = ctx.currentTime) {
        if (taps && when < taps.at(-1).at) {
          const x = taps.findLast((y) => y.at <= when);
          return Math.max(0, x ? x.pos + Math.min(when - x.at, x.len) * sr * pacing : taps[0].pos) / sr;
        }
        let p = last.pos;
        if (last.playing && when > last.at) p += (when - last.at) * sr * last.rate;
        if (loop && last.pos < loop.to && p >= loop.to) p = loop.from + ((p - loop.from) % (loop.to - loop.from));
        return Math.max(0, Math.min(length || Infinity, p)) / sr;
      },
      /** Where the song would be without the loop roll. */
      under(when = ctx.currentTime) {
        if (last.slip == null) return deck.now(when);
        return Math.min(length, last.slip + (last.playing ? Math.max(0, when - last.at) * sr * last.rate : 0)) / sr;
      },
      /** Where the song is in what you hear right now (for drawing). */
      shown() {
        const when = clock();
        if (taps && when < taps.at(-1).at) return deck.now(when);
        if (!last.playing || when >= last.at) return deck.now(when);
        let p = last.pos + (Math.max(when, began) - last.at) * sr * last.rate;
        if (loop && p < loop.from && last.pos >= loop.from) p += loop.to - loop.from;
        return Math.max(0, p) / sr;
      },
      playing: () => last.playing,
      trim: (v) => to(trim.gain, v),
      eq(band, v, t = 0.035) {
        // -1 takes the band out completely, 0 leaves it, 1 lifts it.
        to({ low, mid, high }[band].gain, v < 0 ? EQ_KILL * v * v : v * 9, t);
      },
      filter(v, t = 0.045) {
        to(lp.frequency, v < 0 ? Math.min(20000, sr / 2.1) * (90 / 20000) ** Math.min(1, -v) : Math.min(20000, sr / 2.1), t);
        to(hp.frequency, v > 0 ? 12 * (7000 / 12) ** Math.min(1, v) : 12, t);
        const q = Math.abs(v) > 0.03 ? 2.2 : 0.7;
        to(lp.Q, q, 0.06);
        to(hp.Q, q, 0.06);
      },
      fader: (v) => to(fader.gain, v * v),
      cross: (v, t) => to(cross.gain, v, t),
      /** slot 0..2; type '' takes the effect off; when: the moment of the next beat. */
      effect: (slot, type, amount, beat, when, ease) => slots[slot].set(type, amount, beat, when, ease),
      level: () => peak(vu),
    };
    node.port.onmessage = ({ data }) => {
      if (data.type === 'ended') return deck.onended?.();
      if (data.seq !== seq) return; // from before the last button press
      if (data.waiting) return;
      last = data;
    };
    return deck;
  }

  const decks = [makeDeck(), makeDeck()];
  const pads = gain(0.8);
  pads.connect(master);
  // The sounds and shouts are fetched once, a few at a time, so they're there when you need them.
  const buffers = {};
  const fetchSound = (path) =>
    (buffers[path] ||= fetch(`${import.meta.env.BASE_URL}${path}.flac`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('missing'))))
      .then((b) => ctx.decodeAudioData(b))
      .then((b) => (buffers[path] = b))
      .catch(() => (delete buffers[path], null)));
  (async () => {
    for (const k of Object.keys(SAMPLE_NAMES)) await fetchSound(`dj-sounds/${k}`);
  })();
  /** Plays a sound: at (engine clock), gain, pitch (1 = as recorded). -> how long it is, or 0 when it isn't there yet. */
  function shot(path, { at = 0, gain: loud = 1, pitch = 1, ends = null } = {}) {
    const b = buffers[path];
    if (!(b instanceof AudioBuffer)) {
      fetchSound(path).then((got) => got && !at && ends == null && shot(path, { gain: loud, pitch }));
      return 0;
    }
    const s = ctx.createBufferSource();
    s.buffer = b;
    s.playbackRate.value = pitch;
    const g = gain(loud);
    s.connect(g).connect(pads);
    const long = b.duration / pitch;
    if (ends != null) at = ends - long; // a riser: its end is what counts
    const late = Math.max(0, ctx.currentTime - at);
    if (at && late > long) return 0;
    s.start(Math.max(at, ctx.currentTime), at ? late * pitch : 0);
    s.onended = () => g.disconnect();
    return long;
  }
  let recorder = null;

  return {
    ctx,
    rate: sr,
    decks,
    now: () => ctx.currentTime,
    /** fn hears about it when the system stops the sound (a call, another output). */
    onhalt: (fn) => ctx.addEventListener?.('statechange', () => ctx.state !== 'running' && ctx.state !== 'closed' && fn()),
    resume: () => ctx.state !== 'running' && ctx.resume().catch(() => {}),
    suspend: () => ctx.suspend(),
    clock,
    // small: half the detail, for listening ahead (a whole song takes a lot of memory)
    decode: (bytes, small) => (small ? new OfflineAudioContext(1, 1, 22050) : ctx).decodeAudioData(bytes),
    master(v) {
      volume = v * v * 1.2;
      to(master.gain, volume);
      for (const d of decks) d.own(volume);
    },
    pads: (v) => to(pads.gain, v),
    level: () => peak(meter),
    pace: (t) => (pace = t),
    /** x: 0 is all deck A, 1 is all deck B. curve: one of CURVES. */
    crossfade(x, curve, quick) {
      const [a, b] = (CURVES[curve] || CURVES.smooth)[2](x);
      // slow: the one that comes up takes its time
      const t = quick === true || curve === 'sharp' ? 0.004 : 0.05;
      decks[0].cross(a, quick === 'slow' && x < 0.5 ? 0.3 : t);
      decks[1].cross(b, quick === 'slow' && x > 0.5 ? 0.3 : t);
    },
    sample: (name, how) => shot(`dj-sounds/${name}`, how),
    /** Gets a shout ready (they are fetched when a set needs them). */
    readyWord: (key) => fetchSound(`dj-words/${key}`),
    /** Somebody says something; the music makes room. */
    word(key, { at = 0, gain: loud = 1.15 } = {}) {
      const long = shot(`dj-words/${key}`, { at: at || ctx.currentTime + 0.01, gain: loud });
      if (!long) return 0;
      const t = Math.max(ctx.currentTime, at);
      music.gain.setTargetAtTime(0.5, t, 0.05);
      music.gain.setTargetAtTime(1, t + Math.min(long, 1.6), 0.18);
      return long;
    },
    record() {
      const dest = ctx.createMediaStreamDestination();
      limiter.connect(dest);
      const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => window.MediaRecorder?.isTypeSupported(t));
      if (!type) return false;
      const parts = [];
      recorder = new MediaRecorder(dest.stream, { mimeType: type, audioBitsPerSecond: 256000 });
      recorder.ondataavailable = (e) => e.data.size && parts.push(e.data);
      recorder.done = new Promise((r) => (recorder.onstop = () => (limiter.disconnect(dest), r(new Blob(parts, { type: type.split(';')[0] })))));
      recorder.start(1000);
      return true;
    },
    async stopRecording() {
      const r = recorder;
      recorder = null;
      if (!r) return null;
      r.stop();
      return r.done;
    },
  };
}
