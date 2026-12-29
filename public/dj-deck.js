// One DJ deck, running on the browser's audio thread, so everything lands on the exact sample: playing
// at any speed (with or without changing the pitch), scratching, loops, jumps and timed starts.
// Used by src/lib/djEngine.js. Positions are in samples of the song.
const FADE = 384; // a jump is a very short crossfade, so it doesn't click
// Changing the speed without changing the pitch: the song simply plays on at its own pitch, and now and
// then, when it has drifted too far from where it should be, it steps over to a place that sounds the same.
// Between those steps the sound is untouched.
const FAR = 720; // it must step (samples; 15 ms)
const NEAR = 380; // it may step, if it is quiet just now
const SPLICE = 900; // how long a step takes
const LIKE = 1300; // how much is compared to find a place that sounds the same

/** The hand on the record, for scratches: [strokes a beat, how far (seconds), path(u), loudness(u)], u: 0..1. */
const TURN = 2 * Math.PI;
const there = (u) => 0.5 - 0.5 * Math.cos(TURN * u); // forward and back
const cut = (x, at, w) => Math.min(1, Math.abs(x - at) / w); // shut for a moment
const SCRATCH = {
  baby: [2, 0.17, there, null],
  double: [4, 0.09, there, null],
  chirp: [2, 0.17, there, (u) => Math.min(1, 1.6 * Math.abs(Math.sin(TURN * u)))],
  flare: [2, 0.19, there, (u) => cut(u, 0.25, 0.06) * cut(u, 0.75, 0.06)],
  transform: [1, 0.3, there, (u) => Math.max(0, Math.min(1, 6 * Math.sin(4 * TURN * u) + 1.5))],
  tear: [1, 0.26, (u) => (u < 0.5 ? there(u) * 0.5 + (0.5 - 0.5 * Math.cos(2 * TURN * u)) * 0.12 + Math.min(1, u * 2) * 0.5 * Math.sin((Math.PI / 2) * Math.min(1, u * 2)) : there(u)), null],
  scribble: [8, 0.035, there, null],
  drag: [0.5, 0.42, there, null],
};

class Deck extends AudioWorkletProcessor {
  constructor() {
    super();
    this.reset();
    this.seq = 0; // the last button press seen (so the page can tell old reports from new ones)
    this.port.onmessage = ({ data }) => this.on(data);
  }

  reset() {
    this.l = null;
    this.r = null;
    this.length = 0;
    this.pos = 0;
    this.playing = false;
    this.level = 0; // fades in and out when starting and stopping
    this.speed = 1; // wanted
    this.rate = 1; // now
    this.glide = 0.004; // how fast `rate` follows `speed`
    this.keylock = true;
    this.hand = null; // scratching: the speed of the hand
    this.loop = null; // { from, to }
    this.slip = null; // where the song would have been (loop rolls)
    this.tail = null; // the end of what played before a jump
    this.start = null; // { at, pos }: start at an exact moment
    this.brake = 0; // stopping like a record player: how fast it slows down
    this.spin = 0; // spinning back by hand: samples left
    this.pitch = 1; // the key, moved up or down
    this.vocal = 0;
    this.f = [0, 0, 0]; // filters of the vocal cut
    this.voice = null; // { at, step }: where the pitch-true sound is reading
    this.near = 0; // loudness just now...
    this.long = 0; // ...and over a longer while
    this.scratch = null; // { at, len, n, kind... }
    this.fader = 1;
    this.cues = null; // { times, pos, back, all }: places in the song, at exact moments (all: each its own { pos, pitch, len })
    this.hush = Infinity; // samples until a tapped piece is over
    this.ramp = null; // { at, until, from, to }: the tempo climbs or falls, at exact moments
    this.sent = 0;
  }

  /** Takes the song off and gives its memory back at once (tens of megabytes): a full computer stands still. */
  clear() {
    const old = new Set([this.l, this.r]);
    this.reset();
    for (const x of old) x?.buffer.transfer?.(0);
  }

