window.ANNOUNCEMENTS = window.ANNOUNCEMENTS || [];
fetch('/api/public/announcements', { headers: { Accept: 'application/json' } })
  .then((response) => { if (!response.ok) throw new Error('Annonces indisponibles'); return response.json(); })
  .then((items) => {
    if (!Array.isArray(items)) return;
    window.ANNOUNCEMENTS = items;
    window.dispatchEvent(new CustomEvent('announcements-updated'));
  })
  .catch((error) => console.warn('Chargement des annonces impossible :', error.message));
