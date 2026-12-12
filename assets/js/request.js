/* Formulaire « Demander une ressource » (visiteurs). */
(function () {
  'use strict';
  var T = function (v) { return window.t ? window.t(v) : v; };
  var form = document.getElementById('request-form');
  if (!form) return;
  var status = document.getElementById('request-status');
  var submit = document.getElementById('request-submit');
  var params = new URLSearchParams(window.location.search);
  if (params.get('q')) form.message.value = params.get('q').slice(0, 400);
  if (params.get('module')) form.module.value = params.get('module').slice(0, 100);

  function show(text, ok) { status.textContent = text; status.dataset.state = ok ? 'success' : 'error'; }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var message = form.message.value.trim();
    if (message.length < 5) { show(T('Écrivez votre demande en quelques mots (5 caractères minimum).'), false); return; }
    submit.disabled = true;
    show(T('Envoi…'), true);
    fetch('/api/requests', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: message, module: form.module.value.trim(), programme: form.programme.value, type: form.type.value, name: form.name.value.trim(), website: form.website.value })
    }).then(function (r) {
      return r.text().then(function (t) {
        var data = {};
        try { data = t ? JSON.parse(t) : {}; } catch (e) { data = {}; }
        if (!r.ok) throw new Error(data.error || T('Le serveur de la bibliothèque est injoignable pour le moment.'));
        return data;
      });
    }).then(function () {
      form.reset();
      show(T('Merci ! Votre demande a été transmise aux administrateurs.'), true);
    }).catch(function (e) {
      show(e instanceof TypeError ? T('Connexion impossible. Vérifiez votre réseau et réessayez.') : e.message, false);
    }).then(function () { submit.disabled = false; });
  });
})();