  on(m) {
    if (m.seq) this.seq = m.seq;
    switch (m.type) {
      case 'load':
        this.clear();
        this.l = m.left;
        this.r = m.right || m.left;
        this.length = this.l.length;
        this.keylock = m.keylock;
        this.speed = this.rate = m.speed;
        this.vocal = m.vocal;
        this.pitch = m.pitch || 1;
        break;
      case 'unload':
        this.clear();
        break;
      case 'play':
        this.brake = this.spin = 0;
        this.scratch = this.cues = null;
        this.hush = Infinity;
        this.start = m.at ? { at: m.at, pos: m.pos } : null;
        if (!this.start) {
          if (m.pos != null) this.jump(m.pos);
          this.playing = this.length > 0;
          this.rate = this.speed;
        }
        break;
      case 'pause':
        this.start = this.scratch = this.cues = this.ramp = null;
        this.hush = Infinity;
        if (m.brake) this.brake = 1 / (sampleRate * m.brake);
        else if (m.spin) this.spin = this.spun = Math.round(m.spin * sampleRate);
        else this.playing = false;
        break;
      case 'seek':
        this.scratch = this.cues = null;
        this.hush = Infinity;
        this.jump(m.pos);
        break;
      case 'ramp':
        this.ramp = { at: m.at, until: m.until, from: null, to: m.to };
        break;
      case 'speed':
        this.ramp = null;
        this.speed = m.value;
        this.glide = m.glide || 0.004;
        break;
      case 'keylock':
        this.keylock = m.value;
        break;
      case 'pitch':
        this.pitch = m.value;
        break;
      case 'hand':
        this.hand = m.value;
        break;
      case 'vocal':
        this.vocal = m.value;
        break;
      case 'loop':
        this.loop = m.from == null ? null : { from: m.from, to: m.to, left: m.rounds || Infinity };
        if (this.loop && this.pos >= m.to && !m.wait) this.jump(m.from + ((this.pos - m.from) % (m.to - m.from)));
        break;
      case 'scratch':
        this.scratch = { ...m, n: -1 };
        break;
      case 'cues':
        this.cues = { times: m.times, pos: m.pos, back: m.back, all: m.all || null };
        break;
      case 'slip':
        if (m.on) this.slip ??= this.pos;
        else if (this.slip != null) {
          this.jump(this.slip);
          this.slip = null;
        }
        break;
    }
    this.sent = 0; // report at once
  }

  jump(to) {
    if (this.level > 0) this.tail = { pos: this.heard(), step: this.voice?.step ?? this.rate, left: FADE, of: FADE };
    this.pos = Math.max(0, Math.min(this.length - 1, to));
    this.voice = null;
  }

  /** The place in the song that is really sounding (the pitch-true sound runs a little beside `pos`). */
  heard() {
    return this.voice ? this.voice.at : this.pos;
  }

