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
import MediaImage from '@/components/base/MediaImage.vue';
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
    const found = stalls.find((item) => item.id === stallId.value);
    if (!found)
      throw new ApiError('档口不存在或已停用', {
        status: 404,
        code: 'NOT_FOUND',
      });
    return found;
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
      <RouterLink :to="{ name: 'canteenDetail', params: { canteenId } }">
        <AppIcon name="arrowLeft" /><span>返回食堂</span>
      </RouterLink>
    </nav>

    <LoadingState v-if="loading" />
    <ErrorState v-else-if="error" :description="error.message" @retry="load" />

    <template v-else-if="data">
      <div v-if="isMobileApp" class="stall-detail__mobile-top">
        <header class="stall-detail__mobile-card">
          <MediaImage
            v-if="data.stall.coverImageUrl"
            class="stall-detail__mobile-cover"
            compact
            fit="cover"
            :src="data.stall.coverImageUrl"
            alt=""
          />
          <span v-else class="stall-detail__mobile-badge" aria-hidden="true">
            <AppIcon name="store" />
          </span>
          <div class="stall-detail__mobile-meta">
            <h1>{{ data.stall.name }}</h1>
            <p v-if="!dishesLoading && !dishesError">
              {{ data.dishes.length }} 道菜品
              <template v-if="data.stall.description">
                · {{ data.stall.description }}
              </template>
            </p>
          </div>
          <RouterLink
            class="stall-detail__canteen-link"
            :to="{ name: 'canteenDetail', params: { canteenId } }"
          >
            <span>进食堂</span><AppIcon name="chevronRight" />
          </RouterLink>
        </header>

        <VenueRatingSummary type="stall" :target-id="stallId" compact />

        <div class="stall-detail__mobile-actions">
          <RouterLink
            class="stall-detail__nav-strip"
            :to="{
              name: 'campusMap',
              query: { hall: canteenId, navigate: '1' },
            }"
          >
            <AppIcon name="map" class="stall-detail__action-icon" />
            <span class="stall-detail__nav-text">地图导航 · 去这里</span>
            <AppIcon name="chevronRight" class="stall-detail__nav-chevron" />
          </RouterLink>
          <RouterLink
            class="stall-detail__submit-pill"
            :to="{ name: 'dishSubmission', params: { canteenId, stallId } }"
          >
            <AppIcon name="plus" class="stall-detail__action-icon" />
            <span>投稿菜品</span>
          </RouterLink>
        </div>

        <CatalogQuickActions
          :id="stallId"
          type="stalls"
          :back-to="{ name: 'canteenDetail', params: { canteenId } }"
          @updated="load"
          @images-changed="load"
        />
      </div>

      <template v-else>
        <header class="stall-detail__hero">
          <div class="stall-detail__hero-head">
            <MediaImage
              v-if="data.stall.coverImageUrl"
              class="stall-detail__hero-cover"
              compact
              fit="cover"
              :src="data.stall.coverImageUrl"
              alt=""
            />
            <div class="stall-detail__hero-copy">
              <div class="stall-detail__hero-title-row">
                <h1 class="section-title">{{ data.stall.name }}</h1>
                <span
                  v-if="!dishesLoading && !dishesError"
                  class="stall-detail__count-pill"
                >
                  {{ data.dishes.length }} 道菜品
                </span>
              </div>
              <p v-if="data.stall.description" class="stall-detail__summary">
                {{ data.stall.description }}
              </p>
            </div>
            <div class="stall-detail__hero-actions">
              <RouterLink
                class="button-ink is-primary"
                :to="{
                  name: 'campusMap',
                  query: { hall: canteenId, navigate: '1' },
                }"
              >
                <span>去这里</span><AppIcon name="chevronRight" />
              </RouterLink>
              <RouterLink
                class="button-ink"
                :to="{ name: 'dishSubmission', params: { canteenId, stallId } }"
              >
                投稿菜品
              </RouterLink>
            </div>
          </div>
          <VenueRatingSummary type="stall" :target-id="stallId" />
          <CatalogQuickActions
            :id="stallId"
            type="stalls"
            :back-to="{ name: 'canteenDetail', params: { canteenId } }"
            @updated="load"
            @images-changed="load"
          />
        </header>
      </template>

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
          placeholder="搜索当前档口菜品…"
          :count="dishes.length"
          :total="data.dishes.length"
          unit="道菜品"
          :compact="isMobileApp"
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
  margin: var(--ft-space-4) auto var(--ft-space-6);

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

  &__hero {
    margin-bottom: 18px;
    padding: 20px 22px;
    border-radius: 16px;
    border: 1px solid var(--ft-border-subtle);
    background: var(--zine-paper-card);
  }

  &__hero-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 14px 18px;
  }

  &__hero-cover {
    width: 64px;
    height: 64px;
    min-height: 0;
    border-radius: 12px;
    overflow: hidden;
    flex: none;
  }

  &__hero-copy {
    flex: 1;
    min-width: 200px;
  }

  &__hero-title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;

    h1 {
      margin: 0;
      font-size: clamp(22px, 3vw, 28px);
      line-height: 1.25;
    }
  }

  &__count-pill {
    padding: 2px 10px;
    border-radius: 999px;
    background: var(--zine-paper-card-alt);
    border: 1px solid var(--ft-border-subtle);
    color: var(--ft-color-text-muted);
    font-size: 12px;
    font-weight: 600;
  }

  &__summary {
    margin: 6px 0 0;
    color: var(--ft-color-text-muted);
    font-size: 14px;
  }

  &__hero-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  &__list {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
    margin: 12px 0 0;
    padding: 0;
    list-style: none;
  }
}

