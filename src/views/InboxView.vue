<script setup>
import { computed, inject, ref, watch } from 'vue';
import { getActivePinia } from 'pinia';
import { useRoute, useRouter } from 'vue-router';
import { useInboxStore } from '@/store/useInboxStore.js';
import { usePagedData } from '@/composables/usePagedData.js';
import { useAsyncData } from '@/composables/useAsyncData.js';
import { fetchOwnNotices } from '@/api/notice.api.js';
import {
  fetchOwnMessages,
  fetchUnreadMessageCount,
  markAllMessagesRead,
  markMessageRead,
} from '@/api/message.api.js';
import { formatTime } from '@/utils/recordLabels.js';
import NoticeDialog from '@/components/NoticeDialog.vue';
import AppIcon from '@/components/base/AppIcon.vue';
import BackLink from '@/components/base/BackLink.vue';
import { noticeHeading, noticePreviewExcerpt } from '@/utils/noticeMarkdown.js';
import { formatNoticeTime } from '@/utils/noticeSchedule.js';
import PaginationControls from '@/components/base/PaginationControls.vue';
import LoadingState from '@/components/base/LoadingState.vue';
import ErrorState from '@/components/base/ErrorState.vue';
import EmptyState from '@/components/base/EmptyState.vue';
import {
  communityMessageTarget,
  isCommunityMessage,
} from '@/utils/messageLinks.js';
import {
  fetchConversations,
  fetchConversationUnread,
} from '@/api/directMessage.api.js';
import MediaImage from '@/components/base/MediaImage.vue';
import { useAppShell } from '@/composables/useAppShell.js';

const VALID_TABS = new Set(['notices', 'messages', 'chats']);

function normalizeTab(raw) {
  const value = String(raw || '');
  return VALID_TABS.has(value) ? value : 'notices';
}

const refreshInbox = inject('refreshInbox', () => {});
const inbox = getActivePinia() ? useInboxStore() : null;
const route = useRoute();
const router = useRouter();
const { isMobileApp } = useAppShell();

const tab = ref(normalizeTab(route?.query?.tab));

const notices = usePagedData(fetchOwnNotices, {
  immediate: tab.value === 'notices',
});
const visibleNotices = computed(() => {
  const recalledSet = new Set(inbox?.recalledNoticeIds || []);
  return notices.items.value.filter(
    (item) => !item.recalledAt && !recalledSet.has(item.id),
  );
});
function isExpiredNotice(row) {
  if (!row?.displayEndsAt) return false;
  const endMs = Date.parse(row.displayEndsAt);
  return Number.isFinite(endMs) && Date.now() >= endMs;
}
if (inbox) {
  watch(
    () => inbox.noticeTick,
    () => {
      if (tab.value === 'notices' && notices.hasLoaded.value) {
        void notices.load();
      }
    },
  );
  watch(
    () => inbox.directMessageTick,
    () => {
      if (tab.value === 'chats' && conversations.hasLoaded.value) {
        void conversations.load();
      }
      if (conversationUnread.hasLoaded.value) {
        void conversationUnread.load();
      }
    },
  );
}
const messages = usePagedData(fetchOwnMessages, {
  immediate: tab.value === 'messages',
});
const messageUnread = useAsyncData(async () => fetchUnreadMessageCount(), {
  initial: { unreadCount: 0 },
});
const conversations = usePagedData(fetchConversations, {
  immediate: tab.value === 'chats',
});
const conversationUnread = useAsyncData(async () => fetchConversationUnread(), {
  initial: { unreadCount: 0 },
});

const activeNotice = ref(null);
const noticeOpen = ref(false);
const actionError = ref('');
const actingId = ref(null);

function ensureTabLoaded(next) {
  const state = { notices, messages, chats: conversations }[next];
  if (state && !state.hasLoaded.value && !state.loading.value) state.load();
}

watch(
  () => route?.query?.tab,
  (nextQuery) => {
    const resolved = normalizeTab(nextQuery);
    if (resolved !== tab.value) {
      tab.value = resolved;
    }
    ensureTabLoaded(resolved);
  },
);

