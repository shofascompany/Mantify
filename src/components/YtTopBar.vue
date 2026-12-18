<script setup>
import { ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import Icon from './Icon.vue';
import { ui } from '../store/ui.js';
import { yt, getSuggestions } from '../store/youtube.js';

const props = defineProps({
  modelValue: { type: String, default: '' },
  showSelect: { type: Boolean, default: false },
  selected: { type: Boolean, default: false },
});
const emit = defineEmits(['update:modelValue', 'search', 'select']);
const router = useRouter();

const inputEl = ref(null);
const focused = ref(false);
const suggestions = ref([]);
const active = ref(-1);
const open = ref(false);

let timer;
watch(
  () => props.modelValue,
  (v) => {
    clearTimeout(timer);
    if (!focused.value) return;
    if (!v || v.trim().length < 2 || /youtu/i.test(v)) {
      open.value = false;
      return;
    }
    timer = setTimeout(async () => {
      const list = await getSuggestions(v);
      if (v !== props.modelValue || !focused.value) return;
      suggestions.value = list;
      active.value = -1;
      open.value = list.length > 0;
    }, 120);
  },
);

function submit(text = props.modelValue) {
  open.value = false;
  clearTimeout(timer);
  inputEl.value?.blur();
  emit('search', text);
}
function fillInput(text) {
  emit('update:modelValue', text);
  inputEl.value?.focus();
}
function choose(s) {
  emit('update:modelValue', s);
  submit(s);
}
function onKey(e) {
  if (!open.value) return;
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    active.value = (active.value + 1) % suggestions.value.length;
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    active.value = active.value <= 0 ? suggestions.value.length - 1 : active.value - 1;
  } else if (e.key === 'Escape') {
    open.value = false;
  } else if (e.key === 'Enter' && active.value >= 0) {
    e.preventDefault();
    choose(suggestions.value[active.value]);
  }
}
function onBlur() {
  focused.value = false;
  setTimeout(() => (open.value = false), 120);
}

function back() {
  if (window.history.state && window.history.state.back) router.back();
  else router.push('/');
}
</script>

<template>
  <header class="ytbar">
    <button class="icon-btn" aria-label="Back" @click="back"><Icon name="chevron-left" :size="24" /></button>
    <router-link to="/youtube" class="yt-brand">
      <Icon name="video" :size="26" />
      <span class="yt-name">YouTube</span>
      <span class="yt-in desktop-only">in Mantify</span>
    </router-link>

    <router-link
      v-if="showSelect && ui.isMobile"
      :to="{ path: '/youtube', query: yt.query ? { q: yt.query } : {} }"
      class="icon-btn m-search"
      aria-label="Search YouTube"
    >
      <Icon name="search" :size="22" />
    </router-link>
    <form v-else class="yt-search" role="search" @submit.prevent="submit()">
      <div class="field" :class="{ open }">
        <input
          ref="inputEl"
          :value="modelValue"
          class="yt-input"
          type="search"
          enterkeyhint="search"
          placeholder="Search songs, artists, or paste links"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          role="combobox"
          :aria-expanded="open"
          @input="emit('update:modelValue', $event.target.value)"
          @focus="focused = true"
          @blur="onBlur"
          @keydown="onKey"
        />
        <button v-if="modelValue" type="button" class="clear" aria-label="Clear" @mousedown.prevent @click="fillInput('')">
          <Icon name="close" :size="18" />
        </button>
        <button type="submit" class="go" aria-label="Search"><Icon name="search" :size="20" /></button>
        <ul v-if="open" class="suggest" role="listbox">
          <li
            v-for="(s, i) in suggestions"
            :key="s"
            role="option"
            :aria-selected="i === active"
            :class="{ on: i === active }"
            @mousedown.prevent
            @click="choose(s)"
          >
            <Icon name="search" :size="16" />
            <span class="ellipsis">{{ s }}</span>
            <button type="button" class="fill" aria-label="Use this text" @mousedown.prevent @click.stop="fillInput(s + ' ')">
              <Icon name="arrow-up" :size="15" />
            </button>
          </li>
        </ul>
      </div>
    </form>

    <button v-if="showSelect" class="btn btn-primary select-top" @click="emit('select')">
      <Icon name="check" :size="18" />
      <span>{{ selected ? 'Selected' : 'Select' }}</span>
    </button>
  </header>
