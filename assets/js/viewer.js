/* Lecteur PDF : utilise le lecteur intégré du navigateur (aucune bibliothèque externe).
   Sur les appareils qui ne l'affichent pas (beaucoup de téléphones), propose d'ouvrir ou de télécharger. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var L = window.Learning;
  var tr = L ? L.tr : function (fr) { return fr; };
  var file = new URLSearchParams(location.search).get('file') || '';
  var status = $('v-status'), stage = $('v-stage');

  function beacon(kind) {
    try { navigator.sendBeacon('/api/track', new Blob([JSON.stringify({ href: file, kind: kind })], { type: 'application/json' })); } catch (e) { /* ignore */ }
  }
  function setLabels() {
    $('v-back').title = tr('Retour', 'Back', 'رجوع');
    $('v-open').title = tr('Ouvrir dans un nouvel onglet', 'Open in a new tab', 'فتح في تبويب جديد');
    $('v-download').title = tr('Télécharger', 'Download', 'تنزيل');
    var done = !!(L && L.isDone(file));
    $('v-done').title = done ? tr('Marqué comme terminé', 'Marked as done', 'تم إنهاؤه') : tr('Marquer comme terminé', 'Mark as done', 'تعليم كمنتهٍ');
    $('v-done').classList.toggle('is-active', done);
    $('v-done').setAttribute('aria-pressed', String(done));
  }

  var valid = /^fichiers\/(matieres|annales|videos)\/[^\\/]+\.pdf$/i.test(file.replace(/%20/g, ' ')) && file.indexOf('..') < 0;
  if (!valid) {
    status.textContent = tr('Document introuvable.', 'Document not found.', 'المستند غير موجود.');
    return;
  }
  var resource = (Array.isArray(window.CATALOGUE) ? window.CATALOGUE : []).find(function (r) { return r.href === file; });
  var title = resource ? resource.title : decodeURIComponent(file.split('/').pop());
  $('v-title').textContent = title;
  document.title = title + ' | Université de Relizane';
  $('v-open').href = file;
  $('v-download').href = file;
  $('v-download').addEventListener('click', function () { beacon('download'); });
  setLabels();
  window.addEventListener('learning-change', setLabels);
  $('v-done').addEventListener('click', function () { if (L) L.toggleDone(file); });

  if (navigator.pdfViewerEnabled === false) {
    status.textContent = '';
    var box = document.createElement('div'); box.className = 'viewer-fallback';
    var p = document.createElement('p');
    p.textContent = tr('Votre appareil n’affiche pas les PDF dans la page. Ouvrez le document ou téléchargez-le.', 'Your device does not display PDFs inside the page. Open the document or download it.', 'جهازك لا يعرض ملفات PDF داخل الصفحة. افتح المستند أو نزّله.');
    var open = document.createElement('a'); open.className = 'button button-light'; open.href = file; open.target = '_blank'; open.rel = 'noopener';
    open.textContent = tr('Ouvrir le PDF', 'Open the PDF', 'فتح الملف');
    open.addEventListener('click', function () { beacon('open'); });
    box.append(p, open);
    stage.replaceChildren(box);
    return;
  }
  var frame = document.createElement('iframe');
  frame.className = 'viewer-frame'; frame.title = title; frame.src = file;
  frame.addEventListener('load', function () { status.hidden = true; });
  stage.append(frame);
  status.textContent = tr('Chargement du document…', 'Loading document…', 'جارٍ تحميل المستند…');
  beacon('open');
})();