/* Outils d'administration : calendrier des examens, messages, modules incomplets,
   import ZIP, statistiques détaillées (principal) et sauvegardes (principal). */
(function () {
  'use strict';
  var me = null, state = { exams: [], messages: { items: [], recipients: [], unread: 0 }, catalogue: [], overview: null, backups: [] };
  var programmes = {
    'licence-1': 'L1 · Tronc commun Mathématiques + Informatique', 'licence-2': 'L2 · Systèmes informatiques', 'licence-3': 'L3 · Systèmes informatiques',
    'master-1-ia': 'M1 · Intelligence artificielle', 'master-2-ia': 'M2 · Intelligence artificielle'
  };
  var short = { 'licence-1': 'L1', 'licence-2': 'L2', 'licence-3': 'L3', 'master-1-ia': 'M1', 'master-2-ia': 'M2' };

  function lang() { try { return localStorage.getItem('relizane-language') || 'en'; } catch (e) { return 'en'; } }
  function tr(fr, en, ar) { var l = lang(); return l === 'ar' ? ar : l === 'fr' ? fr : en; }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function when(iso) { try { return new Date(iso).toLocaleString(lang() === 'ar' ? 'ar-DZ' : lang() === 'fr' ? 'fr-FR' : 'en-GB'); } catch (e) { return iso; } }
  function kb(n) { return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  function api(path, method, body, raw) {
    var init = { method: method || 'GET', credentials: 'same-origin', headers: {} };
    if (raw) { init.body = raw.file; init.headers['Content-Type'] = raw.type; }
    else if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
    return fetch(path, init).then(function (r) {
      return r.text().then(function (text) {
        var data = {};
        try { data = text ? JSON.parse(text) : {}; } catch (e) { data = {}; }
        if (!r.ok) throw new Error(data.error || 'Erreur ' + r.status);
        return data;
      });
    });
  }
  function button(label, cls, handler) {
    var b = el('button', 'workflow-button ' + (cls || ''), label); b.type = 'button';
    b.addEventListener('click', function () { b.disabled = true; Promise.resolve(handler(b)).catch(function (e) { window.alert(e.message); }).then(function () { b.disabled = false; }); });
    return b;
  }
  function field(label, input) { var l = el('label', 'tool-field'); l.append(el('span', '', label), input); return l; }
  function input(type, attrs) { var i = document.createElement('input'); i.type = type; Object.keys(attrs || {}).forEach(function (k) { i.setAttribute(k, attrs[k]); }); return i; }
  function select(options, value) {
    var s = document.createElement('select');
    options.forEach(function (o) { var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; s.append(op); });
    if (value) s.value = value; return s;
  }
  function panel(eyebrow, title, count) {
    var root = el('section', 'principal-panel tool-panel');
    var head = el('div', 'section-heading'), left = el('div');
    left.append(el('p', 'eyebrow', eyebrow), el('h3', '', title)); head.append(left);
    var badge = null;
    if (count !== undefined) { badge = el('span', 'queue-count', String(count)); head.append(badge); }
    var body = el('div', 'tool-body'); root.append(head, body);
    return { root: root, body: body, badge: badge };
  }
  function status() { var p = el('p', 'form-status'); p.setAttribute('role', 'status'); return p; }
  function say(node, text, ok) { node.textContent = text; node.dataset.state = ok ? 'success' : 'error'; }

  /* ---------- Examens ---------- */
  var examKinds = function () { return [['examen', tr('Examen', 'Exam', 'امتحان')], ['rattrapage', tr('Rattrapage', 'Make-up exam', 'استدراك')], ['controle', tr('Contrôle continu', 'Continuous assessment', 'مراقبة مستمرة')], ['tp', tr('Examen de TP', 'Lab exam', 'امتحان أعمال تطبيقية')]]; };
  function examsPanel() {
    var p = panel(tr('Étudiants', 'Students', 'الطلبة'), tr('Calendrier des examens', 'Exam calendar', 'روزنامة الامتحانات'), state.exams.length);
    var form = el('form', 'tool-form');
    var prog = select(Object.keys(programmes).map(function (k) { return [k, programmes[k]]; }));
    if (me.role === 'programme') { prog.value = me.programme; prog.disabled = true; }
    var mod = input('text', { maxlength: 100, required: '' }), kind = select(examKinds());
    var date = input('date', { required: '' }), time = input('time'), room = input('text', { maxlength: 40 }), note = input('text', { maxlength: 200 });
    var msg = status();
    var row = el('div', 'tool-row'); row.append(field(tr('Date', 'Date', 'التاريخ'), date), field(tr('Heure', 'Time', 'الساعة'), time));
    var row2 = el('div', 'tool-row'); row2.append(field(tr('Type', 'Type', 'النوع'), kind), field(tr('Salle', 'Room', 'القاعة'), room));
    var submit = el('button', 'button button-dark', tr('Ajouter la date', 'Add the date', 'إضافة الموعد')); submit.type = 'submit';
    form.append(field(tr('Parcours', 'Programme', 'التخصص'), prog), field(tr('Module', 'Module', 'المقياس'), mod), row2, row, field(tr('Remarque (facultatif)', 'Note (optional)', 'ملاحظة (اختياري)'), note), submit, msg);
    form.addEventListener('submit', function (e) {
      e.preventDefault(); submit.disabled = true;
      api('/api/exams', 'POST', { programme: prog.value, module: mod.value.trim(), kind: kind.value, date: date.value, time: time.value, room: room.value, note: note.value })
        .then(function () { mod.value = ''; note.value = ''; say(msg, tr('Date publiée.', 'Date published.', 'تم نشر الموعد.'), true); return load(); })
        .catch(function (err) { say(msg, err.message, false); }).then(function () { submit.disabled = false; });
    });
    var list = el('div', 'workflow-list');
    var today = new Date().toISOString().slice(0, 10);
    if (!state.exams.length) list.append(el('p', 'empty-queue', tr('Aucune date programmée.', 'No date scheduled.', 'لا توجد مواعيد.')));
    state.exams.forEach(function (x) {
      var item = el('article', 'workflow-item' + (x.date < today ? ' is-done' : ''));
      var head = el('div', 'workflow-item-head'); head.append(el('strong', '', x.module), el('span', 'file-type', x.date + (x.time ? ' ' + x.time : '')));
      item.append(head, el('p', 'workflow-meta', [(examKinds().find(function (k) { return k[0] === x.kind; }) || [])[1], short[x.programme], x.room, x.note].filter(Boolean).join(' · ')));
      var actions = el('div', 'workflow-actions'); actions.append(button(tr('Supprimer', 'Delete', 'حذف'), 'is-reject', function () { return api('/api/exams?id=' + x.id, 'DELETE').then(load); }));
      item.append(actions); list.append(item);
    });
    p.body.append(form, list); return p.root;
  }

  /* ---------- Messages ---------- */
  function messagesPanel() {
    var m = state.messages;
    var p = panel(tr('Équipe', 'Team', 'الفريق'), tr('Messages', 'Messages', 'الرسائل'), m.unread);
    var form = el('form', 'tool-form');
    var options = me.role === 'principal'
      ? [['all', tr('Tous les administrateurs', 'All administrators', 'كل المشرفين')]].concat(m.recipients.map(function (r) { return [r.id, (r.programme ? short[r.programme] + ' · ' : '') + r.name]; }))
      : [['principal', tr('Administrateur principal', 'Principal administrator', 'المشرف الرئيسي')]];
    var to = select(options); if (me.role !== 'principal') to.disabled = true;
    var text = document.createElement('textarea'); text.rows = 2; text.maxLength = 500; text.required = true;
    var msg = status(); var send = el('button', 'button button-dark', tr('Envoyer', 'Send', 'إرسال')); send.type = 'submit';
    form.append(field(tr('Destinataire', 'To', 'إلى'), to), field(tr('Message', 'Message', 'الرسالة'), text), send, msg);
    form.addEventListener('submit', function (e) {
      e.preventDefault(); send.disabled = true;
      api('/api/messages', 'POST', { to: to.value, text: text.value.trim() })
        .then(function () { text.value = ''; say(msg, tr('Message envoyé.', 'Message sent.', 'تم إرسال الرسالة.'), true); return load(); })
        .catch(function (err) { say(msg, err.message, false); }).then(function () { send.disabled = false; });
    });
    var list = el('div', 'workflow-list');
    if (!m.items.length) list.append(el('p', 'empty-queue', tr('Aucun message.', 'No messages.', 'لا توجد رسائل.')));
    m.items.forEach(function (x) {
      var item = el('article', 'workflow-item' + (x.unread ? '' : ' is-done'));
      var head = el('div', 'workflow-item-head'); head.append(el('strong', '', x.fromName + ' → ' + x.toName));
      item.append(head, el('p', 'workflow-message', x.text), el('p', 'workflow-meta', when(x.createdAt)));
      var actions = el('div', 'workflow-actions');
      if (x.unread) actions.append(button(tr('Marquer comme lu', 'Mark as read', 'تعليم كمقروء'), 'is-approve', function () { return api('/api/messages/' + x.id + '/read', 'POST', {}).then(load); }));
      actions.append(button(tr('Supprimer', 'Delete', 'حذف'), 'is-reject', function () { return api('/api/messages/' + x.id, 'DELETE').then(load); }));
      item.append(actions); list.append(item);
    });
    p.body.append(form, list); return p.root;
  }

  /* ---------- Modules incomplets ---------- */
  var wanted = ['cours', 'td', 'tp', 'correction', 'examen'];
  var typeName = function (t) { return { cours: tr('Cours', 'Course', 'درس'), td: 'TD', tp: 'TP', correction: tr('Correction', 'Solution', 'تصحيح'), examen: tr('Examen', 'Exam', 'امتحان') }[t]; };
  function dismissed() { try { return JSON.parse(localStorage.getItem('relizane-dismissed-missing:' + me.id) || '{}'); } catch (e) { return {}; } }
  function saveDismissed(v) { try { localStorage.setItem('relizane-dismissed-missing:' + me.id, JSON.stringify(v)); } catch (e) { /* ignore */ } }
  function incomplete() {
    var groups = {}, skip = dismissed();
    state.catalogue.forEach(function (r) {
      var name = (r.module || '').trim() || '—';
      var key = [r.programme, r.semester, name].join('|');
      var g = groups[key] = groups[key] || { key: key, programme: r.programme, semester: r.semester, name: name, types: {} };
      g.types[r.type || (r.category === 'annales' ? 'examen' : 'cours')] = true;
    });
    return Object.keys(groups).map(function (k) {
      var g = groups[k];
      g.missing = wanted.filter(function (t) { return !g.types[t] && !skip[g.key + '|' + t]; });
      return g;
    }).filter(function (g) { return g.missing.length; }).sort(function (a, b) { return b.missing.length - a.missing.length; });
  }
  function incompletePanel() {
    var list = incomplete();
    var p = panel(tr('Qualité', 'Quality', 'الجودة'), tr('Modules incomplets', 'Incomplete modules', 'مقاييس ناقصة'), list.length);
    p.body.append(el('p', 'field-hint', tr('Touchez un type manquant pour dire « pas nécessaire ».', 'Tap a missing type to say “not needed”.', 'اضغط على النوع الناقص للإشارة إلى أنه غير ضروري.')));
    var box = el('div', 'workflow-list');
    if (!list.length) box.append(el('p', 'empty-queue', tr('Tous vos modules sont complets.', 'All your modules are complete.', 'كل مقاييسك مكتملة.')));
    list.slice(0, 40).forEach(function (g) {
      var item = el('article', 'workflow-item');
      var head = el('div', 'workflow-item-head'); head.append(el('strong', '', g.name), el('span', 'file-type', short[g.programme] + ' · S' + String(g.semester).slice(-1)));
      var chips = el('div', 'workflow-actions');
      chips.append(el('span', 'workflow-meta', tr('Manque :', 'Missing:', 'ينقص:')));
      g.missing.forEach(function (t) {
        chips.append(button(typeName(t) + ' ×', '', function () { var d = dismissed(); d[g.key + '|' + t] = true; saveDismissed(d); render(); return Promise.resolve(); }));
      });
      item.append(head, chips); box.append(item);
    });
    p.body.append(box); return p.root;
  }

  /* ---------- Import ZIP ---------- */
  var importNode = null;
  function importPanel() {
    if (importNode) return importNode;
    var p = panel(tr('Gain de temps', 'Time saver', 'توفير الوقت'), tr('Importer une archive ZIP', 'Import a ZIP archive', 'استيراد أرشيف ZIP'));
    p.body.append(el('p', 'field-hint', tr('Nommez les fichiers : L2_S1_Module_TD1.pdf (niveau, semestre, module, type + numéro). Types : Cours, TD, TP, Examen, Corrige, Video.', 'Name files like L2_S1_Module_TD1.pdf (level, semester, module, type + number). Types: Cours, TD, TP, Examen, Corrige, Video.', 'سمِّ الملفات هكذا: L2_S1_Module_TD1.pdf (المستوى، السداسي، المقياس، النوع + الرقم). الأنواع: Cours, TD, TP, Examen, Corrige, Video.')));
    var file = input('file', { accept: '.zip,application/zip' });
    var analyse = button(tr('Analyser', 'Analyse', 'تحليل'), '', function () { return run(true); });
    var go = button(tr('Importer', 'Import', 'استيراد'), 'is-approve', function () { return run(false); }); go.disabled = true;
    var msg = status(); var report = el('div', 'workflow-list');
    var actions = el('div', 'workflow-actions'); actions.append(analyse, go);
    file.addEventListener('change', function () { go.disabled = true; report.replaceChildren(); msg.textContent = ''; });
    function run(dry) {
      var f = file.files[0];
      if (!f) { say(msg, tr('Choisissez une archive ZIP.', 'Choose a ZIP archive.', 'اختر أرشيف ZIP.'), false); return Promise.resolve(); }
      say(msg, tr('Traitement…', 'Working…', 'جارٍ المعالجة…'), true);
      return api('/api/import' + (dry ? '?dry=1' : ''), 'POST', undefined, { file: f, type: 'application/zip' }).then(function (r) {
        report.replaceChildren();
        r.created.forEach(function (c) { var i = el('article', 'workflow-item is-done'); i.append(el('strong', '', c.title), el('p', 'workflow-meta', [short[c.programme], 'S' + c.semester.slice(-1), c.type, c.name].join(' · '))); report.append(i); });
        r.skipped.forEach(function (c) { var i = el('article', 'workflow-item is-rejected'); i.append(el('strong', '', c.name), el('p', 'workflow-state is-rejected', c.reason)); report.append(i); });
        if (dry) { go.disabled = !r.created.length; say(msg, r.created.length + ' ' + tr('fichier(s) prêts, ', 'file(s) ready, ', 'ملف جاهز، ') + r.skipped.length + ' ' + tr('ignoré(s).', 'skipped.', 'متجاهَل.'), true); return null; }
        go.disabled = true; file.value = '';
        say(msg, r.created.length + ' ' + (r.review ? tr('fichier(s) envoyé(s) pour validation.', 'file(s) sent for review.', 'ملف أُرسل للمراجعة.') : tr('fichier(s) publié(s).', 'file(s) published.', 'ملف تم نشره.')) + ' ' + r.skipped.length + ' ' + tr('ignoré(s).', 'skipped.', 'متجاهَل.'), true);
        document.dispatchEvent(new CustomEvent('workflow-refresh')); document.dispatchEvent(new CustomEvent('workflow-reload-catalogue'));
        return load();
      }).catch(function (e) { say(msg, e.message, false); });
    }
    p.body.append(field('ZIP', file), actions, msg, report); importNode = p.root; return p.root;
  }

  /* ---------- Statistiques (principal) ---------- */
  function statsPanel() {
    var o = state.overview; if (!o) return null;
    var p = panel(tr('Statistiques', 'Statistics', 'إحصائيات'), tr('Fréquentation détaillée', 'Detailed traffic', 'تفصيل الزيارات'));
    p.body.append(el('h4', 'tool-sub', tr('Pages vues par heure', 'Page views by hour', 'مشاهدات الصفحات حسب الساعة')));
    var chart = el('div', 'hour-chart'), max = Math.max.apply(null, o.visitors.hours.concat([1]));
    o.visitors.hours.forEach(function (v, h) {
      var col = el('div', 'hour-col'); var bar = el('span', 'hour-bar'); bar.style.height = Math.round((v / max) * 100) + '%'; bar.title = h + ':00 — ' + v;
      col.append(bar, el('small', '', h % 3 === 0 ? String(h) : '')); chart.append(col);
    });
    p.body.append(chart);
    p.body.append(el('h4', 'tool-sub', tr('Consultations par parcours', 'Views by programme', 'الاطلاع حسب التخصص')));
    var rows = Object.keys(o.byProgramme), top = Math.max.apply(null, rows.map(function (k) { return o.byProgramme[k].opens + o.byProgramme[k].downloads; }).concat([1]));
    rows.forEach(function (k) {
      var v = o.byProgramme[k], total = v.opens + v.downloads, row = el('div', 'programme-stat'), track = el('span', 'programme-track'), bar = document.createElement('span');
      bar.style.width = Math.round((total / top) * 100) + '%'; track.append(bar);
      row.append(el('span', '', short[k] + ' (' + v.resources + ')'), track, el('strong', '', String(total))); p.body.append(row);
    });
    p.body.append(el('h4', 'tool-sub', tr('Jamais consultées', 'Never opened', 'لم تُفتح أبداً') + ' (' + o.unopenedTotal + ')'));
    var list = el('div', 'workflow-list');
    if (!o.unopened.length) list.append(el('p', 'empty-queue', tr('Toutes les ressources ont été consultées.', 'Every resource has been opened.', 'كل الموارد تم الاطلاع عليها.')));
    o.unopened.forEach(function (u) { var i = el('article', 'workflow-item'); i.append(el('strong', '', u.title), el('p', 'workflow-meta', [short[u.programme], u.module, u.addedAt ? when(u.addedAt) : ''].filter(Boolean).join(' · '))); list.append(i); });
    p.body.append(list); return p.root;
  }

  /* ---------- Sauvegardes automatiques (principal) ---------- */
  function backupsPanel() {
    var p = panel(tr('Sécurité', 'Safety', 'الأمان'), tr('Sauvegardes automatiques', 'Automatic backups', 'النسخ الاحتياطية التلقائية'), state.backups.length);
    p.body.append(el('p', 'field-hint', tr('Une sauvegarde est créée chaque jour (7 conservées). Elle ne contient pas les fichiers PDF/vidéos : copiez aussi le dossier fichiers/.', 'A backup is created every day (last 7 kept). It does not include PDF/video files: also copy the fichiers/ folder.', 'تُنشأ نسخة كل يوم (تُحفظ آخر 7). لا تشمل ملفات PDF والفيديو: انسخ أيضاً مجلد fichiers/.')));
    var msg = status();
    var actions = el('div', 'workflow-actions'); actions.append(button(tr('Sauvegarder maintenant', 'Back up now', 'نسخ احتياطي الآن'), 'is-approve', function () { return api('/api/backups', 'POST', {}).then(load); }));
    var list = el('div', 'workflow-list');
    state.backups.forEach(function (b) {
      var i = el('article', 'workflow-item is-done'), head = el('div', 'workflow-item-head'); head.append(el('strong', '', b.name), el('span', 'file-type', kb(b.size)));
      var a = el('a', 'workflow-button', tr('Télécharger', 'Download', 'تنزيل')); a.href = '/api/backups/' + encodeURIComponent(b.name);
      var act = el('div', 'workflow-actions'); act.append(a); i.append(head, el('p', 'workflow-meta', when(b.createdAt)), act); list.append(i);
    });
    p.body.append(actions, msg, list); return p.root;
  }

  /* ---------- Assemblage ---------- */
  function render(quiet) {
    if (!me) return;
    var active = document.activeElement;
    if (quiet === true && active && active.closest && active.closest('.tool-panel') && active.matches('input, textarea, select')) return;
    var mounts = {
      calendar: [examsPanel()], messages: [messagesPanel()], resources: [incompletePanel(), importPanel()],
      stats: me.role === 'principal' ? [statsPanel()] : [], security: me.role === 'principal' ? [backupsPanel()] : []
    };
    Object.keys(mounts).forEach(function (name) {
      var mount = document.getElementById('mount-' + name);
      if (!mount) return;
      mount.replaceChildren();
      mounts[name].forEach(function (node) { if (node) { node.classList.add('tool-spaced'); mount.append(node); } });
    });
    window.dispatchEvent(new CustomEvent('dash-counts', { detail: { unread: state.messages.unread || 0 } }));
  }

  function load(quiet) {
    var jobs = [
      api('/api/exams').then(function (d) { state.exams = d.items; }),
      api('/api/messages').then(function (d) { state.messages = d; }),
      api('/api/catalogue').then(function (d) { state.catalogue = Array.isArray(d) ? d : []; })
    ];
    if (me.role === 'principal') {
      jobs.push(api('/api/overview').then(function (d) { state.overview = d; }));
      jobs.push(api('/api/backups').then(function (d) { state.backups = d.items; }));
    }
    return Promise.all(jobs).then(function () { render(quiet === true); }).catch(function () { /* l'état de connexion est affiché ailleurs */ });
  }

  function start() {
    fetch('/api/session', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (s) {
      if (!s.authenticated || s.admin.mustChangePassword) return;
      me = s.admin;
      window.addEventListener('site-language-change', function () { importNode = null; render(false); });
      document.addEventListener('workflow-reload-catalogue', function () { setTimeout(load, 400); });
      window.setInterval(function () { load(true); }, 90000);
      return load();
    }).catch(function () { /* ignore */ });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();