</template>

<style scoped>
.ytbar {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 12px;
  height: calc(64px + var(--safe-t));
  padding: var(--safe-t) 16px 0;
  background: rgba(11, 11, 11, 0.94);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border-bottom: 1px solid #1c1c1c;
}
.yt-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 800;
  font-size: 19px;
  letter-spacing: -0.02em;
  flex: none;
}
.yt-in {
  font-size: 12px;
  font-weight: 600;
  color: var(--muted);
  margin-left: -2px;
}
.yt-search {
  flex: 1;
  max-width: 640px;
  margin: 0 auto;
  min-width: 0;
}
.field {
  position: relative;
  display: flex;
  align-items: center;
  height: 42px;
  border: 1px solid #333;
  border-radius: 999px;
  background: #121212;
}
.field:focus-within {
  border-color: var(--accent);
}
.field.open {
  border-radius: 21px 21px 0 0;
}
.yt-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  outline: none;
  background: transparent;
  padding: 0 16px;
}
.yt-input::-webkit-search-cancel-button {
  display: none;
}
.clear {
  color: var(--muted);
  padding: 0 8px;
  height: 100%;
}
.go {
  width: 60px;
  height: 100%;
  background: #222;
  border-left: 1px solid #333;
  border-radius: 0 999px 999px 0;
  display: grid;
  place-items: center;
}
.go:hover {
  background: #2c2c2c;
}
.suggest {
  position: absolute;
  top: 100%;
  left: -1px;
  right: -1px;
  margin: 0;
  padding: 6px 0;
  list-style: none;
  background: #181818;
  border: 1px solid var(--accent);
  border-top: 1px solid #2a2a2a;
  border-radius: 0 0 16px 16px;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.6);
  z-index: 5;
}
.suggest li {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 8px 0 16px;
  height: 40px;
  cursor: pointer;
  font-weight: 600;
  font-size: 15px;
}
.suggest li .icon {
  color: var(--muted);
}
.suggest li span {
  flex: 1;
}
.suggest li:hover,
.suggest li.on {
  background: #262626;
}
.fill {
  width: 32px;
  height: 32px;
  display: grid;
  place-items: center;
  color: var(--muted);
  transform: rotate(-45deg);
}
.select-top {
  flex: none;
  height: 42px;
  padding: 0 22px;
  font-size: 15px;
  box-shadow: 0 6px 20px rgba(181, 123, 255, 0.35);
  animation: pulse 2.4s ease-in-out infinite;
}
@keyframes pulse {
  0%,
  100% {
    box-shadow: 0 6px 20px rgba(181, 123, 255, 0.3);
  }
  50% {
    box-shadow: 0 6px 28px rgba(255, 95, 162, 0.6);
  }
}
.m-search {
  margin-left: auto;
  color: #fff;
}
@media (max-width: 899px) {
  .ytbar {
    gap: 8px;
    padding: var(--safe-t) 10px 0;
    height: calc(58px + var(--safe-t));
  }
  .yt-name {
    display: none;
  }
  .field {
    height: 40px;
  }
  .field.open {
    border-radius: 20px 20px 0 0;
  }
  .go {
    width: 46px;
  }
  .select-top {
    padding: 0 16px;
  }
  .suggest {
    position: fixed;
    top: calc(58px + var(--safe-t));
    left: 0;
    right: 0;
    border-radius: 0 0 12px 12px;
    border: 0;
    border-bottom: 1px solid #2a2a2a;
  }
  .suggest li {
    height: 48px;
  }
}
</style>
