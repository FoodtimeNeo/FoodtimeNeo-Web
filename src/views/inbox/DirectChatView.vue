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
import { getActivePinia } from 'pinia';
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
import { useInboxStore } from '@/store/useInboxStore.js';
import { useAppShell } from '@/composables/useAppShell.js';
import { sharedDirectMessageSocket } from '@/services/directMessageSocket.js';
import { formatTime } from '@/utils/recordLabels.js';
import AppIcon from '@/components/base/AppIcon.vue';
import MediaImage from '@/components/base/MediaImage.vue';
import LoadingState from '@/components/base/LoadingState.vue';
import ErrorState from '@/components/base/ErrorState.vue';
import ReportButton from '@/components/base/ReportButton.vue';

const TIME_GROUP_GAP_MS = 5 * 60 * 1000;
const QUICK_EMOJIS = [
  '😋',
  '🤤',
  '🍲',
  '🍜',
  '🍚',
  '🥟',
  '🍗',
  '🧋',
  '☕',
  '🔥',
  '❤️',
  '👍',
  '✨',
  '🎉',
  '🙏',
];
const ICEBREAKERS = [
  {
    key: 'treasure',
    tone: 'is-warm',
    badge: '口碑推荐',
    title: '宝藏窗口问问',
    desc: '最近哪个食堂窗口最惊艳，有没有闭眼冲的菜？',
    text: '最近哪个食堂窗口最惊艳，有没有闭眼冲的菜？',
  },
  {
    key: 'today',
    tone: 'is-stone',
    badge: '干饭灵感',
    title: '今天吃点啥',
    desc: '今天正纠结吃什么，求推荐一道你吃过最香的菜～',
    text: '今天正纠结吃什么，求推荐一道你吃过最香的菜～',
  },
  {
    key: 'buddy',
    tone: 'is-slate',
    badge: '约饭搭子',
    title: '拼饭一起吃',
    desc: '待会儿方不方便一起去食堂干饭，或者互相探探新窗口？',
    text: '待会儿方不方便一起去食堂干饭，或者互相探探新窗口？',
  },
  {
    key: 'taste',
    tone: 'is-sage',
    badge: '真实测评',
    title: '口味与分量',
    desc: '想问下你分享过的那道菜分量足不足、偏甜还是偏辣呀？',
    text: '想问下你分享过的那道菜分量足不足、偏甜还是偏辣呀？',
  },
];

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const inbox = getActivePinia() ? useInboxStore() : null;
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
const emojiOpen = ref(false);
const promptsOpen = ref(false);
const wsStatus = ref(sharedDirectMessageSocket.status());
let pressTimer;
let pressOrigin;
let syncing = false;
let disposed = false;
let unsubscribeWs = () => {};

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
const connectionCaption = computed(() => {
  if (wsStatus.value === 'connected') {
    return 'WebSocket 双向实时连接中 · 按发送时间排序';
  }
  if (wsStatus.value === 'connecting' || wsStatus.value === 'reconnecting') {
    return '正在建立实时连接（发送自动回退 HTTPS）';
  }
  return '实时通道待命 · 长按或右键消息可复制与举报';
});

function isMine(message) {
  return message.senderId === auth.user?.id;
}

