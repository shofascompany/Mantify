// The DJ page's effects. Each one is a small circuit between `input` and `out`; `dry` carries the untouched
// song past it. Everything that pulses starts on the beat (when) and runs at the song's tempo (beat, seconds).
// To add one: put it in FX with its name and group.

/** One turn of each pulse, 0..1 along the way. Smooth edges, so nothing clicks. */
const edge = (x, at, w = 0.025) => Math.max(0, Math.min(1, (x - at) / w));
const SHAPES = {
  sine: (x) => Math.sin(2 * Math.PI * x),
  wave: (x) => 0.5 - 0.5 * Math.cos(2 * Math.PI * x), // 0..1..0, starts low
  gate: (x) => edge(x, 0) * (1 - edge(x, 0.5)), // open on the beat, shut after half
  chop: (x) => edge(x, 0) * (1 - edge(x, 0.62)),
  duck: (x) => Math.min(1, x < 0.04 ? 1 - x / 0.04 : ((x - 0.04) / 0.6) ** 1.4), // down on the beat, back up
  steps: (x) => {
    const levels = [0.1, 0.75, 0.35, 1, 0.2, 0.6, 0.9, 0.45];
    const i = Math.floor(x * 8) % 8;
    return levels[(i + 7) % 8] + (levels[i] - levels[(i + 7) % 8]) * edge(x * 8 - i, 0, 0.12);
  },
  saw: (x) => (x < 0.95 ? x / 0.95 : 1 - (x - 0.95) / 0.05),
};
const cache = new WeakMap(); // audio context -> { name: buffer }
function keep(ctx, name, make) {
  if (!cache.has(ctx)) cache.set(ctx, {});
  return (cache.get(ctx)[name] ||= make());
}
const turnOf = (ctx, shape) =>
  keep(ctx, `shape:${shape}`, () => {
    const b = ctx.createBuffer(1, 8000, 8000);
    const d = b.getChannelData(0);
    for (let i = 0; i < 8000; i++) d[i] = SHAPES[shape](i / 8000);
    return b;
  });
/** The sound of a room, made from fading noise, a piece at a time. bright: how much treble survives (0..1). */
function* making(ctx, secs, fall, bright) {
  const n = Math.floor(ctx.sampleRate * secs);
  const b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let y = 0;
    for (let i = 0; i < n; i++) {
      if (i % 16384 === 16383) yield;
      y += (Math.random() * 2 - 1 - y) * (bright * (1 - (0.7 * i) / n));
      d[i] = y * (1 - i / n) ** fall * Math.min(1, i / 60);
    }
  }
  return b;
}
const roomName = (...room) => `room:${room.join(':')}`;
const roomOf = (ctx, ...room) =>
  keep(ctx, roomName(...room), () => {
    const steps = making(ctx, ...room);
    for (;;) {
      const s = steps.next();
      if (s.done) return s.value;
    }
  });
// Rooms that are free again. Giving a room to a new node is slow (the browser works through all of it), so one that
// has rung out waits here for the next time.
const free = new WeakMap(); // audio context -> { name: [node] }
const freeRooms = (ctx, name) => {
  if (!free.has(ctx)) free.set(ctx, {});
  return (free.get(ctx)[name] ||= []);
};
function newRoom(ctx, room) {
  const c = ctx.createConvolver();
  c.buffer = roomOf(ctx, ...room);
  return c;
}
const curveOf = (ctx, name, fn) => keep(ctx, `curve:${name}`, () => Float32Array.from({ length: 2049 }, (_, i) => fn((i - 1024) / 1024)));

/** A filter that works its setting out a few hundred times a second. By itself it does so for every single sample, which
 *  is most of the work the sound makes, and nobody hears the difference. */
export function makeFilter(ctx) {
  const f = ctx.createBiquadFilter();
  for (const p of [f.frequency, f.detune, f.Q, f.gain]) {
    try {
      p.automationRate = 'k-rate';
    } catch {
      // an older browser: it stays as it is
    }
  }
  return f;
}

