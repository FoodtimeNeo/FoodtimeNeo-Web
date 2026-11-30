<script setup>
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import {
  fetchCanteens,
  fetchStallDishes,
  fetchStalls,
} from '@/api/canteen.api.js';
import { searchDishes } from '@/api/dish.api.js';
import { createReview } from '@/api/review.api.js';
import { submitPhoto, uploadImage } from '@/api/submission.api.js';
import { useAppShell, useMobileTitle } from '@/composables/useAppShell.js';
import { formatPrice } from '@/utils/mediaUrl.js';
import AppIcon from '@/components/base/AppIcon.vue';
import MediaImage from '@/components/base/MediaImage.vue';
import InkButton from '@/components/base/InkButton.vue';
import StarRatingInput from '@/components/review/StarRatingInput.vue';
import ImageFileField from '@/components/submission/ImageFileField.vue';

const route = useRoute();
const router = useRouter();
const { isMobileApp } = useAppShell();
const { setMobileTitle, clearMobileTitle } = useMobileTitle();

const pickerMode = ref('search'); // 'search' | 'browse'
const keyword = ref('');
const searching = ref(false);
const searchError = ref('');
const searchResults = ref([]);
const hasSearched = ref(false);

const halls = ref([]);
const stalls = ref([]);
const stallDishes = ref([]);
const selectedHallId = ref('');
const selectedStallId = ref('');
const selectedDishId = ref('');
const loadingCatalog = ref(false);
const catalogError = ref('');

const selectedTarget = ref(null);
const form = reactive({ rating: 0, content: '' });
const photoFile = ref(null);
const checkingImage = ref(false);
const syncToCommunity = ref(false);
const submitting = ref(false);
const validationMessage = ref('');
const reviewSubmitted = ref(false);
const formElement = ref(null);

let reviewSubmissionId = '';
let uploadedImageUrl = '';
let previewUrl = '';
let active = true;
let searchController = null;

const selectedHall = computed(() =>
  halls.value.find((item) => item.id === selectedHallId.value),
);
const selectedStall = computed(() =>
  stalls.value.find((item) => item.id === selectedStallId.value),
);

function resetSubmissionState() {
  reviewSubmitted.value = false;
  reviewSubmissionId = '';
  uploadedImageUrl = '';
  validationMessage.value = '';
}

function chooseTarget(target) {
  if (selectedTarget.value?.id !== target.id) {
    resetSubmissionState();
  }
  selectedTarget.value = target;
}

function clearTarget() {
  selectedTarget.value = null;
  resetSubmissionState();
}

async function runSearch() {
  const q = keyword.value.trim();
  if (!q) {
    searchError.value = '请输入菜品名称';
    return;
  }
  searchController?.abort();
  searchController = new AbortController();
  searching.value = true;
  searchError.value = '';
  hasSearched.value = true;
  try {
    const res = await searchDishes(q, 1, { signal: searchController.signal });
    if (!active || searchController.signal.aborted) return;
    searchResults.value = Array.isArray(res?.items) ? res.items : [];
  } catch (err) {
    if (!active || searchController.signal.aborted) return;
    searchError.value = err?.message || '搜索菜品失败，请稍后重试';
    searchResults.value = [];
  } finally {
    if (active && !searchController.signal.aborted) searching.value = false;
  }
}

async function ensureHallsLoaded() {
  if (halls.value.length || loadingCatalog.value) return;
  loadingCatalog.value = true;
  catalogError.value = '';
  try {
    const list = await fetchCanteens();
    if (!active) return;
    halls.value = Array.isArray(list) ? list : [];
  } catch (err) {
    if (!active) return;
    catalogError.value = err?.message || '无法加载食堂列表';
  } finally {
    if (active) loadingCatalog.value = false;
  }
}

watch(pickerMode, (mode) => {
  if (mode === 'browse') void ensureHallsLoaded();
});

