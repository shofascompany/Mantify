<script setup>
defineProps({ modelValue: Boolean, label: { type: String, default: '' } });
defineEmits(['update:modelValue']);
</script>

<template>
  <button
    class="switch"
    :class="{ on: modelValue }"
    role="switch"
    :aria-checked="modelValue"
    :aria-label="label"
    @click="$emit('update:modelValue', !modelValue)"
  >
    <span class="knob"></span>
  </button>
</template>

<style scoped>
.switch {
  width: 40px;
  height: 24px;
  border-radius: 12px;
  background: #3a3a3a;
  position: relative;
  flex: none;
  transition: background 0.15s;
}
.switch.on {
  background: var(--accent);
}
.knob {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #fff;
  transition: transform 0.15s;
}
.on .knob {
  transform: translateX(16px);
}
</style>
