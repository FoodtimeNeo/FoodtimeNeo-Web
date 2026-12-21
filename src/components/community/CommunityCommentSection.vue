<script setup>
import { ref, watch, nextTick, onUnmounted } from 'vue';
import { ElMessage } from 'element-plus';
import { useCommunityRemoval } from '@/composables/useCommunityRemoval.js';
import {
  fetchRootComments,
  fetchCommentReplies,
  createPostComment,
  fetchCommentStatus,
} from '@/api/community.api.js';
import CommunityCommentItem from './CommunityCommentItem.vue';
import LoadingState from '@/components/base/LoadingState.vue';
const props = defineProps({
  postId: { type: String, required: true },
  embedded: Boolean,
  focusCommentId: { type: String, default: '' },
  focusRootId: { type: String, default: '' },
});
const emit = defineEmits(['changed', 'replyTargetChange']);
const { remove: removeContent, removing, outcome } = useCommunityRemoval();
const roots = ref([]),
  threads = ref({}),
  hasMore = ref(false),
  cursor = ref(null);
const loading = ref(false),
  submitting = ref(false),
  error = ref(''),
  draft = ref(''),
  target = ref(null),
  input = ref(null),
  sectionRef = ref(null);
let epoch = 0,
  requestId = crypto.randomUUID(),
  payloadKey = '';
onUnmounted(() => {
  epoch++;
});
// 重新获取已展开的范围，继续使用服务端游标；不把长讨论收回第一页。
async function loadedPage(fetchPage, count) {
  const items = [];
  let page;
  do {
    page = await fetchPage({
      size: Math.min(100, count - items.length),
      cursor: page?.nextCursor,
    });
    items.push(...page.items);
  } while (page.hasMore && items.length < count);
  return { ...page, items };
}
let focusing = false;
async function focusComment() {
  const id = props.focusCommentId;
  if (!id || !sectionRef.value || focusing) return;
  focusing = true;
  try {
    await ensureFocusedLoaded(id);
    await nextTick();
    const element = Array.from(
      sectionRef.value.querySelectorAll('[data-comment-id]'),
    ).find((node) => node.dataset.commentId === id);
    if (!element) return;
    element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    element.classList.add('is-highlighted');
    window.setTimeout(() => element.classList.remove('is-highlighted'), 2600);
  } finally {
    focusing = false;
  }
}

/** 深链可能指向未加载的楼层或回复：按需再翻页，找到后由 focusComment 定位。 */
async function ensureFocusedLoaded(id) {
  const rootId = props.focusRootId;
  const version = epoch;
  if (!rootId) return;
  if (!roots.value.length) {
    const page = await fetchRootComments(props.postId);
    if (version !== epoch) return;
    roots.value = page.items;
    cursor.value = page.nextCursor;
    hasMore.value = page.hasMore;
    await Promise.all(
      page.items
        .filter((root) => root.status === 'approved')
        .map((root) => replies(root, false, version)),
    );
    if (version !== epoch) return;
  }
  let guard = 0;
  while (
    version === epoch &&
    !roots.value.some((root) => root.id === rootId) &&
    hasMore.value &&
    guard++ < 10
  ) {
    const page = await fetchRootComments(props.postId, {
      cursor: cursor.value,
    });
    if (version !== epoch) return;
    roots.value = [...roots.value, ...page.items];
    cursor.value = page.nextCursor;
    hasMore.value = page.hasMore;
    await Promise.all(
      page.items
        .filter((root) => root.status === 'approved')
        .map((root) => replies(root, false, version)),
    );
  }
  if (version !== epoch || id === rootId) return;
  const root = roots.value.find((item) => item.id === rootId);
  if (!root) return;
  guard = 0;
  while (
    version === epoch &&
    !(threads.value[rootId]?.items || []).some(
      (comment) => comment.id === id,
    ) &&
    threads.value[rootId]?.hasMore &&
    guard++ < 20
  ) {
    await replies(root, true, version);
  }
}

