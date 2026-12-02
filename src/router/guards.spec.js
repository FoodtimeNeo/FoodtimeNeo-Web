import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/store/useAuthStore.js';
import {
  APP_TITLE,
  installGuards,
  resolveDocumentTitle,
  resolveNavigation,
} from './guards.js';
import { routes } from './routes.js';

const GUEST = { isAuthenticated: false, isAdmin: false, isSuperadmin: false };
const USER = { isAuthenticated: true, isAdmin: false, isSuperadmin: false };
const ADMIN = { isAuthenticated: true, isAdmin: true, isSuperadmin: false };
const SUPER = { isAuthenticated: true, isAdmin: true, isSuperadmin: true };

describe('resolveNavigation', () => {
  it('无 meta 要求时放行', () => {
    expect(resolveNavigation({ name: 'home', meta: {} }, GUEST)).toBe(true);
  });

  it('未登录访问需鉴权页面时跳登录并带 redirect', () => {
    expect(
      resolveNavigation(
        { name: 'profile', fullPath: '/profile', meta: { requiresAuth: true } },
        GUEST,
      ),
    ).toEqual({ name: 'login', query: { redirect: '/profile' } });
  });

  it('已登录访问登录页时回首页', () => {
    expect(resolveNavigation({ name: 'login', meta: {} }, USER)).toEqual({
      name: 'home',
    });
  });

  it('普通用户访问管理页时被挡回首页', () => {
    expect(
      resolveNavigation(
        { name: 'adminAudit', meta: { requiresAdmin: true } },
        USER,
      ),
    ).toEqual({ name: 'home' });
  });

  it('管理员可进管理页但进不了超管页', () => {
    expect(
      resolveNavigation(
        { name: 'adminAudit', meta: { requiresAdmin: true } },
        ADMIN,
      ),
    ).toBe(true);
    expect(
      resolveNavigation(
        { name: 'superadmin', meta: { requiresSuperadmin: true } },
        ADMIN,
      ),
    ).toEqual({ name: 'home' });
  });

  it('超管畅通', () => {
    expect(
      resolveNavigation(
        {
          name: 'superadmin',
          meta: { requiresAuth: true, requiresSuperadmin: true },
        },
        SUPER,
      ),
    ).toBe(true);
  });

  it.each([
    ['adminAudit', '/admin/audit', 'requiresAdmin'],
    ['adminManage', '/admin/manage', 'requiresAdmin'],
    ['superadmin', '/superadmin', 'requiresSuperadmin'],
    ['superadminAnalytics', '/superadmin/analytics', 'requiresSuperadmin'],
    ['superadminUsers', '/superadmin/users', 'requiresSuperadmin'],
  ])(
    '%s 路由按访客、用户、管理员和超管的权限放行',
    (name, path, roleRequirement) => {
      const route = routes.find((item) => item.name === name);
      expect(route?.path).toBe(path);
      expect(route?.meta.requiresAuth).toBe(true);
      expect(route?.meta[roleRequirement]).toBe(true);
      const to = { ...route, fullPath: path };
      expect(resolveNavigation(to, GUEST)).toEqual({
        name: 'login',
        query: { redirect: path },
      });
      expect(resolveNavigation(to, USER)).toEqual({ name: 'home' });
      expect(resolveNavigation(to, ADMIN)).toEqual(
        roleRequirement === 'requiresAdmin' ? true : { name: 'home' },
      );
      expect(resolveNavigation(to, SUPER)).toBe(true);
    },
  );
});

describe('resolveDocumentTitle', () => {
  it('拼接页面标题', () => {
    expect(resolveDocumentTitle({ meta: { title: '首页' } })).toBe(
      `首页 · ${APP_TITLE}`,
    );
  });

  it('无标题时回退到应用名', () => {
    expect(resolveDocumentTitle({ meta: {} })).toBe(APP_TITLE);
  });
});

describe('installGuards', () => {
  function setup() {
    const pinia = createPinia();
    const auth = useAuthStore(pinia);
    const component = { render: () => null };
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { name: 'landing', path: '/landing', component },
        { name: 'login', path: '/login', component },
        { name: 'appealOnly', path: '/appeal', component },
        { name: 'home', path: '/', component, meta: { requiresAuth: true } },
      ],
    });
    installGuards(router);
    return { auth, router };
  }

  it('公开宣发页先打开，进入受保护首页仍等待会话结果', async () => {
    const { auth, router } = setup();
    let complete;
    const session = new Promise((resolve) => {
      complete = () => {
        auth.initialized = true;
        resolve(null);
      };
    });
    const refresh = vi.spyOn(auth, 'refresh').mockReturnValue(session);

    await router.push('/landing');
    expect(router.currentRoute.value.name).toBe('landing');
    expect(refresh).toHaveBeenCalledOnce();

    const navigate = router.push('/');
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
    expect(router.currentRoute.value.name).toBe('landing');
    complete();
    await navigate;
    expect(router.currentRoute.value.name).toBe('login');
    expect(router.currentRoute.value.query.redirect).toBe('/');
  });

  it('后台识别到受限会话后仍进入申诉页', async () => {
    const { auth, router } = setup();
    const user = { id: 'restricted', role: 'user', sessionMode: 'appeal_only' };
    let complete;
    vi.spyOn(auth, 'refresh').mockReturnValue(
      new Promise((resolve) => {
        complete = () => {
          auth.setSession({ user });
          resolve(auth.user);
        };
      }),
    );

    await router.push('/landing');
    expect(router.currentRoute.value.name).toBe('landing');
    complete();
    await vi.waitFor(() =>
      expect(router.currentRoute.value.name).toBe('appealOnly'),
    );
  });
});

describe('routes', () => {
  it('路由名称唯一且为 camelCase', () => {
    const names = routes.map((route) => route.name);
    expect(new Set(names).size).toBe(names.length);
    names.forEach((name) => expect(name).toMatch(/^[a-z][a-zA-Z0-9]*$/));
  });

  it('兜底路由位于最后', () => {
    expect(routes.at(-1).name).toBe('notFound');
  });
});