function selectTab(next) {
  const resolved = normalizeTab(next);
  tab.value = resolved;
  ensureTabLoaded(resolved);
  if (
    typeof router?.replace === 'function' &&
    String(route?.query?.tab || '') !== resolved
  ) {
    void router.replace({
      query: { ...(route?.query || {}), tab: resolved },
    });
  }
}

function openNotice(row) {
  activeNotice.value = row;
  noticeOpen.value = true;
}

async function onNoticeRead() {
  await notices.load();
  refreshInbox();
}

async function readMessage(row) {
  if (actingId.value || row.isRead) return;
  actingId.value = row.id;
  actionError.value = '';
  try {
    await markMessageRead(row.id);
    messages.data.value = {
      ...messages.data.value,
      items: messages.items.value.map((item) =>
        item.id === row.id ? { ...item, isRead: true } : item,
      ),
    };
    if (messageUnread.hasLoaded.value) {
      messageUnread.cancel();
      messageUnread.data.value = {
        unreadCount: Math.max(0, messageUnread.data.value.unreadCount - 1),
      };
    } else await messageUnread.load();
    refreshInbox();
  } catch (error) {
    actionError.value = error.message || '标记已读失败';
  } finally {
    actingId.value = null;
  }
}

async function readAllMessages() {
  if (actingId.value) return;
  actingId.value = 'all';
  actionError.value = '';
  try {
    await markAllMessagesRead();
    messages.data.value = {
      ...messages.data.value,
      items: messages.items.value.map((item) => ({ ...item, isRead: true })),
    };
    messageUnread.cancel();
    messageUnread.data.value = { unreadCount: 0 };
    refreshInbox();
  } catch (error) {
    actionError.value = error.message || '全部标为已读失败';
  } finally {
    actingId.value = null;
  }
}

function messageCategoryLabel(row) {
  switch (row?.category) {
    case 'LIKE_POST':
      return '食记点赞';
    case 'LIKE_COMMENT':
      return '评论点赞';
    case 'COMMENT_POST':
      return '食记评论';
    case 'REPLY_COMMENT':
      return '评论回复';
    default:
      return row?.category || '系统消息';
  }
}

function messageIconName(row) {
  switch (row?.category) {
    case 'LIKE_POST':
    case 'LIKE_COMMENT':
      return 'star';
    case 'COMMENT_POST':
      return 'comment';
    case 'REPLY_COMMENT':
      return 'reply';
    default:
      return 'bell';
  }
}

function messageIconClass(row) {
  switch (row?.category) {
    case 'LIKE_POST':
    case 'LIKE_COMMENT':
      return 'is-like';
    case 'COMMENT_POST':
      return 'is-comment';
    case 'REPLY_COMMENT':
      return 'is-reply';
    default:
      return 'is-system';
  }
}

function openConversation(row) {
  router.push({ name: 'directChat', params: { conversationId: row.id } });
}

function conversationInitial(row) {
  return Array.from(row?.other?.displayName?.trim() || '饭')[0];
}

async function openMessage(row) {
  if (actingId.value) return;
  if (!row.isRead) await readMessage(row);
  const target = communityMessageTarget(row);
  if (!target || !router) return;
  await router.push(target);
}
</script>