watch(selectedHallId, async (hallId) => {
  selectedStallId.value = '';
  selectedDishId.value = '';
  stalls.value = [];
  stallDishes.value = [];
  if (!hallId) return;
  loadingCatalog.value = true;
  catalogError.value = '';
  try {
    const list = await fetchStalls(hallId);
    if (!active || selectedHallId.value !== hallId) return;
    stalls.value = Array.isArray(list) ? list : [];
  } catch (err) {
    if (!active) return;
    catalogError.value = err?.message || '无法加载档口列表';
  } finally {
    if (active) loadingCatalog.value = false;
  }
});

watch(selectedStallId, async (stallId) => {
  selectedDishId.value = '';
  stallDishes.value = [];
  if (!stallId) return;
  loadingCatalog.value = true;
  catalogError.value = '';
  try {
    const list = await fetchStallDishes(stallId);
    if (!active || selectedStallId.value !== stallId) return;
    stallDishes.value = Array.isArray(list) ? list : [];
  } catch (err) {
    if (!active) return;
    catalogError.value = err?.message || '无法加载菜品列表';
  } finally {
    if (active) loadingCatalog.value = false;
  }
});

watch(selectedDishId, (dishId) => {
  if (!dishId) return;
  const dish = stallDishes.value.find((item) => item.id === dishId);
  if (!dish) return;
  chooseTarget({
    id: dish.id,
    name: dish.name,
    diningHallId: selectedHallId.value,
    diningHallName: selectedHall.value?.name || '',
    stallId: selectedStallId.value,
    stallName: selectedStall.value?.name || '',
    coverImageUrl: dish.coverImageUrl || '',
    price: dish.price,
  });
});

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
      /* ignore */
    }
  }
}

async function submitReview() {
  if (submitting.value || checkingImage.value || !selectedTarget.value) return;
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
  const target = selectedTarget.value;
  submitting.value = true;
  try {
    if (!reviewSubmitted.value) {
      const submitted = await createReview({
        dishId: target.id,
        rating: form.rating,
        content: form.content.trim(),
      });
      reviewSubmitted.value = true;
      reviewSubmissionId = submitted?.id || '';
    }

    if (photoFile.value) {
      try {
        if (!reviewSubmissionId) throw new Error('缺少点评编号');
        if (!uploadedImageUrl) {
          uploadedImageUrl = (await uploadImage(photoFile.value)).imageUrl;
        }
        await submitPhoto(target.id, {
          imageUrl: uploadedImageUrl,
          reviewSubmissionId,
        });
      } catch {
        if (active) {
          validationMessage.value = '点评已提交；图片未提交成功，请重试';
        }
        return;
      }
    }

    if (!active) return;

    if (syncToCommunity.value) {
      ElMessage.success('点评已提交，正在前往社区发表帖子…');
      const imageList = [];
      if (uploadedImageUrl) imageList.push(uploadedImageUrl);
      else if (previewUrl) imageList.push(previewUrl);
      await router.push({
        name: 'community',
        query: { action: 'new' },
        state: {
          prefill: {
            title: `${target.name}品鉴心得`,
            content: form.content.trim(),
            images: imageList,
            linkedDish: { id: target.id, name: target.name },
          },
        },
      });
      return;
    }

    ElMessage.success('点评已提交，审核通过后展示');
    if (target.diningHallId && target.stallId) {
      await router.push({
        name: 'dishDetail',
        params: {
          canteenId: target.diningHallId,
          stallId: target.stallId,
          dishId: target.id,
        },
      });
    } else {
      await router.push({ name: 'canteenList' });
    }
  } catch (err) {
    if (active) {
      validationMessage.value =
        err?.message || '提交失败，请先查看个人记录再试';
    }
  } finally {
    if (active) submitting.value = false;
  }
}

onMounted(() => {
  setMobileTitle(route.path, '一键点评');
});

onBeforeUnmount(() => {
  active = false;
  searchController?.abort();
  clearMobileTitle(route.path);
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);
    previewUrl = '';
  }
});
</script>

