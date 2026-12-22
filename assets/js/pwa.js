/* Installation sur téléphone + mode hors ligne (service worker). */
(function () {
  'use strict';
  var lang = function () { try { return localStorage.getItem('relizane-language') || 'en'; } catch (e) { return 'en'; } };
  var text = {
    en: { install: 'Install app', offline: 'You are offline: saved pages and the catalogue are still available.', ios: 'To install: tap Share, then “Add to Home Screen”.' },
    fr: { install: 'Installer l’application', offline: 'Vous êtes hors ligne : les pages déjà ouvertes et le catalogue restent disponibles.', ios: 'Pour installer : touchez Partager puis « Sur l’écran d’accueil ».' },
    ar: { install: 'تثبيت التطبيق', offline: 'أنت غير متصل: الصفحات المحفوظة والفهرس لا يزالان متاحين.', ios: 'للتثبيت: اضغط مشاركة ثم «إضافة إلى الشاشة الرئيسية».' }
  };
  function tx(k) { var l = text[lang()] || text.en; return l[k]; }

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (registration) { return registration.update(); }).catch(function () {}); });
  }

  /* Bandeau hors ligne */
  var banner;
  function showBanner() {
    if (!banner) {
      banner = document.createElement('div');
      banner.className = 'offline-banner'; banner.setAttribute('role', 'status'); banner.dataset.noTranslate = '';
      document.body.append(banner);
    }
    banner.textContent = tx('offline'); banner.hidden = false;
  }
  function update() { if (!navigator.onLine) showBanner(); else if (banner) banner.hidden = true; }
  window.addEventListener('online', update); window.addEventListener('offline', update);
  document.addEventListener('DOMContentLoaded', update);

  /* Bouton d'installation dans le pied de page */
  var deferred = null;
  var standalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
  function button() {
    if (standalone) return;
    var footer = document.querySelector('.site-footer');
    if (!footer || footer.querySelector('.install-button')) return;
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'install-button'; b.dataset.noTranslate = '';
    b.textContent = tx('install');
    b.addEventListener('click', function () {
      if (deferred) { deferred.prompt(); deferred = null; b.hidden = true; }
      else window.alert(tx('ios'));
    });
    footer.append(b);
    window.addEventListener('site-language-change', function () { b.textContent = tx('install'); });
  }
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; document.addEventListener('DOMContentLoaded', button); if (document.readyState !== 'loading') button(); });
  var ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (ios && !standalone) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', button); else button(); }
  window.addEventListener('appinstalled', function () { var b = document.querySelector('.install-button'); if (b) b.hidden = true; });
})();