<template>
  <div class="inbox-page" :class="{ 'is-mobile-app': isMobileApp }">
    <header v-if="!isMobileApp" class="inbox-page__desktop-head">
      <BackLink />
      <div class="inbox-page__desktop-title-row">
        <h1 class="section-title">消息信箱</h1>
        <RouterLink class="inbox-page__find-btn" :to="{ name: 'userSearch' }">
          <AppIcon name="search" class="inbox-page__find-icon" />
          <span>找同学</span>
        </RouterLink>
      </div>
    </header>

    <div class="inbox-page__nav-row">
      <div class="inbox-page__tabs" role="tablist" aria-label="信箱分类">
        <button
          type="button"
          role="tab"
          :aria-selected="tab === 'notices'"
          :class="{ 'is-active': tab === 'notices' }"
          @click="selectTab('notices')"
        >
          <span>公告</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="tab === 'messages'"
          :class="{ 'is-active': tab === 'messages' }"
          @click="selectTab('messages')"
        >
          <span>系统消息</span>
          <span
            v-if="(messageUnread.data.value?.unreadCount ?? 0) > 0"
            class="inbox-page__tab-badge"
          >
            {{
              messageUnread.data.value.unreadCount > 99
                ? '99+'
                : messageUnread.data.value.unreadCount
            }}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="tab === 'chats'"
          :class="{ 'is-active': tab === 'chats' }"
          @click="selectTab('chats')"
        >
          <span>私信</span>
          <span
            v-if="(conversationUnread.data.value?.unreadCount ?? 0) > 0"
            class="inbox-page__tab-badge"
          >
            {{
              conversationUnread.data.value.unreadCount > 99
                ? '99+'
                : conversationUnread.data.value.unreadCount
            }}
          </span>
        </button>
      </div>
      <RouterLink
        v-if="isMobileApp"
        class="inbox-page__find-btn"
        :to="{ name: 'userSearch' }"
        aria-label="找同学"
      >
        <AppIcon name="search" class="inbox-page__find-icon" />
        <span>找同学</span>
      </RouterLink>
    </div>

    <p v-if="actionError" class="inbox-page__alert" role="alert">
      {{ actionError }}
    </p>

    <section v-if="tab === 'notices'" aria-label="公告列表">
      <LoadingState v-if="notices.initialLoading.value" />
      <ErrorState
        v-else-if="notices.error.value"
        :description="notices.error.value.message"
        @retry="notices.load"
      />
      <EmptyState
        v-else-if="!visibleNotices.length"
        title="暂无公告"
        description="有新的全员公告时会显示在这里。"
      />
      <div v-else class="inbox-page__notice-list">
        <article
          v-for="row in visibleNotices"
          :key="row.id"
          class="inbox-page__notice-card"
          role="button"
          tabindex="0"
          @click="openNotice(row)"
          @keydown.enter.prevent="openNotice(row)"
          @keydown.space.prevent="openNotice(row)"
        >
          <div class="inbox-page__notice-head">
            <span class="inbox-page__notice-icon" aria-hidden="true">
              <AppIcon name="bell" />
            </span>
            <h2>{{ noticeHeading(row.content) || '系统公告' }}</h2>
            <span v-if="isExpiredNotice(row)" class="inbox-page__notice-expired"
              >已过期</span
            >
            <AppIcon name="chevronRight" class="inbox-page__notice-chevron" />
          </div>
          <p
            v-if="noticePreviewExcerpt(row.content)"
            class="inbox-page__notice-excerpt"
          >
            {{ noticePreviewExcerpt(row.content) }}
          </p>
          <div class="inbox-page__notice-foot">
            <time>{{ formatNoticeTime(row.publishedAt) }}</time>
            <span class="inbox-page__notice-more">查看全文</span>
          </div>
        </article>
      </div>
      <PaginationControls
        v-if="notices.total.value > notices.size.value"
        :page="notices.page.value"
        :total="notices.total.value"
        :size="notices.size.value"
        :disabled="notices.loading.value"
        @change="notices.page.value = $event"
      />
    </section>

    <section v-else-if="tab === 'messages'" aria-label="系统消息列表">
      <div
        v-if="messages.items.value.some((row) => !row.isRead)"
        class="inbox-page__toolbar"
      >
        <span class="inbox-page__toolbar-hint">互动与审核提醒</span>
        <button
          type="button"
          class="inbox-page__read-all"
          :disabled="actingId !== null"
          @click="readAllMessages"
        >
          {{ actingId === 'all' ? '标记中' : '全部标为已读' }}
        </button>
      </div>
      <LoadingState v-if="messages.initialLoading.value" />
      <ErrorState
        v-else-if="messages.error.value"
        :description="messages.error.value.message"
        @retry="messages.load"
      />
      <EmptyState
        v-else-if="!messages.items.value.length"
        title="暂无系统消息"
        description="审核结果、回复提醒等消息会显示在这里。"
      />
      <div v-else class="inbox-page__msg-list">
        <article
          v-for="row in messages.items.value"
          :key="row.id"
          class="inbox-page__item inbox-page__message"
          :class="{
            'is-unread': !row.isRead,
            'is-community': isCommunityMessage(row),
          }"
          @click="isCommunityMessage(row) && openMessage(row)"
        >
          <div class="inbox-page__message-head">
            <span
              class="inbox-page__icon"
              :class="messageIconClass(row)"
              aria-hidden="true"
            >
              <AppIcon :name="messageIconName(row)" />
            </span>
            <div class="inbox-page__message-copy">
              <div class="inbox-page__message-title-row">
                <h2>
                  <span
                    v-if="!row.isRead"
                    class="inbox-page__dot"
                    aria-label="未读"
                  ></span>
                  {{ row.title }}
                </h2>
                <time class="inbox-page__time">{{
                  formatTime(row.createdAt)
                }}</time>
              </div>
              <p class="inbox-page__meta">
                {{ messageCategoryLabel(row) }}
                <span v-if="row.actorCount > 1" class="inbox-page__count">
                  · {{ row.actorCount }}人
                </span>
              </p>
              <p class="inbox-page__preview">{{ row.body }}</p>
              <div
                v-if="isCommunityMessage(row) || !row.isRead"
                class="inbox-page__msg-actions"
              >
                <button
                  v-if="isCommunityMessage(row)"
                  type="button"
                  class="inbox-page__pill-btn is-primary"
                  :disabled="actingId !== null"
                  @click.stop="openMessage(row)"
                >
                  查看原帖
                </button>
                <button
                  v-if="!row.isRead"
                  type="button"
                  class="inbox-page__pill-btn"
                  :disabled="actingId !== null"
                  @click.stop="readMessage(row)"
                >
                  {{ actingId === row.id ? '标记中' : '标为已读' }}
                </button>
              </div>
            </div>
          </div>
        </article>
      </div>
      <PaginationControls
        v-if="messages.total.value > messages.size.value"
        :page="messages.page.value"
        :total="messages.total.value"
        :size="messages.size.value"
        :disabled="messages.loading.value || actingId !== null"
        @change="messages.page.value = $event"
      />
    </section>

    <section v-else-if="tab === 'chats'" aria-label="私信会话列表">
      <LoadingState v-if="conversations.initialLoading.value" />
      <ErrorState
        v-else-if="conversations.error.value"
        :description="conversations.error.value.message"
        @retry="conversations.load"
      />
      <EmptyState
        v-else-if="!conversations.items.value.length"
        title="还没有私信"
        description="在社区食记或关注列表找到同学，点击「私信」开始聊天。"
      />
      <div v-else class="inbox-page__chat-group">
        <button
          v-for="row in conversations.items.value"
          :key="row.id"
          type="button"
          class="inbox-page__chat"
          @click="openConversation(row)"
        >
          <span class="inbox-page__chat-avatar">
            <MediaImage
              compact
              fit="cover"
              :src="row.other.avatarUrl || ''"
              :alt="row.other.displayName"
              :empty="conversationInitial(row)"
            />
          </span>
          <span class="inbox-page__chat-body">
            <span class="inbox-page__chat-top">
              <strong>{{ row.other.displayName }}</strong>
              <time>{{ formatTime(row.lastMessageAt || row.updatedAt) }}</time>
            </span>
            <span class="inbox-page__chat-bottom">
              <span class="inbox-page__chat-last">
                {{ row.lastMessage || '还没有消息，打个招呼吧' }}
              </span>
              <span v-if="row.unreadCount > 0" class="inbox-page__chat-badge">
                {{ row.unreadCount > 99 ? '99+' : row.unreadCount }}
              </span>
            </span>
          </span>
        </button>
      </div>
      <PaginationControls
        v-if="conversations.total.value > conversations.size.value"
        :page="conversations.page.value"
        :total="conversations.total.value"
        :size="conversations.size.value"
        :disabled="conversations.loading.value"
        @change="conversations.page.value = $event"
      />
    </section>

    <NoticeDialog
      v-model="noticeOpen"
      :notice="activeNotice"
      @confirmed="onNoticeRead"
    />
  </div>
