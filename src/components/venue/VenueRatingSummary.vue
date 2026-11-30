<script setup>
import { useAsyncData } from '@/composables/useAsyncData.js';
import { fetchVenueRating } from '@/api/venue-review.api.js';
import AppIcon from '@/components/base/AppIcon.vue';

const props = defineProps({
  type: { type: String, required: true },
  targetId: { type: String, required: true },
  compact: { type: Boolean, default: false },
});

const { data, error, load } = useAsyncData((options) =>
  fetchVenueRating(props.type, props.targetId, options),
);
</script>

<template>
  <div class="venue-summary" :class="{ 'is-compact': compact }">
    <div class="venue-summary__score">
      <template v-if="data">
        <span
          v-if="
            data.averageScore != null &&
            Number.isFinite(Number(data.averageScore))
          "
          :class="compact ? 'venue-summary__star' : 'zine-rating-stamp'"
        >
          <template v-if="compact">★ </template
          >{{ Number(data.averageScore).toFixed(1) }}
        </span>
        <span v-else class="venue-summary__empty">暂无评分</span>
        <span class="venue-summary__count"
          >{{ data.reviewCount ?? 0 }} 条评价</span
        >
      </template>
      <p v-else-if="error" class="venue-summary__error" role="alert">
        评分暂时无法加载
        <button class="review-action" type="button" @click="load">重试</button>
      </p>
      <span v-else class="venue-summary__empty">读取评分…</span>
    </div>

    <div class="venue-summary__actions">
      <RouterLink
        class="review-action"
        :to="{ name: 'venueReviews', params: { type, targetId } }"
      >
        <span>{{ compact ? '评价' : '查看评论' }}</span>
        <AppIcon :name="compact ? 'chevronRight' : 'arrowRight'" />
      </RouterLink>
      <RouterLink
        :class="compact ? 'venue-summary__write' : 'button-ink'"
        :to="{ name: 'venueReviewCreate', params: { type, targetId } }"
      >
        写点评
      </RouterLink>
    </div>
  </div>
</template>

<style scoped>
.venue-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 12px;
  margin: 14px 0;
}

.venue-summary__score,
.venue-summary__actions {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
}

.venue-summary__empty,
.venue-summary__count {
  font-size: 13px;
  color: var(--ft-color-text-muted);
}

.venue-summary__star {
  font-size: 14px;
  font-weight: 800;
  color: var(--zine-foil-gold);
}

.venue-summary__error {
  margin: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--ft-color-danger);
}

.venue-summary .review-action {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ft-color-text-muted);
  line-height: 1.2;
}

.venue-summary.is-compact {
  margin: 0;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card-alt);
  flex-wrap: nowrap;
  gap: 8px;
}

.venue-summary.is-compact .venue-summary__score {
  min-width: 0;
  gap: 6px;
}

.venue-summary.is-compact .venue-summary__actions {
  flex: none;
  gap: 6px;
}

.venue-summary.is-compact .review-action {
  min-height: 30px;
  padding: 0 10px;
  border-radius: 999px;
  background: var(--zine-paper-card);
  border: 1px solid var(--ft-border-subtle);
  color: var(--ft-color-text);
  font-size: 12px;
}

.venue-summary__write {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 30px;
  padding: 0 11px;
  border-radius: 999px;
  background: var(--zine-stamp-red-soft);
  color: var(--ft-color-primary);
  font-size: 12px;
  font-weight: 700;
  line-height: 1.2;
}
</style>
