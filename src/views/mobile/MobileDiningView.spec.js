import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { useAuthStore } from '@/store/useAuthStore.js';
import MobileDiningView from './MobileDiningView.vue';

const canteenApi = vi.hoisted(() => ({
  fetchCanteens: vi.fn(),
}));
const recApi = vi.hoisted(() => ({
  fetchDailyRecommendations: vi.fn(),
}));

vi.mock('@/api/canteen.api.js', () => canteenApi);
vi.mock('@/api/recommendation.api.js', () => recApi);

function createTestRouter() {
  const stub = { template: '<div />' };
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/canteens', name: 'canteenList', component: stub },
      { path: '/canteens/:canteenId', name: 'canteenDetail', component: stub },
      {
        path: '/canteens/:canteenId/stalls/:stallId',
        name: 'stallDetail',
        component: stub,
      },
      { path: '/canteens/search', name: 'dishSearch', component: stub },
      { path: '/canteens/map', name: 'campusMap', component: stub },
      { path: '/recommend', name: 'smartRecommend', component: stub },
      { path: '/quick-review', name: 'quickReview', component: stub },
    ],
  });
}

describe('MobileDiningView 1:1 Android 食堂发现页', () => {
  let wrapper;

  beforeEach(() => {
    sessionStorage.clear();
    setActivePinia(createPinia());
    vi.resetAllMocks();
    useAuthStore().setSession({
      user: { id: 'u1', role: 'user', displayName: '小饭' },
    });
    canteenApi.fetchCanteens.mockResolvedValue([
      {
        id: 'h1',
        name: '明湖餐厅2楼',
        stallCount: 11,
        averageScore: 4.6,
        coverImageUrl: '/api/v1/media/h1',
      },
      {
        id: 'h2',
        name: '东区学生餐厅',
        stallCount: 12,
        averageScore: 4.4,
        coverImageUrl: '/api/v1/media/h2',
      },
    ]);
    recApi.fetchDailyRecommendations.mockResolvedValue([
      {
        id: 's1',
        name: '炙知府｜炙烤五花肉',
        canteenName: '明湖餐厅2楼',
        rating: 4.8,
        reviewCount: 12,
        coverImageUrl: '/api/v1/media/s1',
        route: {
          name: 'stallDetail',
          params: { canteenId: 'h1', stallId: 's1' },
        },
      },
    ]);
  });

  afterEach(() => {
    wrapper?.unmount();
    vi.restoreAllMocks();
  });

  it('展示搜索栏、地图、精准选餐横幅、今日推荐横滑卡与双列食堂网格，并支持主校区/东区筛选', async () => {
    const router = createTestRouter();
    await router.push('/canteens');
    await router.isReady();

    wrapper = mount(MobileDiningView, {
      global: { plugins: [router] },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="mobile-dining-search"]').exists()).toBe(
      true,
    );
    expect(wrapper.find('[data-testid="mobile-dining-map"]').exists()).toBe(
      true,
    );
    expect(wrapper.find('[data-testid="mobile-dining-smart"]').exists()).toBe(
      true,
    );
    expect(
      wrapper.find('[data-testid="mobile-quick-review-fab"]').exists(),
    ).toBe(true);
    expect(wrapper.text()).toContain('今日推荐');
    expect(wrapper.text()).toContain('炙知府｜炙烤五花肉');
    expect(wrapper.text()).toContain('全部食堂 (2)');
    expect(
      wrapper.find('[data-testid="mobile-hall-card-h1"]').text(),
    ).toContain('明湖 · 2层 · 11个档口');
    expect(
      wrapper.find('[data-testid="mobile-hall-card-h2"]').text(),
    ).toContain('东区 · 12个档口');

    const tabs = wrapper.findAll('[role="tab"]');
    await tabs.find((b) => b.text() === '东区').trigger('click');
    expect(wrapper.text()).toContain('全部食堂 (1)');
    expect(wrapper.find('[data-testid="mobile-hall-card-h2"]').exists()).toBe(
      true,
    );
    expect(wrapper.find('[data-testid="mobile-hall-card-h1"]').exists()).toBe(
      false,
    );
  });
});
