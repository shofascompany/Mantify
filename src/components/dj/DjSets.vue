<script setup>
// Ready-made sets: choose the occasion and a mix for it starts. Anything typed in the box works too.
import { ref, computed } from 'vue';
import Icon from '../Icon.vue';
import { dj, startSet } from '../../store/dj.js';
import { SET_GROUPS, setsNow, setFrom } from '../../lib/djSets.js';

const emit = defineEmits(['mix']);
const q = ref('');
const today = setsNow();
const groups = computed(() => {
  const t = q.value.trim().toLowerCase();
  if (!t) return [{ group: 'Good right now', sets: today }, ...SET_GROUPS];
  return SET_GROUPS.map((g) => ({ ...g, sets: g.sets.filter((s) => `${s.name} ${s.q} ${g.group}`.toLowerCase().includes(t)) })).filter((g) => g.sets.length);
});
async function go(set) {
  if (await startSet(set)) emit('mix');
}
const typed = () => q.value.trim() && go(setFrom(q.value));
</script>

<template>
  <section class="sets" aria-label="Ready-made sets">
    <form class="ask" @submit.prevent="typed">
      <Icon name="sparkle" :size="18" />
      <input v-model="q" type="text" placeholder="Type any occasion, mood, place or sound" aria-label="Type any occasion, mood, place or sound" />
      <button type="submit" :disabled="!q.trim() || !!dj.finding">{{ dj.finding && !q ? 'Start' : dj.finding ? 'Finding…' : 'Start' }}</button>
    </form>
    <div class="scroll">
      <div v-for="g in groups" :key="g.group" class="g">
        <h3>{{ g.group }}</h3>
        <div class="tiles">
          <button v-for="s in g.sets" :key="s.name" class="tile" :class="{ on: dj.set?.name === s.name, busy: dj.finding === s.name }" :style="{ '--a': s.colors[0], '--b': s.colors[1] }" :disabled="!!dj.finding" @click="go(s)">
            <span>{{ s.name }}</span>
            <span v-if="dj.finding === s.name" class="spinner"></span>
            <Icon v-else name="play" :size="16" class="p" />
          </button>
        </div>
      </div>
      <p v-if="!groups.length" class="none">Press Start and a set for “{{ q.trim() }}” is put together.</p>
    </div>
  </section>
</template>

<style scoped>
.sets {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.ask {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  height: 48px;
  padding: 0 6px 0 16px;
  border-radius: 24px;
  background: rgba(255, 255, 255, 0.1);
  max-width: 640px;
  width: 100%;
}
.ask:focus-within {
  box-shadow: 0 0 0 2px #fff;
}
.ask input {
  flex: 1;
  min-width: 0;
  background: none;
  border: 0;
  outline: none;
  color: #fff;
  font-size: 15px;
}
.ask button {
  height: 36px;
  padding: 0 20px;
  border-radius: 18px;
  font-weight: 800;
  background: var(--accent);
  color: #000;
}
.ask button:disabled {
  background: rgba(255, 255, 255, 0.14);
  color: var(--muted);
}
.scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: none;
  padding-bottom: 16px;
}
.g {
  margin-bottom: 20px;
}
h3 {
  font-size: 18px;
  font-weight: 800;
  letter-spacing: -0.01em;
  margin: 0 0 10px;
}
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(164px, 1fr));
  gap: 10px;
}
.tile {
  position: relative;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 8px;
  height: 84px;
  padding: 12px;
  border-radius: 10px;
  text-align: left;
  font-size: 15px;
  font-weight: 800;
  line-height: 1.15;
  background: linear-gradient(135deg, var(--a), var(--b));
  transition: transform 0.12s;
}
.tile:hover:not(:disabled) {
  transform: translateY(-2px);
}
.tile:disabled:not(.busy) {
  opacity: 0.55;
}
.tile .p {
  opacity: 0.7;
}
.tile.on {
  box-shadow: 0 0 0 3px #fff;
}
.none {
  color: var(--muted);
  padding: 20px 4px;
}
@media (max-width: 899px) {
  .tiles {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .tile {
    height: 68px;
    font-size: 14px;
  }
}
</style>