</template>

<style scoped>
.inbox-page {
  padding: 20px 16px 36px;
  max-width: 820px;
  margin: 0 auto;
}

.inbox-page.is-mobile-app {
  padding: 10px 14px 28px;
  max-width: none;
  margin: 0;
}

.inbox-page__desktop-head {
  display: grid;
  gap: 8px;
  margin-bottom: 14px;
}

.inbox-page__desktop-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.inbox-page__desktop-title-row h1 {
  margin: 0;
}

.inbox-page__nav-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
}

.inbox-page__tabs {
  flex: 1;
  min-width: 0;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  padding: 4px;
  border-radius: 14px;
  background: var(--zine-paper-card-alt);
  border: 1px solid var(--ft-border-subtle);
}

.inbox-page__tabs button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 36px;
  padding: 6px 8px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--ft-color-text-muted);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
  transition:
    background var(--ft-transition-fast),
    color var(--ft-transition-fast);
}

.inbox-page__tabs button.is-active {
  background: var(--zine-paper-card);
  color: var(--ft-color-primary);
  font-weight: 700;
  box-shadow: 0 1px 4px rgb(0 0 0 / 10%);
}

.inbox-page__tab-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 17px;
  height: 17px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--ft-color-primary);
  color: #fff;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1;
}

.inbox-page__find-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 36px;
  padding: 0 11px;
  border-radius: 12px;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card-alt);
  color: var(--ft-color-text);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
}

