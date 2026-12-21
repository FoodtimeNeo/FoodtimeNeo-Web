import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';

const createCommunityPost = vi.fn();
const uploadImage = vi.fn();
const fetchCanteens = vi.fn();
const fetchStalls = vi.fn();
const fetchStallDishes = vi.fn();

vi.mock('@/api/community.api.js', () => ({
  createCommunityPost: (...args) => createCommunityPost(...args),
}));

vi.mock('@/api/submission.api.js', () => ({
  uploadImage: (...args) => uploadImage(...args),
}));
vi.mock('@/api/canteen.api.js', () => ({
  fetchCanteens: (...args) => fetchCanteens(...args),
  fetchStalls: (...args) => fetchStalls(...args),
  fetchStallDishes: (...args) => fetchStallDishes(...args),
}));

import PostCreateModal from './PostCreateModal.vue';

function mountModal(props = {}) {
  return mount(PostCreateModal, {
    props: {
      modelValue: true,
      ...props,
    },
    global: {
      stubs: {
        ElDialog: {
          template: '<div class="el-dialog-stub"><slot /></div>',
        },
      },
    },
  });
}

describe('PostCreateModal', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    createCommunityPost.mockReset();
    uploadImage.mockReset();
    fetchCanteens.mockReset();
    fetchStalls.mockReset();
    fetchStallDishes.mockReset();
  });

  it('不存在链接输入框和快捷预设配图，展示手账真实图片上传区', () => {
    const wrapper = mountModal();
    // 确保已彻底删除链接输入与快捷预设
    expect(wrapper.text()).not.toContain('粘贴图片 HTTPS 链接');
    expect(wrapper.text()).not.toContain('快捷选用手账美食配图');
    // 包含真实实拍上传提示
    expect(wrapper.text()).toContain('点击或拖拽上传实拍照片');
  });

  it('支持接收 initialData 预填数据', () => {
    const wrapper = mountModal({
      initialData: {
        title: '学一瓦罐汤',
        content: '排骨软烂入味',
        images: ['https://example.com/soup.jpg'],
      },
    });

    const titleInput = wrapper.find('#post-title');
    expect(titleInput.element.value).toBe('学一瓦罐汤');

    const textarea = wrapper.find('#post-content');
    expect(textarea.element.value).toBe('排骨软烂入味');

    // 预览图列表中展示预填图片
    const imgs = wrapper.findAll('.photo-card img');
    expect(imgs.length).toBe(1);
    expect(imgs[0].attributes('src')).toBe('https://example.com/soup.jpg');
  });

  it('选择关联菜品后，提交图片和所选菜品 ID', async () => {
    uploadImage.mockResolvedValue({ imageUrl: '/api/v1/media/img-real-1' });
    createCommunityPost.mockResolvedValue({
      id: 'post-new-1',
      title: '自制三明治',
      status: 'pending',
    });

    const wrapper = mountModal();
    fetchCanteens.mockResolvedValue([
      { id: 'hall-1', name: '学苑食堂' },
      { id: 'hall-2', name: '学一食堂' },
    ]);
    fetchStalls.mockResolvedValue([
      { id: 'stall-1', name: '一号档口' },
      { id: 'stall-2', name: '二号档口' },
    ]);
    fetchStallDishes.mockResolvedValue([
      { id: 'dish-1', name: '三明治' },
      { id: 'dish-2', name: '鸡腿饭' },
    ]);
    const button = (label) =>
      wrapper.findAll('button').find((item) => item.text() === label);
    const level = (name) =>
      wrapper
        .findAll('.dish-picker__trigger')
        .find((item) => item.text().startsWith(name));
    expect(level('档口').element.disabled).toBe(true);
    expect(level('菜品').element.disabled).toBe(true);
    await level('食堂').trigger('click');
    await flushPromises();
    const filter = () => wrapper.get('#post-dish-keyword');
    expect(button('学苑食堂')).toBeTruthy();
    expect(button('学一食堂')).toBeTruthy();
    await filter().setValue('学苑');
    expect(button('学一食堂')).toBeUndefined();
    await button('学苑食堂').trigger('click');
    expect(wrapper.find('#post-dish-keyword').exists()).toBe(false);
    await level('档口').trigger('click');
    await flushPromises();
    expect(filter().element.value).toBe('');
    expect(button('一号档口')).toBeTruthy();
    await filter().setValue('二号');
    expect(button('一号档口')).toBeUndefined();
    await button('二号档口').trigger('click');
    await level('菜品').trigger('click');
    await flushPromises();
    expect(filter().element.value).toBe('');
    expect(button('三明治')).toBeTruthy();
    await filter().setValue('鸡腿');
    expect(button('三明治')).toBeUndefined();
    await filter().setValue('');
    await button('三明治').trigger('click');
    expect(fetchCanteens).toHaveBeenCalledTimes(1);
    expect(fetchStalls).toHaveBeenCalledExactlyOnceWith(
      'hall-1',
      expect.any(Object),
    );
    expect(fetchStallDishes).toHaveBeenCalledExactlyOnceWith(
      'stall-2',
      expect.any(Object),
    );
    expect(level('食堂').text()).toContain('学苑食堂');
    expect(level('档口').text()).toContain('二号档口');
    expect(level('菜品').text()).toContain('三明治');

    await wrapper.find('#post-title').setValue('自制三明治');
    await wrapper.find('#post-content').setValue('全麦面包配煎蛋，美味健康！');

    // 模拟文件选择
    const fileInput = wrapper.find('input[type="file"]');
    const dummyFile = new File(['dummy content'], 'food.jpg', {
      type: 'image/jpeg',
    });

    Object.defineProperty(fileInput.element, 'files', {
      value: [dummyFile],
      writable: true,
    });
    await fileInput.trigger('change');

    // 列表中展示了该图片卡片
    expect(wrapper.findAll('.photo-card').length).toBe(1);

    // 提交表单
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    // 验证调用了 uploadImage 和 createCommunityPost
    expect(uploadImage).toHaveBeenCalledWith(dummyFile);
    expect(createCommunityPost).toHaveBeenCalledWith({
      clientRequestId: expect.any(String),
      title: '自制三明治',
      content: '全麦面包配煎蛋，美味健康！',
      images: ['/api/v1/media/img-real-1'],
      dishId: 'dish-1',
    });

    // 发射了 created 事件
    expect(wrapper.emitted('created')).toBeTruthy();
  });

  it('上传失败保留草稿且不会提交本地预览', async () => {
    uploadImage.mockRejectedValue(new Error('上传失败'));
    const wrapper = mountModal();
    await wrapper.find('#post-title').setValue('标题');
    await wrapper.find('#post-content').setValue('正文');
    const input = wrapper.find('input[type="file"]');
    Object.defineProperty(input.element, 'files', {
      value: [new File(['x'], 'photo.png', { type: 'image/png' })],
    });
    await input.trigger('change');
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(createCommunityPost).not.toHaveBeenCalled();
    expect(wrapper.find('#post-content').element.value).toBe('正文');
    expect(wrapper.emitted('created')).toBeUndefined();
  });

  it('支持删除已选图片', async () => {
    const wrapper = mountModal({
      initialData: {
        images: ['https://example.com/1.jpg', 'https://example.com/2.jpg'],
      },
    });

    expect(wrapper.findAll('.photo-card').length).toBe(2);

    // 点击删除第一张
    const removeBtn = wrapper.find('.photo-card__remove-btn');
    await removeBtn.trigger('click');

    expect(wrapper.findAll('.photo-card').length).toBe(1);
  });

  it('点击投票展开创建面板，完成投票后可无图发布帖子', async () => {
    const wrapper = mountModal();

    await wrapper.find('.composer-tool-btn--poll').trigger('click');
    expect(wrapper.find('.poll-composer-card').exists()).toBe(true);

    // 校验空题干/空选项错误提示
    await wrapper.find('.poll-composer-card__btn--done').trigger('click');
    expect(wrapper.find('.poll-composer-card__error').exists()).toBe(true);

    await wrapper.find('input[aria-label="投票主题"]').setValue('晚上吃什么');
    await wrapper.find('input[aria-label="选项1"]').setValue('学一瓦罐汤');
    await wrapper.find('input[aria-label="选项2"]').setValue('留园麻辣烫');
    await wrapper.find('.poll-composer-card__add').trigger('click');
    await wrapper.find('input[aria-label="选项3"]').setValue('明湖小炒');
    await wrapper.find('.poll-composer-card__btn--done').trigger('click');

    expect(wrapper.find('.poll-composer-card').exists()).toBe(false);
    expect(wrapper.find('.poll-summary-card').text()).toContain('晚上吃什么');
    expect(wrapper.find('.poll-summary-card').text()).toContain('明湖小炒');

    await wrapper.find('#post-title').setValue('晚饭投票');
    await wrapper.find('#post-content').setValue('不想做选择了');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(createCommunityPost).toHaveBeenCalledWith({
      clientRequestId: expect.any(String),
      title: '晚饭投票',
      content: '不想做选择了',
      images: [],
      poll: {
        question: '晚上吃什么',
        options: ['学一瓦罐汤', '留园麻辣烫', '明湖小炒'],
      },
    });
    expect(wrapper.emitted('created')).toBeTruthy();
  });

  it('支持快捷插入表情到正文', async () => {
    const wrapper = mountModal();
    await wrapper.find('#post-content').setValue('真好吃');

    const emojiBtn = wrapper
      .findAll('.composer-tool-btn')
      .find((b) => b.text().includes('表情'));
    await emojiBtn.trigger('click');
    expect(wrapper.find('.composer-emoji-drawer').exists()).toBe(true);

    await wrapper.find('.composer-emoji-item').trigger('click');
    expect(wrapper.find('#post-content').element.value.length).toBeGreaterThan(
      '真好吃'.length,
    );
  });
});
