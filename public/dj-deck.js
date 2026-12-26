// One DJ deck, running on the browser's audio thread, so everything lands on the exact sample: playing
// at any speed (with or without changing the pitch), scratching, loops, jumps and timed starts.
// Used by src/lib/djEngine.js. Positions are in samples of the song.
const GRAIN = 2048; // for changing the speed without changing the pitch
const HOP = GRAIN / 2;
const SEARCH = 440;
const FADE = 384; // a jump is a very short crossfade, so it doesn't click
const BLEND = 1024; // going back from the stretched to the plain sound

const WINDOW = new Float32Array(GRAIN);
for (let i = 0; i < GRAIN; i++) WINDOW[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / GRAIN);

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
    this.grain = null;
    this.sent = 0;
  }

  on(m) {
    if (m.seq) this.seq = m.seq;
    switch (m.type) {
      case 'load':
        this.reset();
        this.l = m.left;
        this.r = m.right || m.left;
        this.length = this.l.length;
        this.keylock = m.keylock;
        this.speed = this.rate = m.speed;
        this.vocal = m.vocal;
        this.pitch = m.pitch || 1;
        break;
      case 'unload':
        this.reset();
        break;
      case 'play':
        this.brake = this.spin = 0;
        this.start = m.at ? { at: m.at, pos: m.pos } : null;
        if (!this.start) {
          if (m.pos != null) this.jump(m.pos);
          this.playing = this.length > 0;
          this.rate = this.speed;
        }
        break;
      case 'pause':
        this.start = null;
        if (m.brake) this.brake = 1 / (sampleRate * m.brake);
        else if (m.spin) this.spin = this.spun = Math.round(m.spin * sampleRate);
        else this.playing = false;
        break;
      case 'seek':
        this.jump(m.pos);
        break;
      case 'speed':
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
    if (this.level > 0) this.tail = { pos: this.heard(), step: this.grain?.step ?? this.rate, left: FADE, of: FADE };
    this.pos = Math.max(0, Math.min(this.length - 1, to));
    this.grain = null;
  }

  /** The place in the song that is really sounding (the stretched sound runs a little beside `pos`). */
  heard() {
    const g = this.grain;
    if (!g) return this.pos;
    return g.before != null && g.i < HOP / 2 ? g.before + g.i * g.was : g.from + g.i * g.step;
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

  /** The next piece for the stretched sound: starts near `ideal`, where it fits what is playing best. */
  nextGrain(ideal) {
    const g = this.grain;
    // How fast the pieces themselves are read: that is the pitch.
    const step = (this.keylock ? 1 : this.rate) * this.pitch;
    let from = Math.round(ideal);
    if (g) {
      const like = g.from + HOP * g.step; // what would follow naturally
      const reach = HOP * step;
      let best = -Infinity;
      const middle = Math.round(ideal);
      // Coarse first, then exactly around the best place.
      const look = (a, b, by, skip) => {
        for (let s = a; s <= b; s += by) {
          if (s < 0 || s + reach >= this.length || like + reach >= this.length) continue;
          let sum = 0;
          let own = 1;
          for (let k = 0; k < HOP; k += skip) {
            const v = this.l[(s + k * step) | 0];
            sum += v * this.l[(like + k * step) | 0];
            own += v * v;
          }
          const fit = sum / Math.sqrt(own);
          if (fit > best) {
            best = fit;
            from = s;
          }
        }
      };
      look(middle - SEARCH, middle + SEARCH, 6, 12);
      best = -Infinity;
      look(from - 6, from + 6, 1, 5);
    }
    this.grain = { from, step, before: g ? g.from + HOP * g.step : null, was: g ? g.step : 1, i: 0 };
  }

  process(_, [out]) {
    const L = out[0];
    const R = out[1] || out[0];
    const n = L.length;
    const { l, r } = this;
    if (!l) return true;
    for (let i = 0; i < n; i++) {
      if (this.start && currentTime + i / sampleRate >= this.start.at) {
        this.jump(this.start.pos);
        this.tail = null;
        this.start = null;
        this.playing = true;
        this.rate = this.speed;
      }
      const moving = this.playing || this.hand != null;
      this.level += ((moving ? 1 : 0) - this.level) * 0.012;
      let a = 0;
      let b = 0;
      if (this.level > 0.0005) {
        if (this.hand != null) this.rate += (this.hand - this.rate) * 0.012;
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
        // (Two limits, so it doesn't flip back and forth near the song's own tempo.)
        const off = Math.abs(this.rate - 1) > (this.grain ? 0.0006 : 0.002);
        const stretch = this.hand == null && !this.brake && !this.spin && this.rate > 0.5 && ((this.keylock && off) || this.pitch !== 1);
        if (stretch) {
          if (!this.grain || this.grain.i >= HOP) this.nextGrain(this.pos);
          const g = this.grain;
          const w = WINDOW[g.i];
          const p = g.from + g.i * g.step;
          const q = g.before == null ? p : g.before + g.i * g.was;
          if (g.step === 1 && g.was === 1 && p === (p | 0) && q === (q | 0)) {
            if (p < this.length) {
              a = (l[p] / 32768) * w;
              b = (r[p] / 32768) * w;
            }
            if (q < this.length) {
              a += (l[q] / 32768) * (1 - w);
              b += (r[q] / 32768) * (1 - w);
            }
          } else {
            a = this.at(l, p) * w + this.at(l, q) * (1 - w);
            b = this.at(r, p) * w + this.at(r, q) * (1 - w);
          }
          g.i++;
        } else {
          if (this.grain) {
            this.tail = { pos: this.heard(), step: this.grain.step, left: BLEND, of: BLEND };
            this.grain = null;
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
        if (moving) {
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
      this.sent = 8;
      this.port.postMessage({ type: 'pos', pos: this.pos, at: currentTime + n / sampleRate, rate: this.rate, playing: this.playing, waiting: Boolean(this.start), slip: this.slip, seq: this.seq });
    }
    return true;
  }
}
registerProcessor('dj-deck', Deck);
