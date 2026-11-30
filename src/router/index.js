import { createRouter, createWebHistory } from 'vue-router';
import { routes } from './routes.js';
import { installGuards } from './guards.js';
import { MOBILE_ROOT_TABS } from '@/components/layout/mobileNavigation.js';

const tabScrollPositions = new Map();

function tabKey(route) {
  const name = String(route?.name || '');
  if (name === 'home' || name === 'canteenList') return 'dining';
  return MOBILE_ROOT_TABS.has(name) ? name : '';
}

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition;
    const fromKey = tabKey(from);
    if (fromKey && typeof window !== 'undefined') {
      tabScrollPositions.set(fromKey, window.scrollY || 0);
    }
    const toKey = tabKey(to);
    if (toKey && tabScrollPositions.has(toKey)) {
      return { top: tabScrollPositions.get(toKey) };
    }
    return { top: 0 };
  },
});

installGuards(router);

export default router;
