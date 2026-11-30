<script setup>
import { computed, ref, watch } from 'vue';
import { useAsyncData } from '@/composables/useAsyncData.js';
import { fetchCanteens } from '@/api/canteen.api.js';
import { fetchDailyRecommendations } from '@/api/recommendation.api.js';
import { useAuthStore } from '@/store/useAuthStore.js';
import { useCampusLocation } from '@/composables/useCampusLocation.js';
import {
  formatWalkSummary,
  hallDistanceMeters,
} from '@/utils/campusProjection.js';
import {
  getCanteenCoverImage,
  getDishCoverImage,
} from '@/utils/homeVisuals.js';
import { safeMediaUrl } from '@/utils/mediaUrl.js';
import MediaImage from '@/components/base/MediaImage.vue';
import AppIcon from '@/components/base/AppIcon.vue';
import LoadingState from '@/components/base/LoadingState.vue';
import EmptyState from '@/components/base/EmptyState.vue';
import ErrorState from '@/components/base/ErrorState.vue';

const AREA_STORAGE_KEY = 'foodtime:mobile-dining:area';
const AREAS = ['全部', '主校区', '东区'];

const auth = useAuthStore();
const {
  data: canteens,
  error: canteensError,
  initialLoading: canteensLoading,
  load: loadCanteens,
} = useAsyncData(fetchCanteens, {
  initial: [],
  cacheKey: 'canteens_list',
  ttl: 0,
});

const {
  data: recommendations,
  loading: recommendationsLoading,
  error: recommendationsError,
  load: loadRecommendations,
  cancel: cancelRecommendations,
} = useAsyncData(fetchDailyRecommendations, { initial: [], immediate: false });

watch(
  () => (auth.user ? `${auth.user.id}:${auth.user.role}` : ''),
  (actor) => {
    cancelRecommendations();
    recommendations.value = [];
    recommendationsError.value = null;
    if (actor) void loadRecommendations();
  },
  { immediate: true },
);

const {
  position: userFix,
  locating,
  error: locationError,
  locateOnce,
} = useCampusLocation();

function readSavedArea() {
  try {
    const saved = sessionStorage.getItem(AREA_STORAGE_KEY);
    return AREAS.includes(saved) ? saved : '全部';
  } catch {
    return '全部';
  }
}

const activeArea = ref(readSavedArea());
const sortByDistance = ref(false);

function selectArea(area) {
  activeArea.value = area;
  try {
    sessionStorage.setItem(AREA_STORAGE_KEY, area);
  } catch {
    /* Best effort only. */
  }
}

async function toggleDistanceSort() {
  if (locating.value) return;
  if (sortByDistance.value && userFix.value) {
    sortByDistance.value = false;
    return;
  }
  const fix = await locateOnce();
  if (fix) sortByDistance.value = true;
}

const visibleRecommendations = computed(() =>
  (recommendations.value || []).slice(0, 6),
);

const displayedHalls = computed(() => {
  const list = (canteens.value || []).filter((hall) => {
    const name = String(hall?.name || '');
    const isEast = name.includes('东区');
    if (activeArea.value === '东区') return isEast;
    if (activeArea.value === '主校区') return !isEast;
    return true;
  });
  if (!sortByDistance.value || !userFix.value) return list;
  return [...list].sort((a, b) => {
    const da = hallDistanceMeters(a, userFix.value) ?? Infinity;
    const db = hallDistanceMeters(b, userFix.value) ?? Infinity;
    return da === db ? 0 : da - db;
  });
});

function hallMetaLabel(hall) {
  const name = String(hall?.name || '');
  let location = '主校区';
  if (name.includes('东区')) {
    location = '东区';
  } else if (name.includes('明湖')) {
    if (name.includes('1楼')) location = '明湖 · 1层';
    else if (name.includes('2楼')) location = '明湖 · 2层';
    else if (name.includes('3楼')) location = '明湖 · 3层';
    else location = '明湖餐厅';
  } else if (name.includes('学活')) {
    if (name.includes('一楼')) location = '学活 · 1层';
    else if (name.includes('二楼')) location = '学活 · 2层';
    else location = '学生活动中心';
  }
  const rawCount = hall?.stallCount ?? hall?.stallsCount;
  if (
    rawCount !== undefined &&
    rawCount !== null &&
    rawCount !== '' &&
    Number.isFinite(Number(rawCount)) &&
    Number(rawCount) >= 0
  ) {
    return `${location} · ${Number(rawCount)}个档口`;
  }
  return location;
}

