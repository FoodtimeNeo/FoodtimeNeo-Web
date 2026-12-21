<script setup>
import { computed, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { voteCommunityPoll } from '@/api/community.api.js';
import AppIcon from '@/components/base/AppIcon.vue';

const props = defineProps({
  postId: { type: String, required: true },
  poll: { type: Object, required: true },
  postStatus: { type: String, default: 'approved' },
  readonly: { type: Boolean, default: false },
});

const emit = defineEmits(['voted']);

const selectedOptionId = ref('');
const submitting = ref(false);
const errorMessage = ref('');

watch(
  () => [props.postId, props.poll?.id],
  () => {
    selectedOptionId.value = '';
    errorMessage.value = '';
    submitting.value = false;
  },
);

const canVote = computed(
  () =>
    !props.readonly &&
    props.postStatus === 'approved' &&
    !props.poll?.resultsVisible,
);

const statusNote = computed(() => {
  if (props.readonly) return '投票内容预览';
  if (props.postStatus !== 'approved') return '审核通过后开放投票';
  if (props.poll?.resultsVisible) {
    return `共 ${props.poll.totalVotes || 0} 票 · 已投票不可修改`;
  }
  const total = props.poll?.totalVotes || 0;
  return total > 0
    ? `单选 · 已有 ${total} 人参与，投票后查看结果`
    : '单选 · 投票后查看结果';
});

function formatPercent(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return '0%';
  }
  const num = Number(value);
  return Number.isInteger(num) ? `${num}%` : `${num.toFixed(1)}%`;
}

