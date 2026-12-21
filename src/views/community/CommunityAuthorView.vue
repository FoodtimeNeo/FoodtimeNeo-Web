<script setup>
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { fetchCommunityAuthor, fetchAuthorPosts } from '@/api/community.api.js';
import {
  fetchFollowStatus,
  followUser,
  unfollowUser,
} from '@/api/follow.api.js';
import { startConversation } from '@/api/directMessage.api.js';
import { setUserBlock } from '@/api/safety.api.js';
import { useAuthStore } from '@/store/useAuthStore.js';
import { useAsyncData } from '@/composables/useAsyncData.js';
import AppIcon from '@/components/base/AppIcon.vue';
import MediaImage from '@/components/base/MediaImage.vue';
import CommunityPostCard from '@/components/community/CommunityPostCard.vue';
import ReportButton from '@/components/base/ReportButton.vue';
import EmptyState from '@/components/base/EmptyState.vue';
import ErrorState from '@/components/base/ErrorState.vue';
import LoadingState from '@/components/base/LoadingState.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();

const authorId = computed(() => String(route.params.userId || ''));
const isSelf = computed(() =>
  Boolean(auth.user?.id && String(auth.user.id) === authorId.value),
);
const isVisitor = computed(() => auth.user?.role === 'visitor');

const isFollowing = ref(false);
const followBusy = ref(false);
const chatBusy = ref(false);
const blockBusy = ref(false);
const loadingMore = ref(false);
const moreError = ref('');

const state = useAsyncData(
  async (options) => {
    const targetId = authorId.value;
    const [author, posts] = await Promise.all([
      fetchCommunityAuthor(targetId, options),
      fetchAuthorPosts(targetId, {}, options),
    ]);
    let followed = false;
    if (
      targetId &&
      String(auth.user?.id || '') !== targetId &&
      !author?.blockedByMe
    ) {
      const followState = await fetchFollowStatus(targetId, {
        ...options,
        retryRead: false,
        skipForbidden: true,
      }).catch(() => null);
      followed = Boolean(followState?.followed);
    }
    isFollowing.value = followed;
    return { author, posts };
  },
  { immediate: false },
);

watch(
  authorId,
  () => {
    isFollowing.value = false;
    moreError.value = '';
    state.load();
  },
  { immediate: true },
);

const isBlockedByAuthor = computed(
  () =>
    state.error.value?.status === 403 ||
    state.error.value?.bizCode === 'AUTHOR_BLOCKED',
);

const followerCount = computed(() =>
  Number(state.data.value?.author?.followerCount ?? 0),
);

async function toggleFollow() {
  const targetId = authorId.value;
  if (!targetId || isSelf.value || followBusy.value) return;
  if (isVisitor.value) {
    ElMessage.warning('访客账号暂不支持关注用户，请先绑定校园邮箱');
    return;
  }
  followBusy.value = true;
  try {
    const next = isFollowing.value
      ? await unfollowUser(targetId)
      : await followUser(targetId);
    if (authorId.value !== targetId) return;
    isFollowing.value = Boolean(next.followed);
    if (state.data.value?.author) {
      state.data.value = {
        ...state.data.value,
        author: {
          ...state.data.value.author,
          followerCount: Number(
            next.followerCount ?? state.data.value.author.followerCount ?? 0,
          ),
        },
      };
    }
    ElMessage.success(next.followed ? '已关注作者' : '已取消关注');
  } catch (failure) {
    ElMessage.error(failure?.message || '关注操作失败，请稍后重试');
  } finally {
    followBusy.value = false;
  }
}

async function openDirectMessage() {
  const targetId = authorId.value;
  if (!targetId || isSelf.value || chatBusy.value) return;
  if (isVisitor.value) {
    ElMessage.warning('访客账号暂不支持发起私信，请先绑定校园邮箱');
    return;
  }
  chatBusy.value = true;
  try {
    const conversation = await startConversation(targetId);
    await router.push({
      name: 'directChat',
      params: { conversationId: conversation.id },
    });
  } catch (failure) {
    ElMessage.error(failure?.message || '无法发起私信，请稍后重试');
  } finally {
    chatBusy.value = false;
  }
}

