# Plateforme de préparation — Université de Relizane

Plateforme universitaire conservant l'interface HTML/CSS existante, servie par Node.js et connectée à PostgreSQL sur Neon.

## Développement local

Prérequis : Node.js 20 ou supérieur.

```bash
npm install
cp .env.example .env
npm start
```

Renseignez `DATABASE_URL` dans `.env` avec la chaîne **pooled** de Neon (hôte contenant `-pooler`) pour l'application web. Ne partagez jamais cette valeur et ne la committez jamais.

## Base de données Neon

Le serveur initialise les tables applicatives `app_state` et `resources` au démarrage. Les migrations versionnées se trouvent dans `db/migrations/`. Les tables `neon_auth` sont gérées séparément et ne sont pas modifiées par le serveur.

Variables :
- `DATABASE_URL` : chaîne PostgreSQL Neon, obligatoire en production.
- `PG_POOL_MAX` : taille maximale du pool (défaut 10 ; 5 recommandé pour un petit service gratuit).
- `PGSSL=true` : activer TLS explicitement si nécessaire. La chaîne Neon inclut normalement `sslmode=require`.

Les magasins administratifs historiques sont conservés dans `app_state` sous forme JSONB pour assurer la compatibilité. Les fichiers locaux sous `data/` ne sont pas versionnés. Si vous en possédez une copie, importez-les depuis un environnement sûr avec `npm run db:import`. L'import ne remplace pas les clés déjà présentes.

## Déploiement gratuit avec Render + Neon

Ce dépôt ne crée **pas** une base Render payante : PostgreSQL est fourni par votre projet Neon existant. Le Blueprint crée uniquement un Web Service Render sur le plan Free.

1. Dans Render, créez un **New Blueprint Instance** depuis ce dépôt et choisissez la branche `deployment/free-render-neon`.
2. À la demande de Render, renseignez `DATABASE_URL` avec la chaîne pooled de Neon pour la branche `production`, base `neondb`. Ajoutez-la comme variable secrète ; ne la placez pas dans GitHub.
3. Déployez, puis vérifiez `/`, `/api/public/catalogue`, `/api/public/announcements` et `/api/public/exams`.
4. Testez l'authentification administrateur et les téléversements avant d'ouvrir le site au public.

### Limites du plan gratuit Render

- Le service peut s'endormir après une période d'inactivité et le premier accès peut être lent.
- Le disque persistant n'est pas inclus : les fichiers téléversés sur le système local peuvent disparaître lors d'un redéploiement ou redémarrage. Ne comptez pas sur le stockage local pour conserver les documents en production.
- Les sessions administrateur sont en mémoire et disparaissent au redémarrage ; une seule instance est à utiliser.
- Les données PostgreSQL restent sur Neon, indépendamment du cycle de vie du service Render.

Les favoris et la progression d'apprentissage des étudiants restent stockés dans le navigateur.

## API publique

- `GET /api/public/catalogue`
- `GET /api/public/announcements`
- `GET /api/public/exams`

L'interface actuelle charge ces données depuis les API sans refonte visuelle.
