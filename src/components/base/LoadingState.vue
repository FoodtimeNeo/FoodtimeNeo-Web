<script setup>
defineProps({
  message: { type: String, default: '正在端上来…' },
  variant: {
    type: String,
    default: 'cards',
    validator: (value) =>
      ['cards', 'feed', 'list', 'detail', 'inline'].includes(value),
  },
});
</script>

<template>
  <div
    class="content-state content-state--loading"
    :class="`content-state--${variant}`"
    role="status"
    aria-live="polite"
  >
    <div class="content-state__loader-head">
      <div class="content-state__spinner-wrap" aria-hidden="true">
        <progress class="content-state__spinner"></progress>
        <svg
          class="content-state__bowl"
          viewBox="0 0 28 28"
          width="20"
          height="20"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M5 14h18a9 9 0 0 1-18 0Z"
            stroke="currentColor"
            stroke-width="2"
            stroke-linejoin="round"
          />
          <path
            d="M9.5 23h9M10 10.2c0-1.3 1-2.1 1-3.4M14 9.2c0-1.5 1-2.4 1-3.7M18 10.2c0-1.3 1-2.1 1-3.4"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
          />
        </svg>
      </div>
      <p class="content-state__caption">{{ message }}</p>
    </div>

    <div
      v-if="variant !== 'inline'"
      class="content-state__skeleton skeleton"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <template v-if="variant === 'detail'">
        <div class="sk-hero"></div>
        <div class="sk-head-row">
          <div class="sk-bar sk-bar--title"></div>
          <div class="sk-pill"></div>
        </div>
        <div class="sk-bar sk-bar--full"></div>
        <div class="sk-bar sk-bar--mid"></div>
        <div class="sk-bar sk-bar--short"></div>
      </template>

      <template v-else-if="variant === 'list'">
        <div v-for="row in 4" :key="row" class="sk-row">
          <div class="sk-thumb"></div>
          <div class="sk-lines">
            <div class="sk-bar sk-bar--full"></div>
            <div class="sk-bar sk-bar--mid"></div>
            <div class="sk-bar sk-bar--short"></div>
          </div>
        </div>
      </template>

      <template v-else>
        <div class="sk-head-row">
          <div class="sk-bar sk-bar--title"></div>
          <div class="sk-pill"></div>
        </div>
        <div class="sk-bar sk-bar--full"></div>
        <div class="sk-bar sk-bar--mid"></div>
        <div class="sk-chips">
          <span v-for="chip in 5" :key="chip" class="sk-chip"></span>
        </div>
        <div v-for="row in 4" :key="row" class="sk-row">
          <div class="sk-thumb"></div>
          <div class="sk-lines">
            <div class="sk-bar sk-bar--full"></div>
            <div class="sk-bar sk-bar--mid"></div>
            <div class="sk-bar sk-bar--short"></div>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<style src="./content-state.css"></style>