async function replies(root, more = false, version = epoch, preserve = false) {
  const prior = threads.value[root.id];
  const postId = props.postId;
  const fetchPage = (params) => fetchCommentReplies(postId, root.id, params);
  const page =
    preserve && prior
      ? await loadedPage(
          fetchPage,
          Math.max(3, prior.items.length + (prior.hasMore ? 0 : 1)),
        )
      : await fetchPage({
          size: more ? 20 : 3,
          cursor: more ? prior?.nextCursor : undefined,
        });
  if (version !== epoch) return;
  threads.value[root.id] = {
    ...page,
    items: more ? [...(prior?.items || []), ...page.items] : page.items,
  };
}
async function load(more = false, preserve = false, newRoot = false) {
  if (loading.value) return;
  const version = epoch;
  loading.value = true;
  error.value = '';
  try {
    const postId = props.postId;
    const page = preserve
      ? await loadedPage(
          (params) => fetchRootComments(postId, params),
          Math.max(20, roots.value.length + (newRoot ? 1 : 0)),
        )
      : await fetchRootComments(postId, {
          cursor: more ? cursor.value : undefined,
        });
    if (version !== epoch) return;
    roots.value = more ? [...roots.value, ...page.items] : page.items;
    cursor.value = page.nextCursor;
    hasMore.value = page.hasMore;
    await Promise.all(
      page.items
        .filter((r) => r.status === 'approved')
        .map((r) => replies(r, false, version, preserve)),
    );
    await focusComment();
  } catch (e) {
    if (version === epoch) error.value = e.message || '评论加载失败';
  } finally {
    if (version === epoch) loading.value = false;
  }
}
watch(
  () => props.postId,
  () => {
    epoch++;
    loading.value = false;
    submitting.value = false;
    roots.value = [];
    threads.value = {};
    draft.value = '';
    target.value = null;
    requestId = crypto.randomUUID();
    payloadKey = '';
    load();
  },
  { immediate: true },
);
watch(() => [props.focusCommentId, props.focusRootId], focusComment);
const POLL_INTERVAL = 2000;
const POLL_TIMEOUT = 30000;
const polling = new Set();

/** 提交后先本地插入，保证不用关闭帖子就能看到"审核中"。 */
function insertSubmitted(created, body) {
  if (body.rootCommentId) {
    const key = body.rootCommentId;
    const prior = threads.value[key];
    threads.value[key] = {
      ...(prior || { hasMore: false, nextCursor: null, total: 0 }),
      items: [...(prior?.items || []), created],
    };
  } else {
    roots.value = [created, ...roots.value.filter((r) => r.id !== created.id)];
  }
}

/** 轮询审核结果；变为 approved/rejected 后整页刷新一次，无需用户手动操作。 */
async function watchStatus(id, rootId, version) {
  if (polling.has(id)) return;
  polling.add(id);
  const deadline = Date.now() + POLL_TIMEOUT;
  try {
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL));
      if (version !== epoch) return;
      let state;
      try {
        state = await fetchCommentStatus(id);
      } catch {
        return; // 评论已被删除或不可见，停止轮询
      }
      if (state.status !== 'pending') {
        if (version === epoch) await load(false, true, !rootId);
        return;
      }
    }
  } finally {
    polling.delete(id);
  }
}

/** 供外部（帖子底部快速评论）在拿到返回后复用同一套插入与轮询。 */
function acceptSubmitted(created, body) {
  const version = epoch;
  insertSubmitted(created, body);
  if (created.status === 'pending')
    watchStatus(created.id, body.rootCommentId, version);
}

