<script setup>
import { useAppShell } from '@/composables/useAppShell.js';
import AppIcon from '@/components/base/AppIcon.vue';

/**
 * 个人中心子页面统一的返回入口。
 * 移动 App 壳下由顶部原生导航栏统一承担返回功能，因此隐藏页面内重复返回胶囊。
 */
defineProps({
  to: { type: [String, Object], default: 'profile' },
});
const { isMobileApp } = useAppShell();
</script>

<template>
  <RouterLink
    v-if="!isMobileApp"
    class="back-link"
    :to="typeof to === 'string' ? { name: to } : to"
  >
    <AppIcon name="arrowLeft" class="back-link__arrow" />
    <span>返回我的</span>
  </RouterLink>
</template>

<style scoped>
.back-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 40px;
  margin-bottom: var(--ft-space-2);
  padding: 0 16px;
  border: 1px solid var(--ft-color-text);
  border-radius: 999px;
  background: var(--ft-color-surface);
  color: var(--ft-color-text);
  font-weight: 700;
  line-height: 1.2;
  text-decoration: none;
}

.back-link:hover,
.back-link:focus-visible {
  border-color: var(--zine-stamp-red);
  color: var(--zine-stamp-red);
}

.back-link__arrow {
  width: 16px;
  height: 16px;
}
</style>
