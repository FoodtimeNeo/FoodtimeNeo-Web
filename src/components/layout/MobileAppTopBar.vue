<script setup>
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '@/store/useAuthStore.js';
import { useInboxStore } from '@/store/useInboxStore.js';
import { useMobileTitle } from '@/composables/useAppShell.js';
import {
  MOBILE_ROOT_TABS,
  resolveMobileActiveTab,
} from '@/components/layout/mobileNavigation.js';
import AppIcon from '@/components/base/AppIcon.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const inbox = useInboxStore();
const { mobileTitleState } = useMobileTitle();

const isRootTab = computed(() =>
  MOBILE_ROOT_TABS.has(String(route.name || '')),
);

const rootTitle = computed(() => {
  const name = String(route.name || '');
  if (name === 'community') return '社区';
  if (name === 'profile') return '我的';
  if (name === 'adminAudit') return '管理';
  return '北交干饭吧';
});

const displayTitle = computed(() => {
  if (isRootTab.value) return rootTitle.value;
  if (
    mobileTitleState.value.path &&
    mobileTitleState.value.path === route.path &&
    mobileTitleState.value.title
  ) {
    return mobileTitleState.value.title;
  }
  return String(route.meta?.title || '北交干饭吧');
});

const showSearchShortcut = computed(() =>
  ['canteenDetail', 'stallDetail'].includes(String(route.name || '')),
);

function goBack() {
  if (typeof window !== 'undefined' && window.history.state?.back) {
    router.back();
    return;
  }
  const name = String(route.name || '');
  if (
    (name === 'dishDetail' || name === 'stallDetail') &&
    route.params?.canteenId &&
    router.hasRoute('canteenDetail')
  ) {
    router.push({
      name: 'canteenDetail',
      params: { canteenId: route.params.canteenId },
    });
    return;
  }
  const tab = resolveMobileActiveTab(route);
  const target = tab && router.hasRoute(tab) ? tab : 'canteenList';
  router.push({ name: target });
}
</script>

<template>
  <header class="mobile-app-topbar" :class="{ 'is-root': isRootTab }">
    <div class="mobile-app-topbar__inner">
      <div class="mobile-app-topbar__start">
        <button
          v-if="!isRootTab"
          type="button"
          class="mobile-app-topbar__icon-btn"
          aria-label="返回上一页"
          data-testid="mobile-app-back"
          @click="goBack"
        >
          <AppIcon name="chevronLeft" />
        </button>
        <h1 v-if="isRootTab" class="mobile-app-topbar__brand">
          {{ displayTitle }}
        </h1>
      </div>

      <span
        v-if="!isRootTab"
        class="mobile-app-topbar__title"
        data-testid="mobile-app-title"
        >{{ displayTitle }}</span
      >

      <div class="mobile-app-topbar__end">
        <RouterLink
          v-if="showSearchShortcut"
          class="mobile-app-topbar__icon-btn"
          :to="{ name: 'dishSearch' }"
          aria-label="搜索菜品与档口"
        >
          <AppIcon name="search" />
        </RouterLink>
        <RouterLink
          v-else-if="isRootTab && auth.isAuthenticated"
          class="mobile-app-topbar__icon-btn mobile-app-topbar__inbox"
          :to="{ name: 'inboxView' }"
          aria-label="消息信箱"
          data-testid="mobile-app-inbox"
        >
          <AppIcon name="inbox" />
          <span
            v-if="inbox.hasUnread"
            class="mobile-app-topbar__badge"
            role="status"
            :aria-label="`有 ${inbox.unreadCount} 条未读`"
            >{{ inbox.unreadCount > 99 ? '99+' : inbox.unreadCount }}</span
          >
        </RouterLink>
      </div>
    </div>
  </header>
</template>

<style scoped>
.mobile-app-topbar {
  position: sticky;
  top: 0;
  z-index: 40;
  padding-top: var(--app-mobile-safe-top);
  padding-left: var(--app-mobile-safe-left);
  padding-right: var(--app-mobile-safe-right);
  border-bottom: 1px solid var(--ft-border-subtle);
  background: rgb(var(--ft-overlay-paper-rgb) / 94%);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
}

.mobile-app-topbar__inner {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr) 52px;
  align-items: center;
  min-height: 50px;
  padding: 0 6px;
}

.mobile-app-topbar.is-root .mobile-app-topbar__inner {
  grid-template-columns: minmax(0, 1fr) auto;
  padding: 0 8px 0 16px;
}

.mobile-app-topbar__start,
.mobile-app-topbar__end {
  display: flex;
  align-items: center;
}

.mobile-app-topbar__end {
  justify-content: flex-end;
}

.mobile-app-topbar__brand {
  margin: 0;
  font-family: var(--ft-font-family-title);
  font-size: 20px;
  font-weight: 900;
  letter-spacing: 0.02em;
  color: var(--ft-color-text);
  line-height: 1.2;
}

.mobile-app-topbar__title {
  text-align: center;
  font-family: var(--ft-font-family-title);
  font-size: 16px;
  font-weight: 800;
  color: var(--ft-color-text);
  line-height: 1.25;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mobile-app-topbar__icon-btn {
  position: relative;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: var(--ft-color-text);
  cursor: pointer;
  transition: background var(--ft-transition-fast);
}

.mobile-app-topbar__icon-btn:active {
  background: var(--zine-stamp-red-soft);
}

.mobile-app-topbar__icon-btn :deep(svg) {
  width: 22px;
  height: 22px;
}

.mobile-app-topbar__badge {
  position: absolute;
  top: 5px;
  right: 4px;
  min-width: 17px;
  height: 17px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--ft-color-primary);
  color: #fff;
  font-size: 10px;
  font-weight: 800;
  line-height: 17px;
  text-align: center;
}
</style>
