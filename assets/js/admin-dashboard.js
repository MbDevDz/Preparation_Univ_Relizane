/* Tableau de bord administrateur : accès protégé, statistiques, catalogue,
   ajout / suppression de ressources et déconnexion.
   Remplace l'ancien assets/js/admin.js. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var T = function (v) { return window.t ? window.t(v) : v; };
  var LOGIN = '/admin-login.html';

  var programmes = {
    'licence-1': 'L1 · Tronc commun Mathématiques + Informatique', 'licence-2': 'L2 · Systèmes informatiques',
    'licence-3': 'L3 · Systèmes informatiques', 'master-1-ia': 'M1 · Intelligence artificielle', 'master-2-ia': 'M2 · Intelligence artificielle'
  };
  var semesters = { 'semestre-1': 'Semestre 1', 'semestre-2': 'Semestre 2' };
  var types = { cours: 'Cours', td: 'TD', tp: 'TP', examen: 'Examen', video: 'Vidéo' };
  var categories = { matieres: 'Matières', annales: 'Annales', videos: 'Vidéos' };

  var catalogue = [];
  var me = null;
  var online = false;

  function api(path, init) {
    init = init || {};
    init.credentials = 'same-origin';
    return fetch(path, init).then(function (r) {
      return r.text().then(function (text) {
        var data = {};
        try { data = text ? JSON.parse(text) : {}; } catch (e) { data = {}; }
        if (!text && r.ok) throw new Error('Serveur d’administration introuvable. Lancez « node admin-server.js » puis ouvrez http://127.0.0.1:4173/admin-login.html');
        if (r.status === 401) { window.location.replace(LOGIN); throw new Error(data.error || 'Session expirée'); }
        if (!r.ok) throw new Error(data.error || 'Erreur ' + r.status);
        return data;
      });
    });
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  /* ---------- Déconnexion ---------- */
  function bindLogout() {
    var button = $('admin-logout');
    if (!button) return;
    button.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      button.disabled = true;
      fetch('/api/logout', { method: 'POST', credentials: 'same-origin' })
        .catch(function () {})
        .then(function () { window.location.replace(LOGIN); });
    }, true);
  }

  /* ---------- Statistiques ---------- */
  function renderStats(items) {
    $('stat-total').textContent = items.length;
    ['matieres', 'annales', 'videos'].forEach(function (c) {
      $('stat-' + c).textContent = items.filter(function (r) { return r.category === c; }).length;
    });
    $('semester-1-count').textContent = items.filter(function (r) { return r.semester === 'semestre-1'; }).length;
    $('semester-2-count').textContent = items.filter(function (r) { return r.semester === 'semestre-2'; }).length;
    $('semester-unspecified-count').textContent = items.filter(function (r) { return !semesters[r.semester]; }).length;

    var shown = me && me.role === 'programme' ? [me.programme] : Object.keys(programmes);
    var max = Math.max.apply(null, [1].concat(shown.map(function (k) {
      return items.filter(function (r) { return r.programme === k; }).length;
    })));
    var box = $('programme-stats');
    box.replaceChildren();
    shown.forEach(function (key) {
      var count = items.filter(function (r) { return r.programme === key; }).length;
      var row = el('div', 'programme-stat');
      var track = el('span', 'programme-track');
      var bar = document.createElement('span');
      bar.style.width = Math.round((count / max) * 100) + '%';
      track.append(bar);
      row.append(el('span', '', T(programmes[key])), track, el('strong', '', String(count)));
      box.append(row);
    });
  }

  /* ---------- Liste ---------- */
  function filtered() {
    var q = $('admin-search').value.trim().toLowerCase();
    var cat = $('admin-category-filter').value, type = $('admin-type-filter').value;
    var prog = $('admin-program-filter').value, sem = $('admin-semester-filter').value;
    return catalogue.filter(function (r) {
      if (cat && r.category !== cat) return false;
      if (type && r.type !== type) return false;
      if (prog && r.programme !== prog) return false;
      if (sem === 'non-precise' ? semesters[r.semester] : (sem && r.semester !== sem)) return false;
      return !q || [r.title, r.module, r.description, r.file].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }

  function renderList() {
    var items = filtered();
    var list = $('queue-list');
    $('queue-count').textContent = catalogue.length;
    $('filtered-count').textContent = items.length + ' ' + T(items.length === 1 ? 'ressource' : 'ressources');
    list.replaceChildren();
    if (!items.length) {
      list.append(el('p', 'empty-queue', T(catalogue.length ? 'Aucune ressource ne correspond à ces filtres.' : 'Aucune ressource enregistrée pour le moment.')));
      return;
    }
    items.forEach(function (r) {
      var row = el('article', 'dashboard-resource');
      var details = el('div', 'dashboard-resource-details');
      var heading = el('div', 'dashboard-resource-heading');
      heading.append(el('strong', '', r.title), el('span', 'file-type', T(types[r.type] || 'Ressource')));
      details.append(heading, el('span', 'dashboard-resource-module', T('Module') + ' : ' + (r.module || T('Module non précisé'))));
      details.append(el('span', 'dashboard-resource-meta', [T(categories[r.category] || ''), T(programmes[r.programme] || 'Parcours non précisé'), T(semesters[r.semester] || 'Semestre non précisé')].join(' · ')));
      details.append(el('code', '', r.href));
      if (r.description) details.append(el('p', 'dashboard-resource-description', r.description));

      var actions = el('div', 'dashboard-resource-actions');
      var open = el('a', 'admin-resource-open', T('Ouvrir ↗'));
      open.href = '/' + r.href; open.target = '_blank'; open.rel = 'noopener';
      var del = el('button', 'admin-resource-delete', T('Supprimer'));
      del.type = 'button';
      del.addEventListener('click', function () {
        if (!window.confirm(r.title + '\n' + T('Cette action est définitive.'))) return;
        del.disabled = true;
        api('/api/resources?href=' + encodeURIComponent(r.href), { method: 'DELETE' })
          .then(function () { setFormStatus(T('Ressource supprimée :') + ' ' + r.title, true); return loadCatalogue(); })
          .catch(function (e) { window.alert(e.message); del.disabled = false; });
      });
      actions.append(open, del);
      row.append(details, actions);
      list.append(row);
    });
  }

  function setConnection(isOnline) {
    online = isOnline;
    var box = $('connection-state');
    box.textContent = T(isOnline ? 'Serveur local connecté' : 'Lancez le serveur local pour activer les ajouts.');
    box.classList.toggle('is-online', isOnline);
    box.classList.toggle('is-offline', !isOnline);
    updateSubmit();
  }

  function loadCatalogue() {
    return api('/api/catalogue', { cache: 'no-store' }).then(function (data) {
      if (!Array.isArray(data)) throw new Error(T('Le catalogue reçu est invalide.'));
      catalogue = data;
      setConnection(true);
      renderStats(catalogue);
      renderList();
    }).catch(function (e) {
      setConnection(false);
      $('queue-list').replaceChildren(el('p', 'empty-queue', T('Impossible de charger le catalogue local.') + ' ' + e.message));
    });
  }

  /* ---------- Ajout ---------- */
  function setFormStatus(text, ok) {
    var s = $('form-status');
    s.textContent = text;
    s.dataset.state = ok ? 'success' : 'error';
  }

  function updateSubmit() {
    var file = $('resource-file');
    $('submit-resource').disabled = !(online && file && file.files && file.files.length);
  }

  function bindForm() {
    var form = $('resource-form');
    $('resource-file').addEventListener('change', updateSubmit);
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      var file = $('resource-file').files[0];
      if (!file) { setFormStatus(T('Choisissez un fichier avant de continuer.'), false); return; }
      if (!/\.(pdf|docx?|mp4)$/i.test(file.name)) { setFormStatus(T('Format non accepté. Choisissez un fichier PDF, DOC, DOCX ou MP4.'), false); return; }
      var params = new URLSearchParams({
        title: $('resource-title').value.trim(), module: $('resource-module').value.trim(),
        category: $('resource-category').value, type: $('resource-type').value,
        programme: $('resource-programme').value, semester: $('resource-semester').value,
        description: $('resource-description').value.trim(), filename: file.name
      });
      var button = $('submit-resource');
      button.disabled = true;
      setFormStatus(T('Enregistrement du fichier…'), true);
      api('/api/resources?' + params.toString(), {
        method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file
      }).then(function (data) {
        setFormStatus(T('Ressource enregistrée dans') + ' ' + data.resource.href, true);
        var keepProgramme = $('resource-programme').value;
        form.reset();
        $('resource-programme').value = keepProgramme;
        return loadCatalogue();
      }).catch(function (e) {
        setFormStatus(e.message, false);
      }).then(updateSubmit);
    }, true);
  }

  /* ---------- Démarrage : la connexion passe avant tout ---------- */
  function start() {
    fetch('/api/session', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.text().then(function (t) { try { return t ? JSON.parse(t) : {}; } catch (e) { return {}; } }); })
      .then(function (s) {
        if (!s.authenticated) { window.location.replace(LOGIN); return; }
        me = s.admin;
        document.documentElement.classList.remove('auth-pending');
        ['admin-search', 'admin-category-filter', 'admin-type-filter', 'admin-program-filter', 'admin-semester-filter'].forEach(function (id) {
          $(id).addEventListener(id === 'admin-search' ? 'input' : 'change', renderList);
        });
        $('refresh-catalogue').addEventListener('click', function () {
          loadCatalogue().then(function () { setFormStatus(T('Catalogue actualisé.'), true); });
        });
        bindForm();
        return loadCatalogue();
      })
      .catch(function () { window.location.replace(LOGIN); });
  }

  bindLogout();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();