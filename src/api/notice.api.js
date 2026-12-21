import { http } from './http.js';

export const fetchCurrentNotice = (options = {}) =>
  http.get('/users/me/notices/current', options);
export const fetchCurrentNotices = (options = {}) =>
  http.get('/users/me/notices/current-set', options);
export const confirmNotice = (id, dontShowAgain) =>
  http.post('/users/me/notices/' + encodeURIComponent(id) + '/confirm', {
    dontShowAgain,
  });
export const fetchUnreadNoticeCount = (options = {}) =>
  http.get('/users/me/notices/unread-count', options);

export const fetchNoticeFeed = (sinceSeq = 0, limit = 20, options = {}) =>
  http.get('/users/me/notices/feed', {
    ...options,
    params: { since_seq: sinceSeq, limit },
  });

export const fetchOwnNotices = (page = 1, options = {}) =>
  http.get('/users/me/notices', { ...options, params: { page, size: 20 } });

export const markNoticeRead = (id) =>
  http.post(`/users/me/notices/${encodeURIComponent(id)}/read`);

export const fetchAdminNotices = (page = 1, options = {}) =>
  http.get('/admin/notices', { ...options, params: { page, size: 20 } });

export const fetchAdminNotice = (id, options = {}) =>
  http.get(`/admin/notices/${encodeURIComponent(id)}`, options);

export const createAdminNotice = (input) =>
  http.post('/admin/notices', { title: input.title, body: input.body });

export const updateAdminNotice = (id, input) =>
  http.put(`/admin/notices/${encodeURIComponent(id)}`, {
    title: input.title,
    body: input.body,
  });

export const deleteAdminNotice = (id) =>
  http.delete(`/admin/notices/${encodeURIComponent(id)}`);

export const searchAdminNotices = (page, q, options = {}) =>
  http.get('/admin/notices/search', {
    ...options,
    params: { page, size: 6, q },
  });
export const fetchNoticeSettings = () => http.get('/admin/notices/settings');
export const setNoticeSettings = (noticeId) =>
  http.put('/admin/notices/settings', { noticeId });
export const saveNoticeMarkdown = (content, id = null, schedule = null) =>
  id
    ? http.put(
        `/admin/notices/${encodeURIComponent(id)}/markdown`,
        schedule ? { content, schedule } : { content },
      )
    : http.post(
        '/admin/notices/markdown',
        schedule ? { content, schedule } : { content },
      );
export const saveNoticeSchedule = (id, schedule) =>
  http.put(`/admin/notices/${encodeURIComponent(id)}/schedule`, schedule);

export const recallAdminNotice = (id) =>
  http.post(`/admin/notices/${encodeURIComponent(id)}/recall`);

export const fetchNoticeRolloutHealth = (options = {}) =>
  http.get('/admin/notices/rollout-health', options);

export function subscribeNoticeStream(handlers = {}) {
  if (typeof EventSource !== 'function') return null;
  const source = new EventSource('/api/v1/users/me/notices/stream', {
    withCredentials: true,
  });
  const parse = (event, fn) => {
    if (!fn || !event?.data) return;
    try {
      fn(JSON.parse(event.data));
    } catch {
      /* Ignore unparseable SSE event payloads. */
    }
  };
  source.addEventListener('snapshot', (e) => parse(e, handlers.onSnapshot));
  source.addEventListener('notice', (e) => parse(e, handlers.onNotice));
  source.addEventListener('notice-recall', (e) => parse(e, handlers.onRecall));
  source.addEventListener('ping', (e) => parse(e, handlers.onPing));
  source.addEventListener('error', (e) => handlers.onError?.(e));
  return () => {
    source.close();
  };
}
