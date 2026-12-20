# Plateforme de préparation — Université de Relizane

Plateforme de consultation de cours, annales, vidéos et ressources de préparation aux examens et au concours de doctorat. Le serveur Node.js fournit les API d'administration et sert également les pages statiques.

## Parcours

- Licence 1 — Tronc commun Mathématiques + Informatique
- Licence 2 — Systèmes informatiques
- Licence 3 — Systèmes informatiques
- Master 1 — Intelligence artificielle
- Master 2 — Intelligence artificielle

Chaque parcours comprend un Semestre 1 et un Semestre 2.

## Développement local

Prérequis : Node.js 20 ou supérieur.

```bash
npm install
npm start
```

Ouvrir ensuite `http://localhost:4173`. Sans `DATABASE_URL`, le serveur conserve le mode JSON local historique (développement uniquement).

## PostgreSQL

Définir `DATABASE_URL` dans l'environnement du serveur. Au démarrage, l'application crée la table de compatibilité `app_state` et utilise PostgreSQL pour persister les magasins administratifs (comptes, activité, visiteurs, statistiques, annonces, demandes, examens et messages). Les fichiers JSON locaux existants sont importés automatiquement dans PostgreSQL au premier accès si la clé correspondante n'existe pas encore en base.

La migration SQL initiale est dans `db/migrations/001_app_state.sql`.

Pour importer explicitement les fichiers JSON présents dans le dossier `data/` :

```bash
DATABASE_URL="postgresql://..." npm run db:import
```

L'import est non destructif : les clés déjà présentes dans PostgreSQL ne sont pas écrasées. Faites une sauvegarde de vos fichiers JSON avant toute migration.

Variables :
- `DATABASE_URL` : chaîne de connexion PostgreSQL (obligatoire en production).
- `PG_POOL_MAX` : nombre maximal de connexions (défaut : 10).
- `PGSSL=true` : active TLS PostgreSQL si votre fournisseur l'exige.
- `NODE_ENV=production` : active notamment l'attribut `Secure` des cookies.

## Déploiement Render

Le fichier `render.yaml` décrit le service web Node.js, la base PostgreSQL et un disque persistant de 1 Go monté sur `fichiers/` pour conserver les documents téléversés.

1. Poussez cette branche sur GitHub et choisissez **New > Blueprint** dans Render.
2. Sélectionnez ce dépôt et validez les ressources décrites dans `render.yaml`.
3. Attendez la création de PostgreSQL et le premier déploiement.
4. Vérifiez l'URL du service et la page `/admin-login.html`.
5. Configurez les secrets et vérifiez le compte administrateur avant d'ouvrir l'accès public.

**Important pour la mise en production :** les magasins applicatifs sont actuellement stockés sous forme de documents JSONB par domaine dans PostgreSQL afin de préserver la logique métier existante. Il s'agit d'une couche de transition compatible, pas encore d'un schéma relationnel normalisé. Les sessions administrateur restent en mémoire du processus et sont invalidées lors d'un redémarrage. Prévoir leur migration vers un stockage PostgreSQL partagé avant d'activer plusieurs instances ou d'exiger des sessions persistantes. Les fichiers téléversés sont conservés sur le disque Render ; ne retirez pas ce disque sans avoir migré les fichiers vers un stockage objet.

Ne placez jamais de mot de passe, de fichier `.env` ou de chaîne `DATABASE_URL` dans Git.


## Dynamic public content

The existing HTML/CSS layout remains the frontend. The Node.js server now exposes read-only public endpoints used by the browser:

- `GET /api/public/catalogue` — resources loaded from PostgreSQL.
- `GET /api/public/announcements` — currently active announcements.
- `GET /api/public/exams` — upcoming exam dates.

The catalogue is stored in the normalized PostgreSQL `resources` table (with a JSONB metadata column to preserve the current resource model). On the first database-backed read, the current `assets/js/catalogue.js` catalogue is imported once. Subsequent admin edits are written to PostgreSQL. The static catalogue remains as a local-development/bootstrap fallback.

The public pages fetch these endpoints and refresh their existing resource, announcement, and exam views without changing their HTML/CSS design. Student favorites and learning progress remain browser-local by design; they are not accounts or server-side student profiles.
