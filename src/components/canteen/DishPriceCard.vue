<script setup>
import { computed } from 'vue';
import MediaImage from '@/components/base/MediaImage.vue';
import { formatPrice } from '@/utils/mediaUrl.js';
import { PRICE_UNITS } from '@/utils/priceHistory.js';
import { dishTagBadges } from '@/utils/dishTags.js';

const props = defineProps({
  dish: { type: Object, required: true },
  canteenId: { type: String, required: true },
  rating: { type: Number, default: null },
});

const formattedPrice = computed(() => {
  if (props.dish.price === null || props.dish.price === undefined) {
    return '价格未知';
  }
  const base = formatPrice(props.dish.price);
  const unit = props.dish.priceUnit;
  if (unit && unit !== 'unspecified' && PRICE_UNITS[unit]) {
    return `${base}/${PRICE_UNITS[unit]}`;
  }
  return base;
});

const tags = computed(() =>
  props.dish.tags?.length ? dishTagBadges(props.dish.tags, undefined, 3) : [],
);
</script>

<template>
  <RouterLink
    class="dish-price"
    :to="{
      name: 'dishDetail',
      params: { canteenId, stallId: dish.stallId, dishId: dish.id },
    }"
  >
    <div class="dish-price__thumb">
      <MediaImage
        compact
        fit="cover"
        :src="dish.coverImageUrl || ''"
        alt=""
        empty="待实拍"
      />
    </div>
    <div class="dish-price__body">
      <span class="dish-price__name">{{ dish.name }}</span>
      <p v-if="dish.description" class="dish-price__desc">
        {{ dish.description }}
      </p>
      <div v-if="tags.length" class="dish-price__tags">
        <span v-for="badge in tags" :key="badge.code" class="dish-price__tag">
          {{ badge.label }}
        </span>
      </div>
      <div class="dish-price__footer">
        <span
          class="dish-price__rating"
          :class="{ 'is-rated': rating !== null }"
          :aria-label="
            rating === null ? '暂无评分' : `评分 ${rating.toFixed(1)} 分`
          "
        >
          <template v-if="rating !== null">
            <span aria-hidden="true">★</span> {{ rating.toFixed(1) }} 分
          </template>
          <template v-else>暂无评分</template>
        </span>
        <span class="dish-price__price">{{ formattedPrice }}</span>
      </div>
    </div>
  </RouterLink>
</template>

<style scoped lang="scss">
.dish-price {
  display: flex;
  align-items: stretch;
  gap: 12px;
  padding: 11px 12px;
  border: 1px solid var(--ft-border-subtle);
  border-radius: 14px;
  background: var(--zine-paper-card-alt);
  color: inherit;
  text-decoration: none;
  transition:
    border-color var(--ft-transition-fast),
    background var(--ft-transition-fast),
    transform var(--ft-transition-fast);

  &:hover {
    border-color: var(--ft-border-control);
    background: var(--zine-paper-card);
  }

  &__thumb {
    flex: none;
    width: 78px;
    height: 78px;
    border-radius: 10px;
    overflow: hidden;
    background: var(--zine-paper-card);

    :deep(.media-image) {
      width: 100%;
      height: 100%;
      min-height: 0;
      border-radius: 10px;
    }
  }

  &__body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  &__name {
    font-size: 15px;
    font-weight: 700;
    line-height: 1.35;
    color: var(--ft-color-text);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    overflow-wrap: anywhere;
  }

  &__desc {
    margin: 0;
    font-size: 12px;
    line-height: 1.35;
    color: var(--ft-color-text-muted);
    display: -webkit-box;
    -webkit-line-clamp: 1;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  &__tags {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  &__tag {
    padding: 1px 6px;
    border-radius: 6px;
    background: var(--zine-paper-card);
    border: 1px solid var(--ft-border-subtle);
    color: var(--ft-color-text-muted);
    font-size: 10.5px;
    font-weight: 600;
    line-height: 1.45;
  }

  &__footer {
    margin-top: auto;
    padding-top: 4px;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }

  &__rating {
    color: var(--ft-color-text-muted);
    font-size: 12px;
    white-space: nowrap;

    &.is-rated {
      color: var(--zine-foil-gold);
      font-weight: 700;
    }
  }

  &__price {
    flex: none;
    font-size: 16px;
    font-weight: 800;
    line-height: 1.15;
    color: var(--ft-color-primary);
    font-variant-numeric: tabular-nums;
  }
}
</style>