/** The parts an effect is made of. */
function kit(ctx, input, out, dry, when) {
  const stops = [];
  const to = (p, v, t = 0.03) => p.setTargetAtTime(v, ctx.currentTime, t);
  const k = {
    ctx,
    input,
    out,
    dry,
    when,
    to,
    stops,
    gain(v = 0) {
      const g = ctx.createGain();
      g.gain.value = v;
      return g;
    },
    filter(type, hz, q = 0.7, db = 0) {
      const f = makeFilter(ctx);
      f.type = type;
      f.frequency.value = hz;
      f.Q.value = q;
      f.gain.value = db;
      return f;
    },
    delay(secs, max = 4) {
      const d = ctx.createDelay(max);
      d.delayTime.value = Math.min(max, secs);
      return d;
    },
    shape(name, fn) {
      const s = ctx.createWaveShaper();
      s.curve = curveOf(ctx, name, fn);
      return s;
    },
    room(secs, fall = 2.6, bright = 0.6) {
      const room = [secs, fall, bright];
      const waiting = freeRooms(ctx, roomName(...room));
      const c = waiting.pop() || newRoom(ctx, room);
      stops.push(() => (c.disconnect(), waiting.length < 2 && waiting.push(c)));
      return c;
    },
    pan(v = 0) {
      const p = ctx.createStereoPanner();
      p.pan.value = v;
      return p;
    },
    /** A pulse on some dials. -> { every(seconds), deep(amount) } */
    pulse(shape, ...params) {
      const s = ctx.createBufferSource();
      s.buffer = turnOf(ctx, shape);
      s.loop = true;
      const g = k.gain(0);
      s.connect(g);
      for (const p of params) g.connect(p);
      s.start(when);
      stops.push(() => s.stop());
      return { node: g, every: (secs) => (s.playbackRate.value = 1 / Math.max(0.01, secs)), deep: (v, t) => to(g.gain, v, t) };
    },
    /** An even tone (for ringing sounds). */
    tone(hz, ...params) {
      const o = ctx.createOscillator();
      o.frequency.value = hz;
      for (const p of params) o.connect(p);
      o.start();
      stops.push(() => o.stop());
      return o;
    },
    /** Connects in a row. */
    row(...nodes) {
      for (let i = 1; i < nodes.length; i++) {
        nodes[i - 1].connect(nodes[i]);
        // (a room is used again: nothing old may stay plugged into it)
        if (nodes[i] instanceof ConvolverNode) stops.push(() => nodes[i - 1].disconnect(nodes[i]));
      }
      return nodes.at(-1);
    },
  };
  return k;
}

