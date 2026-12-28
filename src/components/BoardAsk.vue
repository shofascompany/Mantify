<script setup>
// Another of your devices has its DJ open and asks for this one as a controller.
import { ref, watch, nextTick } from 'vue';
import { useRouter } from 'vue-router';
import Icon from './Icon.vue';
import { boards, answer } from '../store/boards.js';
import { thisDeviceKind } from '../store/devices.js';
import { lieDown } from '../lib/sideways.js';

const router = useRouter();
const yes = ref(null);
watch(
  () => boards.asked,
  (a) => a && nextTick(() => yes.value?.focus()),
);
async function accept() {
  if (router.currentRoute.value.name !== 'dj') lieDown(); // (a browser only turns the screen right after a tap)
  await router.push('/dj-board');
  // The DJ page here asks first whether it may close: staying there is a no.
  answer(router.currentRoute.value.name === 'dj-board');
}
</script>

<template>
  <Transition name="ba">
    <div v-if="boards.asked" class="ba" @keydown.esc="answer(false)">
      <section class="card" role="alertdialog" aria-modal="true" aria-labelledby="ba-t" aria-describedby="ba-p">
        <span class="icon"><Icon name="dj" :size="28" /></span>
        <div>
          <h2 id="ba-t">Become a DJ controller?</h2>
          <p id="ba-p"><b>{{ boards.asked.name }}</b> wants to use this {{ thisDeviceKind }} to control its decks. The music stays on {{ boards.asked.name }}.</p>
        </div>
        <button ref="yes" class="btn btn-white" @click="accept">Connect</button>
        <button class="btn btn-ghost" @click="answer(false)">Not now</button>
      </section>
    </div>
  </Transition>
</template>

<style scoped>
.ba {
  position: fixed;
  inset: 0;
  z-index: 95;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgba(0, 0, 0, 0.66);
}
.card {
  width: min(380px, 100%);
  max-height: 100%;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 26px 24px 18px;
  border-radius: 18px;
  background: #1d1d22;
  border: 1px solid rgba(255, 255, 255, 0.1);
  text-align: center;
}
.icon {
  align-self: center;
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  border-radius: 50%;
  color: #000;
  background: linear-gradient(135deg, #1ed760, #ffb02e);
}
h2 {
  font-size: 22px;
  font-weight: 800;
}
p {
  margin: 8px 0 6px;
  font-size: 14px;
  line-height: 1.45;
  color: var(--muted);
}
p b {
  color: #fff;
}
.btn {
  min-height: 46px;
}
@media (orientation: landscape) and (max-height: 500px) {
  .icon {
    display: none;
  }
  .card {
    padding: 18px 20px 12px;
  }
}
.ba-enter-active,
.ba-leave-active {
  transition: opacity 0.15s;
}
.ba-enter-from,
.ba-leave-to {
  opacity: 0;
}
</style>
