<script setup>
// Your other devices as controllers for the decks: ask one, and it becomes a DJ board.
import { ref, computed, watch, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../Icon.vue';
import { boards, askBoard, dropBoard, swapBoards } from '../../store/boards.js';
import { connect, knownDevices } from '../../store/devices.js';
import { isLoggedIn } from '../../store/account.js';
import { COLORS, LETTERS } from './hands.js';

const router = useRouter();
const el = ref(null);
const open = ref(false);
const RANK = { phone: 0, tablet: 1, computer: 2 };
const free = computed(() => connect.others.filter((d) => !boards.list.some((b) => b.id === d.id)).sort((a, b) => RANK[a.kind] - RANK[b.kind]));
/** Devices of this account that aren't open now. */
const away = computed(() => knownDevices.value.filter((d) => !connect.others.some((o) => o.device === d.device)).slice(0, 5));
const on = computed(() => boards.list.filter((b) => b.state !== 'asking'));
const does = (b) => (b.state === 'asking' ? 'Say yes on that device…' : b.state === 'lost' ? 'Connecting again…' : b.kind !== 'phone' ? 'The whole DJ' : b.deck == null ? 'Both decks' : `Deck ${LETTERS[b.deck]}`);
const outside = (e) => !el.value?.contains(e.target) && (open.value = false);
const esc = (e) => e.key === 'Escape' && (open.value = false);
const listen = (yes) => {
  const f = yes ? 'addEventListener' : 'removeEventListener';
  window[f]('pointerdown', outside, true);
  window[f]('keydown', esc);
};
watch(open, listen);
onBeforeUnmount(() => listen(false));
</script>

<template>
  <div ref="el" class="boards">
    <button class="flag" :class="{ on: on.length }" aria-label="Controllers" title="Use your phone or tablet as a DJ controller" :aria-expanded="open" @click="open = !open"><Icon name="devices" :size="17" /><span>{{ on.length ? `${on.length} connected` : 'Controllers' }}</span></button>
    <section v-if="open" class="card" role="dialog" aria-label="Controllers">
      <h3>Use a device as a DJ controller</h3>
      <template v-if="!isLoggedIn">
        <p>Log in here and on your phone or tablet with the same account. Your devices show up here by themselves.</p>
        <button class="btn btn-white" @click="router.push('/account')">Log in</button>
      </template>
      <template v-else>
        <div v-for="b in boards.list" :key="b.id" class="dev" :class="b.state">
          <Icon :name="b.kind" :size="22" />
          <span class="tx"><b class="ellipsis">{{ b.name }}</b><span :style="{ color: b.deck != null && b.state === 'on' ? COLORS[b.deck] : '' }">{{ does(b) }}</span></span>
          <button class="act" @click="dropBoard(b.id)">{{ b.state === 'asking' ? 'Cancel' : 'Disconnect' }}</button>
        </div>
        <button v-if="on.length === 2" class="swap" @click="swapBoards"><Icon name="repeat" :size="14" /> Swap their decks</button>
        <div v-for="d in free" :key="d.id" class="dev">
          <Icon :name="d.kind" :size="22" />
          <span class="tx"><b class="ellipsis">{{ d.name }}</b><span>Ready</span></span>
          <button class="act ask" @click="askBoard(d)">Connect</button>
        </div>
        <div v-for="d in away" :key="d.device" class="dev off">
          <Icon :name="d.kind" :size="22" />
          <span class="tx"><b class="ellipsis">{{ d.name }}</b><span>Open Mantify on it to connect</span></span>
        </div>
        <p v-if="!connect.online && !boards.list.length">Connecting to your devices… This needs the internet once; after that your devices talk to each other over your Wi-Fi.</p>
        <p v-else-if="!boards.list.length && !free.length">Open Mantify on your phone or tablet with this account. It shows up here by itself.</p>
        <p v-else>One phone gets both decks, two phones get one each, and a tablet gets everything. Keep them on the same Wi-Fi: that is the quickest.</p>
      </template>
    </section>
  </div>
</template>

<style scoped>
.boards {
  position: relative;
}
.flag {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.07);
  font-size: 13px;
  font-weight: 700;
  color: var(--muted);
  white-space: nowrap;
}
.flag:hover {
  color: #fff;
}
.flag.on {
  color: var(--accent);
  background: rgba(30, 215, 96, 0.16);
}
.card {
  position: absolute;
  z-index: 28;
  top: calc(100% + 8px);
  right: 0;
  width: min(360px, calc(100vw - 24px));
  max-height: min(480px, calc(100vh - 70px));
  overflow-y: auto;
  padding: 16px;
  border-radius: 14px;
  background: #26262b;
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.75);
}
h3 {
  margin: 0 0 10px;
  font-size: 15px;
  font-weight: 800;
}
p {
  margin: 10px 0 0;
  font-size: 13px;
  line-height: 1.45;
  color: var(--muted);
}
.btn {
  margin-top: 12px;
}
.dev {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 52px;
}
.dev.off {
  opacity: 0.45;
}
.tx {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.tx b {
  font-size: 14px;
}
.tx span {
  font-size: 12.5px;
  color: var(--muted);
}
.act {
  height: 32px;
  padding: 0 14px;
  border-radius: 16px;
  font-size: 13px;
  font-weight: 700;
  background: rgba(255, 255, 255, 0.12);
}
.act.ask {
  background: #fff;
  color: #000;
}
.swap {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  font-size: 13px;
  font-weight: 700;
  color: var(--muted);
}
.swap:hover {
  color: #fff;
}
@media (max-width: 1360px) {
  .flag {
    padding: 0 10px;
  }
  .flag span {
    display: none;
  }
}
</style>