async function selectReply(item, root) {
  target.value = { item, root };
  emit('replyTargetChange', { item, root });
  await nextTick();
  input.value?.focus();
}
async function send() {
  if (submitting.value || loading.value || !draft.value.trim()) return;
  if (draft.value.trim().length > 500) {
    error.value = '评论最多500字';
    return;
  }
  const body = { content: draft.value.trim() };
  if (target.value) {
    body.rootCommentId = target.value.root.id;
    body.replyToCommentId = target.value.item.id;
  }
  const key = JSON.stringify(body);
  const version = epoch;
  if (payloadKey && payloadKey !== key) requestId = crypto.randomUUID();
  payloadKey = key;
  submitting.value = true;
  error.value = '';
  try {
    const created = await createPostComment(props.postId, {
      ...body,
      clientRequestId: requestId,
    });
    if (version !== epoch) return;
    draft.value = '';
    target.value = null;
    requestId = crypto.randomUUID();
    payloadKey = '';
    ElMessage.success(
      created.status === 'pending'
        ? '已提交审核，通过前仅自己可见'
        : '评论已发布',
    );
    // 立即插入本地列表；审核中的评论会继续轮询，通过后自动刷新。
    insertSubmitted(created, body);
    if (created.status === 'pending')
      watchStatus(created.id, body.rootCommentId, version);
    if (version === epoch) {
      emit('changed');
      return true;
    }
  } catch (e) {
    if (version === epoch) error.value = e.message || '提交失败，请重试';
  } finally {
    if (version === epoch) submitting.value = false;
  }
}
async function remove(item) {
  if (loading.value || submitting.value || removing.value) return;
  const version = epoch;
  error.value = '';
  try {
    if (
      !(await removeContent('comments', item, {
        isCurrent: () => version === epoch,
      })) ||
      version !== epoch
    )
      return;
    ElMessage.success(
      outcome.value === 'missing' ? '内容已不可见，已更新页面' : '评论已删除',
    );
    if (
      target.value?.item.id === item.id ||
      target.value?.root.id === item.id
    ) {
      target.value = null;
      emit('replyTargetChange', null);
    }
    await load(false, true);
    if (version === epoch) emit('changed');
  } catch (e) {
    if (version === epoch) error.value = e.message || '删除失败';
  }
}
const loadingReplyRoots = new Set();
async function moreReplies(root) {
  if (loadingReplyRoots.has(root.id)) return;
  loadingReplyRoots.add(root.id);
  const version = epoch;
  try {
    await replies(root, true, version);
  } catch (e) {
    if (version === epoch) error.value = e.message || '回复加载失败';
  } finally {
    loadingReplyRoots.delete(root.id);
  }
}

defineExpose({
  load,
  submitText: async (text) => {
    draft.value = text;
    return send();
  },
  selectReply,
  setTarget: (val) => {
    target.value = val;
  },
  focusInput: () => {
    input.value?.focus();
  },
  roots,
  threads,
  acceptSubmitted,
});
</script>
<template>
  <section
    ref="sectionRef"
    class="community-comments"
    :class="{ 'is-embedded': embedded }"
    aria-label="评论与回复"
  >
    <header>
      <h2>同学们的回应</h2>
      <button type="button" :disabled="loading || submitting" @click="load()">
        刷新评论
      </button>
    </header>
    <p v-if="error" role="alert">
      {{ error }} <button type="button" @click="load()">重试加载</button>
    </p>
    <LoadingState
      v-if="loading && !roots.length"
      variant="inline"
      message="评论加载中…"
    />
    <p v-else-if="!error && !roots.length">还没有评论，聊聊你的美食体验吧。</p>
    <div v-for="root in roots" :key="root.id" class="comment-thread">
      <CommunityCommentItem
        :item="root"
        :deleting="removing || loading || submitting"
        @reply="selectReply($event, root)"
        @delete="remove"
        @updated="Object.assign(root, $event)"
      />
      <div v-if="threads[root.id]?.items.length" class="compact-replies">
        <CommunityCommentItem
          v-for="reply in threads[root.id].items"
          :key="reply.id"
          :item="reply"
          :deleting="removing || loading || submitting"
          :allow-replies="!root.deleted"
          @reply="selectReply($event, root)"
          @delete="remove"
          @updated="Object.assign(reply, $event)"
        />
      </div>
      <button
        v-if="threads[root.id]?.hasMore"
        type="button"
        class="more-replies"
        :disabled="loading || submitting"
        @click="moreReplies(root)"
      >
        展开更多回复
      </button>
    </div>
    <button
      v-if="hasMore"
      type="button"
      :disabled="loading || submitting"
      @click="load(true)"
    >
      加载更多评论
    </button>
    <form v-if="!embedded" class="comment-composer" @submit.prevent="send">
      <div v-if="target" class="reply-selection">
        回复 {{ target.item.author?.name || '同学' }}
        <button type="button" :disabled="submitting" @click="target = null">
          取消回复
        </button>
      </div>
      <label :for="`comment-${postId}`">{{
        target ? '楼内回复' : '发表评论'
      }}</label>
      <textarea
        :id="`comment-${postId}`"
        ref="input"
        v-model="draft"
        class="community-comments__textarea"
        maxlength="500"
        rows="3"
        :disabled="submitting"
        placeholder="分享真实、有用的美食体验"
      />
      <div class="composer-footer">
        <span>{{ draft.length }}/500 · 审核后公开</span
        ><button
          type="submit"
          class="community-comments__send-btn"
          :disabled="submitting || loading || !draft.trim()"
        >
          {{ submitting ? '提交中…' : '提交评论' }}
        </button>
      </div>
    </form>
  </section>
