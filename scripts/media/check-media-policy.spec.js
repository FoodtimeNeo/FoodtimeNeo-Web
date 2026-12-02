// @vitest-environment node
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MEDIA_POLICY } from '../../src/utils/mediaPolicy.js';
import {
  checkDistImageBudget,
  checkThumbnailUsage,
} from './check-media-policy.js';

const PROJECT_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));

describe('统一媒体与图片治理策略', () => {
  it('项目源码中仅白名单组件请求原图（?size=full），其余均遵循缩略图优先', async () => {
    const { errors, fullUsages } = await checkThumbnailUsage(PROJECT_ROOT);
    expect(errors).toEqual([]);
    expect(fullUsages.length).toBeGreaterThan(0);
    for (const usage of fullUsages) {
      expect(MEDIA_POLICY.variants.fullVariantAllowedFiles).toContain(
        usage.file,
      );
    }
  });

  it('拦截非白名单组件直接请求 size="full" 或 mediaVariant(..., "full")', async () => {
    const temp = await mkdtemp(join(tmpdir(), 'ft-media-thumb-'));
    try {
      await mkdir(join(temp, 'src', 'components', 'canteen'), {
        recursive: true,
      });
      await writeFile(
        join(temp, 'src', 'components', 'canteen', 'BadCard.vue'),
        '<template><MediaImage :src="url" size="full" /></template>\n',
      );
      await writeFile(
        join(temp, 'src', 'components', 'canteen', 'BadHelper.js'),
        "export const u = (src) => mediaVariant(src, 'full');\n",
      );
      const { errors } = await checkThumbnailUsage(temp);
      expect(errors).toHaveLength(2);
      expect(errors[0]).toContain('BadCard.vue');
      expect(errors[1]).toContain('BadHelper.js');
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  });

  it('拦截超过单图上限与总预算的静态打包图片，放行合规的豁免地图', async () => {
    const temp = await mkdtemp(join(tmpdir(), 'ft-media-dist-'));
    try {
      const assetsDir = join(temp, 'assets');
      await mkdir(assetsDir, { recursive: true });
      await writeFile(
        join(assetsDir, 'campus-map-abc123.webp'),
        Buffer.alloc(1024 * 1024),
      );
      await writeFile(
        join(assetsDir, 'small-dish-111.webp'),
        Buffer.alloc(120 * 1024),
      );
      const ok = await checkDistImageBudget(temp);
      expect(ok.errors).toEqual([]);
      expect(ok.stats.exemptCount).toBe(1);

      await writeFile(
        join(assetsDir, 'huge-photo-222.jpg'),
        Buffer.alloc(300 * 1024),
      );
      const bad = await checkDistImageBudget(temp);
      expect(bad.errors.length).toBe(1);
      expect(bad.errors[0]).toContain('huge-photo-222.jpg');
      expect(bad.errors[0]).toContain('media:optimize');
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  });
});
