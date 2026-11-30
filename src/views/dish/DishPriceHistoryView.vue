<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { clearAsyncDataCache } from '@/composables/useAsyncData.js';
import { useRoute } from 'vue-router';
import { ElDialog } from 'element-plus';
import { useAuthStore } from '@/store/useAuthStore.js';
import { useAppShell, useMobileTitle } from '@/composables/useAppShell.js';
import { fetchDish } from '@/api/dish.api.js';
import {
  fetchPriceHistory,
  correctPriceHistory,
  deletePriceHistory,
} from '@/api/price-history.api.js';
import { PRICE_UNITS, priceRuns, recordedPrice } from '@/utils/priceHistory.js';
import { validatePrice } from '@/utils/submissionValidation.js';
import { formatTime } from '@/utils/recordLabels.js';
import PriceHistoryChart from '@/components/dish/PriceHistoryChart.vue';
import LoadingState from '@/components/base/LoadingState.vue';
import ErrorState from '@/components/base/ErrorState.vue';
import EmptyState from '@/components/base/EmptyState.vue';
import AppIcon from '@/components/base/AppIcon.vue';

const route = useRoute();
const auth = useAuthStore();
const { isMobileApp } = useAppShell();
const { setMobileTitle, clearMobileTitle } = useMobileTitle();

const days = ref(0);
const data = ref(null);
const loading = ref(false);
const error = ref('');
const writing = ref(false);
const mutationError = ref('');
const dialog = ref(null);
const shown = ref(20);
const form = reactive({ price: '', priceUnit: 'unspecified' });
let reader;
let writer;

const runs = computed(() => priceRuns(data.value));
const records = computed(() => [...(data.value?.records || [])].reverse());
const manage = computed(
  () => data.value?.canManage && auth.can('dish-price-history.manage'),
);
const scope = computed(() =>
  JSON.stringify([auth.user?.id, route.params, days.value]),
);

const trendBadge = computed(() => {
  if (!runs.value.length) return { label: '暂无数据', tone: 'neutral' };
  const lastRun = runs.value.at(-1);
  if (!lastRun || lastRun.points.length <= 1) {
    return { label: '价格稳定', tone: 'neutral' };
  }
  const first = lastRun.points[0].price;
  const latest = lastRun.points.at(-1).price;
  const delta = Number((latest - first).toFixed(2));
  if (delta === 0) return { label: '价格持平', tone: 'neutral' };
  if (delta > 0) return { label: `上涨 ¥${delta.toFixed(2)}`, tone: 'up' };
  return { label: `下降 ¥${Math.abs(delta).toFixed(2)}`, tone: 'down' };
});

async function load() {
  reader?.abort();
  const controller = new AbortController();
  reader = controller;
  data.value = null;
  error.value = '';
  loading.value = true;
  shown.value = 20;
  const id = String(route.params.dishId);
  try {
    const dish = await fetchDish(id, { signal: controller.signal });
    if (
      dish.stallId !== route.params.stallId ||
      dish.diningHallId !== route.params.canteenId
    )
      throw new Error('菜品与当前食堂或档口不匹配');
    const result = await fetchPriceHistory(id, days.value, {
      signal: controller.signal,
    });
    if (result.dishId !== id || !Array.isArray(result.records))
      throw new Error('价格记录响应不完整');
    if (!controller.signal.aborted) data.value = result;
  } catch (failure) {
    if (!controller.signal.aborted)
      error.value = failure.message || '无法读取价格变化';
  } finally {
    if (!controller.signal.aborted) loading.value = false;
  }
}

watch(
  scope,
  () => {
    writer?.abort();
    writing.value = false;
    dialog.value = null;
    void load();
  },
  { immediate: true },
);

watch(
  () => data.value?.dishName,
  (name) => {
    setMobileTitle(route.path, name ? `${name} · 价格走势` : '价格变化');
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  clearMobileTitle(route.path);
  reader?.abort();
  writer?.abort();
});

