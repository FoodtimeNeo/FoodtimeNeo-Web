<script setup>
import { onBeforeUnmount } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAppShell, useMobileTitle } from '@/composables/useAppShell.js';
import AppIcon from '@/components/base/AppIcon.vue';
import CommunityPostContent from '@/components/community/CommunityPostContent.vue';

const route = useRoute();
const router = useRouter();
const { isMobileApp } = useAppShell();
const { setMobileTitle, clearMobileTitle } = useMobileTitle();

function handleLoaded(post) {
  if (post?.title) setMobileTitle(route.path, post.title);
}

onBeforeUnmount(() => clearMobileTitle(route.path));
</script>
<template>
  <component
    :is="isMobileApp ? 'div' : 'main'"
    class="community-detail-view"
    :class="{ 'is-mobile-app': isMobileApp }"
  >
    <RouterLink v-if="!isMobileApp" to="/community" class="back-link">
      <AppIcon name="arrowLeft" class="back-link__icon" />
      <span>返回校园社区</span>
    </RouterLink>
    <div class="community-detail-card">
      <CommunityPostContent
        :post-id="route.params.postId"
        :focus-comment-id="String(route.query?.comment || '')"
        :focus-root-id="String(route.query?.root || '')"
        @loaded="handleLoaded"
        @deleted="router.replace('/community')"
      />
    </div>
  </component>
</template>
<style scoped lang="scss">
.community-detail-view {
  padding: 24px 16px 40px;
  max-width: 1140px;
  margin: auto;

  &.is-mobile-app {
    padding: 0;
    max-width: none;
    margin: 0;

    .community-detail-card {
      border: 0;
      box-shadow: none;
      min-height: 0;
    }
  }
}
.back-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 40px;
  margin-bottom: 14px;
  color: var(--ft-color-primary, #e60026);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.2;
  text-decoration: none;
  transition: opacity 150ms ease;

  &__icon {
    width: 16px;
    height: 16px;
  }

  &:hover {
    opacity: 0.8;
  }
}
.community-detail-card {
  background: var(--zine-paper-card);
  border-radius: 0;
  box-shadow: 5px 6px 0 rgb(58 36 24 / 16%);
  border: 1px solid var(--ft-color-secondary);
  overflow: hidden;
  min-height: 600px;
}
</style>