  // The song at a position between two samples.
  at(x, p) {
    const i = Math.floor(p);
    if (i < 1 || i + 2 >= this.length) return i >= 0 && i < this.length ? x[i] / 32768 : 0;
    const t = p - i;
    const a = x[i - 1];
    const b = x[i];
    const c = x[i + 1];
    const d = x[i + 2];
    return (b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))) / 32768;
  }

  /** Steps the pitch-true sound to a place between a and b (samples from `pos`) that sounds like what plays now. */
  step(a, b) {
    const v = this.voice;
    const x = this.l;
    const like = v.at;
    const reach = LIKE * v.step + 8;
    let best = -Infinity;
    let to = this.pos;
    const look = (from, until, by, skip) => {
      for (let s = from; s <= until; s += by) {
        if (s < 0 || s + reach >= this.length || like + reach >= this.length) continue;
        let sum = 0;
        let own = 1;
        for (let k = 0; k < LIKE; k += skip) {
          const y = x[(s + k * v.step) | 0];
          sum += y * x[(like + k * v.step) | 0];
          own += y * y;
        }
        const fit = sum / Math.sqrt(own);
        if (fit > best) {
          best = fit;
          to = s;
        }
      }
    };
    look(this.pos + Math.min(a, b), this.pos + Math.max(a, b), 5, 9);
    best = -Infinity;
    look(to - 5, to + 5, 0.5, 4);
    this.tail = { pos: v.at, step: v.step, left: SPLICE, of: SPLICE };
    v.at = to;
  }

  /** One sample further in a scratch. -> how loud it is */
  rub() {
    const s = this.scratch;
    if (++s.n === 0) {
      if (s.back) this.slip ??= this.pos;
      this.jump(this.pos); // from the plain sound
      s.from = this.pos;
      this.sent = 0;
    }
    if (s.n >= s.len) {
      this.scratch = null;
      if (this.slip != null && s.back) {
        this.jump(this.slip);
        this.slip = null;
      } else this.jump(s.from);
      this.rate = this.speed;
      this.sent = 0;
      return 1;
    }
    const [strokes, far, path, loud] = SCRATCH[s.kind] || SCRATCH.baby;
    const u = ((s.n * strokes) / s.beat) % 1;
    const p = Math.max(1, Math.min(this.length - 3, s.from + path(u) * far * sampleRate));
    this.rate = p - this.pos;
    this.pos = p;
    return loud ? loud(u) : 1;
  }

  process(_, [out]) {
    const L = out[0];
    const R = out[1] || out[0];
    const n = L.length;
    const { l, r } = this;
    if (!l) return true;
    if (this.ramp && currentTime >= this.ramp.at) {
      const m = this.ramp;
      m.from ??= this.speed;
      const k = Math.min(1, (currentTime + n / 2 / sampleRate - m.at) / (m.until - m.at));
      this.speed = m.from + (m.to - m.from) * k;
      this.glide = 0.004;
      if (k >= 1) this.ramp = null;
    }
    for (let i = 0; i < n; i++) {
      if (this.start && currentTime + i / sampleRate >= this.start.at) {
        this.scratch = this.cues = null;
        this.jump(this.start.pos);
        if (this.level < 0.01) this.tail = null;
        this.start = null;
        this.playing = true;
        this.rate = this.speed;
      }
      if (this.cues && currentTime + i / sampleRate >= this.cues.times[0]) {
        const c = this.cues;
        if (c.back) this.slip ??= this.pos;
        c.times.shift();
        const one = c.all?.shift();
        this.jump(one ? one.pos : c.pos);
        if (one) {
          this.pitch = one.pitch || 1;
          this.hush = one.len || Infinity;
        }
        this.playing = true;
        this.rate = this.speed;
        if (!c.times.length) {
          this.cues = null;
          if (c.back) this.slip = null; // the song is there itself by now
          this.sent = 0;
        }
      }
      const rubbing = this.scratch != null && currentTime + i / sampleRate >= this.scratch.at;
      const moving = this.playing || this.hand != null || rubbing;
      this.level += ((moving && this.hush > 0 ? 1 : 0) - this.level) * 0.012;
      this.hush--;
      let a = 0;
      let b = 0;
      if (this.level > 0.0005) {
        let hand = 1;
        if (rubbing) hand = this.rub();
        else if (this.hand != null) this.rate += (this.hand - this.rate) * 0.012;
        else if (this.brake) {
          this.rate -= this.brake;
          if (this.rate <= 0) {
            this.brake = 0;
            this.playing = false;
            this.rate = this.speed;
          }
        } else if (this.spin) {
          // A quick pull backwards that runs out.
          const k = this.spin / this.spun;
          this.rate += (-7 * k ** 1.6 - this.rate) * 0.003;
          if (--this.spin <= 0) {
            this.playing = false;
            this.rate = this.speed;
          }
        } else this.rate += (this.speed - this.rate) * this.glide;
        const own = this.keylock ? this.pitch : this.rate * this.pitch; // how fast the song is read
        const plain = this.scratch != null || this.hand != null || this.brake || this.spin || this.rate <= 0.5;
        // Once it runs beside `pos` it stays there until the next jump: going back would be heard.
        if (!plain && (this.voice || Math.abs(own - this.rate) > 0.0006)) {
          const v = (this.voice ||= { at: this.pos, step: own });
          v.step = own;
          const off = v.at - this.pos;
          const by = Math.abs(off);
          if (!this.tail) {
            if (by > FAR || (by > NEAR && this.near < this.long * 0.6)) this.step(off > 0 ? -FAR * 0.95 : FAR * 0.95, off > 0 ? FAR * 0.2 : -FAR * 0.2);
          }
          a = this.at(l, v.at);
          b = this.at(r, v.at);
          v.at += own;
          const e = Math.abs(a) + Math.abs(b);
          this.near += (e - this.near) * 0.003;
          this.long += (e - this.long) * 0.00004;
        } else {
          if (this.voice) {
            this.tail = { pos: this.voice.at, step: this.voice.step, left: FADE, of: FADE };
            this.voice = null;
          }
          a = this.at(l, this.pos);
          b = this.at(r, this.pos);
        }
        if (this.tail) {
          const k = this.tail.left / this.tail.of;
          a = a * (1 - k) + this.at(l, this.tail.pos) * k;
          b = b * (1 - k) + this.at(r, this.tail.pos) * k;
          this.tail.pos += this.tail.step;
          if (--this.tail.left <= 0) this.tail = null;
        }
        this.fader += (hand - this.fader) * 0.02; // the hand on the fader, without clicks
        a *= this.fader;
        b *= this.fader;
        if (rubbing) {
          if (this.slip != null && this.scratch) this.slip += this.speed;
        } else if (moving) {
          this.pos += this.rate;
          if (this.slip != null) this.slip += this.rate;
          if (this.loop && this.pos >= this.loop.to && this.hand == null) {
            // Counted here, so a busy page can never make it go round once more.
            if (--this.loop.left > 0) this.jump(this.pos - (this.loop.to - this.loop.from));
            else this.loop = null;
          }
          if (this.pos < 0) this.pos = 0;
          else if (this.pos >= this.length - 1) {
            this.pos = this.length - 1;
            if (this.playing) this.port.postMessage({ type: 'ended' });
            this.playing = false;
          }
        }
        a *= this.level;
        b *= this.level;
      }
      if (this.vocal > 0) {
        // Voices sit in the middle of the picture: take the middle out, between the bass and the cymbals.
        const mid = (a + b) / 2;
        const f = this.f;
        f[0] += (mid - f[0]) * 0.028; // below about 200 Hz stays
        f[1] += (mid - f[1]) * 0.62; // above about 7 kHz stays
        const voice = (f[1] - f[0]) * this.vocal;
        a = (a - voice) * (1 + this.vocal * 0.25);
        b = (b - voice) * (1 + this.vocal * 0.25);
      }
      L[i] = a;
      R[i] = b;
    }
    if (--this.sent <= 0) {
      // (about eleven times a second; while a hand, a brake or a new tempo changes the speed, four times as often)
      this.sent = this.scratch || this.hand != null || this.brake || this.spin || this.start || this.cues || Math.abs(this.rate - this.speed) > 1e-5 ? 8 : 32;
      this.port.postMessage({ type: 'pos', pos: this.pos, at: currentTime + n / sampleRate, rate: this.scratch ? this.speed : this.rate, playing: this.playing, waiting: Boolean(this.start || (this.cues && !this.cues.back)), slip: this.slip, seq: this.seq });
    }
    return true;
  }
}
registerProcessor('dj-deck', Deck);

