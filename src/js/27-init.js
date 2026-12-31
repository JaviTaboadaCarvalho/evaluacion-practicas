/* ----------------------------- Init ---------------------------- */

applyTheme();
if (!location.hash) history.replaceState(null, '', '#/inicio');
window.addEventListener('hashchange', onHashChange);
window.addEventListener('popstate', onPopState);
window.addEventListener('storage', onExternalSave);
window.addEventListener('pagehide', () => {
  stopRouteTracking({ silent: true });
  persistDrafts();
  if (examinerRouteSession) finishExaminerRoute();
});
document.addEventListener('visibilitychange', () => {
  persistDrafts();
  if (document.visibilityState === 'visible') {
    resumeRouteTracking();
    runAutoBackup(false);
  }
});
document.addEventListener('click', onClick);
document.addEventListener('input', onInput);
document.addEventListener('change', onChange);
document.addEventListener('submit', onSubmit);
document.addEventListener('keydown', onKeydown);
/* Van después de los manejadores anteriores para copiar el borrador ya actualizado. */
['click', 'input', 'change'].forEach((type) => document.addEventListener(type, () => persistDrafts()));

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

const recoveredRoute = recoverExaminerSession();
const recoveredDraft = restoreDrafts();
if (recoveredDraft) history.replaceState(null, '', recoveredDraft);
lastRenderedHash = location.hash;
render();
if (recoveredDraft) setTimeout(() => toast('Hemos recuperado lo que dejaste sin guardar'), 600);
else if (recoveredRoute) setTimeout(() => toast('Ruta del examinador recuperada y guardada'), 600);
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
setTimeout(() => runAutoBackup(false), 2600);
// En la app Android se comprueba al arrancar si hay un APK más reciente en GitHub.
if (hasNativeUpdater()) setTimeout(startAutoUpdateCheck, 1500);
