import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { useAuthStore } from '@/store/useAuthStore.js';
import { useInboxStore } from '@/store/useInboxStore.js';
import {
  resetAppShellForTests,
  useMobileTitle,
} from '@/composables/useAppShell.js';
import MobileAppLayout from './MobileAppLayout.vue';

function createTestRouter() {
  const component = { template: '<div class="stub-page" />' };
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component, meta: { title: '首页' } },
      {
        path: '/canteens',
        name: 'canteenList',
        component,
        meta: { title: '食堂' },
      },
      {
        path: '/canteens/:canteenId',
        name: 'canteenDetail',
        component,
        meta: { title: '食堂详情', nav: 'canteenList' },
      },
      {
        path: '/canteens/search',
        name: 'dishSearch',
        component,
        meta: { title: '搜索', nav: 'canteenList' },
      },
      {
        path: '/community',
        name: 'community',
        component,
        meta: { title: '社区', nav: 'community' },
      },
      {
        path: '/profile',
        name: 'profile',
        component,
        meta: { title: '我的', nav: 'profile' },
      },
      {
        path: '/inbox',
        name: 'inboxView',
        component,
        meta: { title: '消息信箱', nav: 'profile' },
      },
      {
        path: '/admin/audit',
        name: 'adminAudit',
        component,
        meta: { title: '内容审核', requiresAdmin: true },
      },
    ],
  });
}

describe('MobileAppLayout 1:1 Android 移动 App 外壳', () => {
  let wrapper;

  beforeEach(() => {
    setActivePinia(createPinia());
    resetAppShellForTests();
    useAuthStore().setSession({
      user: { id: 'u1', role: 'user', displayName: '小饭' },
    });
  });

  afterEach(() => {
    wrapper?.unmount();
    vi.restoreAllMocks();
    resetAppShellForTests();
  });

  it('普通用户在一级页显示 3 栏底栏（食堂/社区/我的）与品牌顶栏；进入二级页自动隐藏底栏并显示返回标题栏', async () => {
    const router = createTestRouter();
    await router.push('/canteens');
    await router.isReady();
    useInboxStore().setUnreadCount(3);

    wrapper = mount(MobileAppLayout, {
      global: { plugins: [router] },
      slots: { default: '<p>页面内容</p>' },
    });

    const tabs = wrapper.findAll('[data-testid="mobile-app-tabbar"] a');
    expect(tabs.map((t) => t.text())).toEqual(['食堂', '社区', '我的']);
    expect(wrapper.find('[data-testid="mobile-app-back"]').exists()).toBe(
      false,
    );
    expect(wrapper.find('[data-testid="mobile-app-inbox"]').text()).toContain(
      '3',
    );

    await router.push('/canteens/h1');
    await flushPromises();
    useMobileTitle().setMobileTitle('/canteens/h1', '明湖餐厅2楼');
    await flushPromises();

    expect(wrapper.find('[data-testid="mobile-app-tabbar"]').exists()).toBe(
      false,
    );
    expect(wrapper.find('[data-testid="mobile-app-back"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="mobile-app-title"]').text()).toBe(
      '明湖餐厅2楼',
    );
  });

  it('管理员在一级页显示 4 栏底栏（食堂/社区/管理/我的）', async () => {
    useAuthStore().setSession({
      user: { id: 'a1', role: 'admin', displayName: '管理员' },
    });
    const router = createTestRouter();
    await router.push('/');
    await router.isReady();

    wrapper = mount(MobileAppLayout, {
      global: { plugins: [router] },
    });

    const tabs = wrapper.findAll('[data-testid="mobile-app-tabbar"] a');
    expect(tabs.map((t) => t.text())).toEqual(['食堂', '社区', '管理', '我的']);
  });

  it('搜索页隐藏通用顶栏与底栏以保留专属搜索栏', async () => {
    const router = createTestRouter();
    await router.push('/canteens/search');
    await router.isReady();

    wrapper = mount(MobileAppLayout, {
      global: { plugins: [router] },
    });

    expect(wrapper.find('.mobile-app-topbar').exists()).toBe(false);
    expect(wrapper.find('[data-testid="mobile-app-tabbar"]').exists()).toBe(
      false,
    );
  });
});