function hallScoreLabel(hall) {
  const raw = hall?.averageScore ?? hall?.rating;
  if (raw === null || raw === undefined || raw === '') return '';
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return '';
  return `★ ${num.toFixed(1)}`;
}

function hallWalkLabel(hall) {
  if (!userFix.value) return '';
  const meters = hallDistanceMeters(hall, userFix.value);
  return meters === null ? '' : formatWalkSummary(meters);
}

function recRemoteCover(item) {
  return safeMediaUrl(item?.coverImageUrl || '');
}

function recFallbackCover(item) {
  return getDishCoverImage({ ...item, coverImageUrl: '' });
}

function hallRemoteCover(hall) {
  if (!hall) return '';
  return safeMediaUrl(hall.coverImageUrl || '');
}

function hallFallbackCover(hall) {
  return getCanteenCoverImage({ ...hall, coverImageUrl: '' });
}
</script>

<template>
  <div class="mobile-dining" data-testid="mobile-dining-view">
    <!-- 顶部发现搜索栏 + 地图按钮（1:1 复刻 Android DiningScreen） -->
    <div class="mobile-dining__search-row">
      <RouterLink
        class="mobile-dining__search-pill"
        :to="{ name: 'dishSearch' }"
        aria-label="搜索菜品、档口或食记"
        data-testid="mobile-dining-search"
      >
        <AppIcon class="mobile-dining__search-icon" name="search" />
        <span class="mobile-dining__search-hint">搜菜品、档口或食记</span>
        <span class="mobile-dining__search-cta">搜索</span>
      </RouterLink>
      <RouterLink
        class="mobile-dining__map-btn"
        :to="{ name: 'campusMap' }"
        aria-label="食堂地图"
        data-testid="mobile-dining-map"
      >
        <AppIcon class="mobile-dining__map-icon" name="map" />
        <span>地图</span>
      </RouterLink>
    </div>

    <!-- 精准选餐横幅入口 -->
    <RouterLink
      class="mobile-dining__smart-banner"
      :to="{ name: 'smartRecommend' }"
      aria-label="今天吃什么，按单份预算和口味标签精准选餐"
      data-testid="mobile-dining-smart"
    >
      <div class="mobile-dining__smart-copy">
        <strong>今天吃什么 · 精准选餐</strong>
        <span>单份预算 · 品类肉类做法 · 忌口排除 · 帮我抽一道</span>
      </div>
      <span class="mobile-dining__smart-go"
        ><span>去选餐</span><AppIcon name="chevronRight"
      /></span>
    </RouterLink>

    <!-- 今日推荐横向滑动发现条 -->
    <section
      v-if="auth.isAuthenticated"
      class="mobile-dining__rec-section"
      aria-labelledby="mobile-rec-heading"
    >
      <div class="mobile-dining__section-head">
        <h2 id="mobile-rec-heading">今日推荐</h2>
        <span class="mobile-dining__section-sub">精选档口</span>
      </div>

      <div
        v-if="recommendationsLoading && !visibleRecommendations.length"
        class="mobile-dining__rec-status"
        role="status"
      >
        今日菜单正在翻页…
      </div>
      <div
        v-else-if="recommendationsError && !visibleRecommendations.length"
        class="mobile-dining__rec-status is-error"
      >
        <span>{{
          recommendationsError.message || '今日推荐暂时无法加载'
        }}</span>
        <button
          type="button"
          class="mobile-dining__retry-chip"
          @click="loadRecommendations"
        >
          再试一次
        </button>
      </div>
      <div
        v-else-if="visibleRecommendations.length"
        class="mobile-dining__rec-track"
        role="region"
        aria-label="今日推荐档口列表"
        tabindex="0"
      >
        <RouterLink
          v-for="item in visibleRecommendations"
          :key="item.id"
          class="mobile-dining__rec-card"
          :to="item.route"
        >
          <div class="mobile-dining__rec-cover">
            <MediaImage
              v-if="recRemoteCover(item)"
              compact
              fit="cover"
              :src="recRemoteCover(item)"
              :alt="item.name"
            />
            <img
              v-else
              class="mobile-dining__cover-img"
              :src="recFallbackCover(item)"
              :alt="item.name"
              loading="lazy"
              decoding="async"
            />
            <span class="mobile-dining__rec-hall">{{ item.canteenName }}</span>
          </div>
          <div class="mobile-dining__rec-body">
            <h3>{{ item.name }}</h3>
            <div class="mobile-dining__rec-meta">
              <span v-if="item.rating != null" class="mobile-dining__rec-score">
                ★ {{ Number(item.rating).toFixed(1) }}
              </span>
              <span v-if="item.reviewCount > 0" class="mobile-dining__rec-chip">
                {{ item.reviewCount }}条评价
              </span>
              <span v-else class="mobile-dining__rec-muted">进店看看</span>
            </div>
          </div>
        </RouterLink>
      </div>
    </section>

    <!-- 全部食堂标题 + 按距离开关 + 校区筛选 -->
    <section
      class="mobile-dining__halls"
      aria-labelledby="mobile-halls-heading"
    >
      <div class="mobile-dining__section-head">
        <h2 id="mobile-halls-heading">
          全部食堂 ({{ displayedHalls.length }})
        </h2>
        <button
          type="button"
          class="mobile-dining__distance-chip"
          :class="{ 'is-active': sortByDistance && userFix }"
          :disabled="locating"
          data-testid="mobile-dining-distance"
          @click="toggleDistanceSort"
        >
          {{
            locating
              ? '定位中…'
              : sortByDistance && userFix
                ? '按距离 ✓'
                : '按距离'
          }}
        </button>
      </div>

      <div
        class="mobile-dining__area-chips"
        role="tablist"
        aria-label="校区筛选"
      >
        <button
          v-for="area in AREAS"
          :key="area"
          type="button"
          role="tab"
          class="mobile-dining__area-chip"
          :class="{ 'is-active': activeArea === area }"
          :aria-selected="activeArea === area"
          @click="selectArea(area)"
        >
          {{ area }}
        </button>
      </div>

      <p v-if="locationError" class="mobile-dining__loc-error" role="status">
        {{ locationError }}
      </p>

      <LoadingState v-if="canteensLoading" message="正在准备食堂…" />
      <ErrorState
        v-else-if="canteensError"
        title="食堂暂时无法加载"
        :description="canteensError.message"
        @retry="loadCanteens"
      />
      <EmptyState
        v-else-if="!displayedHalls.length"
        title="暂无食堂"
        description="可切换“全部”查看"
      >
        <button
          v-if="activeArea !== '全部'"
          type="button"
          class="button-ink"
          @click="selectArea('全部')"
        >
          查看全部食堂
        </button>
      </EmptyState>
      <div v-else class="mobile-dining__grid">
        <RouterLink
          v-for="hall in displayedHalls"
          :key="hall.id"
          class="mobile-dining__hall-card"
          :to="{ name: 'canteenDetail', params: { canteenId: hall.id } }"
          :data-testid="`mobile-hall-card-${hall.id}`"
        >
          <div class="mobile-dining__hall-cover">
            <MediaImage
              v-if="hallRemoteCover(hall)"
              compact
              fit="cover"
              :src="hallRemoteCover(hall)"
              :alt="hall.name"
            />
            <img
              v-else
              class="mobile-dining__cover-img"
              :src="hallFallbackCover(hall)"
              :alt="hall.name"
              loading="lazy"
              decoding="async"
            />
            <span
              v-if="hallScoreLabel(hall)"
              class="mobile-dining__hall-score"
              >{{ hallScoreLabel(hall) }}</span
            >
            <span v-if="hallWalkLabel(hall)" class="mobile-dining__hall-dist">{{
              hallWalkLabel(hall)
            }}</span>
          </div>
          <div class="mobile-dining__hall-body">
            <h3>{{ hall.name }}</h3>
            <p>{{ hallMetaLabel(hall) }}</p>
          </div>
        </RouterLink>
      </div>
    </section>

    <!-- 右下角一键点评悬浮按钮（1:1 复刻 Android DiningScreen） -->
    <RouterLink
      v-if="auth.isAuthenticated"
      class="mobile-dining__quick-review-fab"
      :to="{ name: 'quickReview' }"
      aria-label="一键点评"
      title="一键点评"
      data-testid="mobile-quick-review-fab"
    >
      <AppIcon name="edit" class="mobile-dining__quick-review-icon" />
    </RouterLink>
  </div>