function messageTimestampMs(message) {
  const numeric = Number(message?.sentAtMs);
  if (Number.isFinite(numeric) && numeric > 0) return numeric;
  if (message?.createdAt) {
    const parsed = Date.parse(message.createdAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function mergeAndSortMessages(incoming) {
  const merged = new Map();
  for (const item of messages.value) {
    if (item?.id) merged.set(item.id, item);
  }
  for (const item of incoming) {
    if (item?.id) merged.set(item.id, item);
  }
  return Array.from(merged.values()).sort((a, b) => {
    const diff = messageTimestampMs(a) - messageTimestampMs(b);
    return diff !== 0 ? diff : String(a.id).localeCompare(String(b.id));
  });
}

function formatClockTime(message) {
  const ms = messageTimestampMs(message);
  if (!ms) return '';
  const date = new Date(ms);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatChatDivider(message) {
  const ms = messageTimestampMs(message);
  if (!ms) return formatTime(message?.createdAt);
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
  let prevMs = 0;
  for (const message of messages.value) {
    const ms = messageTimestampMs(message);
    const gapExceeded =
      !prev || ms <= 0 || prevMs <= 0 || ms - prevMs >= TIME_GROUP_GAP_MS;
    const sameSender =
      Boolean(prev) && !gapExceeded && prev.senderId === message.senderId;
    rows.push({
      message,
      mine: isMine(message),
      showDivider: gapExceeded && ms > 0,
      dividerLabel: gapExceeded && ms > 0 ? formatChatDivider(message) : '',
      timeLabel: formatClockTime(message),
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

function applyPromptText(text) {
  draft.value = text;
  emojiOpen.value = false;
  promptsOpen.value = false;
  void nextTick(() => {
    resizeComposer();
    inputRef.value?.focus();
  });
}

function appendEmoji(emoji) {
  const current = draft.value || '';
  if (current.length + emoji.length <= 1000) {
    draft.value = current + emoji;
  }
  emojiOpen.value = false;
  void nextTick(() => {
    resizeComposer();
    inputRef.value?.focus();
  });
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
    messages.value = mergeAndSortMessages(page.items);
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
    if (!sharedDirectMessageSocket.markRead(conversationId)) {
      await markConversationRead(conversationId);
    }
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
    messages.value = mergeAndSortMessages(page.items);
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
  emojiOpen.value = false;
  promptsOpen.value = false;
  const clientRequestId = crypto.randomUUID();
  try {
    let created = null;
    if (sharedDirectMessageSocket.isOpen()) {
      try {
        created = await sharedDirectMessageSocket.sendMessage({
          conversationId,
          content,
          clientRequestId,
        });
      } catch (wsFailure) {
        if (wsFailure?.code) throw wsFailure;
        created = null;
      }
    }
    if (!created) {
      created = await sendDirectMessage(conversationId, {
        content,
        clientRequestId,
      });
    }
    draft.value = '';
    messages.value = mergeAndSortMessages([created]);
    await nextTick();
    resizeComposer();
    scrollToBottom();
  } catch (failure) {
    actionError.value = failure.message || '发送失败，请重试';
  } finally {
    sending.value = false;
  }
}

async function syncCatchUp() {
  if (document.hidden || loading.value || syncing || disposed) return;
  syncing = true;
  try {
    const page = await fetchConversationMessages(conversationId);
    if (disposed) return;
    const prevCount = messages.value.length;
    const sorted = mergeAndSortMessages(page.items);
    const added = sorted.length > prevCount;
    messages.value = sorted;
    if (added) {
      await markRead();
      await nextTick();
      scrollToBottom();
    }
  } catch {
    /* 同步失败静默，保留当前消息。 */
  } finally {
    syncing = false;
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

function handleWsEvent(type, payload) {
  if (disposed) return;
  if (type === 'status') {
    wsStatus.value = payload;
    return;
  }
  if (type === 'connected') {
    wsStatus.value = 'connected';
    void syncCatchUp();
    return;
  }
  if (type === 'message') {
    const incoming = payload?.message;
    if (!incoming || incoming.conversationId !== conversationId) return;
    const known = messages.value.some((m) => m.id === incoming.id);
    messages.value = mergeAndSortMessages([incoming]);
    if (!known) {
      if (incoming.senderId !== auth.user?.id) {
        void markRead();
      } else if (inbox) {
        refreshInbox();
      }
      void nextTick().then(scrollToBottom);
    }
  }
}

onMounted(async () => {
  unsubscribeWs = sharedDirectMessageSocket.subscribe(handleWsEvent);
  if (auth.user?.id && typeof WebSocket === 'function') {
    sharedDirectMessageSocket.start();
  }
  await load();
  if (disposed) return;
  document.addEventListener('visibilitychange', syncCatchUp);
});

onUnmounted(() => {
  cancelPress();
  disposed = true;
  unsubscribeWs();
  document.removeEventListener('visibilitychange', syncCatchUp);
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
        <span
          v-if="wsStatus === 'connected'"
          class="chat-page__live-dot"
          title="WebSocket 实时连接中"
        ></span>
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

    <template v-else>
      <header class="chat-page__head">
        <button
          type="button"
          class="chat-page__head-back"
          aria-label="返回信箱"
          @click="router.push({ name: 'inboxView', query: { tab: 'chats' } })"
        >
          <AppIcon name="chevronLeft" />
        </button>
        <button
          type="button"
          class="chat-page__head-peer"
          :disabled="!other?.id"
          @click="openAuthorProfile"
        >
          <span class="chat-page__avatar">
            <MediaImage
              compact
              :src="other?.avatarUrl || ''"
              :alt="other?.displayName || '对方'"
              :empty="otherInitial"
            />
          </span>
          <span class="chat-page__head-copy">
            <h1>{{ other?.displayName || '私信' }}</h1>
            <small class="chat-page__head-status">{{
              wsStatus === 'connected' ? '实时在线' : '按时间顺序显示'
            }}</small>
          </span>
        </button>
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
    </template>

    <LoadingState v-if="loading" />
    <ErrorState v-else-if="error" :description="error" @retry="load" />
    <template v-else>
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

        <!-- 小红书风空会话欢迎与校园干饭快捷破冰区（发出第一条消息后自动隐藏） -->
        <div v-if="!messages.length" class="chat-welcome">
          <div class="chat-welcome__avatar">
            <MediaImage
              compact
              :src="other?.avatarUrl || ''"
              :alt="other?.displayName || '对方'"
              :empty="otherInitial"
            />
          </div>
          <p class="chat-welcome__intro">
            你好，我是
            <strong>{{ other?.displayName || '同学' }}</strong
            >。买饭纠结、想探新窗口或找饭搭子，都可以发句消息聊聊～
          </p>
          <div class="chat-welcome__grid">
            <button
              v-for="item in ICEBREAKERS"
              :key="item.key"
              type="button"
              class="chat-welcome__card"
              :class="item.tone"
              @click="applyPromptText(item.text)"
            >
              <span class="chat-welcome__badge">{{ item.badge }}</span>
              <strong>{{ item.title }}</strong>
              <span>{{ item.desc }}</span>
            </button>
          </div>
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
            <div class="chat-page__msg-col" :class="{ 'is-mine': entry.mine }">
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
              <time
                v-if="entry.timeLabel"
                class="chat-page__msg-time"
                :datetime="entry.message.createdAt || undefined"
                >{{ entry.timeLabel }}</time
              >
            </div>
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
      <div v-else class="chat-page__dock">
        <div
          v-if="emojiOpen"
          class="chat-popover"
          role="group"
          aria-label="快捷表情"
        >
          <button
            v-for="emoji in QUICK_EMOJIS"
            :key="emoji"
            type="button"
            class="chat-popover__emoji"
            @click="appendEmoji(emoji)"
          >
            {{ emoji }}
          </button>
        </div>
        <div
          v-else-if="promptsOpen"
          class="chat-popover chat-popover--prompts"
          role="group"
          aria-label="快捷话题"
        >
          <button
            v-for="item in ICEBREAKERS"
            :key="item.key"
            type="button"
            class="chat-popover__prompt"
            @click="applyPromptText(item.text)"
          >
            <strong>{{ item.title }}</strong>
            <span>{{ item.desc }}</span>
          </button>
        </div>

        <form class="chat-page__composer" @submit.prevent="send">
          <div class="chat-page__capsule">
            <button
              type="button"
              class="chat-page__capsule-icon"
              :class="{ 'is-active': emojiOpen }"
              aria-label="表情"
              @click="
                emojiOpen = !emojiOpen;
                promptsOpen = false;
              "
            >
              <AppIcon name="smile" />
            </button>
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
              type="button"
              class="chat-page__capsule-icon"
              :class="{ 'is-active': promptsOpen }"
              aria-label="快捷话题"
              @click="
                promptsOpen = !promptsOpen;
                emojiOpen = false;
              "
            >
              <AppIcon name="plus" />
            </button>
            <button
              type="submit"
              class="chat-page__send"
              :class="{ 'is-ready': canSend }"
              :disabled="!canSend"
            >
              {{ sending ? '发送中' : '发送' }}
            </button>
          </div>
          <p class="chat-page__hint">{{ connectionCaption }}</p>
        </form>
      </div>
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
  min-height: 76vh;
  margin: 12px auto;
  flex-direction: column;
  padding: 0 12px 12px;
}

/* 小红书风无边框顶部栏 */
.chat-page__head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 6px 12px;
}

.chat-page__head-back {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--ft-color-text);
  cursor: pointer;
}

.chat-page__head-back :deep(svg) {
  width: 22px;
  height: 22px;
}

.chat-page__head-peer {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex: 1;
  min-width: 0;
  border: 0;
  padding: 2px 4px;
  text-align: left;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.chat-page__avatar {
  flex: 0 0 36px;
  width: 36px;
  height: 36px;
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
  display: grid;
  gap: 1px;
  min-width: 0;
}

.chat-page__head h1 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 800;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chat-page__head-status {
  font-size: 11px;
  color: var(--ft-color-text-muted);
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
  font-size: 12px;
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

/* 干净沉浸聊天画布 */
.chat-page__list {
  display: flex;
  min-height: 400px;
  max-height: 64vh;
  flex: 1;
  flex-direction: column;
  overflow-y: auto;
  padding: 16px 14px 20px;
  border-radius: 20px 20px 0 0;
  background: var(--ft-color-bg-soft);
  border: 1px solid var(--ft-border-subtle);
  border-bottom: 0;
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

/* 小红书风欢迎区 + 2x2 校园破冰卡片 */
.chat-welcome {
  display: grid;
  gap: 14px;
  max-width: 520px;
  width: 100%;
  margin: auto;
  padding: 14px 4px;
}

.chat-welcome__avatar {
  width: 52px;
  height: 52px;
  border-radius: 18px;
  overflow: hidden;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card);
  box-shadow: var(--ft-shadow-card);
}

.chat-welcome__avatar :deep(.media-image) {
  width: 100%;
  height: 100%;
  min-height: 0;
  font-size: 20px;
  font-weight: 800;
}

.chat-welcome__intro {
  margin: 0;
  font-size: 15.5px;
  line-height: 1.55;
  color: var(--ft-color-text);
}

.chat-welcome__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.chat-welcome__card {
  display: grid;
  gap: 6px;
  align-content: start;
  padding: 14px 14px 16px;
  border: 1px solid var(--ft-border-subtle);
  border-radius: 18px;
  text-align: left;
  cursor: pointer;
  background: var(--zine-paper-card);
  color: var(--ft-color-text);
  transition: transform var(--ft-transition-fast);
}

.chat-welcome__card:hover {
  transform: translateY(-1px);
  border-color: var(--ft-border-control);
}

.chat-welcome__card.is-warm {
  background: linear-gradient(155deg, #fce7a8 0%, #f5d882 100%);
  color: #3a2418;
  border-color: transparent;
}

.chat-welcome__card.is-stone {
  background: var(--zine-paper-card);
}

.chat-welcome__card.is-slate {
  background: linear-gradient(
    155deg,
    rgb(63 114 145 / 14%) 0%,
    var(--zine-paper-card) 88%
  );
}

.chat-welcome__card.is-sage {
  background: linear-gradient(
    155deg,
    rgb(91 122 58 / 18%) 0%,
    var(--zine-paper-card) 88%
  );
}

:global(html[data-theme='dark']) .chat-welcome__card.is-warm {
  background: linear-gradient(155deg, #745d28 0%, #4e3f1c 100%);
  color: #fff6dc;
}

.chat-welcome__badge {
  font-size: 11px;
  font-weight: 700;
  opacity: 0.72;
}

.chat-welcome__card strong {
  font-size: 14.5px;
  font-weight: 800;
}

.chat-welcome__card span:last-child {
  font-size: 12px;
  line-height: 1.45;
  opacity: 0.78;
}

/* 居中时间分割 */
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

/* 气泡行与独立消息时间戳 */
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
  flex: 0 0 34px;
  width: 34px;
  height: 34px;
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
  font-size: 13px;
  font-weight: 700;
}

.chat-page__msg-col {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  max-width: min(76%, 460px);
  gap: 3px;
}

.chat-page__msg-col.is-mine {
  align-items: flex-end;
}

.chat-page__message {
  padding: 10px 14px;
  border: 1px solid var(--ft-border-subtle);
  border-radius: 6px 18px 18px 18px;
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
  border-radius: 18px 6px 18px 18px;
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

.chat-page__msg-time {
  padding: 0 4px;
  font-size: 10.5px;
  color: var(--ft-color-text-muted);
  opacity: 0.78;
}

.chat-page__error {
  margin: 0;
  padding: 6px 14px;
  font-size: 12.5px;
  color: var(--ft-color-primary);
  background: var(--ft-color-bg-soft);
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
  border-radius: 0 0 20px 20px;
  background: var(--ft-color-bg-soft);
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

/* 底部小红书胶囊输入框 */
.chat-page__dock {
  position: relative;
}

.chat-popover {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 10px 12px;
  background: var(--zine-paper-card);
  border-inline: 1px solid var(--ft-border-subtle);
  border-top: 1px solid var(--ft-border-subtle);
}

.chat-popover__emoji {
  width: 38px;
  height: 38px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  font-size: 20px;
  cursor: pointer;
}

.chat-popover__emoji:hover {
  background: var(--zine-paper-card-alt);
}

.chat-popover--prompts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.chat-popover__prompt {
  display: grid;
  gap: 3px;
  padding: 9px 11px;
  border: 1px solid var(--ft-border-subtle);
  border-radius: 12px;
  background: var(--zine-paper-card-alt);
  text-align: left;
  cursor: pointer;
  color: var(--ft-color-text);
}

.chat-popover__prompt strong {
  font-size: 12.5px;
}

.chat-popover__prompt span {
  font-size: 11px;
  color: var(--ft-color-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chat-page__composer {
  display: grid;
  gap: 6px;
  padding: 10px 12px 10px;
  border: 1px solid var(--ft-border-subtle);
  border-top: 0;
  border-radius: 0 0 20px 20px;
  background: var(--ft-color-bg-soft);
}

.chat-page__capsule {
  display: flex;
  align-items: flex-end;
  gap: 6px;
  padding: 5px 6px;
  border: 1px solid var(--ft-border-control);
  border-radius: 26px;
  background: var(--zine-paper-card-alt);
}

.chat-page__capsule:focus-within {
  border-color: var(--ft-color-primary);
}

.chat-page__capsule-icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--ft-color-text-muted);
  cursor: pointer;
}

.chat-page__capsule-icon.is-active,
.chat-page__capsule-icon:hover {
  color: var(--ft-color-primary);
  background: rgb(58 36 24 / 6%);
}

.chat-page__capsule-icon :deep(svg) {
  width: 19px;
  height: 19px;
}

.chat-page__capsule textarea {
  flex: 1;
  min-width: 0;
  min-height: 34px;
  max-height: 108px;
  box-sizing: border-box;
  resize: none;
  padding: 6px 4px;
  border: 0;
  background: transparent;
  color: var(--ft-color-text);
  font: inherit;
  font-size: 15px;
  line-height: 1.45;
  overflow-y: auto;
  scrollbar-width: none;
}

.chat-page__capsule textarea:focus {
  outline: none;
}

.chat-page__capsule textarea::-webkit-scrollbar {
  display: none;
}

.chat-page__send {
  flex: none;
  height: 34px;
  min-width: 56px;
  padding: 0 14px;
  border: 0;
  border-radius: 999px;
  background: var(--ft-border-control);
  color: var(--ft-color-text-muted);
  font-size: 13px;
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

.chat-page__hint {
  margin: 0;
  text-align: center;
  font-size: 10.5px;
  color: var(--ft-color-text-muted);
  opacity: 0.72;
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

/* 移动 App 专属单行顶栏 + 全屏小红书风格布局 */
.chat-page__mobile-bar {
  flex: none;
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr) 48px;
  align-items: center;
  min-height: 50px;
  padding: var(--app-mobile-safe-top) max(6px, var(--app-mobile-safe-right)) 0
    max(6px, var(--app-mobile-safe-left));
  background: var(--ft-color-bg-soft);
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

.chat-page__live-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--ft-color-accent);
  flex: none;
}

.chat-page.is-mobile-app {
  max-width: none;
  min-height: 0;
  height: 100dvh;
  margin: 0;
  padding: 0;
  background: var(--ft-color-bg-soft);
}

.chat-page.is-mobile-app .chat-page__list {
  flex: 1;
  min-height: 0;
  max-height: none;
  border: 0;
  border-radius: 0;
  padding: 10px 14px 16px;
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
  border: 0;
  border-radius: 0;
  padding: 8px max(12px, var(--app-mobile-safe-right))
    calc(8px + var(--app-mobile-safe-bottom))
    max(12px, var(--app-mobile-safe-left));
  background: var(--ft-color-bg-soft);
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
