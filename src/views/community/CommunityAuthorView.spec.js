import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { ref } from 'vue';
import { useAuthStore } from '@/store/useAuthStore.js';
import CommunityAuthorView from './CommunityAuthorView.vue';

const mockPush = vi.fn();
const routeParams = ref({ userId: 'author-1' });

const mocks = vi.hoisted(() => ({
  fetchCommunityAuthor: vi.fn(),
  fetchAuthorPosts: vi.fn(),
  fetchFollowStatus: vi.fn(),
  followUser: vi.fn(),
  unfollowUser: vi.fn(),
  startConversation: vi.fn(),
  setUserBlock: vi.fn(),
  confirm: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
}));

vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal()),
  useRoute: () => ({ params: routeParams.value }),
  useRouter: () => ({ push: mockPush }),
}));

vi.mock('@/api/community.api.js', () => ({
  fetchCommunityAuthor: (...args) => mocks.fetchCommunityAuthor(...args),
  fetchAuthorPosts: (...args) => mocks.fetchAuthorPosts(...args),
}));

vi.mock('@/api/follow.api.js', () => ({
  fetchFollowStatus: (...args) => mocks.fetchFollowStatus(...args),
  followUser: (...args) => mocks.followUser(...args),
  unfollowUser: (...args) => mocks.unfollowUser(...args),
}));

vi.mock('@/api/directMessage.api.js', () => ({
  startConversation: (...args) => mocks.startConversation(...args),
}));

vi.mock('@/api/safety.api.js', () => ({
  setUserBlock: (...args) => mocks.setUserBlock(...args),
}));

vi.mock('element-plus', async (importOriginal) => ({
  ...(await importOriginal()),
  ElMessage: {
    success: (...args) => mocks.success(...args),
    error: (...args) => mocks.error(...args),
    warning: (...args) => mocks.warning(...args),
  },
  ElMessageBox: {
    confirm: (...args) => mocks.confirm(...args),
  },
}));

function mountView() {
  return mount(CommunityAuthorView, {
    global: {
      stubs: {
        RouterLink: { template: '<a><slot /></a>' },
        ReportButton: true,
      },
    },
  });
}

describe('CommunityAuthorView', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    useAuthStore().user = { id: 'viewer-1', role: 'user' };
    routeParams.value = { userId: 'author-1' };
    vi.clearAllMocks();
  });

  it('展示作者信息、帖子列表并支持关注与私信跳转', async () => {
    mocks.fetchCommunityAuthor.mockResolvedValue({
      id: 'author-1',
      displayName: '干饭同学',
      avatarUrl: '',
      followerCount: 12,
      blockedByMe: false,
    });
    mocks.fetchAuthorPosts.mockResolvedValue({
      items: [
        {
          id: 'post-1',
          userId: 'author-1',
          title: '明湖糖醋里脊',
          content: '今天超好吃',
          images: [],
          author: { id: 'author-1', name: '干饭同学', avatar: '' },
          likeCount: 5,
        },
      ],
      total: 1,
      hasMore: false,
      nextCursor: null,
    });
    mocks.fetchFollowStatus.mockResolvedValue({
      followed: false,
      followerCount: 12,
    });
    mocks.followUser.mockResolvedValue({ followed: true, followerCount: 13 });
    mocks.startConversation.mockResolvedValue({ id: 'conv-99' });

    const wrapper = mountView();
    await flushPromises();

    expect(wrapper.text()).toContain('干饭同学');
    expect(wrapper.text()).toContain('粉丝 12');
    expect(wrapper.text()).toContain('公开食记 · 1');
    expect(wrapper.text()).toContain('明湖糖醋里脊');

    await wrapper.find('.author__btn--follow').trigger('click');
    await flushPromises();
    expect(mocks.followUser).toHaveBeenCalledWith('author-1');
    expect(wrapper.find('.author__btn--follow').text()).toBe('已关注');
    expect(wrapper.text()).toContain('粉丝 13');

    await wrapper.find('.author__btn--chat').trigger('click');
    await flushPromises();
    expect(mocks.startConversation).toHaveBeenCalledWith('author-1');
    expect(mockPush).toHaveBeenCalledWith({
      name: 'directChat',
      params: { conversationId: 'conv-99' },
    });
  });

  it('被对方拉黑时展示该用户拒绝了你的访问并隐藏操作与帖子', async () => {
    const blockedErr = Object.assign(new Error('该用户拒绝了你的访问'), {
      status: 403,
      bizCode: 'AUTHOR_BLOCKED',
    });
    mocks.fetchCommunityAuthor.mockRejectedValue(blockedErr);
    mocks.fetchAuthorPosts.mockRejectedValue(blockedErr);

    const wrapper = mountView();
    await flushPromises();

    expect(wrapper.find('.author__denied').exists()).toBe(true);
    expect(wrapper.text()).toContain('该用户拒绝了你的访问');
    expect(wrapper.find('.author__btn--follow').exists()).toBe(false);
    expect(wrapper.find('.author__btn--chat').exists()).toBe(false);
  });

  it('我主动拉黑对方时展示提示并允许在此取消拉黑', async () => {
    mocks.fetchCommunityAuthor.mockResolvedValue({
      id: 'author-1',
      displayName: '被拉黑用户',
      avatarUrl: '',
      followerCount: 2,
      blockedByMe: true,
    });
    mocks.fetchAuthorPosts.mockResolvedValue({
      items: [],
      total: 0,
      hasMore: false,
    });
    mocks.confirm.mockResolvedValue('confirm');
    mocks.setUserBlock.mockResolvedValue({ blocked: false });

    const wrapper = mountView();
    await flushPromises();

    expect(wrapper.find('.author__self-blocked').exists()).toBe(true);
    expect(wrapper.find('.author__btn--follow').exists()).toBe(false);
    expect(wrapper.find('.author__btn--chat').exists()).toBe(false);

    await wrapper.find('.author__btn--secondary').trigger('click');
    await flushPromises();
    expect(mocks.setUserBlock).toHaveBeenCalledWith('author-1', false);
  });
});
