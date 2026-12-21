<script setup>
import { ref, reactive, watch, nextTick, onBeforeUnmount } from 'vue';
import { fetchStallDishes } from '@/api/canteen.api.js';
import { PRICE_UNITS } from '@/utils/priceHistory.js';
import { formatPrice } from '@/utils/mediaUrl.js';
import { dishTagBadges } from '@/utils/dishTags.js';
const formatUnitPrice = (price, unit) =>
  price === null || price === undefined
    ? '价格未知'
    : `${formatPrice(price)}${unit && unit !== 'unspecified' && PRICE_UNITS[unit] ? '/' + PRICE_UNITS[unit] : ''}`;
const splitUnitPrice = (price, unit) => {
  const full = formatUnitPrice(price, unit);
  if (!full.startsWith('¥')) return { symbol: '', integer: full, tail: '' };
  const body = full.slice(1);
  const dot = body.indexOf('.');
  const slash = body.indexOf('/');
  const cut = dot >= 0 ? dot : slash >= 0 ? slash : body.length;
  return { symbol: '¥', integer: body.slice(0, cut), tail: body.slice(cut) };
};
import MediaImage from '@/components/base/MediaImage.vue';
import AppIcon from '@/components/base/AppIcon.vue';
import LoadingState from '@/components/base/LoadingState.vue';
const props = defineProps({
  canteenId: { type: String, required: true },
  stalls: { type: Array, required: true },
  ownerId: { type: String, default: '' },
  mobileApp: { type: Boolean, default: false },
});
const active = ref('');
const viewport = ref(null);
const navigation = ref(null);
const sections = new Map();
const buttons = new Map();
const rows = reactive({});
let controller,
  epoch = 0;
let requested = '';
let disposed = false;
let interacted = false;
const positionKey = () =>
  props.ownerId ? `foodtime:menu:${props.ownerId}:${props.canteenId}` : '';
function interact() {
  requested = '';
  interacted = true;
}
const sectionRef = (id, element) =>
  element ? sections.set(id, element) : sections.delete(id);
const buttonRef = (id, element) =>
  element ? buttons.set(id, element) : buttons.delete(id);