</template>
<style scoped lang="scss">
.is-embedded {
  border-top: 1px solid #f0eee8;
  margin-top: 20px;
}
.is-embedded h2 {
  font-size: 13px;
  font-weight: 400;
  color: var(--ft-color-text-muted);
}
.is-embedded :deep(.compact-replies) {
  background: var(--zine-paper-card);
}

.community-comments {
  padding-top: 16px;
}
header,
.composer-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}
h2 {
  font-size: 16px;
  font-weight: 700;
  color: var(--ft-color-text, #333);
  margin: 0;
}
button {
  min-height: 36px;
  border: 0;
  background: transparent;
  color: var(--ft-color-primary, #e60026);
  font-size: 13px;
  cursor: pointer;
  padding: 4px 8px;
  transition: opacity 150ms ease;
}
button:disabled {
  opacity: 0.55;
  cursor: default;
}
.compact-replies {
  margin-left: 42px;
  padding: 4px 14px;
  border-radius: 10px;
  background: var(--ft-color-bg, var(--ft-color-surface));
  margin-bottom: 8px;
}
.comment-thread {
  border-bottom: 1px solid rgb(0 0 0 / 5%);
  padding-bottom: 6px;
}
.more-replies {
  margin-left: 42px;
  font-size: 13px;
  font-weight: 500;
  padding: 6px 0;
}
.comment-composer {
  margin-top: 18px;
  display: grid;
  gap: 8px;
  background: var(--zine-paper-card);
  padding: 12px;
  border-radius: 12px;
  border: 1px solid rgb(0 0 0 / 6%);
}
textarea {
  width: 100%;
  box-sizing: border-box;
  resize: vertical;
  padding: 10px 12px;
  border: 1px solid var(--ft-color-border, #e5e5e5);
  border-radius: 8px;
  background: var(--ft-color-surface);
  color: inherit;
  font: inherit;
  font-size: 14px;
  transition: border-color 160ms ease;

  &:focus {
    outline: none;
    border-color: var(--ft-color-primary, #e60026);
    background: var(--zine-paper-card);
  }
}
.composer-footer {
  font-size: 12px;
  color: var(--ft-color-text-secondary, #8c827a);
}
.community-comments__send-btn {
  background: var(--ft-color-primary, #e60026);
  color: white;
  border-radius: 999px;
  font-weight: 600;
  padding: 6px 16px;
  box-shadow: 0 2px 8px rgb(230 0 38 / 20%);
  transition:
    transform 140ms ease,
    background 140ms ease;

  &:hover:not(:disabled) {
    transform: scale(1.02);
  }
}
.reply-selection {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 10px;
  background: rgb(230 0 38 / 8%);
  color: var(--ft-color-primary, #e60026);
  font-size: 12px;
  font-weight: 500;
  border-radius: 6px;

  button {
    min-height: auto;
    padding: 0;
    color: var(--ft-color-text-muted);
    font-size: 12px;
    &:hover {
      color: var(--ft-color-text);
    }
  }
}
[role='alert'] {
  color: var(--ft-color-primary, #e60026);
}
</style>
