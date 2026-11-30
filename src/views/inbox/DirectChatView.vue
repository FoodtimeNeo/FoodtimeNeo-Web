<script setup>
import {
  computed,
  inject,
  nextTick,
  onMounted,
  onUnmounted,
  ref,
  watch,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElDialog, ElMessage, ElMessageBox } from 'element-plus';
import {
  fetchConversation,
  fetchConversationMessages,
  hideConversation,
  markConversationRead,
  sendDirectMessage,
} from '@/api/directMessage.api.js';
import { fetchBlockState, setUserBlock } from '@/api/safety.api.js';
import { useAuthStore } from '@/store/useAuthStore.js';
import { useAppShell } from '@/composables/useAppShell.js';
import { formatTime } from '@/utils/recordLabels.js';
import AppIcon from '@/components/base/AppIcon.vue';
import MediaImage from '@/components/base/MediaImage.vue';
import LoadingState from '@/components/base/LoadingState.vue';
import ErrorState from '@/components/base/ErrorState.vue';
import ReportButton from '@/components/base/ReportButton.vue';

const TIME_GROUP_GAP_MS = 5 * 60 * 1000;

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const { isMobileApp } = useAppShell();
const refreshInbox = inject('refreshInbox', () => {});
const conversationId = String(route.params.conversationId || '');
const conversation = ref(null);
const messages = ref([]);
const loading = ref(true);
const error = ref('');
const sending = ref(false);
const actionError = ref('');
const draft = ref('');
const olderCursor = ref(null);
const loadingOlder = ref(false);
const listRef = ref(null);
const inputRef = ref(null);
const blocked = ref(false);
const editingBlock = ref(false);
const selectedMessage = ref(null);
const actionsOpen = ref(false);
const menuOpen = ref(false);
let pressTimer;
let pressOrigin;
let pollTimer;
let polling = false;
let disposed = false;

const other = computed(() => conversation.value?.other || null);
const otherInitial = computed(
  () => Array.from(other.value?.displayName?.trim() || '饭')[0],
);
const selfInitial = computed(
  () => Array.from(auth.user?.displayName?.trim() || '我')[0],
);
const canSend = computed(
  () => draft.value.trim().length > 0 && !sending.value && !blocked.value,
);

function isMine(message) {
  return message.senderId === auth.user?.id;
}

function parseTimestamp(value) {
  if (!value) return NaN;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : NaN;
}

function formatChatDivider(value) {
  const ms = parseTimestamp(value);
  if (!Number.isFinite(ms)) return formatTime(value);
  const date = new Date(ms);
  const now = new Date();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const timePart = `${hh}:${mm}`;
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) return timePart;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();
  if (isYesterday) return `昨天 ${timePart}`;
  if (date.getFullYear() === now.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日 ${timePart}`;
  }
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${timePart}`;
}

const timeline = computed(() => {
  const rows = [];
  let prev = null;
  let prevMs = NaN;
  for (const message of messages.value) {
    const ms = parseTimestamp(message.createdAt);
    const gapExceeded =
      !prev ||
      !Number.isFinite(ms) ||
      !Number.isFinite(prevMs) ||
      ms - prevMs >= TIME_GROUP_GAP_MS;
    const sameSender =
      Boolean(prev) && !gapExceeded && prev.senderId === message.senderId;
    rows.push({
      message,
      mine: isMine(message),
      showDivider: gapExceeded && Boolean(message.createdAt),
      dividerLabel: gapExceeded ? formatChatDivider(message.createdAt) : '',
      grouped: sameSender,
    });
    prev = message;
    prevMs = ms;
  }
  return rows;
});

function goBackToInbox() {
  const back =
    typeof window !== 'undefined'
      ? String(window.history.state?.back || '')
      : '';
  if (back) {
    const isInboxWithoutChats =
      back.startsWith('/inbox') && !back.includes('tab=chats');
    if (!isInboxWithoutChats) {
      router.back();
      return;
    }
  }
  void router.push({ name: 'inboxView', query: { tab: 'chats' } });
}