function open(entry, action) {
  if (!manage.value || writing.value) return;
  form.price = entry.price === null ? '' : String(entry.price);
  form.priceUnit = entry.priceUnit;
  mutationError.value = '';
  dialog.value = {
    entry,
    action,
    latest: entry.id === data.value.records.at(-1)?.id,
  };
}

async function submit() {
  if (!dialog.value || writing.value || !manage.value) return;
  if (dialog.value.action === 'edit') {
    const invalid = validatePrice(form.price, { required: false });
    if (invalid) {
      mutationError.value = invalid;
      return;
    }
  }
  const target = dialog.value;
  const id = data.value.dishId;
  const revision = data.value.revision;
  const controller = new AbortController();
  writer = controller;
  writing.value = true;
  mutationError.value = '';
  try {
    if (target.action === 'delete')
      await deletePriceHistory(id, target.entry.id, revision, {
        signal: controller.signal,
      });
    else
      await correctPriceHistory(
        id,
        target.entry.id,
        {
          price: form.price.trim() === '' ? null : Number(form.price),
          priceUnit: form.priceUnit,
          expectedRevision: revision,
        },
        { signal: controller.signal },
      );
    if (!controller.signal.aborted) {
      clearAsyncDataCache();
      dialog.value = null;
      await load();
    }
  } catch (failure) {
    if (!controller.signal.aborted)
      mutationError.value = failure.message || '操作失败，请核对结果后重试';
  } finally {
    if (!controller.signal.aborted) writing.value = false;
  }
}
</script>

