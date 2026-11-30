<script setup>
import { computed } from 'vue';
import { useAppearance } from '@/composables/useAppearance.js';
import AppIcon from '@/components/base/AppIcon.vue';

const OPTIONS = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

const { appearance, setAppearance } = useAppearance();
const currentLabel = computed(
  () =>
    OPTIONS.find((item) => item.value === appearance.value)?.label ||
    '跟随系统',
);
</script>
<template>
  <label class="appearance-picker">
    <span>外观</span>
    <span class="appearance-picker__select-wrap">
      <span class="appearance-picker__display" aria-hidden="true">
        <span class="appearance-picker__value">{{ currentLabel }}</span>
        <AppIcon name="chevronDown" class="appearance-picker__chevron" />
      </span>
      <select
        class="appearance-picker__native ft-select-custom"
        :value="appearance"
        aria-label="外观"
        @change="setAppearance($event.target.value)"
      >
        <option v-for="item in OPTIONS" :key="item.value" :value="item.value">
          {{ item.label }}
        </option>
      </select>
    </span>
  </label>
</template>
<style scoped>
.appearance-picker {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 10px 0;
}
.appearance-picker__select-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  min-height: 38px;
  border: 1px solid var(--ft-border-control);
  border-radius: 12px;
  background-color: var(--zine-paper-card);
  color: var(--ft-color-text);
  transition: border-color var(--ft-transition-fast);
}
.appearance-picker__select-wrap:has(:focus-visible) {
  outline: 2px solid var(--ft-color-primary);
  outline-offset: 2px;
}
.appearance-picker__display {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 36px;
  padding: 0 10px 0 13px;
  font-size: 14px;
  line-height: 1.2;
  pointer-events: none;
}
.appearance-picker__value {
  white-space: nowrap;
}
.appearance-picker__chevron {
  width: 16px;
  height: 16px;
  color: var(--ft-color-text-muted);
  flex: none;
}
.appearance-picker__native {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  opacity: 0;
  appearance: none;
  -webkit-appearance: none;
  cursor: pointer;
}
</style>