</template>

<style scoped>
.mobile-dining {
  padding: 12px 14px 84px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.mobile-dining__search-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.mobile-dining__search-pill {
  flex: 1;
  min-width: 0;
  min-height: 44px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 5px 4px 13px;
  border: 1px solid var(--ft-border-control);
  border-radius: 22px;
  background: var(--zine-paper-card-alt);
  color: var(--ft-color-text-muted);
  transition: border-color var(--ft-transition-fast);
}

.mobile-dining__search-pill:active {
  border-color: var(--ft-color-primary);
}

.mobile-dining__search-icon {
  width: 18px;
  height: 18px;
  flex: none;
  color: var(--ft-color-text-muted);
}

.mobile-dining__search-hint {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mobile-dining__search-cta {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 34px;
  padding: 0 13px;
  border-radius: 18px;
  background: var(--ft-color-primary);
  color: #fff;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.2;
}

.mobile-dining__map-btn {
  flex: none;
  min-height: 44px;
  padding: 0 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  border: 1px solid var(--ft-border-control);
  border-radius: 22px;
  background: var(--zine-paper-card);
  color: var(--ft-color-text);
  font-size: 13px;
  font-weight: 700;
  line-height: 1.2;
}

.mobile-dining__map-btn:active {
  background: var(--zine-paper-card-alt);
}

.mobile-dining__map-icon {
  width: 17px;
  height: 17px;
  color: var(--ft-color-primary);
}

.mobile-dining__smart-banner {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 12px 11px 14px;
  border: 1px solid var(--ft-border-subtle);
  border-radius: 14px;
  background: var(--zine-paper-card-alt);
  box-shadow: var(--ft-shadow-card);
  transition: transform var(--ft-transition-fast);
}

.mobile-dining__smart-banner:active {
  transform: scale(0.99);
}

.mobile-dining__smart-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.mobile-dining__smart-copy strong {
  font-size: 14px;
  font-weight: 800;
  color: var(--ft-color-text);
  line-height: 1.3;
}

.mobile-dining__smart-copy span {
  font-size: 11.5px;
  color: var(--ft-color-text-muted);
  line-height: 1.35;
}

.mobile-dining__smart-go {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-height: 28px;
  padding: 0 10px;
  border-radius: 14px;
  background: var(--zine-stamp-red-soft);
  color: var(--ft-color-primary);
  font-size: 12px;
  font-weight: 800;
  line-height: 1.2;
}

.mobile-dining__smart-go svg {
  width: 14px;
  height: 14px;
}

.mobile-dining__section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.mobile-dining__section-head h2 {
  margin: 0;
  font-family: var(--ft-font-family-title);
  font-size: 19px;
  font-weight: 900;
  color: var(--ft-color-text);
  line-height: 1.25;
}

.mobile-dining__section-sub {
  font-size: 12px;
  color: var(--ft-color-text-muted);
}

.mobile-dining__rec-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 2px;
}

.mobile-dining__rec-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 14px;
  background: var(--zine-paper-card-alt);
  color: var(--ft-color-text-muted);
  font-size: 13px;
}