.stall-detail__mobile-top {
  display: grid;
  gap: 8px;
  margin-bottom: 12px;
}

.stall-detail__mobile-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border-radius: 14px;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card-alt);
}

.stall-detail__mobile-cover {
  width: 52px;
  height: 52px;
  min-height: 0;
  border-radius: 12px;
  overflow: hidden;
  flex: none;
}

.stall-detail__mobile-badge {
  width: 48px;
  height: 48px;
  border-radius: 12px;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--zine-stamp-red-soft);
  color: var(--ft-color-primary);
  font-size: 22px;
}

.stall-detail__mobile-meta {
  flex: 1;
  min-width: 0;

  h1 {
    margin: 0;
    font-size: 17px;
    font-weight: 800;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  p {
    margin: 3px 0 0;
    font-size: 12px;
    color: var(--ft-color-text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

.stall-detail__canteen-link {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-height: 30px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card);
  color: var(--ft-color-text-muted);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.2;
}

.stall-detail__mobile-actions {
  display: flex;
  align-items: stretch;
  gap: 8px;
}

.stall-detail__nav-strip {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 38px;
  padding: 0 12px;
  border-radius: 12px;
  background: var(--zine-stamp-red-soft);
  color: var(--ft-color-primary);
  font-size: 13px;
  font-weight: 700;
  line-height: 1.2;
}

.stall-detail__nav-text {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.stall-detail__nav-chevron {
  width: 15px;
  height: 15px;
  flex: none;
}

.stall-detail__submit-pill {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 38px;
  padding: 0 12px;
  border-radius: 12px;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card-alt);
  color: var(--ft-color-text);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.2;
}

.stall-detail__action-icon {
  width: 15px;
  height: 15px;
  flex: none;
}

@media (max-width: 768px) {
  .stall-detail {
    width: calc(100% - var(--zine-page-padding-mobile) * 2);

    &__list {
      grid-template-columns: 1fr;
    }
  }
}

.stall-detail.is-mobile-app {
  width: 100%;
  max-width: none;
  margin: 0;
  padding: 12px 14px 28px;

  .stall-detail__list {
    grid-template-columns: 1fr;
    gap: 10px;
  }
}
</style>
