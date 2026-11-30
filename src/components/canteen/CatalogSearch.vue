<script setup>
import { nextTick, ref, useId } from 'vue';
import AppIcon from '@/components/base/AppIcon.vue';

defineProps({
  modelValue: { type: String, default: '' },
  label: { type: String, required: true },
  placeholder: { type: String, default: '按名称搜索' },
  count: { type: Number, required: true },
  total: { type: Number, required: true },
  unit: { type: String, required: true },
  compact: { type: Boolean, default: false },
});
const emit = defineEmits(['update:modelValue']);
const input = ref(null);
const id = useId();
async function clear() {
  emit('update:modelValue', '');
  await nextTick();
  input.value?.focus();
}
</script>

<template>
  <div class="catalog-search" :class="{ 'is-compact': compact }">
    <label :for="id" :class="{ 'sr-only': compact }">{{ label }}</label>
    <div class="catalog-search__field">
      <AppIcon name="search" class="catalog-search__icon" />
      <input
        :id="id"
        ref="input"
        type="search"
        :value="modelValue"
        :placeholder="placeholder"
        :aria-describedby="`${id}-count`"
        maxlength="100"
        enterkeyhint="search"
        @input="emit('update:modelValue', $event.target.value)"
        @keydown.esc.prevent="clear"
      />
      <button
        v-if="modelValue"
        type="button"
        class="catalog-search__clear"
        aria-label="清除搜索关键词"
        @click="clear"
      >
        清除
      </button>
    </div>
    <p :id="`${id}-count`" role="status" aria-live="polite">
      {{ modelValue.trim() ? `找到 ${count} / ${total}` : `共 ${total}` }}
      {{ unit }}
    </p>
  </div>
</template>

<style scoped lang="scss">
.catalog-search {
  display: grid;
  gap: 8px;
  margin: 16px 0 12px;
  max-width: 640px;

  &.is-compact {
    margin: 0;
    max-width: none;
    gap: 6px;
  }

  label {
    font-weight: 700;
    font-size: 14px;
  }

  &__field {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 42px;
    padding: 0 12px;
    border: 1px solid var(--ft-border-subtle);
    border-radius: 999px;
    background: var(--zine-paper-card-alt);
    transition: border-color var(--ft-transition-fast);

    &:focus-within {
      border-color: var(--ft-color-primary);
    }
  }

  &__icon {
    width: 16px;
    height: 16px;
    color: var(--ft-color-text-muted);
    flex: none;
  }

  input {
    width: 100%;
    min-width: 0;
    min-height: 38px;
    padding: 6px 0;
    border: 0;
    background: transparent;
    color: var(--ft-color-text);
    font: inherit;
    font-size: 14px;
    outline: none;
  }

  &__clear {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 28px;
    padding: 0 10px;
    border: 0;
    border-radius: 999px;
    background: var(--zine-stamp-red-soft);
    color: var(--ft-color-primary);
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
  }

  p {
    margin: 0;
    padding: 0 4px;
    color: var(--ft-color-text-muted);
    font-size: 12px;
  }
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
</style>