/** Most echoes: beats apart, how much comes back, and the colour of what comes back. */
const echo = (beats, { low = 9000, high = 220, more = 0.42, wobble = 0, drive = false } = {}) => (k) => {
  const d = k.delay(0.4);
  const back = k.gain();
  const wet = k.gain();
  const colour = k.filter('lowpass', low);
  const thin = k.filter('highpass', high);
  k.row(k.input, d, thin, colour, ...(drive ? [k.shape('warm', (x) => Math.tanh(x * 1.6) / 1.1)] : []), back, d);
  k.row(colour, wet, k.out);
  if (wobble) {
    const w = k.pulse('sine', d.delayTime);
    w.every(1.7);
    w.deep(wobble);
  }
  return (a, beat) => {
    k.to(d.delayTime, Math.min(3.9, beat * beats), 0.05);
    k.to(back.gain, 0.3 + a * more);
    k.to(wet.gain, a * 0.95);
  };
};
/** Rooms. */
const space = (secs, { fall = 2.6, bright = 0.6, loud = 1.4, high = 160, dry = 0 } = {}) => (k) => {
  const wet = k.gain();
  k.row(k.input, k.filter('highpass', high), k.room(secs, fall, bright), wet, k.out);
  return (a) => {
    k.to(wet.gain, a * loud);
    if (dry) k.to(k.dry.gain, 1 - a * dry);
  };
};
/** The whole song goes through `circuit(k)` instead of past it. set(a, beat) may turn its dials. */
const through = (circuit, { full = 1, loud = 1 } = {}) => (k) => {
  const wet = k.gain();
  const { from = k.input, last, set } = circuit(k);
  void from;
  k.row(last, wet, k.out);
  return (a, beat) => {
    set?.(a, beat);
    const mix = Math.min(1, a * 1.6) * full;
    k.to(k.dry.gain, 1 - mix);
    k.to(wet.gain, mix * loud);
  };
};
/** Turns the song itself up and down. */
const chopper = (shape, beats) => (k) => {
  const p = k.pulse(shape, k.dry.gain);
  return (a, beat) => {
    p.every(beat * beats);
    p.deep(a);
    k.to(k.dry.gain, 1 - a);
  };
};
/** A filter that moves with the beat. */
const mover = (type, shape, beats, hz, cents, q, loud = 1) =>
  through(
    (k) => {
      const f = k.filter(type, hz, q);
      const f2 = type === 'bandpass' ? null : k.filter(type, hz, 0.7);
      const p = k.pulse(shape, f.detune, ...(f2 ? [f2.detune] : []));
      return {
        last: k.row(k.input, f, ...(f2 ? [f2] : [])),
        set: (a, beat) => {
          p.every(beat * beats);
          p.deep(cents * (0.55 + a * 0.45));
        },
      };
    },
    { loud },
  );
/** Flanger, chorus and friends: copies a few milliseconds late. */
const copies = (ms, sway, { beats = 8, secs = 0, back = 0, both = true, wetness = 0.9 } = {}) => (k) => {
  const wet = k.gain();
  const fb = k.gain();
  const lines = (both ? [-0.7, 0.7] : [0]).map((side, i) => {
    const d = k.delay((ms / 1000) * (1 + i * 0.25), 0.1);
    k.row(k.input, d, k.pan(side), wet);
    if (back) k.row(d, fb, d);
    const p = k.pulse('sine', d.delayTime);
    p.deep((sway / 1000) * (i ? -1 : 1));
    return p;
  });
  wet.connect(k.out);
  return (a, beat) => {
    for (const p of lines) p.every(secs || beat * beats);
    k.to(wet.gain, a * wetness * (both ? 0.8 : 1));
    if (back) k.to(fb.gain, a * back);
  };
};
/** The song times a tone: metal and robots. */
const ring = (low, high, loud = 1.2) =>
  through(
    (k) => {
      const g = k.gain(0);
      const o = k.tone(low, g.gain);
      k.input.connect(g);
      return { last: g, set: (a) => k.to(o.frequency, low * (high / low) ** a) };
    },
    { loud },
  );
const grit = (name, fn, { low = 7000, drive = 6, loud = 0.6 } = {}) =>
  through((k) => {
    const pre = k.gain(1);
    return { last: k.row(k.input, pre, k.shape(name, fn), k.filter('lowpass', low)), set: (a) => k.to(pre.gain, 1 + a * drive) };
  }, { loud });

export const FX_GROUPS = { echo: 'Echo', space: 'Space', filter: 'Filter', motion: 'Motion', rhythm: 'Rhythm', grit: 'Grit' };

