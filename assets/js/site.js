const categoryLabels = {
  matieres: 'Matière',
  annales: 'Annale',
  videos: 'Vidéo'
};

const programLabels = {
  'licence-1': 'L1 · Tronc commun Mathématiques + Informatique',
  'licence-2': 'L2 · Systèmes informatiques',
  'licence-3': 'L3 · Systèmes informatiques',
  'master-1-ia': 'M1 · Intelligence artificielle',
  'master-2-ia': 'M2 · Intelligence artificielle',
};

const semesterLabels = {
  'semestre-1': 'Semestre 1',
  'semestre-2': 'Semestre 2'
};

const resourceTypeLabels = {
  cours: 'Cours',
  td: 'TD',
  tp: 'TP',
  examen: 'Examen',
  correction: 'Correction',
  video: 'Vidéo'
};

const fileLabels = {
  pdf: 'PDF',
  doc: 'WORD',
  docx: 'WORD',
  mp4: 'MP4'
};

const favoritesKey = 'relizane-favorites';
function loadFavorites() {
  try { return new Set(JSON.parse(localStorage.getItem(favoritesKey) || '[]')); } catch { return new Set(); }
}
function saveFavorites(set) {
  try { localStorage.setItem(favoritesKey, JSON.stringify([...set])); } catch {}
}
const favorites = loadFavorites();

function trackResource(href, kind) {
  const payload = JSON.stringify({ href, kind });
  try {
    if (navigator.sendBeacon && navigator.sendBeacon('/api/track', new Blob([payload], { type: 'application/json' }))) return;
    fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: true }).catch(() => {});
  } catch {}
}
window.trackResource = trackResource;

function isNewResource(resource) {
  return Boolean(resource.addedAt) && Date.now() - Date.parse(resource.addedAt) < 14 * 24 * 60 * 60 * 1000;
}

function getExtension(filename = '') {
  return filename.split('.').pop().toLowerCase();
}

function getResourceType(resource) {
  return resourceTypeLabels[resource.type]
    || (resource.category === 'annales' ? 'Examen' : resource.category === 'videos' ? 'Vidéo' : 'Cours');
}

function createResourceCard(resource) {
  const card = document.createElement('article');
  card.className = 'resource-card';

  const cardTop = document.createElement('div');
  cardTop.className = 'resource-card-top';
  const type = document.createElement('span');
  type.className = 'file-type';
  type.textContent = window.t(resource.driveUrl ? 'GOOGLE DRIVE' : (fileLabels[getExtension(resource.file)] || 'FICHIER'));
  const category = document.createElement('span');
  category.className = 'resource-category';
  const semesterLabel = semesterLabels[resource.semester] || 'Semestre non précisé';
  category.textContent = `${window.t(categoryLabels[resource.category] || 'Ressource')} · ${window.t(getResourceType(resource))} · ${window.t(programLabels[resource.programme] || 'Parcours non précisé')} · ${window.t(semesterLabel)}`;
  cardTop.append(type, category);
  if (isNewResource(resource)) {
    const badge = document.createElement('span');
    badge.className = 'badge-new';
    badge.textContent = window.t('Nouveau');
    cardTop.append(badge);
  }
  const star = document.createElement('button');
  star.type = 'button';
  star.className = 'favorite-button';
  const refreshStar = () => {
    const active = favorites.has(resource.href);
    star.textContent = active ? '★' : '☆';
    star.classList.toggle('is-active', active);
    star.setAttribute('aria-pressed', String(active));
    star.setAttribute('aria-label', window.t(active ? 'Retirer des favoris' : 'Ajouter aux favoris'));
    star.title = star.getAttribute('aria-label');
  };
  star.addEventListener('click', () => {
    if (favorites.has(resource.href)) favorites.delete(resource.href); else favorites.add(resource.href);
    saveFavorites(favorites);
    refreshStar();
    window.dispatchEvent(new CustomEvent('favorites-change'));
  });
  refreshStar();
  cardTop.append(star);
  const learning = window.Learning;
  if (learning) {
    const doneButton = document.createElement('button');
    doneButton.type = 'button';
    doneButton.className = 'done-button';
    const refreshDone = () => {
      const active = learning.isDone(resource.href);
      doneButton.textContent = '✓';
      doneButton.classList.toggle('is-active', active);
      card.classList.toggle('is-done', active);
      doneButton.setAttribute('aria-pressed', String(active));
      doneButton.setAttribute('aria-label', learning.tr('Marquer comme terminé', 'Mark as done', 'تعليم كمنتهٍ'));
      doneButton.title = doneButton.getAttribute('aria-label');
    };
    doneButton.addEventListener('click', () => { learning.toggleDone(resource.href); refreshDone(); });
    refreshDone();
    cardTop.append(doneButton);
  }

  const title = document.createElement('h3');
  title.textContent = resource.title;
  card.append(cardTop, title);

  const moduleName = document.createElement('p');
  moduleName.className = 'resource-module-label';
  moduleName.textContent = `${window.t('Module')}: ${resource.module || window.t('Module non précisé')}`;
  card.append(moduleName);

  if (resource.description) {
    const description = document.createElement('p');
    description.className = 'resource-description';
    description.textContent = resource.description;
    card.append(description);
  }

  if (getExtension(resource.file) === 'mp4') {
    const video = document.createElement('video');
    video.className = 'resource-video';
    video.controls = true;
    video.preload = 'metadata';
    video.src = resource.href;
    video.setAttribute('aria-label', resource.title);
    video.addEventListener('play', () => {
      if (video.dataset.tracked) return;
      video.dataset.tracked = '1';
      trackResource(resource.href, 'open');
    });
    card.append(video);
  }

  const link = document.createElement('a');
  link.className = 'resource-link';
  link.href = resource.href;
  const extension = getExtension(resource.file);
  if (resource.driveUrl) {
    link.textContent = window.t('Ouvrir Google Drive');
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  } else if (extension === 'pdf') {
    if (window.Learning) link.href = window.Learning.viewerUrl(resource.href);
    link.textContent = window.t('Ouvrir le PDF');
    link.target = '_blank';
    link.rel = 'noopener';
  } else if (extension === 'mp4') {
    link.textContent = window.t('Télécharger la vidéo');
    link.setAttribute('download', '');
  } else {
    link.textContent = window.t('Télécharger le document');
    link.setAttribute('download', '');
  }
  link.addEventListener('click', () => trackResource(resource.href, resource.driveUrl || extension === 'pdf' ? 'open' : 'download'));
  card.append(link);
  return card;
}

