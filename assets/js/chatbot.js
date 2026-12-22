/* Assistant de la bibliothèque : répond depuis le catalogue (aucun service externe,
   fonctionne aussi hors ligne). Langues : français, anglais, arabe. */
(function () {
  'use strict';

  var S = {
    fr: {
      open: 'Assistant', title: 'Assistant de la bibliothèque', close: 'Fermer', placeholder: 'Ex. TD de réseaux L2…', send: 'Envoyer',
      hello: 'Bonjour ! Je peux chercher un cours, un TD, un TP, un examen ou un corrigé. Que cherchez-vous ?',
      thinking: 'Je prépare une réponse…', unavailable: 'Le service IA est momentanément indisponible. Vous pouvez réessayer ou chercher directement un cours, un TD, un TP ou un examen.',
      chips: ['Derniers ajouts', 'Examens', 'Demander une ressource', 'Annonces'],
      found: 'Voici ce que j’ai trouvé :', none: 'Je n’ai rien trouvé pour cela. Vous pouvez demander cette ressource aux administrateurs.',
      more: 'Voir tous les modules', request: 'Demander une ressource', latest: 'Les ressources les plus récentes :', noLatest: 'Aucune ressource pour le moment.',
      ask: 'Dites-moi ce que vous cherchez, par exemple « cours d’algorithmique L1 » ou « examen réseaux ».',
      thanks: 'Avec plaisir !', announce: 'Annonces en cours :', noAnnounce: 'Aucune annonce pour le moment.',
      req: 'Il manque quelque chose ? Envoyez une demande, les administrateurs de votre parcours la verront.',
      install: 'Vous pouvez installer le site sur votre téléphone pour y accéder plus vite, même avec une mauvaise connexion.', installBtn: 'Installer l’application',
      installHow: 'Ouvrez le menu de votre navigateur puis choisissez « Ajouter à l’écran d’accueil » (sur iPhone : Partager → Sur l’écran d’accueil).',
      staff: 'L’espace administrateur est réservé au personnel autorisé : « Accès réservé » en bas de page.',
      help: 'Je peux : chercher une ressource (par module, parcours L1/L2/L3/M1/M2, type), montrer les nouveautés et les annonces, et vous aider à faire une demande.'
    },
    en: {
      open: 'Assistant', title: 'Library assistant', close: 'Close', placeholder: 'e.g. Networks TD L2…', send: 'Send',
      hello: 'Hello! I can look for a course, tutorial (TD), lab (TP), exam or solution. What are you looking for?',
      thinking: 'Thinking…', unavailable: 'The AI service is temporarily unavailable. Please try again or search directly for a course, TD, TP or exam.',
      chips: ['Latest additions', 'Exams', 'Request a resource', 'Announcements'],
      found: 'Here is what I found:', none: 'I found nothing for that. You can ask the administrators to add this resource.',
      more: 'See all modules', request: 'Request a resource', latest: 'The most recent resources:', noLatest: 'No resources yet.',
      ask: 'Tell me what you need, for example “algorithms course L1” or “networks exam”.',
      thanks: 'You are welcome!', announce: 'Current announcements:', noAnnounce: 'No announcements right now.',
      req: 'Something missing? Send a request and the administrators of your programme will see it.',
      install: 'You can install this site on your phone to open it faster, even on a weak connection.', installBtn: 'Install the app',
      installHow: 'Open your browser menu and choose “Add to Home screen” (on iPhone: Share → Add to Home Screen).',
      staff: 'The admin area is for authorised staff: use “Accès réservé” at the bottom of the page.',
      help: 'I can: find a resource (by module, programme L1/L2/L3/M1/M2, type), show what is new and the announcements, and help you send a request.'
    },
    ar: {
      open: 'المساعد', title: 'مساعد المكتبة', close: 'إغلاق', placeholder: 'مثال: TD شبكات L2…', send: 'إرسال',
      hello: 'مرحباً! يمكنني البحث عن درس أو أعمال موجهة أو أعمال تطبيقية أو امتحان أو تصحيح. ماذا تبحث عنه؟',
      thinking: 'جارٍ إعداد الإجابة…', unavailable: 'خدمة الذكاء الاصطناعي غير متاحة مؤقتاً. حاول مجدداً أو ابحث مباشرة عن درس أو أعمال موجهة أو تطبيقية أو امتحان.',
      chips: ['آخر الإضافات', 'الامتحانات', 'طلب مورد', 'الإعلانات'],
      found: 'هذا ما وجدته:', none: 'لم أجد شيئاً بهذا الخصوص. يمكنك أن تطلب هذا المورد من المشرفين.',
      more: 'عرض كل المقاييس', request: 'طلب مورد', latest: 'أحدث الموارد:', noLatest: 'لا توجد موارد بعد.',
      ask: 'أخبرني بما تحتاجه، مثلاً «درس خوارزميات L1» أو «امتحان شبكات».',
      thanks: 'على الرحب والسعة!', announce: 'الإعلانات الحالية:', noAnnounce: 'لا توجد إعلانات حالياً.',
      req: 'ينقصك شيء؟ أرسل طلباً وسيراه مشرفو تخصصك.',
      install: 'يمكنك تثبيت الموقع على هاتفك لفتحه أسرع، حتى مع اتصال ضعيف.', installBtn: 'تثبيت التطبيق',
      installHow: 'افتح قائمة المتصفح واختر «إضافة إلى الشاشة الرئيسية» (في آيفون: مشاركة ← إضافة إلى الشاشة الرئيسية).',
      staff: 'فضاء المشرفين مخصص للموظفين المصرّح لهم: «Accès réservé» أسفل الصفحة.',
      help: 'يمكنني: البحث عن مورد (حسب المقياس أو المستوى L1/L2/L3/M1/M2 أو النوع)، وعرض الجديد والإعلانات، ومساعدتك في إرسال طلب.'
    }
  };
  var typeNames = {
    fr: { cours: 'Cours', td: 'TD', tp: 'TP', examen: 'Examen', correction: 'Correction', video: 'Vidéo' },
    en: { cours: 'Course', td: 'TD', tp: 'TP', examen: 'Exam', correction: 'Solution', video: 'Video' },
    ar: { cours: 'درس', td: 'أعمال موجهة', tp: 'أعمال تطبيقية', examen: 'امتحان', correction: 'تصحيح', video: 'فيديو' }
  };
  var short = { 'licence-1': 'L1', 'licence-2': 'L2', 'licence-3': 'L3', 'master-1-ia': 'M1', 'master-2-ia': 'M2' };

  function lang() {
    var v = 'fr';
    try { v = localStorage.getItem('relizane-language') || document.documentElement.lang || 'en'; } catch (e) { v = document.documentElement.lang || 'en'; }
    return S[v] ? v : 'en';
  }

  function norm(text) {
    return String(text || '').toLowerCase()
      .normalize('NFD').replace(/[̀-ًͯ-ٰٟـ]/g, '')
      .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/[’'`´]/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  }
  function has(n, words) {
    return words.some(function (w) { return (' ' + n + ' ').indexOf(' ' + w + ' ') >= 0 || (w.length > 4 && n.indexOf(w) >= 0); });
  }

  var typeWords = {
    cours: ['cours', 'course', 'courses', 'lecture', 'chapitre', 'chapter', 'درس', 'دروس', 'محاضره', 'محاضرات'],
    td: ['td', 'tutorial', 'tutoriel', 'travaux diriges', 'اعمال موجهه', 'موجهه'],
    tp: ['tp', 'lab', 'labs', 'travaux pratiques', 'اعمال تطبيقيه', 'تطبيقيه'],
    examen: ['examen', 'examens', 'exam', 'exams', 'annale', 'annales', 'partiel', 'rattrapage', 'past paper', 'past papers', 'امتحان', 'امتحانات', 'اختبار', 'اختبارات'],
    correction: ['correction', 'corrige', 'corriges', 'solution', 'solutions', 'تصحيح', 'حل', 'نموذجي'],
    video: ['video', 'videos', 'فيديو', 'فيديوهات']
  };
  var progPatterns = {
    'licence-1': /\b(l ?1|licence 1|licence one|first year|1ere annee|premiere annee)\b|ليسانس 1|السنه الاولي|سنه اولي/,
    'licence-2': /\b(l ?2|licence 2|second year|2eme annee|deuxieme annee)\b|ليسانس 2|السنه الثانيه|سنه ثانيه/,
    'licence-3': /\b(l ?3|licence 3|third year|3eme annee|troisieme annee)\b|ليسانس 3|السنه الثالثه|سنه ثالثه/,
    'master-1-ia': /\b(m ?1|master 1|master one)\b|ماستر 1|ماستر اول/,
    'master-2-ia': /\b(m ?2|master 2|master two)\b|ماستر 2|ماستر ثاني/
  };
  var stop = new Set(('le la les de des du un une et ou pour sur je veux voudrais cherche chercher trouver trouve moi avec dans en au aux ce ces mon ma mes il y a est svp merci ' +
    'the a an of for on i want need find me show please with in to is are any some do you have get give ' +
    'ال في من على عن الى اريد ابحث ابغي عندكم هل لدي اعطني ممكن لو سمحت ' +
    'niveau semestre semester module modules resource ressource ressources fichier file level year annee').split(' '));

  function allResources() { return Array.isArray(window.CATALOGUE) ? window.CATALOGUE : []; }
  function hay(r) { return norm([r.title, r.module, r.description, r.file].join(' ')); }

  function search(query) {
    var n = norm(query);
    var type = null, prog = null, sem = null;
    Object.keys(typeWords).forEach(function (k) { if (!type && has(n, typeWords[k].map(norm))) type = k; });
    Object.keys(progPatterns).forEach(function (k) { if (!prog && progPatterns[k].test(n)) prog = k; });
    if (/\b(s ?1|semestre 1|semester 1)\b|السداسي الاول/.test(n)) sem = 'semestre-1';
    else if (/\b(s ?2|semestre 2|semester 2)\b|السداسي الثاني/.test(n)) sem = 'semestre-2';
    var consumed = [].concat.apply([], Object.keys(typeWords).map(function (k) { return typeWords[k].map(norm); }));
    var tokens = n.split(' ').filter(function (w) {
      return w.length > 1 && !stop.has(w) && consumed.indexOf(w) < 0 && !/^(l|m|s)\d$/.test(w) && !/^\d+$/.test(w) && !/^(licence|master|ليسانس|ماستر)$/.test(w);
    }).map(function (w) { return w.replace(/^ال(?=.{3})/, ''); });

    var scored = allResources().map(function (r) {
      if (type && (r.type || (r.category === 'annales' ? 'examen' : r.category === 'videos' ? 'video' : 'cours')) !== type) return null;
      if (prog && r.programme !== prog) return null;
      if (sem && r.semester !== sem) return null;
      var h = norm([r.title, r.module].join(' ')), d = hay(r), score = 0;
      tokens.forEach(function (w) { if (h.indexOf(w) >= 0) score += 2; else if (d.indexOf(w) >= 0) score += 1; });
      if (tokens.length && !score) return null;
      return { r: r, score: score };
    }).filter(Boolean);
    scored.sort(function (a, b) { return b.score - a.score || String(b.r.addedAt || '').localeCompare(String(a.r.addedAt || '')); });
    return { items: scored.map(function (x) { return x.r; }), filtered: !!(type || prog || sem || tokens.length), type: type, prog: prog, sem: sem };
  }

  /* ---------- Interface ---------- */
  var root, panel, log, input, launcher, installPrompt = null, built = false;
  var aiHistory = [], aiBusy = false, sendButton = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installPrompt = e; });

  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function scroll() { log.scrollTop = log.scrollHeight; }

  function say(text, who, extra) {
    var m = el('div', 'chat-msg is-' + who);
    var body = el('div', 'chat-msg-body');
    if (who === 'bot') m.append(el('span', 'chat-msg-avatar', 'AI'));
    if (text) body.append(el('p', '', text));
    if (extra) extra(body);
    m.append(body);
    m.dir = 'auto';
    log.append(m); scroll();
    return m;
  }

  function resourceLinks(items, l) {
    return function (m) {
      var list = el('ul', 'chat-results');
      items.slice(0, 5).forEach(function (r) {
        var li = el('li'), a = el('a', '', r.title);
        a.href = /\.pdf$/i.test(r.file) && window.Learning ? window.Learning.viewerUrl(r.href) : r.href; a.target = '_blank'; a.rel = 'noopener';
        a.addEventListener('click', function () { if (window.trackResource) window.trackResource(r.href, /\.pdf$/i.test(r.file) ? 'open' : 'download'); });
        var tn = typeNames[l][r.type] || '';
        li.append(a, el('small', '', [r.module, tn, short[r.programme]].filter(Boolean).join(' · ')));
        list.append(li);
      });
      m.append(list);
    };
  }
  function actionLink(label, href) { return function (m) { var a = el('a', 'chat-action', label); a.href = href; m.append(a); }; }
  function both() { var fs = Array.prototype.slice.call(arguments); return function (m) { fs.forEach(function (f) { if (f) f(m); }); }; }

  async function askGemini(raw, l) {
    if (aiBusy) return;
    aiBusy = true;
    if (input) input.disabled = true;
    if (sendButton) sendButton.disabled = true;
    var pending = say(S[l].thinking, 'bot');
    try {
      var response = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ message: raw.slice(0, 1000), history: aiHistory.slice(-6) })
      });
      var data = await response.json();
      if (!response.ok || !data.reply) throw new Error('AI request failed');
      pending.remove();
      say(data.reply, 'bot');
      aiHistory.push({ role: 'user', text: raw.slice(0, 1000) });
      aiHistory.push({ role: 'model', text: String(data.reply).slice(0, 6000) });
      aiHistory = aiHistory.slice(-6);
    } catch (error) {
      pending.remove();
      say(S[l].unavailable, 'bot');
    } finally {
      aiBusy = false;
      if (input) input.disabled = false;
      if (sendButton) sendButton.disabled = false;
      if (input) input.focus();
    }
  }

  function reply(text) {
    var raw = String(text || '').trim();
    if (!raw) return;
    var l = /[؀-ۿ]/.test(raw) ? 'ar' : lang();
    var s = S[l], n = norm(raw);
    say(raw, 'user');

    if (has(n, ['merci', 'thanks', 'thank you', 'شكرا', 'جزاك الله'])) return say(s.thanks, 'bot');
    if (has(n, ['aide', 'help', 'مساعده'])) return say(s.help, 'bot');
    if (has(n, ['annonce', 'annonces', 'announcement', 'announcements', 'news', 'اعلان', 'اعلانات'])) {
      var now = new Date().toISOString().slice(0, 10);
      var items = (window.ANNOUNCEMENTS || []).filter(function (a) { return !a.expiresAt || a.expiresAt >= now; });
      if (!items.length) return say(s.noAnnounce, 'bot');
      return say(s.announce, 'bot', function (m) {
        var ul = el('ul', 'chat-results');
        items.slice(0, 4).forEach(function (a) { ul.append(el('li', '', a[l] || a.fr || a.en || a.ar || '')); });
        m.append(ul);
      });
    }
    if (has(n, ['installer', 'install', 'application', 'app', 'تثبيت', 'تطبيق'])) {
      return say(s.install, 'bot', function (m) {
        if (installPrompt) {
          var b = el('button', 'chat-action', s.installBtn); b.type = 'button';
          b.addEventListener('click', function () { installPrompt.prompt(); installPrompt = null; b.remove(); });
          m.append(b);
        } else m.append(el('p', '', s.installHow));
      });
    }
    if (has(n, ['admin', 'administrateur', 'connexion admin', 'login', 'mot de passe', 'password', 'مشرف', 'كلمه المرور'])) return say(s.staff, 'bot');
    if (has(n, ['demande', 'demander', 'request', 'manque', 'missing', 'ajouter', 'add', 'اطلب', 'طلب', 'ينقص', 'اضافه'])) {
      return say(s.req, 'bot', actionLink(s.request, 'request.html'));
    }
    if (has(n, ['dernier', 'derniers', 'nouveau', 'nouveaux', 'recent', 'recents', 'latest', 'newest', 'new', 'جديد', 'اخر', 'احدث'])) {
      var list = allResources().slice().sort(function (a, b) { return String(b.addedAt || '').localeCompare(String(a.addedAt || '')); });
      return list.length ? say(s.latest, 'bot', resourceLinks(list, l)) : say(s.noLatest, 'bot');
    }
    if (has(n, ['salut', 'bonjour', 'bonsoir', 'hello', 'hi', 'hey', 'سلام', 'مرحبا', 'اهلا', 'السلام عليكم'])) return say(s.hello, 'bot');

    var res = search(raw);
    if (!res.filtered) return askGemini(raw, l);
    if (!res.items.length && !res.type && !res.prog && !res.sem) return askGemini(raw, l);
    if (!res.items.length) return say(s.none, 'bot', actionLink(s.request, 'request.html?q=' + encodeURIComponent(raw.slice(0, 200))));
    var more = actionLink(s.more, 'modules.html' + (res.prog ? '?programme=' + res.prog : ''));
    say(s.found, 'bot', both(resourceLinks(res.items, l), res.items.length > 5 ? more : null));
  }

  function build() {
    if (built) return; built = true;
    var l = lang(), s = S[l];
    root = el('div', 'chatbot'); root.dataset.noTranslate = '';
    launcher = el('button', 'chatbot-launcher'); launcher.type = 'button';
    launcher.setAttribute('aria-expanded', 'false'); launcher.setAttribute('aria-controls', 'chatbot-panel');
    launcher.innerHTML = '<span aria-hidden="true">💬</span> <span class="chatbot-launcher-text"></span>';
    panel = el('section', 'chatbot-panel'); panel.id = 'chatbot-panel'; panel.hidden = true;
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-labelledby', 'chatbot-title');
    var head = el('header', 'chatbot-head');
    var identity = el('div', 'chatbot-identity');
    var avatar = el('span', 'chatbot-brand-avatar', 'AI');
    var identityText = el('div', 'chatbot-identity-copy');
    var title = el('strong', '', ''); title.id = 'chatbot-title';
    var subtitle = el('small', 'chatbot-subtitle', '');
    var presence = el('span', 'chatbot-presence', '');
    identityText.append(title, subtitle, presence);
    identity.append(avatar, identityText);
    var close = el('button', 'chatbot-close', '×'); close.type = 'button';
    head.append(identity, close);
    log = el('div', 'chatbot-log'); log.setAttribute('role', 'log'); log.setAttribute('aria-live', 'polite');
    var chips = el('div', 'chatbot-chips');
    var form = el('form', 'chatbot-form'); input = el('input'); input.type = 'text'; input.maxLength = 1000; input.autocomplete = 'off';
    var send = el('button', '', ''); send.type = 'submit'; sendButton = send;
    form.append(input, send);
    panel.append(head, log, chips, form);
    root.append(launcher, panel);
    document.body.append(root);

    function labels() {
      var c = lang(), t = S[c];
      launcher.querySelector('.chatbot-launcher-text').textContent = t.open;
      title.textContent = t.title;
      subtitle.textContent = c === 'ar' ? 'مساعدك الأكاديمي الذكي' : c === 'en' ? 'Your academic study assistant' : 'Votre assistant pédagogique intelligent';
      presence.textContent = c === 'ar' ? 'متصل · جاهز للمساعدة' : c === 'en' ? 'Online · Ready to help' : 'En ligne · Prêt à vous aider';
      close.setAttribute('aria-label', t.close);
      input.placeholder = t.placeholder; input.setAttribute('aria-label', t.placeholder); send.textContent = t.send;
      panel.dir = c === 'ar' ? 'rtl' : 'ltr'; root.classList.toggle('is-rtl', c === 'ar');
      chips.replaceChildren();
      t.chips.forEach(function (label) {
        var b = el('button', 'chatbot-chip', label); b.type = 'button';
        b.addEventListener('click', function () { reply(label); });
        chips.append(b);
      });
    }
    labels();
    window.addEventListener('site-language-change', labels);

    function toggle(open) {
      panel.hidden = !open; launcher.setAttribute('aria-expanded', String(open));
      if (open) { if (!log.children.length) say(S[lang()].hello, 'bot'); input.focus(); }
      else launcher.focus();
    }
    launcher.addEventListener('click', function () { toggle(panel.hidden); });
    close.addEventListener('click', function () { toggle(false); });
    panel.addEventListener('keydown', function (e) { if (e.key === 'Escape') toggle(false); });
    form.addEventListener('submit', function (e) { e.preventDefault(); var v = input.value; input.value = ''; reply(v); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();