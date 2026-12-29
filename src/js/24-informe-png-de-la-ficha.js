/* --------------------- Informe PNG de la ficha ------------------- */

function slugForFile(text) {
  const slug = String(text || 'alumno')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
  return slug || 'alumno';
}

function buildReportCss() {
  let css = '';
  $$('style').forEach((styleEl) => { css += (styleEl.textContent || '') + '\n'; });
  css = css
    .replace(/:root/g, '.report-root')
    .replace(/\[data-theme="dark"\]\s+body::before/g, '.report-root[data-theme="dark"]::before')
    .replace(/\bbody::before\b/g, '.report-root::before')
    .replace(/\bbody\s*\{/g, '.report-root {')
    .replace(/\bbody\.splash-open\b/g, '.report-root.splash-open')
    .replace(/\bbody\.modal-open\b/g, '.report-root.modal-open');
  return css +
    '\n.report-root{position:relative;z-index:0;width:100%;min-height:0;padding:18px 18px 22px;overflow:hidden;}\n' +
    '.report-root::before{position:absolute;}\n' +
    '.report-root .view{gap:20px;}\n';
}

function loadReportImage(svg) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('El navegador no pudo dibujar el informe'));
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
}

function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('No se pudo generar el PNG'));
      }, 'image/png');
      return;
    }
    try {
      const dataUrl = canvas.toDataURL('image/png');
      const binary = atob(dataUrl.split(',')[1]);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      resolve(new Blob([bytes], { type: 'image/png' }));
    } catch (err) {
      reject(new Error('No se pudo generar el PNG'));
    }
  });
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el PNG'));
    reader.readAsDataURL(blob);
  });
}

/* El informe se envía al alumno: fuera notas internas, datos de contacto y botones. */
const REPORT_HIDDEN = '.back-link, .profile-actions, .profile-danger, .profile-notes, .history-notes, .history-actions, ' +
  '.route-actions, .history-route-link, .focus-actions, .text-link, .private-data, a.meta-link, .meta-link.muted, button';

