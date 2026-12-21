<script setup>
import { computed, provide, watch, onMounted, onUnmounted } from 'vue';
import { RouterView } from 'vue-router';
import { pageIdentity } from '@/utils/pageIdentity.js';
import DefaultLayout from '@/layouts/DefaultLayout.vue';
import MobileAppLayout from '@/layouts/MobileAppLayout.vue';
import BlankLayout from '@/layouts/BlankLayout.vue';
import AdminLayout from '@/layouts/AdminLayout.vue';
import NoticeDialog from '@/components/NoticeDialog.vue';
import VersionUpdateStatus from '@/components/common/VersionUpdateStatus.vue';
import { useAuthStore } from '@/store/useAuthStore.js';
import { useInboxStore } from '@/store/useInboxStore.js';
import { useLoginNotice } from '@/composables/useLoginNotice.js';
import { useAppShell } from '@/composables/useAppShell.js';
import { sharedDirectMessageSocket } from '@/services/directMessageSocket.js';
import { fetchUnreadNoticeCount } from '@/api/notice.api.js';
import { fetchUnreadMessageCount } from '@/api/message.api.js';
import { fetchConversationUnread } from '@/api/directMessage.api.js';
import { syncAppBadge } from '@/utils/iosPwa.js';

const auth = useAuthStore();
const inbox = useInboxStore();
const loginNotice = useLoginNotice({
  onUnread: (count) => {
    if (auth.isAuthenticated) inbox.setNoticeUnreadCount(count);
  },
  onSync: () => {
    if (auth.isAuthenticated) inbox.bumpNotices();
  },
  onIncoming: () => {
    if (auth.isAuthenticated) inbox.bumpNotices();
  },
  onRecall: (noticeId) => {
    if (auth.isAuthenticated) inbox.markNoticeRecalled(noticeId);
  },
});
const { isMobileApp } = useAppShell();
const unsubscribeWs = sharedDirectMessageSocket.subscribe((type, payload) => {
  if (!auth.isAuthenticated) return;
  if (type === 'connected' && typeof payload?.unreadCount === 'number') {
    inbox.setDirectUnreadCount(payload.unreadCount);
  } else if (type === 'unread' && typeof payload?.unreadCount === 'number') {
    inbox.setDirectUnreadCount(payload.unreadCount);
  } else if (type === 'message' || type === 'read') {
    inbox.recordDirectEvent({ type, payload });
  }
});
onUnmounted(() => {
  generation++;
  unsubscribeWs();
  sharedDirectMessageSocket.stop();
  document.removeEventListener('visibilitychange', refreshVisibleInbox);
});
function resolveLayout(route) {
  if (route.meta.layout === 'blank') return BlankLayout;
  if (route.meta.layout === 'admin') return AdminLayout;
  return isMobileApp.value ? MobileAppLayout : DefaultLayout;
}
let generation = 0;
let lastInboxRefresh = 0;
async function refreshInbox() {
  if (!auth.isAuthenticated) return;
  lastInboxRefresh = Date.now();
  const ticket = ++generation;
  try {
    const [notices, messages, chats] = await Promise.all([
      fetchUnreadNoticeCount(),
      fetchUnreadMessageCount(),
      fetchConversationUnread(),
    ]);
    if (ticket === generation && auth.isAuthenticated)
      inbox.setBreakdown({
        notices: notices?.unreadCount || 0,
        messages: messages?.unreadCount || 0,
        chats: chats?.unreadCount || 0,
      });
  } catch {
    /* The inbox itself exposes retryable errors; login must remain usable. */
  }
}
function refreshVisibleInbox() {
  if (!document.hidden && Date.now() - lastInboxRefresh >= 10000)
    refreshInbox();
}
onMounted(() =>
  document.addEventListener('visibilitychange', refreshVisibleInbox),
);
provide('refreshInbox', refreshInbox);
watch(
  () => auth.user?.id || '',
  (id) => {
    generation++;
    if (id) {
      inbox.bind(id);
      refreshInbox();
      sharedDirectMessageSocket.start();
    } else {
      sharedDirectMessageSocket.stop();
      inbox.clear();
    }
  },
  { immediate: true, flush: 'sync' },
);
watch(
  () => (auth.isAuthenticated ? inbox.unreadCount : 0),
  (count) => {
    void syncAppBadge(count);
  },
  { immediate: true },
);
const actorKey = computed(() => `${auth.user?.id || 'guest'}:${auth.role}`);
const popupOpen = computed(() => Boolean(loginNotice.notice.value));
function closePopup(visible) {
  if (!visible) loginNotice.close();
}
</script>

<template>
  <VersionUpdateStatus />
  <RouterView v-slot="{ Component, route }">
    <component :is="resolveLayout(route)">
      <KeepAlive
        :key="actorKey"
        :include="[
          'HomeView',
          'CanteenListView',
          'CommunityFeedView',
          'ProfileView',
        ]"
        :max="4"
      >
        <component
          :is="Component"
          :key="pageIdentity(route) + ':' + actorKey"
        />
      </KeepAlive>
    </component>
  </RouterView>
  <aside
    v-if="auth.isAuthenticated && loginNotice.error.value"
    class="notice-retry"
    role="status"
  >
    公告暂时无法加载
    <button
      type="button"
      :disabled="loginNotice.loading.value"
      @click="loginNotice.retry"
    >
      {{ loginNotice.loading.value ? '加载中…' : '重试' }}
    </button>
  </aside>
  <NoticeDialog
    :key="loginNotice.notice.value?.id || 'no-login-notice'"
    :model-value="popupOpen"
    :notice="loginNotice.notice.value"
    @update:model-value="closePopup"
    @confirmed="refreshInbox"
  />
</template>

<style scoped>
.notice-retry {
  position: fixed;
  bottom: 80px;
  left: 16px;
  z-index: 2100;
  padding: 8px 12px;
  background: var(--zine-paper-card);
  border: 1px solid var(--ft-color-text);
}
.notice-retry button {
  min-height: 44px;
  margin-left: 12px;
}
</style>
