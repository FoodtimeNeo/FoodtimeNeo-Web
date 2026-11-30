<script setup>
import VenueRatingSummary from '@/components/venue/VenueRatingSummary.vue';
import { computed, onBeforeUnmount, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useAsyncData } from '@/composables/useAsyncData.js';
import { fetchStalls, fetchStallDishes } from '@/api/canteen.api.js';
import { ApiError } from '@/api/http.js';
import { useCatalogSearch } from '@/composables/useCatalogSearch.js';
import { useAppShell, useMobileTitle } from '@/composables/useAppShell.js';
import CatalogSearch from '@/components/canteen/CatalogSearch.vue';
import DishPriceCard from '@/components/canteen/DishPriceCard.vue';
import LoadingState from '@/components/base/LoadingState.vue';
import EmptyState from '@/components/base/EmptyState.vue';
import ErrorState from '@/components/base/ErrorState.vue';
import AppIcon from '@/components/base/AppIcon.vue';
import CatalogQuickActions from '@/components/admin/CatalogQuickActions.vue';
const route = useRoute();
const { isMobileApp } = useAppShell();
const { setMobileTitle, clearMobileTitle } = useMobileTitle();
const canteenId = computed(() => String(route.params.canteenId));
const stallId = computed(() => String(route.params.stallId));
const {
  data: stall,
  error,
  initialLoading: loading,
  loading: stallPending,
  load,
} = useAsyncData(
  async (options) => {
    const stalls = await fetchStalls(canteenId.value, options);
    const stall = stalls.find((item) => item.id === stallId.value);
    if (!stall)
      throw new ApiError('档口不存在或已停用', {
        status: 404,
        code: 'NOT_FOUND',
      });
    return stall;
  },
  { cacheKey: `stall:${canteenId.value}:${stallId.value}`, ttl: 0 },
);
const {
  data: dishItems,
  error: dishesError,
  initialLoading: dishesLoading,
  load: loadDishes,
} = useAsyncData((options) => fetchStallDishes(stallId.value, options), {
  initial: [],
  immediate: false,
  cacheKey: `dishes:${stallId.value}`,
  ttl: 0,
});
watch(stallPending, (pending) => {
  if (!pending && stall.value && !error.value) loadDishes();
});
const data = computed(() =>
  stall.value ? { stall: stall.value, dishes: dishItems.value } : null,
);
const { query, matches: dishes } = useCatalogSearch(
  () => data.value?.dishes || [],
  () => `dishes:${stallId.value}`,
);
const sortedDishes = computed(() =>
  [...dishes.value].sort(
    (a, b) => (b.averageScore ?? -1) - (a.averageScore ?? -1),
  ),
);
watch(
  () => stall.value?.name,
  (name) => {
    if (name) setMobileTitle(route.path, name);
  },
  { immediate: true },
);
onBeforeUnmount(() => clearMobileTitle(route.path));
</script>
<template>
  <div class="stall-detail" :class="{ 'is-mobile-app': isMobileApp }">
    <nav v-if="!isMobileApp" class="stall-detail__back">
      <RouterLink :to="{ name: 'canteenDetail', params: { canteenId } }"
        ><AppIcon name="arrowLeft" /><span>返回食堂</span></RouterLink
      >
    </nav>
    <LoadingState v-if="loading" />
    <ErrorState v-else-if="error" :description="error.message" @retry="load" />
    <template v-else-if="data">
      <header class="stall-detail__hero" :class="{ 'torn-edge': !isMobileApp }">
        <span v-if="!isMobileApp" class="sticker sticker--r-1">档口菜单</span>
        <h1 class="section-title">{{ data.stall.name }}</h1>
        <CatalogQuickActions
          :id="stallId"
          type="stalls"
          :back-to="{ name: 'canteenDetail', params: { canteenId } }"
          @updated="load"
          @images-changed="load"
        />
        <img
          v-if="!isMobileApp"
          src="@/assets/images/decoration02/C/illustrations/C_doodle-food-bowl.png"
          alt=""
          class="stall-detail__hero-doodle"
          aria-hidden="true"
        />
        <span
          v-if="!dishesLoading && !dishesError"
          class="stall-detail__dish-count stamp"
          >{{ data.dishes.length }} 道菜品</span
        >
        <VenueRatingSummary type="stall" :target-id="stallId" />
        <div class="stall-detail__hero-actions">
          <RouterLink
            class="button-ink is-primary"
            :to="{
              name: 'campusMap',
              query: { hall: canteenId, navigate: '1' },
            }"
            ><span>去这里</span><AppIcon name="chevronRight"
          /></RouterLink>
          <RouterLink
            class="button-ink"
            :to="{ name: 'dishSubmission', params: { canteenId, stallId } }"
            >投稿菜品</RouterLink
          >
        </div>
      </header>
      <div v-if="!isMobileApp" class="section-rule">
        <span class="section-rule__index">04</span>
        <span class="section-rule__line"></span>
      </div>
      <LoadingState v-if="dishesLoading" />
      <ErrorState
        v-else-if="dishesError"
        :description="dishesError.message"
        @retry="loadDishes"
      />
      <template v-else>
        <CatalogSearch
          v-if="data.dishes.length"
          v-model="query"
          label="搜索菜品"
          placeholder="输入当前档口的菜名"
          :count="dishes.length"
          :total="data.dishes.length"
          unit="道菜品"
        />
        <EmptyState
          v-if="!dishes.length"
          :title="data.dishes.length ? '没有匹配的菜品' : '这个档口还没有菜品'"
          :description="
            data.dishes.length
              ? '试试其他关键词，或查看全部菜品。'
              : '可以通过上方入口投稿菜品。'
          "
        >
          <button
            v-if="data.dishes.length"
            class="button-ink"
            type="button"
            @click="query = ''"
          >
            查看全部菜品
          </button>
        </EmptyState>
        <ul v-else class="stall-detail__list">
          <li v-for="dish in sortedDishes" :key="dish.id">
            <DishPriceCard
              :dish="dish"
              :canteen-id="canteenId"
              :rating="dish.averageScore ?? null"
            />
          </li>
        </ul>
      </template>
    </template>
  </div>
