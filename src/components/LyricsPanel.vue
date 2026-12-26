<script setup>
// The words of a song, following the music. Tap a line to jump there.
// markable: each line also has a button (the DJ page: the next song comes in after it).
import { ref, computed, watch, nextTick } from 'vue';
import Icon from './Icon.vue';
import { lyricsOf, wantLyrics } from '../store/lyrics.js';

const props = defineProps({
  track: { type: Object, default: null },
  time: { type: Number, default: 0 },
  big: { type: Boolean, default: false },
  markable: { type: Boolean, default: false },
  marked: { type: Array, default: () => [] }, // the lines that are chosen
});
const emit = defineEmits(['seek', 'mark']);

const box = ref(null);
const words = computed(() => lyricsOf(props.track));
watch(() => props.track?.id, () => wantLyrics(props.track), { immediate: true });

const now = computed(() => {
  if (!words.value.synced) return -1;
  const { lines } = words.value;
  let i = -1;
  while (i + 1 < lines.length && lines[i + 1].t <= props.time + 0.25) i++;
  return i;
});

// Keep the line being sung in view, unless someone is reading ahead.
let touched = 0;
const hold = () => (touched = Date.now());
watch([now, () => words.value.state], async () => {
  await nextTick();
  const el = box.value;
  if (!el) return;
  if (now.value < 0) {
    if (props.time < 1) el.scrollTop = 0;
    return;
  }
  if (Date.now() - touched < 4000) return;
  const line = el.children[now.value];
  if (line) el.scrollTo({ top: line.offsetTop - el.clientHeight * 0.38, behavior: 'smooth' });
});
</script>

<template>
  <div class="ly" :class="{ big }">
    <div v-if="words.state === 'ready'" ref="box" class="ly-lines" @wheel.passive="hold" @touchmove.passive="hold">
      <template v-for="(l, i) in words.lines" :key="i">
        <div v-if="words.synced && markable" class="ly-row" :class="{ marked: marked.includes(i) }">
          <button class="ly-line" :class="{ now: i === now, past: i < now }" @click="(touched = 0), emit('seek', l.t)">{{ l.text || '♪' }}</button>
          <button class="ly-mark" :aria-pressed="marked.includes(i)" :title="marked.includes(i) ? 'The next song comes in after this line. Tap to undo' : 'Bring in the next song after this line'" :aria-label="`Next song after: ${l.text || 'the music'}`" @click="hold(), emit('mark', i)"><Icon name="next" :size="15" /></button>
        </div>
        <button v-else-if="words.synced" class="ly-line" :class="{ now: i === now, past: i < now }" @click="(touched = 0), emit('seek', l.t)">{{ l.text || '♪' }}</button>
        <p v-else class="ly-line plain">{{ l.text || ' ' }}</p>
      </template>
    </div>
    <p v-else-if="words.state === 'loading'" class="ly-note"><span class="spinner"></span></p>
    <div v-else class="ly-note">
      <p>{{ words.state === 'error' ? "The lyrics couldn't be loaded." : 'No lyrics for this song yet.' }}</p>
      <button v-if="words.state === 'error'" class="btn btn-outline btn-sm" @click="wantLyrics(track, true)">Try again</button>
    </div>
  </div>
</template>

<style scoped>
.ly {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.ly-lines {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 0 40vh;
  scrollbar-width: none;
}
.ly-lines::-webkit-scrollbar {
  display: none;
}
.ly-line {
  display: block;
  width: 100%;
  text-align: left;
  padding: 7px 0;
  font-size: 20px;
  line-height: 1.3;
  font-weight: 700;
  color: rgba(255, 255, 255, 0.45);
  transition: color 0.2s;
}
.ly-line.past {
  color: rgba(255, 255, 255, 0.7);
}
.ly-line.now {
  color: #fff;
}
button.ly-line:hover {
  color: #fff;
}
.ly-line.plain {
  font-size: 16px;
  font-weight: 600;
  padding: 3px 0;
  color: rgba(255, 255, 255, 0.85);
}
.ly-row {
  display: flex;
  align-items: center;
  gap: 8px;
  border-radius: 10px;
}
.ly-row .ly-line {
  flex: 1;
  min-width: 0;
}
.ly-mark {
  flex: none;
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: rgba(255, 255, 255, 0.45);
}
.ly-mark:hover {
  color: #fff;
  background: rgba(255, 255, 255, 0.1);
}
.marked .ly-mark {
  color: #000;
  background: #ff4fa3;
}
.marked {
  box-shadow: inset 0 -2px #ff4fa3;
}
.big .ly-line {
  font-size: 26px;
  padding: 9px 0;
}
.big .ly-line.plain {
  font-size: 18px;
  padding: 4px 0;
}
.ly-note {
  margin: auto;
  padding: 32px 0;
  text-align: center;
  color: var(--muted);
}
.ly-note .btn {
  margin-top: 12px;
}
</style>