<template>
  <component
    :is="isMobileApp ? 'div' : 'main'"
    class="quick-review"
    :class="{ 'is-mobile-app': isMobileApp }"
    data-testid="quick-review-view"
  >
    <header v-if="!isMobileApp" class="quick-review__header">
      <RouterLink class="quick-review__back" :to="{ name: 'canteenList' }">
        <AppIcon name="arrowLeft" /><span>返回食堂</span>
      </RouterLink>
      <h1 class="section-title">一键点评</h1>
      <p class="quick-review__sub">选好这道菜，说说你的真实用餐感受。</p>
    </header>

    <section v-if="!selectedTarget" class="quick-review__picker">
      <div class="quick-review__tabs" role="tablist" aria-label="选择菜品方式">
        <button
          type="button"
          role="tab"
          :aria-selected="pickerMode === 'search'"
          :class="{ 'is-active': pickerMode === 'search' }"
          @click="pickerMode = 'search'"
        >
          直接搜索菜品
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="pickerMode === 'browse'"
          :class="{ 'is-active': pickerMode === 'browse' }"
          @click="pickerMode = 'browse'"
        >
          按食堂查找
        </button>
      </div>

      <div v-if="pickerMode === 'search'" class="quick-review__search-panel">
        <form class="quick-review__search-bar" @submit.prevent="runSearch">
          <AppIcon name="search" class="quick-review__search-icon" />
          <input
            v-model="keyword"
            type="search"
            maxlength="50"
            placeholder="输入菜名，例如：麻辣烫、滑蛋饭"
            aria-label="菜品名称"
          />
          <button
            type="submit"
            class="quick-review__search-btn"
            :disabled="searching"
          >
            {{ searching ? '查找中…' : '搜索' }}
          </button>
        </form>
        <p v-if="searchError" class="quick-review__error" role="alert">
          {{ searchError }}
        </p>
        <ul v-if="searchResults.length" class="quick-review__results">
          <li v-for="dish in searchResults" :key="dish.id">
            <button
              type="button"
              class="quick-review__result-row"
              @click="chooseTarget(dish)"
            >
              <span class="quick-review__result-thumb">
                <MediaImage
                  compact
                  fit="cover"
                  :src="dish.coverImageUrl || ''"
                  alt=""
                  empty="待拍"
                />
              </span>
              <span class="quick-review__result-copy">
                <strong>{{ dish.name }}</strong>
                <span>
                  {{ dish.diningHallName || '' }}
                  <template v-if="dish.stallName">
                    · {{ dish.stallName }}
                  </template>
                </span>
              </span>
              <span
                v-if="dish.price !== null && dish.price !== undefined"
                class="quick-review__result-price"
              >
                {{ formatPrice(dish.price) }}
              </span>
            </button>
          </li>
        </ul>
        <p
          v-else-if="hasSearched && !searching && !searchError"
          class="quick-review__hint"
        >
          没有匹配的菜品，试试换个关键词或「按食堂查找」。
        </p>
        <p v-else-if="!searching" class="quick-review__hint">
          输入菜名快速定位，选定后即可打分、写评价并上传实拍图。
        </p>
      </div>

      <div v-else class="quick-review__browse-panel">
        <p v-if="catalogError" class="quick-review__error" role="alert">
          {{ catalogError }}
        </p>
        <label class="quick-review__select-field">
          <span>选择食堂</span>
          <select
            v-model="selectedHallId"
            :disabled="loadingCatalog && !halls.length"
          >
            <option value="">请选择食堂</option>
            <option v-for="hall in halls" :key="hall.id" :value="hall.id">
              {{ hall.name }}
            </option>
          </select>
        </label>
        <label class="quick-review__select-field">
          <span>选择档口</span>
          <select
            v-model="selectedStallId"
            :disabled="!selectedHallId || loadingCatalog"
          >
            <option value="">
              {{ selectedHallId ? '请选择档口' : '请先选择食堂' }}
            </option>
            <option v-for="stall in stalls" :key="stall.id" :value="stall.id">
              {{ stall.name }}
            </option>
          </select>
        </label>
        <label class="quick-review__select-field">
          <span>选择菜品</span>
          <select
            v-model="selectedDishId"
            :disabled="!selectedStallId || loadingCatalog"
          >
            <option value="">
              {{ selectedStallId ? '请选择要点评的菜品' : '请先选择档口' }}
            </option>
            <option v-for="dish in stallDishes" :key="dish.id" :value="dish.id">
              {{ dish.name }}
              {{
                dish.price !== null && dish.price !== undefined
                  ? `（${formatPrice(dish.price)}）`
                  : ''
              }}
            </option>
          </select>
        </label>
      </div>
    </section>

    <form
      v-else
      ref="formElement"
      class="quick-review__composer"
      novalidate
      @submit.prevent="submitReview"
    >
      <div class="quick-review__target">
        <span class="quick-review__target-thumb">
          <MediaImage
            compact
            fit="cover"
            :src="selectedTarget.coverImageUrl || ''"
            alt=""
            empty="待拍"
          />
        </span>
        <div class="quick-review__target-copy">
          <small>正在点评</small>
          <strong>{{ selectedTarget.name }}</strong>
          <span
            v-if="selectedTarget.diningHallName || selectedTarget.stallName"
          >
            {{ selectedTarget.diningHallName }}
            <template
              v-if="selectedTarget.diningHallName && selectedTarget.stallName"
            >
              ·
            </template>
            {{ selectedTarget.stallName }}
          </span>
        </div>
        <button
          type="button"
          class="quick-review__change"
          :disabled="submitting"
          @click="clearTarget"
        >
          更换
        </button>
      </div>

      <div class="quick-review__rating">
        <StarRatingInput
          v-model="form.rating"
          label="给菜品打分"
          :disabled="submitting || reviewSubmitted"
        />
      </div>

      <label class="quick-review__comment">
        <span class="quick-review__comment-head">
          <span>文字点评</span>
          <small>{{ form.content.length }} / 500</small>
        </span>
        <textarea
          v-model="form.content"
          rows="5"
          maxlength="500"
          placeholder="分享你的口味感受、分量、性价比等真实用餐体验…"
          :disabled="submitting || reviewSubmitted"
        />
      </label>

      <div class="quick-review__photo">
        <ImageFileField
          label="上传菜品实拍"
          upload-text="+ 上传菜品实拍"
          help-text="支持 JPG/PNG"
          :required="false"
          :disabled="submitting"
          @change="handlePhotoChange"
          @checking="checkingImage = $event"
        />
      </div>

      <label class="quick-review__sync">
        <input
          v-model="syncToCommunity"
          type="checkbox"
          :disabled="submitting"
        />
        <span>提交后前往社区发帖</span>
      </label>

      <p
        v-if="validationMessage"
        class="quick-review__error"
        role="alert"
        tabindex="-1"
      >
        {{ validationMessage }}
      </p>

      <div class="quick-review__submit-row">
        <InkButton
          type="submit"
          variant="primary"
          class="quick-review__submit-btn"
          :disabled="submitting"
        >
          {{ submitting ? '提交中…' : '提交点评' }}
        </InkButton>
      </div>
    </form>
  </component>