async function generateProfilePng() {
  const viewEl = $('#view');
  if (!viewEl) throw new Error('No se encontró la ficha del alumno');
  const rect = viewEl.getBoundingClientRect();
  const viewWidth = Math.max(280, Math.round(rect.width));
  const clone = viewEl.cloneNode(true);
  clone.removeAttribute('id');
  $$(REPORT_HIDDEN, clone).forEach((node) => node.remove());
  /* Se mide la copia ya recortada, fuera de la pantalla y con el mismo ancho. */
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-20000px;top:0;width:' + viewWidth + 'px';
  host.appendChild(clone);
  viewEl.parentNode.appendChild(host);
  const viewHeight = Math.max(200, Math.ceil(Math.max(clone.scrollHeight, clone.getBoundingClientRect().height)));
  host.remove();
  const pad = 18;
  const W = viewWidth + pad * 2;
  const H = viewHeight + pad * 2 + 4;

  const theme = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  const bodyXml = new XMLSerializer().serializeToString(clone);
  const css = buildReportCss();

  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">' +
    '<foreignObject x="0" y="0" width="' + W + '" height="' + H + '">' +
    '<div xmlns="http://www.w3.org/1999/xhtml" class="report-root" data-theme="' + theme + '">' +
    '<style><![CDATA[' + css + ']]></style>' +
    bodyXml +
    '</div>' +
    '</foreignObject>' +
    '</svg>';

  const img = await loadReportImage(svg);
  const scale = Math.max(0.05, Math.min(2, 16000 / W, 16000 / H, Math.sqrt(24000000 / (W * H))));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(W * scale));
  canvas.height = Math.max(1, Math.round(H * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo crear el lienzo');
  const pageBg = getComputedStyle(document.body).backgroundColor;
  ctx.fillStyle = pageBg && pageBg !== 'rgba(0, 0, 0, 0)' ? pageBg : (theme === 'dark' ? '#0b1220' : '#f3f6f9');
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await canvasToPngBlob(canvas);
  return { blob, width: W, height: H };
}

async function downloadReportPng() {
  if (!reportPngBlob) return;
  const filename = reportPngName || 'informe.png';
  // En Android se guarda mediante el selector de documentos del sistema.
  if (hasNativeFileSave()) {
    try {
      const base64 = await blobToBase64(reportPngBlob);
      window.AndroidBackup.saveFile(filename, 'image/png', base64);
      return;
    } catch (err) {
      console.warn('El guardado nativo no está disponible; se usa la descarga web.', err);
    }
  }
  const url = URL.createObjectURL(reportPngBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
  toast('Informe PNG descargado');
}

async function shareReportPng() {
  if (!reportPngBlob) return;
  const file = new File([reportPngBlob], reportPngName || 'informe.png', { type: 'image/png' });
  try {
    if (typeof navigator.share !== 'function') throw new Error('Compartir no disponible');
    await navigator.share({
      files: [file],
      title: reportPngTitle || 'Informe del alumno',
      text: 'Informe de la ficha del alumno'
    });
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    downloadReportPng();
  }
}

/* Envía el informe por WhatsApp sin pasos intermedios. Devuelve false si el
   dispositivo no puede hacerlo y hay que mostrar la vista previa. */
async function sendReportByWhatsApp(student) {
  if (window.AndroidApp && typeof window.AndroidApp.shareWhatsApp === 'function') {
    try {
      const base64 = await blobToBase64(reportPngBlob);
      const phone = whatsappHref(student.phone).replace('https://wa.me/', '');
      if (window.AndroidApp.shareWhatsApp(reportPngName, base64, phone)) return true;
      toast('No se pudo abrir WhatsApp en este móvil', 'error');
    } catch (err) {
      console.warn('No se pudo compartir por WhatsApp.', err);
    }
    return false;
  }
  try {
    const file = new File([reportPngBlob], reportPngName, { type: 'image/png' });
    if (typeof navigator.share !== 'function' || !navigator.canShare({ files: [file] })) return false;
    await navigator.share({ files: [file], title: reportPngTitle });
    return true;
  } catch (err) {
    return Boolean(err) && err.name === 'AbortError';
  }
}

async function onProfilePng(btn, studentId) {
  const student = studentById(studentId);
  if (!student) {
    toast('El alumno ya no existe', 'error');
    return;
  }
  const originalHtml = btn ? btn.innerHTML : '';
  try {
    // La captura se clona de forma síncrona al entrar: refleja la ficha tal cual,
    // sin el estado de carga del botón.
    const pending = generateProfilePng();
    if (btn) btn.disabled = true;
    const result = await pending;
    if (reportPreviewUrl) {
      try { URL.revokeObjectURL(reportPreviewUrl); } catch (err) { /* sin URL que liberar */ }
      reportPreviewUrl = '';
    }
    reportPngBlob = result.blob;
    reportPngName = 'informe-' + slugForFile(student.name) + '-' + todayISO() + '.png';
    reportPngTitle = 'Informe de ' + student.name;
    if (await sendReportByWhatsApp(student)) return;
    let previewSrc = '';
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      reportPreviewUrl = URL.createObjectURL(result.blob);
      previewSrc = reportPreviewUrl;
    } else {
      previewSrc = await blobToDataUrl(result.blob);
    }
    let canShare = false;
    try {
      if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && typeof File === 'function') {
        canShare = navigator.canShare({ files: [new File([result.blob], reportPngName, { type: 'image/png' })] });
      }
    } catch (err) {
      canShare = false;
    }
    openModal(
      '<div class="modal-head"><h2>Informe</h2>' +
      '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x') + '</button></div>' +
      '<p class="panel-text">Vista previa de la ficha de <strong>' + esc(student.name) + '</strong> (' + result.width + ' × ' + result.height + ' px).</p>' +
      '<div class="report-preview-wrap"><img src="' + previewSrc + '" alt="Informe de ' + esc(student.name) + '"></div>' +
      '<div class="modal-actions">' +
      '<span class="spacer"></span>' +
      '<button type="button" class="btn ghost" data-action="close-modal">Cerrar</button>' +
      (whatsappHref(student.phone) ? '<a class="btn ghost" href="' + whatsappHref(student.phone) + '" target="_blank" rel="noopener">' + icon('whatsapp') + 'Abrir chat</a>' : '') +
      '<button type="button" class="btn soft" data-action="download-report">' + icon('download') + 'Descargar PNG</button>' +
      (canShare ? '<button type="button" class="btn primary" data-action="share-report">' + icon('upload') + 'Compartir</button>' : '') +
      '</div>' +
      '<p class="hint">Archivo: ' + esc(reportPngName) + '</p>',
      { label: 'Informe de ' + student.name }
    );
  } catch (err) {
    console.warn('No se pudo generar el informe PNG.', err);
    toast('No se pudo generar el informe PNG', 'error');
  } finally {
    if (btn && document.documentElement.contains(btn)) {
      btn.disabled = false;
      btn.innerHTML = originalHtml;
    }
  }
}

