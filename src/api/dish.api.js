import { http } from './http.js';
import { adjustActiveCounts } from '@/utils/storageCache.js';
export const searchDishes = (q, page = 1, options = {}, filters = {}) => {
  const params = { q, page, size: 20, sort: filters.sort || 'relevance' };
  const halls = Array.isArray(filters.diningHallIds)
    ? filters.diningHallIds.filter(Boolean)
    : [];
  if (halls.length) params.diningHallIds = halls.join(',');
  for (const key of ['minPrice', 'maxPrice', 'minRating']) {
    const value = filters[key];
    if (value !== null && value !== undefined && value !== '')
      params[key] = value;
  }
  return http.get('/dishes/search', { ...options, params });
};
const favoritePath = (id) =>
  `/users/me/dish-favorites/${encodeURIComponent(id)}`;
export const fetchDishFavorite = (id, options = {}) =>
  http.get(favoritePath(id), options);
export const setDishFavorite = async (id, saved) => {
  const result = await (saved
    ? http.put(favoritePath(id))
    : http.delete(favoritePath(id)));
  adjustActiveCounts((c) => ({
    ...c,
    favoriteDishCount: Math.max(
      0,
      (Number(c.favoriteDishCount) || 0) + (saved ? 1 : -1),
    ),
  }));
  return result;
};
export const fetchFavoriteDishes = (page = 1, options = {}, filters = {}) => {
  const params = { page, size: 20 };
  if (filters.groupId) params.groupId = filters.groupId;
  else if (filters.unfiled) params.unfiled = true;
  return http.get('/users/me/dish-favorites', { ...options, params });
};
export const fetchDish = (id, options = {}) =>
  http.get(`/dishes/${encodeURIComponent(id)}`, options);
export const fetchDishReviews = (id, page = 1, options = {}) =>
  http.get(`/dishes/${encodeURIComponent(id)}/reviews`, {
    ...options,
    params: { page, size: 20 },
  });
export const fetchDishImages = (id, page = 1, options = {}) =>
  http.get(`/dishes/${encodeURIComponent(id)}/images`, {
    ...options,
    params: { page, size: 20 },
  });
export const fetchDishRating = (id, options = {}) =>
  http.get(`/dishes/${encodeURIComponent(id)}/rating`, options);
