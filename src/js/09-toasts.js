/* --------------------------- Toasts --------------------------- */

function toast(message, type) {
  const root = $('#toast-root');
  if (!root) return;
  // Un solo toast a la vez: evita que se apilen y se solapen.
  $$('.toast', root).forEach((old) => old.remove());
  const el = document.createElement('div');
  el.className = 'toast' + (type ? ' ' + type : '');
  el.innerHTML = icon(type === 'error' ? 'alert' : 'check') + '<span>' + esc(message) + '</span>';
  root.appendChild(el);
  window.clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 260);
  }, 3200);
}

