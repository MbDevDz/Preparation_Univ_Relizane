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
  var types = { cours: 'Cours', td: 'TD', tp: 'TP', examen: 'Examen', correction: 'Correction', video: 'Vidéo' };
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
      var views = (r.opens || 0) + ' ' + T('ouvertures') + ' · ' + (r.downloads || 0) + ' ' + T('téléchargements');
      details.append(el('span', 'dashboard-resource-stats', views));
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
      var edit = el('button', 'admin-resource-edit', T('Modifier'));
      edit.type = 'button';
      edit.addEventListener('click', function () { openEdit(r); });
      actions.append(open, edit, del);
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
      renderTop(catalogue);
      renderList();
    }).catch(function (e) {
      setConnection(false);
      $('queue-list').replaceChildren(el('p', 'empty-queue', T('Impossible de charger le catalogue local.') + ' ' + e.message));
    });
  }

  /* ---------- Ajout (plusieurs fichiers pour un même module) ---------- */
  var categoryOfType = { cours: 'matieres', td: 'matieres', tp: 'matieres', examen: 'annales', correction: 'matieres', video: 'videos' };
  var selected = [];

  function guessType(name) {
    var n = name.toLowerCase();
    if (/\.mp4$/.test(n)) return 'video';
    if (/corrig|correction|solution|تصحيح|حل/.test(n)) return 'correction';
    if (/exam|rattrap|partiel|annale|امتحان/.test(n)) return 'examen';
    if (/(^|[^a-z])tp([^a-z]|$)/.test(n)) return 'tp';
    if (/(^|[^a-z])td([^a-z]|$)/.test(n)) return 'td';
    return 'cours';
  }
  function guessCategory(name, type) {
    if (type === 'correction') return /exam|rattrap|partiel|annale|امتحان/i.test(name) ? 'annales' : 'matieres';
    return categoryOfType[type] || 'matieres';
  }
  function setFormStatus(text, ok) {
    var s = $('form-status');
    s.textContent = text;
    s.dataset.state = ok ? 'success' : 'error';
  }
  function updateSubmit() {
    $('submit-resource').disabled = !(online && selected.length);
  }
  function option(value, label, current) {
    var o = document.createElement('option');
    o.value = value; o.textContent = T(label);
    if (value === current) o.selected = true;
    return o;
  }

  function renderRows() {
    var box = $('file-rows');
    box.replaceChildren();
    selected.forEach(function (row, index) {
      var line = el('div', 'file-row');
      line.append(el('strong', 'file-row-name', row.file.name));
      var title = document.createElement('input');
      title.type = 'text'; title.maxLength = 100; title.value = row.title; title.setAttribute('aria-label', T('Titre affiché'));
      title.addEventListener('input', function () { row.title = title.value; });
      var type = document.createElement('select');
      type.setAttribute('aria-label', T('Type de ressource'));
      Object.keys(types).forEach(function (k) { type.append(option(k, types[k], row.type)); });
      var category = document.createElement('select');
      category.setAttribute('aria-label', T('Rubrique'));
      Object.keys(categories).forEach(function (k) { category.append(option(k, categories[k], row.category)); });
      type.addEventListener('change', function () {
        row.type = type.value; row.category = guessCategory(row.file.name, row.type); category.value = row.category;
      });
      category.addEventListener('change', function () { row.category = category.value; });
      var remove = el('button', 'file-row-remove', '×');
      remove.type = 'button'; remove.setAttribute('aria-label', T('Retirer'));
      remove.addEventListener('click', function () { selected.splice(index, 1); renderRows(); updateSubmit(); });
      line.append(title, type, category, remove);
      box.append(line);
    });
  }

  function addFiles(list) {
    var rejected = [];
    Array.prototype.forEach.call(list, function (file) {
      if (!/\.(pdf|docx?|mp4)$/i.test(file.name)) { rejected.push(file.name); return; }
      if (selected.some(function (row) { return row.file.name === file.name; })) return;
      var type = guessType(file.name);
      selected.push({ file: file, title: file.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').slice(0, 100), type: type, category: guessCategory(file.name, type) });
    });
    renderRows(); updateSubmit();
    if (rejected.length) setFormStatus(T('Format non accepté. Choisissez un fichier PDF, DOC, DOCX ou MP4.') + ' (' + rejected.join(', ') + ')', false);
  }

  function bindForm() {
    var form = $('resource-form');
    $('resource-file').addEventListener('change', function () { addFiles(this.files); this.value = ''; });
    if (me && me.role === 'programme') $('review-hint').hidden = false;
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!selected.length) { setFormStatus(T('Choisissez un fichier avant de continuer.'), false); return; }
      var base = {
        module: $('resource-module').value.trim(), programme: $('resource-programme').value,
        semester: $('resource-semester').value, description: $('resource-description').value.trim()
      };
      var button = $('submit-resource');
      button.disabled = true;
      var queue = selected.slice(), failed = [], done = 0, pendingCount = 0, total = queue.length;
      function next() {
        var row = queue.shift();
        if (!row) return Promise.resolve();
        setFormStatus(T('Enregistrement du fichier…') + ' ' + (total - queue.length) + '/' + total, true);
        var params = new URLSearchParams(Object.assign({ title: row.title.trim() || row.file.name, category: row.category, type: row.type, filename: row.file.name }, base));
        return api('/api/resources?' + params.toString(), {
          method: 'POST', headers: { 'Content-Type': row.file.type || 'application/octet-stream' }, body: row.file
        }).then(function (data) {
          done += 1; if (data.pending) pendingCount += 1;
        }).catch(function (e) {
          failed.push({ row: row, message: e.message });
        }).then(next);
      }
      next().then(function () {
        selected = failed.map(function (f) { return f.row; });
        renderRows();
        if (!failed.length) {
          setFormStatus(pendingCount ? done + ' ' + T('fichier(s) envoyé(s) à l’administrateur principal pour validation.') : done + ' ' + T('fichier(s) enregistré(s).'), true);
          var keep = $('resource-programme').value;
          form.reset(); $('resource-programme').value = keep;
        } else {
          setFormStatus(done + '/' + total + ' — ' + failed.map(function (f) { return f.row.file.name + ' : ' + f.message; }).join(' · '), false);
        }
        document.dispatchEvent(new CustomEvent('workflow-refresh'));
        return loadCatalogue();
      }).then(updateSubmit);
    }, true);
  }

  /* ---------- Ressources les plus consultées ---------- */
  function renderTop(items) {
    var box = $('top-resources');
    box.replaceChildren();
    var ranked = items.map(function (r) { return { r: r, n: (r.opens || 0) + (r.downloads || 0) }; })
      .filter(function (x) { return x.n > 0; })
      .sort(function (a, b) { return b.n - a.n; }).slice(0, 5);
    if (!ranked.length) { box.append(el('p', 'empty-queue', T('Aucune consultation enregistrée pour le moment.'))); return; }
    var max = ranked[0].n;
    ranked.forEach(function (x) {
      var row = el('div', 'programme-stat');
      var track = el('span', 'programme-track');
      var bar = document.createElement('span');
      bar.style.width = Math.round((x.n / max) * 100) + '%';
      track.append(bar);
      row.append(el('span', '', x.r.title + (x.r.module ? ' — ' + x.r.module : '')), track, el('strong', '', String(x.n)));
      box.append(row);
    });
  }

  /* ---------- Modifier une ressource ---------- */
  var editing = null;
  function openEdit(r) {
    editing = r;
    var f = $('edit-form');
    f.title.value = r.title; f.module.value = r.module || ''; f.type.value = r.type || 'cours';
    f.semester.value = semesters[r.semester] ? r.semester : 'semestre-1'; f.programme.value = r.programme;
    f.programme.disabled = !!(me && me.role === 'programme');
    f.description.value = r.description || ''; f.file.value = '';
    f.file.accept = '.' + String(r.file).split('.').pop();
    $('edit-status').textContent = '';
    $('edit-dialog').showModal();
  }

  function bindEdit() {
    var dialog = $('edit-dialog');
    $('edit-cancel').addEventListener('click', function () { dialog.close(); });
    $('edit-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var f = event.target, status = $('edit-status'), save = $('edit-save');
      if (!editing) return;
      var body = { title: f.title.value.trim(), module: f.module.value.trim(), type: f.type.value, semester: f.semester.value, description: f.description.value.trim() };
      if (!f.programme.disabled) body.programme = f.programme.value;
      save.disabled = true;
      status.dataset.state = 'success'; status.textContent = T('Enregistrement du fichier…');
      var href = encodeURIComponent(editing.href);
      api('/api/resources?href=' + href, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        .then(function () {
          var file = f.file.files[0];
          if (!file) return null;
          return api('/api/resources/replace?href=' + href + '&filename=' + encodeURIComponent(file.name), {
            method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file
          });
        })
        .then(function () { dialog.close(); setFormStatus(T('Ressource modifiée.'), true); return loadCatalogue(); })
        .catch(function (e) { status.dataset.state = 'error'; status.textContent = e.message; })
        .then(function () { save.disabled = false; });
    });
  }

  /* ---------- Annonces ---------- */
  function loadAnnouncements() {
    return api('/api/announcements', { cache: 'no-store' }).then(function (data) {
      var list = $('announcement-list');
      list.replaceChildren();
      if (!data.items.length) { list.append(el('p', 'empty-queue', T('Aucune annonce publiée.'))); return; }
      data.items.forEach(function (a) {
        var row = el('article', 'announcement-item' + (a.level === 'important' ? ' is-important' : ''));
        var text = el('div', 'announcement-item-text');
        text.append(el('strong', '', a.fr || a.en || a.ar));
        var meta = [a.programme ? T(programmes[a.programme]) : T('Tous les parcours'), a.expiresAt ? T('Jusqu’au') + ' ' + a.expiresAt : T('Sans date de fin'), a.authorName].filter(Boolean).join(' · ');
        text.append(el('span', '', meta));
        var del = el('button', 'admin-resource-delete', T('Supprimer'));
        del.type = 'button';
        del.addEventListener('click', function () {
          if (!window.confirm(T('Cette action est définitive.'))) return;
          api('/api/announcements?id=' + encodeURIComponent(a.id), { method: 'DELETE' }).then(loadAnnouncements).catch(function (e) { window.alert(e.message); });
        });
        row.append(text, del);
        list.append(row);
      });
    });
  }

  function bindAnnouncements() {
    var select = $('announce-programme');
    if (me.role === 'principal') {
      select.append(new Option(T('Tous les parcours'), ''));
      Object.keys(programmes).forEach(function (k) { select.append(new Option(T(programmes[k]), k)); });
    } else {
      select.append(new Option(T(programmes[me.programme]), me.programme));
      select.disabled = true;
    }
    $('announcement-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var f = event.target, status = $('announcement-status');
      var payload = { fr: f.fr.value, en: f.en.value, ar: f.ar.value, programme: f.programme.value, level: f.level.value, expiresAt: f.expiresAt.value };
      status.dataset.state = 'success'; status.textContent = '…';
      api('/api/announcements', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
        .then(function () {
          f.fr.value = ''; f.en.value = ''; f.ar.value = ''; f.expiresAt.value = '';
          status.textContent = T('Annonce publiée. Publiez aussi assets/js/announcements.js sur l’hébergement.');
          return loadAnnouncements();
        }).catch(function (e) { status.dataset.state = 'error'; status.textContent = e.message; });
    });
    return loadAnnouncements();
  }

  /* ---------- Démarrage : la connexion passe avant tout ---------- */
  function start() {
    fetch('/api/session', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.text().then(function (t) { try { return t ? JSON.parse(t) : {}; } catch (e) { return {}; } }); })
      .then(function (s) {
        if (!s.authenticated) { window.location.replace(LOGIN); return; }
        me = s.admin;
        if (me.mustChangePassword) { window.location.replace('/profile.html?force=1'); return; }
        document.documentElement.classList.remove('auth-pending');
        ['admin-search', 'admin-category-filter', 'admin-type-filter', 'admin-program-filter', 'admin-semester-filter'].forEach(function (id) {
          $(id).addEventListener(id === 'admin-search' ? 'input' : 'change', renderList);
        });
        $('refresh-catalogue').addEventListener('click', function () {
          loadCatalogue().then(function () { setFormStatus(T('Catalogue actualisé.'), true); });
        });
        document.addEventListener('workflow-reload-catalogue', function () { loadCatalogue(); });
        bindForm();
        bindEdit();
        return loadCatalogue().then(bindAnnouncements);
      })
      .catch(function () { window.location.replace(LOGIN); });
  }

  bindLogout();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();