/** key: [name, group, circuit, seconds it rings on after it's taken off] */
export const FX = {
  echo: ['Echo', 'echo', echo(0.75), 4],
  beatecho: ['Beat echo', 'echo', echo(1), 4],
  longecho: ['Long echo', 'echo', echo(2, { more: 0.35 }), 6],
  slap: ['Slapback', 'echo', echo(0.25, { more: 0.12 }), 1],
  triplet: ['Triplet echo', 'echo', echo(1 / 3, { more: 0.45 }), 3],
  dub: ['Dub echo', 'echo', echo(0.75, { low: 1500, high: 300, more: 0.56, drive: true }), 7],
  tape: ['Tape echo', 'echo', echo(0.5, { low: 3600, more: 0.46, wobble: 0.0016, drive: true }), 4],
  pingpong: [
    'Ping-pong',
    'echo',
    (k) => {
      const [l, r] = [k.delay(0.3), k.delay(0.3)];
      const back = k.gain();
      const cross = k.gain(0.92);
      const wet = k.gain();
      const thin = k.filter('highpass', 260);
      k.row(k.input, thin, l, cross, r, back, l);
      k.row(l, k.pan(-0.9), wet, k.out);
      k.row(r, k.pan(0.9), wet);
      return (a, beat) => {
        for (const d of [l, r]) k.to(d.delayTime, Math.min(3.9, beat / 2), 0.05);
        k.to(back.gain, 0.25 + a * 0.48);
        k.to(wet.gain, a);
      };
    },
    4,
  ],

  reverb: ['Reverb', 'space', space(2.6), 3],
  hall: ['Hall', 'space', space(5, { fall: 2, bright: 0.45, loud: 1.6 }), 5],
  plate: ['Plate', 'space', space(1.4, { fall: 3, bright: 0.95, loud: 1.3, high: 350 }), 1.6],
  cave: ['Cave', 'space', space(6, { fall: 1.8, bright: 0.14, loud: 2.4, high: 60, dry: 0.5 }), 6],
  wash: ['Wash out', 'space', space(5, { fall: 1.5, bright: 0.7, loud: 1.15, high: 500, dry: 0.95 }), 5],
  shimmer: [
    'Shimmer',
    'space',
    (k) => {
      // Folding the sound over doubles every note: an octave up, into a big room.
      const wet = k.gain();
      k.row(k.input, k.filter('bandpass', 900, 0.4), k.shape('fold', (x) => Math.abs(x) * 2 - 0.5), k.filter('highpass', 700), k.room(5, 1.8, 0.8), wet, k.out);
      return (a) => k.to(wet.gain, a * 1.8);
    },
    5,
  ],

  sweep: ['Low sweep', 'filter', mover('lowpass', 'wave', 8, 260, 6200, 3)],
  highsweep: ['High sweep', 'filter', mover('highpass', 'wave', 8, 60, 6000, 2)],
  wah: ['Wah', 'filter', mover('bandpass', 'wave', 1, 380, 3000, 3, 2)],
  steps: ['Steps', 'filter', mover('lowpass', 'steps', 2, 280, 5200, 6)],
  vowel: [
    'Talk',
    'filter',
    through(
      (k) => {
        const end = k.gain(1);
        const p1 = k.filter('bandpass', 420, 7);
        const p2 = k.filter('bandpass', 1250, 9);
        const p3 = k.filter('bandpass', 2700, 8);
        for (const f of [p1, p2, p3]) k.row(k.input, f, end);
        const a1 = k.pulse('wave', p1.detune);
        const a2 = k.pulse('steps', p2.detune);
        return {
          last: end,
          set: (a, beat) => {
            a1.every(beat);
            a2.every(beat * 4);
            a1.deep(1000);
            a2.deep(1100);
          },
        };
      },
      { loud: 3 },
    ),
  ],
  comb: [
    'Resonator',
    'filter',
    (k) => {
      const wet = k.gain();
      const lines = [220, 277.2, 329.6].map((hz) => {
        const d = k.delay(1 / hz, 0.1);
        const back = k.gain();
        k.row(k.input, d, k.filter('lowpass', 4200), back, d);
        k.row(d, wet);
        return back;
      });
      wet.connect(k.out);
      return (a) => {
        for (const b of lines) k.to(b.gain, 0.6 + a * 0.33);
        k.to(wet.gain, a * 0.22);
        k.to(k.dry.gain, 1 - a * 0.5);
      };
    },
    1,
  ],
  phone: ['Phone', 'filter', through((k) => ({ last: k.row(k.input, k.filter('highpass', 520, 1), k.filter('lowpass', 2700, 1), k.shape('phone', (x) => Math.tanh(x * 4) / 1.6)) }), { loud: 1.1 })],
  water: ['Underwater', 'filter', through((k) => {
    const f = k.filter('lowpass', 340, 5);
    const p = k.pulse('sine', f.detune);
    return { last: k.row(k.input, f, k.filter('lowpass', 900)), set: (a, beat) => (p.every(beat * 2), p.deep(700)) };
  }, { loud: 1.2 })],

  flanger: ['Flanger', 'motion', copies(4, 3.2, { back: 0.7, both: false })],
  jet: ['Jet', 'motion', copies(5, 4.6, { beats: 16, back: 0.86, both: false, wetness: 1 })],
  chorus: ['Chorus', 'motion', copies(18, 3, { secs: 1.9 })],
  phaser: [
    'Phaser',
    'motion',
    (k) => {
      const wet = k.gain();
      const stages = [320, 640, 1200, 2300, 3400, 5000].map((hz) => k.filter('allpass', hz, 0.6));
      k.row(k.input, ...stages, wet, k.out);
      const p = k.pulse('sine', ...stages.map((f) => f.detune));
      p.deep(1500);
      return (a, beat) => {
        p.every(beat * 8);
        k.to(wet.gain, a * 0.95);
        k.to(k.dry.gain, 1 - a * 0.25);
      };
    },
  ],
  vibrato: ['Vibrato', 'motion', through((k) => {
    const d = k.delay(0.008, 0.1);
    const p = k.pulse('sine', d.delayTime);
    return { last: k.row(k.input, d), set: (a) => (p.every(0.19), p.deep(0.0006 + a * 0.0016)) };
  })],
  pan: ['Auto pan', 'motion', through((k) => {
    const n = k.pan();
    const p = k.pulse('sine', n.pan);
    return { last: k.row(k.input, n), set: (a, beat) => (p.every(beat * 2), p.deep(0.3 + a * 0.65)) };
  }, { loud: 1.15 })],
  spin: ['Around you', 'motion', through((k) => {
    const n = k.pan();
    const p = k.pulse('sine', n.pan);
    const end = k.gain(1);
    k.row(k.input, n, end);
    k.row(n, k.room(1.4, 3, 0.6), k.gain(0.5), end);
    return { last: end, set: (a, beat) => (p.every(beat * 16), p.deep(0.92)) };
  }, { loud: 1.15 }), 1.5],
  rotary: ['Rotary', 'motion', through((k) => {
    const d = k.delay(0.004, 0.1);
    const g = k.gain(0.8);
    const n = k.pan();
    const all = [k.pulse('sine', d.delayTime), k.pulse('sine', g.gain), k.pulse('sine', n.pan)];
    all[0].deep(0.0007);
    all[1].deep(0.2);
    all[2].deep(0.6);
    return { last: k.row(k.input, d, g, n), set: (a) => all.forEach((p) => p.every(0.36 - a * 0.22)) };
  }, { loud: 1.1 })],
  wide: [
    'Wide',
    'motion',
    (k) => {
      // What differs between left and right is made louder.
      const split = k.ctx.createChannelSplitter(2);
      const join = k.ctx.createChannelMerger(2);
      const side = k.gain(0);
      const flip = k.gain(-1);
      const [l, r] = [k.gain(1), k.gain(-1)];
      k.input.connect(split);
      split.connect(l, 0);
      split.connect(r, 1);
      l.connect(side);
      r.connect(side);
      side.connect(join, 0, 0);
      side.connect(flip);
      flip.connect(join, 0, 1);
      join.connect(k.out);
      return (a) => k.to(side.gain, a * 0.9);
    },
  ],

  gate: ['Gate', 'rhythm', chopper('gate', 0.5)],
  gatefast: ['Fast gate', 'rhythm', chopper('gate', 0.25)],
  gatethree: ['Triplet gate', 'rhythm', chopper('chop', 1 / 3)],
  tremolo: ['Tremolo', 'rhythm', chopper('wave', 1)],
  pump: ['Pump', 'rhythm', chopper('duck', 1)],
  repeat: [
    'Beat repeat',
    'rhythm',
    (k) => {
      // Catches half a beat, then keeps playing it.
      const catcher = k.gain(0);
      const d = k.delay(0.25);
      const back = k.gain(0);
      const wet = k.gain(0);
      k.row(k.input, catcher, d, back, d);
      k.row(d, wet, k.out);
      let on = false;
      return (a, beat) => {
        if (on) return k.to(wet.gain, a);
        on = true;
        const half = beat / 2;
        d.delayTime.value = half;
        catcher.gain.setValueAtTime(0, k.when);
        catcher.gain.linearRampToValueAtTime(1, k.when + 0.004);
        catcher.gain.setValueAtTime(1, k.when + half - 0.006);
        catcher.gain.linearRampToValueAtTime(0, k.when + half);
        back.gain.setValueAtTime(0.98, k.when);
        wet.gain.setValueAtTime(a, k.when);
        k.dry.gain.setValueAtTime(1, k.when + half - 0.004);
        k.dry.gain.linearRampToValueAtTime(1 - a, k.when + half + 0.004);
      };
    },
  ],

  crush: [
    'Crush',
    'grit',
    through((k) => {
      const s = k.ctx.createWaveShaper();
      let was = 0;
      return {
        last: k.row(k.input, s, k.filter('lowpass', 6500)),
        set: (a) => {
          const steps = Math.round(34 - a * 29);
          if (steps !== was) s.curve = Float32Array.from({ length: 2049 }, (_, i) => Math.round(((i - 1024) / 1024) * steps) / steps);
          was = steps;
        },
      };
    }, { loud: 0.85 }),
  ],
  drive: ['Drive', 'grit', grit('drive', (x) => Math.tanh(x * 2) / 1.1)],
  fuzz: ['Fuzz', 'grit', grit('fuzz', (x) => Math.sign(x) * (1 - Math.exp(-Math.abs(x) * 9)) * 0.8, { low: 4200, drive: 10, loud: 0.45 })],
  ring: ['Ring', 'grit', ring(180, 1400)],
  robot: ['Robot', 'grit', ring(32, 90, 1.5)],
  vinyl: [
    'Old record',
    'grit',
    through((k) => {
      const end = k.gain(1);
      const d = k.delay(0.01, 0.1);
      const p = k.pulse('sine', d.delayTime);
      p.every(1.8);
      p.deep(0.0011);
      k.row(k.input, d, k.filter('highpass', 180), k.filter('lowpass', 3800), end);
      const dust = k.ctx.createBufferSource();
      dust.buffer = keep(k.ctx, 'dust', () => {
        const b = k.ctx.createBuffer(1, k.ctx.sampleRate * 3, k.ctx.sampleRate);
        const x = b.getChannelData(0);
        for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * 0.006;
        for (let n = 0; n < 46; n++) {
          const at = Math.floor(Math.random() * (x.length - 80));
          const loud = 0.05 + 0.2 * Math.random() ** 3;
          for (let i = 0; i < 60; i++) x[at + i] += loud * (Math.random() * 2 - 1) * Math.exp(-i / 9);
        }
        return b;
      });
      dust.loop = true;
      dust.connect(end);
      dust.start();
      k.stops.push(() => dust.stop());
      return { last: end };
    }, { loud: 1.2 }),
  ],
};
export const EFFECT_NAMES = Object.fromEntries(Object.entries(FX).map(([k, [name]]) => [k, name]));

