<script setup>
import {
  nextTick,
  onBeforeUnmount,
  onUnmounted,
  reactive,
  ref,
  watch,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { fetchDish } from '@/api/dish.api.js';
import { ApiError } from '@/api/http.js';
import { createReview } from '@/api/review.api.js';
import { uploadImage, submitPhoto } from '@/api/submission.api.js';
import { useAsyncData } from '@/composables/useAsyncData.js';
import { useAppShell, useMobileTitle } from '@/composables/useAppShell.js';
import StarRatingInput from '@/components/review/StarRatingInput.vue';
import ImageFileField from '@/components/submission/ImageFileField.vue';
import InkButton from '@/components/base/InkButton.vue';
import LoadingState from '@/components/base/LoadingState.vue';
import ErrorState from '@/components/base/ErrorState.vue';
import AppIcon from '@/components/base/AppIcon.vue';
const route = useRoute();
const router = useRouter();
const { isMobileApp } = useAppShell();
const { setMobileTitle, clearMobileTitle } = useMobileTitle();
const params = {
  canteenId: String(route.params.canteenId),
  stallId: String(route.params.stallId),
  dishId: String(route.params.dishId),
};
const {
  data: dish,
  error: targetError,
  loading: targetLoading,
  load,
} = useAsyncData(async (options) => {
  const result = await fetchDish(params.dishId, options);
  if (
    result.id !== params.dishId ||
    result.diningHallId !== params.canteenId ||
    result.stallId !== params.stallId
  )
    throw new ApiError('菜品与当前食堂或档口不匹配', {
      status: 404,
      code: 'NOT_FOUND',
    });
  return result;
});
const submitting = ref(false);
const validationMessage = ref('');
const form = reactive({ rating: 0, content: '' });
const formElement = ref(null);
const photoFile = ref(null);
const checkingImage = ref(false);
const syncToCommunity = ref(false);
const reviewSubmitted = ref(false);
let reviewSubmissionId = '';
let uploadedImageUrl = '';
let previewUrl = '';
let active = true;

function handlePhotoChange(file) {
  photoFile.value = file;
  uploadedImageUrl = '';
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);
    previewUrl = '';
  }
  if (file) {
    try {
      previewUrl = URL.createObjectURL(file);
    } catch {
      // 忽略
    }
  }
}

onUnmounted(() => {
  active = false;
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);
    previewUrl = '';
  }
});