document.querySelectorAll('[data-resource-list]').forEach((list) => {
  const category = list.dataset.category;
  const limit = Number(list.dataset.limit) || Infinity;
  const search = document.querySelector('[data-search]');
  const programFilter = document.querySelector('[data-program-filter]');
  const semesterFilter = document.querySelector('[data-semester-filter]');
  const count = document.querySelector('[data-result-count]');
  let allResources = Array.isArray(window.CATALOGUE) ? window.CATALOGUE : [];

  let onlyFavorites = false;
  const tools = document.querySelector('.listing-tools');
  if (tools) {
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'favorites-toggle';
    toggle.setAttribute('aria-pressed', 'false');
    toggle.innerHTML = '<span aria-hidden="true">★</span> <span>Favoris</span>';
    tools.insertBefore(toggle, count || null);
    toggle.addEventListener('click', () => {
      onlyFavorites = !onlyFavorites;
      toggle.classList.toggle('is-active', onlyFavorites);
      toggle.setAttribute('aria-pressed', String(onlyFavorites));
      render();
    });
  }
  window.addEventListener('favorites-change', () => { if (onlyFavorites) render(); });
  window.addEventListener('catalogue-updated', () => { allResources = Array.isArray(window.CATALOGUE) ? window.CATALOGUE : []; render(); });

  const requestedProgram = new URLSearchParams(window.location.search).get('programme');
  const requestedSemester = new URLSearchParams(window.location.search).get('semestre');
  if (programFilter && programLabels[requestedProgram]) {
    programFilter.value = requestedProgram;
  }
  if (semesterFilter && semesterLabels[requestedSemester]) {
    semesterFilter.value = requestedSemester;
  }

  function render() {
    const query = search?.value.trim().toLocaleLowerCase('fr') || '';
    const selectedProgram = programFilter?.value || '';
    const selectedSemester = semesterFilter?.value || '';
    const matches = allResources.filter((resource) => {
      const inCategory = !category || resource.category === category;
      const inProgram = !selectedProgram || resource.programme === selectedProgram;
      const inSemester = !selectedSemester || resource.semester === selectedSemester;
      const searchable = `${resource.title} ${resource.module || ''} ${resource.description || ''} ${window.t(programLabels[resource.programme] || '')} ${window.t(semesterLabels[resource.semester] || '')}`.toLocaleLowerCase(document.documentElement.lang);
      return inCategory && inProgram && inSemester && (!onlyFavorites || favorites.has(resource.href)) && searchable.includes(query);
    });
    const visible = matches.slice(0, limit);
    list.replaceChildren();

    if (visible.length) {
      visible.forEach((resource) => list.append(createResourceCard(resource)));
    } else {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      const title = document.createElement('h3');
      title.textContent = window.t(onlyFavorites ? 'Aucun favori pour le moment.' : query ? 'Aucun résultat pour cette recherche.' : 'Cette rubrique sera bientôt enrichie.');
      const detail = document.createElement('p');
      detail.textContent = window.t(onlyFavorites ? 'Touchez l’étoile d’une ressource pour la retrouver ici.' : 'Les nouvelles ressources apparaîtront ici dès leur publication.');
      empty.append(title, detail);
      list.append(empty);
    }

    if (count) {
      const countText = document.documentElement.lang === 'ar'
        ? `${matches.length} ${window.t('ressources')}`
        : `${matches.length} ${window.t(matches.length === 1 ? 'ressource' : 'ressources')}`;
      count.textContent = countText;
    }
    const total = document.querySelector('#resource-count');
    if (total) {
      const language = document.documentElement.lang;
      total.textContent = language === 'en'
        ? `${allResources.length} resource${allResources.length === 1 ? '' : 's'} available without an account.`
        : language === 'ar'
          ? `${allResources.length} مورد متاح دون حساب.`
          : `${allResources.length} ressource${allResources.length === 1 ? '' : 's'} consultable${allResources.length === 1 ? '' : 's'} sans compte.`;
    }
  }

  search?.addEventListener('input', render);
  programFilter?.addEventListener('change', render);
  semesterFilter?.addEventListener('change', render);
  window.addEventListener('site-language-change', render);
  render();
});

