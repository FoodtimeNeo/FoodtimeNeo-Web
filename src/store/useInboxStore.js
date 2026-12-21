import { defineStore } from 'pinia';

// Server read state is authoritative. No persistent local popup watermark.
export const useInboxStore = defineStore('inbox', {
  state: () => ({
    userId: null,
    unreadCount: 0,
    noticeUnreadCount: 0,
    messageUnreadCount: 0,
    directUnreadCount: 0,
    recalledNoticeIds: [],
    noticeTick: 0,
    directMessageTick: 0,
    lastDirectEvent: null,
  }),
  getters: { hasUnread: (state) => state.unreadCount > 0 },
  actions: {
    bind(userId) {
      this.userId = userId;
      this.unreadCount = 0;
      this.noticeUnreadCount = 0;
      this.messageUnreadCount = 0;
      this.directUnreadCount = 0;
      this.recalledNoticeIds = [];
      this.noticeTick = 0;
      this.directMessageTick = 0;
      this.lastDirectEvent = null;
    },
    setUnreadCount(count) {
      this.unreadCount = Math.max(0, Number(count) || 0);
    },
    setBreakdown({ notices, messages, chats }) {
      this.noticeUnreadCount = Math.max(0, Number(notices) || 0);
      this.messageUnreadCount = Math.max(0, Number(messages) || 0);
      this.directUnreadCount = Math.max(0, Number(chats) || 0);
      this.unreadCount =
        this.noticeUnreadCount +
        this.messageUnreadCount +
        this.directUnreadCount;
    },
    setNoticeUnreadCount(count) {
      this.noticeUnreadCount = Math.max(0, Number(count) || 0);
      this.unreadCount =
        this.noticeUnreadCount +
        this.messageUnreadCount +
        this.directUnreadCount;
    },
    setDirectUnreadCount(count) {
      this.directUnreadCount = Math.max(0, Number(count) || 0);
      this.unreadCount =
        this.noticeUnreadCount +
        this.messageUnreadCount +
        this.directUnreadCount;
    },
    markNoticeRecalled(noticeId) {
      if (noticeId && !this.recalledNoticeIds.includes(noticeId)) {
        this.recalledNoticeIds = [...this.recalledNoticeIds, noticeId];
      }
      this.noticeTick += 1;
    },
    bumpNotices() {
      this.noticeTick += 1;
    },
    recordDirectEvent(event) {
      this.lastDirectEvent = event;
      this.directMessageTick += 1;
    },
    clear() {
      this.userId = null;
      this.unreadCount = 0;
      this.noticeUnreadCount = 0;
      this.messageUnreadCount = 0;
      this.directUnreadCount = 0;
      this.recalledNoticeIds = [];
      this.noticeTick = 0;
      this.directMessageTick = 0;
      this.lastDirectEvent = null;
    },
  },
});