async function toggleBlock(blocked) {
  const targetId = authorId.value;
  if (!targetId || isSelf.value || blockBusy.value) return;
  const name = state.data.value?.author?.displayName || '该用户';
  const confirmed = await ElMessageBox.confirm(
    blocked
      ? `拉黑“${name}”后，双方无法继续发送私信。`
      : `解除对“${name}”的拉黑后，你们可恢复关注与私信。`,
    blocked ? '拉黑用户？' : '解除拉黑？',
    {
      confirmButtonText: blocked ? '确认拉黑' : '解除拉黑',
      cancelButtonText: '取消',
      type: blocked ? 'warning' : 'info',
    },
  ).catch(() => null);
  if (!confirmed) return;

  blockBusy.value = true;
  try {
    await setUserBlock(targetId, blocked);
    ElMessage.success(blocked ? '已拉黑该用户' : '已解除拉黑');
    await state.load();
  } catch (failure) {
    ElMessage.error(failure?.message || '操作失败，请稍后重试');
  } finally {
    blockBusy.value = false;
  }
}

async function loadMore() {
  if (loadingMore.value) return;
  const targetId = authorId.value;
  loadingMore.value = true;
  moreError.value = '';
  const current = state.data.value;
  try {
    const page = await fetchAuthorPosts(targetId, {
      cursor: current.posts.nextCursor,
    });
    if (authorId.value !== targetId) return;
    state.data.value = {
      author: current.author,
      posts: { ...page, items: [...current.posts.items, ...page.items] },
    };
  } catch (failure) {
    moreError.value = failure?.message || '加载更多食记失败';
  } finally {
    loadingMore.value = false;
  }
}

function openPost(post) {
  void router.push({ name: 'communityDetail', params: { postId: post.id } });
}
</script>

<template>
  <main class="author">
    <RouterLink :to="{ name: 'community' }" class="author__back">
      <AppIcon name="arrowLeft" class="author__back-icon" />
      <span>返回社区</span>
    </RouterLink>

    <LoadingState v-if="state.loading.value" />

    <section
      v-else-if="isBlockedByAuthor"
      class="author__denied"
      role="status"
      aria-label="主页访问受限"
    >
      <EmptyState title="无法访问该主页" description="该用户拒绝了你的访问">
        <RouterLink class="button-ink" :to="{ name: 'community' }">
          回到社区广场
        </RouterLink>
      </EmptyState>
    </section>

    <ErrorState
      v-else-if="state.error.value"
      :description="state.error.value.message"
      @retry="state.load"
    />

    <template v-else-if="state.data.value">
      <header class="author__hero">
        <div class="author__identity">
          <MediaImage
            class="author__avatar"
            :src="state.data.value.author.avatarUrl || ''"
            :alt="state.data.value.author.displayName"
            :empty="Array.from(state.data.value.author.displayName || '同')[0]"
            compact
          />
          <div class="author__meta">
            <h1 class="section-title">
              {{ state.data.value.author.displayName }}
            </h1>
            <p class="author__stats">
              粉丝 {{ followerCount }} · 公开食记
              {{ state.data.value.posts.total }}
            </p>
          </div>
        </div>

        <div v-if="!isSelf" class="author__actions">
          <template v-if="state.data.value.author.blockedByMe">
            <button
              type="button"
              class="author__btn author__btn--secondary"
              :disabled="blockBusy"
              @click="toggleBlock(false)"
            >
              {{ blockBusy ? '处理中…' : '取消拉黑' }}
            </button>
          </template>
          <template v-else>
            <button
              type="button"
              class="author__btn author__btn--follow"
              :class="{ 'is-following': isFollowing }"
              :disabled="followBusy"
              @click="toggleFollow"
            >
              {{ isFollowing ? '已关注' : '+ 关注' }}
            </button>
            <button
              type="button"
              class="author__btn author__btn--chat"
              :disabled="chatBusy"
              @click="openDirectMessage"
            >
              私信
            </button>
            <button
              type="button"
              class="author__btn author__btn--safety"
              :disabled="blockBusy"
              @click="toggleBlock(true)"
            >
              拉黑
            </button>
          </template>
          <ReportButton target-type="user" :target-id="authorId" />
        </div>
      </header>

      <div
        v-if="!isSelf && state.data.value.author.blockedByMe"
        class="author__self-blocked"
        role="status"
      >
        <span>你已拉黑该用户，解除拉黑后可恢复关注与私信。</span>
      </div>

      <section class="author__content">
        <h2 class="author__section-title">
          公开食记 · {{ state.data.value.posts.total }}
        </h2>
        <p v-if="!state.data.value.posts.items.length" class="author__empty">
          这位同学还没有公开食记。
        </p>
        <div v-else class="author__posts">
          <CommunityPostCard
            v-for="post in state.data.value.posts.items"
            :key="post.id"
            :post="post"
            @click="openPost"
          />
        </div>
        <p v-if="moreError" class="author__error" role="alert">
          {{ moreError }}
        </p>
        <button
          v-if="state.data.value.posts.hasMore"
          class="button-ink"
          type="button"
          :disabled="loadingMore"
          @click="loadMore"
        >
          {{ loadingMore ? '加载中…' : '加载更多' }}
        </button>
      </section>
    </template>
  </main>