const menuToggle = document.querySelector('.menu-toggle');
const navigation = document.querySelector('.main-nav');
menuToggle?.addEventListener('click', () => {
  const isExpanded = menuToggle.getAttribute('aria-expanded') === 'true';
  menuToggle.setAttribute('aria-expanded', String(!isExpanded));
  navigation?.classList.toggle('is-open', !isExpanded);
});
const announcementBox = document.querySelector('#announcements');
function renderAnnouncements() {
  if (!announcementBox) return;
  const language = document.documentElement.lang || 'fr';
  const today = new Date().toISOString().slice(0, 10);
  const items = (Array.isArray(window.ANNOUNCEMENTS) ? window.ANNOUNCEMENTS : []).filter((item) => !item.expiresAt || item.expiresAt >= today);
  const labels = {
    fr: { important: 'Annonce importante', info: 'Information', date: 'Publié le', programme: 'Parcours' },
    en: { important: 'Important announcement', info: 'Information', date: 'Published', programme: 'Programme' },
    ar: { important: 'إعلان مهم', info: 'معلومة', date: 'تاريخ النشر', programme: 'المسار' }
  }[language] || { important: 'Annonce importante', info: 'Information', date: 'Publié le', programme: 'Parcours' };
  announcementBox.replaceChildren();
  announcementBox.hidden = items.length === 0;
  announcementBox.classList.toggle('has-announcements', items.length > 0);
  items.slice(0, 3).forEach((item) => {
    const card = document.createElement('article');
    card.className = `announcement-card${item.level === 'important' ? ' is-important' : ''}`;
    card.dir = language === 'ar' ? 'rtl' : 'ltr';
    const head = document.createElement('div');
    head.className = 'announcement-card-head';
    const icon = document.createElement('span');
    icon.className = 'announcement-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = item.level === 'important' ? '!' : 'i';
    const heading = document.createElement('strong');
    heading.className = 'announcement-label';
    heading.textContent = item.level === 'important' ? labels.important : labels.info;
    head.append(icon, heading);
    if (item.programme && programLabels[item.programme]) {
      const tag = document.createElement('span');
      tag.className = 'announcement-tag';
      tag.textContent = window.t(programLabels[item.programme]);
      head.append(tag);
    }
    const message = document.createElement('p');
    message.className = 'announcement-text';
    message.textContent = item[language] || item.fr || item.en || item.ar || '';
    card.append(head, message);
    if (item.createdAt) {
      const footer = document.createElement('footer');
      footer.className = 'announcement-card-footer';
      const date = new Date(item.createdAt);
      if (!Number.isNaN(date.getTime())) {
        const time = document.createElement('time');
        time.dateTime = date.toISOString();
        time.textContent = labels.date + ' · ' + new Intl.DateTimeFormat(language === 'ar' ? 'ar-DZ' : language === 'en' ? 'en-GB' : 'fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
        footer.append(time);
      }
      card.append(footer);
    }
    announcementBox.append(card);
  });
}
window.addEventListener('site-language-change', renderAnnouncements);
window.addEventListener('announcements-updated', renderAnnouncements);
renderAnnouncements();