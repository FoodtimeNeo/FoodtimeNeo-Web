import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';

const api = vi.hoisted(() => ({
  fetchCurrentNotices: vi.fn(),
  subscribeNoticeStream: vi.fn(),
}));
vi.mock('@/api/notice.api.js', () => api);

const auth = reactive({
  user: null,
  get isAuthenticated() {
    return Boolean(this.user);
  },
});
vi.mock('@/store/useAuthStore.js', () => ({
  useAuthStore: () => auth,
}));

import { useLoginNotice } from './useLoginNotice.js';

let handlers;
let closeMock;

function mountHook(callbacks = {}) {
  let state;
  const Comp = {
    template: '<div />',
    setup() {
      state = useLoginNotice(callbacks);
      return state;
    },
  };
  const wrapper = mount(Comp);
  return { wrapper, state };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-21T12:00:00Z'));
  vi.clearAllMocks();
  auth.user = null;
  closeMock = vi.fn();
  api.fetchCurrentNotices.mockResolvedValue([]);
  api.subscribeNoticeStream.mockImplementation((h) => {
    handlers = h;
    return closeMock;
  });
});

afterEach(() => {
  vi.useRealTimers();
});

it('SSE 推送公告在到期时间戳后自动隐藏，并在收到撤回事件时立即关闭与回调', async () => {
  const onUnread = vi.fn();
  const onRecall = vi.fn();
  auth.user = { id: 'u1' };
  const { wrapper, state } = mountHook({ onUnread, onRecall });
  await flushPromises();

  expect(api.subscribeNoticeStream).toHaveBeenCalledTimes(1);

  // SSE 推送限时公告（10 秒后到期）
  handlers.onNotice({
    unreadCount: 2,
    serverTimeMs: Date.now(),
    suppressed: false,
    notice: {
      id: 'n-timed',
      content: '# 限时活动',
      displayStartsAt: '2026-12-21T11:59:00Z',
      displayEndsAt: '2026-12-21T12:00:10Z',
      enabled: true,
    },
  });
  expect(onUnread).toHaveBeenCalledWith(2);
  expect(state.notice.value?.id).toBe('n-timed');

  // 到期时间一到立即隐藏
  await vi.advanceTimersByTimeAsync(10_000);
  expect(state.notice.value).toBeNull();

  // SSE 推送新公告后被管理员即时撤回
  handlers.onNotice({
    unreadCount: 3,
    serverTimeMs: Date.now(),
    suppressed: false,
    notice: {
      id: 'n-recall',
      content: '# 误发公告',
      displayStartsAt: '2026-12-21T12:00:00Z',
      enabled: true,
    },
  });
  expect(state.notice.value?.id).toBe('n-recall');

  handlers.onRecall({
    noticeId: 'n-recall',
    unreadCount: 1,
    serverTimeMs: Date.now(),
  });
  expect(state.notice.value).toBeNull();
  expect(onRecall).toHaveBeenCalledWith('n-recall', expect.any(Object));
  expect(onUnread).toHaveBeenLastCalledWith(1);

  wrapper.unmount();
  expect(closeMock).toHaveBeenCalled();
});

it('同一公告被管理员刷新弹窗版本后在同一会话中再次展示给已关闭过的用户', async () => {
  auth.user = { id: 'u1' };
  const { wrapper, state } = mountHook();
  await flushPromises();

  handlers.onNotice({
    unreadCount: 1,
    serverTimeMs: Date.now(),
    suppressed: false,
    notice: {
      id: 'n-reused',
      popupRevision: 1,
      content: '# 公告 v1',
      displayStartsAt: '2026-12-21T11:59:00Z',
      enabled: true,
    },
  });
  expect(state.notice.value?.content).toBe('# 公告 v1');
  state.close();
  expect(state.notice.value).toBeNull();

  // 管理员修改并仅保存未刷新弹窗（仍是 revision 1）：同一生命周期不重复弹
  handlers.onNotice({
    unreadCount: 1,
    serverTimeMs: Date.now(),
    suppressed: true,
    notice: {
      id: 'n-reused',
      popupRevision: 1,
      content: '# 公告 v1 仅改文案',
      displayStartsAt: '2026-12-21T11:59:00Z',
      enabled: true,
    },
  });
  expect(state.notice.value).toBeNull();

  // 管理员确认刷新弹窗（revision 2，suppressed 为 false）：即使此前关闭过也要再次弹出
  handlers.onNotice({
    unreadCount: 1,
    serverTimeMs: Date.now(),
    suppressed: false,
    notice: {
      id: 'n-reused',
      popupRevision: 2,
      content: '# 公告 v2',
      displayStartsAt: '2026-12-21T11:59:00Z',
      enabled: true,
    },
  });
  expect(state.notice.value?.content).toBe('# 公告 v2');
  expect(state.notice.value?.popupRevision).toBe(2);

  wrapper.unmount();
});
