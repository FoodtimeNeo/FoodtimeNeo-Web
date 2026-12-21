import { http } from './http.js';
import { adjustActiveCounts } from '@/utils/storageCache.js';

const userIdPath = (userId) => encodeURIComponent(userId);

export const followUser = async (userId) => {
  const res = await http.put(`/users/${userIdPath(userId)}/follow`);
  adjustActiveCounts((c) => ({
    ...c,
    followingCount: (Number(c.followingCount) || 0) + 1,
  }));
  return res;
};

export const unfollowUser = async (userId) => {
  const res = await http.delete(`/users/${userIdPath(userId)}/follow`);
  adjustActiveCounts((c) => ({
    ...c,
    followingCount: Math.max(0, (Number(c.followingCount) || 0) - 1),
  }));
  return res;
};

export const fetchFollowStatus = (userId, options = {}) =>
  http.get(`/users/${userIdPath(userId)}/follow-status`, options);

export const fetchFollowers = (userId, page = 1, options = {}) =>
  http.get(`/users/${userIdPath(userId)}/followers`, {
    ...options,
    params: { page, size: 20 },
  });

export const fetchFollowing = (userId, page = 1, options = {}) =>
  http.get(`/users/${userIdPath(userId)}/following`, {
    ...options,
    params: { page, size: 20 },
  });
