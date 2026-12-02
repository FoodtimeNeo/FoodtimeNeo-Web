import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyWebRelease } from './prepare-web-release.js';
import { verifyMediaPolicy } from '../media/check-media-policy.js';

const projectRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const distDir = resolve(process.argv[2] || 'dist');
const metadata = await verifyWebRelease(distDir);
const media = await verifyMediaPolicy({
  projectRoot,
  distDir,
  checkDist: true,
});
process.stdout.write(
  `Verified final build entry: ${metadata.id} (${media.distStats.rasterCount} raster assets, ${(media.distStats.nonExemptTotal / 1024).toFixed(1)} KB non-exempt)\n`,
);
