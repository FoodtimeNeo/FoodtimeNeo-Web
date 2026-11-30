import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  resetAppShellForTests,
  useAppShell,
  useMobileTitle,
} from './useAppShell.js';

describe('useAppShell 双壳模式管理', () => {
  let originalMatchMedia;

  function stubMatchMedia(impl) {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn(impl),
    });
  }

  beforeEach(() => {
    originalMatchMedia = window.matchMedia;
    localStorage.clear();
    resetAppShellForTests();
  });

  afterEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: originalMatchMedia,
    });
    vi.restoreAllMocks();
    resetAppShellForTests();
  });

  it('auto 模式下宽屏默认启用桌面壳，窄屏自动启用移动 App 壳', () => {
    stubMatchMedia((query) => ({
      matches: query === '(max-width: 768px)',
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));

    const { shellPreference, isMobileApp } = useAppShell();
    expect(shellPreference.value).toBe('auto');
    expect(isMobileApp.value).toBe(true);
    expect(document.documentElement.dataset.shell).toBe('mobile');
  });

  it('支持手动切换并持久化 mobile / desktop 模式', () => {
    stubMatchMedia((query) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));

    const { shellPreference, isMobileApp, setShellPreference } = useAppShell();
    expect(isMobileApp.value).toBe(false);
    expect(document.documentElement.dataset.shell).toBe('desktop');

    setShellPreference('mobile');
    expect(shellPreference.value).toBe('mobile');
    expect(isMobileApp.value).toBe(true);
    expect(localStorage.getItem('foodtime-shell-mode')).toBe('mobile');
    expect(document.documentElement.dataset.shell).toBe('mobile');

    setShellPreference('desktop');
    expect(isMobileApp.value).toBe(false);
    expect(document.documentElement.dataset.shell).toBe('desktop');
  });

  it('useMobileTitle 支持按路径设置与清理动态标题', () => {
    const { mobileTitleState, setMobileTitle, clearMobileTitle } =
      useMobileTitle();
    setMobileTitle('/canteens/1', '明湖餐厅2楼');
    expect(mobileTitleState.value.title).toBe('明湖餐厅2楼');

    clearMobileTitle('/canteens/2');
    expect(mobileTitleState.value.title).toBe('明湖餐厅2楼');

    clearMobileTitle('/canteens/1');
    expect(mobileTitleState.value.title).toBe('');
  });
});
