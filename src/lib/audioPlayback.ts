/** Shared helpers for recording + playing audio across browsers (esp. iOS Safari). */

export function isLikelyIOS() {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function createAudioElement(src: string) {
  const el = new Audio();
  el.preload = 'auto';
  el.playsInline = true;
  el.setAttribute('playsinline', 'true');
  el.setAttribute('webkit-playsinline', 'true');
  el.src = src;
  return el;
}

export async function playAudioElement(el: HTMLAudioElement) {
  try {
    el.currentTime = 0;
  } catch {
    /* ignore */
  }
  // Wait until enough data is buffered when possible
  if (el.readyState < 2) {
    await new Promise<void>((resolve, reject) => {
      const onReady = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error(el.error?.message || 'Audio failed to load'));
      };
      const cleanup = () => {
        el.removeEventListener('canplay', onReady);
        el.removeEventListener('loadeddata', onReady);
        el.removeEventListener('error', onError);
      };
      el.addEventListener('canplay', onReady);
      el.addEventListener('loadeddata', onReady);
      el.addEventListener('error', onError);
      el.load();
      // Safety timeout
      window.setTimeout(() => {
        cleanup();
        resolve();
      }, 4000);
    });
  }
  await el.play();
}
