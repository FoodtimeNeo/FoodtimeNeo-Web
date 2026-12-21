import { expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { routerKey } from 'vue-router';
import CommunityPins from './CommunityPins.vue';
it('置顶列表使用独立标题行，按服务器顺序进入原帖', async () => {
  const items = [
    { id: 'b', title: '校园食记乙', userDisplayName: '同学乙' },
    { id: 'a', title: '校园食记甲', userDisplayName: '同学甲' },
  ];
  const view = mount(CommunityPins, { props: { items } });
  expect(view.findAll('button').map((node) => node.text())).toEqual([
    '置顶校园食记乙@同学乙',
    '置顶校园食记甲@同学甲',
  ]);
  expect(view.find('img').exists()).toBe(false);
  await view.findAll('button')[1].trigger('click');
  expect(view.emitted('open')[0]).toEqual([items[1]]);
});
it('点击置顶条目中的 @作者 进入作者主页而非原帖详情', async () => {
  const push = vi.fn();
  const items = [
    {
      id: 'pin-1',
      userId: 'user-99',
      title: '好好吃饭',
      userDisplayName: '六级选手',
    },
  ];
  const view = mount(CommunityPins, {
    props: { items },
    global: { provide: { [routerKey]: { push } } },
  });
  await view.find('.community-pins__author').trigger('click');
  expect(view.emitted('author')).toEqual([[items[0]]]);
  expect(push).toHaveBeenCalledWith({
    name: 'communityAuthor',
    params: { userId: 'user-99' },
  });
  expect(view.emitted('open')).toBeUndefined();
});
it('没有置顶内容时不留下空白分区', () => {
  expect(mount(CommunityPins).find('section').exists()).toBe(false);
});
