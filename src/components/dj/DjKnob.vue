<script setup>
// A turning knob: drag up or down (or roll the wheel), double-tap to put it back.
import { computed } from 'vue';

const props = defineProps({
  modelValue: { type: Number, default: 0 },
  min: { type: Number, default: -1 },
  max: { type: Number, default: 1 },
  rest: { type: Number, default: 0 }, // where a double tap puts it
  label: { type: String, default: '' },
  size: { type: Number, default: 40 },
  color: { type: String, default: '#fff' },
});
const emit = defineEmits(['update:modelValue']);

const ratio = computed(() => (props.modelValue - props.min) / (props.max - props.min));
const restRatio = computed(() => (props.rest - props.min) / (props.max - props.min));
const angle = (r) => -135 + r * 270;
const point = (deg, r = 17) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return `${20 + r * Math.cos(a)} ${20 + r * Math.sin(a)}`;
};
const arc = (from, to) => `M${point(from)}A17 17 0 ${to - from > 180 ? 1 : 0} 1 ${point(to)}`;
const lit = computed(() => {
  const [a, b] = [angle(Math.min(ratio.value, restRatio.value)), angle(Math.max(ratio.value, restRatio.value))];
  return b - a > 1 ? arc(a, b) : '';
});

const set = (v) => emit('update:modelValue', Math.max(props.min, Math.min(props.max, v)));
let start = null;
let tapped = 0;
function down(e) {
  if (e.button > 0) return;
  e.currentTarget.setPointerCapture(e.pointerId);
  if (Date.now() - tapped < 320) {
    set(props.rest);
    tapped = 0;
    return;
  }
  tapped = Date.now();
  start = { y: e.clientY, x: e.clientX, v: props.modelValue };
}
function move(e) {
  if (!start) return;
  const d = start.y - e.clientY + (e.clientX - start.x) * 0.5;
  let v = start.v + (d / 130) * (props.max - props.min);
  if (Math.abs(v - props.rest) < (props.max - props.min) * 0.02) v = props.rest; // it clicks into the middle
  set(v);
}
const up = () => (start = null);
const step = (props.max - props.min) / 20;
function key(e) {
  const dir = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
  if (!dir) return;
  e.preventDefault();
  e.stopPropagation();
  set(props.modelValue + dir * step);
}
</script>

<template>
  <div class="knob" :style="{ '--s': `${size}px`, '--kc': color }">
    <svg
      viewBox="0 0 40 40"
      role="slider"
      tabindex="0"
      data-keys
      :aria-label="label"
      :aria-valuemin="min"
      :aria-valuemax="max"
      :aria-valuenow="Math.round(modelValue * 100) / 100"
      @pointerdown="down"
      @pointermove="move"
      @pointerup="up"
      @pointercancel="up"
      @wheel.prevent="set(modelValue - Math.sign($event.deltaY) * step)"
      @keydown="key"
    >
      <path :d="arc(-135, 135)" class="ring" />
      <path v-if="lit" :d="lit" class="ring on" />
      <circle cx="20" cy="20" r="12.5" class="cap" />
      <line x1="20" y1="9.5" x2="20" y2="15.5" class="mark" :transform="`rotate(${angle(ratio)} 20 20)`" />
    </svg>
    <span v-if="label" class="name">{{ label }}</span>
  </div>
</template>

<style scoped>
.knob {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
}
svg {
  width: var(--s);
  height: var(--s);
  cursor: ns-resize;
  touch-action: none;
  border-radius: 50%;
}
.ring {
  fill: none;
  stroke: rgba(255, 255, 255, 0.13);
  stroke-width: 3;
  stroke-linecap: round;
}
.ring.on {
  stroke: var(--kc);
}
.cap {
  fill: #2b2b31;
  stroke: rgba(255, 255, 255, 0.12);
}
svg:hover .cap {
  fill: #37373f;
}
.mark {
  stroke: #fff;
  stroke-width: 2.4;
  stroke-linecap: round;
}
.name {
  font-size: 10px;
  font-weight: 600;
  color: var(--muted);
}
</style>