.mobile-dining__rec-status.is-error {
  color: var(--ft-color-primary);
}

.mobile-dining__retry-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid var(--ft-border-control);
  border-radius: 999px;
  background: var(--zine-paper-card);
  color: var(--ft-color-text);
  font-size: 12px;
  font-weight: 700;
  line-height: 1.2;
  cursor: pointer;
}

.mobile-dining__rec-track {
  display: flex;
  gap: 10px;
  margin: 0 -14px;
  padding: 2px 14px 6px;
  overflow-x: auto;
  scroll-snap-type: x proximity;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}

.mobile-dining__rec-track::-webkit-scrollbar {
  display: none;
}

.mobile-dining__rec-card {
  flex: 0 0 172px;
  scroll-snap-align: start;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--ft-border-subtle);
  border-radius: 14px;
  overflow: hidden;
  background: var(--zine-paper-card);
  box-shadow: var(--ft-shadow-card);
}

.mobile-dining__rec-cover {
  position: relative;
  height: 106px;
  background: var(--zine-paper-card-alt);
  overflow: hidden;
}

.mobile-dining__rec-cover :deep(.media-image) {
  width: 100%;
  height: 100%;
  min-height: 0;
}

.mobile-dining__cover-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.mobile-dining__rec-hall {
  position: absolute;
  top: 7px;
  left: 7px;
  max-width: calc(100% - 14px);
  padding: 2px 7px;
  border-radius: 9px;
  background: rgb(43 28 20 / 74%);
  color: #fff;
  font-size: 10.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mobile-dining__rec-body {
  padding: 9px 10px 10px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.mobile-dining__rec-body h3 {
  margin: 0;
  font-family: var(--ft-font-family-title);
  font-size: 14.5px;
  font-weight: 800;
  color: var(--ft-color-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mobile-dining__rec-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 11px;
}

.mobile-dining__rec-score {
  color: var(--zine-foil-gold);
  font-weight: 800;
}

.mobile-dining__rec-chip {
  padding: 1px 6px;
  border-radius: 7px;
  background: var(--zine-paper-card-alt);
  color: var(--ft-color-text-muted);
}

.mobile-dining__rec-muted {
  color: var(--ft-color-text-muted);
}

.mobile-dining__halls {
  display: flex;
  flex-direction: column;
  gap: 9px;
  margin-top: 2px;
}

.mobile-dining__distance-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 32px;
  padding: 0 11px;
  border: 1px solid var(--ft-border-control);
  border-radius: 16px;
  background: var(--zine-paper-card-alt);
  color: var(--ft-color-text-muted);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
}

.mobile-dining__distance-chip.is-active {
  border-color: var(--ft-color-primary);
  background: var(--zine-stamp-red-soft);
  color: var(--ft-color-primary);
  font-weight: 800;
}

.mobile-dining__area-chips {
  display: flex;
  align-items: center;
  gap: 8px;
}

.mobile-dining__area-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 32px;
  padding: 0 13px;
  border: 1px solid transparent;
  border-radius: 16px;
  background: var(--zine-paper-card-alt);
  color: var(--ft-color-text-muted);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
}

.mobile-dining__area-chip.is-active {
  border-color: var(--ft-color-primary);
  background: var(--zine-stamp-red-soft);
  color: var(--ft-color-primary);
  font-weight: 800;
}

.mobile-dining__loc-error {
  margin: 0;
  font-size: 12px;
  color: var(--ft-color-text-muted);
}

.mobile-dining__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.mobile-dining__hall-card {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--ft-border-subtle);
  border-radius: 14px;
  overflow: hidden;
  background: var(--zine-paper-card);
  box-shadow: var(--ft-shadow-card);
  transition: transform var(--ft-transition-fast);
}

