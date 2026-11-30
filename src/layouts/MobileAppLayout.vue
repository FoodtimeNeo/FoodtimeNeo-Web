<script setup>
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import MobileAppTopBar from '@/components/layout/MobileAppTopBar.vue';
import MobileAppTabBar from '@/components/layout/MobileAppTabBar.vue';
import IosInstallBanner from '@/components/common/IosInstallBanner.vue';
import { MOBILE_ROOT_TABS } from '@/components/layout/mobileNavigation.js';

const route = useRoute();

const isRootTab = computed(() =>
  MOBILE_ROOT_TABS.has(String(route.name || '')),
);
const hideTopBar = computed(() =>
  ['dishSearch', 'directChat'].includes(String(route.name || '')),
);
</script>

<template>
  <div
    class="mobile-app-layout"
    :class="{
      'is-root-tab': isRootTab,
      'is-subpage': !isRootTab,
      'is-search': hideTopBar,
    }"
    data-testid="mobile-app-layout"
  >
    <MobileAppTopBar v-if="!hideTopBar" />
    <main id="main-content" class="mobile-app-layout__main">
      <slot />
    </main>
    <IosInstallBanner v-if="isRootTab" />
    <MobileAppTabBar v-if="isRootTab" />
  </div>
</template>

<style scoped>
.mobile-app-layout {
  position: relative;
  min-height: 100vh;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  background: var(--zine-paper-card);
  color: var(--ft-color-text);
  isolation: isolate;
}

.mobile-app-layout.is-root-tab {
  padding-bottom: calc(64px + var(--app-mobile-safe-bottom));
}

.mobile-app-layout.is-subpage {
  padding-bottom: var(--app-mobile-safe-bottom);
}

.mobile-app-layout.is-subpage.is-search {
  padding-bottom: 0;
}

.mobile-app-layout__main {
  flex: 1;
  min-width: 0;
  width: 100%;
}
</style>