<template>
  <component
    :is="isMobileApp ? 'div' : 'main'"
    class="price-history"
    :class="{ 'is-mobile-app': isMobileApp }"
  >
    <template v-if="!isMobileApp">
      <RouterLink
        class="price-history__back"
        :to="{ name: 'dishDetail', params: route.params }"
      >
        <AppIcon name="arrowLeft" /><span>返回菜品</span>
      </RouterLink>
      <h1 class="section-title">价格变化</h1>
    </template>

    <LoadingState v-if="loading" message="正在读取价格走势…" />
    <ErrorState v-else-if="error" :description="error" @retry="load" />
    <template v-else-if="data">
      <section class="price-history__summary">
        <div class="price-history__summary-top">
          <h2 class="price-history__dish">{{ data.dishName }}</h2>
          <span class="price-history__badge" :class="`is-${trendBadge.tone}`">
            {{ trendBadge.label }}
          </span>
        </div>
        <div class="price-history__price-row">
          <strong class="price-history__current">
            {{ recordedPrice(data.currentPrice, data.priceUnit) }}
          </strong>
          <button
            type="button"
            class="price-history__refresh"
            :disabled="writing || loading"
            aria-label="刷新价格记录"
            @click="load"
          >
            刷新
          </button>
        </div>
      </section>

      <nav class="price-history__ranges" aria-label="价格历史时间范围">
        <button
          v-for="[value, label] in [
            [0, '全部'],
            [30, '近30天'],
            [90, '近90天'],
          ]"
          :key="value"
          type="button"
          class="price-history__range"
          :class="{ 'is-active': days === value }"
          :aria-pressed="days === value"
          :disabled="writing || loading"
          @click="days = value"
        >
          {{ label }}
        </button>
      </nav>

      <PriceHistoryChart v-for="(run, index) in runs" :key="index" :run="run" />
      <EmptyState
        v-if="!runs.length"
        title="暂无可绘制的价格"
        description="价格未知时不会按零元绘制。"
      />

      <p class="price-history__footnote">
        北京时间 · 同价自动合并，不同单位分段展示
      </p>

      <section class="price-history__records-card" aria-label="记录明细">
        <div class="price-history__records-head">
          <h3>记录明细</h3>
          <span>共 {{ records.length }} 条</span>
        </div>
        <p v-if="manage" class="price-history__manage-hint">
          更正保留原时间；唯一记录不可删除。
        </p>
        <ol class="records">
          <li v-for="entry in records.slice(0, shown)" :key="entry.id">
            <div class="records__main">
              <strong>{{ recordedPrice(entry.price, entry.priceUnit) }}</strong>
              <span class="records__meta">
                {{ formatTime(entry.recordedAt) }}
                <em v-if="entry.origin === 'baseline'" class="records__tag"
                  >上线起点</em
                >
                <em v-if="entry.carriedForward" class="records__tag"
                  >区间前沿用</em
                >
              </span>
            </div>
            <div v-if="manage" class="row-actions">
              <button
                class="records__action"
                type="button"
                :disabled="writing"
                @click="open(entry, 'edit')"
              >
                更正
              </button>
              <button
                class="records__action is-danger"
                type="button"
                :disabled="writing || data.totalRecords === 1"
                @click="open(entry, 'delete')"
              >
                删除
              </button>
            </div>
          </li>
        </ol>
        <button
          v-if="shown < records.length"
          type="button"
          class="price-history__more"
          @click="shown += 20"
        >
          显示更早记录
        </button>
      </section>
    </template>

    <ElDialog
      class="price-history-dialog"
      :model-value="!!dialog"
      title="管理价格记录"
      width="min(92vw, 480px)"
      :close-on-click-modal="false"
      :close-on-press-escape="!writing"
      :show-close="!writing"
      @update:model-value="
        (open) => {
          if (!open && !writing) dialog = null;
        }
      "
    >
      <template v-if="dialog">
        <p>
          {{ formatTime(dialog.entry.recordedAt) }} ·
          {{ recordedPrice(dialog.entry.price, dialog.entry.priceUnit) }}
        </p>
        <p v-if="dialog.latest">
          这会同步修改菜品当前价格和单位。删除最新记录将恢复为剩余最新记录。
        </p>
        <p v-else>此操作只更正历史记录，当前价格保持原值。</p>
        <p v-if="dialog.action === 'delete'">
          确认删除这条历史值？用户将不再看到它，内部操作审计会保留。
        </p>
        <template v-else>
          <label
            >更正金额（元，留空为未知）<input
              v-model="form.price"
              inputmode="decimal"
              :disabled="writing"
          /></label>
          <label
            >计价单位<select v-model="form.priceUnit" :disabled="writing">
              <option
                v-for="(label, value) in PRICE_UNITS"
                :key="value"
                :value="value"
              >
                {{ label }}
              </option>
            </select></label
          >
          <p>原记录时间保持不变。</p>
        </template>
        <p v-if="mutationError" role="alert">{{ mutationError }}</p>
        <div class="row-actions">
          <button
            type="button"
            class="button-ink"
            :disabled="writing"
            @click="dialog = null"
          >
            取消
          </button>
          <button
            v-if="mutationError"
            type="button"
            class="button-ink"
            :disabled="writing"
            @click="
              dialog = null;
              load();
            "
          >
            刷新记录
          </button>
          <button
            type="button"
            class="button-ink is-primary"
            :disabled="writing"
            @click="submit"
          >
            {{ writing ? '保存中…' : '确认' }}
          </button>
        </div>
      </template>
    </ElDialog>
  </component>
</template>

<style scoped lang="scss">
.price-history {
  max-width: 780px;
  margin: 0 auto;
  padding: 18px 16px 32px;
  display: grid;
  gap: 14px;
  overflow-wrap: anywhere;
}

.price-history.is-mobile-app {
  max-width: none;
  margin: 0;
  padding: 12px 14px 28px;
  gap: 12px;
}

.price-history__back {
  justify-self: start;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--ft-color-primary);
  font-weight: 700;
  line-height: 1.2;
}

.price-history > * {
  min-width: 0;
}

.price-history__summary {
  display: grid;
  gap: 8px;
  padding: 14px 16px;
  border-radius: 16px;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card-alt);
}

.price-history__summary-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.price-history__dish {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  line-height: 1.35;
  color: var(--ft-color-text);
}