</template>

<style scoped lang="scss">
.quick-review {
  max-width: 720px;
  margin: 0 auto;
  padding: 20px 16px 36px;
  display: grid;
  gap: 14px;
}

.quick-review.is-mobile-app {
  max-width: none;
  margin: 0;
  padding: 12px 14px 32px;
}

.quick-review__back {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--ft-color-primary);
  font-weight: 700;
  margin-bottom: 8px;
}

.quick-review__sub {
  margin: 4px 0 0;
  color: var(--ft-color-text-muted);
  font-size: 14px;
}

.quick-review__picker,
.quick-review__composer {
  display: grid;
  gap: 14px;
  padding: 14px;
  border-radius: 16px;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card-alt);
}

.quick-review__tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  padding: 4px;
  border-radius: 12px;
  background: var(--zine-paper-card);
  border: 1px solid var(--ft-border-subtle);

  button {
    min-height: 36px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    color: var(--ft-color-text-muted);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;

    &.is-active {
      background: var(--zine-stamp-red-soft);
      color: var(--ft-color-primary);
      font-weight: 700;
    }
  }
}

.quick-review__search-panel,
.quick-review__browse-panel {
  display: grid;
  gap: 12px;
}

.quick-review__search-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 4px 5px 4px 12px;
  border-radius: 999px;
  border: 1px solid var(--ft-border-control);
  background: var(--zine-paper-card);

  input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--ft-color-text);
    font: inherit;
    font-size: 14px;
    outline: none;
  }
}

