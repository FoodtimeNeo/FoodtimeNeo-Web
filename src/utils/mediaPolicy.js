/**
 * 统一媒体与图片资源治理策略（单一数据源）。
 *
 * 同时被前端运行时（MediaImage / mediaUrl / mediaLoader）、构建门禁
 * （scripts/media/check-media-policy.js）与单元测试引用，确保：
 * 1. 动态媒体默认强制走 480px 缩略图（?size=thumb），仅白名单灯箱/图册/审核预览可请求原图（?size=full）。
 * 2. 展示层内存 Blob URL 缓存遵循统一的条数与字节上限。
 * 3. 构建产物 dist/assets/ 中的静态位图严格受单图与总体积硬预算约束，杜绝未压缩大图混入。
 */
export const MEDIA_POLICY = Object.freeze({
  variants: Object.freeze({
    defaultVariant: 'thumb',
    fullVariant: 'full',
    allowed: Object.freeze(['thumb', 'full']),
    /**
     * 仅以下灯箱/原图查看器/审核大图组件允许请求 ?size=full；
     * 列表、卡片、菜单、推荐位等一律必须使用默认 thumb 缩略图。
     */
    fullVariantAllowedFiles: Object.freeze([
      'src/components/admin/CompactMediaPreview.vue',
      'src/components/community/CommunityPhotoSlide.vue',
      'src/views/dish/DishGalleryView.vue',
    ]),
  }),

  displayCache: Object.freeze({
    ttlMs: 5 * 60 * 1000,
    maxEntries: 64,
    maxBytes: 32 * 1024 * 1024,
    singleMaxBytes: 8 * 1024 * 1024,
  }),

  staticAssets: Object.freeze({
    rasterExtensions: Object.freeze(['.png', '.jpg', '.jpeg', '.webp', '.gif']),
    /** 单张打包位图体积硬上限（256 KB）。 */
    maxSingleBytes: 256 * 1024,
    /** 非豁免打包位图总体积硬上限（3.5 MB）。 */
    maxTotalBytes: Math.round(3.5 * 1024 * 1024),
    /**
     * 明确需要高倍率缩放的豁免位图白名单（同样受各自上限约束）。
     */
    exemptPatterns: Object.freeze([
      Object.freeze({
        prefix: 'campus-map-',
        maxBytes: Math.round(3.2 * 1024 * 1024),
        reason: '校园手绘地图需支持高倍率缩放查看建筑名称',
      }),
    ]),
    /** 源码静态图按目录分档压缩规范（供 npm run media:optimize 使用）。 */
    sourceTiers: Object.freeze({
      dishs: Object.freeze({ maxEdge: 1080, quality: 82 }),
      canteen: Object.freeze({ maxEdge: 960, quality: 82 }),
      stalls: Object.freeze({ maxEdge: 1080, quality: 82 }),
      decoration: Object.freeze({ maxEdge: 600, quality: 84 }),
      decoration02: Object.freeze({ maxEdge: 800, quality: 84 }),
      default: Object.freeze({ maxEdge: 1080, quality: 82 }),
    }),
  }),
});
