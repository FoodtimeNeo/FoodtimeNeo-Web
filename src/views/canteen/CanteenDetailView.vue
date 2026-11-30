<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useAsyncData } from '@/composables/useAsyncData.js';
import { fetchCanteen, fetchStalls } from '@/api/canteen.api.js';
import CanteenMenu from '@/components/canteen/CanteenMenu.vue';
import VenueRatingSummary from '@/components/venue/VenueRatingSummary.vue';
import LoadingState from '@/components/base/LoadingState.vue';
import EmptyState from '@/components/base/EmptyState.vue';
import ErrorState from '@/components/base/ErrorState.vue';
import MediaImage from '@/components/base/MediaImage.vue';
import AppIcon from '@/components/base/AppIcon.vue';
import CatalogQuickActions from '@/components/admin/CatalogQuickActions.vue';
import { useAuthStore } from '@/store/useAuthStore.js';
import { useCampusLocation } from '@/composables/useCampusLocation.js';
import { useAppShell, useMobileTitle } from '@/composables/useAppShell.js';
import {
  formatWalkSummary,
  hallDistanceMeters,
} from '@/utils/campusProjection.js';
const auth = useAuthStore();
const route = useRoute();
const { isMobileApp } = useAppShell();
const { setMobileTitle, clearMobileTitle } = useMobileTitle();
const infoSheetOpen = ref(false);
const { position: userFix } = useCampusLocation();
const canteenId = computed(() => String(route.params.canteenId));
const hall = useAsyncData((options) => fetchCanteen(canteenId.value, options), {
  cacheKey: () => `canteen:${canteenId.value}`,
  ttl: 0,
});
const distanceSummary = computed(() => {
  const m = hallDistanceMeters(hall.data.value, userFix.value);
  return m === null ? '' : formatWalkSummary(m);
});
const list = useAsyncData((options) => fetchStalls(canteenId.value, options), {
  initial: [],
  cacheKey: () => `stalls:${canteenId.value}`,
  ttl: 0,
});
watch(
  () => hall.data.value?.name,
  (name) => {
    if (name) setMobileTitle(route.path, name);
  },
  { immediate: true },
);
onBeforeUnmount(() => clearMobileTitle(route.path));
watch(canteenId, () => {
  infoSheetOpen.value = false;
  hall.cancel();
  list.cancel();
  hall.data.value = null;
  list.data.value = [];
  void hall.load();
  void list.load();
});
</script>
<template>
  <component
    :is="isMobileApp ? 'div' : 'main'"
    class="canteen-detail"
    :class="{ 'is-mobile-app': isMobileApp }"
  >
    <LoadingState v-if="hall.initialLoading.value" message="正在打开食堂…" />
    <ErrorState
      v-else-if="hall.error.value"
      :title="
        hall.error.value.code === 'NOT_FOUND' ? '食堂不存在' : '暂时无法加载'
      "
      :description="hall.error.value.message"
      @retry="hall.load"
    />
    <template v-else-if="hall.data.value">
      <div v-if="isMobileApp" class="canteen-detail__mobile-top">
        <header class="canteen-detail__mobile-card">
          <MediaImage
            v-if="hall.data.value.coverImageUrl"
            class="canteen-detail__mobile-cover"
            compact
            :src="hall.data.value.coverImageUrl"
            alt=""
          />
          <div class="canteen-detail__mobile-meta">
            <h1>{{ hall.data.value.name }}</h1>
            <p v-if="!list.loading.value && !list.error.value">
              <span
                v-if="hall.data.value.averageScore != null"
                class="canteen-detail__mobile-score"
              >
                ★ {{ Number(hall.data.value.averageScore).toFixed(1) }} ·
              </span>
              {{ list.data.value.length }} 个档口
            </p>
          </div>
          <div class="canteen-detail__mobile-btns">
            <RouterLink
              class="canteen-detail__review"
              :to="{
                name: 'venueReviews',
                params: { type: 'hall', targetId: canteenId },
              }"
              ><span>评价</span><AppIcon name="chevronRight"
            /></RouterLink>
            <button
              type="button"
              class="canteen-detail__info-trigger"
              data-testid="mobile-canteen-info-btn"
              @click="infoSheetOpen = true"
            >
              <span>信息</span><AppIcon name="chevronDown" />
            </button>
          </div>
        </header>
        <RouterLink
          class="canteen-detail__nav-strip"
          :to="{
            name: 'campusMap',
            query: { hall: canteenId, navigate: '1' },
          }"
        >
          <AppIcon class="canteen-detail__nav-icon" name="map" />
          <span class="canteen-detail__nav-text">{{
            distanceSummary ? `距您 步行 ${distanceSummary}` : '查看地图与路线'
          }}</span>
          <span class="canteen-detail__nav-cta"
            ><span>去这里</span><AppIcon name="chevronRight"
          /></span>
        </RouterLink>
      </div>

      <template v-else>
        <header class="canteen-detail__hero">
          <MediaImage
            v-if="hall.data.value.coverImageUrl"
            class="canteen-detail__hero-image"
            compact
            :src="hall.data.value.coverImageUrl"
            alt=""
          />
          <div>
            <h1>{{ hall.data.value.name }}</h1>
            <p v-if="!list.loading.value && !list.error.value">
              {{ list.data.value.length }} 个档口
              <template v-if="distanceSummary">
                · 步行 {{ distanceSummary }}</template
              >
            </p>
          </div>
          <div class="canteen-detail__hero-actions">
            <RouterLink
              class="canteen-detail__nav"
              :to="{
                name: 'campusMap',
                query: { hall: canteenId, navigate: '1' },
              }"
              ><span>去这里</span><AppIcon name="chevronRight"
            /></RouterLink>
            <RouterLink
              class="canteen-detail__review"
              :to="{
                name: 'venueReviews',
                params: { type: 'hall', targetId: canteenId },
              }"
              ><span>评价</span><AppIcon name="chevronRight"
            /></RouterLink>
          </div>
        </header>
        <details class="canteen-detail__info">
          <summary>
            <span>食堂信息</span
            ><AppIcon
              name="chevronDown"
              class="canteen-detail__summary-chevron"
            />
          </summary>
          <VenueRatingSummary
            :key="canteenId"
            type="hall"
            :target-id="canteenId"
          />
          <CatalogQuickActions
            :id="canteenId"
            type="dining-halls"
            :back-to="{ name: 'canteenList' }"
            @updated="hall.load"
            @images-changed="hall.load"
          />
          <RouterLink
            class="canteen-detail__submission"
            :to="{ name: 'stallSubmission', params: { canteenId } }"
            >投稿档口</RouterLink
          >
        </details>
      </template>

      <LoadingState v-if="list.initialLoading.value" message="正在读取档口…" />
      <ErrorState
        v-else-if="list.error.value"
        :description="list.error.value.message"
        @retry="list.load"
      />
      <EmptyState
        v-else-if="!list.data.value.length"
        title="这个食堂还没有档口"
      />
      <CanteenMenu
        v-else
        :key="canteenId"
        :canteen-id="canteenId"
        :stalls="list.data.value"
        :owner-id="auth.user?.id || ''"
        :mobile-app="isMobileApp"
      />

      <!-- 移动端底部抽屉：食堂信息 / 评分 / 快捷操作 / 投稿档口 -->
      <div
        v-if="isMobileApp && infoSheetOpen"
        class="canteen-sheet-backdrop"
        role="dialog"
        aria-modal="true"
        :aria-label="`${hall.data.value.name}食堂信息`"
        @click.self="infoSheetOpen = false"
      >
        <div class="canteen-sheet">
          <div class="canteen-sheet__head">
            <h2>{{ hall.data.value.name }}</h2>
            <button
              type="button"
              class="canteen-sheet__close"
              @click="infoSheetOpen = false"
            >
              关闭
            </button>
          </div>
          <VenueRatingSummary
            :key="canteenId"
            type="hall"
            :target-id="canteenId"
          />
          <CatalogQuickActions
            :id="canteenId"
            type="dining-halls"
            :back-to="{ name: 'canteenList' }"
            @updated="hall.load"
            @images-changed="hall.load"
          />
          <RouterLink
            class="button-ink canteen-sheet__submit"
            :to="{ name: 'stallSubmission', params: { canteenId } }"
            @click="infoSheetOpen = false"
            >投稿新档口</RouterLink
          >
        </div>
      </div>
    </template>
  </component>
