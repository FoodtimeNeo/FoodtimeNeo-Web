#!/usr/bin/env node
/**
 * 统一媒体与图片治理门禁：
 * 1. 静态打包图片体积校验（dist/assets/ 单图上限 + 总预算 + 明确豁免白名单）。
 * 2. 动态媒体缩略图优先校验（除白名单灯箱/图册/审核组件外，禁止直接请求 ?size=full）。
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MEDIA_POLICY } from '../../src/utils/mediaPolicy.js';

const FULL_USAGE_PATTERNS = [
  /\bsize\s*=\s*['"]full['"]/,
  /\bmediaVariant\s*\([^)]*['"]full['"]\s*\)/,
  /\?size=full\b/,
];

const INTERNAL_POLICY_FILES = new Set([
  'src/utils/mediaPolicy.js',
  'src/utils/mediaUrl.js',
  'src/components/base/MediaImage.vue',
]);

function formatKiB(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function toPosix(filePath) {
  return filePath.replace(/\\/g, '/');
}

async function walkFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await walkFiles(full)));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

/**
 * 校验打包产物 dist/assets/ 中的静态位图是否满足统一预算策略。
 */
export async function checkDistImageBudget(distDir, policy = MEDIA_POLICY) {
  const assetsDir = join(resolve(distDir), 'assets');
  const { rasterExtensions, maxSingleBytes, maxTotalBytes, exemptPatterns } =
    policy.staticAssets;
  const extSet = new Set(rasterExtensions.map((ext) => ext.toLowerCase()));
  const errors = [];
  let nonExemptTotal = 0;
  let rasterCount = 0;
  let exemptCount = 0;

  let entries;
  try {
    entries = await readdir(assetsDir, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return {
        errors: [`未找到构建资源目录：${assetsDir}`],
        stats: { rasterCount: 0, exemptCount: 0, nonExemptTotal: 0 },
      };
    }
    throw error;
  }

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = extname(entry.name).toLowerCase();
    if (!extSet.has(ext)) continue;
    rasterCount += 1;
    const fullPath = join(assetsDir, entry.name);
    const { size } = await stat(fullPath);
    const exempt = exemptPatterns.find((rule) =>
      entry.name.startsWith(rule.prefix),
    );
    if (exempt) {
      exemptCount += 1;
      if (size > exempt.maxBytes) {
        errors.push(
          `豁免图片超出专用上限：${entry.name} (${formatKiB(size)} > ${formatKiB(exempt.maxBytes)})`,
        );
      }
      continue;
    }
    nonExemptTotal += size;
    if (size > maxSingleBytes) {
      errors.push(
        `静态图片超出单图上限：${entry.name} (${formatKiB(size)} > ${formatKiB(maxSingleBytes)})，请运行 npm run media:optimize 压缩为 WebP`,
      );
    }
  }

  if (nonExemptTotal > maxTotalBytes) {
    errors.push(
      `静态位图总体积超出预算：${formatKiB(nonExemptTotal)} > ${formatKiB(maxTotalBytes)}，请清理或压缩 src/assets/images/`,
    );
  }

  return {
    errors,
    stats: { rasterCount, exemptCount, nonExemptTotal },
  };
}

/**
 * 校验源码中动态媒体的缩略图优先策略：仅允许白名单组件请求 ?size=full。
 */
export async function checkThumbnailUsage(projectRoot, policy = MEDIA_POLICY) {
  const root = resolve(projectRoot);
  const srcDir = join(root, 'src');
  const allowed = new Set(policy.variants.fullVariantAllowedFiles);
  const errors = [];
  const fullUsages = [];

  const files = await walkFiles(srcDir);
  for (const file of files) {
    const rel = toPosix(relative(root, file));
    if (!/\.(vue|js)$/.test(rel) || /\.spec\.js$/.test(rel)) continue;
    if (INTERNAL_POLICY_FILES.has(rel)) continue;
    const content = await readFile(file, 'utf8');
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (FULL_USAGE_PATTERNS.some((pattern) => pattern.test(line))) {
        fullUsages.push({ file: rel, line: i + 1, text: line.trim() });
        if (!allowed.has(rel)) {
          errors.push(
            `非白名单组件直接请求原图（?size=full）：${rel}:${i + 1}。列表与卡片必须走默认 480px 缩略图；如确属全屏灯箱/图册，请登记到 src/utils/mediaPolicy.js`,
          );
        }
      }
    }
  }

  return { errors, fullUsages };
}

export async function verifyMediaPolicy({
  projectRoot,
  distDir,
  checkDist = true,
  policy = MEDIA_POLICY,
}) {
  const errors = [];
  const thumbResult = await checkThumbnailUsage(projectRoot, policy);
  errors.push(...thumbResult.errors);

  let distStats = null;
  if (checkDist) {
    const distResult = await checkDistImageBudget(distDir, policy);
    errors.push(...distResult.errors);
    distStats = distResult.stats;
  }

  if (errors.length) {
    throw new Error(`媒体与图片治理检查未通过：\n- ${errors.join('\n- ')}`);
  }

  return {
    fullUsageCount: thumbResult.fullUsages.length,
    distStats,
  };
}

const isDirectRun =
  process.argv[1] &&
  import.meta.url.startsWith('file:') &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const projectRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)));
  const distArg = process.argv[2];
  const distDir = resolve(projectRoot, distArg || 'dist');
  const checkDist = !process.argv.includes('--src-only');
  const summary = await verifyMediaPolicy({ projectRoot, distDir, checkDist });
  const distNote = summary.distStats
    ? `，打包位图 ${summary.distStats.rasterCount} 张（非豁免合计 ${formatKiB(summary.distStats.nonExemptTotal)}）`
    : '';
  process.stdout.write(
    `Verified media policy: ${summary.fullUsageCount} allowlisted full-image usages${distNote}\n`,
  );
}
