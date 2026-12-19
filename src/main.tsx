import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

const ROOT_ELEMENT = document.getElementById('root')!;
let appMounted = false;

async function wipeAllServiceWorkersAndCaches(): Promise<boolean> {
  let removedAny = false;
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const reg of regs) {
        await reg.unregister();
        removedAny = true;
      }
    }
  } catch {
    // Ignore SW unregister errors in restricted contexts
  }

  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      for (const key of keys) {
        await caches.delete(key);
        removedAny = true;
      }
    }
  } catch {
    // Ignore CacheStorage errors
  }

  return removedAny;
}

async function cleanupStaleServiceWorkerOnBoot(): Promise<void> {
  const isCapacitorNative = Boolean(
    (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.(),
  );

  if (!('serviceWorker' in navigator)) return;

  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    const hasDevSw = regs.some((reg) => {
      const scriptUrl =
        reg.active?.scriptURL || reg.waiting?.scriptURL || reg.installing?.scriptURL || '';
      return scriptUrl.includes('dev-sw.js');
    });

    if (import.meta.env.DEV || isCapacitorNative || hasDevSw) {
      const hadActiveController = Boolean(navigator.serviceWorker.controller);
      const removed = await wipeAllServiceWorkersAndCaches();
      if (removed && hadActiveController && !sessionStorage.getItem('sw_cleanup_reloaded')) {
        sessionStorage.setItem('sw_cleanup_reloaded', '1');
        window.location.reload();
      }
    }
  } catch {
    // Ignore cleanup errors
  }
}

function renderPreMountRecoveryUI(detailMessage: string) {
  if (appMounted) return;

  ROOT_ELEMENT.replaceChildren();

  const wrapper = document.createElement('div');
  wrapper.className =
    'min-h-screen aqua-canvas flex items-center justify-center p-6 text-right';

  const card = document.createElement('div');
  card.className =
    'max-w-md w-full bg-white/95 border border-teal-200/90 card-sculpted p-6 text-center space-y-4 shadow-sm';

  const title = document.createElement('h1');
  title.className = 'text-lg font-bold text-teal-950';
  title.textContent = 'تعذر تحميل التطبيق مؤقتاً';

  const body = document.createElement('p');
  body.className = 'text-xs text-teal-800/80 leading-relaxed';
  body.textContent =
    'قد يكون المتصفح يحتفظ بنسخة مخزنة قديمة أو أن نسخة المتصفح تحتاج إلى تحديث الصفحة.';

  const detail = document.createElement('p');
  detail.className =
    'text-[11px] font-mono text-red-700 bg-red-50 border border-red-200 rounded-lg p-2 break-words';
  detail.setAttribute('dir', 'ltr');
  detail.textContent = detailMessage;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className =
    'w-full px-4 py-2.5 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-xs font-semibold hover:from-teal-800 hover:to-emerald-700 transition-all cursor-pointer shadow-sm';
  btn.textContent = 'تحديث ومسح التخزين المؤقت';
  btn.addEventListener('click', () => {
    void wipeAllServiceWorkersAndCaches().finally(() => {
      window.location.reload();
    });
  });

  card.append(title, body);
  if (detailMessage) {
    card.append(detail);
  }
  card.append(btn);
  wrapper.append(card);
  ROOT_ELEMENT.append(wrapper);
}

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  if (!sessionStorage.getItem('chunk_reload_attempted')) {
    sessionStorage.setItem('chunk_reload_attempted', '1');
    void wipeAllServiceWorkersAndCaches().finally(() => {
      window.location.reload();
    });
  } else {
    renderPreMountRecoveryUI('فشل تحميل ملفات الواجهة المحدثة.');
  }
});

window.addEventListener('error', (event) => {
  if (!appMounted) {
    renderPreMountRecoveryUI(event.message || 'خطأ غير متوقع أثناء تشغيل الواجهة.');
  }
});

window.addEventListener('unhandledrejection', (event) => {
  if (!appMounted) {
    const reason = event.reason;
    const msg =
      reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : 'فشل التهيئة.';
    renderPreMountRecoveryUI(msg);
  }
});

async function bootstrap() {
  await cleanupStaleServiceWorkerOnBoot();
  const { default: App } = await import('./App.tsx');
  appMounted = true;
  sessionStorage.removeItem('chunk_reload_attempted');
  sessionStorage.removeItem('sw_cleanup_reloaded');
  createRoot(ROOT_ELEMENT).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void bootstrap().catch((err) => {
  const msg = err instanceof Error ? err.message : 'تعذر بدء تشغيل التطبيق.';
  renderPreMountRecoveryUI(msg);
});