function select(id, smooth = true) {
  interacted = true;
  active.value = id;
  requested = id;
  const section = sections.get(id);
  if (section && viewport.value)
    viewport.value.scrollTo({
      top: section.offsetTop,
      behavior:
        smooth &&
        !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
          ? 'smooth'
          : 'auto',
    });
}
function followScroll() {
  const root = viewport.value;
  if (!root) return;
  let id = props.stalls[0]?.id || '';
  for (const stall of props.stalls) {
    const section = sections.get(stall.id);
    if (section && section.offsetTop <= root.scrollTop + 24) id = stall.id;
  }
  if (
    root.scrollHeight > root.clientHeight + 1 &&
    root.scrollTop + root.clientHeight >= root.scrollHeight - 2
  )
    id = props.stalls.at(-1)?.id || id;
  if (id !== active.value) {
    active.value = id;
    const button = buttons.get(id);
    if (button && navigation.value)
      navigation.value.scrollTo({
        top: Math.max(0, button.offsetTop - navigation.value.clientHeight / 2),
        behavior: 'auto',
      });
  }
}
async function load(stall, ticket, signal) {
  rows[stall.id] = { status: 'loading', dishes: [], error: '' };
  try {
    const dishes = await fetchStallDishes(stall.id, { signal });
    if (disposed || ticket !== epoch) return;
    if (!Array.isArray(dishes)) throw new Error('菜品列表格式不正确');
    const anchor = sections.get(active.value);
    const offset =
      anchor && viewport.value
        ? anchor.offsetTop - viewport.value.scrollTop
        : null;
    rows[stall.id] = { status: 'ready', dishes, error: '' };
    await nextTick();
    if (offset !== null && !requested && viewport.value && ticket === epoch)
      viewport.value.scrollTop = anchor.offsetTop - offset;
  } catch (error) {
    if (disposed || ticket !== epoch || signal.aborted) return;
    rows[stall.id] = {
      status: 'error',
      dishes: [],
      error: error.message || '菜品加载失败',
    };
  }
  await nextTick();
  if (requested && ticket === epoch) select(requested, false);
}
function retry(stall) {
  void load(stall, epoch, controller.signal);
}
watch(
  () => [props.canteenId, props.stalls],
  async () => {
    controller?.abort();
    controller = new AbortController();
    const signal = controller.signal,
      ticket = ++epoch;
    active.value = props.stalls[0]?.id || '';
    requested = '';
    interacted = false;
    for (const id of Object.keys(rows)) delete rows[id];
    const queue = [...props.stalls];
    // Bound requests per hall; a failed stall never blocks another section.
    await Promise.all(
      Array.from({ length: Math.min(3, queue.length) }, async () => {
        while (queue.length && !signal.aborted)
          await load(queue.shift(), ticket, signal);
      }),
    );
    await nextTick();
    if (
      ticket === epoch &&
      !disposed &&
      !interacted &&
      !requested &&
      viewport.value &&
      positionKey()
    ) {
      try {
        viewport.value.scrollTop =
          Number(sessionStorage.getItem(positionKey())) || 0;
        followScroll();
      } catch {
        /* Best effort only. */
      }
    }
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  if (positionKey() && viewport.value) {
    try {
      sessionStorage.setItem(positionKey(), String(viewport.value.scrollTop));
    } catch {
      /* Best effort only. */
    }
  }
  disposed = true;
  epoch++;
  controller?.abort();
});
</script>
<template>
  <div class="canteen-menu" :class="{ 'is-mobile-app': mobileApp }">
    <nav ref="navigation" class="canteen-menu__nav" aria-label="档口">
      <button
        v-for="stall in stalls"
        :key="stall.id"
        :ref="(element) => buttonRef(stall.id, element)"
        type="button"
        :aria-current="active === stall.id ? 'true' : undefined"
        @click="select(stall.id)"
      >
        {{ stall.name }}
      </button>
    </nav>
    <div
      ref="viewport"
      class="canteen-menu__dishes"
      tabindex="0"
      aria-label="食堂菜品"
      @scroll.passive="followScroll"
      @pointerdown="interact"
      @wheel.passive="interact"
      @keydown="interact"
    >
      <section
        v-for="stall in stalls"
        :key="stall.id"
        :ref="(element) => sectionRef(stall.id, element)"
        class="canteen-menu__section"
        :aria-label="stall.name"
      >
        <header>
          <h2>{{ stall.name }}</h2>
          <RouterLink
            :to="{
              name: 'stallDetail',
              params: { canteenId, stallId: stall.id },
            }"
            :aria-label="`${stall.name}档口详情`"
            ><span>详情</span><AppIcon name="chevronRight"
          /></RouterLink>
        </header>
        <div
          v-if="!rows[stall.id] || rows[stall.id].status === 'loading'"
          class="canteen-menu__state"
        >
          <LoadingState variant="inline" message="正在加载菜品…" />
        </div>
        <div
          v-else-if="rows[stall.id].status === 'error'"
          class="canteen-menu__state"
        >
          <p role="alert">{{ rows[stall.id].error }}</p>
          <button type="button" @click="retry(stall)">重试</button>
        </div>
        <p
          v-else-if="!rows[stall.id].dishes.length"
          class="canteen-menu__state"
        >
          暂无菜品
        </p>
        <RouterLink
          v-for="dish in rows[stall.id]?.dishes || []"
          :key="dish.id"
          class="canteen-menu__dish"
          :to="{
            name: 'dishDetail',
            params: { canteenId, stallId: stall.id, dishId: dish.id },
          }"
        >
          <MediaImage
            compact
            fit="cover"
            :src="dish.coverImageUrl || ''"
            alt=""
            empty="待实拍"
          />
          <div class="canteen-menu__dish-copy">
            <h3>{{ dish.name }}</h3>
            <p v-if="dish.description" class="canteen-menu__description">
              {{ dish.description }}
            </p>
            <div v-if="dish.tags?.length" class="canteen-menu__tags">
              <span
                v-for="badge in dishTagBadges(dish.tags, undefined, 3)"
                :key="badge.code"
                class="canteen-menu__tag"
              >
                {{ badge.label }}
              </span>
            </div>
            <small
              class="canteen-menu__rating"
              :class="{ 'is-rated': dish.averageScore != null }"
              >{{
                dish.averageScore == null
                  ? '暂无评分'
                  : '★ ' + Number(dish.averageScore).toFixed(1) + ' 分'
              }}</small
            >
            <strong class="canteen-menu__price"
              ><span
                v-if="splitUnitPrice(dish.price, dish.priceUnit).symbol"
                class="canteen-menu__price-symbol"
                >{{ splitUnitPrice(dish.price, dish.priceUnit).symbol }}</span
              ><span class="canteen-menu__price-int">{{
                splitUnitPrice(dish.price, dish.priceUnit).integer
              }}</span
              ><span
                v-if="splitUnitPrice(dish.price, dish.priceUnit).tail"
                class="canteen-menu__price-tail"
                >{{ splitUnitPrice(dish.price, dish.priceUnit).tail }}</span
              ></strong
            >
          </div>
        </RouterLink>
      </section>
    </div>
  </div>
