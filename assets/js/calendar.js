/* Calendrier des examens : page calendar.html et bandeau « prochain examen » de l'accueil. */
(function () {
  'use strict';
  var L = window.Learning;
  var tr = L ? L.tr : function (fr) { return fr; };
  var exams = Array.isArray(window.EXAMS) ? window.EXAMS : [];
  var programmes = {
    'licence-1': 'L1 · Tronc commun Mathématiques + Informatique', 'licence-2': 'L2 · Systèmes informatiques', 'licence-3': 'L3 · Systèmes informatiques',
    'master-1-ia': 'M1 · Intelligence artificielle', 'master-2-ia': 'M2 · Intelligence artificielle'
  };
  var kinds = {
    examen: ['Examen', 'Exam', 'امتحان'], rattrapage: ['Rattrapage', 'Make-up exam', 'استدراك'],
    controle: ['Contrôle continu', 'Continuous assessment', 'مراقبة مستمرة'], tp: ['Examen de TP', 'Lab exam', 'امتحان أعمال تطبيقية']
  };
  var PREF = 'relizane-programme';
  function pref() { try { return localStorage.getItem(PREF) || ''; } catch (e) { return ''; } }
  function setPref(v) { try { localStorage.setItem(PREF, v); } catch (e) { /* ignore */ } }
  function lang() { try { return localStorage.getItem('relizane-language') || 'en'; } catch (e) { return 'en'; } }
  function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function daysUntil(date) {
    var a = new Date(today() + 'T00:00:00'), b = new Date(date + 'T00:00:00');
    return Math.round((b - a) / 86400000);
  }
  function countdown(date) {
    var n = daysUntil(date);
    if (n < 0) return tr('Terminé', 'Finished', 'انتهى');
    if (n === 0) return tr('Aujourd’hui', 'Today', 'اليوم');
    if (n === 1) return tr('Demain', 'Tomorrow', 'غداً');
    return tr('Dans ' + n + ' jours', 'In ' + n + ' days', 'بعد ' + n + ' يوماً');
  }
  function fmtDate(date) {
    try { return new Date(date + 'T00:00:00').toLocaleDateString(lang() === 'ar' ? 'ar-DZ' : lang() === 'fr' ? 'fr-FR' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return date; }
  }
  function kindName(k) { var v = kinds[k] || kinds.examen; return tr(v[0], v[1], v[2]); }
  function progName(p) { return window.t ? window.t(programmes[p] || p) : (programmes[p] || p); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function upcoming() { var t = today(); return exams.filter(function (e) { return e.date >= t; }); }

  /* ----- Page ----- */
  var list = document.getElementById('exam-list');
  if (list) {
    var select = document.getElementById('exam-programme');
    var heading = document.getElementById('exam-heading');
    if (pref() && programmes[pref()]) select.value = pref();
    var render = function () {
      var p = select.value;
      list.replaceChildren();
      heading.textContent = tr('Calendrier des examens', 'Exam calendar', 'روزنامة الامتحانات');
      var items = upcoming().filter(function (e) { return !p || e.programme === p; });
      if (!items.length) {
        var empty = el('div', 'empty-state');
        empty.append(el('h3', '', tr('Aucun examen programmé pour le moment.', 'No exam scheduled yet.', 'لا توجد امتحانات مبرمجة حالياً.')),
          el('p', '', tr('Les dates apparaîtront ici dès que les administrateurs les publient.', 'Dates will appear here as soon as the administrators publish them.', 'ستظهر المواعيد هنا بمجرد نشرها من المشرفين.')));
        list.append(empty); return;
      }
      var byDate = {};
      items.forEach(function (e) { (byDate[e.date] = byDate[e.date] || []).push(e); });
      Object.keys(byDate).sort().forEach(function (date) {
        var group = el('section', 'exam-day');
        var head = el('header', 'exam-day-head');
        head.append(el('h3', '', fmtDate(date)), el('span', 'exam-countdown', countdown(date)));
        group.append(head);
        byDate[date].forEach(function (e) {
          var row = el('article', 'exam-row');
          row.append(el('strong', 'exam-time', e.time || '—'));
          var body = el('div', 'exam-body');
          body.append(el('h4', '', e.module), el('p', 'exam-meta', [kindName(e.kind), progName(e.programme), e.room].filter(Boolean).join(' · ')));
          if (e.note) body.append(el('p', 'exam-note', e.note));
          row.append(body); group.append(row);
        });
        list.append(group);
      });
    };
    select.addEventListener('change', function () { setPref(select.value); render(); });
    window.addEventListener('site-language-change', render);
    window.addEventListener('exams-updated', function () { exams = Array.isArray(window.EXAMS) ? window.EXAMS : []; render(); });
    render();
  }

  /* ----- Bandeau de l'accueil ----- */
  var banner = document.getElementById('next-exam');
  if (banner) {
    var draw = function () {
      var p = pref();
      var items = upcoming().filter(function (e) { return !p || e.programme === p; });
      banner.replaceChildren();
      banner.hidden = !items.length;
      if (!items.length) return;
      var e = items[0];
      var link = el('a', 'next-exam-link');
      link.href = 'calendar.html';
      link.append(el('span', 'next-exam-label', tr('Prochain examen', 'Next exam', 'الامتحان القادم')),
        el('strong', '', e.module + (e.time ? ' · ' + e.time : '')),
        el('span', 'next-exam-date', fmtDate(e.date) + ' · ' + progName(e.programme)),
        el('span', 'exam-countdown', countdown(e.date)));
      banner.append(link);
    };
    window.addEventListener('site-language-change', draw);
    window.addEventListener('exams-updated', function () { exams = Array.isArray(window.EXAMS) ? window.EXAMS : []; draw(); });
    draw();
  }
})();