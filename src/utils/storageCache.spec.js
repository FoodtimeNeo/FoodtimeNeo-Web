import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  USER_CACHE_TTL_MS,
  adjustCachedCounts,
  clearUserLocalCaches,
  formatStorageSize,
  getCachedCounts,
  saveCachedCounts,
} from './storageCache.js';

describe('storageCache', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('以 MB / GB 格式展示本地缓存体积，不使用 MiB/GiB', () => {
    expect(formatStorageSize(0)).toBe('0 MB');
    expect(formatStorageSize(8_200_000)).toBe('8.2 MB');
    expect(formatStorageSize(12_340_000)).toBe('12.3 MB');
    expect(formatStorageSize(1_050_000_000)).toBe('1.05 GB');
    expect(formatStorageSize(2_480_000_000)).toBe('2.48 GB');
  });

  it('按用户隔离缓存计数并在操作联动后立即可读、超时后失效、登出即清空', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    saveCachedCounts('u-1', {
      favoriteDishCount: 5,
      followingCount: 3,
      totalUnreadCount: 2,
    });
    expect(getCachedCounts('u-1')?.favoriteDishCount).toBe(5);
    expect(getCachedCounts('u-2')).toBeNull();

    adjustCachedCounts('u-1', (c) => ({
      ...c,
      favoriteDishCount: c.favoriteDishCount + 1,
    }));
    expect(getCachedCounts('u-1')?.favoriteDishCount).toBe(6);

    now.mockReturnValue(1_000_000 + USER_CACHE_TTL_MS + 1000);
    expect(getCachedCounts('u-1')).toBeNull();

    now.mockReturnValue(1_000_500);
    expect(getCachedCounts('u-1')?.favoriteDishCount).toBe(6);
    await clearUserLocalCaches('u-1');
    expect(getCachedCounts('u-1')).toBeNull();
  });
});
