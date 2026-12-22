/* Organisation du tableau de bord : onglets, résumé « À traiter » et compteurs. */
(function () {
  'use strict';
  var KEY = 'relizane-admin-tab';
  var me = null, current = 'home';
  var counts = { pending: 0, rejected: 0, requests: 0, unread: 0 };

  function lang() { try { return localStorage.getItem('relizane-language') || 'en'; } catch (e) { return 'en'; } }
  function tr(fr, en, ar) { var l = lang(); return l === 'ar' ? ar : l === 'fr' ? fr : en; }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function get(path) {
    return fetch(path, { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }

  var tabs = function () {
    var list = [
      { id: 'home', label: tr('Accueil', 'Home', 'الرئيسية'), icon: '⌂' },
      { id: 'inbox', label: tr('À traiter', 'To do', 'للمعالجة'), icon: '✉', badge: function () { return (me.role === 'principal' ? counts.pending : counts.rejected) + counts.requests + counts.unread; } },
      { id: 'resources', label: tr('Ressources', 'Resources', 'الموارد'), icon: '▤' },
      { id: 'quizzes', label: tr('Quiz et examens IA', 'AI quizzes', 'اختبارات الذكاء الاصطناعي'), icon: '✦' },
      { id: 'calendar', label: tr('Calendrier et annonces', 'Calendar and announcements', 'الروزنامة والإعلانات'), icon: '▦' }
    ];
    if (me && me.role === 'principal') {
      list.push({ id: 'stats', label: tr('Statistiques', 'Statistics', 'الإحصائيات'), icon: '◔' });
      list.push({ id: 'access', label: tr('Accès et sécurité', 'Access and security', 'الصلاحيات والأمان'), icon: '⚿' });
    }
    return list;
  };

  function apply() {
    document.querySelectorAll('[data-tab]').forEach(function (node) {
      node.classList.toggle('tab-off', node.dataset.tab.split(' ').indexOf(current) < 0);
    });
    document.querySelectorAll('.dash-tab').forEach(function (b) {
      var active = b.dataset.id === current;
      b.setAttribute('aria-selected', String(active)); b.tabIndex = active ? 0 : -1;
    });
  }
  function select(id, scrollTo) {
    if (!tabs().some(function (t) { return t.id === id; })) id = 'home';
    current = id;
    try { localStorage.setItem(KEY, id); history.replaceState(null, '', '#tab=' + id); } catch (e) { /* ignore */ }
    apply();
    if (scrollTo) { var target = document.getElementById(scrollTo); if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    else window.scrollTo({ top: 0 });
  }

  function drawTabs() {
    var nav = document.getElementById('dash-tabs');
    nav.replaceChildren();
    tabs().forEach(function (t) {
      var b = el('button', 'dash-tab'); b.type = 'button'; b.dataset.id = t.id; b.setAttribute('role', 'tab');
      b.append(el('span', 'dash-tab-icon', t.icon), el('span', 'dash-tab-label', t.label));
      var n = t.badge ? t.badge() : 0;
      if (n) { var badge = el('span', 'tab-badge', String(n)); badge.setAttribute('aria-label', n + ' ' + tr('à traiter', 'to handle', 'للمعالجة')); b.append(badge); }
      b.addEventListener('click', function () { select(t.id); });
      b.addEventListener('keydown', function (e) {
        var list = tabs(), i = list.findIndex(function (x) { return x.id === current; });
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          var next = list[(i + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length];
          select(next.id); var nb = nav.querySelector('[data-id="' + next.id + '"]'); if (nb) nb.focus();
        }
      });
      nav.append(b);
    });
    apply();
  }

  function drawTodo() {
    var box = document.getElementById('home-todo');
    box.replaceChildren();
    var principal = me.role === 'principal';
    var cards = principal
      ? [[counts.pending, tr('Ressources à valider', 'Resources to review', 'موارد للمراجعة'), 'inbox'],
         [counts.requests, tr('Demandes des étudiants', 'Student requests', 'طلبات الطلبة'), 'inbox'],
         [counts.unread, tr('Messages non lus', 'Unread messages', 'رسائل غير مقروءة'), 'inbox']]
      : [[counts.pending, tr('Envois en attente de validation', 'Uploads waiting for review', 'ملفات في انتظار المراجعة'), 'inbox'],
         [counts.rejected, tr('Envois refusés', 'Rejected uploads', 'ملفات مرفوضة'), 'inbox'],
         [counts.requests, tr('Demandes des étudiants', 'Student requests', 'طلبات الطلبة'), 'inbox'],
         [counts.unread, tr('Messages non lus', 'Unread messages', 'رسائل غير مقروءة'), 'inbox']];
    var head = el('div', 'section-heading'); var left = el('div');
    left.append(el('p', 'eyebrow', tr('Aujourd’hui', 'Today', 'اليوم')), el('h2', '', tr('À traiter', 'To do', 'للمعالجة')));
    head.append(left); box.append(head);
    var grid = el('div', 'todo-grid');
    cards.forEach(function (c) {
      var a = el('button', 'todo-card' + (c[0] ? ' has-items' : '')); a.type = 'button';
      a.append(el('strong', '', String(c[0])), el('span', '', c[1]));
      a.addEventListener('click', function () { select(c[2]); });
      grid.append(a);
    });
    box.append(grid);
    var quick = el('div', 'quick-actions');
    [[tr('Ajouter une ressource', 'Add a resource', 'إضافة مورد'), 'resources', 'add-resource'], [tr('Ajouter une date d’examen', 'Add an exam date', 'إضافة موعد امتحان'), 'calendar', null], [tr('Publier une annonce', 'Publish an announcement', 'نشر إعلان'), 'calendar', 'announcements-admin']]
      .forEach(function (q) { var b = el('button', 'workflow-button', q[0]); b.type = 'button'; b.addEventListener('click', function () { select(q[1], q[2]); }); quick.append(b); });
    box.append(quick);
  }

  function refresh() {
    return Promise.all([get('/api/pending'), get('/api/requests'), get('/api/messages')]).then(function (r) {
      var pending = (r[0] && r[0].items) || [];
      counts.pending = pending.filter(function (i) { return i.status === 'pending'; }).length;
      counts.rejected = pending.filter(function (i) { return i.status === 'rejected'; }).length;
      counts.requests = ((r[1] && r[1].items) || []).filter(function (i) { return i.status === 'open'; }).length;
      counts.unread = (r[2] && r[2].unread) || 0;
      drawTabs(); drawTodo();
    });
  }

  function start() {
    var nav = document.getElementById('dash-tabs');
    if (!nav) return;
    fetch('/api/session', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (s) {
      if (!s.authenticated || s.admin.mustChangePassword) return;
      me = s.admin;
      var wanted = (location.hash.match(/tab=([a-z]+)/) || [])[1];
      try { wanted = wanted || localStorage.getItem(KEY); } catch (e) { /* ignore */ }
      current = wanted || 'home';
      if (!tabs().some(function (t) { return t.id === current; })) current = 'home';
      drawTabs(); drawTodo(); apply();
      refresh();
      document.querySelectorAll('a[href="#add-resource"]').forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); select('resources', 'add-resource'); }); });
      document.addEventListener('workflow-refresh', refresh);
      document.addEventListener('workflow-reload-catalogue', function () { setTimeout(refresh, 500); });
      window.addEventListener('dash-counts', function () { setTimeout(refresh, 300); });
      window.addEventListener('site-language-change', function () { drawTabs(); drawTodo(); });
      window.setInterval(refresh, 45000);
      // les panneaux sont ajoutés après coup : réappliquer l'onglet actif
      new MutationObserver(function () { apply(); }).observe(document.getElementById('contenu'), { childList: true, subtree: true });
    }).catch(function () { /* ignore */ });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();