/** The last thing before the speakers: looks 5 ms ahead and turns down in time, so loud moments never crackle. */
const TOP = 0.95;
class Limit extends AudioWorkletProcessor {
  constructor() {
    super();
    const n = (this.n = Math.round(sampleRate * 0.005));
    this.l = new Float32Array(n);
    this.r = new Float32Array(n);
    this.g = new Float32Array(n).fill(1);
    this.sum = n;
    this.i = 0;
    this.most = TOP; // the loudest lately
    this.hold = 0;
    this.back = Math.exp(-1 / (sampleRate * 0.16));
  }

  process([input], [out]) {
    const L = out[0];
    const R = out[1] || out[0];
    const a = input[0];
    const b = input[1] || a;
    const { n, l, r, g } = this;
    for (let k = 0; k < L.length; k++) {
      const x = a ? a[k] : 0;
      const y = b ? b[k] : 0;
      const p = Math.max(Math.abs(x), Math.abs(y));
      if (p >= this.most) {
        this.most = p;
        this.hold = n * 2;
      } else if (this.hold > 0) this.hold--;
      else this.most = Math.max(TOP, p, this.most * this.back);
      const i = this.i;
      const gain = TOP / this.most;
      this.sum += gain - g[i];
      g[i] = gain;
      const now = Math.min(1, this.sum / n);
      L[k] = l[i] * now;
      R[k] = r[i] * now;
      l[i] = x;
      r[i] = y;
      this.i = i + 1 === n ? 0 : i + 1;
    }
    return true;
  }
}
registerProcessor('dj-limit', Limit);
