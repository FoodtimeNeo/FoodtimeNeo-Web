import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { mount, flushPromises, RouterLinkStub } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import ProfileView from './ProfileView.vue';
import { useAuthStore } from '@/store/useAuthStore.js';
import { fetchMyCounts, fetchProfile } from '@/api/auth.api.js';
import { clearUserLocalCaches } from '@/utils/storageCache.js';

vi.mock('@/api/auth.api.js', () => ({
  fetchProfile: vi.fn(),
  fetchMyCounts: vi.fn(),
}));
vi.mock('vue-router', () => ({ useRouter: () => ({ replace: vi.fn() }) }));
let wrapper;
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  setActivePinia(createPinia());
  useAuthStore().setSession({
    user: { id: 'owner', role: 'user', displayName: '小饭' },
  });
  fetchProfile.mockResolvedValue({
    id: 'owner',
    role: 'user',
    displayName: '小饭',
    email: 'example@example.test',
    followingCount: 12,
    followerCount: 8,
  });
  fetchMyCounts.mockResolvedValue({
    followingCount: 12,
    followerCount: 8,
    favoriteDishCount: 15,
    favoritePostCount: 9,
    myPostCount: 6,
    myReviewCount: 4,
    myVenueReviewCount: 3,
    myReplyCount: 2,
    totalUnreadCount: 5,
  });
});
afterEach(async () => {
  wrapper?.unmount();
  await clearUserLocalCaches('owner');
  localStorage.clear();
});
async function render() {
  wrapper = mount(ProfileView, {
    global: {
      stubs: {
        RouterLink: RouterLinkStub,
        MediaImage: true,
        SchoolEmailBinder: true,
        ProfileEditor: true,
      },
    },
  });
  await flushPromises();
}
it('常用入口宫格保留各业务路由，资料与真实统计清晰且没有重复小字', async () => {
  await render();
  expect(wrapper.text()).toContain('小饭');
  expect(wrapper.text()).toContain('12');
  const links = wrapper
    .findAllComponents(RouterLinkStub)
    .map((link) => link.props('to'));
  expect(links).toContainEqual({ name: 'favoriteDishes' });
  expect(links).toContainEqual({
    name: 'community',
    query: { tab: 'favorites' },
  });
  expect(links).toContainEqual({ name: 'myReports' });
  expect(links).toContainEqual({ name: 'accountLifecycle' });
  expect(wrapper.findAll('.profile-page__group')).toHaveLength(4);
  expect(wrapper.text()).not.toContain('收藏的菜品与分组');
  await wrapper.get('button[aria-label="编辑资料"]').trigger('click');
  expect(wrapper.find('profile-editor-stub').exists()).toBe(true);
});
it('管理账号不暴露注销入口，普通用户设置继续保留', async () => {
  useAuthStore().setSession({
    user: { id: 'admin', role: 'superadmin', displayName: '管理' },
  });
  fetchProfile.mockResolvedValue({
    id: 'admin',
    role: 'superadmin',
    displayName: '管理',
    email: 'admin@example.test',
  });
  await render();
  expect(useAuthStore().isAdmin).toBe(true);
  const links = wrapper
    .findAllComponents(RouterLinkStub)
    .map((link) => link.props('to').name);
  expect(links).not.toContain('accountLifecycle');
  expect(links).toContain('changePassword');
});

it('以本地缓存为主复用计数并展示 MB 单位及清理本地缓存按钮', async () => {
  await render();
  expect(fetchMyCounts).toHaveBeenCalledTimes(1);
  expect(wrapper.text()).toContain('15');
  expect(wrapper.get('[data-testid="web-cache-size"]').text()).toContain('MB');

  wrapper.unmount();
  await render();
  expect(fetchMyCounts).toHaveBeenCalledTimes(1);

  await wrapper.get('.profile-page__cache-row').trigger('click');
  await flushPromises();
  expect(wrapper.text()).toContain('本地缓存已清理');
});