/**
 * One place for an effect in a deck's chain. The song goes in at `input` and out at `output`; with nothing
 * chosen it passes untouched.
 */
/** The big rooms take a moment to make: do it before anybody needs them, or the first one would hold everything up. */
export async function warmUp(ctx) {
  const rest = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const room of [[2.6, 2.6, 0.6], [5, 2, 0.45], [5, 1.5, 0.7], [1.4, 3, 0.95], [5, 1.8, 0.8], [1.4, 3, 0.6]]) {
    const name = roomName(...room);
    const steps = making(ctx, ...room);
    for (let s = steps.next(); ; s = steps.next()) {
      if (s.done) {
        keep(ctx, name, () => s.value);
        break;
      }
      await rest(8);
    }
    await rest(150);
    if (!freeRooms(ctx, name).length) freeRooms(ctx, name).push(newRoom(ctx, room));
    await rest(150);
  }
}
export function makeSlot(ctx) {
  const node = () => ctx.createGain();
  const input = node();
  const output = node();
  const fade = (p, v, t) => {
    p.cancelScheduledValues(ctx.currentTime);
    p.setTargetAtTime(v, ctx.currentTime, t);
  };
  let now = null;
  const open = () => {
    const dry = node();
    dry.connect(output);
    return dry;
  };
  let clean = open(); // the way past, while there is no effect
  input.connect(clean);

  function take(ease) {
    // Glide to a clean path, let the effect ring out, then take it apart.
    const old = now;
    now = null;
    clean = open();
    clean.gain.value = 0;
    input.connect(clean);
    fade(clean.gain, 1, ease);
    old.gone = true;
    fade(old.pass.gain, 0, ease);
    fade(old.send.gain, 0, ease);
    const ring = old.tail || 0;
    old.out.gain.setTargetAtTime(0, ctx.currentTime + ring * 0.6, Math.max(ease, ring * 0.12));
    setTimeout(() => {
      for (const stop of old.stops) {
        try {
          stop();
        } catch {}
      }
      for (const n of [old.send, old.pass, old.dry, old.out]) n.disconnect();
      try {
        input.disconnect(old.send);
        input.disconnect(old.dry);
      } catch {}
    }, (ring + ease * 7) * 1000 + 100);
  }

  return {
    input,
    output,
    get type() {
      return now?.type || '';
    },
    /**
     * type: a name from FX, or '' for none. amount 0..1, beat in seconds, when: the moment of the next beat.
     * ease: how gently it comes and goes (seconds, a third of the whole way).
     */
    set(type, amount, beat, when = ctx.currentTime, ease = 0.02) {
      if ((now?.type || '') !== (type || '')) {
        if (now) take(ease);
        if (type && FX[type]) {
          const send = node();
          const dry = node();
          const pass = node(); // dry -> pass -> output, so an effect may play with `dry` as it likes
          const out = node();
          input.connect(send);
          input.connect(dry);
          dry.connect(pass);
          pass.connect(output);
          out.connect(output);
          const k = kit(ctx, send, out, dry, Math.max(when, ctx.currentTime));
          const dial = FX[type][2](k);
          now = { type, send, dry, pass, out, dial, stops: k.stops, tail: FX[type][3] || 0 };
          // The clean path goes as the new one comes.
          pass.gain.value = 0;
          fade(pass.gain, 1, ease);
          out.gain.value = 0;
          fade(out.gain, 1, ease);
          const old = clean;
          clean = null;
          fade(old.gain, 0, ease);
          setTimeout(() => {
            old.disconnect();
            try {
              input.disconnect(old);
            } catch {}
          }, ease * 7000 + 100);
        }
      }
      now?.dial(Math.max(0, Math.min(1, amount)), Math.max(0.15, beat || 0.5));
    },
  };
}