async function submitVote() {
  if (!canVote.value || !selectedOptionId.value || submitting.value) return;
  const targetPostId = props.postId;
  const chosenId = selectedOptionId.value;
  submitting.value = true;
  errorMessage.value = '';
  try {
    const updated = await voteCommunityPoll(targetPostId, chosenId);
    if (props.postId !== targetPostId) return;
    selectedOptionId.value = '';
    emit('voted', updated);
    ElMessage.success('投票成功');
  } catch (error) {
    errorMessage.value = error?.message || '投票失败，请稍后重试';
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <section class="community-poll" aria-label="帖子投票">
    <header class="community-poll__header">
      <span class="community-poll__badge">
        <AppIcon name="poll" class="community-poll__icon" />
        投票
      </span>
      <span class="community-poll__meta">{{ statusNote }}</span>
    </header>

    <h3 class="community-poll__question">{{ poll.question }}</h3>

    <div v-if="poll.resultsVisible" class="community-poll__options">
      <div
        v-for="opt in poll.options || []"
        :key="opt.id"
        class="community-poll__result"
        :class="{ 'is-mine': opt.id === poll.myOptionId }"
      >
        <div
          class="community-poll__bar"
          :style="{
            width: `${Math.max(0, Math.min(100, Number(opt.percentage) || 0))}%`,
          }"
          aria-hidden="true"
        ></div>
        <div class="community-poll__row">
          <span class="community-poll__label">
            {{ opt.label }}
            <span v-if="opt.id === poll.myOptionId" class="community-poll__mine"
              >已选</span
            >
          </span>
          <span class="community-poll__stats">
            {{ opt.voteCount ?? 0 }} 票 · {{ formatPercent(opt.percentage) }}
          </span>
        </div>
      </div>
    </div>

    <div v-else-if="canVote" class="community-poll__options">
      <button
        v-for="opt in poll.options || []"
        :key="opt.id"
        type="button"
        class="community-poll__choice"
        :class="{ 'is-selected': selectedOptionId === opt.id }"
        :aria-pressed="selectedOptionId === opt.id"
        :disabled="submitting"
        @click="selectedOptionId = opt.id"
      >
        <span class="community-poll__radio" aria-hidden="true"></span>
        <span class="community-poll__label">{{ opt.label }}</span>
      </button>

      <p v-if="errorMessage" class="community-poll__error" role="alert">
        {{ errorMessage }}
      </p>

      <div class="community-poll__actions">
        <button
          type="button"
          class="community-poll__submit"
          :disabled="!selectedOptionId || submitting"
          @click="submitVote"
        >
          {{ submitting ? '提交中…' : '确认投票' }}
        </button>
      </div>
    </div>

    <ul v-else class="community-poll__preview">
      <li
        v-for="(opt, idx) in poll.options || []"
        :key="opt.id || idx"
        class="community-poll__preview-item"
      >
        <span class="community-poll__radio" aria-hidden="true"></span>
        <span>{{ opt.label }}</span>
      </li>
    </ul>
  </section>
</template>

<style scoped lang="scss">
.community-poll {
  margin: 12px 0;
  padding: 14px 16px;
  border-radius: var(--ft-radius-md, 10px);
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card-alt);
  display: flex;
  flex-direction: column;
  gap: 10px;

  &__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  &__badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 2px 9px;
    border-radius: var(--ft-radius-pill);
    background: var(--zine-stamp-blue-soft);
    color: var(--zine-stamp-blue);
    font-size: 12px;
    font-weight: 700;
  }

  &__icon {
    width: 14px;
    height: 14px;
  }

  &__meta {
    font-size: 12px;
    color: var(--ft-color-text-muted);
  }

  &__question {
    margin: 0;
    font-size: 15px;
    font-weight: 700;
    line-height: 1.45;
    color: var(--ft-color-text);
  }

  &__options,
  &__preview {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  &__choice,
  &__result,
  &__preview-item {
    position: relative;
    overflow: hidden;
    border-radius: 10px;
    border: 1px solid var(--ft-color-border);
    background: var(--zine-paper-card);
    min-height: 44px;
  }

  &__choice {
    width: 100%;
    padding: 10px 12px;
    display: flex;
    align-items: center;
    gap: 10px;
    text-align: left;
    font: inherit;
    font-size: 14px;
    color: var(--ft-color-text);
    cursor: pointer;
    transition:
      border-color var(--ft-transition-fast),
      background-color var(--ft-transition-fast);

    &:hover:not(:disabled) {
      border-color: var(--ft-color-primary);
    }

    &.is-selected {
      border-color: var(--ft-color-primary);
      background: rgb(201 52 30 / 8%);

      .community-poll__radio {
        border-color: var(--ft-color-primary);
        background: var(--ft-color-primary);
        box-shadow: inset 0 0 0 3px var(--zine-paper-card);
      }
    }

    &:disabled {
      opacity: 0.65;
      cursor: wait;
    }
  }

  &__preview-item {
    padding: 10px 12px;
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 14px;
    color: var(--ft-color-text);
  }

  &__radio {
    width: 16px;
    height: 16px;
    flex: none;
    border-radius: 50%;
    border: 1.5px solid var(--ft-color-border);
  }

  &__result {
    padding: 10px 12px;

    &.is-mine {
      border-color: var(--ft-color-primary);

      .community-poll__bar {
        background: rgb(201 52 30 / 16%);
      }
    }
  }

  &__bar {
    position: absolute;
    inset: 0 auto 0 0;
    background: var(--zine-stamp-blue-soft);
    transition: width 280ms ease;
    pointer-events: none;
  }

  &__row {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 14px;
  }

  &__label {
    color: var(--ft-color-text);
    font-weight: 500;
    word-break: break-word;
  }

  &__mine {
    display: inline-block;
    margin-left: 6px;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--ft-color-primary);
    color: #fff8f5;
    font-size: 11px;
    font-weight: 700;
  }

  &__stats {
    flex: none;
    font-size: 12px;
    font-weight: 600;
    color: var(--ft-color-text-muted);
    white-space: nowrap;
  }

  &__error {
    margin: 0;
    font-size: 13px;
    color: var(--ft-color-danger);
  }

  &__actions {
    display: flex;
    justify-content: flex-end;
    margin-top: 2px;
  }

  &__submit {
    min-height: 40px;
    padding: 8px 18px;
    border: 0;
    border-radius: var(--ft-radius-pill);
    background: var(--ft-color-primary);
    color: #fff8f5;
    font: inherit;
    font-size: 14px;
    font-weight: 700;
    cursor: pointer;

    &:disabled {
      opacity: 0.48;
      cursor: not-allowed;
    }
  }
}
</style>
