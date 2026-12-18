<script setup>
// Seek / volume / EQ slider. Shows the dragged value immediately, commits on release.
import { ref, computed } from 'vue';

const props = defineProps({
  modelValue: { type: Number, default: 0 },
  min: { type: Number, default: 0 },
  max: { type: Number, default: 1 },
  step: { type: Number, default: 0 },
  vertical: { type: Boolean, default: false },
  live: { type: Boolean, default: false }, // emit update:modelValue while dragging
  label: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
});
const emit = defineEmits(['update:modelValue', 'scrub', 'commit']);

const el = ref(null);
const dragging = ref(false);
const dragValue = ref(0);

const value = computed(() => (dragging.value ? dragValue.value : props.modelValue));
const ratio = computed(() => {
  const span = props.max - props.min || 1;
  return Math.min(1, Math.max(0, (value.value - props.min) / span));
});

function fromEvent(e) {
  const r = el.value.getBoundingClientRect();
  let t = props.vertical ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
  t = Math.min(1, Math.max(0, t));
  let v = props.min + t * (props.max - props.min);
  if (props.step) v = Math.round(v / props.step) * props.step;
  return v;
}

function down(e) {
  if (props.disabled || e.button > 0) return;
  el.value.setPointerCapture(e.pointerId);
  dragging.value = true;
  move(e);
}
function move(e) {
  if (!dragging.value) return;
  dragValue.value = fromEvent(e);
  emit('scrub', dragValue.value);
  if (props.live) emit('update:modelValue', dragValue.value);
}
function up(e) {
  if (!dragging.value) return;
  dragging.value = false;
  const v = fromEvent(e);
  emit('update:modelValue', v);
  emit('commit', v);
}
function key(e) {
  const stepSize = props.step || (props.max - props.min) / 20;
  const dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
  if (!dir) return;
  e.preventDefault();
  e.stopPropagation();
  const v = Math.min(props.max, Math.max(props.min, props.modelValue + dir * stepSize));
  emit('update:modelValue', v);
  emit('commit', v);
}
</script>

<template>
  <div
    ref="el"
    class="rs"
    :class="{ vertical, dragging, disabled }"
    role="slider"
    tabindex="0"
    :aria-label="label"
    :aria-valuemin="min"
    :aria-valuemax="max"
    :aria-valuenow="Math.round(value * 100) / 100"
    :style="{ '--r': ratio }"
    @pointerdown="down"
    @pointermove="move"
    @pointerup="up"
    @pointercancel="up"
    @keydown="key"
  >
    <div class="track"><div class="fill"></div></div>
    <div class="thumb"></div>
  </div>
</template>

<style scoped>
.rs {
  position: relative;
  height: 16px;
  width: 100%;
  cursor: pointer;
  touch-action: none;
  display: flex;
  align-items: center;
  outline: none;
}
.rs.vertical {
  width: 16px;
  height: 100%;
  justify-content: center;
}
.track {
  position: relative;
  width: 100%;
  height: 4px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.22);
  overflow: hidden;
}
.vertical .track {
  width: 4px;
  height: 100%;
}
.fill {
  position: absolute;
  inset: 0;
  width: calc(var(--r) * 100%);
  background: #fff;
  border-radius: 4px;
}
.vertical .fill {
  width: 100%;
  top: auto;
  height: calc(var(--r) * 100%);
}
.thumb {
  position: absolute;
  left: calc(var(--r) * 100%);
  top: 50%;
  width: 12px;
  height: 12px;
  margin: -6px 0 0 -6px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.5);
  opacity: 0;
  transition: opacity 0.12s;
}
.vertical .thumb {
  left: 50%;
  top: auto;
  bottom: calc(var(--r) * 100%);
  margin: 0 0 -6px -6px;
}
.rs:hover .fill,
.rs.dragging .fill,
.rs:focus-visible .fill {
  background: var(--accent);
}
.rs:hover .thumb,
.rs.dragging .thumb,
.rs:focus-visible .thumb {
  opacity: 1;
}
.rs.disabled {
  pointer-events: none;
  opacity: 0.5;
}
@media (pointer: coarse) {
  .thumb {
    opacity: 1;
  }
  .fill {
    background: #fff;
  }
}
</style>
