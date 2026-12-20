window.EXAMS = window.EXAMS || [];
fetch('/api/public/exams', { headers: { Accept: 'application/json' } })
  .then((response) => { if (!response.ok) throw new Error('Calendrier indisponible'); return response.json(); })
  .then((items) => {
    if (!Array.isArray(items)) return;
    window.EXAMS = items;
    window.dispatchEvent(new CustomEvent('exams-updated'));
  })
  .catch((error) => console.warn('Chargement des examens impossible :', error.message));