.inbox-page__find-icon {
  width: 14px;
  height: 14px;
  color: var(--ft-color-primary);
}

.inbox-page__alert {
  margin: 0 0 12px;
  padding: 8px 12px;
  border-radius: 10px;
  background: var(--zine-stamp-red-soft);
  color: var(--ft-color-danger);
  font-size: 13px;
  font-weight: 600;
}

/* 公告列表 */
.inbox-page__notice-list {
  display: grid;
  gap: 10px;
}

.inbox-page__notice-card {
  display: grid;
  gap: 8px;
  padding: 14px;
  border-radius: 16px;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card-alt);
  cursor: pointer;
  transition:
    border-color var(--ft-transition-fast),
    background var(--ft-transition-fast);
}

.inbox-page__notice-card:hover,
.inbox-page__notice-card:focus-visible {
  border-color: var(--ft-border-control);
  background: var(--zine-paper-card);
  outline: none;
}

.inbox-page__notice-head {
  display: flex;
  align-items: center;
  gap: 9px;
}

.inbox-page__notice-icon {
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: 9px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--zine-stamp-red-soft);
  color: var(--ft-color-primary);
  font-size: 15px;
}

.inbox-page__notice-head h2 {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: 15.5px;
  font-weight: 700;
  line-height: 1.35;
  color: var(--ft-color-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inbox-page__notice-chevron {
  flex: none;
  width: 16px;
  height: 16px;
  color: var(--ft-color-text-muted);
}

.inbox-page__notice-expired {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--zine-paper-card-alt);
  border: 1px solid var(--ft-border-subtle);
  color: var(--ft-color-text-muted);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

.inbox-page__notice-excerpt {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--ft-color-text-muted);
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  overflow-wrap: anywhere;
}

.inbox-page__notice-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 2px;
  font-size: 12px;
  color: var(--ft-color-text-muted);
}

.inbox-page__notice-more {
  color: var(--ft-color-primary);
  font-weight: 600;
}

/* 系统消息列表 */
.inbox-page__toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}