.mobile-dining__hall-card:active {
  transform: scale(0.985);
}

.mobile-dining__hall-cover {
  position: relative;
  aspect-ratio: 1 / 0.72;
  background: var(--zine-paper-card-alt);
  overflow: hidden;
}

.mobile-dining__hall-cover :deep(.media-image) {
  width: 100%;
  height: 100%;
  min-height: 0;
}

.mobile-dining__hall-score {
  position: absolute;
  top: 7px;
  right: 7px;
  padding: 2px 7px;
  border-radius: 9px;
  background: rgb(43 28 20 / 80%);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
}

.mobile-dining__hall-dist {
  position: absolute;
  left: 7px;
  bottom: 7px;
  padding: 2px 7px;
  border-radius: 9px;
  background: rgb(43 28 20 / 76%);
  color: #fff;
  font-size: 10.5px;
  font-weight: 600;
}

.mobile-dining__hall-body {
  padding: 9px 10px 11px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.mobile-dining__hall-body h3 {
  margin: 0;
  font-family: var(--ft-font-family-title);
  font-size: 15px;
  font-weight: 800;
  color: var(--ft-color-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mobile-dining__hall-body p {
  margin: 0;
  font-size: 12px;
  color: var(--ft-color-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mobile-dining__quick-review-fab {
  position: fixed;
  right: 16px;
  bottom: calc(76px + var(--app-mobile-safe-bottom));
  z-index: 30;
  width: 54px;
  height: 54px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--ft-color-primary);
  color: #fff;
  box-shadow: 0 6px 18px rgb(194 43 22 / 34%);
  transition: transform var(--ft-transition-fast);
}

.mobile-dining__quick-review-fab:active {
  transform: scale(0.94);
}

.mobile-dining__quick-review-icon {
  width: 22px;
  height: 22px;
}
</style>