</template>
<style scoped>
.canteen-menu {
  display: grid;
  grid-template-columns: clamp(88px, 23%, 176px) minmax(0, 1fr);
  height: min(760px, calc(100svh - 154px));
  min-height: 300px;
  border: 1px solid var(--ft-border-subtle);
  border-radius: var(--ft-radius-card);
  overflow: hidden;
  background: var(--zine-paper-card);
  box-shadow: var(--ft-shadow-card);
}
.canteen-menu__nav {
  position: relative;
  overflow-y: auto;
  background: var(--zine-paper-card-alt);
  border-right: 1px solid var(--ft-border-subtle);
  overscroll-behavior: contain;
}
.canteen-menu__nav button {
  position: relative;
  display: block;
  width: 100%;
  min-height: 54px;
  padding: 14px 10px 14px 12px;
  border: 0;
  border-left: 3px solid transparent;
  background: transparent;
  color: var(--ft-color-text-muted);
  font: inherit;
  font-size: 13px;
  line-height: 1.35;
  overflow-wrap: anywhere;
  cursor: pointer;
  text-align: left;
  transition:
    background var(--ft-transition-fast),
    color var(--ft-transition-fast);
}
.canteen-menu__nav button:hover {
  color: var(--ft-color-text);
}
.canteen-menu__nav button[aria-current] {
  border-left-color: var(--ft-color-primary);
  color: var(--ft-color-primary);
  background: var(--zine-paper-card);
  font-weight: 700;
}
.canteen-menu__dishes {
  position: relative;
  overflow-y: auto;
  overscroll-behavior: contain;
  min-width: 0;
}
.canteen-menu__section {
  padding: 0 14px 6px;
}
.canteen-menu__section > header {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 0 8px;
  background: rgb(var(--ft-overlay-paper-rgb) / 94%);
  backdrop-filter: blur(8px);
}
.canteen-menu h2 {
  font: 700 17px/1.3 var(--ft-font-family-title);
  margin: 0;
  overflow-wrap: anywhere;
}
.canteen-menu header a {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-height: 30px;
  padding: 0 10px;
  border-radius: var(--ft-radius-pill);
  background: var(--zine-paper-card-alt);
  flex: none;
  color: var(--ft-color-text-muted);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.2;
}
.canteen-menu header a:hover {
  color: var(--ft-color-primary);
  background: var(--zine-stamp-red-soft);
}
.canteen-menu__dish {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px 6px;
  min-height: 108px;
  border-bottom: 1px solid var(--ft-border-subtle);
  border-radius: 10px;
  transition: background var(--ft-transition-fast);
}
.canteen-menu__dish:hover {
  background: var(--ft-color-bg-soft);
}
.canteen-menu__dish :deep(.media-image) {
  width: clamp(72px, 21vw, 100px);
  height: clamp(72px, 21vw, 100px);
  min-height: 0;
  flex: none;
  border-radius: 10px;
  overflow: hidden;
  background: var(--zine-paper-card-alt);
}
.canteen-menu__dish-copy {
  flex: 1;
  min-width: 0;
}
.canteen-menu h3 {
  margin: 0 0 4px;
  font-size: 15px;
  font-weight: 700;
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.canteen-menu__description {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  margin: 0 0 5px;
  color: var(--ft-color-text-muted);
  font-size: 12px;
  line-height: 1.4;
}
.canteen-menu__rating {
  display: inline-block;
  color: var(--ft-color-text-muted);
  font-size: 12px;
}
.canteen-menu__rating.is-rated {
  color: var(--zine-foil-gold);
  font-weight: 700;
}
.canteen-menu__price {
  display: block;
  margin-top: 6px;
  color: var(--ft-color-primary);
  font-weight: 800;
  line-height: 1.15;
  overflow-wrap: anywhere;
}
.canteen-menu__price-symbol {
  font-size: 13px;
  font-weight: 700;
}
.canteen-menu__price-int {
  font-size: 19px;
}
.canteen-menu__price-tail {
  font-size: 12px;
  font-weight: 600;
}
.canteen-menu__state {
  min-height: 100px;
  color: var(--ft-color-text-muted);
  font-size: 14px;
  padding: 16px 0;
}
.canteen-menu__state button {
  min-height: 40px;
  padding: 6px 16px;
  font: inherit;
  border-radius: var(--ft-radius-control);
  background: transparent;
  border: 1px solid var(--ft-border-control);
  cursor: pointer;
}
.canteen-menu__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 0 0 4px;
}
.canteen-menu__tag {
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--zine-paper-card-alt);
  color: var(--ft-color-text-muted);
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1.45;
}
.canteen-menu.is-mobile-app {
  flex: 1;
  height: auto;
  min-height: 0;
  grid-template-columns: 90px minmax(0, 1fr);
  border: 0;
  border-radius: 0;
  box-shadow: none;
}
.canteen-menu.is-mobile-app .canteen-menu__nav,
.canteen-menu.is-mobile-app .canteen-menu__dishes {
  scrollbar-width: none;
  -ms-overflow-style: none;
}
.canteen-menu.is-mobile-app .canteen-menu__nav::-webkit-scrollbar,
.canteen-menu.is-mobile-app .canteen-menu__dishes::-webkit-scrollbar {
  display: none;
}
.canteen-menu.is-mobile-app .canteen-menu__nav button {
  padding: 12px 8px 12px 10px;
}
.canteen-menu.is-mobile-app .canteen-menu__section {
  padding: 0 12px 12px;
}
.canteen-menu.is-mobile-app .canteen-menu__dishes {
  padding-bottom: calc(16px + var(--app-mobile-safe-bottom));
}
@media (max-width: 768px) {
  .canteen-menu {
    height: calc(100svh - 270px);
    min-height: 280px;
    border-radius: 0;
    border-left: 0;
    border-right: 0;
    box-shadow: none;
  }
}
</style>