.quick-review__search-icon {
  width: 17px;
  height: 17px;
  color: var(--ft-color-text-muted);
  flex: none;
}

.quick-review__search-btn {
  flex: none;
  min-height: 34px;
  padding: 0 14px;
  border: 0;
  border-radius: 999px;
  background: var(--ft-color-primary);
  color: #fff;
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;

  &:disabled {
    opacity: 0.6;
  }
}

.quick-review__results {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 8px;
}

.quick-review__result-row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 10px;
  border-radius: 12px;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card);
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.quick-review__result-thumb,
.quick-review__target-thumb {
  width: 48px;
  height: 48px;
  border-radius: 10px;
  overflow: hidden;
  flex: none;

  :deep(.media-image) {
    width: 100%;
    height: 100%;
    min-height: 0;
  }
}

.quick-review__result-copy {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 2px;

  strong {
    font-size: 14.5px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  span {
    font-size: 12px;
    color: var(--ft-color-text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.quick-review__result-price {
  flex: none;
  font-size: 14px;
  font-weight: 800;
  color: var(--ft-color-primary);
}

.quick-review__select-field {
  display: grid;
  gap: 6px;

  span {
    font-size: 13px;
    font-weight: 700;
    color: var(--ft-color-text);
  }

  select {
    width: 100%;
    min-height: 42px;
    padding: 8px 12px;
    border-radius: 12px;
    border: 1px solid var(--ft-border-control);
    background: var(--zine-paper-card);
    color: var(--ft-color-text);
    font: inherit;
    font-size: 14px;
  }
}

.quick-review__hint {
  margin: 0;
  font-size: 13px;
  color: var(--ft-color-text-muted);
}

.quick-review__error {
  margin: 0;
  padding: 8px 12px;
  border-radius: 10px;
  background: var(--zine-stamp-red-soft);
  color: var(--ft-color-danger);
  font-size: 13px;
  font-weight: 700;
}

.quick-review__target {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card);
}

.quick-review__target-copy {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 2px;

  small {
    font-size: 11px;
    color: var(--ft-color-primary);
    font-weight: 700;
  }

  strong {
    font-size: 15px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  span {
    font-size: 12px;
    color: var(--ft-color-text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.quick-review__change {
  flex: none;
  min-height: 30px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid var(--ft-border-control);
  background: var(--zine-paper-card-alt);
  color: var(--ft-color-text-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.quick-review__rating {
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card);
}

.quick-review__comment {
  display: grid;
  gap: 6px;

  textarea {
    width: 100%;
    padding: 12px;
    border-radius: 12px;
    border: 1px solid var(--ft-border-control);
    background: var(--zine-paper-card);
    color: var(--ft-color-text);
    font: inherit;
    font-size: 14px;
    resize: vertical;
  }
}

.quick-review__comment-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  font-size: 13.5px;
  font-weight: 700;

  small {
    color: var(--ft-color-text-muted);
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }
}

.quick-review__sync {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ft-color-text);
  cursor: pointer;

  input[type='checkbox'] {
    width: 16px;
    height: 16px;
    accent-color: var(--ft-color-primary);
  }
}

.quick-review__submit-row {
  display: flex;
}

.quick-review__submit-btn {
  width: 100%;
}
</style>