.price-history__badge {
  flex: none;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  line-height: 1.3;
  background: var(--zine-paper-card);
  color: var(--ft-color-text-muted);
  border: 1px solid var(--ft-border-subtle);

  &.is-up {
    background: var(--zine-stamp-red-soft);
    border-color: transparent;
    color: var(--ft-color-primary);
  }

  &.is-down {
    background: rgb(46 138 87 / 14%);
    border-color: transparent;
    color: #2e8a57;
  }
}

.price-history__price-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}

.price-history__current {
  font-size: 26px;
  font-weight: 800;
  line-height: 1.15;
  color: var(--ft-color-primary);
  font-variant-numeric: tabular-nums;
}

.price-history__refresh {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 30px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--ft-border-control);
  background: var(--zine-paper-card);
  color: var(--ft-color-text-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;

  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
}

.price-history__ranges {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  padding: 4px;
  border-radius: 12px;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card-alt);
}

.price-history__range {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 34px;
  padding: 4px 8px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--ft-color-text-muted);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background var(--ft-transition-fast),
    color var(--ft-transition-fast);

  &.is-active {
    background: var(--zine-paper-card);
    color: var(--ft-color-primary);
    font-weight: 700;
    box-shadow: 0 1px 3px rgb(0 0 0 / 8%);
  }

  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
}

.price-history__footnote {
  margin: -4px 4px 0;
  font-size: 11.5px;
  color: var(--ft-color-text-muted);
}

.price-history__records-card {
  display: grid;
  gap: 10px;
  padding: 14px 16px;
  border-radius: 16px;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card-alt);
}

.price-history__records-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;

  h3 {
    margin: 0;
    font-size: 15px;
    font-weight: 700;
    color: var(--ft-color-text);
  }

  span {
    font-size: 12px;
    color: var(--ft-color-text-muted);
  }
}

.price-history__manage-hint {
  margin: -4px 0 0;
  font-size: 12px;
  color: var(--ft-color-text-muted);
}

.records {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
}

.records li {
  display: grid;
  gap: 8px;
  padding: 10px 0;
  border-top: 1px solid var(--ft-border-subtle);
}

.records li:first-child {
  padding-top: 4px;
  border-top: 0;
}

.records__main {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 10px;

  strong {
    font-size: 15px;
    font-weight: 700;
    color: var(--ft-color-text);
    font-variant-numeric: tabular-nums;
  }
}

.records__meta {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--ft-color-text-muted);
  font-variant-numeric: tabular-nums;
}

.records__tag {
  font-style: normal;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--zine-paper-card);
  border: 1px solid var(--ft-border-subtle);
  font-size: 11px;
  color: var(--ft-color-text-muted);
}

.row-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.records__action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 30px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--ft-border-control);
  background: var(--zine-paper-card);
  color: var(--ft-color-text);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;

  &.is-danger {
    color: var(--ft-color-danger);
  }

  &:disabled {
    opacity: 0.45;
    cursor: default;
  }
}

.price-history__more {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 38px;
  border-radius: 10px;
  border: 1px solid var(--ft-border-subtle);
  background: var(--zine-paper-card);
  color: var(--ft-color-text-muted);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

label {
  display: grid;
  gap: 8px;
  margin-bottom: 16px;
}

:global(.el-dialog.price-history-dialog) {
  font-size: max(16px, 1rem);
  --el-font-size-base: max(16px, 1rem);
  --el-dialog-content-font-size: max(16px, 1rem);
  --el-dialog-title-font-size: max(18px, 1.125rem);
  max-height: calc(100dvh - 32px);
  margin: 16px auto;
  display: flex;
  flex-direction: column;
}
:global(.price-history-dialog .el-dialog__body) {
  font-size: max(16px, 1rem);
  min-height: 0;
  overflow-y: auto;
}
:global(.price-history-dialog .el-dialog__title) {
  font-size: max(18px, 1.125rem);
}
:global(.price-history-dialog input),
:global(.price-history-dialog select),
:global(.price-history-dialog .row-actions button) {
  font: inherit;
}
</style>
