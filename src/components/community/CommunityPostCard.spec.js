import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { routerKey } from 'vue-router';
import CommunityPostCard from './CommunityPostCard.vue';

describe('CommunityPostCard', () => {
  it('点击 @作者 跳转到作者主页且不误触卡片进详情，点击其他区域正常进详情', async () => {
    const push = vi.fn();
    const post = {
      id: 'post-1',
      userId: 'user-42',
      title: '早餐包子',
      content: '热乎乎',
      images: [],
      author: { id: 'user-42', name: '芥菜包子', avatar: '' },
      likeCount: 3,
    };
    const wrapper = mount(CommunityPostCard, {
      props: { post },
      global: { provide: { [routerKey]: { push } } },
    });

    await wrapper
      .find('.community-post-card__author-name--link')
      .trigger('click');
    expect(wrapper.emitted('author')).toEqual([[post]]);
    expect(push).toHaveBeenCalledWith({
      name: 'communityAuthor',
      params: { userId: 'user-42' },
    });
    expect(wrapper.emitted('click')).toBeUndefined();

    await wrapper.find('.community-post-card__title').trigger('click');
    expect(wrapper.emitted('click')).toEqual([[post]]);
  });
});
