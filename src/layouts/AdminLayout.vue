<script setup>
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from '@/store/useAuthStore.js';
import DefaultLayout from './DefaultLayout.vue';
import MobileAppLayout from './MobileAppLayout.vue';
import { useAppShell } from '@/composables/useAppShell.js';

const route = useRoute();
const auth = useAuthStore();
const { isMobileApp } = useAppShell();

const navigationOpen = ref(false);
const links = computed(() => [
  { name: 'adminAudit', label: '内容审核' },
  { name: 'adminManage', label: '内容管理' },
  ...(auth.can('correction.review')
    ? [{ name: 'adminCorrections', label: '纠错审核' }]
    : []),
  ...(auth.can('appeal.review')
    ? [{ name: 'adminAppeals', label: '申诉复核' }]
    : []),
  { name: 'managedReviews', label: '评论管理' },
  { name: 'moderationLogs', label: '审核日志' },
  ...(auth.isSuperadmin
    ? [
        { name: 'adminNotices', label: '公告管理' },
        { name: 'adminReports', label: '举报处理' },
        { name: 'adminFeedback', label: '建议与反馈' },
        { name: 'superadminAnalytics', label: '数据分析' },
        { name: 'superadminUsers', label: '用户管理' },
      ]
    : []),
]);
</script>

<template>
  <component
    :is="isMobileApp ? MobileAppLayout : DefaultLayout"
    :compact="!isMobileApp"
  >
    <div class="admin-layout" :class="{ 'is-mobile-app': isMobileApp }">
      <header v-if="!isMobileApp" class="admin-layout__header">
        <div class="admin-layout__title">
          <span class="stamp">管理工作台</span>
          <h1>管理中心</h1>
        </div>
        <p>当前账号：{{ auth.displayName }}</p>
      </header>
      <button
        class="admin-layout__toggle"
        type="button"
        :aria-expanded="navigationOpen"
        aria-controls="admin-navigation"
        @click="navigationOpen = !navigationOpen"
      >
        {{
          links.find((link) => link.name === route.name)?.label || '管理导航'
        }}
        · {{ navigationOpen ? '收起目录' : '切换任务' }}
      </button>
      <nav
        id="admin-navigation"
        class="admin-layout__nav"
        :class="{ 'is-open': navigationOpen }"
        aria-label="管理导航"
      >
        <RouterLink
          v-for="link in links"
          :key="link.name"
          :to="{ name: link.name }"
          :aria-current="route.name === link.name ? 'page' : undefined"
          @click="navigationOpen = false"
        >
          {{ link.label }}
        </RouterLink>
      </nav>
      <slot />
    </div>
  </component>
</template>

<style scoped lang="scss">
.admin-layout__toggle {
  display: none;
}
.admin-layout {
  padding: var(--ft-space-2);

  &__title {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
  }

  &__header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--ft-space-1);

    h1 {
      margin: 0;
      font-size: 24px;
      font-family: var(--ft-font-family-title);
    }

    p {
      margin: 0;
      color: var(--ft-color-text-muted);
      font-size: var(--ft-font-size-sm);
    }
  }

  &__nav {
    display: flex;
    flex-wrap: wrap;
    gap: var(--ft-space-1);
    margin: 12px 0 16px;
    border-bottom: 2px solid var(--ft-color-text);
    overflow-x: auto;

    a {
      min-height: 38px;
      padding: 7px 10px;
      font-size: var(--ft-font-size-sm);
      color: var(--ft-color-text);
      font-weight: 700;
      text-decoration: none;
    }

    a[aria-current='page'] {
      background: var(--ft-color-text);
      color: var(--zine-paper-card);
      box-shadow: 2px 2px 0 var(--ft-color-primary);
    }
  }
}

.admin-layout :deep(.section-title) {
  margin: 0;
  font-size: 24px;
  line-height: 1.4;
}

@media (pointer: coarse), (max-width: 768px) {
  .admin-layout__nav a {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
  }
}

.admin-layout.is-mobile-app {
  padding: 12px 14px 20px;
}

.admin-layout.is-mobile-app .admin-layout__toggle {
  display: block;
  min-height: 44px;
  width: 100%;
  text-align: left;
  padding: 10px 12px;
  margin: 0 0 12px;
  border-radius: 12px;
  background: var(--zine-paper-card-alt);
  border: 1px solid var(--ft-border-subtle);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
  color: var(--ft-color-text);
  cursor: pointer;
}

.admin-layout.is-mobile-app .admin-layout__nav {
  display: none;
}

.admin-layout.is-mobile-app .admin-layout__nav.is-open {
  display: flex;
}

@media (max-width: 768px) {
  .admin-layout__toggle {
    display: block;
    min-height: 44px;
    width: 100%;
    text-align: left;
    padding: 10px 12px;
    margin: 12px 0;
    background: var(--ft-color-bg-soft);
    border: 1px solid var(--ft-color-border);
    font: inherit;
    color: var(--ft-color-text);
  }
  .admin-layout__nav {
    display: none;
  }
  .admin-layout__nav.is-open {
    display: flex;
  }

  .admin-layout {
    padding: var(--zine-page-padding-mobile);
  }
}
</style>
