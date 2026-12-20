/* Page « Modules » : regroupe cours, TD, TP, examens et vidéos par module. */
(function () {
  'use strict';
  var list = document.getElementById('module-list');
  if (!list) return;
  var T = function (v) { return window.t ? window.t(v) : v; };
  var resources = Array.isArray(window.CATALOGUE) ? window.CATALOGUE : [];
  var programmes = {
    'licence-1': 'L1 · Tronc commun Mathématiques + Informatique', 'licence-2': 'L2 · Systèmes informatiques',
    'licence-3': 'L3 · Systèmes informatiques', 'master-1-ia': 'M1 · Intelligence artificielle', 'master-2-ia': 'M2 · Intelligence artificielle'
  };
  var semesters = { 'semestre-1': 'Semestre 1', 'semestre-2': 'Semestre 2' };
  var typeOrder = ['cours', 'td', 'tp', 'examen', 'correction', 'video'];
  var typeLabels = { cours: 'Cours', td: 'TD', tp: 'TP', examen: 'Examen', correction: 'Correction', video: 'Vidéo' };

  function typeOf(r) {
    return typeLabels[r.type] ? r.type : (r.category === 'annales' ? 'examen' : r.category === 'videos' ? 'video' : 'cours');
  }
  function ext(name) { return String(name || '').split('.').pop().toLowerCase(); }

  var search = document.getElementById('module-search');
  var program = document.getElementById('module-program');
  var semester = document.getElementById('module-semester');
  var count = document.getElementById('module-count');

  var params = new URLSearchParams(window.location.search);
  if (programmes[params.get('programme')]) program.value = params.get('programme');

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function resourceLink(r) {
    var a = el('a', 'module-item', '');
    a.href = r.href;
    var e = ext(r.file);
    if (e === 'pdf') { a.target = '_blank'; a.rel = 'noopener'; if (window.Learning) a.href = window.Learning.viewerUrl(r.href); } else { a.setAttribute('download', ''); }
    a.append(el('span', 'module-item-title', r.title), el('span', 'file-type', e === 'doc' || e === 'docx' ? 'WORD' : e.toUpperCase()));
    a.addEventListener('click', function () { if (window.trackResource) window.trackResource(r.href, e === 'pdf' ? 'open' : 'download'); });
    var row = el('div', 'module-row');
    row.append(a);
    if (window.Learning) {
      var d = el('button', 'done-button' + (window.Learning.isDone(r.href) ? ' is-active' : ''), '✓');
      d.type = 'button';
      d.title = window.Learning.tr('Marquer comme terminé', 'Mark as done', 'تعليم كمنتهٍ');
      d.setAttribute('aria-pressed', String(window.Learning.isDone(r.href)));
      d.addEventListener('click', function () { window.Learning.toggleDone(r.href); });
      row.append(d);
    }
    return row;
  }

  function render() {
    var q = search.value.trim().toLowerCase();
    var groups = {};
    resources.forEach(function (r) {
      if (program.value && r.programme !== program.value) return;
      if (semester.value && r.semester !== semester.value) return;
      var name = (r.module || '').trim() || T('Module non précisé');
      if (q && (name + ' ' + r.title).toLowerCase().indexOf(q) < 0) return;
      var key = [r.programme, r.semester || '', name].join('|');
      (groups[key] = groups[key] || { programme: r.programme, semester: r.semester, name: name, items: [] }).items.push(r);
    });
    var modules = Object.keys(groups).map(function (k) { return groups[k]; });
    modules.sort(function (a, b) {
      return Object.keys(programmes).indexOf(a.programme) - Object.keys(programmes).indexOf(b.programme) ||
        String(a.semester).localeCompare(String(b.semester)) || a.name.localeCompare(b.name, document.documentElement.lang);
    });
    list.replaceChildren();
    count.textContent = modules.length + ' ' + T(modules.length === 1 ? 'module' : 'modules');
    if (!modules.length) {
      var empty = el('div', 'empty-state');
      empty.append(el('h3', '', T('Aucun module trouvé.')), el('p', '', T('Les nouvelles ressources apparaîtront ici dès leur publication.')));
      list.append(empty);
      return;
    }
    modules.forEach(function (m) {
      var card = el('article', 'module-card');
      var head = el('header', 'module-head');
      head.append(el('h3', '', m.name), el('p', '', [T(programmes[m.programme] || 'Parcours non précisé'), T(semesters[m.semester] || 'Semestre non précisé')].join(' · ')));
      var L = window.Learning;
      if (L) {
        var key = L.moduleKey({ programme: m.programme, module: m.name });
        var doneCount = m.items.filter(function (r) { return L.isDone(r.href); }).length;
        var prog = el('div', 'module-progress');
        var track = el('span', 'module-progress-track'), bar = document.createElement('span');
        bar.style.width = Math.round((doneCount / m.items.length) * 100) + '%';
        track.append(bar);
        prog.append(track, el('span', '', doneCount + '/' + m.items.length + ' ' + L.tr('terminé(s)', 'done', 'منتهٍ')));
        head.append(prog);
        var follow = el('button', 'follow-button' + (L.isFollowed(key) ? ' is-active' : ''), L.isFollowed(key) ? L.tr('✓ Module suivi', '✓ Following', '✓ تتابع المقياس') : L.tr('+ Suivre ce module', '+ Follow this module', '+ تابع المقياس'));
        follow.type = 'button'; follow.setAttribute('aria-pressed', String(L.isFollowed(key)));
        follow.addEventListener('click', function () { L.toggleFollow(key); });
        head.append(follow);
        var fresh = L.newCount(key);
        if (fresh) {
          var chip = el('button', 'follow-new', fresh + ' ' + L.tr('nouveau(x)', 'new', 'جديد'));
          chip.type = 'button'; chip.title = L.tr('Marquer comme vu', 'Mark as seen', 'تعليم كمشاهَد');
          chip.addEventListener('click', function () { L.markSeen(key); });
          head.append(chip);
        }
      }
      card.append(head);
      typeOrder.forEach(function (t) {
        var items = m.items.filter(function (r) { return typeOf(r) === t; });
        if (!items.length) return;
        var section = el('div', 'module-type');
        section.append(el('h4', '', T(typeLabels[t])));
        items.forEach(function (r) { section.append(resourceLink(r)); });
        card.append(section);
      });
      list.append(card);
    });
  }

  [search].forEach(function (n) { n.addEventListener('input', render); });
  [program, semester].forEach(function (n) { n.addEventListener('change', render); });
  window.addEventListener('site-language-change', render);
  window.addEventListener('learning-change', render);
  window.addEventListener('catalogue-updated', function () { resources = Array.isArray(window.CATALOGUE) ? window.CATALOGUE : []; render(); });
  render();
})();