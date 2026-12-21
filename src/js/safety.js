
  /* Red de seguridad: si el arranque fallara, la intro no debe bloquear la app. */
  setTimeout(function () {
    var s = document.getElementById('splash');
    if (!s) return;
    s.classList.add('is-hidden');
    setTimeout(function () {
      if (s.parentNode) s.parentNode.removeChild(s);
      document.body.classList.remove('splash-open');
    }, 450);
  }, 4000);
