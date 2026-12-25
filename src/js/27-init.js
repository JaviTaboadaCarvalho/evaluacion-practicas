/* ----------------------------- Init ---------------------------- */

applyTheme();
if (!location.hash) history.replaceState(null, '', '#/inicio');
window.addEventListener('hashchange', onHashChange);
window.addEventListener('popstate', onPopState);
window.addEventListener('pagehide', () => {
  stopRouteTracking({ silent: true });
  cancelExaminerRouteSession({ refresh: false });
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') resumeRouteTracking();
});
document.addEventListener('click', onClick);
document.addEventListener('input', onInput);
document.addEventListener('change', onChange);
document.addEventListener('submit', onSubmit);
document.addEventListener('keydown', onKeydown);

if (window.matchMedia) {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  if (mq.addEventListener) {
    mq.addEventListener('change', () => {
      if ((state.settings.theme || 'auto') === 'auto') applyTheme();
    });
  }
}

if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

render();
const splashEl = $('#splash');
if (splashEl) {
  setTimeout(() => splashEl.classList.add('is-hidden'), 2000);
  setTimeout(() => {
    splashEl.remove();
    document.body.classList.remove('splash-open');
  }, 2500);
} else {
  document.body.classList.remove('splash-open');
}
if (startupWarning) setTimeout(() => toast(startupWarning, 'error'), 400);
// En la app Android se comprueba al arrancar si hay un APK más reciente en GitHub.
if (hasNativeUpdater()) setTimeout(startAutoUpdateCheck, 1500);
