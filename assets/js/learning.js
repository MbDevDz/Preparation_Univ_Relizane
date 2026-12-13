/* Suivi personnel de l'étudiant (enregistré dans son navigateur) :
   ressources terminées, modules suivis, nouveautés depuis la dernière visite. */
(function () {
  'use strict';
  var DONE = 'relizane-done', FOLLOW = 'relizane-follow';
  function read(key, fallback) { try { var v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; } }
  function write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* stockage indisponible */ } }
  var done = new Set(read(DONE, []));
  var follow = read(FOLLOW, {});
  if (Array.isArray(follow) || typeof follow !== 'object') follow = {};
  function emit() { window.dispatchEvent(new CustomEvent('learning-change')); }

  function lang() { try { return localStorage.getItem('relizane-language') || 'en'; } catch (e) { return 'en'; } }
  function tr(fr, en, ar) { var l = lang(); return l === 'ar' ? ar : l === 'fr' ? fr : en; }

  function moduleKey(r) { return [r.programme, String(r.module || '').trim().toLowerCase()].join('|'); }
  function resources() { return Array.isArray(window.CATALOGUE) ? window.CATALOGUE : []; }

  var api = {
    tr: tr,
    moduleKey: moduleKey,
    viewerUrl: function (href) { return 'viewer.html?file=' + encodeURIComponent(href); },
    isDone: function (href) { return done.has(href); },
    toggleDone: function (href) {
      if (done.has(href)) done.delete(href); else done.add(href);
      write(DONE, Array.from(done)); emit();
      return done.has(href);
    },
    isFollowed: function (key) { return Object.prototype.hasOwnProperty.call(follow, key); },
    toggleFollow: function (key) {
      if (api.isFollowed(key)) delete follow[key]; else follow[key] = new Date().toISOString();
      write(FOLLOW, follow); emit();
      return api.isFollowed(key);
    },
    markSeen: function (key) { if (api.isFollowed(key)) { follow[key] = new Date().toISOString(); write(FOLLOW, follow); emit(); } },
    newCount: function (key) {
      if (!api.isFollowed(key)) return 0;
      var since = follow[key];
      return resources().filter(function (r) { return moduleKey(r) === key && r.addedAt && r.addedAt > since; }).length;
    },
    totalNew: function () { return Object.keys(follow).reduce(function (sum, key) { return sum + api.newCount(key); }, 0); }
  };
  window.Learning = api;

  function markNav() {
    var total = api.totalNew();
    document.querySelectorAll('.main-nav a[href="modules.html"]').forEach(function (link) {
      var dot = link.querySelector('.nav-dot');
      if (!total) { if (dot) dot.remove(); return; }
      if (!dot) { dot = document.createElement('span'); dot.className = 'nav-dot'; dot.dataset.noTranslate = ''; link.append(dot); }
      dot.textContent = String(total);
      dot.setAttribute('aria-label', tr(total + ' nouveauté(s) dans vos modules suivis', total + ' new item(s) in followed modules', total + ' جديد في المقاييس المتابعة'));
    });
  }
  window.addEventListener('learning-change', markNav);
  window.addEventListener('storage', function () { done = new Set(read(DONE, [])); follow = read(FOLLOW, {}); markNav(); });
  document.addEventListener('DOMContentLoaded', markNav);
})();