.inbox-page__toolbar-hint {
  font-size: 12px;
  color: var(--ft-color-text-muted);
}

.inbox-page__read-all {
  min-height: 30px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid var(--ft-border-control);
  background: var(--zine-paper-card-alt);
  color: var(--ft-color-primary);
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}

.inbox-page__msg-list {
  display: grid;
  gap: 10px;
}

.inbox-page__item {
  padding: 13px 14px;
  border-radius: 16px;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card-alt);
}

.inbox-page__item.is-unread {
  border-color: rgb(201 52 30 / 40%);
  background: var(--zine-paper-card);
}

.inbox-page__item.is-community {
  cursor: pointer;
}

.inbox-page__message-head {
  display: flex;
  align-items: flex-start;
  gap: 11px;
}

.inbox-page__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  font-size: 17px;
}

.inbox-page__icon.is-like {
  color: var(--ft-color-primary);
  background: var(--zine-stamp-red-soft);
}

.inbox-page__icon.is-comment {
  color: #3f7291;
  background: rgb(63 114 145 / 15%);
}

.inbox-page__icon.is-reply {
  color: #4f8a4c;
  background: rgb(79 138 76 / 15%);
}

.inbox-page__icon.is-system {
  color: #c28e27;
  background: rgb(194 142 39 / 15%);
}

.inbox-page__message-copy {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 4px;
}

.inbox-page__message-title-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.inbox-page__message-title-row h2 {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  line-height: 1.35;
  color: var(--ft-color-text);
  min-width: 0;
}

.inbox-page__dot {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--ft-color-primary);
}

.inbox-page__time {
  flex: none;
  font-size: 11.5px;
  color: var(--ft-color-text-muted);
}

.inbox-page__meta {
  margin: 0;
  font-size: 12px;
  color: var(--ft-color-text-muted);
}

.inbox-page__count {
  color: var(--ft-color-primary);
  font-weight: 700;
}

.inbox-page__preview {
  margin: 2px 0 0;
  font-size: 13.5px;
  line-height: 1.5;
  color: var(--ft-color-text);
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
  overflow-wrap: anywhere;
}

.inbox-page__msg-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 6px;
}

.inbox-page__pill-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 30px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--ft-border-control);
  background: var(--zine-paper-card);
  color: var(--ft-color-text);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
}

.inbox-page__pill-btn.is-primary {
  border-color: transparent;
  background: var(--zine-stamp-red-soft);
  color: var(--ft-color-primary);
  font-weight: 700;
}

.inbox-page__pill-btn:disabled {
  opacity: 0.5;
  cursor: default;
}

/* 私信会话列表（现代聊天列表风格） */
.inbox-page__chat-group {
  border-radius: 16px;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card-alt);
  overflow: hidden;
}

.inbox-page__chat {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 12px;
  padding: 13px 14px;
  border: 0;
  border-top: 1px solid var(--ft-border-subtle);
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
  transition: background var(--ft-transition-fast);
}

.inbox-page__chat:first-child {
  border-top: 0;
}

.inbox-page__chat:hover,
.inbox-page__chat:focus-visible {
  background: var(--zine-paper-card);
  outline: none;
}

.inbox-page__chat-avatar {
  flex: 0 0 46px;
  width: 46px;
  height: 46px;
  overflow: hidden;
  border: 1px solid var(--ft-border-subtle);
  border-radius: 50%;
}

.inbox-page__chat-avatar :deep(.media-image) {
  width: 100%;
  height: 100%;
  min-height: 0;
}

.inbox-page__chat-body {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 4px;
}

.inbox-page__chat-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.inbox-page__chat-top strong {
  font-size: 15px;
  font-weight: 700;
  color: var(--ft-color-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inbox-page__chat-top time {
  flex: none;
  font-size: 11.5px;
  color: var(--ft-color-text-muted);
}

.inbox-page__chat-bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.inbox-page__chat-last {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  color: var(--ft-color-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inbox-page__chat-badge {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 19px;
  height: 19px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--ft-color-primary);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
}
</style>
