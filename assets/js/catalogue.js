window.CATALOGUE = [
  {
    "title": "ml",
    "category": "matieres",
    "programme": "master-1-ia",
    "description": "machine learning course",
    "file": "Course 01.pdf",
    "href": "fichiers/matieres/Course%2001.pdf",
    "module": "Machine Learning",
    "type": "cours",
    "semester": "semestre-1",
    "updatedAt": "2026-12-12T19:05:19.705Z"
  }
];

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
