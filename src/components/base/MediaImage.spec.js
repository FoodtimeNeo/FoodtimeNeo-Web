import { ref } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import MediaImage from './MediaImage.vue';

vi.mock('@/composables/useMediaSource.js', () => ({
  useMediaSource: () => ({
    source: ref('/api/v1/media/1?size=thumb'),
    failed: ref(false),
    loading: ref(false),
    retry: vi.fn(),
  }),
}));

describe('MediaImage', () => {
  it('加载完成前保留暗场过渡幕布，load 后平滑变亮展示', async () => {
    const wrapper = mount(MediaImage, {
      props: {
        src: '/api/v1/media/1?size=thumb',
        alt: '红烧牛肉面',
        eager: true,
      },
    });
    await flushPromises();
    const img = wrapper.get('img.media-image__img');
    expect(img.classes()).not.toContain('is-revealed');
    expect(wrapper.find('.media-image__curtain').exists()).toBe(true);

    await img.trigger('load');
    expect(img.classes()).toContain('is-revealed');
    expect(wrapper.find('.media-image__curtain').exists()).toBe(false);
  });
});
