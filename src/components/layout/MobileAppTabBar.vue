<script setup>
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '@/store/useAuthStore.js';
import { useInboxStore } from '@/store/useInboxStore.js';
import {
  getMobileTabItems,
  resolveMobileActiveTab,
} from '@/components/layout/mobileNavigation.js';
import AppIcon from '@/components/base/AppIcon.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const inbox = useInboxStore();

const items = computed(() => getMobileTabItems(auth.isAdmin));
const activeTab = computed(() => resolveMobileActiveTab(route));

function handleTabClick(item) {
  if (typeof window === 'undefined' || activeTab.value !== item.name) return;
  const reduced = window.matchMedia?.(
    '(prefers-reduced-motion: reduce)',
  ).matches;
  window.scrollTo?.({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
}
</script>

<template>
  <nav
    class="mobile-app-tabbar"
    aria-label="底部导航"
    data-testid="mobile-app-tabbar"
  >
    <RouterLink
      v-for="item in items.filter((entry) => router.hasRoute(entry.name))"
      :key="item.name"
      class="mobile-app-tabbar__item"
      :class="{ 'is-active': activeTab === item.name }"
      :to="activeTab === item.name ? route.fullPath : { name: item.name }"
      :aria-current="activeTab === item.name ? 'page' : undefined"
      @click="handleTabClick(item)"
    >
      <span class="mobile-app-tabbar__icon" aria-hidden="true">
        <AppIcon :name="item.iconName" />
        <span
          v-if="
            item.name === 'profile' && auth.isAuthenticated && inbox.hasUnread
          "
          class="mobile-app-tabbar__dot"
        />
      </span>
      <span class="mobile-app-tabbar__label">{{ item.label }}</span>
    </RouterLink>
  </nav>
</template>

<style scoped>
.mobile-app-tabbar {
  position: fixed;
  z-index: 40;
  right: 0;
  bottom: 0;
  left: 0;
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  min-height: calc(60px + var(--app-mobile-safe-bottom));
  padding: 5px max(10px, var(--app-mobile-safe-right))
    calc(5px + var(--app-mobile-safe-bottom))
    max(10px, var(--app-mobile-safe-left));
  border-top: 1px solid var(--ft-border-subtle);
  background: rgb(var(--ft-overlay-paper-rgb) / 95%);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  box-shadow: 0 -2px 14px rgb(58 36 24 / 6%);
  user-select: none;
  -webkit-touch-callout: none;
}

.mobile-app-tabbar__item {
  display: flex;
  min-width: 0;
  min-height: 48px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  color: var(--ft-color-text-muted);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.2;
  text-align: center;
  transition: color var(--ft-transition-fast);
}

.mobile-app-tabbar__item.is-active {
  color: var(--ft-color-primary);
  font-weight: 800;
}

.mobile-app-tabbar__icon {
  position: relative;
  display: grid;
  place-items: center;
  width: 48px;
  height: 28px;
  border-radius: 999px;
  transition:
    background var(--ft-transition-fast),
    color var(--ft-transition-fast);
}

.mobile-app-tabbar__item.is-active .mobile-app-tabbar__icon {
  background: var(--zine-stamp-red-soft);
  color: var(--ft-color-primary);
}

.mobile-app-tabbar__icon :deep(svg) {
  width: 21px;
  height: 21px;
}

.mobile-app-tabbar__item.is-active .mobile-app-tabbar__icon :deep(svg) {
  stroke-width: 2.15;
}

.mobile-app-tabbar__dot {
  position: absolute;
  top: 4px;
  right: 11px;
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: var(--ft-color-primary);
}

.mobile-app-tabbar__label {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