</template>

<style scoped lang="scss">
.author {
  width: min(calc(100% - 2 * var(--zine-page-padding)), var(--page-max-width));
  margin: var(--ft-space-6) auto;
}
.author__back {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  line-height: 1.2;
  color: var(--ft-color-text-muted);
  text-decoration: none;

  &:hover {
    color: var(--ft-color-primary);
  }
}
.author__back-icon {
  width: 15px;
  height: 15px;
}
.author__denied {
  margin-top: 20px;
}
.author__hero {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin: 16px 0;
  padding: 18px 20px;
  border-radius: var(--ft-radius-card);
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card);
  box-shadow: var(--ft-shadow-card);
}
.author__identity {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
}
.author__avatar {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  flex-shrink: 0;
  overflow: hidden;
  border: 1px solid var(--ft-border-subtle);
}
.author__meta {
  min-width: 0;

  h1 {
    margin: 0 0 4px;
    overflow-wrap: anywhere;
  }
}
.author__stats {
  margin: 0;
  font-size: 13px;
  color: var(--ft-color-text-muted);
}
.author__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.author__btn {
  min-height: 38px;
  padding: 0 16px;
  border-radius: var(--ft-radius-pill);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card-alt);
  color: var(--ft-color-text);
  transition: all var(--ft-transition-fast, 160ms ease);

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  &--follow {
    border-color: var(--ft-color-primary);
    background: var(--ft-color-primary);
    color: var(--ft-color-on-primary, #fff);

    &.is-following {
      border-color: var(--ft-color-border);
      background: var(--zine-paper-card-alt);
      color: var(--ft-color-text-muted);
    }
  }

  &--chat {
    border-color: var(--zine-stamp-blue, #3f7291);
    color: var(--zine-stamp-blue, #3f7291);
    background: var(--zine-paper-card);
  }

  &--safety {
    color: var(--ft-color-text-muted);
    background: transparent;
  }
}
.author__self-blocked {
  margin-bottom: 14px;
  padding: 10px 14px;
  border-radius: 10px;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card-alt);
  color: var(--ft-color-text-muted);
  font-size: 13px;
}
.author__section-title {
  margin: 16px 0 8px;
  font-size: 16px;
}
.author__empty {
  color: var(--ft-color-text-muted);
}
.author__error {
  color: var(--ft-color-danger, #c9341e);
}
.author__posts {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(220px, 100%), 1fr));
  gap: 14px;
  margin: 16px 0;
  align-items: start;
}
</style>
