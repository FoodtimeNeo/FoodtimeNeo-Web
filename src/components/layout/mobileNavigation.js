export const MOBILE_ROOT_TABS = new Set([
  'home',
  'canteenList',
  'community',
  'profile',
  'adminAudit',
]);

export function getMobileTabItems(isAdmin) {
  const base = [
    { name: 'canteenList', label: '食堂', iconName: 'canteen' },
    { name: 'community', label: '社区', iconName: 'community' },
  ];
  if (isAdmin) {
    base.push({ name: 'adminAudit', label: '管理', iconName: 'shield' });
  }
  base.push({ name: 'profile', label: '我的', iconName: 'profile' });
  return base;
}

export function resolveMobileActiveTab(route) {
  if (!route) return 'canteenList';
  if (route.meta?.requiresAdmin || route.meta?.requiresSuperadmin) {
    return 'adminAudit';
  }
  const name = String(route.name || '');
  if (name === 'home' || name === 'canteenList') return 'canteenList';
  if (name === 'community' || route.meta?.nav === 'community') {
    return 'community';
  }
  if (name === 'profile' || route.meta?.nav === 'profile') {
    return 'profile';
  }
  return 'canteenList';
}