function openAuthorProfile() {
  if (!other.value?.id) return;
  menuOpen.value = false;
  void router.push({
    name: 'communityAuthor',
    params: { userId: other.value.id },
  });
}

function resizeComposer() {
  const el = inputRef.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, 108)}px`;
}

watch(draft, () => {
  void nextTick(resizeComposer);
});

function handleComposerKeydown(event) {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  if (isMobileApp.value) return;
  event.preventDefault();
  void send();
}

function openMessageActions(message) {
  cancelPress();
  selectedMessage.value = message;
  actionsOpen.value = true;
}

function cancelPress() {
  window.clearTimeout(pressTimer);
  pressOrigin = null;
}

function startPress(event, message) {
  cancelPress();
  if (event.pointerType === 'mouse' || event.button > 0) return;
  pressOrigin = { x: event.clientX, y: event.clientY };
  pressTimer = window.setTimeout(() => openMessageActions(message), 500);
}

function movePress(event) {
  if (
    pressOrigin &&
    Math.hypot(event.clientX - pressOrigin.x, event.clientY - pressOrigin.y) >
      10
  )
    cancelPress();
}

async function copySelectedMessage() {
  const content = selectedMessage.value?.content;
  if (!content) return;
  try {
    await navigator.clipboard.writeText(content);
    ElMessage.success('已复制');
    actionsOpen.value = false;
  } catch {
    ElMessage.error('暂时无法复制，请选中文字复制');
  }
}

async function load({ quiet = false } = {}) {
  if (!quiet) {
    loading.value = true;
    error.value = '';
  }
  try {
    const [detail, page] = await Promise.all([
      fetchConversation(conversationId),
      fetchConversationMessages(conversationId),
    ]);
    conversation.value = detail;
    if (detail.other?.id) {
      const state = await fetchBlockState(detail.other.id).catch(() => null);
      if (state) blocked.value = state.blocked;
    }
    messages.value = page.items;
    olderCursor.value = page.nextCursor;
    await markRead();
    await nextTick();
    scrollToBottom();
  } catch (failure) {
    if (!quiet) error.value = failure.message || '私信加载失败';
  } finally {
    if (!quiet) loading.value = false;
  }
}

async function markRead() {
  try {
    await markConversationRead(conversationId);
    if (!disposed) refreshInbox();
  } catch {
    /* 已读失败不影响阅读，下次进入会重试。 */
  }
}

function scrollToBottom() {
  const element = listRef.value;
  if (element) element.scrollTop = element.scrollHeight;
}

async function loadOlder() {
  if (!olderCursor.value || loadingOlder.value) return;
  loadingOlder.value = true;
  try {
    const page = await fetchConversationMessages(conversationId, {
      cursor: olderCursor.value,
    });
    messages.value = [...page.items, ...messages.value];
    olderCursor.value = page.nextCursor;
  } catch (failure) {
    actionError.value = failure.message || '更早的消息加载失败';
  } finally {
    loadingOlder.value = false;
  }
}

async function send() {
  const content = draft.value.trim();
  if (!canSend.value) return;
  if (content.length > 1000) {
    actionError.value = '消息不能超过1000字';
    return;
  }
  sending.value = true;
  actionError.value = '';
  try {
    const created = await sendDirectMessage(conversationId, {
      content,
      clientRequestId: crypto.randomUUID(),
    });
    draft.value = '';
    if (!messages.value.some((item) => item.id === created.id)) {
      messages.value = [...messages.value, created];
    }
    await nextTick();
    resizeComposer();
    scrollToBottom();
  } catch (failure) {
    actionError.value = failure.message || '发送失败，请重试';
  } finally {
    sending.value = false;
  }
}

async function poll() {
  if (document.hidden || loading.value || polling || disposed) return;
  polling = true;
  try {
    const page = await fetchConversationMessages(conversationId);
    if (disposed) return;
    const known = new Set(messages.value.map((item) => item.id));
    const incoming = page.items.filter((item) => !known.has(item.id));
    if (incoming.length) {
      messages.value = [...messages.value, ...incoming];
      await markRead();
      await nextTick();
      scrollToBottom();
    }
  } catch {
    /* 轮询失败静默，保留当前消息。 */
  } finally {
    polling = false;
  }
}

async function removeConversation() {
  if (sending.value) return;
  menuOpen.value = false;
  try {
    await hideConversation(conversationId);
    await router.replace({ name: 'inboxView', query: { tab: 'chats' } });
  } catch (failure) {
    ElMessage.error(failure.message || '删除会话失败');
  }
}

async function manageBlock() {
  const id = other.value?.id;
  if (!id || editingBlock.value) return;
  menuOpen.value = false;
  editingBlock.value = true;
  try {
    blocked.value = (await fetchBlockState(id)).blocked;
    const next = !blocked.value;
    const label = next ? '拉黑' : '解除拉黑';
    const confirmed = await ElMessageBox.confirm(
      next ? '拉黑后双方无法继续发送私信。' : '解除你对该用户的私信限制？',
      label,
      { confirmButtonText: label, cancelButtonText: '取消' },
    ).then(
      () => true,
      () => false,
    );
    if (!confirmed) return;
    blocked.value = (await setUserBlock(id, next)).blocked;
    actionError.value = '';
    ElMessage.success(next ? '已拉黑' : '已解除拉黑');
  } catch (failure) {
    actionError.value = failure.message || '无法更新拉黑状态';
  } finally {
    editingBlock.value = false;
  }
}

onMounted(async () => {
  await load();
  if (disposed) return;
  pollTimer = window.setInterval(poll, 4000);
  document.addEventListener('visibilitychange', poll);
});
onUnmounted(() => {
  cancelPress();
  disposed = true;
  window.clearInterval(pollTimer);
  document.removeEventListener('visibilitychange', poll);
});
</script>

<template>
  <section class="chat-page" :class="{ 'is-mobile-app': isMobileApp }">
    <!-- 移动 App 专属单行聊天顶栏（← | 头像 + 昵称 | ⋯） -->
    <header v-if="isMobileApp" class="chat-page__mobile-bar">
      <button
        type="button"
        class="chat-page__nav-btn"
        aria-label="返回消息信箱"
        @click="goBackToInbox"
      >
        <AppIcon name="chevronLeft" />
      </button>
      <button
        type="button"
        class="chat-page__peer-btn"
        :disabled="!other?.id"
        @click="openAuthorProfile"
      >
        <span class="chat-page__peer-avatar">
          <MediaImage
            compact
            :src="other?.avatarUrl || ''"
            :alt="other?.displayName || '对方'"
            :empty="otherInitial"
          />
        </span>
        <span class="chat-page__peer-name">{{
          other?.displayName || '私信'
        }}</span>
      </button>
      <button
        type="button"
        class="chat-page__nav-btn chat-page__more-btn"
        aria-label="会话设置"
        data-testid="chat-more-btn"
        @click="menuOpen = true"
      >
        <span aria-hidden="true">⋯</span>
      </button>
    </header>

    <!-- 桌面端返回与紧凑单行聊天顶栏 -->
    <template v-else>
      <button
        type="button"
        class="chat-page__back"
        @click="router.push({ name: 'inboxView', query: { tab: 'chats' } })"
      >
        <AppIcon name="arrowLeft" class="chat-page__back-icon" />
        <span>返回信箱</span>
      </button>
    </template>

    <LoadingState v-if="loading" />
    <ErrorState v-else-if="error" :description="error" @retry="load" />
    <template v-else>
      <header v-if="!isMobileApp" class="chat-page__head">
        <span class="chat-page__avatar">
          <MediaImage
            compact
            :src="other?.avatarUrl || ''"
            :alt="other?.displayName || '对方'"
            :empty="otherInitial"
          />
        </span>
        <div class="chat-page__head-copy">
          <h1>{{ other?.displayName || '私信' }}</h1>
        </div>
        <div class="chat-page__controls">
          <button type="button" :disabled="editingBlock" @click="manageBlock">
            {{ blocked ? '解除拉黑' : '拉黑管理' }}
          </button>
          <button
            type="button"
            class="chat-page__remove"
            @click="removeConversation"
          >
            删除会话
          </button>
        </div>
      </header>

      <div ref="listRef" class="chat-page__list" aria-live="polite">
        <button
          v-if="olderCursor"
          type="button"
          class="chat-page__older"
          :disabled="loadingOlder"
          @click="loadOlder"
        >
          {{ loadingOlder ? '加载中…' : '查看更早消息' }}
        </button>

        <div v-if="!messages.length" class="chat-page__empty">
          <p>发一句问候，聊聊今天吃什么吧～</p>
        </div>

        <template v-for="entry in timeline" :key="entry.message.id">
          <div v-if="entry.showDivider" class="chat-page__time-divider">
            <time>{{ entry.dividerLabel }}</time>
          </div>
          <div
            class="chat-page__row"
            :class="{ 'is-mine': entry.mine, 'is-grouped': entry.grouped }"
          >
            <span
              class="chat-page__msg-avatar"
              :class="{ 'is-placeholder': entry.grouped }"
              aria-hidden="true"
            >
              <MediaImage
                v-if="!entry.grouped"
                compact
                :src="
                  entry.mine
                    ? auth.user?.avatarUrl || ''
                    : other?.avatarUrl || ''
                "
                alt=""
                :empty="entry.mine ? selfInitial : otherInitial"
              />
            </span>
            <article
              class="chat-page__message"
              :class="{ 'is-mine': entry.mine }"
              tabindex="0"
              aria-haspopup="dialog"
              @contextmenu.prevent="openMessageActions(entry.message)"
              @keydown.enter.prevent="openMessageActions(entry.message)"
              @keydown.shift.f10.prevent="openMessageActions(entry.message)"
              @pointerdown="startPress($event, entry.message)"
              @pointermove="movePress"
              @pointerup="cancelPress"
              @pointercancel="cancelPress"
              @pointerleave="cancelPress"
            >
              <p>{{ entry.message.content }}</p>
            </article>
          </div>
        </template>
      </div>

      <p v-if="actionError" role="alert" class="chat-page__error">
        {{ actionError }}
      </p>

      <div v-if="blocked" class="chat-page__blocked-bar">
        <span>已拉黑该用户，无法发送私信</span>
        <button type="button" :disabled="editingBlock" @click="manageBlock">
          解除拉黑
        </button>
      </div>
      <form v-else class="chat-page__composer" @submit.prevent="send">
        <textarea
          ref="inputRef"
          v-model="draft"
          maxlength="1000"
          rows="1"
          placeholder="发消息…"
          aria-label="私信内容"
          @keydown="handleComposerKeydown"
        ></textarea>
        <button
          type="submit"
          class="chat-page__send"
          :class="{ 'is-ready': canSend }"
          :disabled="!canSend"
        >
          {{ sending ? '发送中' : '发送' }}
        </button>
      </form>
    </template>

    <!-- 移动端右上角「⋯」底部操作抽屉 -->
    <div
      v-if="isMobileApp && menuOpen"
      class="chat-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="会话设置"
      @click.self="menuOpen = false"
    >
      <div class="chat-sheet">
        <div class="chat-sheet__head">
          <strong>{{ other?.displayName || '会话设置' }}</strong>
          <button
            type="button"
            class="chat-sheet__close"
            @click="menuOpen = false"
          >
            关闭
          </button>
        </div>
        <button
          v-if="other?.id"
          type="button"
          class="chat-sheet__item"
          @click="openAuthorProfile"
        >
          查看 TA 的主页
        </button>
        <button
          type="button"
          class="chat-sheet__item"
          :disabled="editingBlock"
          @click="manageBlock"
        >
          {{ blocked ? '解除拉黑' : '拉黑管理' }}
        </button>
        <button
          type="button"
          class="chat-sheet__item is-danger"
          @click="removeConversation"
        >
          删除会话
        </button>
      </div>
    </div>

    <!-- 消息长按 / 右键操作弹窗 -->
    <ElDialog
      v-model="actionsOpen"
      title="消息操作"
      width="min(360px, calc(100vw - 32px))"
      append-to-body
      @closed="selectedMessage = null"
    >
      <template v-if="selectedMessage">
        <p class="chat-page__selected">{{ selectedMessage.content }}</p>
        <p v-if="selectedMessage.createdAt" class="chat-page__selected-time">
          {{ formatTime(selectedMessage.createdAt) }}
        </p>
        <div class="chat-page__dialog-actions">
          <button
            type="button"
            class="chat-page__dialog-btn"
            @click="copySelectedMessage"
          >
            复制
          </button>
          <ReportButton
            v-if="!isMine(selectedMessage)"
            target-type="message"
            :target-id="selectedMessage.id"
          />
        </div>
      </template>
    </ElDialog>
  </section>
</template>

<style scoped>
.chat-page {
  display: flex;
  max-width: 780px;
  min-height: 74vh;
  margin: 16px auto;
  flex-direction: column;
  padding: 0 12px 16px;
}

.chat-page__back {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  align-self: flex-start;
  margin-bottom: 10px;
  padding: 4px 0;
  border: none;
  background: none;
  color: var(--ft-color-primary);
  font-weight: 700;
  line-height: 1.2;
  cursor: pointer;
}

.chat-page__back-icon {
  width: 15px;
  height: 15px;
}

/* 桌面端单行清爽会话栏 */
.chat-page__head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border: 1px solid var(--ft-border-subtle);
  border-bottom: 0;
  border-radius: 16px 16px 0 0;
  background: var(--zine-paper-card);
}

.chat-page__avatar {
  flex: 0 0 38px;
  width: 38px;
  height: 38px;
  overflow: hidden;
  border: 1px solid var(--ft-border-subtle);
  border-radius: 50%;
}

.chat-page__avatar :deep(.media-image) {
  width: 100%;
  height: 100%;
  min-height: 0;
}

.chat-page__head-copy {
  flex: 1;
  min-width: 0;
}

.chat-page__head h1 {
  margin: 0;
  font-size: 17px;
  font-weight: 800;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chat-page__controls {
  display: flex;
  align-items: center;
  gap: 8px;
}

.chat-page__controls button {
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid var(--ft-border-control);
  border-radius: 999px;
  background: var(--zine-paper-card-alt);
  color: var(--ft-color-text-muted);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition:
    border-color var(--ft-transition-fast),
    color var(--ft-transition-fast);
}

.chat-page__controls button:hover {
  border-color: var(--ft-color-primary);
  color: var(--ft-color-primary);
}

/* 柔和聊天气泡画布 */
.chat-page__list {
  display: flex;
  min-height: 380px;
  max-height: 60vh;
  flex: 1;
  flex-direction: column;
  overflow-y: auto;
  padding: 16px 14px 18px;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card-alt);
  overscroll-behavior: contain;
}

.chat-page__older {
  align-self: center;
  margin-bottom: 12px;
  padding: 5px 14px;
  border: 1px solid var(--ft-border-subtle);
  border-radius: 999px;
  background: var(--zine-paper-card);
  color: var(--ft-color-text-muted);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.chat-page__empty {
  margin: auto;
  text-align: center;
  color: var(--ft-color-text-muted);
  font-size: 13.5px;
}

.chat-page__empty p {
  margin: 0;
  padding: 8px 16px;
  border-radius: 999px;
  background: rgb(var(--ft-overlay-paper-rgb) / 72%);
}

/* 居中轻时间分割线（同 5 分钟自动聚合，不在气泡内重复刷时间） */
.chat-page__time-divider {
  display: flex;
  justify-content: center;
  margin: 14px 0 10px;
}

.chat-page__time-divider:first-child {
  margin-top: 2px;
}

.chat-page__time-divider time {
  padding: 2px 10px;
  border-radius: 999px;
  background: rgb(58 36 24 / 7%);
  color: var(--ft-color-text-muted);
  font-size: 11px;
  line-height: 1.5;
}

:global(html[data-theme='dark']) .chat-page__time-divider time {
  background: rgb(255 250 240 / 8%);
}

/* 聊天气泡行：外侧头像 + 气泡 */
.chat-page__row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 12px;
}

.chat-page__row:first-child,
.chat-page__time-divider + .chat-page__row {
  margin-top: 4px;
}

.chat-page__row.is-grouped {
  margin-top: 5px;
}

.chat-page__row.is-mine {
  flex-direction: row-reverse;
}

.chat-page__msg-avatar {
  flex: 0 0 36px;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  overflow: hidden;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card);
}

.chat-page__msg-avatar.is-placeholder {
  visibility: hidden;
  border-color: transparent;
  background: transparent;
}

.chat-page__msg-avatar :deep(.media-image) {
  width: 100%;
  height: 100%;
  min-height: 0;
  font-size: 14px;
  font-weight: 700;
}

.chat-page__message {
  max-width: min(74%, 440px);
  padding: 10px 14px;
  border: 1px solid var(--ft-border-subtle);
  border-radius: 4px 16px 16px 16px;
  background: var(--zine-paper-card);
  color: var(--ft-color-text);
  box-shadow: 0 1px 2px rgb(58 36 24 / 6%);
  outline: none;
  cursor: pointer;
}

.chat-page__message:focus-visible {
  box-shadow: 0 0 0 2px var(--ft-color-primary);
}

.chat-page__message.is-mine {
  border-color: transparent;
  border-radius: 16px 4px 16px 16px;
  background: var(--ft-color-primary);
  color: #fff;
  box-shadow: 0 1px 3px rgb(201 52 30 / 22%);
}

.chat-page__message p {
  margin: 0;
  font-size: 15px;
  line-height: 1.5;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.chat-page__error {
  margin: 0;
  padding: 6px 14px;
  font-size: 12.5px;
  color: var(--ft-color-primary);
  background: var(--zine-paper-card);
  border-inline: 1px solid var(--ft-border-subtle);
}

.chat-page__blocked-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--ft-border-subtle);
  border-top: 0;
  border-radius: 0 0 16px 16px;
  background: var(--zine-paper-card);
  font-size: 13px;
  color: var(--ft-color-text-muted);
}

.chat-page__blocked-bar button {
  min-height: 34px;
  padding: 0 14px;
  border: 1px solid var(--ft-color-primary);
  border-radius: 999px;
  background: var(--zine-stamp-red-soft);
  color: var(--ft-color-primary);
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
}

/* 单行自适应胶囊输入栏 */
.chat-page__composer {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--ft-border-subtle);
  border-top: 1px solid var(--ft-border-subtle);
  border-radius: 0 0 16px 16px;
  background: var(--zine-paper-card);
}

.chat-page__composer textarea {
  flex: 1;
  min-width: 0;
  min-height: 38px;
  max-height: 108px;
  box-sizing: border-box;
  resize: none;
  padding: 8px 14px;
  border: 1px solid var(--ft-border-control);
  border-radius: 20px;
  background: var(--zine-paper-card-alt);
  color: var(--ft-color-text);
  font: inherit;
  font-size: 15px;
  line-height: 1.45;
  overflow-y: auto;
  scrollbar-width: none;
}

.chat-page__composer textarea::-webkit-scrollbar {
  display: none;
}

.chat-page__composer textarea:focus {
  outline: none;
  border-color: var(--ft-color-primary);
  background: var(--zine-paper-card);
}

.chat-page__send {
  flex: none;
  height: 38px;
  min-width: 66px;
  padding: 0 16px;
  border: 0;
  border-radius: 19px;
  background: var(--ft-border-control);
  color: var(--ft-color-text-muted);
  font-size: 14px;
  font-weight: 700;
  cursor: not-allowed;
  transition:
    background var(--ft-transition-fast),
    color var(--ft-transition-fast);
}

.chat-page__send.is-ready {
  background: var(--ft-color-primary);
  color: #fff;
  cursor: pointer;
}

.chat-page__selected {
  margin: 0 0 6px;
  max-height: 160px;
  overflow-y: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 14px;
  line-height: 1.5;
}

.chat-page__selected-time {
  margin: 0 0 14px;
  font-size: 12px;
  color: var(--ft-color-text-muted);
}

.chat-page__dialog-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.chat-page__dialog-btn {
  min-height: 38px;
  padding: 0 16px;
  border: 1px solid var(--ft-border-control);
  border-radius: 10px;
  background: var(--zine-paper-card-alt);
  color: var(--ft-color-text);
  font-weight: 700;
  cursor: pointer;
}

/* 移动 App 专属单行顶栏 + 全屏原生聊天布局 */
.chat-page__mobile-bar {
  flex: none;
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr) 48px;
  align-items: center;
  min-height: 50px;
  padding: var(--app-mobile-safe-top) max(6px, var(--app-mobile-safe-right)) 0
    max(6px, var(--app-mobile-safe-left));
  border-bottom: 1px solid var(--ft-border-subtle);
  background: rgb(var(--ft-overlay-paper-rgb) / 96%);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
}

.chat-page__nav-btn {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: var(--ft-color-text);
  cursor: pointer;
}

.chat-page__nav-btn :deep(svg) {
  width: 22px;
  height: 22px;
}

.chat-page__more-btn {
  font-size: 20px;
  font-weight: 800;
  letter-spacing: 1px;
}

.chat-page__peer-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-width: 0;
  min-height: 44px;
  padding: 0 6px;
  border: 0;
  background: transparent;
  color: var(--ft-color-text);
  cursor: pointer;
}

.chat-page__peer-avatar {
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  overflow: hidden;
  border: 1px solid var(--ft-border-subtle);
}

.chat-page__peer-avatar :deep(.media-image) {
  width: 100%;
  height: 100%;
  min-height: 0;
  font-size: 12px;
  font-weight: 700;
}

.chat-page__peer-name {
  font-family: var(--ft-font-family-title);
  font-size: 16px;
  font-weight: 800;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chat-page.is-mobile-app {
  max-width: none;
  min-height: 0;
  height: 100dvh;
  margin: 0;
  padding: 0;
}

.chat-page.is-mobile-app .chat-page__list {
  flex: 1;
  min-height: 0;
  max-height: none;
  border: 0;
  padding: 12px 12px 16px;
  scrollbar-width: none;
}

.chat-page.is-mobile-app .chat-page__list::-webkit-scrollbar {
  display: none;
}

.chat-page.is-mobile-app .chat-page__error {
  border-inline: 0;
}

.chat-page.is-mobile-app .chat-page__blocked-bar,
.chat-page.is-mobile-app .chat-page__composer {
  border-inline: 0;
  border-bottom: 0;
  border-radius: 0;
  padding: 8px max(12px, var(--app-mobile-safe-right))
    calc(8px + var(--app-mobile-safe-bottom))
    max(12px, var(--app-mobile-safe-left));
  background: rgb(var(--ft-overlay-paper-rgb) / 96%);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
}

/* 底部会话设置抽屉 */
.chat-sheet-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: flex-end;
  background: rgb(20 12 8 / 45%);
}

.chat-sheet {
  width: 100%;
  padding: 14px 16px calc(16px + var(--app-mobile-safe-bottom));
  border-radius: 18px 18px 0 0;
  background: var(--zine-paper-card);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.chat-sheet__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--ft-border-subtle);
  font-size: 15px;
}

.chat-sheet__close {
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid var(--ft-border-control);
  border-radius: 999px;
  background: var(--zine-paper-card-alt);
  color: var(--ft-color-text-muted);
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}

.chat-sheet__item {
  width: 100%;
  min-height: 46px;
  border: 1px solid var(--ft-border-subtle);
  border-radius: 12px;
  background: var(--zine-paper-card-alt);
  color: var(--ft-color-text);
  font-size: 15px;
  font-weight: 700;
  cursor: pointer;
}

.chat-sheet__item.is-danger {
  color: var(--ft-color-danger, var(--ft-color-primary));
  border-color: rgb(201 52 30 / 28%);
  background: var(--zine-stamp-red-soft);
}
</style>
