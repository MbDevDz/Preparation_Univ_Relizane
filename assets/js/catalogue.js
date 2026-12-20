window.CATALOGUE = window.CATALOGUE || [];
fetch('/api/public/catalogue', { headers: { Accept: 'application/json' } })
  .then((response) => {
    if (!response.ok) throw new Error('Catalogue indisponible');
    return response.json();
  })
  .then((items) => {
    if (!Array.isArray(items)) throw new Error('Format du catalogue invalide');
    window.CATALOGUE = items;
    window.dispatchEvent(new CustomEvent('catalogue-updated'));
  })
  .catch((error) => console.warn('Chargement du catalogue dynamique impossible :', error.message));
