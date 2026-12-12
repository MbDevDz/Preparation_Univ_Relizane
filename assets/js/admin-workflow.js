/* Tableau de bord : validation des ressources (administrateur principal),
   suivi des envois (administrateurs de parcours) et demandes des étudiants. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var T = function (v) { return window.t ? window.t(v) : v; };
  var me = null;
  var programmeNames = {
    'licence-1': 'L1 · Tronc commun Mathématiques + Informatique', 'licence-2': 'L2 · Systèmes informatiques',
    'licence-3': 'L3 · Systèmes informatiques', 'master-1-ia': 'M1 · Intelligence artificielle', 'master-2-ia': 'M2 · Intelligence artificielle'
  };
  var typeNames = { cours: 'Cours', td: 'TD', tp: 'TP', examen: 'Examen', correction: 'Correction', video: 'Vidéo' };

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function button(label, cls, handler) {
    var b = el('button', 'workflow-button ' + (cls || ''), T(label));
    b.type = 'button';
    b.addEventListener('click', function () { b.disabled = true; Promise.resolve(handler(b)).catch(function (e) { window.alert(e.message); }).then(function () { b.disabled = false; }); });
    return b;
  }
  function api(path, method, body) {
    var init = { method: method || 'GET', credentials: 'same-origin', headers: {} };
    if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
    return fetch(path, init).then(function (r) {
      return r.text().then(function (text) {
        var data = {};
        try { data = text ? JSON.parse(text) : {}; } catch (e) { data = {}; }
        if (!r.ok) throw new Error(data.error || 'Erreur ' + r.status);
        return data;
      });
    });
  }
  function when(iso) { try { return new Date(iso).toLocaleString(document.documentElement.lang || undefined); } catch (e) { return iso; } }
  function refreshAll() {
    document.dispatchEvent(new CustomEvent('workflow-reload-catalogue'));
    return load();
  }

  /* ---------- Envois / validation ---------- */
  function renderPending(items) {
    var principal = me.role === 'principal';
    var list = $('pending-list');
    list.replaceChildren();
    var shown = principal ? items.filter(function (i) { return i.status === 'pending'; }) : items;
    $('pending-count').textContent = String(items.filter(function (i) { return i.status === 'pending'; }).length);
    $('pending-title').textContent = T(principal ? 'Ressources à valider' : 'Mes envois');
    $('pending-eyebrow').textContent = T(principal ? 'Validation' : 'Suivi');
    if (!shown.length) {
      list.append(el('p', 'empty-queue', T(principal ? 'Aucune ressource en attente de validation.' : 'Aucun envoi en attente.')));
      return;
    }
    shown.forEach(function (item) {
      var row = el('article', 'workflow-item is-' + item.status);
      var head = el('div', 'workflow-item-head');
      head.append(el('strong', '', item.title), el('span', 'file-type', (typeNames[item.type] ? T(typeNames[item.type]) : item.type)));
      var meta = [item.module, programmeNames[item.programme] || item.programme];
      if (principal) meta.push(T('Envoyé par') + ' ' + item.submittedByName);
      meta.push(when(item.submittedAt));
      row.append(head, el('p', 'workflow-meta', meta.filter(Boolean).join(' · ')));
      var actions = el('div', 'workflow-actions');
      var preview = el('a', 'workflow-button', T('Aperçu'));
      preview.href = '/api/pending/' + item.id + '/file'; preview.target = '_blank'; preview.rel = 'noopener';
      actions.append(preview);
      if (item.status === 'pending' && principal) {
        actions.append(button('Approuver', 'is-approve', function () {
          return api('/api/pending/' + item.id + '/approve', 'POST', {}).then(refreshAll);
        }));
        var reason = el('input', 'workflow-reason'); reason.type = 'text'; reason.maxLength = 200; reason.placeholder = T('Motif du refus (facultatif)'); reason.hidden = true;
        var confirmReject = button('Confirmer le refus', 'is-reject', function () {
          return api('/api/pending/' + item.id + '/reject', 'POST', { reason: reason.value }).then(refreshAll);
        });
        confirmReject.hidden = true;
        var reject = button('Refuser', 'is-reject', function () { reason.hidden = false; confirmReject.hidden = false; reject.hidden = true; reason.focus(); return Promise.resolve(); });
        actions.append(reject, reason, confirmReject);
      } else if (item.status === 'pending') {
        row.append(el('p', 'workflow-state', T('En attente de validation')));
        actions.append(button('Retirer', '', function () { return api('/api/pending/' + item.id, 'DELETE').then(refreshAll); }));
      } else if (item.status === 'rejected') {
        row.append(el('p', 'workflow-state is-rejected', T('Refusé') + (item.reason ? ' — ' + item.reason : '')));
        actions.append(button('Masquer', '', function () { return api('/api/pending/' + item.id, 'DELETE').then(refreshAll); }));
      }
      row.append(actions);
      list.append(row);
    });
  }

  /* ---------- Demandes des étudiants ---------- */
  function renderRequests(items) {
    var showDone = $('requests-show-done').checked;
    var list = $('requests-list');
    list.replaceChildren();
    $('requests-count').textContent = String(items.filter(function (i) { return i.status === 'open'; }).length);
    var shown = items.filter(function (i) { return showDone || i.status === 'open'; });
    if (!shown.length) { list.append(el('p', 'empty-queue', T('Aucune demande pour le moment.'))); return; }
    shown.forEach(function (item) {
      var row = el('article', 'workflow-item is-' + (item.status === 'done' ? 'done' : 'open'));
      var head = el('div', 'workflow-item-head');
      head.append(el('strong', '', item.module || T('Module non précisé')));
      if (item.type && typeNames[item.type]) head.append(el('span', 'file-type', T(typeNames[item.type])));
      row.append(head, el('p', 'workflow-message', item.message));
      var meta = [programmeNames[item.programme] || T('Parcours non précisé'), item.name, when(item.createdAt)];
      row.append(el('p', 'workflow-meta', meta.filter(Boolean).join(' · ')));
      if (item.status === 'done') row.append(el('p', 'workflow-state', T('Traitée') + (item.doneBy ? ' — ' + item.doneBy : '') + (item.note ? ' · ' + item.note : '')));
      var actions = el('div', 'workflow-actions');
      if (item.status === 'open') {
        var note = el('input', 'workflow-reason'); note.type = 'text'; note.maxLength = 200; note.placeholder = T('Note (facultatif)');
        actions.append(note, button('Marquer comme traitée', 'is-approve', function () { return api('/api/requests/' + item.id + '/done', 'POST', { note: note.value }).then(load); }));
      } else {
        actions.append(button('Rouvrir', '', function () { return api('/api/requests/' + item.id + '/reopen', 'POST', {}).then(load); }));
      }
      actions.append(button('Supprimer', 'is-reject', function () { return api('/api/requests/' + item.id, 'DELETE').then(load); }));
      row.append(actions);
      list.append(row);
    });
  }

  var lastRequests = [];
  function load() {
    return Promise.all([api('/api/pending'), api('/api/requests')]).then(function (res) {
      renderPending(res[0].items || []);
      lastRequests = res[1].items || [];
      renderRequests(lastRequests);
    }).catch(function () { /* l'état de connexion est déjà affiché par le tableau de bord */ });
  }

  function start() {
    fetch('/api/session', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (s) {
        if (!s.authenticated || s.admin.mustChangePassword) return;
        me = s.admin;
        $('workflow').hidden = false;
        $('requests-show-done').addEventListener('change', function () { renderRequests(lastRequests); });
        document.addEventListener('workflow-refresh', load);
        window.setInterval(load, 60000);
        return load();
      }).catch(function () {});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();