async function submitReview() {
  if (
    submitting.value ||
    checkingImage.value ||
    targetLoading.value ||
    targetError.value ||
    !dish.value
  )
    return;
  validationMessage.value =
    !Number.isInteger(form.rating) || form.rating < 1 || form.rating > 5
      ? '请选择 1–5 星评分'
      : !form.content.trim()
        ? '请填写文字点评'
        : form.content.trim().length > 500
          ? '文字点评不能超过 500 字'
          : '';
  if (validationMessage.value) {
    await nextTick();
    formElement.value?.querySelector('[role="alert"]')?.focus();
    return;
  }
  submitting.value = true;
  try {
    if (!reviewSubmitted.value) {
      const submitted = await createReview({
        dishId: dish.value.id,
        rating: form.rating,
        content: form.content.trim(),
      });
      reviewSubmitted.value = true;
      reviewSubmissionId = submitted?.id || '';
    }

    // 选填图片：上传并提交菜品实拍图加入图册（与菜品页点击加号作用一致）
    if (photoFile.value) {
      try {
        if (!reviewSubmissionId) throw new Error('缺少点评编号');
        if (!uploadedImageUrl)
          uploadedImageUrl = (await uploadImage(photoFile.value)).imageUrl;
        await submitPhoto(dish.value.id, {
          imageUrl: uploadedImageUrl,
          reviewSubmissionId,
        });
      } catch {
        if (active)
          validationMessage.value = '点评已提交；图片未提交成功，请重试';
        return;
      }
    }

    if (!active) return;

    if (syncToCommunity.value) {
      ElMessage.success('点评已提交，正在前往社区发表帖子…');
      const imageList = [];
      if (uploadedImageUrl) {
        imageList.push(uploadedImageUrl);
      } else if (previewUrl) {
        imageList.push(previewUrl);
      }
      await router.push({
        name: 'community',
        query: { action: 'new' },
        state: {
          prefill: {
            title: `${dish.value.name}品鉴心得`,
            content: form.content.trim(),
            images: imageList,
            linkedDish: { id: dish.value.id, name: dish.value.name },
          },
        },
      });
      return;
    }

    form.content = '';
    ElMessage.success('点评已提交，审核通过后展示');
    await router.push({ name: 'dishDetail', params });
  } catch (error) {
    if (active)
      validationMessage.value =
        error.message || '提交失败，请先查看个人记录再试';
  } finally {
    if (active) submitting.value = false;
  }
}
onBeforeUnmount(() => clearMobileTitle(route.path));
watch(
  () => dish.value?.name,
  (name) => {
    setMobileTitle(route.path, name ? `点评 · ${name}` : '写点评');
  },
  { immediate: true },
);
</script>
<template>
  <div class="review-create" :class="{ 'is-mobile-app': isMobileApp }">
    <RouterLink
      v-if="!isMobileApp"
      class="review-create__back"
      :to="{ name: 'dishDetail', params }"
      :title="`返回${dish?.name || '菜品'}`"
    >
      <AppIcon name="arrowLeft" class="review-create__back-arrow" />
      <span>返回{{ dish?.name || '菜品' }}</span>
    </RouterLink>
    <header v-if="!isMobileApp" class="review-create__header">
      <h1 class="section-title">写点评</h1>
      <img
        src="@/assets/images/decoration02/A/illustrations/A_food-tray-lineart.png"
        alt=""
        class="review-create__decor-doodle"
        aria-hidden="true"
      />
    </header>
    <LoadingState v-if="targetLoading" message="正在读取菜品…" />
    <ErrorState
      v-else-if="targetError"
      :description="targetError.message"
      @retry="load"
    />
    <form
      v-else-if="dish"
      ref="formElement"
      class="review-create__paper"
      novalidate
      @submit.prevent="submitReview"
    >
      <div class="review-create__target">
        <strong>{{ dish.name }}</strong
        ><span>{{ dish.diningHallName }} · {{ dish.stallName }}</span>
      </div>
      <div class="review-create__rating">
        <StarRatingInput
          v-model="form.rating"
          label="总体评分"
          :disabled="submitting || reviewSubmitted"
        />
      </div>
      <label class="review-create__comment"
        ><span>文字点评</span
        ><textarea
          v-model="form.content"
          rows="6"
          maxlength="500"
          placeholder="分享你的口味感受、分量、价格等真实用餐体验…"
          :disabled="submitting || reviewSubmitted"
        />
      </label>
      <div class="review-create__photo-upload">
        <ImageFileField
          label="上传实拍图"
          upload-text="+ 上传菜品实拍"
          help-text="支持 JPG/PNG"
          :required="false"
          :disabled="submitting"
          @change="handlePhotoChange"
          @checking="checkingImage = $event"
        />
      </div>
      <label class="review-create__sync">
        <input
          v-model="syncToCommunity"
          type="checkbox"
          :disabled="submitting"
        />
        <span>提交后前往社区发帖</span>
      </label>
      <p
        v-if="validationMessage"
        class="review-create__message"
        role="alert"
        tabindex="-1"
      >
        {{ validationMessage }}
      </p>
      <div class="review-create__actions">
        <InkButton type="submit" variant="primary" :disabled="submitting">{{
          submitting ? '提交中…' : '提交点评'
        }}</InkButton>
        <RouterLink :to="{ name: 'dishDetail', params }"
          >取消并返回{{ dish?.name || '菜品' }}</RouterLink
        >
      </div>
    </form>
  </div>
</template>

