<script setup>
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import {
  axisAmount,
  PRICE_UNITS,
  recordedPrice,
  stepCoordinates,
} from '@/utils/priceHistory.js';
import { formatTime } from '@/utils/recordLabels.js';

const props = defineProps({ run: { type: Object, required: true } });
const host = ref(null);
const width = ref(340);
const selected = ref(0);
const gradientId = `price-fill-${useId()}`;
const CHART_HEIGHT = 200;

const geometry = computed(() =>
  stepCoordinates(props.run, width.value, CHART_HEIGHT, 12),
);
const current = computed(() => geometry.value.points[selected.value]);
const unitLabel = computed(() =>
  props.run.unit === 'unspecified'
    ? '元'
    : `元/${PRICE_UNITS[props.run.unit] || '元'}`,
);
const showMidDate = computed(
  () => props.run.end - props.run.start > 2 * 24 * 60 * 60 * 1000,
);
const midDate = computed(() => (props.run.start + props.run.end) / 2);

let observer;
watch(
  () => props.run,
  () => {
    selected.value = Math.max(0, props.run.points.length - 1);
  },
  { immediate: true },
);

onMounted(() => {
  if (typeof ResizeObserver !== 'undefined' && host.value) {
    observer = new ResizeObserver(([entry]) => {
      width.value = Math.max(220, Math.round(entry.contentRect.width - 24));
    });
    observer.observe(host.value);
  }
});
onBeforeUnmount(() => observer?.disconnect());

function choose(event) {
  if (!geometry.value.points.length) return;
  const box = event.currentTarget.getBoundingClientRect();
  const x = ((event.clientX - box.left) * width.value) / box.width;
  let best = 0;
  geometry.value.points.forEach((point, i) => {
    if (Math.abs(point.x - x) <= Math.abs(geometry.value.points[best].x - x))
      best = i;
  });
  selected.value = best;
}

function move(delta) {
  selected.value = Math.max(
    0,
    Math.min(geometry.value.points.length - 1, selected.value + delta),
  );
}

const shortDate = (time) =>
  new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
  }).format(time);
</script>

<template>
  <section ref="host" class="price-chart">
    <div class="price-chart__head">
      <span class="price-chart__unit">单位 · {{ unitLabel }}</span>
      <span v-if="current" class="price-chart__selected" aria-live="polite">
        {{ formatTime(current.entry.recordedAt) }} ·
        <strong>{{ recordedPrice(current.price, run.unit) }}</strong>
      </span>
    </div>

    <svg
      :viewBox="`0 0 ${width} ${CHART_HEIGHT}`"
      role="group"
      tabindex="0"
      aria-label="价格阶梯折线图，点击选择记录，左右方向键切换记录"
      @click="choose"
      @keydown.left.prevent="move(-1)"
      @keydown.right.prevent="move(1)"
    >
      <defs>
        <linearGradient :id="gradientId" x1="0" y1="0" x2="0" y2="1">
          <stop
            offset="0%"
            stop-color="var(--ft-color-primary)"
            stop-opacity="0.22"
          />
          <stop
            offset="100%"
            stop-color="var(--ft-color-primary)"
            stop-opacity="0"
          />
        </linearGradient>
      </defs>

      <g v-for="(tick, idx) in geometry.ticks" :key="idx">
        <line
          :x1="geometry.left"
          :x2="geometry.right"
          :y1="
            geometry.bottom -
            (idx / (geometry.ticks.length - 1)) *
              (geometry.bottom - geometry.top)
          "
          :y2="
            geometry.bottom -
            (idx / (geometry.ticks.length - 1)) *
              (geometry.bottom - geometry.top)
          "
          class="grid"
        />
        <text
          :x="geometry.left - 8"
          :y="
            geometry.bottom -
            (idx / (geometry.ticks.length - 1)) *
              (geometry.bottom - geometry.top) +
            4
          "
          text-anchor="end"
          class="axis-label"
        >
          {{ axisAmount(tick) }}
        </text>
      </g>

      <path
        v-if="geometry.areaPath"
        :d="geometry.areaPath"
        :fill="`url(#${gradientId})`"
      />
      <path :d="geometry.path" class="trend" />

      <circle
        v-if="geometry.endPoint"
        :cx="geometry.endPoint.x"
        :cy="geometry.endPoint.y"
        r="7"
        class="end-halo"
      />
      <circle
        v-if="geometry.endPoint"
        :cx="geometry.endPoint.x"
        :cy="geometry.endPoint.y"
        r="3.5"
        class="end-dot"
      />

      <circle
        v-for="point in geometry.points"
        :key="point.entry.id"
        :cx="point.x"
        :cy="point.y"
        r="3.5"
        class="dot"
      />
      <circle
        v-if="current"
        :cx="current.x"
        :cy="current.y"
        r="5.5"
        class="selected"
      />

      <text :x="geometry.left" :y="CHART_HEIGHT - 8" class="axis-label">
        {{ shortDate(run.start) }}
      </text>
      <text
        v-if="showMidDate"
        :x="(geometry.left + geometry.right) / 2"
        :y="CHART_HEIGHT - 8"
        text-anchor="middle"
        class="axis-label"
      >
        {{ shortDate(midDate) }}
      </text>
      <text
        :x="geometry.right"
        :y="CHART_HEIGHT - 8"
        text-anchor="end"
        class="axis-label"
      >
        {{ shortDate(run.end) }}
      </text>
    </svg>
  </section>
</template>

<style scoped lang="scss">
.price-chart {
  min-width: 0;
  background: var(--zine-paper-card-alt);
  padding: 14px 12px 10px;
  border: 1px solid var(--ft-border-subtle);
  border-radius: 16px;
}

.price-chart__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 10px;
  margin-bottom: 8px;
  padding: 0 2px;
}

.price-chart__unit {
  font-size: 12px;
  font-weight: 600;
  color: var(--ft-color-text-muted);
}

.price-chart__selected {
  font-size: 12px;
  color: var(--ft-color-text-muted);
  font-variant-numeric: tabular-nums;

  strong {
    color: var(--ft-color-primary);
    font-weight: 700;
  }
}

svg {
  display: block;
  width: 100%;
  height: 200px;
  cursor: crosshair;
  outline: none;
}

.axis-label {
  font-size: 11px;
  fill: var(--ft-color-text-muted);
  font-variant-numeric: tabular-nums;
}

.grid {
  stroke: var(--ft-border-subtle);
  stroke-dasharray: 3 4;
  stroke-width: 1;
}

.trend {
  fill: none;
  stroke: var(--ft-color-primary);
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.dot {
  fill: var(--ft-color-primary);
}

.selected {
  fill: var(--zine-paper-card);
  stroke: var(--ft-color-primary);
  stroke-width: 2.5;
}

.end-halo {
  fill: var(--ft-color-primary);
  opacity: 0.16;
}

.end-dot {
  fill: var(--ft-color-primary);
}
</style>
