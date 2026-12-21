import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import CommunityPostPoll from './CommunityPostPoll.vue';

const voteCommunityPoll = vi.fn();

vi.mock('@/api/community.api.js', () => ({
  voteCommunityPoll: (...args) => voteCommunityPoll(...args),
}));

vi.mock('element-plus', () => ({
  ElMessage: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe('CommunityPostPoll', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const unvotedPoll = () => ({
    id: 'poll-1',
    question: '今天中午去哪吃？',
    totalVotes: 3,
    resultsVisible: false,
    myOptionId: null,
    options: [
      {
        id: 'opt-1',
        label: '学一瓦罐汤',
        sortOrder: 0,
        voteCount: null,
        percentage: null,
      },
      {
        id: 'opt-2',
        label: '留园麻辣烫',
        sortOrder: 1,
        voteCount: null,
        percentage: null,
      },
    ],
  });

  it('未投票前仅展示选项与参与人数，不暴露分项票数和比例', () => {
    const wrapper = mount(CommunityPostPoll, {
      props: {
        postId: 'post-1',
        poll: unvotedPoll(),
        postStatus: 'approved',
      },
    });

    expect(wrapper.text()).toContain('今天中午去哪吃？');
    expect(wrapper.text()).toContain('已有 3 人参与，投票后查看结果');
    expect(wrapper.text()).toContain('学一瓦罐汤');
    expect(wrapper.text()).toContain('留园麻辣烫');
    expect(wrapper.findAll('.community-poll__stats')).toHaveLength(0);
    expect(
      wrapper.find('.community-poll__submit').attributes('disabled'),
    ).toBeDefined();
  });

  it('选择选项并确认投票后调用接口并发出 voted 事件', async () => {
    const votedResult = {
      id: 'poll-1',
      question: '今天中午去哪吃？',
      totalVotes: 4,
      resultsVisible: true,
      myOptionId: 'opt-2',
      options: [
        {
          id: 'opt-1',
          label: '学一瓦罐汤',
          sortOrder: 0,
          voteCount: 1,
          percentage: 25.0,
        },
        {
          id: 'opt-2',
          label: '留园麻辣烫',
          sortOrder: 1,
          voteCount: 3,
          percentage: 75.0,
        },
      ],
    };
    voteCommunityPoll.mockResolvedValue(votedResult);

    const wrapper = mount(CommunityPostPoll, {
      props: {
        postId: 'post-1',
        poll: unvotedPoll(),
        postStatus: 'approved',
      },
    });

    const choices = wrapper.findAll('.community-poll__choice');
    await choices[1].trigger('click');
    await wrapper.find('.community-poll__submit').trigger('click');
    await flushPromises();

    expect(voteCommunityPoll).toHaveBeenCalledWith('post-1', 'opt-2');
    expect(wrapper.emitted('voted')).toEqual([[votedResult]]);

    await wrapper.setProps({ poll: votedResult });
    expect(wrapper.text()).toContain('共 4 票 · 已投票不可修改');
    expect(wrapper.text()).toContain('1 票 · 25%');
    expect(wrapper.text()).toContain('3 票 · 75%');
    expect(wrapper.find('.community-poll__mine').text()).toBe('已选');
    expect(wrapper.find('.community-poll__submit').exists()).toBe(false);
  });

  it('待审核或只读模式下仅预览选项且不可提交投票', () => {
    const wrapper = mount(CommunityPostPoll, {
      props: {
        postId: 'post-2',
        poll: unvotedPoll(),
        postStatus: 'pending',
      },
    });

    expect(wrapper.text()).toContain('审核通过后开放投票');
    expect(wrapper.findAll('.community-poll__preview-item')).toHaveLength(2);
    expect(wrapper.find('.community-poll__submit').exists()).toBe(false);
  });
});