<style scoped lang="scss">
.review-create {
  width: min(calc(100% - var(--zine-page-padding) * 2), var(--page-max-width));
  margin: var(--ft-space-5) auto;

  &__back {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    color: var(--ft-color-primary);
    font-weight: 700;
    text-decoration: none;
    transition:
      transform var(--ft-transition-fast),
      color var(--ft-transition-fast);

    &-arrow {
      display: inline-block;
      transition: transform var(--ft-transition-fast);
    }

    &:hover {
      color: var(--ft-color-primary-strong);

      .review-create__back-arrow {
        transform: translateX(-4px);
      }
    }
  }

  &__header {
    display: flex;
    align-items: center;
    gap: 14px;
    max-width: 760px;

    .section-title {
      margin: 0;
    }

    .review-create__decor-doodle {
      width: 42px;
      height: auto;
      opacity: 0.85;
      transform: rotate(4deg);
      pointer-events: none;
      filter: drop-shadow(1px 2px 0 rgba(58, 36, 24, 0.08));
    }
  }

  &__paper {
    position: relative;
    display: grid;
    gap: var(--ft-space-3);
    margin-top: var(--ft-space-3);
    padding: var(--ft-space-4);
    border: 2px solid var(--ft-color-text);
    background: var(--zine-paper-card);
    box-shadow: 8px 8px 0 var(--ft-color-text);
  }

  &__target {
    overflow-wrap: anywhere;
    display: flex;
    flex-wrap: wrap;
    gap: var(--ft-space-1);
    align-items: baseline;
    padding: var(--ft-space-2);
    border: 1px dashed var(--ft-color-secondary);
    background: var(--zine-paper-card-alt);

    span {
      color: var(--ft-color-text-muted);
    }
  }

  &__comment {
    display: grid;
    gap: var(--ft-space-1);
    font-weight: 700;

    textarea {
      width: 100%;
      resize: vertical;
      padding: 12px;
      border: 2px solid var(--ft-color-text);
      border-radius: 0;
      background: var(--ft-color-bg-soft);
      color: var(--ft-color-text);
      font: inherit;
    }

    textarea:focus-visible {
      outline: 2px solid var(--ft-color-primary);
      outline-offset: 2px;
    }

    small {
      justify-self: end;
      color: var(--ft-color-text-muted);
      font-weight: 400;
    }
  }

  &__rating {
    display: grid;
    gap: var(--ft-space-1);
    padding: var(--ft-space-2);
    border: 1px dashed var(--ft-color-secondary);
    background: var(--zine-paper-card-alt);
    font-weight: 700;
  }

  &__photo-upload {
    display: grid;
    gap: var(--ft-space-1);
  }

  &__sync {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
    font-weight: 700;
    color: var(--ft-color-secondary);
    cursor: pointer;
    user-select: none;
    padding: 6px 0;

    input[type='checkbox'] {
      width: 16px;
      height: 16px;
      accent-color: var(--ft-color-primary);
      cursor: pointer;
    }
  }

  &__message {
    margin: 0;
    padding: var(--ft-space-1) var(--ft-space-2);
    border-left: 3px solid var(--ft-color-danger);
    background: var(--zine-stamp-red-soft);
    color: var(--ft-color-danger);
    font-weight: 700;
  }

  &__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--ft-space-2);
    padding-top: var(--ft-space-2);
    border-top: 1px dashed var(--ft-color-border);

    a {
      color: var(--ft-color-primary);
      font-weight: 700;
    }
  }
}

@media (max-width: 768px) {
  .review-create {
    width: calc(100% - var(--zine-page-padding-mobile) * 2);

    &__paper {
      padding: var(--app-mobile-card-padding);
      box-shadow: var(--app-mobile-shadow);
    }
  }
}

.review-create.is-mobile-app {
  width: 100%;
  max-width: none;
  margin: 0;
  padding: 12px 14px 28px;

  .review-create__paper {
    margin-top: 0;
    padding: 14px;
    border-radius: 14px;
    border: 1px solid var(--ft-border-subtle);
    box-shadow: none;
  }
}
</style>
