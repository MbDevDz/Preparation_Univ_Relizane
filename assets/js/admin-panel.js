/* Profil, contrôle principal (accès par parcours, approbations, activité, visiteurs)
   et champ « module » des ressources. Complète admin.js. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var escapeHtml = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var me = null;

  /* Ajoute le module à l'envoi d'une ressource (l'URL porte les métadonnées). */
  var nativeFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    try {
      var url = typeof input === 'string' ? input : input.url;
      if (url && url.indexOf('/api/resources') === 0 && init && init.method === 'POST' && url.indexOf('module=') < 0) {
        var field = $('resource-module');
        if (field) url += (url.indexOf('?') < 0 ? '?' : '&') + 'module=' + encodeURIComponent(field.value.trim());
        return nativeFetch(url, init);
      }
    } catch (e) { /* ignore */ }
    return nativeFetch(input, init);
  };

  function api(path, options) {
    options = options || {};
    var init = { method: options.method || 'GET', credentials: 'same-origin', headers: {} };
    if (options.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }
    return nativeFetch(path, init).then(function (r) {
      return r.text().then(function (text) {
        var data = {};
        try { data = text ? JSON.parse(text) : {}; } catch (e) { data = {}; }
        if (!text && r.ok) throw new Error('Serveur d’administration introuvable. Lancez « node admin-server.js » puis ouvrez http://127.0.0.1:4173/admin-login.html');
        if (!r.ok) throw new Error(data.error || 'Erreur ' + r.status);
        return data;
      });
    });
  }

  function setStatus(el, text, ok) {
    if (!el) return;
    el.textContent = text;
    el.dataset.state = ok ? 'success' : 'error';
  }

  /* ---------- Profil ---------- */
  function fillProfile(admin) {
    var form = $('profile-form');
    if ($('password-notice')) $('password-notice').hidden = !admin.mustChangePassword;
    form.fullName.value = admin.profile.fullName || '';
    form.age.value = admin.profile.age == null ? '' : admin.profile.age;
    form.nin.value = admin.profile.nin || '';
    form.username.value = admin.username;
    form.currentPassword.value = '';
    form.newPassword.value = '';
    $('admin-role-label').textContent = admin.role === 'principal'
      ? 'Administrateur principal'
      : 'Administrateur · ' + (window.t ? window.t(programmeNames[admin.programme]) : programmeNames[admin.programme]);
  }
  var programmeNames = {
    'licence-1': 'L1 · Tronc commun Mathématiques + Informatique', 'licence-2': 'L2 · Systèmes informatiques',
    'licence-3': 'L3 · Systèmes informatiques', 'master-1-ia': 'M1 · Intelligence artificielle', 'master-2-ia': 'M2 · Intelligence artificielle'
  };

  function bindProfile() {
    $('profile-form').addEventListener('submit', function (event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      var f = event.target, status = $('profile-status');
      api('/api/profile', { method: 'PATCH', body: {
        fullName: f.fullName.value, age: f.age.value, nin: f.nin.value, username: f.username.value,
        currentPassword: f.currentPassword.value, newPassword: f.newPassword.value
      } }).then(function (data) {
        var wasForced = me && me.mustChangePassword;
        me = data.admin; fillProfile(me);
        if (wasForced && !me.mustChangePassword) { window.location.replace('/admin.html'); return; }
        setStatus(status, window.t('Profil mis à jour.'), true);
      }).catch(function (e) { setStatus(status, e.message, false); });
    }, true);
  }

  /* ---------- Contrôle principal ---------- */
  var actionLabels = {
    login: 'Connexion', profile_updated: 'Profil modifié',
    resource_created: 'Ressource ajoutée', resource_deleted: 'Ressource supprimée',
    admin_created_pending: 'Compte admin créé en attente', admin_approved: 'Compte admin approuvé',
    admin_rejected: 'Demande admin refusée', admin_revoked: 'Accès admin révoqué',
    admins_generated: 'Accès générés pour les parcours', admin_password_reset: 'Mot de passe admin régénéré',
    resource_updated: 'Ressource modifiée', resource_file_replaced: 'Fichier de ressource remplacé',
    announcement_created: 'Annonce publiée', announcement_deleted: 'Annonce supprimée',
    backup_downloaded: 'Sauvegarde téléchargée', backup_restored: 'Sauvegarde restaurée',
    resource_submitted: 'Ressource soumise à validation', submission_approved: 'Ressource approuvée', submission_rejected: 'Ressource refusée',
    submission_withdrawn: 'Envoi retiré', submission_dismissed: 'Envoi masqué', request_done: 'Demande traitée', request_deleted: 'Demande supprimée',
    exam_created: 'Date d’examen ajoutée', exam_deleted: 'Date d’examen supprimée', zip_imported: 'Archive ZIP importée', backup_saved: 'Sauvegarde enregistrée'
  };
  var statusLabels = { approved: 'Approuvé', pending: 'En attente', revoked: 'Révoqué' };

  function renderSlots(admins) {
    var T = function (v) { return window.t ? window.t(v) : v; };
    $('admin-slot-list').innerHTML = Object.keys(programmeNames).map(function (key) {
      var holder = admins.filter(function (a) { return a.role === 'programme' && a.programme === key && a.status !== 'revoked'; })[0];
      var details, state, actions = '';
      if (!holder) {
        details = '<strong>' + escapeHtml(T(programmeNames[key])) + '</strong><span>' + escapeHtml(T('Accès libre')) + '</span>';
        state = '<span class="admin-slot-state is-free">' + escapeHtml(T('Accès libre')) + '</span>';
      } else {
        details = '<strong>' + escapeHtml(T(programmeNames[key])) + '</strong><span>' + escapeHtml(holder.profile.fullName) + ' · @' + escapeHtml(holder.username) +
          '</span><span>' + escapeHtml(T('Âge')) + ' : ' + escapeHtml(holder.profile.age == null ? '—' : holder.profile.age) + ' · ' + escapeHtml(T('NIN')) + ' : ' + escapeHtml(holder.profile.nin || '—') + '</span>';
        state = '<span class="admin-slot-state is-' + holder.status + '">' + escapeHtml(T(holder.status === 'pending' ? 'En attente' : 'Approuvé')) + '</span>';
        actions = holder.status === 'pending'
          ? '<button class="button button-dark" type="button" data-admin-action="approve" data-id="' + holder.id + '">' + escapeHtml(T('Approuver')) + '</button>' +
            '<button class="button button-outline" type="button" data-admin-action="reject" data-id="' + holder.id + '">' + escapeHtml(T('Refuser')) + '</button>'
          : '<button class="button button-outline" type="button" data-admin-action="revoke" data-id="' + holder.id + '">' + escapeHtml(T('Révoquer')) + '</button>';
        actions += '<button class="button button-outline" type="button" data-admin-action="reset" data-id="' + holder.id + '">' + escapeHtml(T('Nouveau mot de passe')) + '</button>';
      }
      return '<article class="admin-slot"><div class="admin-slot-details">' + details + '</div>' + state + '<div class="admin-slot-actions">' + actions + '</div></article>';
    }).join('');

    var taken = {};
    admins.forEach(function (a) { if (a.role === 'programme' && a.status !== 'revoked') taken[a.programme] = true; });
    $('new-admin-programme').innerHTML = Object.keys(programmeNames).map(function (key) {
      return '<option value="' + key + '"' + (taken[key] ? ' disabled' : '') + '>' + escapeHtml(T(programmeNames[key])) + '</option>';
    }).join('');
    var firstFree = Object.keys(programmeNames).filter(function (k) { return !taken[k]; })[0];
    if (firstFree) $('new-admin-programme').value = firstFree;
    $('create-admin-button').disabled = !firstFree;
  }

  function renderActivity(entries) {
    if (!entries.length) { $('activity-list').innerHTML = '<p class="empty-queue">' + escapeHtml((window.t || String)('Aucune activité enregistrée pour le moment.')) + '</p>'; return; }
    $('activity-list').innerHTML = entries.map(function (e) {
      var label = actionLabels[e.action] ? window.t(actionLabels[e.action]) : e.action;
      var d = e.details || {};
      var detail = d.title ? '« ' + d.title + (d.module ? ' — ' + d.module : '') + ' »' : d.targetUsername ? '@' + d.targetUsername : '';
      var scope = e.programme || d.programme;
      return '<div class="activity-row"><strong>' + escapeHtml(e.fullName) + '</strong><span>' + escapeHtml(label) + '</span><span>' +
        escapeHtml([detail, scope ? programmeNames[scope] : ''].filter(Boolean).join(' · ')) + '</span><time datetime="' + escapeHtml(e.timestamp) + '">' +
        escapeHtml(new Date(e.timestamp).toLocaleString('fr-FR')) + '</time></div>';
    }).join('');
  }

  /* ---------- Graphique des visiteurs (30 jours) ---------- */
  function renderChart(daily) {
    var box = $('visitor-chart');
    if (!box) return;
    var NS = 'http://www.w3.org/2000/svg', W = 600, H = 150, padTop = 8, padBottom = 18;
    var max = Math.max.apply(null, [1].concat(daily.map(function (d) { return Math.max(d.visitors, d.views); })));
    var slot = W / daily.length, plotH = H - padTop - padBottom;
    var y = function (v) { return padTop + plotH - (v / max) * plotH; };
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', window.t('Visiteurs des 30 derniers jours'));
    (max >= 4 ? [0, 0.5, 1] : [0, 1]).forEach(function (f) {
      var line = document.createElementNS(NS, 'line');
      line.setAttribute('x1', 0); line.setAttribute('x2', W); line.setAttribute('y1', y(max * f)); line.setAttribute('y2', y(max * f));
      line.setAttribute('class', 'chart-grid');
      svg.append(line);
      var label = document.createElementNS(NS, 'text');
      label.setAttribute('x', 2); label.setAttribute('y', y(max * f) - 2); label.setAttribute('class', 'chart-axis');
      label.textContent = String(Math.round(max * f));
      svg.append(label);
    });
    var points = [];
    daily.forEach(function (d, i) {
      var bar = document.createElementNS(NS, 'rect');
      var h = (d.visitors / max) * plotH;
      bar.setAttribute('x', i * slot + slot * 0.2); bar.setAttribute('width', slot * 0.6);
      bar.setAttribute('y', padTop + plotH - h); bar.setAttribute('height', Math.max(h, d.visitors ? 1 : 0));
      bar.setAttribute('class', 'chart-bar');
      var title = document.createElementNS(NS, 'title');
      title.textContent = d.date + ' : ' + d.visitors + ' ' + window.t('visiteurs') + ', ' + d.views + ' ' + window.t('pages vues');
      bar.append(title);
      svg.append(bar);
      points.push((i * slot + slot / 2).toFixed(1) + ',' + y(d.views).toFixed(1));
    });
    var poly = document.createElementNS(NS, 'polyline');
    poly.setAttribute('points', points.join(' ')); poly.setAttribute('class', 'chart-line');
    svg.append(poly);
    [[0, 'start'], [daily.length - 1, 'end']].forEach(function (p) {
      var label = document.createElementNS(NS, 'text');
      label.setAttribute('x', p[1] === 'start' ? 2 : W - 2); label.setAttribute('y', H - 3);
      label.setAttribute('text-anchor', p[1]); label.setAttribute('class', 'chart-axis');
      label.textContent = daily[p[0]].date.slice(5);
      svg.append(label);
    });
    box.replaceChildren(svg);
    $('chart-total-visitors').textContent = daily.reduce(function (a, d) { return a + d.visitors; }, 0);
    $('chart-total-views').textContent = daily.reduce(function (a, d) { return a + d.views; }, 0);
  }

  function renderTopPages(pageViews) {
    var box = $('top-pages');
    if (!box) return;
    box.replaceChildren();
    var rows = Object.keys(pageViews).map(function (k) { return [k, pageViews[k]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 5);
    if (!rows.length) { var p = document.createElement('p'); p.className = 'empty-queue'; p.textContent = window.t('Aucune consultation enregistrée pour le moment.'); box.append(p); return; }
    rows.forEach(function (r) {
      var row = document.createElement('div'); row.className = 'programme-stat';
      var label = document.createElement('span'); label.textContent = r[0] === '/' ? '/index.html' : r[0];
      var track = document.createElement('span'); track.className = 'programme-track';
      var bar = document.createElement('span'); bar.style.width = Math.round((r[1] / rows[0][1]) * 100) + '%'; track.append(bar);
      var n = document.createElement('strong'); n.textContent = r[1];
      row.append(label, track, n); box.append(row);
    });
  }

  /* ---------- Sauvegarde / restauration ---------- */
  function bindBackup() {
    var status = $('backup-status');
    $('backup-download').addEventListener('click', function () {
      nativeFetch('/api/backup', { credentials: 'same-origin' }).then(function (r) {
        if (!r.ok) throw new Error('Erreur ' + r.status);
        return r.blob().then(function (blob) {
          var link = document.createElement('a');
          link.href = URL.createObjectURL(blob);
          link.download = 'sauvegarde-relizane-' + new Date().toISOString().slice(0, 10) + '.json';
          document.body.append(link); link.click(); link.remove();
          setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
          setStatus(status, window.t('Sauvegarde téléchargée.'), true);
        });
      }).catch(function (e) { setStatus(status, e.message, false); });
    });
    $('backup-restore').addEventListener('click', function () {
      var file = $('backup-file').files[0];
      if (!file) { setStatus(status, window.t('Choisissez un fichier avant de continuer.'), false); return; }
      if (!window.confirm(window.t('La restauration remplace les comptes, le catalogue et les statistiques actuels. Continuer ?'))) return;
      file.text().then(function (text) {
        return nativeFetch('/api/backup/restore', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: text });
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (data) {
          if (!r.ok) throw new Error(data.error || 'Erreur ' + r.status);
          window.alert(window.t('Sauvegarde restaurée. Reconnectez-vous.'));
          window.location.replace('/admin-login.html');
        });
      }).catch(function (e) { setStatus(status, e.message, false); });
    });
  }

  function refreshPrincipal() {
    return Promise.all([api('/api/overview'), api('/api/activity')]).then(function (r) {
            $('visitors-today').textContent = r[0].visitors.todayUniqueVisitors;
      $('visitors-total').textContent = r[0].visitors.totalUniqueVisitors;
      $('views-today').textContent = r[0].visitors.todayPageViews;
      renderSlots(r[0].admins);
      renderChart(r[0].visitors.daily);
      renderTopPages(r[0].visitors.pageViews);
      renderActivity(r[1].entries);
    });
  }

  /* ---------- Génération des accès en un clic ---------- */
  var lastCredentials = [];

  function credentialsText(list) {
    return list.map(function (c) {
      return c.programmeName + '\nIdentifiant : ' + c.username + '\nMot de passe : ' + c.password + '\nÉtat : ' + (c.status === 'approved' ? 'approuvé' : 'en attente d’approbation');
    }).join('\n\n');
  }

  function showCredentials(list, append) {
    lastCredentials = append ? lastCredentials.concat(list) : list;
    var box = $('credential-box'), target = $('credential-list');
    box.hidden = false;
    target.replaceChildren();
    lastCredentials.forEach(function (c) {
      var row = document.createElement('div');
      row.className = 'credential-row';
      [['strong', c.programmeName], ['span', window.t('Nom d’utilisateur') + ' : '], ['code', c.username], ['span', window.t('Mot de passe') + ' : '], ['code', c.password]].forEach(function (part) {
        var node = document.createElement(part[0]);
        node.textContent = part[1];
        row.append(node);
      });
      var copy = document.createElement('button');
      copy.type = 'button'; copy.className = 'button button-outline'; copy.textContent = window.t('Copier');
      copy.addEventListener('click', function () { copyText(credentialsText([c])); copy.textContent = window.t('Copié'); });
      row.append(copy);
      target.append(row);
    });
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).catch(function () {});
    var area = document.createElement('textarea');
    area.value = text; document.body.append(area); area.select();
    try { document.execCommand('copy'); } catch (e) { /* ignore */ }
    area.remove();
  }

  function bindGenerator() {
    $('generate-admins').addEventListener('click', function () {
      var button = $('generate-admins'), status = $('generate-status');
      button.disabled = true;
      setStatus(status, '…', true);
      api('/api/admins/generate', { method: 'POST', body: { approve: $('generate-approve').checked } })
        .then(function (data) {
          showCredentials(data.generated, false);
          setStatus(status, data.generated.length + ' ' + window.t('accès générés.'), true);
          return refreshPrincipal();
        }).catch(function (e) { setStatus(status, e.message, false); })
        .then(function () { button.disabled = false; });
    });
    $('copy-credentials').addEventListener('click', function () { copyText(credentialsText(lastCredentials)); $('copy-credentials').textContent = window.t('Copié'); });
    $('download-credentials').addEventListener('click', function () {
      var blob = new Blob(['Université de Relizane — accès administrateurs\n\n' + credentialsText(lastCredentials) + '\n'], { type: 'text/plain;charset=utf-8' });
      var link = document.createElement('a');
      link.href = URL.createObjectURL(blob); link.download = 'acces-administrateurs.txt';
      document.body.append(link); link.click(); link.remove();
      setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
    });
  }

  function bindPrincipal() {
    bindGenerator();
    bindBackup();
    $('principal-console').hidden = false;
    $('refresh-principal').addEventListener('click', refreshPrincipal);
    $('admin-slot-list').addEventListener('click', function (event) {
      var button = event.target.closest('[data-admin-action]');
      if (!button) return;
      var action = button.dataset.adminAction;
      var confirmations = { reject: 'Refuser cette demande ?', revoke: 'Révoquer cet accès ?', reset: 'Générer un nouveau mot de passe ? L’ancien cessera de fonctionner.' };
      if (confirmations[action] && !window.confirm(confirmations[action])) return;
      button.disabled = true;
      api('/api/admins/' + button.dataset.id + '/' + action, { method: 'POST', body: {} })
        .then(function (data) {
          if (data.credential) showCredentials([data.credential], true);
          return refreshPrincipal();
        }).catch(function (e) { window.alert(e.message); button.disabled = false; });
    });
    $('new-admin-form').addEventListener('submit', function (event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      var f = event.target, status = $('new-admin-status');
      api('/api/admins', { method: 'POST', body: {
        fullName: f.fullName.value, age: f.age.value, nin: f.nin.value, programme: f.programme.value,
        username: f.username.value, password: f.password.value
      } }).then(function () {
        f.reset(); setStatus(status, window.t('Demande créée; approbation requise.'), true);
        return refreshPrincipal();
      }).catch(function (e) { setStatus(status, e.message, false); });
    }, true);
    return refreshPrincipal();
  }

  /* Un admin de parcours ne peut ajouter que dans son parcours. */
  function lockProgramme(admin) {
    if (admin.role !== 'programme') return;
    ['resource-programme', 'admin-program-filter'].forEach(function (id) {
      var select = $(id);
      if (!select) return;
      Array.from(select.options).forEach(function (o) { if (o.value && o.value !== admin.programme) o.remove(); });
      if (id === 'resource-programme') select.value = admin.programme;
    });
  }

  function bindLogout() {
    var button = $('admin-logout');
    if (!button) return;
    button.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      button.disabled = true;
      nativeFetch('/api/logout', { method: 'POST', credentials: 'same-origin' })
        .catch(function () {})
        .then(function () { window.location.replace('/admin-login.html'); });
    }, true);
  }

  function start() {
    bindLogout();
    api('/api/session').then(function (s) {
      if (!s.authenticated) { window.location.replace('/admin-login.html'); return; }
      return api('/api/profile').then(function (p) {
        me = p.admin;
        document.documentElement.classList.remove('auth-pending');
      });
    }).then(function () {
      if (!me) return;
      if ($('profile-form')) { fillProfile(me); bindProfile(); }
      if ($('resource-programme')) lockProgramme(me);
      if (me.role === 'principal' && $('principal-console')) return bindPrincipal();
    }).catch(function (e) { setStatus($('profile-status') || $('generate-status'), e.message, false); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();