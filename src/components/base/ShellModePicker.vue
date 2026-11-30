<script setup>
import { computed } from 'vue';
import { useAppShell } from '@/composables/useAppShell.js';
import AppIcon from '@/components/base/AppIcon.vue';

const OPTIONS = [
  { value: 'auto', label: '自动（手机用 App 壳）' },
  { value: 'mobile', label: '移动 App 版' },
  { value: 'desktop', label: '桌面网页版' },
];

const { shellPreference, setShellPreference } = useAppShell();
const currentLabel = computed(
  () =>
    OPTIONS.find((item) => item.value === shellPreference.value)?.label ||
    '自动（手机用 App 壳）',
);
</script>

<template>
  <label class="shell-mode-picker">
    <span>界面模式</span>
    <span class="shell-mode-picker__select-wrap">
      <span class="shell-mode-picker__display" aria-hidden="true">
        <span class="shell-mode-picker__value">{{ currentLabel }}</span>
        <AppIcon name="chevronDown" class="shell-mode-picker__chevron" />
      </span>
      <select
        class="shell-mode-picker__native ft-select-custom"
        :value="shellPreference"
        aria-label="界面模式"
        data-testid="shell-mode-select"
        @change="setShellPreference($event.target.value)"
      >
        <option v-for="item in OPTIONS" :key="item.value" :value="item.value">
          {{ item.label }}
        </option>
      </select>
    </span>
  </label>
</template>

<style scoped>
.shell-mode-picker {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 10px 0;
  border-top: 1px solid var(--ft-border-subtle);
}

.shell-mode-picker__select-wrap {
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

.shell-mode-picker__select-wrap:focus-within {
  outline: 2px dashed var(--ft-color-primary);
  outline-offset: 2px;
}

.shell-mode-picker__display {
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

.shell-mode-picker__value {
  white-space: nowrap;
}

.shell-mode-picker__chevron {
  width: 16px;
  height: 16px;
  color: var(--ft-color-text-muted);
  flex: none;
}

.shell-mode-picker__native {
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
