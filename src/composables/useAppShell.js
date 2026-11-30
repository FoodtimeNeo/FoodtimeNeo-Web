import { computed, readonly, ref } from 'vue';
import { isStandaloneMode } from '@/utils/iosPwa.js';

const STORAGE_KEY = 'foodtime-shell-mode';
const MODES = ['auto', 'mobile', 'desktop'];
const MOBILE_MEDIA_QUERY = '(max-width: 768px)';

const preference = ref('auto');
const narrowViewport = ref(false);
const standalone = ref(false);
const titleOverride = ref({ path: '', title: '' });

let widthMedia = null;
let standaloneMedia = null;
let installed = false;

function readStoredPreference() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return MODES.includes(value) ? value : 'auto';
  } catch {
    return 'auto';
  }
}

function syncEnvironment() {
  if (typeof window === 'undefined') return;
  narrowViewport.value = Boolean(
    window.matchMedia?.(MOBILE_MEDIA_QUERY)?.matches,
  );
  standalone.value = isStandaloneMode();
}

const isMobileApp = computed(() => {
  if (preference.value === 'mobile') return true;
  if (preference.value === 'desktop') return false;
  return narrowViewport.value || standalone.value;
});

function applyDataset() {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.shell = isMobileApp.value
    ? 'mobile'
    : 'desktop';
}

function handleEnvChange() {
  syncEnvironment();
  applyDataset();
}

export function installAppShell() {
  if (installed) return;
  installed = true;
  preference.value = readStoredPreference();
  syncEnvironment();
  applyDataset();
  if (typeof window === 'undefined') return;
  widthMedia = window.matchMedia?.(MOBILE_MEDIA_QUERY) || null;
  if (widthMedia?.addEventListener) {
    widthMedia.addEventListener('change', handleEnvChange);
  } else {
    widthMedia?.addListener?.(handleEnvChange);
  }
  standaloneMedia = window.matchMedia?.('(display-mode: standalone)') || null;
  if (standaloneMedia?.addEventListener) {
    standaloneMedia.addEventListener('change', handleEnvChange);
  } else {
    standaloneMedia?.addListener?.(handleEnvChange);
  }
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY || event.key === null) {
      preference.value = readStoredPreference();
      applyDataset();
    }
  });
}

export function useAppShell() {
  installAppShell();
  return {
    shellPreference: readonly(preference),
    isMobileApp,
    setShellPreference(value) {
      if (!MODES.includes(value)) return;
      preference.value = value;
      try {
        localStorage.setItem(STORAGE_KEY, value);
      } catch {
        /* Still applies for the active session. */
      }
      applyDataset();
    },
  };
}

export function useMobileTitle() {
  return {
    mobileTitleState: readonly(titleOverride),
    setMobileTitle(path, title) {
      titleOverride.value = {
        path: String(path || ''),
        title: String(title || ''),
      };
    },
    clearMobileTitle(path) {
      if (!path || titleOverride.value.path === String(path)) {
        titleOverride.value = { path: '', title: '' };
      }
    },
  };
}

export function resetAppShellForTests() {
  installed = false;
  preference.value = 'auto';
  narrowViewport.value = false;
  standalone.value = false;
  titleOverride.value = { path: '', title: '' };
  if (typeof document !== 'undefined') {
    delete document.documentElement.dataset.shell;
  }
}
