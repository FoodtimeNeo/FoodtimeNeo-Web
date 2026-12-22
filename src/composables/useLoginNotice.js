import { onMounted, onUnmounted, ref, watch } from 'vue';
import { useAuthStore } from '@/store/useAuthStore.js';
import * as noticeApi from '@/api/notice.api.js';

// 登录/实时公告：首次登录拉取并建立 SSE 单向推送流接收分批推送、时间戳与撤回；
// 从后台回到前台或 bfcache 恢复时补充校验当前公告；同一生命周期内同一公告只弹一次，
// 到达 displayEndsAt 或被管理员撤回时立即隐藏。
export function useLoginNotice(options = {}) {
  const auth = useAuthStore();
  const notice = ref(null);
  const error = ref('');
  const loading = ref(false);
  let generation = 0;
  let controller;
  let active = true;
  let foregroundTimer = null;
  let expiryTimer = null;
  let closeStream = null;
  let clockOffsetMs = 0;
  // 本页面生命周期内已经展示过并被关闭的公告；页面刷新后重新开始。
  const delivered = new Set();
  const recalled = new Set();
  const queued = new Map();
  let remaining = 0;

  function serverNowMs() {
    return Date.now() + clockOffsetMs;
  }

  function syncClock(serverTimeMs) {
    if (typeof serverTimeMs === 'number' && Number.isFinite(serverTimeMs)) {
      clockOffsetMs = serverTimeMs - Date.now();
    }
  }

  function isNoticeExpired(item) {
    if (!item || !item.displayEndsAt) return false;
    const endMs = Date.parse(item.displayEndsAt);
    return Number.isFinite(endMs) && serverNowMs() >= endMs;
  }

  function isNoticeStarted(item) {
    if (!item || !item.displayStartsAt) return true;
    const startMs = Date.parse(item.displayStartsAt);
    return !Number.isFinite(startMs) || serverNowMs() >= startMs;
  }

  function isNoticeRecalled(item) {
    if (!item) return true;
    if (recalled.has(item.id)) return true;
    if (item.recalledAt) {
      const recallMs = Date.parse(item.recalledAt);
      if (Number.isFinite(recallMs) && serverNowMs() >= recallMs) {
        recalled.add(item.id);
        return true;
      }
    }
    return false;
  }

  function deliveryKey(item) {
    return item?.id ? `${item.id}:${item.popupRevision || 1}` : '';
  }

  function isEligible(item) {
    return Boolean(
      item &&
      typeof item.id === 'string' &&
      typeof item.content === 'string' &&
      !item.dontShowAgain &&
      !delivered.has(deliveryKey(item)) &&
      !isNoticeRecalled(item) &&
      !isNoticeExpired(item) &&
      isNoticeStarted(item),
    );
  }

  function clearExpiryTimer() {
    if (expiryTimer) {
      clearTimeout(expiryTimer);
      expiryTimer = null;
    }
  }

  function scheduleExpiry(item) {
    clearExpiryTimer();
    if (!item?.displayEndsAt || !active) return;
    const endMs = Date.parse(item.displayEndsAt);
    if (!Number.isFinite(endMs)) return;
    const waitMs = endMs - serverNowMs();
    if (waitMs <= 0) {
      if (notice.value?.id === item.id) promoteNext();
      return;
    }
    expiryTimer = setTimeout(
      () => {
        expiryTimer = null;
        if (!active || notice.value?.id !== item.id) return;
        promoteNext();
      },
      Math.min(waitMs, 2147483647),
    );
  }

  function showNotice(item) {
    notice.value = item || null;
    if (notice.value) scheduleExpiry(notice.value);
    else clearExpiryTimer();
  }

  function promoteNext() {
    for (const [id, candidate] of queued.entries()) {
      if (!isEligible(candidate)) {
        queued.delete(id);
        continue;
      }
      queued.delete(id);
      remaining = queued.size;
      showNotice(candidate);
      return;
    }
    remaining = 0;
    showNotice(null);
  }

  function teardownStream() {
    if (closeStream) {
      closeStream();
      closeStream = null;
    }
  }

  function startStream(expectedUserId) {
    teardownStream();
    if (
      !active ||
      !auth.isAuthenticated ||
      typeof noticeApi.subscribeNoticeStream !== 'function'
    ) {
      return;
    }
    closeStream = noticeApi.subscribeNoticeStream({
      onSnapshot(payload) {
        if (!active || (auth.user?.id || '') !== expectedUserId) return;
        syncClock(payload?.serverTimeMs);
        if (Array.isArray(payload?.recalledIds)) {
          for (const id of payload.recalledIds) {
            recalled.add(id);
            queued.delete(id);
          }
        }
        if (
          notice.value &&
          (!isEligible(notice.value) || isNoticeRecalled(notice.value))
        ) {
          showNotice(null);
        }
        if (typeof payload?.unreadCount === 'number') {
          options.onUnread?.(payload.unreadCount);
        }
        if (Array.isArray(payload?.activeNotices)) {
          const valid = payload.activeNotices.filter((row) => isEligible(row));
          if (!notice.value && valid.length) {
            for (const row of valid.slice(1)) queued.set(row.id, row);
            remaining = Math.max(0, valid.length - 1);
            showNotice(valid[0]);
          }
        }
        options.onSync?.(payload);
      },
      onNotice(payload) {
        if (!active || (auth.user?.id || '') !== expectedUserId) return;
        syncClock(payload?.serverTimeMs);
        if (typeof payload?.unreadCount === 'number') {
          options.onUnread?.(payload.unreadCount);
        }
        const incoming = payload?.notice;
        if (incoming) {
          recalled.delete(incoming.id);
          const candidate = {
            ...incoming,
            dontShowAgain: Boolean(payload?.suppressed),
          };
          if (candidate.enabled && isEligible(candidate)) {
            if (!notice.value) {
              showNotice(candidate);
            } else if (
              notice.value.id === candidate.id &&
              (candidate.popupRevision || 1) !==
                (notice.value.popupRevision || 1)
            ) {
              queued.delete(candidate.id);
              showNotice(candidate);
            } else if (notice.value.id !== candidate.id) {
              queued.set(candidate.id, candidate);
              remaining = queued.size;
            }
          }
        }
        options.onIncoming?.(payload);
      },
      onRecall(payload) {
        if (!active || (auth.user?.id || '') !== expectedUserId) return;
        syncClock(payload?.serverTimeMs);
        const recallId = payload?.noticeId;
        if (recallId) {
          recalled.add(recallId);
          queued.delete(recallId);
          if (notice.value?.id === recallId) {
            promoteNext();
          }
        }
        if (typeof payload?.unreadCount === 'number') {
          options.onUnread?.(payload.unreadCount);
        }
        options.onRecall?.(recallId, payload);
      },
      onPing(payload) {
        syncClock(payload?.serverTimeMs);
      },
    });
  }

  async function check() {
    if (!active || !auth.isAuthenticated || loading.value) return;
    const ticket = ++generation;
    controller?.abort();
    controller = new AbortController();
    loading.value = true;
    error.value = '';
    try {
      const result = await noticeApi.fetchCurrentNotices({
        signal: controller.signal,
      });
      if (!active || ticket !== generation) return;
      if (
        !Array.isArray(result) ||
        result.length > 2 ||
        result.some(
          (row) =>
            !row ||
            typeof row.id !== 'string' ||
            typeof row.content !== 'string',
        ) ||
        new Set(result.map((row) => row.id)).size !== result.length
      )
        throw new Error('公告响应格式异常');
      for (const row of result) {
        if (row.recalledAt) recalled.add(row.id);
      }
      const rows = result.filter((row) => isEligible(row));
      remaining = Math.max(0, rows.length - 1);
      showNotice(rows[0] || null);
    } catch (failure) {
      if (active && ticket === generation && failure.code !== 'CANCELLED')
        error.value = failure.message || '公告暂时无法加载';
    } finally {
      if (active && ticket === generation) loading.value = false;
    }
  }

  // 从其他标签页/应用回到本页，或浏览器从 bfcache 恢复页面时，
  // 视为“重新打开”并补查一次当前公告。普通路由切换不会触发。
  function scheduleForegroundCheck() {
    if (!active || !auth.isAuthenticated || notice.value) return;
    if (foregroundTimer) clearTimeout(foregroundTimer);
    foregroundTimer = setTimeout(() => {
      foregroundTimer = null;
      check();
    }, 200);
  }

  function onVisibilityChange() {
    if (document.visibilityState === 'visible') scheduleForegroundCheck();
  }

  // 首次进入时由身份 watcher 检查；这里只处理 bfcache 恢复。
  function onPageShow(event) {
    if (event.persisted) scheduleForegroundCheck();
  }

  watch(
    () => auth.user?.id || '',
    (id) => {
      generation++;
      controller?.abort();
      if (foregroundTimer) clearTimeout(foregroundTimer);
      foregroundTimer = null;
      clearExpiryTimer();
      teardownStream();
      showNotice(null);
      error.value = '';
      loading.value = false;
      delivered.clear();
      recalled.clear();
      queued.clear();
      remaining = 0;
      if (id && auth.isAuthenticated) {
        check();
        startStream(id);
      }
    },
    { immediate: true, flush: 'sync' },
  );

  onMounted(() => {
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pageshow', onPageShow);
  });

  onUnmounted(() => {
    active = false;
    generation++;
    controller?.abort();
    if (foregroundTimer) clearTimeout(foregroundTimer);
    foregroundTimer = null;
    clearExpiryTimer();
    teardownStream();
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pageshow', onPageShow);
  });

  return {
    notice,
    error,
    loading,
    retry: () => check(),
    close: () => {
      if (notice.value?.id) delivered.add(deliveryKey(notice.value));
      showNotice(null);
      // Revalidate the second category with server time before showing it: it may have expired
      // while the first announcement was being read.
      if (remaining) {
        remaining = 0;
        check();
      } else if (queued.size) {
        promoteNext();
      }
    },
  };
}