</template>

<style scoped lang="scss">
.stall-detail {
  width: min(calc(100% - var(--zine-page-padding) * 2), var(--page-max-width));
  margin: var(--ft-space-5) auto;

  &__back {
    margin-bottom: var(--ft-space-3);

    a {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      color: var(--ft-color-primary);
      font-weight: 700;
      line-height: 1.2;
      text-decoration: none;
    }
  }

  &__summary {
    margin: var(--ft-space-2) 0 0;
    color: var(--ft-color-text-muted);
  }

  &__hero {
    position: relative;
    margin-bottom: var(--ft-space-4);
    padding: clamp(24px, 5vw, 48px);
    border: 1px solid var(--ft-color-secondary);
    background:
      var(--zine-decor-food-sketch-2) right 28px center / 150px auto no-repeat,
      var(--ft-color-surface);

    .stall-detail__hero-doodle {
      position: absolute;
      top: 20px;
      right: 28px;
      width: 68px;
      height: auto;
      opacity: 0.85;
      transform: rotate(5deg);
      pointer-events: none;
      filter: drop-shadow(1px 2px 0 rgba(58, 36, 24, 0.08));
    }
  }

  &__hero-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin-top: var(--ft-space-2);
  }

  &__list {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--ft-space-2);
    margin: var(--ft-space-3) 0 0;
    padding: 0;
    list-style: none;
  }

  &__dish-count {
    align-self: flex-start;
    margin: var(--ft-space-1) 0 var(--ft-space-2);
  }
}

@media (max-width: 768px) {
  .stall-detail {
    width: calc(100% - var(--zine-page-padding-mobile) * 2);

    &__hero {
      padding: var(--app-mobile-card-padding);
      background: var(--ft-color-surface);
      margin-bottom: var(--ft-space-2);
      h1 {
        font-size: clamp(28px, 7vw, 36px);
        line-height: 1.2;
        overflow-wrap: anywhere;
      }
      p {
        font-family: var(--ft-font-family);
        font-size: var(--ft-font-size-md);
      }
    }

    &__list {
      grid-template-columns: 1fr;
    }
  }
}

.stall-detail.is-mobile-app {
  width: 100%;
  max-width: none;
  margin: 0;
  padding: 12px 14px 24px;

  .stall-detail__hero {
    padding: 14px;
    border-radius: 14px;
    border: 1px solid var(--ft-border-subtle);
    background: var(--zine-paper-card-alt);
    margin-bottom: 12px;

    h1 {
      font-size: 20px;
      margin: 0 0 6px;
    }
  }

  .stall-detail__list {
    grid-template-columns: 1fr;
    gap: 10px;
  }
}
</style>