</template>
<style scoped>
.canteen-detail {
  width: min(100%, 1080px);
  margin: 0 auto;
  padding: 12px 16px 24px;
}
.canteen-detail__hero {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px 16px;
  border: 1px solid var(--ft-border-subtle);
  border-radius: var(--ft-radius-card);
  background: var(--zine-paper-card-alt);
  box-shadow: var(--ft-shadow-card);
}
.canteen-detail__hero > div:not(.media-image) {
  flex: 1;
  min-width: 0;
}
.canteen-detail h1 {
  margin: 0;
  font: clamp(20px, 4.2vw, 28px) var(--ft-font-family-title);
  font-weight: 900;
  line-height: 1.25;
  overflow-wrap: anywhere;
}
.canteen-detail__hero p {
  margin: 5px 0 0;
  color: var(--ft-color-text-muted);
  font-size: 13px;
}
.canteen-detail__hero-image {
  width: 64px;
  height: 64px;
  min-height: 0;
  flex: none;
  border-radius: 12px;
  overflow: hidden;
}
.canteen-detail__hero-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  flex: none;
}
.canteen-detail__nav,
.canteen-detail__review {
  flex: none;
  min-height: 36px;
  padding: 0 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  border-radius: var(--ft-radius-pill);
  font-size: 13px;
  font-weight: 700;
  line-height: 1.2;
  transition:
    background var(--ft-transition-fast),
    transform var(--ft-transition-fast);
}
.canteen-detail__nav {
  background: var(--zine-paper-card);
  border: 1px solid var(--ft-border-control);
  color: var(--ft-color-text);
}
.canteen-detail__review {
  background: var(--zine-stamp-red-soft);
  color: var(--ft-color-primary);
}
.canteen-detail__nav:hover,
.canteen-detail__review:hover {
  transform: translateY(-1px);
}
.canteen-detail__info {
  padding: 4px 4px 10px;
}
.canteen-detail__info summary {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 38px;
  cursor: pointer;
  color: var(--ft-color-text-muted);
  font-size: 13px;
  list-style: none;
}
.canteen-detail__info summary::-webkit-details-marker {
  display: none;
}
.canteen-detail__summary-chevron {
  width: 15px;
  height: 15px;
  transition: transform var(--ft-transition-fast);
}
.canteen-detail__info[open] .canteen-detail__summary-chevron {
  transform: rotate(180deg);
}
@media (max-width: 768px) {
  .canteen-detail {
    padding: 10px 0 16px;
  }
  .canteen-detail__hero {
    margin: 0 12px;
    padding: 12px;
  }
  .canteen-detail__info {
    padding: 4px 14px 8px;
  }
}
.canteen-detail__submission {
  display: inline-flex;
  min-height: 44px;
  align-items: center;
  color: var(--ft-color-primary);
}
.canteen-detail.is-mobile-app {
  width: 100%;
  max-width: none;
  margin: 0;
  padding: 0;
  height: calc(100dvh - 51px - var(--app-mobile-safe-top));
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.canteen-detail__mobile-top {
  flex: none;
  padding: 10px 12px 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: var(--zine-paper-card);
  border-bottom: 1px solid var(--ft-border-subtle);
}
.canteen-detail__mobile-card {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 10px 11px;
  border: 1px solid var(--ft-border-subtle);
  border-radius: 14px;
  background: var(--zine-paper-card-alt);
}
.canteen-detail__mobile-cover {
  width: 52px;
  height: 52px;
  min-height: 0;
  flex: none;
  border-radius: 10px;
  overflow: hidden;
}
.canteen-detail__mobile-meta {
  flex: 1;
  min-width: 0;
}
.canteen-detail__mobile-meta h1 {
  font-size: 18px;
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.canteen-detail__mobile-meta p {
  margin: 3px 0 0;
  font-size: 12px;
  color: var(--ft-color-text-muted);
}
.canteen-detail__mobile-score {
  color: var(--zine-foil-gold);
  font-weight: 800;
}
.canteen-detail__mobile-btns {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 5px;
}
.canteen-detail__mobile-btns .canteen-detail__review {
  min-height: 30px;
  padding: 0 11px;
  font-size: 12px;
}
.canteen-detail__info-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-height: 28px;
  padding: 0 10px;
  border-radius: 14px;
  border: 1px solid var(--ft-border-control);
  background: var(--zine-paper-card);
  color: var(--ft-color-text-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
}
.canteen-detail__mobile-btns svg,
.canteen-detail__nav-cta svg {
  width: 14px;
  height: 14px;
}
.canteen-detail__nav-strip {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 38px;
  padding: 6px 10px 6px 12px;
  border: 1px solid var(--ft-border-subtle);
  border-radius: 12px;
  background: var(--zine-paper-card-alt);
}
.canteen-detail__nav-icon {
  width: 16px;
  height: 16px;
  flex: none;
  color: var(--ft-color-primary);
}
.canteen-detail__nav-text {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
  color: var(--ft-color-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.canteen-detail__nav-cta {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-height: 26px;
  padding: 0 10px;
  border-radius: 12px;
  background: var(--zine-stamp-red-soft);
  color: var(--ft-color-primary);
  font-size: 12px;
  font-weight: 800;
  line-height: 1.2;
}
.canteen-sheet-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: flex-end;
  background: rgb(26 22 19 / 48%);
}
.canteen-sheet {
  width: 100%;
  max-height: 76dvh;
  overflow-y: auto;
  padding: 16px 16px calc(20px + var(--app-mobile-safe-bottom));
  border-radius: 18px 18px 0 0;
  background: var(--zine-paper-card);
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.canteen-sheet__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.canteen-sheet__head h2 {
  margin: 0;
  font-family: var(--ft-font-family-title);
  font-size: 18px;
}
.canteen-sheet__close {
  min-height: 36px;
  padding: 0 12px;
  border: 1px solid var(--ft-border-control);
  border-radius: 999px;
  background: var(--zine-paper-card-alt);
  color: var(--ft-color-text);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}
.canteen-sheet__submit {
  width: 100%;
  text-align: center;
}
</style>
