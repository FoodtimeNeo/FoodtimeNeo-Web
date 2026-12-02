# v2.2.2 更新说明

- **静态图片全量 WebP 压缩瘦身（-94.8%）**：将 `src/assets/images/` 下 34 张静态位图统一按目录分档缩放、校正 EXIF 方向并保留透明通道转为 WebP，总体积由 **47.80 MB** 降至 **2.50 MB**（如首页与默认菜品图单张由 24 MB / 8.7 MB 降至 ~110 KB，6 张食堂封面合计由 6.75 MB 降至 681 KB），大幅降低首屏加载耗时与源站出口带宽占用。
- **统一媒体治理策略与构建门禁**：新增 `src/utils/mediaPolicy.js` 单一真源，并配套 `scripts/media/check-media-policy.js` 校验脚本、`scripts/media/optimize-assets.py` 一键幂等压缩工具（`npm run media:optimize` / `npm run media:check`）及单元测试；在每次 `npm run check` / `npm run build` / CI 构建阶段自动拦截超标静态位图（单图 ≤ 256 KB、非豁免合计 ≤ 3.5 MB，手绘校园地图走独立白名单上限）以及绕过 480px 缩略图直拉 `?size=full` 的非白名单组件。

Android 安装包沿用 [v2.2.0 正式发布](https://github.com/FoodtimeNeo/FoodtimeNeo-Android/releases/tag/v2.2.0)（`versionCode 40`）。
