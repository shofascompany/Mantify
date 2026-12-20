<script setup>
import { ref, computed, watch, nextTick } from 'vue';
import Icon from './Icon.vue';
import CoverArt from './CoverArt.vue';
import { ui, closeModal, toast } from '../store/ui.js';
import { library, addToPlaylist, webId } from '../store/library.js';
import { newPlaylist } from '../store/actions.js';
import { plural } from '../lib/format.js';

const values = ref({});
const firstInput = ref(null);
const pickerQuery = ref('');

watch(
  () => ui.modal,
  async (m) => {
    if (!m) return;
    pickerQuery.value = '';
    if (m.kind === 'form') {
      values.value = Object.fromEntries(m.fields.map((f) => [f.key, f.value ?? '']));
      await nextTick();
      const input = Array.isArray(firstInput.value) ? firstInput.value[0] : firstInput.value;
      input?.focus();
      input?.select?.();
    }
  },
);

function submitForm() {
  closeModal({ ...values.value });
}

const pickerPlaylists = computed(() => {
  const q = pickerQuery.value.trim().toLowerCase();
  return q ? library.playlists.filter((p) => p.name.toLowerCase().includes(q)) : library.playlists;
});

// Items are saved tracks or catalog results (songs are streamed until they are downloaded).
const idOf = (x) => (x.source ? x.id : webId(x.id));
const hasAll = (pl) => ui.modal.items.length > 0 && ui.modal.items.every((x) => pl.trackIds.includes(idOf(x)));

async function pick(pl) {
  const items = ui.modal.items;
  closeModal(pl.id);
  const added = await addToPlaylist(pl.id, items);
  toast(added ? `Added to ${pl.name}` : `Already in ${pl.name}`);
}

async function pickNew() {
  const items = ui.modal.items;
  closeModal(null);
  await nextTick();
  await newPlaylist(items, { navigate: false });
}
</script>

<template>
  <Transition name="modal">
    <div v-if="ui.modal" class="modal-layer" @click.self="closeModal(null)" @keydown.esc="closeModal(null)">
      <!-- form (create playlist, edit details...) -->
      <form v-if="ui.modal.kind === 'form'" class="modal" @submit.prevent="submitForm">
        <header class="m-head">
          <h2>{{ ui.modal.title }}</h2>
          <button type="button" class="icon-btn" aria-label="Close" @click="closeModal(null)"><Icon name="close" /></button>
        </header>
        <label v-for="f in ui.modal.fields" :key="f.key" class="field">
          <span>{{ f.label }}</span>
          <textarea v-if="f.multiline" v-model="values[f.key]" class="input" :placeholder="f.placeholder" rows="3"></textarea>
          <input v-else ref="firstInput" v-model="values[f.key]" class="input" :type="f.type || 'text'" :placeholder="f.placeholder" maxlength="120" />
        </label>
        <footer class="m-foot">
          <button type="button" class="btn btn-ghost" @click="closeModal(null)">Cancel</button>
          <button type="submit" class="btn btn-white">{{ ui.modal.confirmText || 'Save' }}</button>
        </footer>
      </form>

      <!-- confirm -->
      <div v-else-if="ui.modal.kind === 'confirm'" class="modal small">
        <h2>{{ ui.modal.title }}</h2>
        <p class="muted msg">{{ ui.modal.message }}</p>
        <footer class="m-foot">
          <button class="btn btn-ghost" @click="closeModal(false)">Cancel</button>
          <button class="btn" :class="ui.modal.danger ? 'btn-danger' : 'btn-white'" @click="closeModal(true)">{{ ui.modal.confirmText || 'OK' }}</button>
        </footer>
      </div>

      <!-- add to playlist -->
      <div v-else-if="ui.modal.kind === 'playlist-picker'" class="modal picker">
        <header class="m-head">
          <h2>Add to playlist</h2>
          <button class="icon-btn" aria-label="Close" @click="closeModal(null)"><Icon name="close" /></button>
        </header>
        <div class="search-field">
          <Icon name="search" :size="16" />
          <input v-model="pickerQuery" class="input" placeholder="Find a playlist" />
        </div>
        <div class="pick-list">
          <button class="pick-row" @click="pickNew">
            <span class="new-ic"><Icon name="plus" :size="22" /></span>
            <span class="pick-name">New playlist</span>
          </button>
          <button v-for="pl in pickerPlaylists" :key="pl.id" class="pick-row" @click="pick(pl)">
            <CoverArt :playlist="pl" class="pick-cover" />
            <span class="pick-text">
              <span class="pick-name ellipsis">{{ pl.name }}</span>
              <span class="muted pick-sub">{{ plural(pl.trackIds.length, 'song') }}</span>
            </span>
            <Icon v-if="hasAll(pl)" name="check-circle" :size="20" class="accent-text" />
          </button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.modal-layer {
  position: fixed;
  inset: 0;
  z-index: 100;
  background: rgba(0, 0, 0, 0.72);
  display: grid;
  place-items: center;
  padding: 16px;
}
.modal {
  width: min(524px, 100%);
  max-height: calc(100dvh - 32px);
  overflow-y: auto;
  background: #282828;
  border-radius: 8px;
  padding: 24px;
  box-shadow: 0 4px 60px rgba(0, 0, 0, 0.5);
}
.modal.small {
  width: min(400px, 100%);
}
.m-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
}
h2 {
  font-size: 22px;
  font-weight: 800;
}
.msg {
  margin: 12px 0 4px;
  line-height: 1.5;
}
.field {
  display: block;
  margin-bottom: 14px;
}
.field span {
  display: block;
  font-size: 13px;
  font-weight: 700;
  margin-bottom: 6px;
  color: var(--muted);
}
.m-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 20px;
}
.picker {
  display: flex;
  flex-direction: column;
  max-height: min(600px, calc(100dvh - 32px));
}
.pick-list {
  margin-top: 12px;
  overflow-y: auto;
  flex: 1;
}
.pick-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 8px;
  border-radius: 8px;
  text-align: left;
}
.pick-row:hover {
  background: #262626;
}
.new-ic {
  width: 48px;
  height: 48px;
  border-radius: 6px;
  background: #2a2a2a;
  display: grid;
  place-items: center;
  flex: none;
}
.pick-cover {
  width: 48px;
}
.pick-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.pick-name {
  font-weight: 600;
}
.pick-sub {
  font-size: 13px;
}
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.15s;
}
.modal-enter-active .modal,
.modal-leave-active .modal {
  transition: transform 0.15s;
}
.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
.modal-enter-from .modal {
  transform: scale(0.96);
}
</style>
