const http = require('node:http');
const path = require('node:path');
const { constants, createReadStream, createWriteStream, promises: fs } = require('node:fs');
const { createHash, randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual } = require('node:crypto');
const zlib = require('node:zlib');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { Pool } = require('pg');
const { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand, CopyObjectCommand } = require('@aws-sdk/client-s3');

const rootDirectory = __dirname;
const host = '0.0.0.0';
const port = Number(process.env.PORT || 4173);
const maximumFileSize = 1024 * 1024 * 1024;
const adminUsername = 'Admin48Dz';
const adminPasswordSalt = Buffer.from('8b1719aa69b89ff14f3bf274817800e4', 'hex');
const adminPasswordHash = Buffer.from('d106bd7b9b65b6e4d0cdb1fb72318f19da402c29631dc4149517f63cb9b10d539c884230cfa2a39dd65f4a664799523c52f780ec9f62c4fa218d7c1f72bf01e0', 'hex');
const sessionCookieName = 'relizane_admin_session';
const sessionLifetimeMs = 8 * 60 * 60 * 1000;
const maximumLoginAttempts = 5;
const loginLockMs = 15 * 60 * 1000;
const dataDirectory = path.join(rootDirectory, 'data');
const adminsPath = path.join(dataDirectory, 'admins.json');
const activityPath = path.join(dataDirectory, 'activity.json');
const visitorsPath = path.join(dataDirectory, 'visitors.json');
const statsPath = path.join(dataDirectory, 'stats.json');
const announcementsPath = path.join(dataDirectory, 'announcements.json');
const pendingPath = path.join(dataDirectory, 'pending.json');
const requestsPath = path.join(dataDirectory, 'requests.json');
const pendingDirectory = path.join(dataDirectory, 'pending');
const examsPath = path.join(dataDirectory, 'exams.json');
const messagesPath = path.join(dataDirectory, 'messages.json');
const backupsDirectory = path.join(dataDirectory, 'backups');
const temporaryDirectory = path.join(dataDirectory, 'tmp');
const publicExamsPath = path.join(rootDirectory, 'assets', 'js', 'exams.js');
const examKinds = new Set(['examen', 'rattrapage', 'controle', 'tp']);
const requestAttempts = new Map();
const maximumRequestsPerHour = 5;
const publicAnnouncementsPath = path.join(rootDirectory, 'assets', 'js', 'announcements.js');
const accountFailures = new Map();
const maximumAccountFailures = 5;
const maximumBackupBytes = 40 * 1024 * 1024;
const uploadFolders = new Set(['matieres', 'annales', 'videos']);
const programmes = new Set(['licence-1', 'licence-2', 'licence-3', 'master-1-ia', 'master-2-ia']);
const programmeNames = {
  'licence-1': 'L1 · Tronc commun Mathématiques + Informatique',
  'licence-2': 'L2 · Systèmes informatiques',
  'licence-3': 'L3 · Systèmes informatiques',
  'master-1-ia': 'M1 · Intelligence artificielle',
  'master-2-ia': 'M2 · Intelligence artificielle'
};
const semesters = new Set(['semestre-1', 'semestre-2']);
const resourceTypes = new Set(['cours', 'td', 'tp', 'examen', 'correction', 'video']);
const allowedExtensions = new Set(['.pdf', '.doc', '.docx', '.mp4']);
const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.png': 'image/png',
  '.pdf': 'application/pdf',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json; charset=utf-8'
};

let uploadQueue = Promise.resolve();
const sessions = new Map();
const loginAttempts = new Map();
let adminStore;
let activityStore;
let visitorStore;
let statsStore;
let announcementStore;
let pendingStore;
let examStore;
let messageStore;
let requestStore;
let databasePool = null;
const r2Configured = Boolean(process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_BUCKET_NAME);
const r2Client = r2Configured ? new S3Client({
  region: process.env.R2_REGION || 'auto',
  endpoint: process.env.R2_ENDPOINT || `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY }
}) : null;
function r2KeyFromHref(href) {
  let decoded = String(href || '');
  try { decoded = decodeURIComponent(decoded); } catch { /* accept an already-decoded path */ }
  const value = decoded.replaceAll('\\', '/').replace(/^\/+/, '');
  const parts = value.split('/');
  return parts.length === 3 && parts[0] === 'fichiers' && uploadFolders.has(parts[1]) && parts[2] && !['.','..'].includes(parts[2]) ? value : null;
}
async function putR2File(filePath, key, contentType) {
  if (!r2Client) return false;
  const stat = await fs.stat(filePath);
  await r2Client.send(new PutObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key, Body: createReadStream(filePath), ContentLength: stat.size, ContentType: contentType || 'application/octet-stream' }));
  return true;
}
async function deleteR2Object(key) {
  if (r2Client && key) await r2Client.send(new DeleteObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key }));
}
async function copyR2Object(sourceKey, destinationKey) {
  if (!r2Client) return;
  await r2Client.send(new CopyObjectCommand({
    Bucket: process.env.R2_BUCKET_NAME, Key: destinationKey,
    CopySource: `/${process.env.R2_BUCKET_NAME}/${sourceKey}`
  }));
}

async function migrateLocalResourcesToR2() {
  if (!r2Client) {
    console.warn('Cloudflare R2 non configuré : les fichiers restent sur le stockage local (non persistant sur Render).');
    return;
  }
  const catalogue = await readCatalogue();
  let migrated = 0;
  for (const resource of catalogue) {
    const key = r2KeyFromHref(resource.href);
    if (!key) continue;
    try {
      await r2Client.send(new HeadObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key }));
      continue;
    } catch (error) {
      if (!['NotFound', 'NoSuchKey', '404'].includes(error.name) && error.$metadata?.httpStatusCode !== 404) {
        console.warn('Vérification R2 impossible pour', key, error.message);
        continue;
      }
    }
    const localPath = managedPath(resource);
    if (!localPath) continue;
    try {
      await fs.access(localPath);
      await putR2File(localPath, key, contentTypes[path.extname(resource.file).toLowerCase()]);
      migrated += 1;
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Migration R2 ignorée pour', resource.file, error.message);
    }
  }
  console.log(`Migration locale vers R2 terminée : ${migrated} fichier(s) transféré(s).`);
}

async function initializeDatabase() {
  if (!process.env.DATABASE_URL) {
    console.warn('DATABASE_URL absent : stockage JSON local activé (développement uniquement).');
    return;
  }
  databasePool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.PG_POOL_MAX || 10),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : undefined
  });
  databasePool.on('error', (error) => console.error('Erreur PostgreSQL inattendue :', error.message));
  await databasePool.query(`
    CREATE TABLE IF NOT EXISTS app_state (
      store_key TEXT PRIMARY KEY,
      payload JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await databasePool.query(`
    CREATE TABLE IF NOT EXISTS resources (
      href TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL, programme TEXT NOT NULL,
      semester TEXT, module TEXT, resource_type TEXT, description TEXT, file_name TEXT,
      position INTEGER NOT NULL DEFAULT 0, metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await databasePool.query('CREATE INDEX IF NOT EXISTS resources_programme_idx ON resources (programme, semester)');
  await databasePool.query('CREATE INDEX IF NOT EXISTS resources_category_idx ON resources (category)');
  await databasePool.query(`CREATE TABLE IF NOT EXISTS quiz_assessments (id UUID PRIMARY KEY, programme TEXT NOT NULL, semester TEXT NOT NULL, module TEXT NOT NULL, title TEXT NOT NULL, language TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', payload JSONB NOT NULL, created_by TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), published_at TIMESTAMPTZ)`);
  await databasePool.query('CREATE INDEX IF NOT EXISTS quiz_assessments_scope_idx ON quiz_assessments (programme, semester, status)');
  await databasePool.query(`CREATE TABLE IF NOT EXISTS quiz_attempts (id UUID PRIMARY KEY, quiz_id UUID NOT NULL REFERENCES quiz_assessments(id) ON DELETE CASCADE, answers JSONB NOT NULL, score NUMERIC NOT NULL, total NUMERIC NOT NULL, submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await databasePool.query('SELECT 1');
  console.log('Connexion PostgreSQL établie.');
}

function getDatabaseStoreKey(filePath) {
  if (!databasePool || path.dirname(filePath) !== dataDirectory || path.extname(filePath) !== '.json') return null;
  return path.basename(filePath, '.json');
}

function sendJson(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

function parseCookies(request) {
  return Object.fromEntries((request.headers.cookie || '').split(';').map((part) => {
    const separator = part.indexOf('=');
    return separator < 0 ? ['', ''] : [part.slice(0, separator).trim(), part.slice(separator + 1).trim()];
  }).filter(([name]) => name));
}

function getSession(request) {
  const token = parseCookies(request)[sessionCookieName];
  if (!token) {
    return null;
  }
  const session = sessions.get(token);
  if (!session || session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return token;
}

function getSessionAdmin(request) {
  const token = getSession(request);
  if (!token || !adminStore) return null;
  const admin = adminStore.admins.find((account) => account.id === sessions.get(token)?.adminId) || null;
  return admin?.status === 'approved' ? admin : null;
}

function sameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  const allowed = [
    `http://${host}:${port}`,
    `http://localhost:${port}`,
    `http://127.0.0.1:${port}`
  ];
  if (process.env.RENDER_EXTERNAL_URL) allowed.push(process.env.RENDER_EXTERNAL_URL);
  return allowed.includes(origin);
}

function constantTimeStringMatch(actualValue, expectedValue) {
  const actual = Buffer.from(String(actualValue));
  const expected = Buffer.from(expectedValue);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function verifyPassword(password, saltHex, hashHex) {
  const expectedHash = Buffer.from(hashHex, 'hex');
  const candidateHash = scryptSync(String(password || ''), Buffer.from(saltHex, 'hex'), expectedHash.length);
  return candidateHash.length === expectedHash.length && timingSafeEqual(candidateHash, expectedHash);
}

function makePasswordRecord(password) {
  const salt = randomBytes(16);
  return { passwordSalt: salt.toString('hex'), passwordHash: scryptSync(String(password), salt, 64).toString('hex') };
}

async function writeJsonAtomic(filePath, data) {
  const storeKey = getDatabaseStoreKey(filePath);
  if (storeKey) {
    await databasePool.query(
      `INSERT INTO app_state (store_key, payload, updated_at) VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (store_key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
      [storeKey, JSON.stringify(data)]
    );
  }
  const temporaryPath = `${filePath}.${randomUUID()}.tmp`;
  await fs.writeFile(temporaryPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  await fs.rename(temporaryPath, filePath);
}

async function readJsonFile(filePath, fallback) {
  const storeKey = getDatabaseStoreKey(filePath);
  if (storeKey) {
    const stored = await databasePool.query('SELECT payload FROM app_state WHERE store_key = $1', [storeKey]);
    if (stored.rowCount) return stored.rows[0].payload;
  }
  try {
    const localData = JSON.parse(await fs.readFile(filePath, 'utf8'));
    if (storeKey) {
      await databasePool.query(
        `INSERT INTO app_state (store_key, payload, updated_at) VALUES ($1, $2::jsonb, NOW()) ON CONFLICT (store_key) DO NOTHING`,
        [storeKey, JSON.stringify(localData)]
      );
    }
    return localData;
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function initializePrivateStores() {
  await fs.mkdir(dataDirectory, { recursive: true, mode: 0o700 });
  adminStore = await readJsonFile(adminsPath, null);
  if (!adminStore) {
    adminStore = {
      admins: [{
        id: 'principal',
        username: adminUsername,
        passwordSalt: adminPasswordSalt.toString('hex'),
        passwordHash: adminPasswordHash.toString('hex'),
        role: 'principal',
        programme: null,
        status: 'approved',
        profile: { fullName: 'Administrateur principal', age: null, nin: '' },
        createdAt: new Date().toISOString(),
        approvedAt: new Date().toISOString()
      }]
    };
    await writeJsonAtomic(adminsPath, adminStore);
  }
  activityStore = await readJsonFile(activityPath, { entries: [] });
  visitorStore = await readJsonFile(visitorsPath, { days: {}, visitorIds: [] });
  if (!Array.isArray(visitorStore.visitorIds)) {
    visitorStore.visitorIds = [...new Set(Object.values(visitorStore.days || {}).flatMap((day) => day.visitorIds || []))];
  }
  statsStore = await readJsonFile(statsPath, { resources: {} });
  announcementStore = await readJsonFile(announcementsPath, { items: [] });
  pendingStore = await readJsonFile(pendingPath, { items: [] });
  requestStore = await readJsonFile(requestsPath, { items: [] });
  if (!Array.isArray(pendingStore.items)) pendingStore = { items: [] };
  if (!Array.isArray(requestStore.items)) requestStore = { items: [] };
  examStore = await readJsonFile(examsPath, { items: [] });
  messageStore = await readJsonFile(messagesPath, { items: [] });
  if (!Array.isArray(examStore.items)) examStore = { items: [] };
  if (!Array.isArray(messageStore.items)) messageStore = { items: [] };
  await fs.mkdir(pendingDirectory, { recursive: true, mode: 0o700 });
  await fs.mkdir(backupsDirectory, { recursive: true, mode: 0o700 });
  await fs.rm(temporaryDirectory, { recursive: true, force: true });
  await fs.mkdir(temporaryDirectory, { recursive: true, mode: 0o700 });
  await writePublicExams();
  try {
    await fs.access(publicAnnouncementsPath);
  } catch {
    await writePublicAnnouncements();
  }
}

async function writePublicAnnouncements() {
  // Public clients load announcements from the Node.js API; do not overwrite the API client script.
}

async function logActivity(admin, action, details = {}) {
  if (!activityStore) return;
  activityStore.entries.unshift({
    id: randomUUID(),
    timestamp: new Date().toISOString(),
    adminId: admin.id,
    username: admin.username,
    fullName: admin.profile?.fullName || admin.username,
    role: admin.role,
    programme: admin.programme,
    action,
    details
  });
  activityStore.entries.length = Math.min(activityStore.entries.length, 2000);
  await writeJsonAtomic(activityPath, activityStore);
}

function publicAdmin(admin, includePrivate = false) {
  const result = {
    id: admin.id,
    username: admin.username,
    role: admin.role,
    programme: admin.programme,
    status: admin.status,
    profile: { fullName: admin.profile?.fullName || '', age: admin.profile?.age ?? null },
    createdAt: admin.createdAt,
    approvedAt: admin.approvedAt || null,
    mustChangePassword: Boolean(admin.mustChangePassword)
  };
  if (includePrivate) result.profile.nin = admin.profile?.nin || '';
  return result;
}

function requirePrincipal(request, response) {
  const admin = getSessionAdmin(request);
  if (!admin || admin.role !== 'principal') {
    sendJson(response, 403, { error: 'Cette action est réservée à l’administrateur principal.' });
    return null;
  }
  return admin;
}

function getVisitorSummary() {
  const days = Object.values(visitorStore?.days || {});
  const todayKey = new Date().toISOString().slice(0, 10);
  const today = visitorStore?.days?.[todayKey] || { visitorIds: [], pageViews: {} };
  const allPageViews = {};
  for (const day of days) {
    for (const [page, count] of Object.entries(day.pageViews || {})) {
      allPageViews[page] = (allPageViews[page] || 0) + count;
    }
  }
  return {
    todayUniqueVisitors: today.visitorIds?.length || 0,
    totalUniqueVisitors: visitorStore?.visitorIds?.length || new Set(days.flatMap((day) => day.visitorIds || [])).size,
    todayPageViews: Object.values(today.pageViews || {}).reduce((sum, count) => sum + count, 0),
    pageViews: allPageViews,
    daily: Array.from({ length: 30 }, (_, index) => {
      const date = new Date(Date.now() - (29 - index) * 86400000).toISOString().slice(0, 10);
      const day = visitorStore?.days?.[date];
      return { date, visitors: day?.visitorIds?.length || 0, views: Object.values(day?.pageViews || {}).reduce((sum, count) => sum + count, 0) };
    })
  };
}

async function handleVisitorCount(request, response) {
  if (!sameOrigin(request)) {
    sendJson(response, 403, { error: 'Origine refusée.' });
    request.resume();
    return;
  }
  try {
    const body = await readJsonBody(request, 1024);
    const allowedPages = new Set(['/', '/index.html', '/matieres.html', '/annales.html', '/videos.html', '/modules.html', '/request.html', '/calendar.html', '/viewer.html']);
    const page = allowedPages.has(body.page) ? body.page : '/index.html';
    const cookies = parseCookies(request);
    let visitorId = cookies.relizane_visitor;
    const isNewVisitor = !visitorId || !/^[a-f0-9-]{36}$/i.test(visitorId);
    if (isNewVisitor) visitorId = randomUUID();

    const dayKey = new Date().toISOString().slice(0, 10);
    const day = visitorStore.days[dayKey] || { visitorIds: [], pageViews: {} };
    if (!day.visitorIds.includes(visitorId)) day.visitorIds.push(visitorId);
    if (!visitorStore.visitorIds.includes(visitorId)) visitorStore.visitorIds.push(visitorId);
    day.pageViews[page] = (day.pageViews[page] || 0) + 1;
    if (!Array.isArray(day.hours) || day.hours.length !== 24) day.hours = new Array(24).fill(0);
    day.hours[new Date().getHours()] += 1;
    visitorStore.days[dayKey] = day;
    await writeJsonAtomic(visitorsPath, visitorStore);

    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
    if (isNewVisitor) headers['Set-Cookie'] = `relizane_visitor=${visitorId}; SameSite=Lax; Path=/; Max-Age=31536000${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`;
    response.writeHead(200, headers);
    response.end(JSON.stringify({ recorded: true }));
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

const programmeShortNames = { 'licence-1': 'l1', 'licence-2': 'l2', 'licence-3': 'l3', 'master-1-ia': 'm1', 'master-2-ia': 'm2' };

function generatePassword(length = 16) {
  const groups = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%*?-_'];
  const all = groups.join('');
  const chars = groups.map((group) => group[randomInt(group.length)]);
  while (chars.length < length) chars.push(all[randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

function generateUsername(programme) {
  for (;;) {
    const candidate = `${programmeShortNames[programme]}-${randomBytes(3).toString('hex')}`;
    if (!adminStore.admins.some((admin) => admin.username.toLowerCase() === candidate)) return candidate;
  }
}

function endSessionsOf(adminId) {
  for (const [token, session] of sessions.entries()) {
    if (session.adminId === adminId) sessions.delete(token);
  }
}

async function handleAdminManagement(request, response, requestUrl) {
  const principal = requirePrincipal(request, response);
  if (!principal) return;

  if (requestUrl.pathname === '/api/admins' && request.method === 'GET') {
    sendJson(response, 200, {
      admins: adminStore.admins.map((admin) => publicAdmin(admin, true)),
      programmes: programmeNames
    });
    return;
  }

  if (requestUrl.pathname === '/api/admins' && request.method === 'POST') {
    if (!sameOrigin(request)) {
      sendJson(response, 403, { error: 'Origine refusée.' });
      request.resume();
      return;
    }
    try {
      const body = await readJsonBody(request, 16 * 1024);
      const fullName = String(body.fullName || '').trim();
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      const programme = String(body.programme || '');
      const age = Number(body.age);
      const nin = String(body.nin || '').trim();
      if (fullName.length < 2 || fullName.length > 120 || !Number.isInteger(age) || age < 18 || age > 100
        || !programmes.has(programme) || !/^[A-Za-z0-9._-]{3,32}$/.test(username) || password.length < 12
        || (nin && !/^[0-9]{10,20}$/.test(nin))) {
        sendJson(response, 400, { error: 'Vérifiez nom, âge (18+), NIN (chiffres), identifiant (3–32 caractères), mot de passe (12+ caractères) et parcours.' });
        return;
      }
      if (adminStore.admins.some((admin) => admin.username.toLowerCase() === username.toLowerCase())) {
        sendJson(response, 409, { error: 'Cet identifiant est déjà utilisé.' });
        return;
      }
      if (adminStore.admins.some((admin) => admin.role === 'programme' && admin.programme === programme && ['pending', 'approved'].includes(admin.status))) {
        sendJson(response, 409, { error: 'Ce parcours possède déjà un administrateur en attente ou approuvé.' });
        return;
      }

      const passwordRecord = makePasswordRecord(password);
      const account = {
        id: randomUUID(), username, ...passwordRecord, role: 'programme', programme, status: 'pending', mustChangePassword: true,
        profile: { fullName, age, nin }, createdAt: new Date().toISOString(), approvedAt: null
      };
      adminStore.admins.push(account);
      await writeJsonAtomic(adminsPath, adminStore);
      await logActivity(principal, 'admin_created_pending', { targetAdminId: account.id, targetUsername: username, programme });
      sendJson(response, 201, { admin: publicAdmin(account, true) });
    } catch (error) {
      sendJson(response, error.statusCode || 400, { error: error.message });
    }
    return;
  }

  if (requestUrl.pathname === '/api/admins/generate' && request.method === 'POST') {
    if (!sameOrigin(request)) {
      sendJson(response, 403, { error: 'Origine refusée.' });
      request.resume();
      return;
    }
    try {
      const body = await readJsonBody(request, 1024).catch(() => ({}));
      const approveNow = body.approve === true;
      const free = [...programmes].filter((programme) => !adminStore.admins.some((admin) => admin.role === 'programme' && admin.programme === programme && ['pending', 'approved'].includes(admin.status)));
      if (!free.length) {
        sendJson(response, 409, { error: 'Tous les parcours ont déjà un administrateur. Utilisez « Nouveau mot de passe » pour régénérer un accès.' });
        return;
      }
      const created = [];
      for (const programme of free) {
        const username = generateUsername(programme);
        const password = generatePassword();
        const account = {
          id: randomUUID(), username, ...makePasswordRecord(password), role: 'programme', programme, mustChangePassword: true,
          status: approveNow ? 'approved' : 'pending',
          profile: { fullName: `Administrateur ${programmeShortNames[programme].toUpperCase()}`, age: null, nin: '' },
          createdAt: new Date().toISOString(), approvedAt: approveNow ? new Date().toISOString() : null
        };
        adminStore.admins.push(account);
        created.push({ id: account.id, programme, programmeName: programmeNames[programme], username, password, status: account.status });
      }
      await writeJsonAtomic(adminsPath, adminStore);
      await logActivity(principal, 'admins_generated', { count: created.length, programmes: created.map((item) => item.programme), approved: approveNow });
      sendJson(response, 201, { generated: created });
    } catch (error) {
      sendJson(response, error.statusCode || 400, { error: error.message });
    }
    return;
  }

  const resetAction = requestUrl.pathname.match(/^\/api\/admins\/([a-f0-9-]+)\/reset$/i);
  if (resetAction && request.method === 'POST') {
    if (!sameOrigin(request)) {
      sendJson(response, 403, { error: 'Origine refusée.' });
      return;
    }
    const target = adminStore.admins.find((admin) => admin.id === resetAction[1] && admin.role === 'programme' && ['pending', 'approved'].includes(admin.status));
    if (!target) {
      sendJson(response, 404, { error: 'Administrateur introuvable.' });
      return;
    }
    const password = generatePassword();
    Object.assign(target, makePasswordRecord(password));
    target.mustChangePassword = true;
    endSessionsOf(target.id);
    await writeJsonAtomic(adminsPath, adminStore);
    await logActivity(principal, 'admin_password_reset', { targetAdminId: target.id, targetUsername: target.username, programme: target.programme });
    sendJson(response, 200, { credential: { id: target.id, programme: target.programme, programmeName: programmeNames[target.programme], username: target.username, password, status: target.status } });
    return;
  }

  const adminAction = requestUrl.pathname.match(/^\/api\/admins\/([a-f0-9-]+)\/(approve|reject|revoke)$/i);
  if (adminAction && request.method === 'POST') {
    if (!sameOrigin(request)) {
      sendJson(response, 403, { error: 'Origine refusée.' });
      return;
    }
    const target = adminStore.admins.find((admin) => admin.id === adminAction[1] && admin.role === 'programme');
    const action = adminAction[2];
    if (!target || (action === 'approve' && target.status !== 'pending')
      || (action === 'reject' && target.status !== 'pending')
      || (action === 'revoke' && target.status !== 'approved')) {
      sendJson(response, 404, { error: 'Demande admin introuvable ou déjà traitée.' });
      return;
    }
    if (action === 'approve') {
      target.status = 'approved';
      target.approvedAt = new Date().toISOString();
    } else if (action === 'reject') {
      adminStore.admins = adminStore.admins.filter((admin) => admin.id !== target.id);
    } else {
      target.status = 'revoked';
      target.revokedAt = new Date().toISOString();
      for (const [token, session] of sessions.entries()) {
        if (session.adminId === target.id) sessions.delete(token);
      }
    }
    await writeJsonAtomic(adminsPath, adminStore);
    await logActivity(principal, `admin_${action}${action === 'revoke' ? 'd' : action === 'approve' ? 'd' : 'ed'}`, { targetAdminId: target.id, targetUsername: target.username, programme: target.programme });
    sendJson(response, 200, { success: true, admin: publicAdmin(target, true) });
    return;
  }

  sendJson(response, 404, { error: 'Route admin introuvable.' });
}

async function handleProfile(request, response) {
  const admin = getSessionAdmin(request);
  if (!admin) {
    sendJson(response, 401, { error: 'Connexion administrateur requise.' });
    return;
  }
  if (request.method === 'GET') {
    sendJson(response, 200, { admin: publicAdmin(admin, true) });
    return;
  }
  if (request.method !== 'PATCH' || !sameOrigin(request)) {
    sendJson(response, request.method === 'PATCH' ? 403 : 405, { error: 'Action non autorisée.' });
    request.resume();
    return;
  }
  try {
    const body = await readJsonBody(request, 16 * 1024);
    const newUsername = String(body.username || admin.username).trim();
    const fullName = String(body.fullName ?? admin.profile.fullName).trim();
    const age = body.age === '' || body.age == null ? null : Number(body.age);
    const nin = String(body.nin ?? admin.profile.nin ?? '').trim();
    const newPassword = String(body.newPassword || '');
    const currentPassword = String(body.currentPassword || '');
    if (!/^[A-Za-z0-9._-]{3,32}$/.test(newUsername) || fullName.length < 2 || fullName.length > 120
      || (age !== null && (!Number.isInteger(age) || age < 18 || age > 100)) || (nin && !/^[0-9]{10,20}$/.test(nin))) {
      sendJson(response, 400, { error: 'Vérifiez le nom complet, l’âge, le NIN et l’identifiant.' });
      return;
    }
    if (adminStore.admins.some((other) => other.id !== admin.id && other.username.toLowerCase() === newUsername.toLowerCase())) {
      sendJson(response, 409, { error: 'Cet identifiant est déjà utilisé.' });
      return;
    }
    if (newUsername !== admin.username || newPassword) {
      if (!verifyPassword(currentPassword, admin.passwordSalt, admin.passwordHash)) {
        sendJson(response, 401, { error: 'Mot de passe actuel incorrect.' });
        return;
      }
      if (newPassword && newPassword === currentPassword) {
        sendJson(response, 400, { error: 'Le nouveau mot de passe doit être différent de l’actuel.' });
        return;
      }
      if (newPassword && newPassword.length < 12) {
        sendJson(response, 400, { error: 'Le nouveau mot de passe doit contenir au moins 12 caractères.' });
        return;
      }
    }
    const previousUsername = admin.username;
    admin.username = newUsername;
    admin.profile = { fullName, age, nin };
    if (newPassword) {
      Object.assign(admin, makePasswordRecord(newPassword));
      admin.mustChangePassword = false;
    }
    await writeJsonAtomic(adminsPath, adminStore);
    await logActivity(admin, 'profile_updated', { usernameChanged: previousUsername !== newUsername, passwordChanged: Boolean(newPassword) });
    sendJson(response, 200, { admin: publicAdmin(admin, true) });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

async function readJsonBody(request, maximumBytes = 4096) {
  const chunks = [];
  let bytesRead = 0;
  for await (const chunk of request) {
    bytesRead += chunk.length;
    if (bytesRead > maximumBytes) {
      throw Object.assign(new Error('Requête trop volumineuse.'), { statusCode: 413 });
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('Requête de connexion invalide.'), { statusCode: 400 });
  }
}

function loginLockFor(clientAddress) {
  const attempt = loginAttempts.get(clientAddress);
  if (!attempt || attempt.lockedUntil <= Date.now()) {
    if (attempt) {
      loginAttempts.delete(clientAddress);
    }
    return null;
  }
  return attempt;
}

function registerFailedLogin(clientAddress) {
  const attempt = loginAttempts.get(clientAddress) || { failures: 0, lockedUntil: 0 };
  attempt.failures += 1;
  if (attempt.failures >= maximumLoginAttempts) {
    attempt.lockedUntil = Date.now() + loginLockMs;
  }
  loginAttempts.set(clientAddress, attempt);
}

async function handleLogin(request, response) {
  if (!sameOrigin(request)) {
    sendJson(response, 403, { error: 'Origine de connexion refusée.' });
    request.resume();
    return;
  }

  const clientAddress = request.socket.remoteAddress || 'local';
  if (loginLockFor(clientAddress)) {
    sendJson(response, 429, { error: 'Trop de tentatives. Réessayez dans 15 minutes.' });
    request.resume();
    return;
  }

  try {
    const credentials = await readJsonBody(request);
    const account = adminStore.admins.find((admin) => constantTimeStringMatch(credentials.username || '', admin.username));
    const accountLock = account ? accountFailures.get(account.id) : null;
    if (accountLock && accountLock.lockedUntil > Date.now()) {
      sendJson(response, 429, { error: 'Trop de tentatives. Réessayez dans 15 minutes.' });
      return;
    }
    const validPassword = account
      ? verifyPassword(credentials.password, account.passwordSalt, account.passwordHash)
      : (scryptSync(String(credentials.password || ''), adminPasswordSalt, adminPasswordHash.length), false);
    if (!account || !validPassword || account.status !== 'approved') {
      registerFailedLogin(clientAddress);
      if (account && !validPassword && account.role !== 'principal') {
        const failure = accountFailures.get(account.id) || { failures: 0, lockedUntil: 0 };
        failure.failures += 1;
        if (failure.failures >= maximumAccountFailures) {
          failure.failures = 0;
          failure.lockedUntil = Date.now() + loginLockMs;
        }
        accountFailures.set(account.id, failure);
      }
      const message = account && validPassword && account.status === 'pending' ? 'Ce compte attend encore l’approbation du principal.'
        : account && validPassword && account.status === 'revoked' ? 'Cet accès a été révoqué par l’administrateur principal.'
        : 'Identifiant ou mot de passe incorrect.';
      sendJson(response, 401, { error: message });
      return;
    }

    loginAttempts.delete(clientAddress);
    accountFailures.delete(account.id);
    const token = randomBytes(32).toString('hex');
    sessions.set(token, { adminId: account.id, expiresAt: Date.now() + sessionLifetimeMs });
    await logActivity(account, 'login');
    response.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Set-Cookie': `${sessionCookieName}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sessionLifetimeMs / 1000}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`
    });
    response.end(JSON.stringify({ authenticated: true, admin: publicAdmin(account, account.role === 'principal') }));
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

function protectAdminRoute(request, response, pathname) {
  if (!['/admin.html', '/profile.html', '/assets/js/admin.js', '/assets/js/admin-dashboard.js', '/assets/js/admin-panel.js', '/api/catalogue'].includes(pathname)
    && !(pathname === '/api/resources' && ['POST', 'DELETE', 'PATCH'].includes(request.method))
    && !(pathname === '/api/resources/drive' && request.method === 'POST')
    && !(pathname === '/api/quizzes' || pathname.startsWith('/api/quizzes/'))
    && !(pathname === '/api/resources/replace' && request.method === 'POST')
    && !(pathname === '/api/announcements' || pathname === '/api/backup' || pathname === '/api/backup/restore')
    && !(pathname === '/api/admins' || pathname.startsWith('/api/admins/'))
    && !(pathname === '/api/pending' || pathname.startsWith('/api/pending/'))
    && !['/api/exams', '/api/import'].includes(pathname)
    && !(pathname === '/api/messages' || pathname.startsWith('/api/messages/'))
    && !(pathname === '/api/backups' || pathname.startsWith('/api/backups/'))
    && !(pathname === '/api/requests' && request.method === 'GET')
    && !pathname.startsWith('/api/requests/')
    && !['/api/profile', '/api/overview', '/api/activity'].includes(pathname)) {
    return true;
  }
  if (getSession(request)) {
    return true;
  }
  if (request.method === 'GET' && ['/admin.html', '/profile.html', '/assets/js/admin.js', '/assets/js/admin-dashboard.js', '/assets/js/admin-panel.js'].includes(pathname)) {
    response.writeHead(302, { Location: '/admin-login.html', 'Cache-Control': 'no-store' }).end();
  } else {
    sendJson(response, 401, { error: 'Connexion administrateur requise.' });
  }
  request.resume();
  return false;
}

function normalizeFilename(value) {
  const basename = path.posix.basename(String(value || '').replaceAll('\\', '/'));
  return basename.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '').trim();
}

async function readCatalogue() {
  if (databasePool) {
    const result = await databasePool.query('SELECT metadata FROM resources ORDER BY position ASC, title ASC');
    if (result.rowCount) return result.rows.map((row) => row.metadata);
    const initialized = await databasePool.query("SELECT payload FROM app_state WHERE store_key = 'resources_initialized'");
    if (initialized.rowCount) return [];
  }
  const cataloguePath = path.join(rootDirectory, 'assets', 'js', 'catalogue.js');
  const source = await fs.readFile(cataloguePath, 'utf8');
  const match = source.match(/^\s*window\.CATALOGUE\s*=\s*([\s\S]*?)\s*;\s*/);
  if (!match) throw new Error('Le fichier catalogue.js ne contient pas le format attendu.');
  const catalogue = JSON.parse(match[1]);
  if (!Array.isArray(catalogue)) throw new Error('Le catalogue doit être une liste de ressources.');
  if (databasePool) await writeCatalogue(catalogue);
  return catalogue;
}

async function writeCatalogue(catalogue) {
  if (!Array.isArray(catalogue)) throw new Error('Le catalogue doit être une liste de ressources.');
  if (databasePool) {
    const client = await databasePool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM resources');
      for (let index = 0; index < catalogue.length; index += 1) {
        const item = catalogue[index];
        if (!item || typeof item.href !== 'string' || !item.href || typeof item.title !== 'string') throw new Error('Une ressource du catalogue est invalide.');
        await client.query(
          `INSERT INTO resources (href,title,category,programme,semester,module,resource_type,description,file_name,position,metadata,updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,NOW())`,
          [item.href,item.title,item.category || 'matieres',item.programme || '',item.semester || null,item.module || null,item.type || null,item.description || null,item.file || null,index,JSON.stringify(item)]
        );
      }
      await client.query("INSERT INTO app_state (store_key,payload,updated_at) VALUES ('resources_initialized','true'::jsonb,NOW()) ON CONFLICT (store_key) DO UPDATE SET payload='true'::jsonb,updated_at=NOW()");
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
    return;
  }
  const cataloguePath = path.join(rootDirectory, 'assets', 'js', 'catalogue.js');
  const temporaryPath = `${cataloguePath}.${randomUUID()}.tmp`;
  await fs.writeFile(temporaryPath, `window.CATALOGUE = ${JSON.stringify(catalogue, null, 2)};\n`, 'utf8');
  await fs.rename(temporaryPath, cataloguePath);
}

function contentMatchesExtension(extension, head) {
  if (extension === '.pdf') return head.subarray(0, 5).toString('latin1') === '%PDF-';
  if (extension === '.docx') return head.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  if (extension === '.doc') return head.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]));
  if (extension === '.mp4') return head.subarray(4, 8).toString('latin1') === 'ftyp';
  return false;
}

function normalizeName(value) {
  return String(value || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9؀-ۿ]+/g, '');
}

function inspectIncoming(info, extension, catalogue) {
  if (!contentMatchesExtension(extension, info.head)) {
    throw Object.assign(new Error('Le contenu du fichier ne correspond pas à son format (' + extension + ').'), { statusCode: 400 });
  }
  const twin = catalogue.find((item) => item.sha256 === info.sha256) || pendingStore.items.find((item) => item.status === 'pending' && item.sha256 === info.sha256);
  if (twin) {
    throw Object.assign(new Error('Ce fichier est identique à « ' + twin.title + ' » déjà présent.'), { statusCode: 409 });
  }
}

function similarityWarnings(catalogue, meta, bytes, extension) {
  const warnings = [];
  const key = normalizeName(meta.title) + '|' + normalizeName(meta.module);
  const similar = catalogue.find((item) => normalizeName(item.title) + '|' + normalizeName(item.module) === key && item.programme === meta.programme);
  if (similar) warnings.push('Un document au titre très proche existe déjà : « ' + similar.title + ' ».');
  if (extension !== '.mp4' && bytes > 200 * 1024 * 1024) warnings.push('Ce document est très volumineux (plus de 200 Mo).');
  return warnings;
}

async function receiveUpload(request, targetPath, inspect) {
  const temporaryPath = `${targetPath}.${randomUUID()}.upload`;
  let bytesReceived = 0;
  const hash = createHash('sha256');
  let head = Buffer.alloc(0);
  const sizeGuard = new Transform({
    transform(chunk, encoding, callback) {
      bytesReceived += chunk.length;
      if (bytesReceived > maximumFileSize) {
        callback(Object.assign(new Error('Le fichier dépasse la limite de 1 Go.'), { statusCode: 413 }));
        return;
      }
      hash.update(chunk);
      if (head.length < 16) head = Buffer.concat([head, chunk.subarray(0, 16 - head.length)]);
      callback(null, chunk);
    }
  });

  try {
    await pipeline(request, sizeGuard, createWriteStream(temporaryPath, { flags: 'wx' }));
    if (bytesReceived === 0) {
      throw Object.assign(new Error('Le fichier est vide.'), { statusCode: 400 });
    }
    const info = { bytes: bytesReceived, sha256: hash.digest('hex'), head };
    if (inspect) inspect(info);
    await fs.copyFile(temporaryPath, targetPath, constants.COPYFILE_EXCL);
    return info;
  } finally {
    await fs.rm(temporaryPath, { force: true });
  }
}

async function saveResource(request, response, requestUrl, actor) {
  const title = (requestUrl.searchParams.get('title') || '').trim();
  const moduleName = (requestUrl.searchParams.get('module') || '').trim();
  const category = requestUrl.searchParams.get('category') || '';
  const type = requestUrl.searchParams.get('type') || '';
  const programme = requestUrl.searchParams.get('programme') || '';
  const semester = requestUrl.searchParams.get('semester') || '';
  const description = (requestUrl.searchParams.get('description') || '').trim();
  const file = normalizeFilename(requestUrl.searchParams.get('filename'));
  const extension = path.extname(file).toLowerCase();

  if (!title || title.length > 100 || !moduleName || moduleName.length > 100 || description.length > 240) {
    sendJson(response, 400, { error: 'Le titre, module ou description ne respecte pas les critères requis.' });
    request.resume();
    return;
  }
  if (!uploadFolders.has(category) || !resourceTypes.has(type) || !programmes.has(programme) || !semesters.has(semester) || !allowedExtensions.has(extension) || !file) {
    sendJson(response, 400, { error: 'Rubrique, parcours ou format de fichier invalide.' });
    request.resume();
    return;
  }
  if (actor.role === 'programme' && actor.programme !== programme) {
    sendJson(response, 403, { error: 'Votre compte ne peut gérer que les ressources de son parcours.' });
    request.resume();
    return;
  }
  const contentLength = Number(request.headers['content-length'] || 0);
  if (contentLength > maximumFileSize) {
    sendJson(response, 413, { error: 'Le fichier dépasse la limite de 1 Go.' });
    request.resume();
    return;
  }

  const folderPath = path.join(rootDirectory, 'fichiers', category);
  const targetPath = path.join(folderPath, file);
  const href = `fichiers/${category}/${encodeURIComponent(file)}`;

  try {
    const catalogue = await readCatalogue();
    if (catalogue.some((resource) => resource.href === href) || pendingStore.items.some((item) => item.status === 'pending' && item.href === href)) {
      sendJson(response, 409, { error: 'Un fichier portant ce nom existe déjà dans cette rubrique.' });
      request.resume();
      return;
    }

    if (actor.role === 'programme') {
      const id = randomUUID();
      const storedPath = path.join(temporaryDirectory, `${id}${extension}`);
      const info = await receiveUpload(request, storedPath, (details) => inspectIncoming(details, extension, catalogue));
      const objectKey = `pending/${id}${extension}`;
      if (r2Client) { try { await putR2File(storedPath, objectKey, contentTypes[extension]); } finally { await fs.rm(storedPath, { force: true }); } }
      else { await fs.mkdir(pendingDirectory, { recursive: true }); await fs.rename(storedPath, path.join(pendingDirectory, `${id}${extension}`)); }
      const warnings = similarityWarnings(catalogue, { title, module: moduleName, programme }, info.bytes, extension);
      const item = {
        id, status: 'pending', sha256: info.sha256, title, module: moduleName, category, type, programme, semester, description, file, href,
        storedAs: r2Client ? null : `${id}${extension}`, objectKey, submittedBy: actor.id, submittedByName: actor.profile?.fullName || actor.username, submittedAt: new Date().toISOString()
      };
      pendingStore.items.push(item);
      await writeJsonAtomic(pendingPath, pendingStore);
      await logActivity(actor, 'resource_submitted', { title, module: moduleName, category, type, programme, semester, href });
      sendJson(response, 202, { pending: true, warnings, resource: { title, module: moduleName, href, type } });
      return;
    }

    await fs.mkdir(folderPath, { recursive: true });
    const tempPath = path.join(temporaryDirectory, `${randomUUID()}${extension}`);
    const info = await receiveUpload(request, tempPath, (details) => inspectIncoming(details, extension, catalogue));
    const warnings = similarityWarnings(catalogue, { title, module: moduleName, programme }, info.bytes, extension);
    const objectKey = r2KeyFromHref(href);
    if (r2Client) { try { await putR2File(tempPath, objectKey, contentTypes[extension]); } finally { await fs.rm(tempPath, { force: true }); } }
    else await fs.rename(tempPath, targetPath);
    const resource = { title, module: moduleName, category, type, programme, semester, description, file, href, sha256: info.sha256, addedAt: new Date().toISOString() };
    try {
      await writeCatalogue([...catalogue, resource]);
    } catch (error) {
      if (r2Client) await deleteR2Object(objectKey);
      else await fs.rm(targetPath, { force: true });
      throw error;
    }
    await logActivity(actor, 'resource_created', { title, module: moduleName, category, type, programme, semester, href });
    sendJson(response, 201, { resource, warnings });
  } catch (error) {
    const status = error.code === 'EEXIST' ? 409 : error.statusCode || 500;
    sendJson(response, status, { error: error.code === 'EEXIST' ? 'Un fichier portant ce nom existe déjà.' : error.message });
  }
}

function normalizeGoogleDriveUrl(value) {
  let url; try { url = new URL(String(value || '').trim()); } catch { return null; }
  if (url.protocol !== 'https:' || !['drive.google.com','docs.google.com'].includes(url.hostname.toLowerCase()) || url.username || url.password) return null;
  const p=url.pathname;
  const patterns=[new RegExp('^/file/d/[A-Za-z0-9_-]{10,120}/(view|preview)
  const href = requestUrl.searchParams.get('href') || '';
  const catalogue = await readCatalogue();
  const resourceIndex = catalogue.findIndex((resource) => resource.href === href);
  if (resourceIndex < 0) {
    sendJson(response, 404, { error: 'Cette ressource n’existe plus dans le catalogue.' });
    return;
  }

  const resource = catalogue[resourceIndex];
  if (actor.role === 'programme' && actor.programme !== resource.programme) {
    sendJson(response, 403, { error: 'Votre compte ne peut supprimer que les ressources de son parcours.' });
    return;
  }
  if(resource.driveUrl){
    const updatedCatalogue=catalogue.filter((_,index)=>index!==resourceIndex);
    await writeCatalogue(updatedCatalogue);
    await logActivity(actor,'drive_resource_deleted',{title:resource.title,module:resource.module||'',href:resource.driveUrl});
    sendJson(response,200,{deleted:resource});return;
  }
  let decodedHref;
  try {
    decodedHref = decodeURIComponent(resource.href);
  } catch {
    sendJson(response, 400, { error: 'Le chemin du fichier est invalide.' });
    return;
  }

  const expectedFolder = path.resolve(rootDirectory, 'fichiers', resource.category);
  const targetPath = path.resolve(rootDirectory, decodedHref);
  if (!uploadFolders.has(resource.category)
    || !decodedHref.startsWith(`fichiers/${resource.category}/`)
    || path.dirname(targetPath) !== expectedFolder
    || path.basename(targetPath) !== resource.file) {
    sendJson(response, 400, { error: 'La ressource ne pointe pas vers un fichier géré par le site.' });
    return;
  }

  const archivedPath = `${targetPath}.${randomUUID()}.deleting`;
  let fileArchived = false;
  const objectKey = r2KeyFromHref(resource.href);
  try {
    if (!r2Client) { try { await fs.rename(targetPath, archivedPath); fileArchived = true; } catch (error) { if (error.code !== 'ENOENT') throw error; } }
    const updatedCatalogue = catalogue.filter((_, index) => index !== resourceIndex);
    try { await writeCatalogue(updatedCatalogue); }
    catch (error) { if (!r2Client && fileArchived) await fs.rename(archivedPath, targetPath); throw error; }
    if (r2Client) await deleteR2Object(objectKey);
    if (fileArchived) await fs.rm(archivedPath, { force: true });
    await logActivity(actor, 'resource_deleted', { title: resource.title, module: resource.module || '', category: resource.category, type: resource.type || '', programme: resource.programme, semester: resource.semester || '', href: resource.href });
    sendJson(response, 200, { deleted: resource });
  } catch (error) {
    sendJson(response, 500, { error: error.message });
  }
}

function publicPending(item) {
  const { storedAs, ...rest } = item;
  return rest;
}

function pendingVisibleTo(admin, item) {
  return admin.role === 'principal' || item.submittedBy === admin.id;
}

async function handlePending(request, response, requestUrl) {
  const admin = getSessionAdmin(request);
  if (!admin) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  const pathname = requestUrl.pathname;

  if (pathname === '/api/pending' && request.method === 'GET') {
    sendJson(response, 200, { items: pendingStore.items.filter((item) => pendingVisibleTo(admin, item)).map(publicPending) });
    return;
  }
  const match = pathname.match(/^\/api\/pending\/([a-f0-9-]{36})(?:\/(approve|reject|file))?$/i);
  if (!match) { sendJson(response, 404, { error: 'Introuvable.' }); request.resume(); return; }
  const item = pendingStore.items.find((entry) => entry.id === match[1]);
  if (!item || !pendingVisibleTo(admin, item)) { sendJson(response, 404, { error: 'Soumission introuvable.' }); request.resume(); return; }
  const action = match[2];
  const storedPath = item.storedAs ? path.join(pendingDirectory, item.storedAs) : null;
  if (action === 'file' && request.method === 'GET') {
    try {
      const headers = { 'Content-Type': contentTypes[path.extname(item.file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(item.file)}` };
      if (r2Client && item.objectKey) {
        const object = await r2Client.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: item.objectKey }));
        if (object.ContentLength != null) headers['Content-Length'] = object.ContentLength;
        response.writeHead(200, headers); object.Body.pipe(response);
      } else {
        const stats = await fs.stat(storedPath); headers['Content-Length'] = stats.size;
        response.writeHead(200, headers); createReadStream(storedPath).pipe(response);
      }
    } catch { sendJson(response, 404, { error: 'Fichier introuvable.' }); }
    return;
  }

  if (request.method === 'GET') { sendJson(response, 200, { item: publicPending(item) }); return; }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }

  if (!action && request.method === 'DELETE') {
    if (item.status === 'pending' && admin.role !== 'principal' && item.submittedBy !== admin.id) { sendJson(response, 403, { error: 'Refusé.' }); return; }
    if (r2Client && item.objectKey) await deleteR2Object(item.objectKey);
    else if (storedPath) await fs.rm(storedPath, { force: true });
    pendingStore.items = pendingStore.items.filter((entry) => entry.id !== item.id);
    await writeJsonAtomic(pendingPath, pendingStore);
    await logActivity(admin, item.status === 'pending' ? 'submission_withdrawn' : 'submission_dismissed', { title: item.title, href: item.href });
    sendJson(response, 200, { removed: true });
    return;
  }

  if (admin.role !== 'principal' || request.method !== 'POST' || !['approve', 'reject'].includes(action)) {
    sendJson(response, 403, { error: 'Seul l’administrateur principal peut valider les ressources.' });
    request.resume();
    return;
  }
  if (item.status !== 'pending') { sendJson(response, 409, { error: 'Cette soumission a déjà été traitée.' }); request.resume(); return; }

  if (action === 'reject') {
    let reason = '';
    try { reason = String((await readJsonBody(request, 2048)).reason || '').trim().slice(0, 200); } catch { reason = ''; }
    if (r2Client && item.objectKey) await deleteR2Object(item.objectKey);
    else if (storedPath) await fs.rm(storedPath, { force: true });
    Object.assign(item, { status: 'rejected', reason, reviewedAt: new Date().toISOString(), reviewedBy: admin.id });
    await writeJsonAtomic(pendingPath, pendingStore);
    await logActivity(admin, 'submission_rejected', { title: item.title, module: item.module, programme: item.programme, href: item.href, submittedBy: item.submittedByName });
    sendJson(response, 200, { item: publicPending(item) });
    return;
  }

  request.resume();
  const operation = uploadQueue.then(async () => {
    const catalogue = await readCatalogue();
    if (catalogue.some((resource) => resource.href === item.href)) {
      sendJson(response, 409, { error: 'Un fichier portant ce nom existe déjà dans le catalogue.' });
      return;
    }
    const folderPath = path.join(rootDirectory, 'fichiers', item.category);
    const targetPath = path.join(folderPath, item.file);
    await fs.mkdir(folderPath, { recursive: true });
    const destinationKey = r2KeyFromHref(item.href);
    if (r2Client) await copyR2Object(item.objectKey, destinationKey);
    else await fs.copyFile(storedPath, targetPath, constants.COPYFILE_EXCL);
    const resource = {
      title: item.title, module: item.module, category: item.category, type: item.type, programme: item.programme,
      semester: item.semester, description: item.description, file: item.file, href: item.href, sha256: item.sha256, addedAt: new Date().toISOString()
    };
    try { await writeCatalogue([...catalogue, resource]); }
    catch (error) { if (r2Client) await deleteR2Object(destinationKey); else await fs.rm(targetPath, { force: true }); throw error; }
    if (r2Client) await deleteR2Object(item.objectKey);
    else if (storedPath) await fs.rm(storedPath, { force: true });
    pendingStore.items = pendingStore.items.filter((entry) => entry.id !== item.id);
    await writeJsonAtomic(pendingPath, pendingStore);
    await logActivity(admin, 'submission_approved', { title: item.title, module: item.module, programme: item.programme, href: item.href, submittedBy: item.submittedByName });
    sendJson(response, 200, { resource });
  });
  uploadQueue = operation.catch(() => {});
  operation.catch((error) => sendJson(response, error.code === 'EEXIST' ? 409 : 500, { error: error.code === 'EEXIST' ? 'Un fichier portant ce nom existe déjà.' : error.message }));
}


const quizGenerationAttempts = new Map();

function quizRateLimited(request) {
  const key = request.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (quizGenerationAttempts.get(key) || []).filter((time) => now - time < 60 * 60 * 1000);
  if (recent.length >= 3) { quizGenerationAttempts.set(key, recent); return true; }
  recent.push(now); quizGenerationAttempts.set(key, recent); return false;
}

function extractPdfText(buffer) {
  const chunks = [];
  const source = buffer.toString('latin1');
  const streamPattern = /<<(.*?)>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match;
  while ((match = streamPattern.exec(source)) && chunks.join('').length < 60000) {
    let raw = Buffer.from(match[2], 'latin1');
    if (/\/FlateDecode/.test(match[1])) {
      try { raw = zlib.inflateSync(raw); } catch { try { raw = zlib.inflateRawSync(raw); } catch { continue; } }
    }
    const content = raw.toString('latin1');
    const tokens = /\(((?:\\.|[^\\)])*)\)\s*Tj|\[((?:.|\n)*?)\]\s*TJ/g;
    let token;
    while ((token = tokens.exec(content))) {
      const value = token[1] !== undefined ? token[1] : (token[2].match(/\(((?:\\.|[^\\])*)\)/g) || []).join(' ');
      chunks.push(value.replace(/\\([()\\])/g, '$1').replace(/\\n/g, ' ').replace(/\\[rbtf]/g, ' '), ' ');
    }
  }
  return chunks.join('').replace(/[^\x20-\x7E\u0600-\u06FF\u00C0-\u024F\s]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 14000);
}

async function getQuizSourceContext(programme, semester, moduleName) {
  const catalogue = await readCatalogue();
  const matched = catalogue.filter((item) => item.programme === programme && item.semester === semester &&
    String(item.module || '').toLocaleLowerCase().includes(moduleName.toLocaleLowerCase()) &&
    ['cours','td','tp'].includes(String(item.type || '').toLowerCase())).slice(0, 4);
  const excerpts = [];
  let readableCount = 0;
  for (const item of matched) {
    let excerpt = [item.title, item.module, item.description].filter(Boolean).join(' — ');
    const key = r2KeyFromHref(item.href);
    if (key && r2Client && /\\.pdf$/i.test(item.file || '')) {
      try {
        const object = await r2Client.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key }));
        const bytes = Buffer.from(await object.Body.transformToByteArray());
        const extracted = extractPdfText(bytes);
        if (extracted.length > 100) readableCount += 1;
        excerpt += ' | Extrait du PDF: ' + extracted;
      } catch (error) { console.warn('Quiz PDF extraction skipped:', error.message); }
    }
    excerpts.push(excerpt.slice(0, 5000));
  }
  return { resources: matched.map(({title,module,type,description,href})=>({title,module,type,description,href})), excerpts: excerpts.join('\\n\\n').slice(0, 16000), readableCount, r2Available: Boolean(r2Client) };
}

async function handleQuizApi(request, response, requestUrl) {
  const admin = getSessionAdmin(request);
  const publicMatch = requestUrl.pathname === '/api/public/quizzes' || requestUrl.pathname.startsWith('/api/public/quizzes/');
  if (publicMatch && request.method === 'GET') {
    if (!databasePool) { sendJson(response, 503, { error: 'Base de données indisponible.' }); return; }
    const publicId = requestUrl.pathname.split('/').filter(Boolean)[3];
    if (publicId) {
      const result = await databasePool.query("SELECT id,programme,semester,module,title,language,payload FROM quiz_assessments WHERE id=$1 AND status='published'",[publicId]);
      if (!result.rowCount) { sendJson(response,404,{error:'Évaluation introuvable.'}); return; }
      const item=result.rows[0], payload=item.payload;
      const candidateId=String(requestUrl.searchParams.get('candidateId')||'');
      const validCandidate=/^[a-f0-9-]{36}$/i.test(candidateId);
      const attemptsResult=validCandidate?await databasePool.query("SELECT COUNT(*)::int AS count FROM quiz_attempts WHERE quiz_id=$1 AND answers->>'candidateId'=$2",[item.id,candidateId]):{rows:[{count:0}]};
      const questions=payload.questions.map(q=>{const opts=q.options.map((text,index)=>({text,index})).sort(()=>Math.random()-.5);return {id:q.id,prompt:q.prompt,options:opts.map(x=>x.text),optionKeys:opts.map(x=>x.index),difficulty:q.difficulty};}).sort(()=>Math.random()-.5);
      sendJson(response,200,{item:{id:item.id,programme:item.programme,semester:item.semester,module:item.module,title:item.title,language:item.language,description:payload.description,timeLimitMinutes:payload.timeLimitMinutes||30,maxAttempts:payload.maxAttempts||2,attemptsUsed:attemptsResult.rows[0].count,questions}});
      return;
    }
    const result = await databasePool.query("SELECT id,programme,semester,module,title,language,payload->>'description' AS description, jsonb_array_length(payload->'questions') AS question_count, COALESCE((payload->>'timeLimitMinutes')::int,30) AS time_limit_minutes, COALESCE((payload->>'maxAttempts')::int,2) AS max_attempts FROM quiz_assessments WHERE status='published' ORDER BY published_at DESC");
    sendJson(response, 200, { items: result.rows }); return;
  }
  if (publicMatch && request.method === 'POST') {
    if (!databasePool || !requestUrl.pathname.endsWith('/attempt')) { request.resume(); sendJson(response,404,{error:'Route introuvable.'}); return; }
    try {
      const quizId=requestUrl.pathname.split('/').filter(Boolean)[3];
      const body=await readJsonBody(request,12000);
      const found=await databasePool.query("SELECT payload FROM quiz_assessments WHERE id=$1 AND status='published'",[quizId]);
      if (!found.rowCount) { sendJson(response,404,{error:'Évaluation introuvable.'}); return; }
      const payload=found.rows[0].payload, questions=payload.questions;
      const candidateId=String(body.candidateId||'');
      if (!/^[a-f0-9-]{36}$/i.test(candidateId) || !Array.isArray(body.answers) || body.answers.length>questions.length) { sendJson(response,400,{error:'Réponses ou identifiant invalides.'}); return; }
      const maxAttempts=Math.max(1,Math.min(5,Number(payload.maxAttempts)||2));
      const attempts=await databasePool.query("SELECT COUNT(*)::int AS count FROM quiz_attempts WHERE quiz_id=$1 AND answers->>'candidateId'=$2",[quizId,candidateId]);
      if (attempts.rows[0].count>=maxAttempts) { sendJson(response,429,{error:'Nombre maximal de tentatives atteint.'}); return; }
      const elapsedSeconds=Number(body.elapsedSeconds), timeLimitSeconds=Math.max(5,Math.min(180,Number(payload.timeLimitMinutes)||30))*60;
      if (!Number.isFinite(elapsedSeconds)||elapsedSeconds<0||elapsedSeconds>timeLimitSeconds+5) { sendJson(response,400,{error:'Le temps imparti est dépassé.'}); return; }
      const submitted=new Map(body.answers.filter(a=>a&&typeof a.questionId==='string').map(a=>[a.questionId,Number(a.optionIndex)]));
      let score=0;
      const corrections=questions.map(q=>{const correct=submitted.get(q.id)===q.correctIndex;if(correct)score++;return {questionId:q.id,correctOption:q.options[q.correctIndex],correct,explanation:q.explanation||''};});
      await databasePool.query('INSERT INTO quiz_attempts(id,quiz_id,answers,score,total) VALUES($1,$2,$3::jsonb,$4,$5)',[randomUUID(),quizId,JSON.stringify({candidateId,answers:body.answers,elapsedSeconds}),score,questions.length]);
      sendJson(response,200,{score,total:questions.length,corrections});return;
    } catch(error) { sendJson(response,400,{error:'Impossible de corriger cette tentative.'});return; }
  }
  if (!admin) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  if (!databasePool) { sendJson(response, 503, { error: 'Stockage PostgreSQL indisponible.' }); request.resume(); return; }
  try {
    if (request.method === 'GET') {
      const result = await databasePool.query(
        'SELECT id,programme,semester,module,title,language,status,payload,created_at,published_at FROM quiz_assessments WHERE ($1=$2 OR programme=$3) ORDER BY created_at DESC LIMIT 50',
        [admin.role, 'principal', admin.programme || '']
      );
      sendJson(response, 200, { items: result.rows }); return;
    }
    if (request.method === 'POST' && requestUrl.pathname === '/api/quizzes/generate') {
      if (quizRateLimited(request)) { sendJson(response, 429, { error: 'Limite de génération atteinte : 3 générations par heure.' }); return; }
      const body = await readJsonBody(request, 8192);
      const programme = String(body.programme || '');
      const semester = String(body.semester || '');
      const moduleName = String(body.module || '').trim().slice(0,100);
      const count = Math.max(5, Math.min(20, Number(body.count) || 10));
      const timeLimitMinutes = Math.max(5, Math.min(180, Number(body.timeLimitMinutes) || 30));
      const maxAttempts = Math.max(1, Math.min(5, Number(body.maxAttempts) || 2));
      const kind = ['quiz','exam'].includes(body.kind) ? body.kind : 'quiz';
      if (!programmes.has(programme) || (admin.role === 'programme' && admin.programme !== programme) || !semesters.has(semester) || !moduleName) {
        sendJson(response, 400, { error: 'Parcours, semestre ou module invalide.' }); return;
      }
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) { sendJson(response, 503, { error: 'Gemini est indisponible.' }); return; }
      const context = await getQuizSourceContext(programme, semester, moduleName);
      const language = ['fr','ar','en'].includes(body.language) ? body.language : 'auto';
      const langInstruction = language === 'auto' ? 'Use the predominant language of the supplied course excerpts; if no excerpt exists, use French.' : ({fr:'French',ar:'Modern Standard Arabic',en:'English'})[language];
      const prompt = [
        'Create an original university-level assessment as strict JSON only.',
        'Return exactly: {"title":"...","description":"...","language":"fr|ar|en","questions":[{"prompt":"...","options":["A","B","C","D"],"correctIndex":0,"explanation":"...","difficulty":"easy|medium|hard"}]}',
        'Generate exactly '+count+' multiple-choice questions. Mix difficulty: roughly one third easy, one third medium, one third hard.',
        'Assessment strategy: time limit '+timeLimitMinutes+' minutes; maximum '+maxAttempts+' attempts per candidate browser profile; question and option order randomized.',
        'Language: '+langInstruction+'.',
        'Assessment type: '+(kind==='exam'?'practice exam':'quiz')+'.',
        'Academic scope: '+programme+', '+semester+', module '+moduleName+'.',
        'Use the provided resource excerpts as the primary source. You may supplement gaps with standard, well-established subject knowledge. Never invent claims about the University or its official examinations.',
        'Each question must have four distinct plausible options, exactly one correct answer, and a concise explanation. No markdown fences.',
        'SOURCE EXCERPTS:\\n'+(context.excerpts || 'No readable course file was found. Use standard subject knowledge and label the draft for careful teacher review.')
      ].join('\\n\\n');
      const model = /^[a-zA-Z0-9._-]{1,100}$/.test(process.env.GEMINI_MODEL || '') ? process.env.GEMINI_MODEL : 'gemini-3.5-flash-lite';
      const controller = new AbortController(); const timeout = setTimeout(()=>controller.abort(), 40000);
      let upstream;
      try {
        upstream = await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent', {
          method:'POST', headers:{'Content-Type':'application/json','x-goog-api-key':apiKey}, signal:controller.signal,
          body:JSON.stringify({contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{temperature:0.45,maxOutputTokens:6000,responseMimeType:'application/json'}})
        });
      } finally { clearTimeout(timeout); }
      if (!upstream.ok) { const e=await upstream.json().catch(()=>({})); console.error('Gemini quiz generation error',upstream.status,e.error?.status||''); sendJson(response, upstream.status===429?429:502,{error:upstream.status===429?'Quota Gemini atteinte temporairement.':'La génération Gemini a échoué.'}); return; }
      const raw = (await upstream.json()).candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('').trim() || '';
      let quiz;
      try { quiz=JSON.parse(raw.replace(/^\`\`\`(?:json)?\\s*/i,'').replace(/\`\`\`$/,'')); } catch { sendJson(response,502,{error:'Gemini a renvoyé un format invalide. Réessayez.'}); return; }
      if (!quiz || !Array.isArray(quiz.questions) || quiz.questions.length !== count || quiz.questions.some(q=>!q.prompt || !Array.isArray(q.options) || q.options.length!==4 || q.options.some(v=>!String(v).trim()) || !Number.isInteger(q.correctIndex) || q.correctIndex<0 || q.correctIndex>3 || !['easy','medium','hard'].includes(q.difficulty))) {
        sendJson(response,502,{error:'Le contenu généré ne respecte pas le format attendu.'}); return;
      }
      quiz.questions = quiz.questions.map((q,i)=>({id:randomUUID(),prompt:String(q.prompt).slice(0,1200),options:q.options.map(v=>String(v).slice(0,500)),correctIndex:q.correctIndex,explanation:String(q.explanation||'').slice(0,1000),difficulty:q.difficulty}));
      quiz.description=String(quiz.description||'').slice(0,500);
      const id=randomUUID();
      const payload={...quiz,sourceMode:'both',timeLimitMinutes,maxAttempts,shuffleQuestions:true,shuffleOptions:true,sourceResources:context.resources,reviewNote:context.readableCount?'Le texte de '+context.readableCount+' PDF de cours a été transmis à Gemini, avec les métadonnées du catalogue. Vérifiez chaque question avant publication.':(!context.r2Available?'R2 n’est pas configuré sur staging : seules les métadonnées des ressources ont été utilisées, avec les connaissances générales de Gemini. Configurez R2 pour exploiter le texte des PDF.':'Aucun texte de PDF lisible n’a été extrait : les métadonnées et les connaissances générales de Gemini ont servi de contexte.')};
      await databasePool.query('INSERT INTO quiz_assessments(id,programme,semester,module,title,language,status,payload,created_by) VALUES($1,$2,$3,$4,$5,$6,\'draft\',$7::jsonb,$8)',
        [id,programme,semester,moduleName,String(quiz.title||'Évaluation générée').slice(0,160),String(quiz.language||language),JSON.stringify(payload),admin.id]);
      await logActivity(admin,'quiz_generated',{id,module:moduleName,programme,questions:count});
      sendJson(response,201,{item:{id,programme,semester,module:moduleName,title:payload.title,language:payload.language,status:'draft',payload}});
      return;
    }
    const parts=requestUrl.pathname.split('/').filter(Boolean);
    if (parts.length===3 && parts[1]==='quizzes' && parts[2] && request.method==='PATCH') {
      const id=parts[2];
      const existing=await databasePool.query('SELECT * FROM quiz_assessments WHERE id=$1',[id]);
      if (!existing.rowCount) { sendJson(response,404,{error:'Évaluation introuvable.'}); return; }
      const row=existing.rows[0];
      if (row.status!=='draft' || (admin.role==='programme' && row.programme!==admin.programme)) { sendJson(response,403,{error:'Modification non autorisée.'}); return; }
      const body=await readJsonBody(request,20000);
      const payload=row.payload;
      if (typeof body.title==='string') payload.title=body.title.trim().slice(0,160);
      if (typeof body.description==='string') payload.description=body.description.trim().slice(0,500);
      if (Array.isArray(body.questions) && body.questions.length===payload.questions.length && body.questions.every(q=>q && typeof q.prompt==='string' && Array.isArray(q.options) && q.options.length===4 && Number.isInteger(q.correctIndex) && q.correctIndex>=0 && q.correctIndex<4)) {
        payload.questions=body.questions.map((q,i)=>({...payload.questions[i],prompt:q.prompt.slice(0,1200),options:q.options.map(v=>String(v).slice(0,500)),correctIndex:q.correctIndex,explanation:String(q.explanation||'').slice(0,1000)}));
      } else if (body.questions !== undefined) { sendJson(response,400,{error:'Format des questions invalide.'}); return; }
      await databasePool.query('UPDATE quiz_assessments SET title=$2,payload=$3::jsonb,updated_at=NOW() WHERE id=$1',[id,payload.title,JSON.stringify(payload)]);
      sendJson(response,200,{saved:true}); return;
    }
    if (parts.length===3 && parts[1]==='quizzes' && parts[2] && request.method==='POST') {
      const id=parts[2], action=requestUrl.searchParams.get('action');
      const existing=await databasePool.query('SELECT * FROM quiz_assessments WHERE id=$1',[id]);
      if (!existing.rowCount) { sendJson(response,404,{error:'Évaluation introuvable.'}); return; }
      const row=existing.rows[0];
      if (admin.role==='programme' && row.programme!==admin.programme) { sendJson(response,403,{error:'Accès refusé.'}); return; }
      if (action==='publish') {
        request.resume();
        await databasePool.query("UPDATE quiz_assessments SET status='published',published_at=NOW(),updated_at=NOW() WHERE id=$1",[id]);
        await logActivity(admin,'quiz_published',{id,title:row.title});
        sendJson(response,200,{published:true}); return;
      }
      if (action==='delete') {
        request.resume();
        await databasePool.query("DELETE FROM quiz_assessments WHERE id=$1 AND status='draft'",[id]);
        sendJson(response,200,{deleted:true}); return;
      }
    }
    sendJson(response,405,{error:'Méthode non prise en charge.'});
  } catch(error) { console.error('Quiz API error:',error.message); sendJson(response,error.statusCode||500,{error:'Impossible de traiter cette opération.'}); }
}

const aiRequestAttempts = new Map();

function aiRequestRateLimited(request) {
  const key = request.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (aiRequestAttempts.get(key) || []).filter((time) => now - time < 60 * 60 * 1000);
  if (recent.length >= 8) {
    aiRequestAttempts.set(key, recent);
    return true;
  }
  recent.push(now);
  aiRequestAttempts.set(key, recent);
  if (aiRequestAttempts.size > 5000) {
    for (const [address, attempts] of aiRequestAttempts) {
      if (!attempts.some((time) => now - time < 60 * 60 * 1000)) aiRequestAttempts.delete(address);
    }
  }
  return false;
}

async function handleAiChat(request, response) {
  if (request.method !== 'POST') {
    request.resume();
    sendJson(response, 405, { error: 'Méthode non prise en charge.' });
    return;
  }
  if (!sameOrigin(request)) {
    request.resume();
    sendJson(response, 403, { error: 'Origine refusée.' });
    return;
  }
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    request.resume();
    sendJson(response, 503, { error: 'Assistant IA temporairement indisponible.' });
    return;
  }
  if (aiRequestRateLimited(request)) {
    request.resume();
    sendJson(response, 429, { error: 'Limite de questions atteinte. Réessayez plus tard.' });
    return;
  }

  try {
    const body = await readJsonBody(request, 12 * 1024);
    const message = String(body.message || '').trim();
    if (!message || message.length > 1000) {
      sendJson(response, 400, { error: 'La question doit contenir entre 1 et 1000 caractères.' });
      return;
    }
    const history = Array.isArray(body.history) ? body.history.slice(-6) : [];
    const contents = history.map((item) => ({
      role: item?.role === 'model' ? 'model' : 'user',
      parts: [{ text: String(item?.text || '').trim().slice(0, 1000) }]
    })).filter((item) => item.parts[0].text);
    contents.push({ role: 'user', parts: [{ text: message }] });

    const model = /^[a-zA-Z0-9._-]{1,100}$/.test(process.env.GEMINI_MODEL || '')
      ? process.env.GEMINI_MODEL
      : 'gemini-3.5-flash-lite';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);
    let upstream;
    try {
      upstream = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: [
                'You are the academic study assistant for the University of Relizane in Algeria.',
                'Reply in the same language as the latest user message: French, Arabic, or English.',
                'Help students understand university subjects, explain concepts, solve learning exercises step by step, and suggest study methods.',
                'Be clear, supportive, concise, and adapt explanations to university level.',
                'Never invent University of Relizane official information, schedules, exam dates, policies, staff details, or available files.',
                'You cannot inspect the website catalogue. For a specific course, TD, TP, exam, correction, or PDF availability, tell the student to use the website resource search or contact the administrators.',
                'If a question depends on current or official information you do not know, say so plainly and direct the student to an official university source.',
                'Do not claim to have opened, uploaded, or checked any file or database.'
              ].join(' ') }]
            },
            contents,
            generationConfig: { temperature: 0.35, maxOutputTokens: 400 }
          })
        }
      );
    } finally {
      clearTimeout(timeout);
    }

    if (!upstream.ok) {
      let providerStatus = '';
      let providerMessage = '';
      try {
        const errorBody = await upstream.json();
        providerStatus = String(errorBody?.error?.status || '').slice(0, 100);
        providerMessage = String(errorBody?.error?.message || '').replace(/[\\r\\n\\t]+/g, ' ').slice(0, 500);
      } catch {
        providerMessage = 'Provider returned a non-JSON error response.';
      }
      console.error('Gemini API diagnostic:', JSON.stringify({
        httpStatus: upstream.status,
        model,
        providerStatus,
        providerMessage
      }));
      if (upstream.status === 429) {
        sendJson(response, 429, { error: 'Le service IA a atteint sa limite temporaire. Réessayez plus tard.' });
      } else if (upstream.status === 403 || upstream.status === 401) {
        sendJson(response, 503, { error: 'Assistant IA temporairement indisponible.' });
      } else {
        sendJson(response, 502, { error: 'Impossible de joindre le service IA.' });
      }
      return;
    }

    const result = await upstream.json();
    const answer = result.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || '')
      .join('')
      .trim();
    if (!answer) {
      sendJson(response, 502, { error: 'Aucune réponse IA disponible.' });
      return;
    }
    sendJson(response, 200, { reply: answer.slice(0, 6000) });
  } catch (error) {
    if (error.name === 'AbortError') {
      sendJson(response, 504, { error: 'Le délai de réponse IA est dépassé.' });
      return;
    }
    sendJson(response, error.statusCode || 502, {
      error: error.statusCode === 413 ? 'La question est trop volumineuse.' : 'Une erreur est survenue avec l’assistant IA.'
    });
  }
}

function requestRateLimited(request) {
  const key = request.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (requestAttempts.get(key) || []).filter((time) => now - time < 60 * 60 * 1000);
  if (recent.length >= maximumRequestsPerHour) { requestAttempts.set(key, recent); return true; }
  recent.push(now);
  requestAttempts.set(key, recent);
  return false;
}

async function handlePublicRequest(request, response) {
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  try {
    const body = await readJsonBody(request, 4096);
    if (body.website) { sendJson(response, 201, { received: true }); return; }
    const message = String(body.message || '').trim();
    const moduleName = String(body.module || '').trim().slice(0, 100);
    const name = String(body.name || '').trim().slice(0, 80);
    const programme = programmes.has(body.programme) ? body.programme : '';
    const type = resourceTypes.has(body.type) ? body.type : '';
    if (message.length < 5 || message.length > 400) {
      sendJson(response, 400, { error: 'Le message doit contenir entre 5 et 400 caractères.' });
      return;
    }
    if (requestRateLimited(request)) {
      sendJson(response, 429, { error: 'Trop de demandes. Réessayez plus tard.' });
      return;
    }
    if (requestStore.items.length >= 2000) requestStore.items = requestStore.items.filter((item) => item.status !== 'done').slice(-1500);
    requestStore.items.push({ id: randomUUID(), status: 'open', message, module: moduleName, name, programme, type, createdAt: new Date().toISOString() });
    await writeJsonAtomic(requestsPath, requestStore);
    sendJson(response, 201, { received: true });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

function requestVisibleTo(admin, item) {
  return admin.role === 'principal' || item.programme === admin.programme;
}

async function handleRequests(request, response, requestUrl) {
  const admin = getSessionAdmin(request);
  if (!admin) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  if (requestUrl.pathname === '/api/requests' && request.method === 'GET') {
    const items = requestStore.items.filter((item) => requestVisibleTo(admin, item)).slice().reverse().slice(0, 300);
    sendJson(response, 200, { items, programmeNames });
    return;
  }
  const match = requestUrl.pathname.match(/^\/api\/requests\/([a-f0-9-]{36})(?:\/(done|reopen))?$/i);
  const item = match && requestStore.items.find((entry) => entry.id === match[1]);
  if (!item || !requestVisibleTo(admin, item)) { sendJson(response, 404, { error: 'Demande introuvable.' }); request.resume(); return; }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  if (match[2] === 'done' && request.method === 'POST') {
    let note = '';
    try { note = String((await readJsonBody(request, 1024)).note || '').trim().slice(0, 200); } catch { note = ''; }
    Object.assign(item, { status: 'done', doneAt: new Date().toISOString(), doneBy: admin.profile?.fullName || admin.username, note });
    await logActivity(admin, 'request_done', { module: item.module, programme: item.programme, message: item.message.slice(0, 80) });
  } else if (match[2] === 'reopen' && request.method === 'POST') {
    request.resume();
    Object.assign(item, { status: 'open', doneAt: null, doneBy: null, note: '' });
  } else if (!match[2] && request.method === 'DELETE') {
    requestStore.items = requestStore.items.filter((entry) => entry.id !== item.id);
    await logActivity(admin, 'request_deleted', { module: item.module, programme: item.programme });
  } else {
    sendJson(response, 405, { error: 'Action non prise en charge.' });
    request.resume();
    return;
  }
  await writeJsonAtomic(requestsPath, requestStore);
  sendJson(response, 200, { item });
}

/* ---------- Calendrier des examens ---------- */
async function writePublicExams() {
  // Public clients load exams from the Node.js API; do not overwrite the API client script.
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function handleExams(request, response, requestUrl) {
  const admin = getSessionAdmin(request);
  if (!admin) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  const visible = (item) => admin.role === 'principal' || item.programme === admin.programme;
  if (request.method === 'GET') {
    sendJson(response, 200, { items: examStore.items.filter(visible).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))) });
    return;
  }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  if (request.method === 'POST') {
    try {
      const body = await readJsonBody(request, 4096);
      const programme = admin.role === 'principal' ? String(body.programme || '') : admin.programme;
      const moduleName = String(body.module || '').trim();
      const kind = String(body.kind || 'examen');
      const date = String(body.date || '');
      const time = String(body.time || '');
      const room = String(body.room || '').trim().slice(0, 40);
      const note = String(body.note || '').trim().slice(0, 200);
      if (!programmes.has(programme) || !moduleName || moduleName.length > 100 || !examKinds.has(kind) || !validDate(date) || (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) {
        sendJson(response, 400, { error: 'Parcours, module, type, date ou heure invalide.' });
        return;
      }
      const item = { id: randomUUID(), programme, module: moduleName, kind, date, time, room, note, authorId: admin.id, createdAt: new Date().toISOString() };
      examStore.items.push(item);
      await writeJsonAtomic(examsPath, examStore);
      await writePublicExams();
      await logActivity(admin, 'exam_created', { module: moduleName, programme, date, kind });
      sendJson(response, 201, { item });
    } catch (error) {
      sendJson(response, error.statusCode || 400, { error: error.message });
    }
    return;
  }
  if (request.method === 'DELETE') {
    const id = requestUrl.searchParams.get('id') || '';
    const item = examStore.items.find((entry) => entry.id === id);
    if (!item) { sendJson(response, 404, { error: 'Date introuvable.' }); return; }
    if (!visible(item)) { sendJson(response, 403, { error: 'Cette date appartient à un autre parcours.' }); return; }
    examStore.items = examStore.items.filter((entry) => entry.id !== id);
    await writeJsonAtomic(examsPath, examStore);
    await writePublicExams();
    await logActivity(admin, 'exam_deleted', { module: item.module, programme: item.programme, date: item.date });
    sendJson(response, 200, { removed: true });
    return;
  }
  sendJson(response, 405, { error: 'Méthode non prise en charge.' });
  request.resume();
}

/* ---------- Messages entre administrateurs ---------- */
function messageVisibleTo(admin, message) {
  return message.from === admin.id || message.to === admin.id || message.to === 'all' || (admin.role === 'principal' && message.to === 'principal');
}

async function handleMessages(request, response, requestUrl) {
  const admin = getSessionAdmin(request);
  if (!admin) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  const mine = admin.role === 'principal' ? 'principal' : admin.id;
  const nameOf = (id) => id === 'all' ? 'Tous les administrateurs' : (adminStore.admins.find((entry) => entry.id === id)?.profile?.fullName || adminStore.admins.find((entry) => entry.id === id)?.username || id);
  if (request.method === 'GET') {
    const items = messageStore.items.filter((message) => messageVisibleTo(admin, message)).slice(-100).reverse().map((message) => ({
      ...message, fromName: nameOf(message.from), toName: nameOf(message.to),
      unread: message.from !== admin.id && !message.readBy.includes(admin.id)
    }));
    const recipients = admin.role === 'principal'
      ? adminStore.admins.filter((entry) => entry.role !== 'principal' && entry.status === 'approved').map((entry) => ({ id: entry.id, name: entry.profile?.fullName || entry.username, programme: entry.programme }))
      : [{ id: 'principal', name: 'Administrateur principal', programme: null }];
    sendJson(response, 200, { items, recipients, unread: items.filter((message) => message.unread).length });
    return;
  }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  if (request.method === 'POST' && requestUrl.pathname === '/api/messages') {
    try {
      const body = await readJsonBody(request, 4096);
      const text = String(body.text || '').trim();
      let to = String(body.to || '');
      if (admin.role !== 'principal') to = 'principal';
      else if (to !== 'all' && !adminStore.admins.some((entry) => entry.id === to && entry.role !== 'principal' && entry.status === 'approved')) {
        sendJson(response, 400, { error: 'Destinataire invalide.' });
        return;
      }
      if (text.length < 2 || text.length > 500) { sendJson(response, 400, { error: 'Le message doit contenir entre 2 et 500 caractères.' }); return; }
      const message = { id: randomUUID(), from: mine, to, text, createdAt: new Date().toISOString(), readBy: [mine] };
      messageStore.items.push(message);
      if (messageStore.items.length > 500) messageStore.items = messageStore.items.slice(-500);
      await writeJsonAtomic(messagesPath, messageStore);
      sendJson(response, 201, { message });
    } catch (error) {
      sendJson(response, error.statusCode || 400, { error: error.message });
    }
    return;
  }
  const match = requestUrl.pathname.match(/^\/api\/messages\/([a-f0-9-]{36})(?:\/(read))?$/i);
  const message = match && messageStore.items.find((entry) => entry.id === match[1]);
  if (!message || !messageVisibleTo(admin, message)) { sendJson(response, 404, { error: 'Message introuvable.' }); request.resume(); return; }
  if (match[2] === 'read' && request.method === 'POST') {
    request.resume();
    if (!message.readBy.includes(mine)) { message.readBy.push(mine); await writeJsonAtomic(messagesPath, messageStore); }
    sendJson(response, 200, { read: true });
    return;
  }
  if (!match[2] && request.method === 'DELETE') {
    if (message.from !== mine && admin.role !== 'principal') { sendJson(response, 403, { error: 'Vous ne pouvez supprimer que vos messages.' }); return; }
    messageStore.items = messageStore.items.filter((entry) => entry.id !== message.id);
    await writeJsonAtomic(messagesPath, messageStore);
    sendJson(response, 200, { removed: true });
    return;
  }
  sendJson(response, 405, { error: 'Action non prise en charge.' });
  request.resume();
}

/* ---------- Sauvegardes automatiques ---------- */
async function buildBackup() {
  return {
    version: 1, createdAt: new Date().toISOString(),
    admins: adminStore, activity: activityStore, visitors: visitorStore, stats: statsStore,
    announcements: announcementStore, pending: pendingStore, requests: requestStore, exams: examStore, messages: messageStore,
    catalogue: await readCatalogue()
  };
}

async function pruneBackups() {
  const names = (await fs.readdir(backupsDirectory)).filter((name) => /^(auto|manual)-[0-9-]+\.json$/.test(name));
  for (const prefix of [['auto-', 7], ['manual-', 10]]) {
    const group = names.filter((name) => name.startsWith(prefix[0])).sort().reverse();
    for (const stale of group.slice(prefix[1])) await fs.rm(path.join(backupsDirectory, stale), { force: true });
  }
}

async function ensureDailyBackup() {
  try {
    const name = `auto-${new Date().toISOString().slice(0, 10)}.json`;
    const target = path.join(backupsDirectory, name);
    try { await fs.access(target); } catch {
      await fs.writeFile(target, JSON.stringify(await buildBackup()), { encoding: 'utf8', mode: 0o600 });
      await pruneBackups();
    }
    await writePublicExams();
  } catch (error) {
    console.error('Sauvegarde automatique impossible :', error.message);
  }
}

async function handleBackups(request, response, requestUrl) {
  const principal = requirePrincipal(request, response);
  if (!principal) { request.resume(); return; }
  if (request.method === 'GET' && requestUrl.pathname === '/api/backups') {
    const names = (await fs.readdir(backupsDirectory)).filter((name) => /^(auto|manual)-[0-9-]+\.json$/.test(name)).sort().reverse();
    const items = [];
    for (const name of names) { const stats = await fs.stat(path.join(backupsDirectory, name)); items.push({ name, size: stats.size, createdAt: stats.mtime.toISOString() }); }
    sendJson(response, 200, { items });
    return;
  }
  if (request.method === 'POST' && requestUrl.pathname === '/api/backups') {
    request.resume();
    if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); return; }
    const name = `manual-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.json`;
    await fs.writeFile(path.join(backupsDirectory, name), JSON.stringify(await buildBackup()), { encoding: 'utf8', mode: 0o600 });
    await pruneBackups();
    await logActivity(principal, 'backup_saved', { name });
    sendJson(response, 201, { name });
    return;
  }
  const match = requestUrl.pathname.match(/^\/api\/backups\/((?:auto|manual)-[0-9-]+\.json)$/);
  if (request.method === 'GET' && match) {
    try {
      const data = await fs.readFile(path.join(backupsDirectory, match[1]));
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${match[1]}"` });
      response.end(data);
      await logActivity(principal, 'backup_downloaded', { name: match[1] });
    } catch { sendJson(response, 404, { error: 'Sauvegarde introuvable.' }); }
    return;
  }
  sendJson(response, 405, { error: 'Action non prise en charge.' });
  request.resume();
}

/* ---------- Import d'une archive ZIP ---------- */
const importPrograms = { l1: 'licence-1', l2: 'licence-2', l3: 'licence-3', m1: 'master-1-ia', m2: 'master-2-ia' };
const importTypes = { cours: 'cours', cm: 'cours', td: 'td', tp: 'tp', exam: 'examen', examen: 'examen', corrige: 'correction', correction: 'correction', video: 'video' };
const importTypeLabels = { cours: 'Cours', td: 'TD', tp: 'TP', examen: 'Examen', correction: 'Correction', video: 'Vidéo' };

function parseImportName(baseName) {
  const extension = path.extname(baseName).toLowerCase();
  const stem = baseName.slice(0, baseName.length - extension.length);
  const parts = stem.split('_').map((part) => part.trim()).filter(Boolean);
  if (!allowedExtensions.has(extension)) return { error: 'Format non accepté (PDF, DOC, DOCX, MP4).' };
  if (parts.length < 4) return { error: 'Nom non reconnu. Attendu : L2_S1_Module_TD1.pdf' };
  const programme = importPrograms[parts[0].toLowerCase()];
  const semesterMatch = parts[1].toLowerCase().match(/^s([12])$/);
  const typeMatch = parts[parts.length - 1].normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().match(/^([a-z]+)(\d*)$/);
  const baseType = typeMatch && importTypes[typeMatch[1]];
  if (!programme || !semesterMatch || !baseType) return { error: 'Nom non reconnu. Attendu : L2_S1_Module_TD1.pdf' };
  const type = extension === '.mp4' ? 'video' : baseType;
  const moduleName = parts.slice(2, -1).join(' ');
  const title = `${moduleName} — ${importTypeLabels[type]}${typeMatch[2] ? ' ' + typeMatch[2] : ''}`;
  if (!moduleName || moduleName.length > 100 || title.length > 100) return { error: 'Module ou titre trop long.' };
  const category = type === 'video' ? 'videos' : type === 'examen' ? 'annales' : 'matieres';
  return { programme, semester: `semestre-${semesterMatch[1]}`, type, category, module: moduleName, title, file: normalizeFilename(baseName), extension };
}

async function readZipEntries(zipPath) {
  const handle = await fs.open(zipPath, 'r');
  try {
    const { size } = await handle.stat();
    if (size < 22) throw Object.assign(new Error('Archive ZIP invalide.'), { statusCode: 400 });
    const tailLength = Math.min(size, 66000);
    const tail = Buffer.alloc(tailLength);
    await handle.read(tail, 0, tailLength, size - tailLength);
    let eocd = -1;
    for (let index = tailLength - 22; index >= 0; index -= 1) { if (tail.readUInt32LE(index) === 0x06054b50) { eocd = index; break; } }
    if (eocd < 0) throw Object.assign(new Error('Archive ZIP invalide.'), { statusCode: 400 });
    const count = tail.readUInt16LE(eocd + 10);
    const directorySize = tail.readUInt32LE(eocd + 12);
    const directoryOffset = tail.readUInt32LE(eocd + 16);
    if (count === 0xffff || directoryOffset === 0xffffffff || directorySize > 8 * 1024 * 1024) throw Object.assign(new Error('Archive ZIP64 ou trop volumineuse non prise en charge.'), { statusCode: 400 });
    if (count > 300) throw Object.assign(new Error('Maximum 300 fichiers par archive.'), { statusCode: 400 });
    const directory = Buffer.alloc(directorySize);
    await handle.read(directory, 0, directorySize, directoryOffset);
    const entries = [];
    let cursor = 0;
    for (let index = 0; index < count; index += 1) {
      if (directory.readUInt32LE(cursor) !== 0x02014b50) throw Object.assign(new Error('Archive ZIP corrompue.'), { statusCode: 400 });
      const flags = directory.readUInt16LE(cursor + 8);
      const nameLength = directory.readUInt16LE(cursor + 28);
      const extraLength = directory.readUInt16LE(cursor + 30);
      const commentLength = directory.readUInt16LE(cursor + 32);
      const name = directory.toString((flags & 0x800) ? 'utf8' : 'utf8', cursor + 46, cursor + 46 + nameLength);
      entries.push({
        name, flags, method: directory.readUInt16LE(cursor + 10), compressedSize: directory.readUInt32LE(cursor + 20),
        size: directory.readUInt32LE(cursor + 24), offset: directory.readUInt32LE(cursor + 42)
      });
      cursor += 46 + nameLength + extraLength + commentLength;
    }
    return entries;
  } finally {
    await handle.close();
  }
}

async function extractZipEntry(zipPath, entry, outputPath) {
  const handle = await fs.open(zipPath, 'r');
  let dataStart;
  try {
    const header = Buffer.alloc(30);
    await handle.read(header, 0, 30, entry.offset);
    if (header.readUInt32LE(0) !== 0x04034b50) throw new Error('En-tête local invalide.');
    dataStart = entry.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
  } finally {
    await handle.close();
  }
  let produced = 0;
  const guard = new Transform({
    transform(chunk, encoding, callback) {
      produced += chunk.length;
      callback(produced > maximumFileSize ? Object.assign(new Error('Fichier trop volumineux.'), { statusCode: 413 }) : null, chunk);
    }
  });
  const source = createReadStream(zipPath, { start: dataStart, end: dataStart + entry.compressedSize - 1 });
  const stages = entry.method === 8 ? [source, zlib.createInflateRaw(), guard, createWriteStream(outputPath, { flags: 'wx' })] : [source, guard, createWriteStream(outputPath, { flags: 'wx' })];
  await pipeline(...stages);
  return produced;
}

async function hashAndHead(filePath) {
  const hash = createHash('sha256');
  let head = Buffer.alloc(0);
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
    if (head.length < 16) head = Buffer.concat([head, chunk.subarray(0, 16 - head.length)]);
  }
  return { sha256: hash.digest('hex'), head };
}

async function handleImport(request, response, requestUrl) {
  const actor = getSessionAdmin(request);
  if (!actor) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  if (request.method !== 'POST') { sendJson(response, 405, { error: 'Méthode non prise en charge.' }); request.resume(); return; }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  const dry = requestUrl.searchParams.get('dry') === '1';
  const zipPath = path.join(temporaryDirectory, `${randomUUID()}.zip`);
  const created = [];
  const skipped = [];
  const moved = [];
  try {
    let received = 0;
    const guard = new Transform({
      transform(chunk, encoding, callback) {
        received += chunk.length;
        callback(received > maximumFileSize ? Object.assign(new Error('Archive trop volumineuse (1 Go maximum).'), { statusCode: 413 }) : null, chunk);
      }
    });
    await pipeline(request, guard, createWriteStream(zipPath, { flags: 'wx' }));
    const entries = await readZipEntries(zipPath);
    const catalogue = await readCatalogue();
    const seen = new Set();
    for (const entry of entries) {
      const base = path.posix.basename(entry.name.replaceAll('\\', '/'));
      if (!base || entry.name.endsWith('/') || entry.name.startsWith('__MACOSX') || base.startsWith('.')) continue;
      if (entry.flags & 1) { skipped.push({ name: base, reason: 'Fichier chiffré non pris en charge.' }); continue; }
      if (![0, 8].includes(entry.method) || entry.size === 0xffffffff) { skipped.push({ name: base, reason: 'Méthode de compression non prise en charge.' }); continue; }
      const meta = parseImportName(base);
      if (meta.error) { skipped.push({ name: base, reason: meta.error }); continue; }
      if (actor.role === 'programme' && actor.programme !== meta.programme) { skipped.push({ name: base, reason: 'Hors de votre parcours.' }); continue; }
      const href = `fichiers/${meta.category}/${encodeURIComponent(meta.file)}`;
      if (seen.has(href) || catalogue.some((item) => item.href === href) || pendingStore.items.some((item) => item.status === 'pending' && item.href === href)) {
        skipped.push({ name: base, reason: 'Un fichier portant ce nom existe déjà.' });
        continue;
      }
      seen.add(href);
      const summary = { name: base, title: meta.title, module: meta.module, type: meta.type, programme: meta.programme, semester: meta.semester };
      if (dry) { created.push(summary); continue; }

      const partPath = path.join(temporaryDirectory, `${randomUUID()}.part`);
      try {
        await extractZipEntry(zipPath, entry, partPath);
        const info = await hashAndHead(partPath);
        inspectIncoming(info, meta.extension, catalogue.concat(created.map((item) => ({ sha256: item.sha256, title: item.title }))));
        const resource = {
          title: meta.title, module: meta.module, category: meta.category, type: meta.type, programme: meta.programme, semester: meta.semester,
          description: '', file: meta.file, href, sha256: info.sha256
        };
        if (actor.role === 'programme') {
          const id = randomUUID();
          const objectKey = `pending/${id}${meta.extension}`;
          if (r2Client) await putR2File(partPath, objectKey, contentTypes[meta.extension]);
          else await fs.copyFile(partPath, path.join(pendingDirectory, `${id}${meta.extension}`), constants.COPYFILE_EXCL);
          pendingStore.items.push({
            id, status: 'pending', ...resource, storedAs: r2Client ? null : `${id}${meta.extension}`, objectKey, submittedBy: actor.id,
            submittedByName: actor.profile?.fullName || actor.username, submittedAt: new Date().toISOString()
          });
        } else {
          const folderPath = path.join(rootDirectory, 'fichiers', meta.category);
          await fs.mkdir(folderPath, { recursive: true });
          if (r2Client) await putR2File(partPath, r2KeyFromHref(href), contentTypes[meta.extension]);
          else { await fs.copyFile(partPath, path.join(folderPath, meta.file), constants.COPYFILE_EXCL); moved.push(path.join(folderPath, meta.file)); }
        }
        created.push({ ...summary, sha256: info.sha256, resource });
      } catch (error) {
        skipped.push({ name: base, reason: error.code === 'EEXIST' ? 'Un fichier portant ce nom existe déjà.' : error.message });
      } finally {
        await fs.rm(partPath, { force: true });
      }
    }
    if (!dry && created.length) {
      if (actor.role === 'programme') {
        await writeJsonAtomic(pendingPath, pendingStore);
      } else {
        try {
          const now = new Date().toISOString();
          await writeCatalogue([...catalogue, ...created.map((item) => ({ ...item.resource, addedAt: now }))]);
        } catch (error) {
          for (const file of moved) await fs.rm(file, { force: true });
          throw error;
        }
      }
      await logActivity(actor, 'zip_imported', { created: created.length, skipped: skipped.length, review: actor.role === 'programme' });
    }
    sendJson(response, 200, {
      dry, review: actor.role === 'programme',
      created: created.map(({ resource, sha256, ...rest }) => rest), skipped
    });
  } catch (error) {
    for (const file of moved) await fs.rm(file, { force: true });
    sendJson(response, error.statusCode || 500, { error: error.message });
  } finally {
    await fs.rm(zipPath, { force: true });
  }
}

function requireAdmin(request, response) {
  const admin = getSessionAdmin(request);
  if (!admin) sendJson(response, 401, { error: 'Connexion administrateur requise.' });
  return admin;
}

async function handleTrack(request, response) {
  if (!sameOrigin(request)) {
    sendJson(response, 403, { error: 'Origine refusée.' });
    request.resume();
    return;
  }
  try {
    const body = await readJsonBody(request, 1024);
    const href = String(body.href || '');
    const catalogue = await readCatalogue();
    if (!catalogue.some((resource) => resource.href === href)) {
      sendJson(response, 404, { error: 'Ressource inconnue.' });
      return;
    }
    const entry = statsStore.resources[href] || { opens: 0, downloads: 0, lastAt: null };
    if (body.kind === 'download') entry.downloads += 1; else entry.opens += 1;
    entry.lastAt = new Date().toISOString();
    statsStore.resources[href] = entry;
    await writeJsonAtomic(statsPath, statsStore);
    sendJson(response, 200, { recorded: true });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

function managedPath(resource) {
  let decodedHref;
  try {
    decodedHref = decodeURIComponent(resource.href);
  } catch {
    return null;
  }
  const expectedFolder = path.resolve(rootDirectory, 'fichiers', resource.category);
  const targetPath = path.resolve(rootDirectory, decodedHref);
  if (!uploadFolders.has(resource.category) || !decodedHref.startsWith(`fichiers/${resource.category}/`)
    || path.dirname(targetPath) !== expectedFolder || path.basename(targetPath) !== resource.file) return null;
  return targetPath;
}

async function updateResource(request, response, requestUrl, actor) {
  try {
    const body = await readJsonBody(request, 16 * 1024);
    const href = requestUrl.searchParams.get('href') || '';
    const catalogue = await readCatalogue();
    const resource = catalogue.find((item) => item.href === href);
    if (!resource) {
      sendJson(response, 404, { error: 'Cette ressource n’existe plus dans le catalogue.' });
      return;
    }
    if (actor.role === 'programme' && actor.programme !== resource.programme) {
      sendJson(response, 403, { error: 'Votre compte ne peut modifier que les ressources de son parcours.' });
      return;
    }
    const title = String(body.title ?? resource.title).trim();
    const moduleName = String(body.module ?? resource.module ?? '').trim();
    const type = String(body.type ?? resource.type);
    const semester = String(body.semester ?? resource.semester);
    const description = String(body.description ?? resource.description ?? '').trim();
    const programme = actor.role === 'principal' ? String(body.programme ?? resource.programme) : resource.programme;
    if (!title || title.length > 100 || !moduleName || moduleName.length > 100 || description.length > 240
      || !resourceTypes.has(type) || !semesters.has(semester) || !programmes.has(programme)) {
      sendJson(response, 400, { error: 'Titre, module, type, semestre ou parcours invalide.' });
      return;
    }
    const before = { title: resource.title, module: resource.module || '', type: resource.type, semester: resource.semester, programme: resource.programme };
    Object.assign(resource, { title, module: moduleName, type, semester, description, programme, updatedAt: new Date().toISOString() });
    await writeCatalogue(catalogue);
    await logActivity(actor, 'resource_updated', { title, module: moduleName, programme, href, before });
    sendJson(response, 200, { resource });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

async function replaceResourceFile(request, response, requestUrl, actor) {
  const href = requestUrl.searchParams.get('href') || '';
  try {
    const catalogue = await readCatalogue();
    const resource = catalogue.find((item) => item.href === href);
    if (!resource) {
      sendJson(response, 404, { error: 'Cette ressource n’existe plus dans le catalogue.' });
      request.resume();
      return;
    }
    if (actor.role === 'programme' && actor.programme !== resource.programme) {
      sendJson(response, 403, { error: 'Votre compte ne peut modifier que les ressources de son parcours.' });
      request.resume();
      return;
    }
    const targetPath = managedPath(resource);
    const uploadedName = normalizeFilename(requestUrl.searchParams.get('filename'));
    if (!targetPath || path.extname(uploadedName).toLowerCase() !== path.extname(resource.file).toLowerCase()) {
      sendJson(response, 400, { error: 'Le nouveau fichier doit avoir le même format que l’ancien.' });
      request.resume();
      return;
    }
    const temporaryPath = path.join(temporaryDirectory, `${randomUUID()}.upload`);
    let bytesReceived = 0;
    const sizeGuard = new Transform({
      transform(chunk, encoding, callback) {
        bytesReceived += chunk.length;
        callback(bytesReceived > maximumFileSize ? Object.assign(new Error('Le fichier dépasse la limite de 1 Go.'), { statusCode: 413 }) : null, chunk);
      }
    });
    try {
      await pipeline(request, sizeGuard, createWriteStream(temporaryPath, { flags: 'wx' }));
      if (bytesReceived === 0) throw Object.assign(new Error('Le fichier est vide.'), { statusCode: 400 });
      if (r2Client) await putR2File(temporaryPath, r2KeyFromHref(resource.href), contentTypes[path.extname(resource.file).toLowerCase()]);
      else await fs.rename(temporaryPath, targetPath);
    } catch (error) {
      await fs.rm(temporaryPath, { force: true });
      throw error;
    }
    resource.updatedAt = new Date().toISOString();
    await writeCatalogue(catalogue);
    await logActivity(actor, 'resource_file_replaced', { title: resource.title, module: resource.module || '', programme: resource.programme, href });
    sendJson(response, 200, { resource });
  } catch (error) {
    sendJson(response, error.statusCode || 500, { error: error.message });
  }
}

function canManageAnnouncement(admin, item) {
  return admin.role === 'principal' || item.authorId === admin.id || (item.programme && item.programme === admin.programme);
}

async function handleAnnouncements(request, response, requestUrl) {
  const admin = requireAdmin(request, response);
  if (!admin) { request.resume(); return; }
  if (request.method === 'GET') {
    sendJson(response, 200, { items: announcementStore.items.filter((item) => canManageAnnouncement(admin, item)) });
    return;
  }
  if (!sameOrigin(request)) {
    sendJson(response, 403, { error: 'Origine refusée.' });
    request.resume();
    return;
  }
  try {
    if (request.method === 'POST') {
      const body = await readJsonBody(request, 8 * 1024);
      const texts = Object.fromEntries(['fr', 'en', 'ar'].map((language) => [language, String(body[language] || '').trim()]));
      const requestedProgramme = String(body.programme || '');
      const level = body.level === 'important' ? 'important' : 'info';
      const expiresAt = body.expiresAt ? String(body.expiresAt) : null;
      if (!Object.values(texts).some(Boolean) || Object.values(texts).some((text) => text.length > 300)) {
        sendJson(response, 400, { error: 'Écrivez au moins un message (300 caractères maximum par langue).' });
        return;
      }
      if (requestedProgramme && !programmes.has(requestedProgramme)) {
        sendJson(response, 400, { error: 'Parcours invalide.' });
        return;
      }
      if (expiresAt && (!/^\d{4}-\d{2}-\d{2}$/.test(expiresAt) || Number.isNaN(Date.parse(expiresAt)))) {
        sendJson(response, 400, { error: 'Date d’expiration invalide.' });
        return;
      }
      const programme = admin.role === 'principal' ? (requestedProgramme || null) : admin.programme;
      const item = { id: randomUUID(), ...texts, programme, level, expiresAt, createdAt: new Date().toISOString(), authorId: admin.id, authorName: admin.profile?.fullName || admin.username };
      announcementStore.items.unshift(item);
      announcementStore.items.length = Math.min(announcementStore.items.length, 50);
      await writeJsonAtomic(announcementsPath, announcementStore);
      await writePublicAnnouncements();
      await logActivity(admin, 'announcement_created', { title: texts.fr || texts.en || texts.ar, programme });
      sendJson(response, 201, { item });
      return;
    }
    if (request.method === 'DELETE') {
      const id = requestUrl.searchParams.get('id') || '';
      const item = announcementStore.items.find((entry) => entry.id === id);
      if (!item || !canManageAnnouncement(admin, item)) {
        sendJson(response, item ? 403 : 404, { error: item ? 'Action non autorisée.' : 'Annonce introuvable.' });
        return;
      }
      announcementStore.items = announcementStore.items.filter((entry) => entry.id !== id);
      await writeJsonAtomic(announcementsPath, announcementStore);
      await writePublicAnnouncements();
      await logActivity(admin, 'announcement_deleted', { title: item.fr || item.en || item.ar, programme: item.programme });
      sendJson(response, 200, { deleted: id });
      return;
    }
    sendJson(response, 405, { error: 'Méthode non autorisée.' });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

async function handleBackup(request, response) {
  const principal = requirePrincipal(request, response);
  if (!principal) { request.resume(); return; }
  if (request.method === 'GET') {
    const backup = await buildBackup();
    const name = `sauvegarde-relizane-${new Date().toISOString().slice(0, 10)}.json`;
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${name}"` });
    response.end(JSON.stringify(backup, null, 2));
    await logActivity(principal, 'backup_downloaded');
    return;
  }
  if (!sameOrigin(request)) {
    sendJson(response, 403, { error: 'Origine refusée.' });
    request.resume();
    return;
  }
  try {
    const backup = await readJsonBody(request, maximumBackupBytes);
    const validAdmins = Array.isArray(backup?.admins?.admins) && backup.admins.admins.some((admin) => admin.role === 'principal' && admin.passwordHash && admin.passwordSalt);
    const validCatalogue = Array.isArray(backup?.catalogue) && backup.catalogue.every((item) => item && typeof item.href === 'string' && item.href.startsWith('fichiers/') && typeof item.title === 'string');
    if (backup?.version !== 1 || !validAdmins || !validCatalogue) {
      sendJson(response, 400, { error: 'Ce fichier n’est pas une sauvegarde valide.' });
      return;
    }
    adminStore = backup.admins;
    activityStore = Array.isArray(backup.activity?.entries) ? backup.activity : { entries: [] };
    visitorStore = backup.visitors && backup.visitors.days ? backup.visitors : { days: {}, visitorIds: [] };
    if (!Array.isArray(visitorStore.visitorIds)) visitorStore.visitorIds = [];
    statsStore = backup.stats && backup.stats.resources ? backup.stats : { resources: {} };
    announcementStore = Array.isArray(backup.announcements?.items) ? backup.announcements : { items: [] };
    requestStore = Array.isArray(backup.requests?.items) ? backup.requests : { items: [] };
    examStore = Array.isArray(backup.exams?.items) ? backup.exams : { items: [] };
    messageStore = Array.isArray(backup.messages?.items) ? backup.messages : { items: [] };
    await writeJsonAtomic(examsPath, examStore);
    await writeJsonAtomic(messagesPath, messageStore);
    await writePublicExams();
    pendingStore = { items: (Array.isArray(backup.pending?.items) ? backup.pending.items : []).filter((item) => item.status === 'rejected') };
    await writeJsonAtomic(requestsPath, requestStore);
    await writeJsonAtomic(pendingPath, pendingStore);
    await writeJsonAtomic(adminsPath, adminStore);
    await writeJsonAtomic(activityPath, activityStore);
    await writeJsonAtomic(visitorsPath, visitorStore);
    await writeJsonAtomic(statsPath, statsStore);
    await writeJsonAtomic(announcementsPath, announcementStore);
    await writePublicAnnouncements();
    await writeCatalogue(backup.catalogue);
    sessions.clear();
    accountFailures.clear();
    const restoredPrincipal = adminStore.admins.find((admin) => admin.role === 'principal');
    if (restoredPrincipal) await logActivity(restoredPrincipal, 'backup_restored', { resources: backup.catalogue.length, admins: adminStore.admins.length });
    sendJson(response, 200, { restored: true, resources: backup.catalogue.length, admins: adminStore.admins.length });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

async function serveStatic(request, response, pathname) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    response.writeHead(400).end('Chemin invalide');
    return;
  }

  const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  const normalizedRelativePath = relativePath.replaceAll('\\', '/');
  if (normalizedRelativePath === 'admin-server.js' || normalizedRelativePath === 'README.md' || normalizedRelativePath === '.gitignore' || normalizedRelativePath.startsWith('.git/') || normalizedRelativePath.startsWith('data/')) {
    response.writeHead(404).end('Fichier introuvable');
    return;
  }
  if (normalizedRelativePath.startsWith('fichiers/') && r2Client) {
    const key = r2KeyFromHref(normalizedRelativePath);
    if (!key) { response.writeHead(404).end('Fichier introuvable'); return; }
    try {
      const meta = await r2Client.send(new HeadObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key }));
      const size = Number(meta.ContentLength || 0);
      let start = 0, end = Math.max(0, size - 1), status = 200;
      const headers = { 'Content-Type': meta.ContentType || contentTypes[path.extname(key).toLowerCase()] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes', 'Content-Length': size };
      const range = /^bytes=(\\d*)-(\\d*)$/.exec(request.headers.range || '');
      if (range && (range[1] || range[2]) && size > 0) {
        if (range[1] === '') start = Math.max(0, size - Number(range[2]));
        else { start = Number(range[1]); if (range[2] !== '') end = Math.min(Number(range[2]), size - 1); }
        if (start > end || start >= size) { response.writeHead(416, { 'Content-Range': `bytes */${size}` }).end(); return; }
        status = 206; headers['Content-Range'] = `bytes ${start}-${end}/${size}`; headers['Content-Length'] = end - start + 1;
      }
      response.writeHead(status, headers);
      if (request.method === 'HEAD' || size === 0) { response.end(); return; }
      const object = await r2Client.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key, ...(status === 206 ? { Range: `bytes=${start}-${end}` } : {}) }));
      object.Body.pipe(response);
    } catch { if (!response.headersSent) response.writeHead(404).end('Fichier introuvable'); else response.destroy(); }
    return;
  }

  const filePath = path.resolve(rootDirectory, relativePath);
  if (filePath !== rootDirectory && !filePath.startsWith(`${rootDirectory}${path.sep}`)) {
    response.writeHead(403).end('Accès refusé');
    return;
  }

  try {
    const stats = await fs.stat(filePath);
    const resolvedPath = stats.isDirectory() ? path.join(filePath, 'index.html') : filePath;
    const contentType = contentTypes[path.extname(resolvedPath).toLowerCase()] || 'application/octet-stream';
    const headers = { 'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff' };
    if (['.html', '.js', '.css'].includes(path.extname(resolvedPath).toLowerCase())) {
      headers['Cache-Control'] = 'no-cache';
    }
    if (['admin.html', 'profile.html', 'assets/js/admin.js', 'assets/js/admin-dashboard.js', 'assets/js/admin-panel.js', 'admin-login.html', 'assets/js/login.js'].includes(relativePath)) {
      headers['Cache-Control'] = 'no-store';
    }
    const size = (await fs.stat(resolvedPath)).size;
    headers['Accept-Ranges'] = 'bytes';
    let start = 0;
    let end = size - 1;
    let status = 200;
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range || '');
    if (range && (range[1] || range[2]) && size > 0) {
      if (range[1] === '') {
        start = Math.max(0, size - Number(range[2]));
      } else {
        start = Number(range[1]);
        if (range[2] !== '') end = Math.min(Number(range[2]), size - 1);
      }
      if (start > end || start >= size) {
        response.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
        return;
      }
      status = 206;
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    }
    headers['Content-Length'] = size === 0 ? 0 : end - start + 1;
    response.writeHead(status, headers);
    if (request.method === 'HEAD' || size === 0) {
      response.end();
      return;
    }
    createReadStream(resolvedPath, { start, end }).pipe(response);
  } catch {
    response.writeHead(404).end('Fichier introuvable');
  }
}

const server = http.createServer((request, response) => {
  const requestUrl = new URL(request.url, `http://${host}:${port}`);

  if (requestUrl.pathname === '/api/login' && request.method === 'POST') {
    handleLogin(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/session' && request.method === 'GET') {
    const admin = getSessionAdmin(request);
    sendJson(response, 200, { authenticated: Boolean(admin), admin: admin ? publicAdmin(admin, admin.role === 'principal') : null });
    return;
  }

  if (requestUrl.pathname === '/api/visit' && request.method === 'POST') {
    handleVisitorCount(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/track' && request.method === 'POST') {
    handleTrack(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/ai/chat') {
    handleAiChat(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/public/catalogue' && request.method === 'GET') {
    readCatalogue().then((items) => sendJson(response, 200, items))
      .catch(() => sendJson(response, 500, { error: 'Impossible de charger les ressources.' }));
    return;
  }
  if (requestUrl.pathname === '/api/public/announcements' && request.method === 'GET') {
    const today = new Date().toISOString().slice(0, 10);
    const items = (announcementStore?.items || []).filter((item) => !item.expiresAt || item.expiresAt >= today)
      .map(({ id, fr, en, ar, programme, level, expiresAt, createdAt }) => ({ id, fr, en, ar, programme, level, expiresAt, createdAt }));
    sendJson(response, 200, items);
    return;
  }
  if (requestUrl.pathname === '/api/public/exams' && request.method === 'GET') {
    const limit = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const items = (examStore?.items || []).filter((item) => item.date >= limit)
      .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')))
      .map(({ programme, module, kind, date, time, room, note }) => ({ programme, module, kind, date, time, room, note }));
    sendJson(response, 200, items);
    return;
  }
  if (requestUrl.pathname === '/api/requests' && request.method === 'POST') {
    handlePublicRequest(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/logout' && request.method === 'POST') {
    if (!sameOrigin(request)) {
      sendJson(response, 403, { error: 'Origine de déconnexion refusée.' });
      return;
    }
    const token = getSession(request);
    if (token) {
      sessions.delete(token);
    }
    response.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Set-Cookie': `${sessionCookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`
    });
    response.end(JSON.stringify({ authenticated: false }));
    return;
  }

  if (requestUrl.pathname === '/api/public/quizzes' || requestUrl.pathname.startsWith('/api/public/quizzes/')) {
    handleQuizApi(request,response,requestUrl).catch(error=>{if(!response.headersSent)sendJson(response,500,{error:'Impossible de charger cette évaluation.'});});
    return;
  }

  if (!protectAdminRoute(request, response, requestUrl.pathname)) {
    return;
  }

  if (requestUrl.pathname.startsWith('/api/') && requestUrl.pathname !== '/api/profile') {
    const pendingAdmin = getSessionAdmin(request);
    if (pendingAdmin?.mustChangePassword) {
      sendJson(response, 403, { error: 'Changez votre mot de passe avant de continuer.', mustChangePassword: true });
      request.resume();
      return;
    }
  }

  if (requestUrl.pathname === '/api/quizzes' || requestUrl.pathname.startsWith('/api/quizzes/')) {
    handleQuizApi(request,response,requestUrl).catch(error=>{if(!response.headersSent)sendJson(response,500,{error:'Impossible de traiter cette opération.'});});
    return;
  }

  if (requestUrl.pathname === '/api/pending' || requestUrl.pathname.startsWith('/api/pending/')) {
    handlePending(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/exams') {
    handleExams(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/messages' || requestUrl.pathname.startsWith('/api/messages/')) {
    handleMessages(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/backups' || requestUrl.pathname.startsWith('/api/backups/')) {
    handleBackups(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/import') {
    const operation = uploadQueue.then(() => handleImport(request, response, requestUrl));
    uploadQueue = operation.catch(() => {});
    operation.catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/requests' || requestUrl.pathname.startsWith('/api/requests/')) {
    handleRequests(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/announcements') {
    handleAnnouncements(request, response, requestUrl);
    return;
  }

  if (requestUrl.pathname === '/api/backup' || requestUrl.pathname === '/api/backup/restore') {
    handleBackup(request, response);
    return;
  }

  if ((requestUrl.pathname === '/api/resources' && request.method === 'PATCH') || (requestUrl.pathname === '/api/resources/replace' && request.method === 'POST')) {
    if (!sameOrigin(request)) {
      sendJson(response, 403, { error: 'Origine refusée.' });
      request.resume();
      return;
    }
    const actor = requireAdmin(request, response);
    if (!actor) { request.resume(); return; }
    const task = requestUrl.pathname === '/api/resources' ? updateResource : replaceResourceFile;
    const operation = uploadQueue.then(() => task(request, response, requestUrl, actor));
    uploadQueue = operation.catch(() => {});
    operation.catch((error) => sendJson(response, 500, { error: error.message }));
    return;
  }

  if (requestUrl.pathname === '/api/admins' || requestUrl.pathname.startsWith('/api/admins/')) {
    handleAdminManagement(request, response, requestUrl);
    return;
  }

  if (requestUrl.pathname === '/api/profile') {
    handleProfile(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/overview' && request.method === 'GET') {
    const principal = requirePrincipal(request, response);
    if (!principal) return;
    readCatalogue().then((catalogue) => {
      const hours = new Array(24).fill(0);
      Object.values(visitorStore.days || {}).forEach((day) => { (day.hours || []).forEach((count, hour) => { hours[hour] += count || 0; }); });
      const byProgramme = {};
      for (const code of programmes) byProgramme[code] = { resources: 0, opens: 0, downloads: 0 };
      const unopened = [];
      for (const resource of catalogue) {
        const stat = statsStore.resources[resource.href] || { opens: 0, downloads: 0 };
        const row = byProgramme[resource.programme];
        if (row) { row.resources += 1; row.opens += stat.opens || 0; row.downloads += stat.downloads || 0; }
        if (!(stat.opens || 0) && !(stat.downloads || 0)) unopened.push({ title: resource.title, module: resource.module || '', programme: resource.programme, addedAt: resource.addedAt || null });
      }
      unopened.sort((a, b) => String(a.addedAt || '').localeCompare(String(b.addedAt || '')));
      sendJson(response, 200, {
        visitors: { ...getVisitorSummary(), hours },
        admins: adminStore.admins.map((admin) => publicAdmin(admin, true)),
        pendingCount: pendingStore.items.filter((item) => item.status === 'pending').length,
        openRequests: requestStore.items.filter((item) => item.status === 'open').length,
        byProgramme, unopened: unopened.slice(0, 20), unopenedTotal: unopened.length,
        programmeNames
      });
    }).catch((error) => sendJson(response, 500, { error: error.message }));
    return;
  }

  if (requestUrl.pathname === '/api/activity' && request.method === 'GET') {
    if (!requirePrincipal(request, response)) return;
    sendJson(response, 200, { entries: activityStore.entries.slice(0, 500) });
    return;
  }

  if (requestUrl.pathname === '/api/catalogue' && request.method === 'GET') {
    const admin = getSessionAdmin(request);
    if (!admin) {
      sendJson(response, 401, { error: 'Connexion administrateur requise.' });
      return;
    }
    readCatalogue().then((catalogue) => {
      const visible = admin.role === 'principal' ? catalogue : catalogue.filter((resource) => resource.programme === admin.programme);
      sendJson(response, 200, visible.map((resource) => ({ ...resource, opens: statsStore.resources[resource.href]?.opens || 0, downloads: statsStore.resources[resource.href]?.downloads || 0 })));
    }).catch((error) => {
      sendJson(response, 500, { error: error.message });
    });
    return;
  }

  if (requestUrl.pathname === '/api/resources/drive' && request.method === 'POST') {
    if(!sameOrigin(request)){sendJson(response,403,{error:'Origine refusée.'});request.resume();return;}
    const actor=getSessionAdmin(request);
    if(!actor){sendJson(response,401,{error:'Connexion administrateur requise.'});request.resume();return;}
    handleDriveResource(request,response,actor);return;
  }

  if (requestUrl.pathname === '/api/resources' && request.method === 'POST') {
    const origin = request.headers.origin;
    if (origin && !sameOrigin(request)) {
      sendJson(response, 403, { error: 'Les ajouts sont autorisés uniquement depuis cet outil local.' });
      request.resume();
      return;
    }

    const actor = getSessionAdmin(request);
    if (!actor) {
      sendJson(response, 401, { error: 'Connexion administrateur requise.' });
      request.resume();
      return;
    }
    const operation = uploadQueue.then(() => saveResource(request, response, requestUrl, actor));
    uploadQueue = operation.catch(() => {});
    operation.catch((error) => sendJson(response, 500, { error: error.message }));
    return;
  }

  if (requestUrl.pathname === '/api/resources' && request.method === 'DELETE') {
    const origin = request.headers.origin;
    if (origin && !sameOrigin(request)) {
      sendJson(response, 403, { error: 'Les suppressions sont autorisées uniquement depuis cet outil local.' });
      return;
    }

    const actor = getSessionAdmin(request);
    if (!actor) {
      sendJson(response, 401, { error: 'Connexion administrateur requise.' });
      return;
    }
    const operation = uploadQueue.then(() => deleteResource(response, requestUrl, actor));
    uploadQueue = operation.catch(() => {});
    operation.catch((error) => sendJson(response, 500, { error: error.message }));
    return;
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end('Méthode non autorisée');
    return;
  }
  serveStatic(request, response, requestUrl.pathname);
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Le port ${port} est déjà utilisé : une ancienne copie du serveur tourne encore.`);
    console.error('Fermez-la (Ctrl+C dans son terminal) ou exécutez dans PowerShell :');
    console.error(`  Get-NetTCPConnection -LocalPort ${port} | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }`);
    console.error('Ou lancez celui-ci sur un autre port :  $env:PORT=4174; node admin-server.js');
  } else {
    console.error('Erreur du serveur :', error.message);
  }
  process.exit(1);
});

initializeDatabase().then(() => initializePrivateStores()).then(async () => {
  await migrateLocalResourcesToR2();
  await ensureDailyBackup();
  setInterval(ensureDailyBackup, 60 * 60 * 1000).unref();
  server.listen(port, host, () => {
    console.log(`Serveur prêt sur ${host}:${port} (${process.env.NODE_ENV || 'development'}).`);
    console.log(`Administration : /admin-login.html; comptes chargés : ${adminStore.admins.length}; parcours : ${programmes.size}.`);
  });
}).catch(async (error) => {
  if (databasePool) await databasePool.end().catch(() => {});
  console.error('Impossible d’initialiser les fichiers privés d’administration:', error.message);
  process.exitCode = 1;
});
),new RegExp('^/drive/folders/[A-Za-z0-9_-]{10,120}
  const href = requestUrl.searchParams.get('href') || '';
  const catalogue = await readCatalogue();
  const resourceIndex = catalogue.findIndex((resource) => resource.href === href);
  if (resourceIndex < 0) {
    sendJson(response, 404, { error: 'Cette ressource n’existe plus dans le catalogue.' });
    return;
  }

  const resource = catalogue[resourceIndex];
  if (actor.role === 'programme' && actor.programme !== resource.programme) {
    sendJson(response, 403, { error: 'Votre compte ne peut supprimer que les ressources de son parcours.' });
    return;
  }
  let decodedHref;
  try {
    decodedHref = decodeURIComponent(resource.href);
  } catch {
    sendJson(response, 400, { error: 'Le chemin du fichier est invalide.' });
    return;
  }

  const expectedFolder = path.resolve(rootDirectory, 'fichiers', resource.category);
  const targetPath = path.resolve(rootDirectory, decodedHref);
  if (!uploadFolders.has(resource.category)
    || !decodedHref.startsWith(`fichiers/${resource.category}/`)
    || path.dirname(targetPath) !== expectedFolder
    || path.basename(targetPath) !== resource.file) {
    sendJson(response, 400, { error: 'La ressource ne pointe pas vers un fichier géré par le site.' });
    return;
  }

  const archivedPath = `${targetPath}.${randomUUID()}.deleting`;
  let fileArchived = false;
  const objectKey = r2KeyFromHref(resource.href);
  try {
    if (!r2Client) { try { await fs.rename(targetPath, archivedPath); fileArchived = true; } catch (error) { if (error.code !== 'ENOENT') throw error; } }
    const updatedCatalogue = catalogue.filter((_, index) => index !== resourceIndex);
    try { await writeCatalogue(updatedCatalogue); }
    catch (error) { if (!r2Client && fileArchived) await fs.rename(archivedPath, targetPath); throw error; }
    if (r2Client) await deleteR2Object(objectKey);
    if (fileArchived) await fs.rm(archivedPath, { force: true });
    await logActivity(actor, 'resource_deleted', { title: resource.title, module: resource.module || '', category: resource.category, type: resource.type || '', programme: resource.programme, semester: resource.semester || '', href: resource.href });
    sendJson(response, 200, { deleted: resource });
  } catch (error) {
    sendJson(response, 500, { error: error.message });
  }
}

function publicPending(item) {
  const { storedAs, ...rest } = item;
  return rest;
}

function pendingVisibleTo(admin, item) {
  return admin.role === 'principal' || item.submittedBy === admin.id;
}

async function handlePending(request, response, requestUrl) {
  const admin = getSessionAdmin(request);
  if (!admin) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  const pathname = requestUrl.pathname;

  if (pathname === '/api/pending' && request.method === 'GET') {
    sendJson(response, 200, { items: pendingStore.items.filter((item) => pendingVisibleTo(admin, item)).map(publicPending) });
    return;
  }
  const match = pathname.match(/^\/api\/pending\/([a-f0-9-]{36})(?:\/(approve|reject|file))?$/i);
  if (!match) { sendJson(response, 404, { error: 'Introuvable.' }); request.resume(); return; }
  const item = pendingStore.items.find((entry) => entry.id === match[1]);
  if (!item || !pendingVisibleTo(admin, item)) { sendJson(response, 404, { error: 'Soumission introuvable.' }); request.resume(); return; }
  const action = match[2];
  const storedPath = item.storedAs ? path.join(pendingDirectory, item.storedAs) : null;
  if (action === 'file' && request.method === 'GET') {
    try {
      const headers = { 'Content-Type': contentTypes[path.extname(item.file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(item.file)}` };
      if (r2Client && item.objectKey) {
        const object = await r2Client.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: item.objectKey }));
        if (object.ContentLength != null) headers['Content-Length'] = object.ContentLength;
        response.writeHead(200, headers); object.Body.pipe(response);
      } else {
        const stats = await fs.stat(storedPath); headers['Content-Length'] = stats.size;
        response.writeHead(200, headers); createReadStream(storedPath).pipe(response);
      }
    } catch { sendJson(response, 404, { error: 'Fichier introuvable.' }); }
    return;
  }

  if (request.method === 'GET') { sendJson(response, 200, { item: publicPending(item) }); return; }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }

  if (!action && request.method === 'DELETE') {
    if (item.status === 'pending' && admin.role !== 'principal' && item.submittedBy !== admin.id) { sendJson(response, 403, { error: 'Refusé.' }); return; }
    if (r2Client && item.objectKey) await deleteR2Object(item.objectKey);
    else if (storedPath) await fs.rm(storedPath, { force: true });
    pendingStore.items = pendingStore.items.filter((entry) => entry.id !== item.id);
    await writeJsonAtomic(pendingPath, pendingStore);
    await logActivity(admin, item.status === 'pending' ? 'submission_withdrawn' : 'submission_dismissed', { title: item.title, href: item.href });
    sendJson(response, 200, { removed: true });
    return;
  }

  if (admin.role !== 'principal' || request.method !== 'POST' || !['approve', 'reject'].includes(action)) {
    sendJson(response, 403, { error: 'Seul l’administrateur principal peut valider les ressources.' });
    request.resume();
    return;
  }
  if (item.status !== 'pending') { sendJson(response, 409, { error: 'Cette soumission a déjà été traitée.' }); request.resume(); return; }

  if (action === 'reject') {
    let reason = '';
    try { reason = String((await readJsonBody(request, 2048)).reason || '').trim().slice(0, 200); } catch { reason = ''; }
    if (r2Client && item.objectKey) await deleteR2Object(item.objectKey);
    else if (storedPath) await fs.rm(storedPath, { force: true });
    Object.assign(item, { status: 'rejected', reason, reviewedAt: new Date().toISOString(), reviewedBy: admin.id });
    await writeJsonAtomic(pendingPath, pendingStore);
    await logActivity(admin, 'submission_rejected', { title: item.title, module: item.module, programme: item.programme, href: item.href, submittedBy: item.submittedByName });
    sendJson(response, 200, { item: publicPending(item) });
    return;
  }

  request.resume();
  const operation = uploadQueue.then(async () => {
    const catalogue = await readCatalogue();
    if (catalogue.some((resource) => resource.href === item.href)) {
      sendJson(response, 409, { error: 'Un fichier portant ce nom existe déjà dans le catalogue.' });
      return;
    }
    const folderPath = path.join(rootDirectory, 'fichiers', item.category);
    const targetPath = path.join(folderPath, item.file);
    await fs.mkdir(folderPath, { recursive: true });
    const destinationKey = r2KeyFromHref(item.href);
    if (r2Client) await copyR2Object(item.objectKey, destinationKey);
    else await fs.copyFile(storedPath, targetPath, constants.COPYFILE_EXCL);
    const resource = {
      title: item.title, module: item.module, category: item.category, type: item.type, programme: item.programme,
      semester: item.semester, description: item.description, file: item.file, href: item.href, sha256: item.sha256, addedAt: new Date().toISOString()
    };
    try { await writeCatalogue([...catalogue, resource]); }
    catch (error) { if (r2Client) await deleteR2Object(destinationKey); else await fs.rm(targetPath, { force: true }); throw error; }
    if (r2Client) await deleteR2Object(item.objectKey);
    else if (storedPath) await fs.rm(storedPath, { force: true });
    pendingStore.items = pendingStore.items.filter((entry) => entry.id !== item.id);
    await writeJsonAtomic(pendingPath, pendingStore);
    await logActivity(admin, 'submission_approved', { title: item.title, module: item.module, programme: item.programme, href: item.href, submittedBy: item.submittedByName });
    sendJson(response, 200, { resource });
  });
  uploadQueue = operation.catch(() => {});
  operation.catch((error) => sendJson(response, error.code === 'EEXIST' ? 409 : 500, { error: error.code === 'EEXIST' ? 'Un fichier portant ce nom existe déjà.' : error.message }));
}


const quizGenerationAttempts = new Map();

function quizRateLimited(request) {
  const key = request.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (quizGenerationAttempts.get(key) || []).filter((time) => now - time < 60 * 60 * 1000);
  if (recent.length >= 3) { quizGenerationAttempts.set(key, recent); return true; }
  recent.push(now); quizGenerationAttempts.set(key, recent); return false;
}

function extractPdfText(buffer) {
  const chunks = [];
  const source = buffer.toString('latin1');
  const streamPattern = /<<(.*?)>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match;
  while ((match = streamPattern.exec(source)) && chunks.join('').length < 60000) {
    let raw = Buffer.from(match[2], 'latin1');
    if (/\/FlateDecode/.test(match[1])) {
      try { raw = zlib.inflateSync(raw); } catch { try { raw = zlib.inflateRawSync(raw); } catch { continue; } }
    }
    const content = raw.toString('latin1');
    const tokens = /\(((?:\\.|[^\\)])*)\)\s*Tj|\[((?:.|\n)*?)\]\s*TJ/g;
    let token;
    while ((token = tokens.exec(content))) {
      const value = token[1] !== undefined ? token[1] : (token[2].match(/\(((?:\\.|[^\\])*)\)/g) || []).join(' ');
      chunks.push(value.replace(/\\([()\\])/g, '$1').replace(/\\n/g, ' ').replace(/\\[rbtf]/g, ' '), ' ');
    }
  }
  return chunks.join('').replace(/[^\x20-\x7E\u0600-\u06FF\u00C0-\u024F\s]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 14000);
}

async function getQuizSourceContext(programme, semester, moduleName) {
  const catalogue = await readCatalogue();
  const matched = catalogue.filter((item) => item.programme === programme && item.semester === semester &&
    String(item.module || '').toLocaleLowerCase().includes(moduleName.toLocaleLowerCase()) &&
    ['cours','td','tp'].includes(String(item.type || '').toLowerCase())).slice(0, 4);
  const excerpts = [];
  let readableCount = 0;
  for (const item of matched) {
    let excerpt = [item.title, item.module, item.description].filter(Boolean).join(' — ');
    const key = r2KeyFromHref(item.href);
    if (key && r2Client && /\\.pdf$/i.test(item.file || '')) {
      try {
        const object = await r2Client.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key }));
        const bytes = Buffer.from(await object.Body.transformToByteArray());
        const extracted = extractPdfText(bytes);
        if (extracted.length > 100) readableCount += 1;
        excerpt += ' | Extrait du PDF: ' + extracted;
      } catch (error) { console.warn('Quiz PDF extraction skipped:', error.message); }
    }
    excerpts.push(excerpt.slice(0, 5000));
  }
  return { resources: matched.map(({title,module,type,description,href})=>({title,module,type,description,href})), excerpts: excerpts.join('\\n\\n').slice(0, 16000), readableCount, r2Available: Boolean(r2Client) };
}

async function handleQuizApi(request, response, requestUrl) {
  const admin = getSessionAdmin(request);
  const publicMatch = requestUrl.pathname === '/api/public/quizzes' || requestUrl.pathname.startsWith('/api/public/quizzes/');
  if (publicMatch && request.method === 'GET') {
    if (!databasePool) { sendJson(response, 503, { error: 'Base de données indisponible.' }); return; }
    const publicId = requestUrl.pathname.split('/').filter(Boolean)[3];
    if (publicId) {
      const result = await databasePool.query("SELECT id,programme,semester,module,title,language,payload FROM quiz_assessments WHERE id=$1 AND status='published'",[publicId]);
      if (!result.rowCount) { sendJson(response,404,{error:'Évaluation introuvable.'}); return; }
      const item=result.rows[0], payload=item.payload;
      const candidateId=String(requestUrl.searchParams.get('candidateId')||'');
      const validCandidate=/^[a-f0-9-]{36}$/i.test(candidateId);
      const attemptsResult=validCandidate?await databasePool.query("SELECT COUNT(*)::int AS count FROM quiz_attempts WHERE quiz_id=$1 AND answers->>'candidateId'=$2",[item.id,candidateId]):{rows:[{count:0}]};
      const questions=payload.questions.map(q=>{const opts=q.options.map((text,index)=>({text,index})).sort(()=>Math.random()-.5);return {id:q.id,prompt:q.prompt,options:opts.map(x=>x.text),optionKeys:opts.map(x=>x.index),difficulty:q.difficulty};}).sort(()=>Math.random()-.5);
      sendJson(response,200,{item:{id:item.id,programme:item.programme,semester:item.semester,module:item.module,title:item.title,language:item.language,description:payload.description,timeLimitMinutes:payload.timeLimitMinutes||30,maxAttempts:payload.maxAttempts||2,attemptsUsed:attemptsResult.rows[0].count,questions}});
      return;
    }
    const result = await databasePool.query("SELECT id,programme,semester,module,title,language,payload->>'description' AS description, jsonb_array_length(payload->'questions') AS question_count, COALESCE((payload->>'timeLimitMinutes')::int,30) AS time_limit_minutes, COALESCE((payload->>'maxAttempts')::int,2) AS max_attempts FROM quiz_assessments WHERE status='published' ORDER BY published_at DESC");
    sendJson(response, 200, { items: result.rows }); return;
  }
  if (publicMatch && request.method === 'POST') {
    if (!databasePool || !requestUrl.pathname.endsWith('/attempt')) { request.resume(); sendJson(response,404,{error:'Route introuvable.'}); return; }
    try {
      const quizId=requestUrl.pathname.split('/').filter(Boolean)[3];
      const body=await readJsonBody(request,12000);
      const found=await databasePool.query("SELECT payload FROM quiz_assessments WHERE id=$1 AND status='published'",[quizId]);
      if (!found.rowCount) { sendJson(response,404,{error:'Évaluation introuvable.'}); return; }
      const payload=found.rows[0].payload, questions=payload.questions;
      const candidateId=String(body.candidateId||'');
      if (!/^[a-f0-9-]{36}$/i.test(candidateId) || !Array.isArray(body.answers) || body.answers.length>questions.length) { sendJson(response,400,{error:'Réponses ou identifiant invalides.'}); return; }
      const maxAttempts=Math.max(1,Math.min(5,Number(payload.maxAttempts)||2));
      const attempts=await databasePool.query("SELECT COUNT(*)::int AS count FROM quiz_attempts WHERE quiz_id=$1 AND answers->>'candidateId'=$2",[quizId,candidateId]);
      if (attempts.rows[0].count>=maxAttempts) { sendJson(response,429,{error:'Nombre maximal de tentatives atteint.'}); return; }
      const elapsedSeconds=Number(body.elapsedSeconds), timeLimitSeconds=Math.max(5,Math.min(180,Number(payload.timeLimitMinutes)||30))*60;
      if (!Number.isFinite(elapsedSeconds)||elapsedSeconds<0||elapsedSeconds>timeLimitSeconds+5) { sendJson(response,400,{error:'Le temps imparti est dépassé.'}); return; }
      const submitted=new Map(body.answers.filter(a=>a&&typeof a.questionId==='string').map(a=>[a.questionId,Number(a.optionIndex)]));
      let score=0;
      const corrections=questions.map(q=>{const correct=submitted.get(q.id)===q.correctIndex;if(correct)score++;return {questionId:q.id,correctOption:q.options[q.correctIndex],correct,explanation:q.explanation||''};});
      await databasePool.query('INSERT INTO quiz_attempts(id,quiz_id,answers,score,total) VALUES($1,$2,$3::jsonb,$4,$5)',[randomUUID(),quizId,JSON.stringify({candidateId,answers:body.answers,elapsedSeconds}),score,questions.length]);
      sendJson(response,200,{score,total:questions.length,corrections});return;
    } catch(error) { sendJson(response,400,{error:'Impossible de corriger cette tentative.'});return; }
  }
  if (!admin) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  if (!databasePool) { sendJson(response, 503, { error: 'Stockage PostgreSQL indisponible.' }); request.resume(); return; }
  try {
    if (request.method === 'GET') {
      const result = await databasePool.query(
        'SELECT id,programme,semester,module,title,language,status,payload,created_at,published_at FROM quiz_assessments WHERE ($1=$2 OR programme=$3) ORDER BY created_at DESC LIMIT 50',
        [admin.role, 'principal', admin.programme || '']
      );
      sendJson(response, 200, { items: result.rows }); return;
    }
    if (request.method === 'POST' && requestUrl.pathname === '/api/quizzes/generate') {
      if (quizRateLimited(request)) { sendJson(response, 429, { error: 'Limite de génération atteinte : 3 générations par heure.' }); return; }
      const body = await readJsonBody(request, 8192);
      const programme = String(body.programme || '');
      const semester = String(body.semester || '');
      const moduleName = String(body.module || '').trim().slice(0,100);
      const count = Math.max(5, Math.min(20, Number(body.count) || 10));
      const timeLimitMinutes = Math.max(5, Math.min(180, Number(body.timeLimitMinutes) || 30));
      const maxAttempts = Math.max(1, Math.min(5, Number(body.maxAttempts) || 2));
      const kind = ['quiz','exam'].includes(body.kind) ? body.kind : 'quiz';
      if (!programmes.has(programme) || (admin.role === 'programme' && admin.programme !== programme) || !semesters.has(semester) || !moduleName) {
        sendJson(response, 400, { error: 'Parcours, semestre ou module invalide.' }); return;
      }
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) { sendJson(response, 503, { error: 'Gemini est indisponible.' }); return; }
      const context = await getQuizSourceContext(programme, semester, moduleName);
      const language = ['fr','ar','en'].includes(body.language) ? body.language : 'auto';
      const langInstruction = language === 'auto' ? 'Use the predominant language of the supplied course excerpts; if no excerpt exists, use French.' : ({fr:'French',ar:'Modern Standard Arabic',en:'English'})[language];
      const prompt = [
        'Create an original university-level assessment as strict JSON only.',
        'Return exactly: {"title":"...","description":"...","language":"fr|ar|en","questions":[{"prompt":"...","options":["A","B","C","D"],"correctIndex":0,"explanation":"...","difficulty":"easy|medium|hard"}]}',
        'Generate exactly '+count+' multiple-choice questions. Mix difficulty: roughly one third easy, one third medium, one third hard.',
        'Assessment strategy: time limit '+timeLimitMinutes+' minutes; maximum '+maxAttempts+' attempts per candidate browser profile; question and option order randomized.',
        'Language: '+langInstruction+'.',
        'Assessment type: '+(kind==='exam'?'practice exam':'quiz')+'.',
        'Academic scope: '+programme+', '+semester+', module '+moduleName+'.',
        'Use the provided resource excerpts as the primary source. You may supplement gaps with standard, well-established subject knowledge. Never invent claims about the University or its official examinations.',
        'Each question must have four distinct plausible options, exactly one correct answer, and a concise explanation. No markdown fences.',
        'SOURCE EXCERPTS:\\n'+(context.excerpts || 'No readable course file was found. Use standard subject knowledge and label the draft for careful teacher review.')
      ].join('\\n\\n');
      const model = /^[a-zA-Z0-9._-]{1,100}$/.test(process.env.GEMINI_MODEL || '') ? process.env.GEMINI_MODEL : 'gemini-3.5-flash-lite';
      const controller = new AbortController(); const timeout = setTimeout(()=>controller.abort(), 40000);
      let upstream;
      try {
        upstream = await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent', {
          method:'POST', headers:{'Content-Type':'application/json','x-goog-api-key':apiKey}, signal:controller.signal,
          body:JSON.stringify({contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{temperature:0.45,maxOutputTokens:6000,responseMimeType:'application/json'}})
        });
      } finally { clearTimeout(timeout); }
      if (!upstream.ok) { const e=await upstream.json().catch(()=>({})); console.error('Gemini quiz generation error',upstream.status,e.error?.status||''); sendJson(response, upstream.status===429?429:502,{error:upstream.status===429?'Quota Gemini atteinte temporairement.':'La génération Gemini a échoué.'}); return; }
      const raw = (await upstream.json()).candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('').trim() || '';
      let quiz;
      try { quiz=JSON.parse(raw.replace(/^\`\`\`(?:json)?\\s*/i,'').replace(/\`\`\`$/,'')); } catch { sendJson(response,502,{error:'Gemini a renvoyé un format invalide. Réessayez.'}); return; }
      if (!quiz || !Array.isArray(quiz.questions) || quiz.questions.length !== count || quiz.questions.some(q=>!q.prompt || !Array.isArray(q.options) || q.options.length!==4 || q.options.some(v=>!String(v).trim()) || !Number.isInteger(q.correctIndex) || q.correctIndex<0 || q.correctIndex>3 || !['easy','medium','hard'].includes(q.difficulty))) {
        sendJson(response,502,{error:'Le contenu généré ne respecte pas le format attendu.'}); return;
      }
      quiz.questions = quiz.questions.map((q,i)=>({id:randomUUID(),prompt:String(q.prompt).slice(0,1200),options:q.options.map(v=>String(v).slice(0,500)),correctIndex:q.correctIndex,explanation:String(q.explanation||'').slice(0,1000),difficulty:q.difficulty}));
      quiz.description=String(quiz.description||'').slice(0,500);
      const id=randomUUID();
      const payload={...quiz,sourceMode:'both',timeLimitMinutes,maxAttempts,shuffleQuestions:true,shuffleOptions:true,sourceResources:context.resources,reviewNote:context.readableCount?'Le texte de '+context.readableCount+' PDF de cours a été transmis à Gemini, avec les métadonnées du catalogue. Vérifiez chaque question avant publication.':(!context.r2Available?'R2 n’est pas configuré sur staging : seules les métadonnées des ressources ont été utilisées, avec les connaissances générales de Gemini. Configurez R2 pour exploiter le texte des PDF.':'Aucun texte de PDF lisible n’a été extrait : les métadonnées et les connaissances générales de Gemini ont servi de contexte.')};
      await databasePool.query('INSERT INTO quiz_assessments(id,programme,semester,module,title,language,status,payload,created_by) VALUES($1,$2,$3,$4,$5,$6,\'draft\',$7::jsonb,$8)',
        [id,programme,semester,moduleName,String(quiz.title||'Évaluation générée').slice(0,160),String(quiz.language||language),JSON.stringify(payload),admin.id]);
      await logActivity(admin,'quiz_generated',{id,module:moduleName,programme,questions:count});
      sendJson(response,201,{item:{id,programme,semester,module:moduleName,title:payload.title,language:payload.language,status:'draft',payload}});
      return;
    }
    const parts=requestUrl.pathname.split('/').filter(Boolean);
    if (parts.length===3 && parts[1]==='quizzes' && parts[2] && request.method==='PATCH') {
      const id=parts[2];
      const existing=await databasePool.query('SELECT * FROM quiz_assessments WHERE id=$1',[id]);
      if (!existing.rowCount) { sendJson(response,404,{error:'Évaluation introuvable.'}); return; }
      const row=existing.rows[0];
      if (row.status!=='draft' || (admin.role==='programme' && row.programme!==admin.programme)) { sendJson(response,403,{error:'Modification non autorisée.'}); return; }
      const body=await readJsonBody(request,20000);
      const payload=row.payload;
      if (typeof body.title==='string') payload.title=body.title.trim().slice(0,160);
      if (typeof body.description==='string') payload.description=body.description.trim().slice(0,500);
      if (Array.isArray(body.questions) && body.questions.length===payload.questions.length && body.questions.every(q=>q && typeof q.prompt==='string' && Array.isArray(q.options) && q.options.length===4 && Number.isInteger(q.correctIndex) && q.correctIndex>=0 && q.correctIndex<4)) {
        payload.questions=body.questions.map((q,i)=>({...payload.questions[i],prompt:q.prompt.slice(0,1200),options:q.options.map(v=>String(v).slice(0,500)),correctIndex:q.correctIndex,explanation:String(q.explanation||'').slice(0,1000)}));
      } else if (body.questions !== undefined) { sendJson(response,400,{error:'Format des questions invalide.'}); return; }
      await databasePool.query('UPDATE quiz_assessments SET title=$2,payload=$3::jsonb,updated_at=NOW() WHERE id=$1',[id,payload.title,JSON.stringify(payload)]);
      sendJson(response,200,{saved:true}); return;
    }
    if (parts.length===3 && parts[1]==='quizzes' && parts[2] && request.method==='POST') {
      const id=parts[2], action=requestUrl.searchParams.get('action');
      const existing=await databasePool.query('SELECT * FROM quiz_assessments WHERE id=$1',[id]);
      if (!existing.rowCount) { sendJson(response,404,{error:'Évaluation introuvable.'}); return; }
      const row=existing.rows[0];
      if (admin.role==='programme' && row.programme!==admin.programme) { sendJson(response,403,{error:'Accès refusé.'}); return; }
      if (action==='publish') {
        request.resume();
        await databasePool.query("UPDATE quiz_assessments SET status='published',published_at=NOW(),updated_at=NOW() WHERE id=$1",[id]);
        await logActivity(admin,'quiz_published',{id,title:row.title});
        sendJson(response,200,{published:true}); return;
      }
      if (action==='delete') {
        request.resume();
        await databasePool.query("DELETE FROM quiz_assessments WHERE id=$1 AND status='draft'",[id]);
        sendJson(response,200,{deleted:true}); return;
      }
    }
    sendJson(response,405,{error:'Méthode non prise en charge.'});
  } catch(error) { console.error('Quiz API error:',error.message); sendJson(response,error.statusCode||500,{error:'Impossible de traiter cette opération.'}); }
}

const aiRequestAttempts = new Map();

function aiRequestRateLimited(request) {
  const key = request.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (aiRequestAttempts.get(key) || []).filter((time) => now - time < 60 * 60 * 1000);
  if (recent.length >= 8) {
    aiRequestAttempts.set(key, recent);
    return true;
  }
  recent.push(now);
  aiRequestAttempts.set(key, recent);
  if (aiRequestAttempts.size > 5000) {
    for (const [address, attempts] of aiRequestAttempts) {
      if (!attempts.some((time) => now - time < 60 * 60 * 1000)) aiRequestAttempts.delete(address);
    }
  }
  return false;
}

async function handleAiChat(request, response) {
  if (request.method !== 'POST') {
    request.resume();
    sendJson(response, 405, { error: 'Méthode non prise en charge.' });
    return;
  }
  if (!sameOrigin(request)) {
    request.resume();
    sendJson(response, 403, { error: 'Origine refusée.' });
    return;
  }
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    request.resume();
    sendJson(response, 503, { error: 'Assistant IA temporairement indisponible.' });
    return;
  }
  if (aiRequestRateLimited(request)) {
    request.resume();
    sendJson(response, 429, { error: 'Limite de questions atteinte. Réessayez plus tard.' });
    return;
  }

  try {
    const body = await readJsonBody(request, 12 * 1024);
    const message = String(body.message || '').trim();
    if (!message || message.length > 1000) {
      sendJson(response, 400, { error: 'La question doit contenir entre 1 et 1000 caractères.' });
      return;
    }
    const history = Array.isArray(body.history) ? body.history.slice(-6) : [];
    const contents = history.map((item) => ({
      role: item?.role === 'model' ? 'model' : 'user',
      parts: [{ text: String(item?.text || '').trim().slice(0, 1000) }]
    })).filter((item) => item.parts[0].text);
    contents.push({ role: 'user', parts: [{ text: message }] });

    const model = /^[a-zA-Z0-9._-]{1,100}$/.test(process.env.GEMINI_MODEL || '')
      ? process.env.GEMINI_MODEL
      : 'gemini-3.5-flash-lite';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);
    let upstream;
    try {
      upstream = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: [
                'You are the academic study assistant for the University of Relizane in Algeria.',
                'Reply in the same language as the latest user message: French, Arabic, or English.',
                'Help students understand university subjects, explain concepts, solve learning exercises step by step, and suggest study methods.',
                'Be clear, supportive, concise, and adapt explanations to university level.',
                'Never invent University of Relizane official information, schedules, exam dates, policies, staff details, or available files.',
                'You cannot inspect the website catalogue. For a specific course, TD, TP, exam, correction, or PDF availability, tell the student to use the website resource search or contact the administrators.',
                'If a question depends on current or official information you do not know, say so plainly and direct the student to an official university source.',
                'Do not claim to have opened, uploaded, or checked any file or database.'
              ].join(' ') }]
            },
            contents,
            generationConfig: { temperature: 0.35, maxOutputTokens: 400 }
          })
        }
      );
    } finally {
      clearTimeout(timeout);
    }

    if (!upstream.ok) {
      let providerStatus = '';
      let providerMessage = '';
      try {
        const errorBody = await upstream.json();
        providerStatus = String(errorBody?.error?.status || '').slice(0, 100);
        providerMessage = String(errorBody?.error?.message || '').replace(/[\\r\\n\\t]+/g, ' ').slice(0, 500);
      } catch {
        providerMessage = 'Provider returned a non-JSON error response.';
      }
      console.error('Gemini API diagnostic:', JSON.stringify({
        httpStatus: upstream.status,
        model,
        providerStatus,
        providerMessage
      }));
      if (upstream.status === 429) {
        sendJson(response, 429, { error: 'Le service IA a atteint sa limite temporaire. Réessayez plus tard.' });
      } else if (upstream.status === 403 || upstream.status === 401) {
        sendJson(response, 503, { error: 'Assistant IA temporairement indisponible.' });
      } else {
        sendJson(response, 502, { error: 'Impossible de joindre le service IA.' });
      }
      return;
    }

    const result = await upstream.json();
    const answer = result.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || '')
      .join('')
      .trim();
    if (!answer) {
      sendJson(response, 502, { error: 'Aucune réponse IA disponible.' });
      return;
    }
    sendJson(response, 200, { reply: answer.slice(0, 6000) });
  } catch (error) {
    if (error.name === 'AbortError') {
      sendJson(response, 504, { error: 'Le délai de réponse IA est dépassé.' });
      return;
    }
    sendJson(response, error.statusCode || 502, {
      error: error.statusCode === 413 ? 'La question est trop volumineuse.' : 'Une erreur est survenue avec l’assistant IA.'
    });
  }
}

function requestRateLimited(request) {
  const key = request.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (requestAttempts.get(key) || []).filter((time) => now - time < 60 * 60 * 1000);
  if (recent.length >= maximumRequestsPerHour) { requestAttempts.set(key, recent); return true; }
  recent.push(now);
  requestAttempts.set(key, recent);
  return false;
}

async function handlePublicRequest(request, response) {
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  try {
    const body = await readJsonBody(request, 4096);
    if (body.website) { sendJson(response, 201, { received: true }); return; }
    const message = String(body.message || '').trim();
    const moduleName = String(body.module || '').trim().slice(0, 100);
    const name = String(body.name || '').trim().slice(0, 80);
    const programme = programmes.has(body.programme) ? body.programme : '';
    const type = resourceTypes.has(body.type) ? body.type : '';
    if (message.length < 5 || message.length > 400) {
      sendJson(response, 400, { error: 'Le message doit contenir entre 5 et 400 caractères.' });
      return;
    }
    if (requestRateLimited(request)) {
      sendJson(response, 429, { error: 'Trop de demandes. Réessayez plus tard.' });
      return;
    }
    if (requestStore.items.length >= 2000) requestStore.items = requestStore.items.filter((item) => item.status !== 'done').slice(-1500);
    requestStore.items.push({ id: randomUUID(), status: 'open', message, module: moduleName, name, programme, type, createdAt: new Date().toISOString() });
    await writeJsonAtomic(requestsPath, requestStore);
    sendJson(response, 201, { received: true });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

function requestVisibleTo(admin, item) {
  return admin.role === 'principal' || item.programme === admin.programme;
}

async function handleRequests(request, response, requestUrl) {
  const admin = getSessionAdmin(request);
  if (!admin) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  if (requestUrl.pathname === '/api/requests' && request.method === 'GET') {
    const items = requestStore.items.filter((item) => requestVisibleTo(admin, item)).slice().reverse().slice(0, 300);
    sendJson(response, 200, { items, programmeNames });
    return;
  }
  const match = requestUrl.pathname.match(/^\/api\/requests\/([a-f0-9-]{36})(?:\/(done|reopen))?$/i);
  const item = match && requestStore.items.find((entry) => entry.id === match[1]);
  if (!item || !requestVisibleTo(admin, item)) { sendJson(response, 404, { error: 'Demande introuvable.' }); request.resume(); return; }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  if (match[2] === 'done' && request.method === 'POST') {
    let note = '';
    try { note = String((await readJsonBody(request, 1024)).note || '').trim().slice(0, 200); } catch { note = ''; }
    Object.assign(item, { status: 'done', doneAt: new Date().toISOString(), doneBy: admin.profile?.fullName || admin.username, note });
    await logActivity(admin, 'request_done', { module: item.module, programme: item.programme, message: item.message.slice(0, 80) });
  } else if (match[2] === 'reopen' && request.method === 'POST') {
    request.resume();
    Object.assign(item, { status: 'open', doneAt: null, doneBy: null, note: '' });
  } else if (!match[2] && request.method === 'DELETE') {
    requestStore.items = requestStore.items.filter((entry) => entry.id !== item.id);
    await logActivity(admin, 'request_deleted', { module: item.module, programme: item.programme });
  } else {
    sendJson(response, 405, { error: 'Action non prise en charge.' });
    request.resume();
    return;
  }
  await writeJsonAtomic(requestsPath, requestStore);
  sendJson(response, 200, { item });
}

/* ---------- Calendrier des examens ---------- */
async function writePublicExams() {
  // Public clients load exams from the Node.js API; do not overwrite the API client script.
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function handleExams(request, response, requestUrl) {
  const admin = getSessionAdmin(request);
  if (!admin) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  const visible = (item) => admin.role === 'principal' || item.programme === admin.programme;
  if (request.method === 'GET') {
    sendJson(response, 200, { items: examStore.items.filter(visible).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))) });
    return;
  }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  if (request.method === 'POST') {
    try {
      const body = await readJsonBody(request, 4096);
      const programme = admin.role === 'principal' ? String(body.programme || '') : admin.programme;
      const moduleName = String(body.module || '').trim();
      const kind = String(body.kind || 'examen');
      const date = String(body.date || '');
      const time = String(body.time || '');
      const room = String(body.room || '').trim().slice(0, 40);
      const note = String(body.note || '').trim().slice(0, 200);
      if (!programmes.has(programme) || !moduleName || moduleName.length > 100 || !examKinds.has(kind) || !validDate(date) || (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) {
        sendJson(response, 400, { error: 'Parcours, module, type, date ou heure invalide.' });
        return;
      }
      const item = { id: randomUUID(), programme, module: moduleName, kind, date, time, room, note, authorId: admin.id, createdAt: new Date().toISOString() };
      examStore.items.push(item);
      await writeJsonAtomic(examsPath, examStore);
      await writePublicExams();
      await logActivity(admin, 'exam_created', { module: moduleName, programme, date, kind });
      sendJson(response, 201, { item });
    } catch (error) {
      sendJson(response, error.statusCode || 400, { error: error.message });
    }
    return;
  }
  if (request.method === 'DELETE') {
    const id = requestUrl.searchParams.get('id') || '';
    const item = examStore.items.find((entry) => entry.id === id);
    if (!item) { sendJson(response, 404, { error: 'Date introuvable.' }); return; }
    if (!visible(item)) { sendJson(response, 403, { error: 'Cette date appartient à un autre parcours.' }); return; }
    examStore.items = examStore.items.filter((entry) => entry.id !== id);
    await writeJsonAtomic(examsPath, examStore);
    await writePublicExams();
    await logActivity(admin, 'exam_deleted', { module: item.module, programme: item.programme, date: item.date });
    sendJson(response, 200, { removed: true });
    return;
  }
  sendJson(response, 405, { error: 'Méthode non prise en charge.' });
  request.resume();
}

/* ---------- Messages entre administrateurs ---------- */
function messageVisibleTo(admin, message) {
  return message.from === admin.id || message.to === admin.id || message.to === 'all' || (admin.role === 'principal' && message.to === 'principal');
}

async function handleMessages(request, response, requestUrl) {
  const admin = getSessionAdmin(request);
  if (!admin) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  const mine = admin.role === 'principal' ? 'principal' : admin.id;
  const nameOf = (id) => id === 'all' ? 'Tous les administrateurs' : (adminStore.admins.find((entry) => entry.id === id)?.profile?.fullName || adminStore.admins.find((entry) => entry.id === id)?.username || id);
  if (request.method === 'GET') {
    const items = messageStore.items.filter((message) => messageVisibleTo(admin, message)).slice(-100).reverse().map((message) => ({
      ...message, fromName: nameOf(message.from), toName: nameOf(message.to),
      unread: message.from !== admin.id && !message.readBy.includes(admin.id)
    }));
    const recipients = admin.role === 'principal'
      ? adminStore.admins.filter((entry) => entry.role !== 'principal' && entry.status === 'approved').map((entry) => ({ id: entry.id, name: entry.profile?.fullName || entry.username, programme: entry.programme }))
      : [{ id: 'principal', name: 'Administrateur principal', programme: null }];
    sendJson(response, 200, { items, recipients, unread: items.filter((message) => message.unread).length });
    return;
  }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  if (request.method === 'POST' && requestUrl.pathname === '/api/messages') {
    try {
      const body = await readJsonBody(request, 4096);
      const text = String(body.text || '').trim();
      let to = String(body.to || '');
      if (admin.role !== 'principal') to = 'principal';
      else if (to !== 'all' && !adminStore.admins.some((entry) => entry.id === to && entry.role !== 'principal' && entry.status === 'approved')) {
        sendJson(response, 400, { error: 'Destinataire invalide.' });
        return;
      }
      if (text.length < 2 || text.length > 500) { sendJson(response, 400, { error: 'Le message doit contenir entre 2 et 500 caractères.' }); return; }
      const message = { id: randomUUID(), from: mine, to, text, createdAt: new Date().toISOString(), readBy: [mine] };
      messageStore.items.push(message);
      if (messageStore.items.length > 500) messageStore.items = messageStore.items.slice(-500);
      await writeJsonAtomic(messagesPath, messageStore);
      sendJson(response, 201, { message });
    } catch (error) {
      sendJson(response, error.statusCode || 400, { error: error.message });
    }
    return;
  }
  const match = requestUrl.pathname.match(/^\/api\/messages\/([a-f0-9-]{36})(?:\/(read))?$/i);
  const message = match && messageStore.items.find((entry) => entry.id === match[1]);
  if (!message || !messageVisibleTo(admin, message)) { sendJson(response, 404, { error: 'Message introuvable.' }); request.resume(); return; }
  if (match[2] === 'read' && request.method === 'POST') {
    request.resume();
    if (!message.readBy.includes(mine)) { message.readBy.push(mine); await writeJsonAtomic(messagesPath, messageStore); }
    sendJson(response, 200, { read: true });
    return;
  }
  if (!match[2] && request.method === 'DELETE') {
    if (message.from !== mine && admin.role !== 'principal') { sendJson(response, 403, { error: 'Vous ne pouvez supprimer que vos messages.' }); return; }
    messageStore.items = messageStore.items.filter((entry) => entry.id !== message.id);
    await writeJsonAtomic(messagesPath, messageStore);
    sendJson(response, 200, { removed: true });
    return;
  }
  sendJson(response, 405, { error: 'Action non prise en charge.' });
  request.resume();
}

/* ---------- Sauvegardes automatiques ---------- */
async function buildBackup() {
  return {
    version: 1, createdAt: new Date().toISOString(),
    admins: adminStore, activity: activityStore, visitors: visitorStore, stats: statsStore,
    announcements: announcementStore, pending: pendingStore, requests: requestStore, exams: examStore, messages: messageStore,
    catalogue: await readCatalogue()
  };
}

async function pruneBackups() {
  const names = (await fs.readdir(backupsDirectory)).filter((name) => /^(auto|manual)-[0-9-]+\.json$/.test(name));
  for (const prefix of [['auto-', 7], ['manual-', 10]]) {
    const group = names.filter((name) => name.startsWith(prefix[0])).sort().reverse();
    for (const stale of group.slice(prefix[1])) await fs.rm(path.join(backupsDirectory, stale), { force: true });
  }
}

async function ensureDailyBackup() {
  try {
    const name = `auto-${new Date().toISOString().slice(0, 10)}.json`;
    const target = path.join(backupsDirectory, name);
    try { await fs.access(target); } catch {
      await fs.writeFile(target, JSON.stringify(await buildBackup()), { encoding: 'utf8', mode: 0o600 });
      await pruneBackups();
    }
    await writePublicExams();
  } catch (error) {
    console.error('Sauvegarde automatique impossible :', error.message);
  }
}

async function handleBackups(request, response, requestUrl) {
  const principal = requirePrincipal(request, response);
  if (!principal) { request.resume(); return; }
  if (request.method === 'GET' && requestUrl.pathname === '/api/backups') {
    const names = (await fs.readdir(backupsDirectory)).filter((name) => /^(auto|manual)-[0-9-]+\.json$/.test(name)).sort().reverse();
    const items = [];
    for (const name of names) { const stats = await fs.stat(path.join(backupsDirectory, name)); items.push({ name, size: stats.size, createdAt: stats.mtime.toISOString() }); }
    sendJson(response, 200, { items });
    return;
  }
  if (request.method === 'POST' && requestUrl.pathname === '/api/backups') {
    request.resume();
    if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); return; }
    const name = `manual-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.json`;
    await fs.writeFile(path.join(backupsDirectory, name), JSON.stringify(await buildBackup()), { encoding: 'utf8', mode: 0o600 });
    await pruneBackups();
    await logActivity(principal, 'backup_saved', { name });
    sendJson(response, 201, { name });
    return;
  }
  const match = requestUrl.pathname.match(/^\/api\/backups\/((?:auto|manual)-[0-9-]+\.json)$/);
  if (request.method === 'GET' && match) {
    try {
      const data = await fs.readFile(path.join(backupsDirectory, match[1]));
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${match[1]}"` });
      response.end(data);
      await logActivity(principal, 'backup_downloaded', { name: match[1] });
    } catch { sendJson(response, 404, { error: 'Sauvegarde introuvable.' }); }
    return;
  }
  sendJson(response, 405, { error: 'Action non prise en charge.' });
  request.resume();
}

/* ---------- Import d'une archive ZIP ---------- */
const importPrograms = { l1: 'licence-1', l2: 'licence-2', l3: 'licence-3', m1: 'master-1-ia', m2: 'master-2-ia' };
const importTypes = { cours: 'cours', cm: 'cours', td: 'td', tp: 'tp', exam: 'examen', examen: 'examen', corrige: 'correction', correction: 'correction', video: 'video' };
const importTypeLabels = { cours: 'Cours', td: 'TD', tp: 'TP', examen: 'Examen', correction: 'Correction', video: 'Vidéo' };

function parseImportName(baseName) {
  const extension = path.extname(baseName).toLowerCase();
  const stem = baseName.slice(0, baseName.length - extension.length);
  const parts = stem.split('_').map((part) => part.trim()).filter(Boolean);
  if (!allowedExtensions.has(extension)) return { error: 'Format non accepté (PDF, DOC, DOCX, MP4).' };
  if (parts.length < 4) return { error: 'Nom non reconnu. Attendu : L2_S1_Module_TD1.pdf' };
  const programme = importPrograms[parts[0].toLowerCase()];
  const semesterMatch = parts[1].toLowerCase().match(/^s([12])$/);
  const typeMatch = parts[parts.length - 1].normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().match(/^([a-z]+)(\d*)$/);
  const baseType = typeMatch && importTypes[typeMatch[1]];
  if (!programme || !semesterMatch || !baseType) return { error: 'Nom non reconnu. Attendu : L2_S1_Module_TD1.pdf' };
  const type = extension === '.mp4' ? 'video' : baseType;
  const moduleName = parts.slice(2, -1).join(' ');
  const title = `${moduleName} — ${importTypeLabels[type]}${typeMatch[2] ? ' ' + typeMatch[2] : ''}`;
  if (!moduleName || moduleName.length > 100 || title.length > 100) return { error: 'Module ou titre trop long.' };
  const category = type === 'video' ? 'videos' : type === 'examen' ? 'annales' : 'matieres';
  return { programme, semester: `semestre-${semesterMatch[1]}`, type, category, module: moduleName, title, file: normalizeFilename(baseName), extension };
}

async function readZipEntries(zipPath) {
  const handle = await fs.open(zipPath, 'r');
  try {
    const { size } = await handle.stat();
    if (size < 22) throw Object.assign(new Error('Archive ZIP invalide.'), { statusCode: 400 });
    const tailLength = Math.min(size, 66000);
    const tail = Buffer.alloc(tailLength);
    await handle.read(tail, 0, tailLength, size - tailLength);
    let eocd = -1;
    for (let index = tailLength - 22; index >= 0; index -= 1) { if (tail.readUInt32LE(index) === 0x06054b50) { eocd = index; break; } }
    if (eocd < 0) throw Object.assign(new Error('Archive ZIP invalide.'), { statusCode: 400 });
    const count = tail.readUInt16LE(eocd + 10);
    const directorySize = tail.readUInt32LE(eocd + 12);
    const directoryOffset = tail.readUInt32LE(eocd + 16);
    if (count === 0xffff || directoryOffset === 0xffffffff || directorySize > 8 * 1024 * 1024) throw Object.assign(new Error('Archive ZIP64 ou trop volumineuse non prise en charge.'), { statusCode: 400 });
    if (count > 300) throw Object.assign(new Error('Maximum 300 fichiers par archive.'), { statusCode: 400 });
    const directory = Buffer.alloc(directorySize);
    await handle.read(directory, 0, directorySize, directoryOffset);
    const entries = [];
    let cursor = 0;
    for (let index = 0; index < count; index += 1) {
      if (directory.readUInt32LE(cursor) !== 0x02014b50) throw Object.assign(new Error('Archive ZIP corrompue.'), { statusCode: 400 });
      const flags = directory.readUInt16LE(cursor + 8);
      const nameLength = directory.readUInt16LE(cursor + 28);
      const extraLength = directory.readUInt16LE(cursor + 30);
      const commentLength = directory.readUInt16LE(cursor + 32);
      const name = directory.toString((flags & 0x800) ? 'utf8' : 'utf8', cursor + 46, cursor + 46 + nameLength);
      entries.push({
        name, flags, method: directory.readUInt16LE(cursor + 10), compressedSize: directory.readUInt32LE(cursor + 20),
        size: directory.readUInt32LE(cursor + 24), offset: directory.readUInt32LE(cursor + 42)
      });
      cursor += 46 + nameLength + extraLength + commentLength;
    }
    return entries;
  } finally {
    await handle.close();
  }
}

async function extractZipEntry(zipPath, entry, outputPath) {
  const handle = await fs.open(zipPath, 'r');
  let dataStart;
  try {
    const header = Buffer.alloc(30);
    await handle.read(header, 0, 30, entry.offset);
    if (header.readUInt32LE(0) !== 0x04034b50) throw new Error('En-tête local invalide.');
    dataStart = entry.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
  } finally {
    await handle.close();
  }
  let produced = 0;
  const guard = new Transform({
    transform(chunk, encoding, callback) {
      produced += chunk.length;
      callback(produced > maximumFileSize ? Object.assign(new Error('Fichier trop volumineux.'), { statusCode: 413 }) : null, chunk);
    }
  });
  const source = createReadStream(zipPath, { start: dataStart, end: dataStart + entry.compressedSize - 1 });
  const stages = entry.method === 8 ? [source, zlib.createInflateRaw(), guard, createWriteStream(outputPath, { flags: 'wx' })] : [source, guard, createWriteStream(outputPath, { flags: 'wx' })];
  await pipeline(...stages);
  return produced;
}

async function hashAndHead(filePath) {
  const hash = createHash('sha256');
  let head = Buffer.alloc(0);
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
    if (head.length < 16) head = Buffer.concat([head, chunk.subarray(0, 16 - head.length)]);
  }
  return { sha256: hash.digest('hex'), head };
}

async function handleImport(request, response, requestUrl) {
  const actor = getSessionAdmin(request);
  if (!actor) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  if (request.method !== 'POST') { sendJson(response, 405, { error: 'Méthode non prise en charge.' }); request.resume(); return; }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  const dry = requestUrl.searchParams.get('dry') === '1';
  const zipPath = path.join(temporaryDirectory, `${randomUUID()}.zip`);
  const created = [];
  const skipped = [];
  const moved = [];
  try {
    let received = 0;
    const guard = new Transform({
      transform(chunk, encoding, callback) {
        received += chunk.length;
        callback(received > maximumFileSize ? Object.assign(new Error('Archive trop volumineuse (1 Go maximum).'), { statusCode: 413 }) : null, chunk);
      }
    });
    await pipeline(request, guard, createWriteStream(zipPath, { flags: 'wx' }));
    const entries = await readZipEntries(zipPath);
    const catalogue = await readCatalogue();
    const seen = new Set();
    for (const entry of entries) {
      const base = path.posix.basename(entry.name.replaceAll('\\', '/'));
      if (!base || entry.name.endsWith('/') || entry.name.startsWith('__MACOSX') || base.startsWith('.')) continue;
      if (entry.flags & 1) { skipped.push({ name: base, reason: 'Fichier chiffré non pris en charge.' }); continue; }
      if (![0, 8].includes(entry.method) || entry.size === 0xffffffff) { skipped.push({ name: base, reason: 'Méthode de compression non prise en charge.' }); continue; }
      const meta = parseImportName(base);
      if (meta.error) { skipped.push({ name: base, reason: meta.error }); continue; }
      if (actor.role === 'programme' && actor.programme !== meta.programme) { skipped.push({ name: base, reason: 'Hors de votre parcours.' }); continue; }
      const href = `fichiers/${meta.category}/${encodeURIComponent(meta.file)}`;
      if (seen.has(href) || catalogue.some((item) => item.href === href) || pendingStore.items.some((item) => item.status === 'pending' && item.href === href)) {
        skipped.push({ name: base, reason: 'Un fichier portant ce nom existe déjà.' });
        continue;
      }
      seen.add(href);
      const summary = { name: base, title: meta.title, module: meta.module, type: meta.type, programme: meta.programme, semester: meta.semester };
      if (dry) { created.push(summary); continue; }

      const partPath = path.join(temporaryDirectory, `${randomUUID()}.part`);
      try {
        await extractZipEntry(zipPath, entry, partPath);
        const info = await hashAndHead(partPath);
        inspectIncoming(info, meta.extension, catalogue.concat(created.map((item) => ({ sha256: item.sha256, title: item.title }))));
        const resource = {
          title: meta.title, module: meta.module, category: meta.category, type: meta.type, programme: meta.programme, semester: meta.semester,
          description: '', file: meta.file, href, sha256: info.sha256
        };
        if (actor.role === 'programme') {
          const id = randomUUID();
          const objectKey = `pending/${id}${meta.extension}`;
          if (r2Client) await putR2File(partPath, objectKey, contentTypes[meta.extension]);
          else await fs.copyFile(partPath, path.join(pendingDirectory, `${id}${meta.extension}`), constants.COPYFILE_EXCL);
          pendingStore.items.push({
            id, status: 'pending', ...resource, storedAs: r2Client ? null : `${id}${meta.extension}`, objectKey, submittedBy: actor.id,
            submittedByName: actor.profile?.fullName || actor.username, submittedAt: new Date().toISOString()
          });
        } else {
          const folderPath = path.join(rootDirectory, 'fichiers', meta.category);
          await fs.mkdir(folderPath, { recursive: true });
          if (r2Client) await putR2File(partPath, r2KeyFromHref(href), contentTypes[meta.extension]);
          else { await fs.copyFile(partPath, path.join(folderPath, meta.file), constants.COPYFILE_EXCL); moved.push(path.join(folderPath, meta.file)); }
        }
        created.push({ ...summary, sha256: info.sha256, resource });
      } catch (error) {
        skipped.push({ name: base, reason: error.code === 'EEXIST' ? 'Un fichier portant ce nom existe déjà.' : error.message });
      } finally {
        await fs.rm(partPath, { force: true });
      }
    }
    if (!dry && created.length) {
      if (actor.role === 'programme') {
        await writeJsonAtomic(pendingPath, pendingStore);
      } else {
        try {
          const now = new Date().toISOString();
          await writeCatalogue([...catalogue, ...created.map((item) => ({ ...item.resource, addedAt: now }))]);
        } catch (error) {
          for (const file of moved) await fs.rm(file, { force: true });
          throw error;
        }
      }
      await logActivity(actor, 'zip_imported', { created: created.length, skipped: skipped.length, review: actor.role === 'programme' });
    }
    sendJson(response, 200, {
      dry, review: actor.role === 'programme',
      created: created.map(({ resource, sha256, ...rest }) => rest), skipped
    });
  } catch (error) {
    for (const file of moved) await fs.rm(file, { force: true });
    sendJson(response, error.statusCode || 500, { error: error.message });
  } finally {
    await fs.rm(zipPath, { force: true });
  }
}

function requireAdmin(request, response) {
  const admin = getSessionAdmin(request);
  if (!admin) sendJson(response, 401, { error: 'Connexion administrateur requise.' });
  return admin;
}

async function handleTrack(request, response) {
  if (!sameOrigin(request)) {
    sendJson(response, 403, { error: 'Origine refusée.' });
    request.resume();
    return;
  }
  try {
    const body = await readJsonBody(request, 1024);
    const href = String(body.href || '');
    const catalogue = await readCatalogue();
    if (!catalogue.some((resource) => resource.href === href)) {
      sendJson(response, 404, { error: 'Ressource inconnue.' });
      return;
    }
    const entry = statsStore.resources[href] || { opens: 0, downloads: 0, lastAt: null };
    if (body.kind === 'download') entry.downloads += 1; else entry.opens += 1;
    entry.lastAt = new Date().toISOString();
    statsStore.resources[href] = entry;
    await writeJsonAtomic(statsPath, statsStore);
    sendJson(response, 200, { recorded: true });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

function managedPath(resource) {
  let decodedHref;
  try {
    decodedHref = decodeURIComponent(resource.href);
  } catch {
    return null;
  }
  const expectedFolder = path.resolve(rootDirectory, 'fichiers', resource.category);
  const targetPath = path.resolve(rootDirectory, decodedHref);
  if (!uploadFolders.has(resource.category) || !decodedHref.startsWith(`fichiers/${resource.category}/`)
    || path.dirname(targetPath) !== expectedFolder || path.basename(targetPath) !== resource.file) return null;
  return targetPath;
}

async function updateResource(request, response, requestUrl, actor) {
  try {
    const body = await readJsonBody(request, 16 * 1024);
    const href = requestUrl.searchParams.get('href') || '';
    const catalogue = await readCatalogue();
    const resource = catalogue.find((item) => item.href === href);
    if (!resource) {
      sendJson(response, 404, { error: 'Cette ressource n’existe plus dans le catalogue.' });
      return;
    }
    if (actor.role === 'programme' && actor.programme !== resource.programme) {
      sendJson(response, 403, { error: 'Votre compte ne peut modifier que les ressources de son parcours.' });
      return;
    }
    const title = String(body.title ?? resource.title).trim();
    const moduleName = String(body.module ?? resource.module ?? '').trim();
    const type = String(body.type ?? resource.type);
    const semester = String(body.semester ?? resource.semester);
    const description = String(body.description ?? resource.description ?? '').trim();
    const programme = actor.role === 'principal' ? String(body.programme ?? resource.programme) : resource.programme;
    if (!title || title.length > 100 || !moduleName || moduleName.length > 100 || description.length > 240
      || !resourceTypes.has(type) || !semesters.has(semester) || !programmes.has(programme)) {
      sendJson(response, 400, { error: 'Titre, module, type, semestre ou parcours invalide.' });
      return;
    }
    const before = { title: resource.title, module: resource.module || '', type: resource.type, semester: resource.semester, programme: resource.programme };
    Object.assign(resource, { title, module: moduleName, type, semester, description, programme, updatedAt: new Date().toISOString() });
    await writeCatalogue(catalogue);
    await logActivity(actor, 'resource_updated', { title, module: moduleName, programme, href, before });
    sendJson(response, 200, { resource });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

async function replaceResourceFile(request, response, requestUrl, actor) {
  const href = requestUrl.searchParams.get('href') || '';
  try {
    const catalogue = await readCatalogue();
    const resource = catalogue.find((item) => item.href === href);
    if (!resource) {
      sendJson(response, 404, { error: 'Cette ressource n’existe plus dans le catalogue.' });
      request.resume();
      return;
    }
    if (actor.role === 'programme' && actor.programme !== resource.programme) {
      sendJson(response, 403, { error: 'Votre compte ne peut modifier que les ressources de son parcours.' });
      request.resume();
      return;
    }
    const targetPath = managedPath(resource);
    const uploadedName = normalizeFilename(requestUrl.searchParams.get('filename'));
    if (!targetPath || path.extname(uploadedName).toLowerCase() !== path.extname(resource.file).toLowerCase()) {
      sendJson(response, 400, { error: 'Le nouveau fichier doit avoir le même format que l’ancien.' });
      request.resume();
      return;
    }
    const temporaryPath = path.join(temporaryDirectory, `${randomUUID()}.upload`);
    let bytesReceived = 0;
    const sizeGuard = new Transform({
      transform(chunk, encoding, callback) {
        bytesReceived += chunk.length;
        callback(bytesReceived > maximumFileSize ? Object.assign(new Error('Le fichier dépasse la limite de 1 Go.'), { statusCode: 413 }) : null, chunk);
      }
    });
    try {
      await pipeline(request, sizeGuard, createWriteStream(temporaryPath, { flags: 'wx' }));
      if (bytesReceived === 0) throw Object.assign(new Error('Le fichier est vide.'), { statusCode: 400 });
      if (r2Client) await putR2File(temporaryPath, r2KeyFromHref(resource.href), contentTypes[path.extname(resource.file).toLowerCase()]);
      else await fs.rename(temporaryPath, targetPath);
    } catch (error) {
      await fs.rm(temporaryPath, { force: true });
      throw error;
    }
    resource.updatedAt = new Date().toISOString();
    await writeCatalogue(catalogue);
    await logActivity(actor, 'resource_file_replaced', { title: resource.title, module: resource.module || '', programme: resource.programme, href });
    sendJson(response, 200, { resource });
  } catch (error) {
    sendJson(response, error.statusCode || 500, { error: error.message });
  }
}

function canManageAnnouncement(admin, item) {
  return admin.role === 'principal' || item.authorId === admin.id || (item.programme && item.programme === admin.programme);
}

async function handleAnnouncements(request, response, requestUrl) {
  const admin = requireAdmin(request, response);
  if (!admin) { request.resume(); return; }
  if (request.method === 'GET') {
    sendJson(response, 200, { items: announcementStore.items.filter((item) => canManageAnnouncement(admin, item)) });
    return;
  }
  if (!sameOrigin(request)) {
    sendJson(response, 403, { error: 'Origine refusée.' });
    request.resume();
    return;
  }
  try {
    if (request.method === 'POST') {
      const body = await readJsonBody(request, 8 * 1024);
      const texts = Object.fromEntries(['fr', 'en', 'ar'].map((language) => [language, String(body[language] || '').trim()]));
      const requestedProgramme = String(body.programme || '');
      const level = body.level === 'important' ? 'important' : 'info';
      const expiresAt = body.expiresAt ? String(body.expiresAt) : null;
      if (!Object.values(texts).some(Boolean) || Object.values(texts).some((text) => text.length > 300)) {
        sendJson(response, 400, { error: 'Écrivez au moins un message (300 caractères maximum par langue).' });
        return;
      }
      if (requestedProgramme && !programmes.has(requestedProgramme)) {
        sendJson(response, 400, { error: 'Parcours invalide.' });
        return;
      }
      if (expiresAt && (!/^\d{4}-\d{2}-\d{2}$/.test(expiresAt) || Number.isNaN(Date.parse(expiresAt)))) {
        sendJson(response, 400, { error: 'Date d’expiration invalide.' });
        return;
      }
      const programme = admin.role === 'principal' ? (requestedProgramme || null) : admin.programme;
      const item = { id: randomUUID(), ...texts, programme, level, expiresAt, createdAt: new Date().toISOString(), authorId: admin.id, authorName: admin.profile?.fullName || admin.username };
      announcementStore.items.unshift(item);
      announcementStore.items.length = Math.min(announcementStore.items.length, 50);
      await writeJsonAtomic(announcementsPath, announcementStore);
      await writePublicAnnouncements();
      await logActivity(admin, 'announcement_created', { title: texts.fr || texts.en || texts.ar, programme });
      sendJson(response, 201, { item });
      return;
    }
    if (request.method === 'DELETE') {
      const id = requestUrl.searchParams.get('id') || '';
      const item = announcementStore.items.find((entry) => entry.id === id);
      if (!item || !canManageAnnouncement(admin, item)) {
        sendJson(response, item ? 403 : 404, { error: item ? 'Action non autorisée.' : 'Annonce introuvable.' });
        return;
      }
      announcementStore.items = announcementStore.items.filter((entry) => entry.id !== id);
      await writeJsonAtomic(announcementsPath, announcementStore);
      await writePublicAnnouncements();
      await logActivity(admin, 'announcement_deleted', { title: item.fr || item.en || item.ar, programme: item.programme });
      sendJson(response, 200, { deleted: id });
      return;
    }
    sendJson(response, 405, { error: 'Méthode non autorisée.' });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

async function handleBackup(request, response) {
  const principal = requirePrincipal(request, response);
  if (!principal) { request.resume(); return; }
  if (request.method === 'GET') {
    const backup = await buildBackup();
    const name = `sauvegarde-relizane-${new Date().toISOString().slice(0, 10)}.json`;
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${name}"` });
    response.end(JSON.stringify(backup, null, 2));
    await logActivity(principal, 'backup_downloaded');
    return;
  }
  if (!sameOrigin(request)) {
    sendJson(response, 403, { error: 'Origine refusée.' });
    request.resume();
    return;
  }
  try {
    const backup = await readJsonBody(request, maximumBackupBytes);
    const validAdmins = Array.isArray(backup?.admins?.admins) && backup.admins.admins.some((admin) => admin.role === 'principal' && admin.passwordHash && admin.passwordSalt);
    const validCatalogue = Array.isArray(backup?.catalogue) && backup.catalogue.every((item) => item && typeof item.href === 'string' && item.href.startsWith('fichiers/') && typeof item.title === 'string');
    if (backup?.version !== 1 || !validAdmins || !validCatalogue) {
      sendJson(response, 400, { error: 'Ce fichier n’est pas une sauvegarde valide.' });
      return;
    }
    adminStore = backup.admins;
    activityStore = Array.isArray(backup.activity?.entries) ? backup.activity : { entries: [] };
    visitorStore = backup.visitors && backup.visitors.days ? backup.visitors : { days: {}, visitorIds: [] };
    if (!Array.isArray(visitorStore.visitorIds)) visitorStore.visitorIds = [];
    statsStore = backup.stats && backup.stats.resources ? backup.stats : { resources: {} };
    announcementStore = Array.isArray(backup.announcements?.items) ? backup.announcements : { items: [] };
    requestStore = Array.isArray(backup.requests?.items) ? backup.requests : { items: [] };
    examStore = Array.isArray(backup.exams?.items) ? backup.exams : { items: [] };
    messageStore = Array.isArray(backup.messages?.items) ? backup.messages : { items: [] };
    await writeJsonAtomic(examsPath, examStore);
    await writeJsonAtomic(messagesPath, messageStore);
    await writePublicExams();
    pendingStore = { items: (Array.isArray(backup.pending?.items) ? backup.pending.items : []).filter((item) => item.status === 'rejected') };
    await writeJsonAtomic(requestsPath, requestStore);
    await writeJsonAtomic(pendingPath, pendingStore);
    await writeJsonAtomic(adminsPath, adminStore);
    await writeJsonAtomic(activityPath, activityStore);
    await writeJsonAtomic(visitorsPath, visitorStore);
    await writeJsonAtomic(statsPath, statsStore);
    await writeJsonAtomic(announcementsPath, announcementStore);
    await writePublicAnnouncements();
    await writeCatalogue(backup.catalogue);
    sessions.clear();
    accountFailures.clear();
    const restoredPrincipal = adminStore.admins.find((admin) => admin.role === 'principal');
    if (restoredPrincipal) await logActivity(restoredPrincipal, 'backup_restored', { resources: backup.catalogue.length, admins: adminStore.admins.length });
    sendJson(response, 200, { restored: true, resources: backup.catalogue.length, admins: adminStore.admins.length });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

async function serveStatic(request, response, pathname) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    response.writeHead(400).end('Chemin invalide');
    return;
  }

  const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  const normalizedRelativePath = relativePath.replaceAll('\\', '/');
  if (normalizedRelativePath === 'admin-server.js' || normalizedRelativePath === 'README.md' || normalizedRelativePath === '.gitignore' || normalizedRelativePath.startsWith('.git/') || normalizedRelativePath.startsWith('data/')) {
    response.writeHead(404).end('Fichier introuvable');
    return;
  }
  if (normalizedRelativePath.startsWith('fichiers/') && r2Client) {
    const key = r2KeyFromHref(normalizedRelativePath);
    if (!key) { response.writeHead(404).end('Fichier introuvable'); return; }
    try {
      const meta = await r2Client.send(new HeadObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key }));
      const size = Number(meta.ContentLength || 0);
      let start = 0, end = Math.max(0, size - 1), status = 200;
      const headers = { 'Content-Type': meta.ContentType || contentTypes[path.extname(key).toLowerCase()] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes', 'Content-Length': size };
      const range = /^bytes=(\\d*)-(\\d*)$/.exec(request.headers.range || '');
      if (range && (range[1] || range[2]) && size > 0) {
        if (range[1] === '') start = Math.max(0, size - Number(range[2]));
        else { start = Number(range[1]); if (range[2] !== '') end = Math.min(Number(range[2]), size - 1); }
        if (start > end || start >= size) { response.writeHead(416, { 'Content-Range': `bytes */${size}` }).end(); return; }
        status = 206; headers['Content-Range'] = `bytes ${start}-${end}/${size}`; headers['Content-Length'] = end - start + 1;
      }
      response.writeHead(status, headers);
      if (request.method === 'HEAD' || size === 0) { response.end(); return; }
      const object = await r2Client.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key, ...(status === 206 ? { Range: `bytes=${start}-${end}` } : {}) }));
      object.Body.pipe(response);
    } catch { if (!response.headersSent) response.writeHead(404).end('Fichier introuvable'); else response.destroy(); }
    return;
  }

  const filePath = path.resolve(rootDirectory, relativePath);
  if (filePath !== rootDirectory && !filePath.startsWith(`${rootDirectory}${path.sep}`)) {
    response.writeHead(403).end('Accès refusé');
    return;
  }

  try {
    const stats = await fs.stat(filePath);
    const resolvedPath = stats.isDirectory() ? path.join(filePath, 'index.html') : filePath;
    const contentType = contentTypes[path.extname(resolvedPath).toLowerCase()] || 'application/octet-stream';
    const headers = { 'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff' };
    if (['.html', '.js', '.css'].includes(path.extname(resolvedPath).toLowerCase())) {
      headers['Cache-Control'] = 'no-cache';
    }
    if (['admin.html', 'profile.html', 'assets/js/admin.js', 'assets/js/admin-dashboard.js', 'assets/js/admin-panel.js', 'admin-login.html', 'assets/js/login.js'].includes(relativePath)) {
      headers['Cache-Control'] = 'no-store';
    }
    const size = (await fs.stat(resolvedPath)).size;
    headers['Accept-Ranges'] = 'bytes';
    let start = 0;
    let end = size - 1;
    let status = 200;
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range || '');
    if (range && (range[1] || range[2]) && size > 0) {
      if (range[1] === '') {
        start = Math.max(0, size - Number(range[2]));
      } else {
        start = Number(range[1]);
        if (range[2] !== '') end = Math.min(Number(range[2]), size - 1);
      }
      if (start > end || start >= size) {
        response.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
        return;
      }
      status = 206;
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    }
    headers['Content-Length'] = size === 0 ? 0 : end - start + 1;
    response.writeHead(status, headers);
    if (request.method === 'HEAD' || size === 0) {
      response.end();
      return;
    }
    createReadStream(resolvedPath, { start, end }).pipe(response);
  } catch {
    response.writeHead(404).end('Fichier introuvable');
  }
}

const server = http.createServer((request, response) => {
  const requestUrl = new URL(request.url, `http://${host}:${port}`);

  if (requestUrl.pathname === '/api/login' && request.method === 'POST') {
    handleLogin(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/session' && request.method === 'GET') {
    const admin = getSessionAdmin(request);
    sendJson(response, 200, { authenticated: Boolean(admin), admin: admin ? publicAdmin(admin, admin.role === 'principal') : null });
    return;
  }

  if (requestUrl.pathname === '/api/visit' && request.method === 'POST') {
    handleVisitorCount(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/track' && request.method === 'POST') {
    handleTrack(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/ai/chat') {
    handleAiChat(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/public/catalogue' && request.method === 'GET') {
    readCatalogue().then((items) => sendJson(response, 200, items))
      .catch(() => sendJson(response, 500, { error: 'Impossible de charger les ressources.' }));
    return;
  }
  if (requestUrl.pathname === '/api/public/announcements' && request.method === 'GET') {
    const today = new Date().toISOString().slice(0, 10);
    const items = (announcementStore?.items || []).filter((item) => !item.expiresAt || item.expiresAt >= today)
      .map(({ id, fr, en, ar, programme, level, expiresAt, createdAt }) => ({ id, fr, en, ar, programme, level, expiresAt, createdAt }));
    sendJson(response, 200, items);
    return;
  }
  if (requestUrl.pathname === '/api/public/exams' && request.method === 'GET') {
    const limit = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const items = (examStore?.items || []).filter((item) => item.date >= limit)
      .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')))
      .map(({ programme, module, kind, date, time, room, note }) => ({ programme, module, kind, date, time, room, note }));
    sendJson(response, 200, items);
    return;
  }
  if (requestUrl.pathname === '/api/requests' && request.method === 'POST') {
    handlePublicRequest(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/logout' && request.method === 'POST') {
    if (!sameOrigin(request)) {
      sendJson(response, 403, { error: 'Origine de déconnexion refusée.' });
      return;
    }
    const token = getSession(request);
    if (token) {
      sessions.delete(token);
    }
    response.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Set-Cookie': `${sessionCookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`
    });
    response.end(JSON.stringify({ authenticated: false }));
    return;
  }

  if (requestUrl.pathname === '/api/public/quizzes' || requestUrl.pathname.startsWith('/api/public/quizzes/')) {
    handleQuizApi(request,response,requestUrl).catch(error=>{if(!response.headersSent)sendJson(response,500,{error:'Impossible de charger cette évaluation.'});});
    return;
  }

  if (!protectAdminRoute(request, response, requestUrl.pathname)) {
    return;
  }

  if (requestUrl.pathname.startsWith('/api/') && requestUrl.pathname !== '/api/profile') {
    const pendingAdmin = getSessionAdmin(request);
    if (pendingAdmin?.mustChangePassword) {
      sendJson(response, 403, { error: 'Changez votre mot de passe avant de continuer.', mustChangePassword: true });
      request.resume();
      return;
    }
  }

  if (requestUrl.pathname === '/api/quizzes' || requestUrl.pathname.startsWith('/api/quizzes/')) {
    handleQuizApi(request,response,requestUrl).catch(error=>{if(!response.headersSent)sendJson(response,500,{error:'Impossible de traiter cette opération.'});});
    return;
  }

  if (requestUrl.pathname === '/api/pending' || requestUrl.pathname.startsWith('/api/pending/')) {
    handlePending(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/exams') {
    handleExams(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/messages' || requestUrl.pathname.startsWith('/api/messages/')) {
    handleMessages(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/backups' || requestUrl.pathname.startsWith('/api/backups/')) {
    handleBackups(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/import') {
    const operation = uploadQueue.then(() => handleImport(request, response, requestUrl));
    uploadQueue = operation.catch(() => {});
    operation.catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/requests' || requestUrl.pathname.startsWith('/api/requests/')) {
    handleRequests(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/announcements') {
    handleAnnouncements(request, response, requestUrl);
    return;
  }

  if (requestUrl.pathname === '/api/backup' || requestUrl.pathname === '/api/backup/restore') {
    handleBackup(request, response);
    return;
  }

  if ((requestUrl.pathname === '/api/resources' && request.method === 'PATCH') || (requestUrl.pathname === '/api/resources/replace' && request.method === 'POST')) {
    if (!sameOrigin(request)) {
      sendJson(response, 403, { error: 'Origine refusée.' });
      request.resume();
      return;
    }
    const actor = requireAdmin(request, response);
    if (!actor) { request.resume(); return; }
    const task = requestUrl.pathname === '/api/resources' ? updateResource : replaceResourceFile;
    const operation = uploadQueue.then(() => task(request, response, requestUrl, actor));
    uploadQueue = operation.catch(() => {});
    operation.catch((error) => sendJson(response, 500, { error: error.message }));
    return;
  }

  if (requestUrl.pathname === '/api/admins' || requestUrl.pathname.startsWith('/api/admins/')) {
    handleAdminManagement(request, response, requestUrl);
    return;
  }

  if (requestUrl.pathname === '/api/profile') {
    handleProfile(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/overview' && request.method === 'GET') {
    const principal = requirePrincipal(request, response);
    if (!principal) return;
    readCatalogue().then((catalogue) => {
      const hours = new Array(24).fill(0);
      Object.values(visitorStore.days || {}).forEach((day) => { (day.hours || []).forEach((count, hour) => { hours[hour] += count || 0; }); });
      const byProgramme = {};
      for (const code of programmes) byProgramme[code] = { resources: 0, opens: 0, downloads: 0 };
      const unopened = [];
      for (const resource of catalogue) {
        const stat = statsStore.resources[resource.href] || { opens: 0, downloads: 0 };
        const row = byProgramme[resource.programme];
        if (row) { row.resources += 1; row.opens += stat.opens || 0; row.downloads += stat.downloads || 0; }
        if (!(stat.opens || 0) && !(stat.downloads || 0)) unopened.push({ title: resource.title, module: resource.module || '', programme: resource.programme, addedAt: resource.addedAt || null });
      }
      unopened.sort((a, b) => String(a.addedAt || '').localeCompare(String(b.addedAt || '')));
      sendJson(response, 200, {
        visitors: { ...getVisitorSummary(), hours },
        admins: adminStore.admins.map((admin) => publicAdmin(admin, true)),
        pendingCount: pendingStore.items.filter((item) => item.status === 'pending').length,
        openRequests: requestStore.items.filter((item) => item.status === 'open').length,
        byProgramme, unopened: unopened.slice(0, 20), unopenedTotal: unopened.length,
        programmeNames
      });
    }).catch((error) => sendJson(response, 500, { error: error.message }));
    return;
  }

  if (requestUrl.pathname === '/api/activity' && request.method === 'GET') {
    if (!requirePrincipal(request, response)) return;
    sendJson(response, 200, { entries: activityStore.entries.slice(0, 500) });
    return;
  }

  if (requestUrl.pathname === '/api/catalogue' && request.method === 'GET') {
    const admin = getSessionAdmin(request);
    if (!admin) {
      sendJson(response, 401, { error: 'Connexion administrateur requise.' });
      return;
    }
    readCatalogue().then((catalogue) => {
      const visible = admin.role === 'principal' ? catalogue : catalogue.filter((resource) => resource.programme === admin.programme);
      sendJson(response, 200, visible.map((resource) => ({ ...resource, opens: statsStore.resources[resource.href]?.opens || 0, downloads: statsStore.resources[resource.href]?.downloads || 0 })));
    }).catch((error) => {
      sendJson(response, 500, { error: error.message });
    });
    return;
  }

  if (requestUrl.pathname === '/api/resources' && request.method === 'POST') {
    const origin = request.headers.origin;
    if (origin && !sameOrigin(request)) {
      sendJson(response, 403, { error: 'Les ajouts sont autorisés uniquement depuis cet outil local.' });
      request.resume();
      return;
    }

    const actor = getSessionAdmin(request);
    if (!actor) {
      sendJson(response, 401, { error: 'Connexion administrateur requise.' });
      request.resume();
      return;
    }
    const operation = uploadQueue.then(() => saveResource(request, response, requestUrl, actor));
    uploadQueue = operation.catch(() => {});
    operation.catch((error) => sendJson(response, 500, { error: error.message }));
    return;
  }

  if (requestUrl.pathname === '/api/resources' && request.method === 'DELETE') {
    const origin = request.headers.origin;
    if (origin && !sameOrigin(request)) {
      sendJson(response, 403, { error: 'Les suppressions sont autorisées uniquement depuis cet outil local.' });
      return;
    }

    const actor = getSessionAdmin(request);
    if (!actor) {
      sendJson(response, 401, { error: 'Connexion administrateur requise.' });
      return;
    }
    const operation = uploadQueue.then(() => deleteResource(response, requestUrl, actor));
    uploadQueue = operation.catch(() => {});
    operation.catch((error) => sendJson(response, 500, { error: error.message }));
    return;
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end('Méthode non autorisée');
    return;
  }
  serveStatic(request, response, requestUrl.pathname);
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Le port ${port} est déjà utilisé : une ancienne copie du serveur tourne encore.`);
    console.error('Fermez-la (Ctrl+C dans son terminal) ou exécutez dans PowerShell :');
    console.error(`  Get-NetTCPConnection -LocalPort ${port} | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }`);
    console.error('Ou lancez celui-ci sur un autre port :  $env:PORT=4174; node admin-server.js');
  } else {
    console.error('Erreur du serveur :', error.message);
  }
  process.exit(1);
});

initializeDatabase().then(() => initializePrivateStores()).then(async () => {
  await migrateLocalResourcesToR2();
  await ensureDailyBackup();
  setInterval(ensureDailyBackup, 60 * 60 * 1000).unref();
  server.listen(port, host, () => {
    console.log(`Serveur prêt sur ${host}:${port} (${process.env.NODE_ENV || 'development'}).`);
    console.log(`Administration : /admin-login.html; comptes chargés : ${adminStore.admins.length}; parcours : ${programmes.size}.`);
  });
}).catch(async (error) => {
  if (databasePool) await databasePool.end().catch(() => {});
  console.error('Impossible d’initialiser les fichiers privés d’administration:', error.message);
  process.exitCode = 1;
});
),new RegExp('^/(document|spreadsheets|presentation)/d/[A-Za-z0-9_-]{10,120}/(edit|view)
  const href = requestUrl.searchParams.get('href') || '';
  const catalogue = await readCatalogue();
  const resourceIndex = catalogue.findIndex((resource) => resource.href === href);
  if (resourceIndex < 0) {
    sendJson(response, 404, { error: 'Cette ressource n’existe plus dans le catalogue.' });
    return;
  }

  const resource = catalogue[resourceIndex];
  if (actor.role === 'programme' && actor.programme !== resource.programme) {
    sendJson(response, 403, { error: 'Votre compte ne peut supprimer que les ressources de son parcours.' });
    return;
  }
  let decodedHref;
  try {
    decodedHref = decodeURIComponent(resource.href);
  } catch {
    sendJson(response, 400, { error: 'Le chemin du fichier est invalide.' });
    return;
  }

  const expectedFolder = path.resolve(rootDirectory, 'fichiers', resource.category);
  const targetPath = path.resolve(rootDirectory, decodedHref);
  if (!uploadFolders.has(resource.category)
    || !decodedHref.startsWith(`fichiers/${resource.category}/`)
    || path.dirname(targetPath) !== expectedFolder
    || path.basename(targetPath) !== resource.file) {
    sendJson(response, 400, { error: 'La ressource ne pointe pas vers un fichier géré par le site.' });
    return;
  }

  const archivedPath = `${targetPath}.${randomUUID()}.deleting`;
  let fileArchived = false;
  const objectKey = r2KeyFromHref(resource.href);
  try {
    if (!r2Client) { try { await fs.rename(targetPath, archivedPath); fileArchived = true; } catch (error) { if (error.code !== 'ENOENT') throw error; } }
    const updatedCatalogue = catalogue.filter((_, index) => index !== resourceIndex);
    try { await writeCatalogue(updatedCatalogue); }
    catch (error) { if (!r2Client && fileArchived) await fs.rename(archivedPath, targetPath); throw error; }
    if (r2Client) await deleteR2Object(objectKey);
    if (fileArchived) await fs.rm(archivedPath, { force: true });
    await logActivity(actor, 'resource_deleted', { title: resource.title, module: resource.module || '', category: resource.category, type: resource.type || '', programme: resource.programme, semester: resource.semester || '', href: resource.href });
    sendJson(response, 200, { deleted: resource });
  } catch (error) {
    sendJson(response, 500, { error: error.message });
  }
}

function publicPending(item) {
  const { storedAs, ...rest } = item;
  return rest;
}

function pendingVisibleTo(admin, item) {
  return admin.role === 'principal' || item.submittedBy === admin.id;
}

async function handlePending(request, response, requestUrl) {
  const admin = getSessionAdmin(request);
  if (!admin) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  const pathname = requestUrl.pathname;

  if (pathname === '/api/pending' && request.method === 'GET') {
    sendJson(response, 200, { items: pendingStore.items.filter((item) => pendingVisibleTo(admin, item)).map(publicPending) });
    return;
  }
  const match = pathname.match(/^\/api\/pending\/([a-f0-9-]{36})(?:\/(approve|reject|file))?$/i);
  if (!match) { sendJson(response, 404, { error: 'Introuvable.' }); request.resume(); return; }
  const item = pendingStore.items.find((entry) => entry.id === match[1]);
  if (!item || !pendingVisibleTo(admin, item)) { sendJson(response, 404, { error: 'Soumission introuvable.' }); request.resume(); return; }
  const action = match[2];
  const storedPath = item.storedAs ? path.join(pendingDirectory, item.storedAs) : null;
  if (action === 'file' && request.method === 'GET') {
    try {
      const headers = { 'Content-Type': contentTypes[path.extname(item.file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(item.file)}` };
      if (r2Client && item.objectKey) {
        const object = await r2Client.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: item.objectKey }));
        if (object.ContentLength != null) headers['Content-Length'] = object.ContentLength;
        response.writeHead(200, headers); object.Body.pipe(response);
      } else {
        const stats = await fs.stat(storedPath); headers['Content-Length'] = stats.size;
        response.writeHead(200, headers); createReadStream(storedPath).pipe(response);
      }
    } catch { sendJson(response, 404, { error: 'Fichier introuvable.' }); }
    return;
  }

  if (request.method === 'GET') { sendJson(response, 200, { item: publicPending(item) }); return; }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }

  if (!action && request.method === 'DELETE') {
    if (item.status === 'pending' && admin.role !== 'principal' && item.submittedBy !== admin.id) { sendJson(response, 403, { error: 'Refusé.' }); return; }
    if (r2Client && item.objectKey) await deleteR2Object(item.objectKey);
    else if (storedPath) await fs.rm(storedPath, { force: true });
    pendingStore.items = pendingStore.items.filter((entry) => entry.id !== item.id);
    await writeJsonAtomic(pendingPath, pendingStore);
    await logActivity(admin, item.status === 'pending' ? 'submission_withdrawn' : 'submission_dismissed', { title: item.title, href: item.href });
    sendJson(response, 200, { removed: true });
    return;
  }

  if (admin.role !== 'principal' || request.method !== 'POST' || !['approve', 'reject'].includes(action)) {
    sendJson(response, 403, { error: 'Seul l’administrateur principal peut valider les ressources.' });
    request.resume();
    return;
  }
  if (item.status !== 'pending') { sendJson(response, 409, { error: 'Cette soumission a déjà été traitée.' }); request.resume(); return; }

  if (action === 'reject') {
    let reason = '';
    try { reason = String((await readJsonBody(request, 2048)).reason || '').trim().slice(0, 200); } catch { reason = ''; }
    if (r2Client && item.objectKey) await deleteR2Object(item.objectKey);
    else if (storedPath) await fs.rm(storedPath, { force: true });
    Object.assign(item, { status: 'rejected', reason, reviewedAt: new Date().toISOString(), reviewedBy: admin.id });
    await writeJsonAtomic(pendingPath, pendingStore);
    await logActivity(admin, 'submission_rejected', { title: item.title, module: item.module, programme: item.programme, href: item.href, submittedBy: item.submittedByName });
    sendJson(response, 200, { item: publicPending(item) });
    return;
  }

  request.resume();
  const operation = uploadQueue.then(async () => {
    const catalogue = await readCatalogue();
    if (catalogue.some((resource) => resource.href === item.href)) {
      sendJson(response, 409, { error: 'Un fichier portant ce nom existe déjà dans le catalogue.' });
      return;
    }
    const folderPath = path.join(rootDirectory, 'fichiers', item.category);
    const targetPath = path.join(folderPath, item.file);
    await fs.mkdir(folderPath, { recursive: true });
    const destinationKey = r2KeyFromHref(item.href);
    if (r2Client) await copyR2Object(item.objectKey, destinationKey);
    else await fs.copyFile(storedPath, targetPath, constants.COPYFILE_EXCL);
    const resource = {
      title: item.title, module: item.module, category: item.category, type: item.type, programme: item.programme,
      semester: item.semester, description: item.description, file: item.file, href: item.href, sha256: item.sha256, addedAt: new Date().toISOString()
    };
    try { await writeCatalogue([...catalogue, resource]); }
    catch (error) { if (r2Client) await deleteR2Object(destinationKey); else await fs.rm(targetPath, { force: true }); throw error; }
    if (r2Client) await deleteR2Object(item.objectKey);
    else if (storedPath) await fs.rm(storedPath, { force: true });
    pendingStore.items = pendingStore.items.filter((entry) => entry.id !== item.id);
    await writeJsonAtomic(pendingPath, pendingStore);
    await logActivity(admin, 'submission_approved', { title: item.title, module: item.module, programme: item.programme, href: item.href, submittedBy: item.submittedByName });
    sendJson(response, 200, { resource });
  });
  uploadQueue = operation.catch(() => {});
  operation.catch((error) => sendJson(response, error.code === 'EEXIST' ? 409 : 500, { error: error.code === 'EEXIST' ? 'Un fichier portant ce nom existe déjà.' : error.message }));
}


const quizGenerationAttempts = new Map();

function quizRateLimited(request) {
  const key = request.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (quizGenerationAttempts.get(key) || []).filter((time) => now - time < 60 * 60 * 1000);
  if (recent.length >= 3) { quizGenerationAttempts.set(key, recent); return true; }
  recent.push(now); quizGenerationAttempts.set(key, recent); return false;
}

function extractPdfText(buffer) {
  const chunks = [];
  const source = buffer.toString('latin1');
  const streamPattern = /<<(.*?)>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match;
  while ((match = streamPattern.exec(source)) && chunks.join('').length < 60000) {
    let raw = Buffer.from(match[2], 'latin1');
    if (/\/FlateDecode/.test(match[1])) {
      try { raw = zlib.inflateSync(raw); } catch { try { raw = zlib.inflateRawSync(raw); } catch { continue; } }
    }
    const content = raw.toString('latin1');
    const tokens = /\(((?:\\.|[^\\)])*)\)\s*Tj|\[((?:.|\n)*?)\]\s*TJ/g;
    let token;
    while ((token = tokens.exec(content))) {
      const value = token[1] !== undefined ? token[1] : (token[2].match(/\(((?:\\.|[^\\])*)\)/g) || []).join(' ');
      chunks.push(value.replace(/\\([()\\])/g, '$1').replace(/\\n/g, ' ').replace(/\\[rbtf]/g, ' '), ' ');
    }
  }
  return chunks.join('').replace(/[^\x20-\x7E\u0600-\u06FF\u00C0-\u024F\s]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 14000);
}

async function getQuizSourceContext(programme, semester, moduleName) {
  const catalogue = await readCatalogue();
  const matched = catalogue.filter((item) => item.programme === programme && item.semester === semester &&
    String(item.module || '').toLocaleLowerCase().includes(moduleName.toLocaleLowerCase()) &&
    ['cours','td','tp'].includes(String(item.type || '').toLowerCase())).slice(0, 4);
  const excerpts = [];
  let readableCount = 0;
  for (const item of matched) {
    let excerpt = [item.title, item.module, item.description].filter(Boolean).join(' — ');
    const key = r2KeyFromHref(item.href);
    if (key && r2Client && /\\.pdf$/i.test(item.file || '')) {
      try {
        const object = await r2Client.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key }));
        const bytes = Buffer.from(await object.Body.transformToByteArray());
        const extracted = extractPdfText(bytes);
        if (extracted.length > 100) readableCount += 1;
        excerpt += ' | Extrait du PDF: ' + extracted;
      } catch (error) { console.warn('Quiz PDF extraction skipped:', error.message); }
    }
    excerpts.push(excerpt.slice(0, 5000));
  }
  return { resources: matched.map(({title,module,type,description,href})=>({title,module,type,description,href})), excerpts: excerpts.join('\\n\\n').slice(0, 16000), readableCount, r2Available: Boolean(r2Client) };
}

async function handleQuizApi(request, response, requestUrl) {
  const admin = getSessionAdmin(request);
  const publicMatch = requestUrl.pathname === '/api/public/quizzes' || requestUrl.pathname.startsWith('/api/public/quizzes/');
  if (publicMatch && request.method === 'GET') {
    if (!databasePool) { sendJson(response, 503, { error: 'Base de données indisponible.' }); return; }
    const publicId = requestUrl.pathname.split('/').filter(Boolean)[3];
    if (publicId) {
      const result = await databasePool.query("SELECT id,programme,semester,module,title,language,payload FROM quiz_assessments WHERE id=$1 AND status='published'",[publicId]);
      if (!result.rowCount) { sendJson(response,404,{error:'Évaluation introuvable.'}); return; }
      const item=result.rows[0], payload=item.payload;
      const candidateId=String(requestUrl.searchParams.get('candidateId')||'');
      const validCandidate=/^[a-f0-9-]{36}$/i.test(candidateId);
      const attemptsResult=validCandidate?await databasePool.query("SELECT COUNT(*)::int AS count FROM quiz_attempts WHERE quiz_id=$1 AND answers->>'candidateId'=$2",[item.id,candidateId]):{rows:[{count:0}]};
      const questions=payload.questions.map(q=>{const opts=q.options.map((text,index)=>({text,index})).sort(()=>Math.random()-.5);return {id:q.id,prompt:q.prompt,options:opts.map(x=>x.text),optionKeys:opts.map(x=>x.index),difficulty:q.difficulty};}).sort(()=>Math.random()-.5);
      sendJson(response,200,{item:{id:item.id,programme:item.programme,semester:item.semester,module:item.module,title:item.title,language:item.language,description:payload.description,timeLimitMinutes:payload.timeLimitMinutes||30,maxAttempts:payload.maxAttempts||2,attemptsUsed:attemptsResult.rows[0].count,questions}});
      return;
    }
    const result = await databasePool.query("SELECT id,programme,semester,module,title,language,payload->>'description' AS description, jsonb_array_length(payload->'questions') AS question_count, COALESCE((payload->>'timeLimitMinutes')::int,30) AS time_limit_minutes, COALESCE((payload->>'maxAttempts')::int,2) AS max_attempts FROM quiz_assessments WHERE status='published' ORDER BY published_at DESC");
    sendJson(response, 200, { items: result.rows }); return;
  }
  if (publicMatch && request.method === 'POST') {
    if (!databasePool || !requestUrl.pathname.endsWith('/attempt')) { request.resume(); sendJson(response,404,{error:'Route introuvable.'}); return; }
    try {
      const quizId=requestUrl.pathname.split('/').filter(Boolean)[3];
      const body=await readJsonBody(request,12000);
      const found=await databasePool.query("SELECT payload FROM quiz_assessments WHERE id=$1 AND status='published'",[quizId]);
      if (!found.rowCount) { sendJson(response,404,{error:'Évaluation introuvable.'}); return; }
      const payload=found.rows[0].payload, questions=payload.questions;
      const candidateId=String(body.candidateId||'');
      if (!/^[a-f0-9-]{36}$/i.test(candidateId) || !Array.isArray(body.answers) || body.answers.length>questions.length) { sendJson(response,400,{error:'Réponses ou identifiant invalides.'}); return; }
      const maxAttempts=Math.max(1,Math.min(5,Number(payload.maxAttempts)||2));
      const attempts=await databasePool.query("SELECT COUNT(*)::int AS count FROM quiz_attempts WHERE quiz_id=$1 AND answers->>'candidateId'=$2",[quizId,candidateId]);
      if (attempts.rows[0].count>=maxAttempts) { sendJson(response,429,{error:'Nombre maximal de tentatives atteint.'}); return; }
      const elapsedSeconds=Number(body.elapsedSeconds), timeLimitSeconds=Math.max(5,Math.min(180,Number(payload.timeLimitMinutes)||30))*60;
      if (!Number.isFinite(elapsedSeconds)||elapsedSeconds<0||elapsedSeconds>timeLimitSeconds+5) { sendJson(response,400,{error:'Le temps imparti est dépassé.'}); return; }
      const submitted=new Map(body.answers.filter(a=>a&&typeof a.questionId==='string').map(a=>[a.questionId,Number(a.optionIndex)]));
      let score=0;
      const corrections=questions.map(q=>{const correct=submitted.get(q.id)===q.correctIndex;if(correct)score++;return {questionId:q.id,correctOption:q.options[q.correctIndex],correct,explanation:q.explanation||''};});
      await databasePool.query('INSERT INTO quiz_attempts(id,quiz_id,answers,score,total) VALUES($1,$2,$3::jsonb,$4,$5)',[randomUUID(),quizId,JSON.stringify({candidateId,answers:body.answers,elapsedSeconds}),score,questions.length]);
      sendJson(response,200,{score,total:questions.length,corrections});return;
    } catch(error) { sendJson(response,400,{error:'Impossible de corriger cette tentative.'});return; }
  }
  if (!admin) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  if (!databasePool) { sendJson(response, 503, { error: 'Stockage PostgreSQL indisponible.' }); request.resume(); return; }
  try {
    if (request.method === 'GET') {
      const result = await databasePool.query(
        'SELECT id,programme,semester,module,title,language,status,payload,created_at,published_at FROM quiz_assessments WHERE ($1=$2 OR programme=$3) ORDER BY created_at DESC LIMIT 50',
        [admin.role, 'principal', admin.programme || '']
      );
      sendJson(response, 200, { items: result.rows }); return;
    }
    if (request.method === 'POST' && requestUrl.pathname === '/api/quizzes/generate') {
      if (quizRateLimited(request)) { sendJson(response, 429, { error: 'Limite de génération atteinte : 3 générations par heure.' }); return; }
      const body = await readJsonBody(request, 8192);
      const programme = String(body.programme || '');
      const semester = String(body.semester || '');
      const moduleName = String(body.module || '').trim().slice(0,100);
      const count = Math.max(5, Math.min(20, Number(body.count) || 10));
      const timeLimitMinutes = Math.max(5, Math.min(180, Number(body.timeLimitMinutes) || 30));
      const maxAttempts = Math.max(1, Math.min(5, Number(body.maxAttempts) || 2));
      const kind = ['quiz','exam'].includes(body.kind) ? body.kind : 'quiz';
      if (!programmes.has(programme) || (admin.role === 'programme' && admin.programme !== programme) || !semesters.has(semester) || !moduleName) {
        sendJson(response, 400, { error: 'Parcours, semestre ou module invalide.' }); return;
      }
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) { sendJson(response, 503, { error: 'Gemini est indisponible.' }); return; }
      const context = await getQuizSourceContext(programme, semester, moduleName);
      const language = ['fr','ar','en'].includes(body.language) ? body.language : 'auto';
      const langInstruction = language === 'auto' ? 'Use the predominant language of the supplied course excerpts; if no excerpt exists, use French.' : ({fr:'French',ar:'Modern Standard Arabic',en:'English'})[language];
      const prompt = [
        'Create an original university-level assessment as strict JSON only.',
        'Return exactly: {"title":"...","description":"...","language":"fr|ar|en","questions":[{"prompt":"...","options":["A","B","C","D"],"correctIndex":0,"explanation":"...","difficulty":"easy|medium|hard"}]}',
        'Generate exactly '+count+' multiple-choice questions. Mix difficulty: roughly one third easy, one third medium, one third hard.',
        'Assessment strategy: time limit '+timeLimitMinutes+' minutes; maximum '+maxAttempts+' attempts per candidate browser profile; question and option order randomized.',
        'Language: '+langInstruction+'.',
        'Assessment type: '+(kind==='exam'?'practice exam':'quiz')+'.',
        'Academic scope: '+programme+', '+semester+', module '+moduleName+'.',
        'Use the provided resource excerpts as the primary source. You may supplement gaps with standard, well-established subject knowledge. Never invent claims about the University or its official examinations.',
        'Each question must have four distinct plausible options, exactly one correct answer, and a concise explanation. No markdown fences.',
        'SOURCE EXCERPTS:\\n'+(context.excerpts || 'No readable course file was found. Use standard subject knowledge and label the draft for careful teacher review.')
      ].join('\\n\\n');
      const model = /^[a-zA-Z0-9._-]{1,100}$/.test(process.env.GEMINI_MODEL || '') ? process.env.GEMINI_MODEL : 'gemini-3.5-flash-lite';
      const controller = new AbortController(); const timeout = setTimeout(()=>controller.abort(), 40000);
      let upstream;
      try {
        upstream = await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent', {
          method:'POST', headers:{'Content-Type':'application/json','x-goog-api-key':apiKey}, signal:controller.signal,
          body:JSON.stringify({contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{temperature:0.45,maxOutputTokens:6000,responseMimeType:'application/json'}})
        });
      } finally { clearTimeout(timeout); }
      if (!upstream.ok) { const e=await upstream.json().catch(()=>({})); console.error('Gemini quiz generation error',upstream.status,e.error?.status||''); sendJson(response, upstream.status===429?429:502,{error:upstream.status===429?'Quota Gemini atteinte temporairement.':'La génération Gemini a échoué.'}); return; }
      const raw = (await upstream.json()).candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('').trim() || '';
      let quiz;
      try { quiz=JSON.parse(raw.replace(/^\`\`\`(?:json)?\\s*/i,'').replace(/\`\`\`$/,'')); } catch { sendJson(response,502,{error:'Gemini a renvoyé un format invalide. Réessayez.'}); return; }
      if (!quiz || !Array.isArray(quiz.questions) || quiz.questions.length !== count || quiz.questions.some(q=>!q.prompt || !Array.isArray(q.options) || q.options.length!==4 || q.options.some(v=>!String(v).trim()) || !Number.isInteger(q.correctIndex) || q.correctIndex<0 || q.correctIndex>3 || !['easy','medium','hard'].includes(q.difficulty))) {
        sendJson(response,502,{error:'Le contenu généré ne respecte pas le format attendu.'}); return;
      }
      quiz.questions = quiz.questions.map((q,i)=>({id:randomUUID(),prompt:String(q.prompt).slice(0,1200),options:q.options.map(v=>String(v).slice(0,500)),correctIndex:q.correctIndex,explanation:String(q.explanation||'').slice(0,1000),difficulty:q.difficulty}));
      quiz.description=String(quiz.description||'').slice(0,500);
      const id=randomUUID();
      const payload={...quiz,sourceMode:'both',timeLimitMinutes,maxAttempts,shuffleQuestions:true,shuffleOptions:true,sourceResources:context.resources,reviewNote:context.readableCount?'Le texte de '+context.readableCount+' PDF de cours a été transmis à Gemini, avec les métadonnées du catalogue. Vérifiez chaque question avant publication.':(!context.r2Available?'R2 n’est pas configuré sur staging : seules les métadonnées des ressources ont été utilisées, avec les connaissances générales de Gemini. Configurez R2 pour exploiter le texte des PDF.':'Aucun texte de PDF lisible n’a été extrait : les métadonnées et les connaissances générales de Gemini ont servi de contexte.')};
      await databasePool.query('INSERT INTO quiz_assessments(id,programme,semester,module,title,language,status,payload,created_by) VALUES($1,$2,$3,$4,$5,$6,\'draft\',$7::jsonb,$8)',
        [id,programme,semester,moduleName,String(quiz.title||'Évaluation générée').slice(0,160),String(quiz.language||language),JSON.stringify(payload),admin.id]);
      await logActivity(admin,'quiz_generated',{id,module:moduleName,programme,questions:count});
      sendJson(response,201,{item:{id,programme,semester,module:moduleName,title:payload.title,language:payload.language,status:'draft',payload}});
      return;
    }
    const parts=requestUrl.pathname.split('/').filter(Boolean);
    if (parts.length===3 && parts[1]==='quizzes' && parts[2] && request.method==='PATCH') {
      const id=parts[2];
      const existing=await databasePool.query('SELECT * FROM quiz_assessments WHERE id=$1',[id]);
      if (!existing.rowCount) { sendJson(response,404,{error:'Évaluation introuvable.'}); return; }
      const row=existing.rows[0];
      if (row.status!=='draft' || (admin.role==='programme' && row.programme!==admin.programme)) { sendJson(response,403,{error:'Modification non autorisée.'}); return; }
      const body=await readJsonBody(request,20000);
      const payload=row.payload;
      if (typeof body.title==='string') payload.title=body.title.trim().slice(0,160);
      if (typeof body.description==='string') payload.description=body.description.trim().slice(0,500);
      if (Array.isArray(body.questions) && body.questions.length===payload.questions.length && body.questions.every(q=>q && typeof q.prompt==='string' && Array.isArray(q.options) && q.options.length===4 && Number.isInteger(q.correctIndex) && q.correctIndex>=0 && q.correctIndex<4)) {
        payload.questions=body.questions.map((q,i)=>({...payload.questions[i],prompt:q.prompt.slice(0,1200),options:q.options.map(v=>String(v).slice(0,500)),correctIndex:q.correctIndex,explanation:String(q.explanation||'').slice(0,1000)}));
      } else if (body.questions !== undefined) { sendJson(response,400,{error:'Format des questions invalide.'}); return; }
      await databasePool.query('UPDATE quiz_assessments SET title=$2,payload=$3::jsonb,updated_at=NOW() WHERE id=$1',[id,payload.title,JSON.stringify(payload)]);
      sendJson(response,200,{saved:true}); return;
    }
    if (parts.length===3 && parts[1]==='quizzes' && parts[2] && request.method==='POST') {
      const id=parts[2], action=requestUrl.searchParams.get('action');
      const existing=await databasePool.query('SELECT * FROM quiz_assessments WHERE id=$1',[id]);
      if (!existing.rowCount) { sendJson(response,404,{error:'Évaluation introuvable.'}); return; }
      const row=existing.rows[0];
      if (admin.role==='programme' && row.programme!==admin.programme) { sendJson(response,403,{error:'Accès refusé.'}); return; }
      if (action==='publish') {
        request.resume();
        await databasePool.query("UPDATE quiz_assessments SET status='published',published_at=NOW(),updated_at=NOW() WHERE id=$1",[id]);
        await logActivity(admin,'quiz_published',{id,title:row.title});
        sendJson(response,200,{published:true}); return;
      }
      if (action==='delete') {
        request.resume();
        await databasePool.query("DELETE FROM quiz_assessments WHERE id=$1 AND status='draft'",[id]);
        sendJson(response,200,{deleted:true}); return;
      }
    }
    sendJson(response,405,{error:'Méthode non prise en charge.'});
  } catch(error) { console.error('Quiz API error:',error.message); sendJson(response,error.statusCode||500,{error:'Impossible de traiter cette opération.'}); }
}

const aiRequestAttempts = new Map();

function aiRequestRateLimited(request) {
  const key = request.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (aiRequestAttempts.get(key) || []).filter((time) => now - time < 60 * 60 * 1000);
  if (recent.length >= 8) {
    aiRequestAttempts.set(key, recent);
    return true;
  }
  recent.push(now);
  aiRequestAttempts.set(key, recent);
  if (aiRequestAttempts.size > 5000) {
    for (const [address, attempts] of aiRequestAttempts) {
      if (!attempts.some((time) => now - time < 60 * 60 * 1000)) aiRequestAttempts.delete(address);
    }
  }
  return false;
}

async function handleAiChat(request, response) {
  if (request.method !== 'POST') {
    request.resume();
    sendJson(response, 405, { error: 'Méthode non prise en charge.' });
    return;
  }
  if (!sameOrigin(request)) {
    request.resume();
    sendJson(response, 403, { error: 'Origine refusée.' });
    return;
  }
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    request.resume();
    sendJson(response, 503, { error: 'Assistant IA temporairement indisponible.' });
    return;
  }
  if (aiRequestRateLimited(request)) {
    request.resume();
    sendJson(response, 429, { error: 'Limite de questions atteinte. Réessayez plus tard.' });
    return;
  }

  try {
    const body = await readJsonBody(request, 12 * 1024);
    const message = String(body.message || '').trim();
    if (!message || message.length > 1000) {
      sendJson(response, 400, { error: 'La question doit contenir entre 1 et 1000 caractères.' });
      return;
    }
    const history = Array.isArray(body.history) ? body.history.slice(-6) : [];
    const contents = history.map((item) => ({
      role: item?.role === 'model' ? 'model' : 'user',
      parts: [{ text: String(item?.text || '').trim().slice(0, 1000) }]
    })).filter((item) => item.parts[0].text);
    contents.push({ role: 'user', parts: [{ text: message }] });

    const model = /^[a-zA-Z0-9._-]{1,100}$/.test(process.env.GEMINI_MODEL || '')
      ? process.env.GEMINI_MODEL
      : 'gemini-3.5-flash-lite';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);
    let upstream;
    try {
      upstream = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: [
                'You are the academic study assistant for the University of Relizane in Algeria.',
                'Reply in the same language as the latest user message: French, Arabic, or English.',
                'Help students understand university subjects, explain concepts, solve learning exercises step by step, and suggest study methods.',
                'Be clear, supportive, concise, and adapt explanations to university level.',
                'Never invent University of Relizane official information, schedules, exam dates, policies, staff details, or available files.',
                'You cannot inspect the website catalogue. For a specific course, TD, TP, exam, correction, or PDF availability, tell the student to use the website resource search or contact the administrators.',
                'If a question depends on current or official information you do not know, say so plainly and direct the student to an official university source.',
                'Do not claim to have opened, uploaded, or checked any file or database.'
              ].join(' ') }]
            },
            contents,
            generationConfig: { temperature: 0.35, maxOutputTokens: 400 }
          })
        }
      );
    } finally {
      clearTimeout(timeout);
    }

    if (!upstream.ok) {
      let providerStatus = '';
      let providerMessage = '';
      try {
        const errorBody = await upstream.json();
        providerStatus = String(errorBody?.error?.status || '').slice(0, 100);
        providerMessage = String(errorBody?.error?.message || '').replace(/[\\r\\n\\t]+/g, ' ').slice(0, 500);
      } catch {
        providerMessage = 'Provider returned a non-JSON error response.';
      }
      console.error('Gemini API diagnostic:', JSON.stringify({
        httpStatus: upstream.status,
        model,
        providerStatus,
        providerMessage
      }));
      if (upstream.status === 429) {
        sendJson(response, 429, { error: 'Le service IA a atteint sa limite temporaire. Réessayez plus tard.' });
      } else if (upstream.status === 403 || upstream.status === 401) {
        sendJson(response, 503, { error: 'Assistant IA temporairement indisponible.' });
      } else {
        sendJson(response, 502, { error: 'Impossible de joindre le service IA.' });
      }
      return;
    }

    const result = await upstream.json();
    const answer = result.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || '')
      .join('')
      .trim();
    if (!answer) {
      sendJson(response, 502, { error: 'Aucune réponse IA disponible.' });
      return;
    }
    sendJson(response, 200, { reply: answer.slice(0, 6000) });
  } catch (error) {
    if (error.name === 'AbortError') {
      sendJson(response, 504, { error: 'Le délai de réponse IA est dépassé.' });
      return;
    }
    sendJson(response, error.statusCode || 502, {
      error: error.statusCode === 413 ? 'La question est trop volumineuse.' : 'Une erreur est survenue avec l’assistant IA.'
    });
  }
}

function requestRateLimited(request) {
  const key = request.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (requestAttempts.get(key) || []).filter((time) => now - time < 60 * 60 * 1000);
  if (recent.length >= maximumRequestsPerHour) { requestAttempts.set(key, recent); return true; }
  recent.push(now);
  requestAttempts.set(key, recent);
  return false;
}

async function handlePublicRequest(request, response) {
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  try {
    const body = await readJsonBody(request, 4096);
    if (body.website) { sendJson(response, 201, { received: true }); return; }
    const message = String(body.message || '').trim();
    const moduleName = String(body.module || '').trim().slice(0, 100);
    const name = String(body.name || '').trim().slice(0, 80);
    const programme = programmes.has(body.programme) ? body.programme : '';
    const type = resourceTypes.has(body.type) ? body.type : '';
    if (message.length < 5 || message.length > 400) {
      sendJson(response, 400, { error: 'Le message doit contenir entre 5 et 400 caractères.' });
      return;
    }
    if (requestRateLimited(request)) {
      sendJson(response, 429, { error: 'Trop de demandes. Réessayez plus tard.' });
      return;
    }
    if (requestStore.items.length >= 2000) requestStore.items = requestStore.items.filter((item) => item.status !== 'done').slice(-1500);
    requestStore.items.push({ id: randomUUID(), status: 'open', message, module: moduleName, name, programme, type, createdAt: new Date().toISOString() });
    await writeJsonAtomic(requestsPath, requestStore);
    sendJson(response, 201, { received: true });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

function requestVisibleTo(admin, item) {
  return admin.role === 'principal' || item.programme === admin.programme;
}

async function handleRequests(request, response, requestUrl) {
  const admin = getSessionAdmin(request);
  if (!admin) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  if (requestUrl.pathname === '/api/requests' && request.method === 'GET') {
    const items = requestStore.items.filter((item) => requestVisibleTo(admin, item)).slice().reverse().slice(0, 300);
    sendJson(response, 200, { items, programmeNames });
    return;
  }
  const match = requestUrl.pathname.match(/^\/api\/requests\/([a-f0-9-]{36})(?:\/(done|reopen))?$/i);
  const item = match && requestStore.items.find((entry) => entry.id === match[1]);
  if (!item || !requestVisibleTo(admin, item)) { sendJson(response, 404, { error: 'Demande introuvable.' }); request.resume(); return; }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  if (match[2] === 'done' && request.method === 'POST') {
    let note = '';
    try { note = String((await readJsonBody(request, 1024)).note || '').trim().slice(0, 200); } catch { note = ''; }
    Object.assign(item, { status: 'done', doneAt: new Date().toISOString(), doneBy: admin.profile?.fullName || admin.username, note });
    await logActivity(admin, 'request_done', { module: item.module, programme: item.programme, message: item.message.slice(0, 80) });
  } else if (match[2] === 'reopen' && request.method === 'POST') {
    request.resume();
    Object.assign(item, { status: 'open', doneAt: null, doneBy: null, note: '' });
  } else if (!match[2] && request.method === 'DELETE') {
    requestStore.items = requestStore.items.filter((entry) => entry.id !== item.id);
    await logActivity(admin, 'request_deleted', { module: item.module, programme: item.programme });
  } else {
    sendJson(response, 405, { error: 'Action non prise en charge.' });
    request.resume();
    return;
  }
  await writeJsonAtomic(requestsPath, requestStore);
  sendJson(response, 200, { item });
}

/* ---------- Calendrier des examens ---------- */
async function writePublicExams() {
  // Public clients load exams from the Node.js API; do not overwrite the API client script.
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function handleExams(request, response, requestUrl) {
  const admin = getSessionAdmin(request);
  if (!admin) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  const visible = (item) => admin.role === 'principal' || item.programme === admin.programme;
  if (request.method === 'GET') {
    sendJson(response, 200, { items: examStore.items.filter(visible).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))) });
    return;
  }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  if (request.method === 'POST') {
    try {
      const body = await readJsonBody(request, 4096);
      const programme = admin.role === 'principal' ? String(body.programme || '') : admin.programme;
      const moduleName = String(body.module || '').trim();
      const kind = String(body.kind || 'examen');
      const date = String(body.date || '');
      const time = String(body.time || '');
      const room = String(body.room || '').trim().slice(0, 40);
      const note = String(body.note || '').trim().slice(0, 200);
      if (!programmes.has(programme) || !moduleName || moduleName.length > 100 || !examKinds.has(kind) || !validDate(date) || (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) {
        sendJson(response, 400, { error: 'Parcours, module, type, date ou heure invalide.' });
        return;
      }
      const item = { id: randomUUID(), programme, module: moduleName, kind, date, time, room, note, authorId: admin.id, createdAt: new Date().toISOString() };
      examStore.items.push(item);
      await writeJsonAtomic(examsPath, examStore);
      await writePublicExams();
      await logActivity(admin, 'exam_created', { module: moduleName, programme, date, kind });
      sendJson(response, 201, { item });
    } catch (error) {
      sendJson(response, error.statusCode || 400, { error: error.message });
    }
    return;
  }
  if (request.method === 'DELETE') {
    const id = requestUrl.searchParams.get('id') || '';
    const item = examStore.items.find((entry) => entry.id === id);
    if (!item) { sendJson(response, 404, { error: 'Date introuvable.' }); return; }
    if (!visible(item)) { sendJson(response, 403, { error: 'Cette date appartient à un autre parcours.' }); return; }
    examStore.items = examStore.items.filter((entry) => entry.id !== id);
    await writeJsonAtomic(examsPath, examStore);
    await writePublicExams();
    await logActivity(admin, 'exam_deleted', { module: item.module, programme: item.programme, date: item.date });
    sendJson(response, 200, { removed: true });
    return;
  }
  sendJson(response, 405, { error: 'Méthode non prise en charge.' });
  request.resume();
}

/* ---------- Messages entre administrateurs ---------- */
function messageVisibleTo(admin, message) {
  return message.from === admin.id || message.to === admin.id || message.to === 'all' || (admin.role === 'principal' && message.to === 'principal');
}

async function handleMessages(request, response, requestUrl) {
  const admin = getSessionAdmin(request);
  if (!admin) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  const mine = admin.role === 'principal' ? 'principal' : admin.id;
  const nameOf = (id) => id === 'all' ? 'Tous les administrateurs' : (adminStore.admins.find((entry) => entry.id === id)?.profile?.fullName || adminStore.admins.find((entry) => entry.id === id)?.username || id);
  if (request.method === 'GET') {
    const items = messageStore.items.filter((message) => messageVisibleTo(admin, message)).slice(-100).reverse().map((message) => ({
      ...message, fromName: nameOf(message.from), toName: nameOf(message.to),
      unread: message.from !== admin.id && !message.readBy.includes(admin.id)
    }));
    const recipients = admin.role === 'principal'
      ? adminStore.admins.filter((entry) => entry.role !== 'principal' && entry.status === 'approved').map((entry) => ({ id: entry.id, name: entry.profile?.fullName || entry.username, programme: entry.programme }))
      : [{ id: 'principal', name: 'Administrateur principal', programme: null }];
    sendJson(response, 200, { items, recipients, unread: items.filter((message) => message.unread).length });
    return;
  }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  if (request.method === 'POST' && requestUrl.pathname === '/api/messages') {
    try {
      const body = await readJsonBody(request, 4096);
      const text = String(body.text || '').trim();
      let to = String(body.to || '');
      if (admin.role !== 'principal') to = 'principal';
      else if (to !== 'all' && !adminStore.admins.some((entry) => entry.id === to && entry.role !== 'principal' && entry.status === 'approved')) {
        sendJson(response, 400, { error: 'Destinataire invalide.' });
        return;
      }
      if (text.length < 2 || text.length > 500) { sendJson(response, 400, { error: 'Le message doit contenir entre 2 et 500 caractères.' }); return; }
      const message = { id: randomUUID(), from: mine, to, text, createdAt: new Date().toISOString(), readBy: [mine] };
      messageStore.items.push(message);
      if (messageStore.items.length > 500) messageStore.items = messageStore.items.slice(-500);
      await writeJsonAtomic(messagesPath, messageStore);
      sendJson(response, 201, { message });
    } catch (error) {
      sendJson(response, error.statusCode || 400, { error: error.message });
    }
    return;
  }
  const match = requestUrl.pathname.match(/^\/api\/messages\/([a-f0-9-]{36})(?:\/(read))?$/i);
  const message = match && messageStore.items.find((entry) => entry.id === match[1]);
  if (!message || !messageVisibleTo(admin, message)) { sendJson(response, 404, { error: 'Message introuvable.' }); request.resume(); return; }
  if (match[2] === 'read' && request.method === 'POST') {
    request.resume();
    if (!message.readBy.includes(mine)) { message.readBy.push(mine); await writeJsonAtomic(messagesPath, messageStore); }
    sendJson(response, 200, { read: true });
    return;
  }
  if (!match[2] && request.method === 'DELETE') {
    if (message.from !== mine && admin.role !== 'principal') { sendJson(response, 403, { error: 'Vous ne pouvez supprimer que vos messages.' }); return; }
    messageStore.items = messageStore.items.filter((entry) => entry.id !== message.id);
    await writeJsonAtomic(messagesPath, messageStore);
    sendJson(response, 200, { removed: true });
    return;
  }
  sendJson(response, 405, { error: 'Action non prise en charge.' });
  request.resume();
}

/* ---------- Sauvegardes automatiques ---------- */
async function buildBackup() {
  return {
    version: 1, createdAt: new Date().toISOString(),
    admins: adminStore, activity: activityStore, visitors: visitorStore, stats: statsStore,
    announcements: announcementStore, pending: pendingStore, requests: requestStore, exams: examStore, messages: messageStore,
    catalogue: await readCatalogue()
  };
}

async function pruneBackups() {
  const names = (await fs.readdir(backupsDirectory)).filter((name) => /^(auto|manual)-[0-9-]+\.json$/.test(name));
  for (const prefix of [['auto-', 7], ['manual-', 10]]) {
    const group = names.filter((name) => name.startsWith(prefix[0])).sort().reverse();
    for (const stale of group.slice(prefix[1])) await fs.rm(path.join(backupsDirectory, stale), { force: true });
  }
}

async function ensureDailyBackup() {
  try {
    const name = `auto-${new Date().toISOString().slice(0, 10)}.json`;
    const target = path.join(backupsDirectory, name);
    try { await fs.access(target); } catch {
      await fs.writeFile(target, JSON.stringify(await buildBackup()), { encoding: 'utf8', mode: 0o600 });
      await pruneBackups();
    }
    await writePublicExams();
  } catch (error) {
    console.error('Sauvegarde automatique impossible :', error.message);
  }
}

async function handleBackups(request, response, requestUrl) {
  const principal = requirePrincipal(request, response);
  if (!principal) { request.resume(); return; }
  if (request.method === 'GET' && requestUrl.pathname === '/api/backups') {
    const names = (await fs.readdir(backupsDirectory)).filter((name) => /^(auto|manual)-[0-9-]+\.json$/.test(name)).sort().reverse();
    const items = [];
    for (const name of names) { const stats = await fs.stat(path.join(backupsDirectory, name)); items.push({ name, size: stats.size, createdAt: stats.mtime.toISOString() }); }
    sendJson(response, 200, { items });
    return;
  }
  if (request.method === 'POST' && requestUrl.pathname === '/api/backups') {
    request.resume();
    if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); return; }
    const name = `manual-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.json`;
    await fs.writeFile(path.join(backupsDirectory, name), JSON.stringify(await buildBackup()), { encoding: 'utf8', mode: 0o600 });
    await pruneBackups();
    await logActivity(principal, 'backup_saved', { name });
    sendJson(response, 201, { name });
    return;
  }
  const match = requestUrl.pathname.match(/^\/api\/backups\/((?:auto|manual)-[0-9-]+\.json)$/);
  if (request.method === 'GET' && match) {
    try {
      const data = await fs.readFile(path.join(backupsDirectory, match[1]));
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${match[1]}"` });
      response.end(data);
      await logActivity(principal, 'backup_downloaded', { name: match[1] });
    } catch { sendJson(response, 404, { error: 'Sauvegarde introuvable.' }); }
    return;
  }
  sendJson(response, 405, { error: 'Action non prise en charge.' });
  request.resume();
}

/* ---------- Import d'une archive ZIP ---------- */
const importPrograms = { l1: 'licence-1', l2: 'licence-2', l3: 'licence-3', m1: 'master-1-ia', m2: 'master-2-ia' };
const importTypes = { cours: 'cours', cm: 'cours', td: 'td', tp: 'tp', exam: 'examen', examen: 'examen', corrige: 'correction', correction: 'correction', video: 'video' };
const importTypeLabels = { cours: 'Cours', td: 'TD', tp: 'TP', examen: 'Examen', correction: 'Correction', video: 'Vidéo' };

function parseImportName(baseName) {
  const extension = path.extname(baseName).toLowerCase();
  const stem = baseName.slice(0, baseName.length - extension.length);
  const parts = stem.split('_').map((part) => part.trim()).filter(Boolean);
  if (!allowedExtensions.has(extension)) return { error: 'Format non accepté (PDF, DOC, DOCX, MP4).' };
  if (parts.length < 4) return { error: 'Nom non reconnu. Attendu : L2_S1_Module_TD1.pdf' };
  const programme = importPrograms[parts[0].toLowerCase()];
  const semesterMatch = parts[1].toLowerCase().match(/^s([12])$/);
  const typeMatch = parts[parts.length - 1].normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().match(/^([a-z]+)(\d*)$/);
  const baseType = typeMatch && importTypes[typeMatch[1]];
  if (!programme || !semesterMatch || !baseType) return { error: 'Nom non reconnu. Attendu : L2_S1_Module_TD1.pdf' };
  const type = extension === '.mp4' ? 'video' : baseType;
  const moduleName = parts.slice(2, -1).join(' ');
  const title = `${moduleName} — ${importTypeLabels[type]}${typeMatch[2] ? ' ' + typeMatch[2] : ''}`;
  if (!moduleName || moduleName.length > 100 || title.length > 100) return { error: 'Module ou titre trop long.' };
  const category = type === 'video' ? 'videos' : type === 'examen' ? 'annales' : 'matieres';
  return { programme, semester: `semestre-${semesterMatch[1]}`, type, category, module: moduleName, title, file: normalizeFilename(baseName), extension };
}

async function readZipEntries(zipPath) {
  const handle = await fs.open(zipPath, 'r');
  try {
    const { size } = await handle.stat();
    if (size < 22) throw Object.assign(new Error('Archive ZIP invalide.'), { statusCode: 400 });
    const tailLength = Math.min(size, 66000);
    const tail = Buffer.alloc(tailLength);
    await handle.read(tail, 0, tailLength, size - tailLength);
    let eocd = -1;
    for (let index = tailLength - 22; index >= 0; index -= 1) { if (tail.readUInt32LE(index) === 0x06054b50) { eocd = index; break; } }
    if (eocd < 0) throw Object.assign(new Error('Archive ZIP invalide.'), { statusCode: 400 });
    const count = tail.readUInt16LE(eocd + 10);
    const directorySize = tail.readUInt32LE(eocd + 12);
    const directoryOffset = tail.readUInt32LE(eocd + 16);
    if (count === 0xffff || directoryOffset === 0xffffffff || directorySize > 8 * 1024 * 1024) throw Object.assign(new Error('Archive ZIP64 ou trop volumineuse non prise en charge.'), { statusCode: 400 });
    if (count > 300) throw Object.assign(new Error('Maximum 300 fichiers par archive.'), { statusCode: 400 });
    const directory = Buffer.alloc(directorySize);
    await handle.read(directory, 0, directorySize, directoryOffset);
    const entries = [];
    let cursor = 0;
    for (let index = 0; index < count; index += 1) {
      if (directory.readUInt32LE(cursor) !== 0x02014b50) throw Object.assign(new Error('Archive ZIP corrompue.'), { statusCode: 400 });
      const flags = directory.readUInt16LE(cursor + 8);
      const nameLength = directory.readUInt16LE(cursor + 28);
      const extraLength = directory.readUInt16LE(cursor + 30);
      const commentLength = directory.readUInt16LE(cursor + 32);
      const name = directory.toString((flags & 0x800) ? 'utf8' : 'utf8', cursor + 46, cursor + 46 + nameLength);
      entries.push({
        name, flags, method: directory.readUInt16LE(cursor + 10), compressedSize: directory.readUInt32LE(cursor + 20),
        size: directory.readUInt32LE(cursor + 24), offset: directory.readUInt32LE(cursor + 42)
      });
      cursor += 46 + nameLength + extraLength + commentLength;
    }
    return entries;
  } finally {
    await handle.close();
  }
}

async function extractZipEntry(zipPath, entry, outputPath) {
  const handle = await fs.open(zipPath, 'r');
  let dataStart;
  try {
    const header = Buffer.alloc(30);
    await handle.read(header, 0, 30, entry.offset);
    if (header.readUInt32LE(0) !== 0x04034b50) throw new Error('En-tête local invalide.');
    dataStart = entry.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
  } finally {
    await handle.close();
  }
  let produced = 0;
  const guard = new Transform({
    transform(chunk, encoding, callback) {
      produced += chunk.length;
      callback(produced > maximumFileSize ? Object.assign(new Error('Fichier trop volumineux.'), { statusCode: 413 }) : null, chunk);
    }
  });
  const source = createReadStream(zipPath, { start: dataStart, end: dataStart + entry.compressedSize - 1 });
  const stages = entry.method === 8 ? [source, zlib.createInflateRaw(), guard, createWriteStream(outputPath, { flags: 'wx' })] : [source, guard, createWriteStream(outputPath, { flags: 'wx' })];
  await pipeline(...stages);
  return produced;
}

async function hashAndHead(filePath) {
  const hash = createHash('sha256');
  let head = Buffer.alloc(0);
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
    if (head.length < 16) head = Buffer.concat([head, chunk.subarray(0, 16 - head.length)]);
  }
  return { sha256: hash.digest('hex'), head };
}

async function handleImport(request, response, requestUrl) {
  const actor = getSessionAdmin(request);
  if (!actor) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  if (request.method !== 'POST') { sendJson(response, 405, { error: 'Méthode non prise en charge.' }); request.resume(); return; }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  const dry = requestUrl.searchParams.get('dry') === '1';
  const zipPath = path.join(temporaryDirectory, `${randomUUID()}.zip`);
  const created = [];
  const skipped = [];
  const moved = [];
  try {
    let received = 0;
    const guard = new Transform({
      transform(chunk, encoding, callback) {
        received += chunk.length;
        callback(received > maximumFileSize ? Object.assign(new Error('Archive trop volumineuse (1 Go maximum).'), { statusCode: 413 }) : null, chunk);
      }
    });
    await pipeline(request, guard, createWriteStream(zipPath, { flags: 'wx' }));
    const entries = await readZipEntries(zipPath);
    const catalogue = await readCatalogue();
    const seen = new Set();
    for (const entry of entries) {
      const base = path.posix.basename(entry.name.replaceAll('\\', '/'));
      if (!base || entry.name.endsWith('/') || entry.name.startsWith('__MACOSX') || base.startsWith('.')) continue;
      if (entry.flags & 1) { skipped.push({ name: base, reason: 'Fichier chiffré non pris en charge.' }); continue; }
      if (![0, 8].includes(entry.method) || entry.size === 0xffffffff) { skipped.push({ name: base, reason: 'Méthode de compression non prise en charge.' }); continue; }
      const meta = parseImportName(base);
      if (meta.error) { skipped.push({ name: base, reason: meta.error }); continue; }
      if (actor.role === 'programme' && actor.programme !== meta.programme) { skipped.push({ name: base, reason: 'Hors de votre parcours.' }); continue; }
      const href = `fichiers/${meta.category}/${encodeURIComponent(meta.file)}`;
      if (seen.has(href) || catalogue.some((item) => item.href === href) || pendingStore.items.some((item) => item.status === 'pending' && item.href === href)) {
        skipped.push({ name: base, reason: 'Un fichier portant ce nom existe déjà.' });
        continue;
      }
      seen.add(href);
      const summary = { name: base, title: meta.title, module: meta.module, type: meta.type, programme: meta.programme, semester: meta.semester };
      if (dry) { created.push(summary); continue; }

      const partPath = path.join(temporaryDirectory, `${randomUUID()}.part`);
      try {
        await extractZipEntry(zipPath, entry, partPath);
        const info = await hashAndHead(partPath);
        inspectIncoming(info, meta.extension, catalogue.concat(created.map((item) => ({ sha256: item.sha256, title: item.title }))));
        const resource = {
          title: meta.title, module: meta.module, category: meta.category, type: meta.type, programme: meta.programme, semester: meta.semester,
          description: '', file: meta.file, href, sha256: info.sha256
        };
        if (actor.role === 'programme') {
          const id = randomUUID();
          const objectKey = `pending/${id}${meta.extension}`;
          if (r2Client) await putR2File(partPath, objectKey, contentTypes[meta.extension]);
          else await fs.copyFile(partPath, path.join(pendingDirectory, `${id}${meta.extension}`), constants.COPYFILE_EXCL);
          pendingStore.items.push({
            id, status: 'pending', ...resource, storedAs: r2Client ? null : `${id}${meta.extension}`, objectKey, submittedBy: actor.id,
            submittedByName: actor.profile?.fullName || actor.username, submittedAt: new Date().toISOString()
          });
        } else {
          const folderPath = path.join(rootDirectory, 'fichiers', meta.category);
          await fs.mkdir(folderPath, { recursive: true });
          if (r2Client) await putR2File(partPath, r2KeyFromHref(href), contentTypes[meta.extension]);
          else { await fs.copyFile(partPath, path.join(folderPath, meta.file), constants.COPYFILE_EXCL); moved.push(path.join(folderPath, meta.file)); }
        }
        created.push({ ...summary, sha256: info.sha256, resource });
      } catch (error) {
        skipped.push({ name: base, reason: error.code === 'EEXIST' ? 'Un fichier portant ce nom existe déjà.' : error.message });
      } finally {
        await fs.rm(partPath, { force: true });
      }
    }
    if (!dry && created.length) {
      if (actor.role === 'programme') {
        await writeJsonAtomic(pendingPath, pendingStore);
      } else {
        try {
          const now = new Date().toISOString();
          await writeCatalogue([...catalogue, ...created.map((item) => ({ ...item.resource, addedAt: now }))]);
        } catch (error) {
          for (const file of moved) await fs.rm(file, { force: true });
          throw error;
        }
      }
      await logActivity(actor, 'zip_imported', { created: created.length, skipped: skipped.length, review: actor.role === 'programme' });
    }
    sendJson(response, 200, {
      dry, review: actor.role === 'programme',
      created: created.map(({ resource, sha256, ...rest }) => rest), skipped
    });
  } catch (error) {
    for (const file of moved) await fs.rm(file, { force: true });
    sendJson(response, error.statusCode || 500, { error: error.message });
  } finally {
    await fs.rm(zipPath, { force: true });
  }
}

function requireAdmin(request, response) {
  const admin = getSessionAdmin(request);
  if (!admin) sendJson(response, 401, { error: 'Connexion administrateur requise.' });
  return admin;
}

async function handleTrack(request, response) {
  if (!sameOrigin(request)) {
    sendJson(response, 403, { error: 'Origine refusée.' });
    request.resume();
    return;
  }
  try {
    const body = await readJsonBody(request, 1024);
    const href = String(body.href || '');
    const catalogue = await readCatalogue();
    if (!catalogue.some((resource) => resource.href === href)) {
      sendJson(response, 404, { error: 'Ressource inconnue.' });
      return;
    }
    const entry = statsStore.resources[href] || { opens: 0, downloads: 0, lastAt: null };
    if (body.kind === 'download') entry.downloads += 1; else entry.opens += 1;
    entry.lastAt = new Date().toISOString();
    statsStore.resources[href] = entry;
    await writeJsonAtomic(statsPath, statsStore);
    sendJson(response, 200, { recorded: true });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

function managedPath(resource) {
  let decodedHref;
  try {
    decodedHref = decodeURIComponent(resource.href);
  } catch {
    return null;
  }
  const expectedFolder = path.resolve(rootDirectory, 'fichiers', resource.category);
  const targetPath = path.resolve(rootDirectory, decodedHref);
  if (!uploadFolders.has(resource.category) || !decodedHref.startsWith(`fichiers/${resource.category}/`)
    || path.dirname(targetPath) !== expectedFolder || path.basename(targetPath) !== resource.file) return null;
  return targetPath;
}

async function updateResource(request, response, requestUrl, actor) {
  try {
    const body = await readJsonBody(request, 16 * 1024);
    const href = requestUrl.searchParams.get('href') || '';
    const catalogue = await readCatalogue();
    const resource = catalogue.find((item) => item.href === href);
    if (!resource) {
      sendJson(response, 404, { error: 'Cette ressource n’existe plus dans le catalogue.' });
      return;
    }
    if (actor.role === 'programme' && actor.programme !== resource.programme) {
      sendJson(response, 403, { error: 'Votre compte ne peut modifier que les ressources de son parcours.' });
      return;
    }
    const title = String(body.title ?? resource.title).trim();
    const moduleName = String(body.module ?? resource.module ?? '').trim();
    const type = String(body.type ?? resource.type);
    const semester = String(body.semester ?? resource.semester);
    const description = String(body.description ?? resource.description ?? '').trim();
    const programme = actor.role === 'principal' ? String(body.programme ?? resource.programme) : resource.programme;
    if (!title || title.length > 100 || !moduleName || moduleName.length > 100 || description.length > 240
      || !resourceTypes.has(type) || !semesters.has(semester) || !programmes.has(programme)) {
      sendJson(response, 400, { error: 'Titre, module, type, semestre ou parcours invalide.' });
      return;
    }
    const before = { title: resource.title, module: resource.module || '', type: resource.type, semester: resource.semester, programme: resource.programme };
    Object.assign(resource, { title, module: moduleName, type, semester, description, programme, updatedAt: new Date().toISOString() });
    await writeCatalogue(catalogue);
    await logActivity(actor, 'resource_updated', { title, module: moduleName, programme, href, before });
    sendJson(response, 200, { resource });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

async function replaceResourceFile(request, response, requestUrl, actor) {
  const href = requestUrl.searchParams.get('href') || '';
  try {
    const catalogue = await readCatalogue();
    const resource = catalogue.find((item) => item.href === href);
    if (!resource) {
      sendJson(response, 404, { error: 'Cette ressource n’existe plus dans le catalogue.' });
      request.resume();
      return;
    }
    if (actor.role === 'programme' && actor.programme !== resource.programme) {
      sendJson(response, 403, { error: 'Votre compte ne peut modifier que les ressources de son parcours.' });
      request.resume();
      return;
    }
    const targetPath = managedPath(resource);
    const uploadedName = normalizeFilename(requestUrl.searchParams.get('filename'));
    if (!targetPath || path.extname(uploadedName).toLowerCase() !== path.extname(resource.file).toLowerCase()) {
      sendJson(response, 400, { error: 'Le nouveau fichier doit avoir le même format que l’ancien.' });
      request.resume();
      return;
    }
    const temporaryPath = path.join(temporaryDirectory, `${randomUUID()}.upload`);
    let bytesReceived = 0;
    const sizeGuard = new Transform({
      transform(chunk, encoding, callback) {
        bytesReceived += chunk.length;
        callback(bytesReceived > maximumFileSize ? Object.assign(new Error('Le fichier dépasse la limite de 1 Go.'), { statusCode: 413 }) : null, chunk);
      }
    });
    try {
      await pipeline(request, sizeGuard, createWriteStream(temporaryPath, { flags: 'wx' }));
      if (bytesReceived === 0) throw Object.assign(new Error('Le fichier est vide.'), { statusCode: 400 });
      if (r2Client) await putR2File(temporaryPath, r2KeyFromHref(resource.href), contentTypes[path.extname(resource.file).toLowerCase()]);
      else await fs.rename(temporaryPath, targetPath);
    } catch (error) {
      await fs.rm(temporaryPath, { force: true });
      throw error;
    }
    resource.updatedAt = new Date().toISOString();
    await writeCatalogue(catalogue);
    await logActivity(actor, 'resource_file_replaced', { title: resource.title, module: resource.module || '', programme: resource.programme, href });
    sendJson(response, 200, { resource });
  } catch (error) {
    sendJson(response, error.statusCode || 500, { error: error.message });
  }
}

function canManageAnnouncement(admin, item) {
  return admin.role === 'principal' || item.authorId === admin.id || (item.programme && item.programme === admin.programme);
}

async function handleAnnouncements(request, response, requestUrl) {
  const admin = requireAdmin(request, response);
  if (!admin) { request.resume(); return; }
  if (request.method === 'GET') {
    sendJson(response, 200, { items: announcementStore.items.filter((item) => canManageAnnouncement(admin, item)) });
    return;
  }
  if (!sameOrigin(request)) {
    sendJson(response, 403, { error: 'Origine refusée.' });
    request.resume();
    return;
  }
  try {
    if (request.method === 'POST') {
      const body = await readJsonBody(request, 8 * 1024);
      const texts = Object.fromEntries(['fr', 'en', 'ar'].map((language) => [language, String(body[language] || '').trim()]));
      const requestedProgramme = String(body.programme || '');
      const level = body.level === 'important' ? 'important' : 'info';
      const expiresAt = body.expiresAt ? String(body.expiresAt) : null;
      if (!Object.values(texts).some(Boolean) || Object.values(texts).some((text) => text.length > 300)) {
        sendJson(response, 400, { error: 'Écrivez au moins un message (300 caractères maximum par langue).' });
        return;
      }
      if (requestedProgramme && !programmes.has(requestedProgramme)) {
        sendJson(response, 400, { error: 'Parcours invalide.' });
        return;
      }
      if (expiresAt && (!/^\d{4}-\d{2}-\d{2}$/.test(expiresAt) || Number.isNaN(Date.parse(expiresAt)))) {
        sendJson(response, 400, { error: 'Date d’expiration invalide.' });
        return;
      }
      const programme = admin.role === 'principal' ? (requestedProgramme || null) : admin.programme;
      const item = { id: randomUUID(), ...texts, programme, level, expiresAt, createdAt: new Date().toISOString(), authorId: admin.id, authorName: admin.profile?.fullName || admin.username };
      announcementStore.items.unshift(item);
      announcementStore.items.length = Math.min(announcementStore.items.length, 50);
      await writeJsonAtomic(announcementsPath, announcementStore);
      await writePublicAnnouncements();
      await logActivity(admin, 'announcement_created', { title: texts.fr || texts.en || texts.ar, programme });
      sendJson(response, 201, { item });
      return;
    }
    if (request.method === 'DELETE') {
      const id = requestUrl.searchParams.get('id') || '';
      const item = announcementStore.items.find((entry) => entry.id === id);
      if (!item || !canManageAnnouncement(admin, item)) {
        sendJson(response, item ? 403 : 404, { error: item ? 'Action non autorisée.' : 'Annonce introuvable.' });
        return;
      }
      announcementStore.items = announcementStore.items.filter((entry) => entry.id !== id);
      await writeJsonAtomic(announcementsPath, announcementStore);
      await writePublicAnnouncements();
      await logActivity(admin, 'announcement_deleted', { title: item.fr || item.en || item.ar, programme: item.programme });
      sendJson(response, 200, { deleted: id });
      return;
    }
    sendJson(response, 405, { error: 'Méthode non autorisée.' });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

async function handleBackup(request, response) {
  const principal = requirePrincipal(request, response);
  if (!principal) { request.resume(); return; }
  if (request.method === 'GET') {
    const backup = await buildBackup();
    const name = `sauvegarde-relizane-${new Date().toISOString().slice(0, 10)}.json`;
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${name}"` });
    response.end(JSON.stringify(backup, null, 2));
    await logActivity(principal, 'backup_downloaded');
    return;
  }
  if (!sameOrigin(request)) {
    sendJson(response, 403, { error: 'Origine refusée.' });
    request.resume();
    return;
  }
  try {
    const backup = await readJsonBody(request, maximumBackupBytes);
    const validAdmins = Array.isArray(backup?.admins?.admins) && backup.admins.admins.some((admin) => admin.role === 'principal' && admin.passwordHash && admin.passwordSalt);
    const validCatalogue = Array.isArray(backup?.catalogue) && backup.catalogue.every((item) => item && typeof item.href === 'string' && item.href.startsWith('fichiers/') && typeof item.title === 'string');
    if (backup?.version !== 1 || !validAdmins || !validCatalogue) {
      sendJson(response, 400, { error: 'Ce fichier n’est pas une sauvegarde valide.' });
      return;
    }
    adminStore = backup.admins;
    activityStore = Array.isArray(backup.activity?.entries) ? backup.activity : { entries: [] };
    visitorStore = backup.visitors && backup.visitors.days ? backup.visitors : { days: {}, visitorIds: [] };
    if (!Array.isArray(visitorStore.visitorIds)) visitorStore.visitorIds = [];
    statsStore = backup.stats && backup.stats.resources ? backup.stats : { resources: {} };
    announcementStore = Array.isArray(backup.announcements?.items) ? backup.announcements : { items: [] };
    requestStore = Array.isArray(backup.requests?.items) ? backup.requests : { items: [] };
    examStore = Array.isArray(backup.exams?.items) ? backup.exams : { items: [] };
    messageStore = Array.isArray(backup.messages?.items) ? backup.messages : { items: [] };
    await writeJsonAtomic(examsPath, examStore);
    await writeJsonAtomic(messagesPath, messageStore);
    await writePublicExams();
    pendingStore = { items: (Array.isArray(backup.pending?.items) ? backup.pending.items : []).filter((item) => item.status === 'rejected') };
    await writeJsonAtomic(requestsPath, requestStore);
    await writeJsonAtomic(pendingPath, pendingStore);
    await writeJsonAtomic(adminsPath, adminStore);
    await writeJsonAtomic(activityPath, activityStore);
    await writeJsonAtomic(visitorsPath, visitorStore);
    await writeJsonAtomic(statsPath, statsStore);
    await writeJsonAtomic(announcementsPath, announcementStore);
    await writePublicAnnouncements();
    await writeCatalogue(backup.catalogue);
    sessions.clear();
    accountFailures.clear();
    const restoredPrincipal = adminStore.admins.find((admin) => admin.role === 'principal');
    if (restoredPrincipal) await logActivity(restoredPrincipal, 'backup_restored', { resources: backup.catalogue.length, admins: adminStore.admins.length });
    sendJson(response, 200, { restored: true, resources: backup.catalogue.length, admins: adminStore.admins.length });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

async function serveStatic(request, response, pathname) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    response.writeHead(400).end('Chemin invalide');
    return;
  }

  const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  const normalizedRelativePath = relativePath.replaceAll('\\', '/');
  if (normalizedRelativePath === 'admin-server.js' || normalizedRelativePath === 'README.md' || normalizedRelativePath === '.gitignore' || normalizedRelativePath.startsWith('.git/') || normalizedRelativePath.startsWith('data/')) {
    response.writeHead(404).end('Fichier introuvable');
    return;
  }
  if (normalizedRelativePath.startsWith('fichiers/') && r2Client) {
    const key = r2KeyFromHref(normalizedRelativePath);
    if (!key) { response.writeHead(404).end('Fichier introuvable'); return; }
    try {
      const meta = await r2Client.send(new HeadObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key }));
      const size = Number(meta.ContentLength || 0);
      let start = 0, end = Math.max(0, size - 1), status = 200;
      const headers = { 'Content-Type': meta.ContentType || contentTypes[path.extname(key).toLowerCase()] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes', 'Content-Length': size };
      const range = /^bytes=(\\d*)-(\\d*)$/.exec(request.headers.range || '');
      if (range && (range[1] || range[2]) && size > 0) {
        if (range[1] === '') start = Math.max(0, size - Number(range[2]));
        else { start = Number(range[1]); if (range[2] !== '') end = Math.min(Number(range[2]), size - 1); }
        if (start > end || start >= size) { response.writeHead(416, { 'Content-Range': `bytes */${size}` }).end(); return; }
        status = 206; headers['Content-Range'] = `bytes ${start}-${end}/${size}`; headers['Content-Length'] = end - start + 1;
      }
      response.writeHead(status, headers);
      if (request.method === 'HEAD' || size === 0) { response.end(); return; }
      const object = await r2Client.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key, ...(status === 206 ? { Range: `bytes=${start}-${end}` } : {}) }));
      object.Body.pipe(response);
    } catch { if (!response.headersSent) response.writeHead(404).end('Fichier introuvable'); else response.destroy(); }
    return;
  }

  const filePath = path.resolve(rootDirectory, relativePath);
  if (filePath !== rootDirectory && !filePath.startsWith(`${rootDirectory}${path.sep}`)) {
    response.writeHead(403).end('Accès refusé');
    return;
  }

  try {
    const stats = await fs.stat(filePath);
    const resolvedPath = stats.isDirectory() ? path.join(filePath, 'index.html') : filePath;
    const contentType = contentTypes[path.extname(resolvedPath).toLowerCase()] || 'application/octet-stream';
    const headers = { 'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff' };
    if (['.html', '.js', '.css'].includes(path.extname(resolvedPath).toLowerCase())) {
      headers['Cache-Control'] = 'no-cache';
    }
    if (['admin.html', 'profile.html', 'assets/js/admin.js', 'assets/js/admin-dashboard.js', 'assets/js/admin-panel.js', 'admin-login.html', 'assets/js/login.js'].includes(relativePath)) {
      headers['Cache-Control'] = 'no-store';
    }
    const size = (await fs.stat(resolvedPath)).size;
    headers['Accept-Ranges'] = 'bytes';
    let start = 0;
    let end = size - 1;
    let status = 200;
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range || '');
    if (range && (range[1] || range[2]) && size > 0) {
      if (range[1] === '') {
        start = Math.max(0, size - Number(range[2]));
      } else {
        start = Number(range[1]);
        if (range[2] !== '') end = Math.min(Number(range[2]), size - 1);
      }
      if (start > end || start >= size) {
        response.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
        return;
      }
      status = 206;
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    }
    headers['Content-Length'] = size === 0 ? 0 : end - start + 1;
    response.writeHead(status, headers);
    if (request.method === 'HEAD' || size === 0) {
      response.end();
      return;
    }
    createReadStream(resolvedPath, { start, end }).pipe(response);
  } catch {
    response.writeHead(404).end('Fichier introuvable');
  }
}

const server = http.createServer((request, response) => {
  const requestUrl = new URL(request.url, `http://${host}:${port}`);

  if (requestUrl.pathname === '/api/login' && request.method === 'POST') {
    handleLogin(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/session' && request.method === 'GET') {
    const admin = getSessionAdmin(request);
    sendJson(response, 200, { authenticated: Boolean(admin), admin: admin ? publicAdmin(admin, admin.role === 'principal') : null });
    return;
  }

  if (requestUrl.pathname === '/api/visit' && request.method === 'POST') {
    handleVisitorCount(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/track' && request.method === 'POST') {
    handleTrack(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/ai/chat') {
    handleAiChat(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/public/catalogue' && request.method === 'GET') {
    readCatalogue().then((items) => sendJson(response, 200, items))
      .catch(() => sendJson(response, 500, { error: 'Impossible de charger les ressources.' }));
    return;
  }
  if (requestUrl.pathname === '/api/public/announcements' && request.method === 'GET') {
    const today = new Date().toISOString().slice(0, 10);
    const items = (announcementStore?.items || []).filter((item) => !item.expiresAt || item.expiresAt >= today)
      .map(({ id, fr, en, ar, programme, level, expiresAt, createdAt }) => ({ id, fr, en, ar, programme, level, expiresAt, createdAt }));
    sendJson(response, 200, items);
    return;
  }
  if (requestUrl.pathname === '/api/public/exams' && request.method === 'GET') {
    const limit = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const items = (examStore?.items || []).filter((item) => item.date >= limit)
      .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')))
      .map(({ programme, module, kind, date, time, room, note }) => ({ programme, module, kind, date, time, room, note }));
    sendJson(response, 200, items);
    return;
  }
  if (requestUrl.pathname === '/api/requests' && request.method === 'POST') {
    handlePublicRequest(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/logout' && request.method === 'POST') {
    if (!sameOrigin(request)) {
      sendJson(response, 403, { error: 'Origine de déconnexion refusée.' });
      return;
    }
    const token = getSession(request);
    if (token) {
      sessions.delete(token);
    }
    response.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Set-Cookie': `${sessionCookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`
    });
    response.end(JSON.stringify({ authenticated: false }));
    return;
  }

  if (requestUrl.pathname === '/api/public/quizzes' || requestUrl.pathname.startsWith('/api/public/quizzes/')) {
    handleQuizApi(request,response,requestUrl).catch(error=>{if(!response.headersSent)sendJson(response,500,{error:'Impossible de charger cette évaluation.'});});
    return;
  }

  if (!protectAdminRoute(request, response, requestUrl.pathname)) {
    return;
  }

  if (requestUrl.pathname.startsWith('/api/') && requestUrl.pathname !== '/api/profile') {
    const pendingAdmin = getSessionAdmin(request);
    if (pendingAdmin?.mustChangePassword) {
      sendJson(response, 403, { error: 'Changez votre mot de passe avant de continuer.', mustChangePassword: true });
      request.resume();
      return;
    }
  }

  if (requestUrl.pathname === '/api/quizzes' || requestUrl.pathname.startsWith('/api/quizzes/')) {
    handleQuizApi(request,response,requestUrl).catch(error=>{if(!response.headersSent)sendJson(response,500,{error:'Impossible de traiter cette opération.'});});
    return;
  }

  if (requestUrl.pathname === '/api/pending' || requestUrl.pathname.startsWith('/api/pending/')) {
    handlePending(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/exams') {
    handleExams(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/messages' || requestUrl.pathname.startsWith('/api/messages/')) {
    handleMessages(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/backups' || requestUrl.pathname.startsWith('/api/backups/')) {
    handleBackups(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/import') {
    const operation = uploadQueue.then(() => handleImport(request, response, requestUrl));
    uploadQueue = operation.catch(() => {});
    operation.catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/requests' || requestUrl.pathname.startsWith('/api/requests/')) {
    handleRequests(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/announcements') {
    handleAnnouncements(request, response, requestUrl);
    return;
  }

  if (requestUrl.pathname === '/api/backup' || requestUrl.pathname === '/api/backup/restore') {
    handleBackup(request, response);
    return;
  }

  if ((requestUrl.pathname === '/api/resources' && request.method === 'PATCH') || (requestUrl.pathname === '/api/resources/replace' && request.method === 'POST')) {
    if (!sameOrigin(request)) {
      sendJson(response, 403, { error: 'Origine refusée.' });
      request.resume();
      return;
    }
    const actor = requireAdmin(request, response);
    if (!actor) { request.resume(); return; }
    const task = requestUrl.pathname === '/api/resources' ? updateResource : replaceResourceFile;
    const operation = uploadQueue.then(() => task(request, response, requestUrl, actor));
    uploadQueue = operation.catch(() => {});
    operation.catch((error) => sendJson(response, 500, { error: error.message }));
    return;
  }

  if (requestUrl.pathname === '/api/admins' || requestUrl.pathname.startsWith('/api/admins/')) {
    handleAdminManagement(request, response, requestUrl);
    return;
  }

  if (requestUrl.pathname === '/api/profile') {
    handleProfile(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/overview' && request.method === 'GET') {
    const principal = requirePrincipal(request, response);
    if (!principal) return;
    readCatalogue().then((catalogue) => {
      const hours = new Array(24).fill(0);
      Object.values(visitorStore.days || {}).forEach((day) => { (day.hours || []).forEach((count, hour) => { hours[hour] += count || 0; }); });
      const byProgramme = {};
      for (const code of programmes) byProgramme[code] = { resources: 0, opens: 0, downloads: 0 };
      const unopened = [];
      for (const resource of catalogue) {
        const stat = statsStore.resources[resource.href] || { opens: 0, downloads: 0 };
        const row = byProgramme[resource.programme];
        if (row) { row.resources += 1; row.opens += stat.opens || 0; row.downloads += stat.downloads || 0; }
        if (!(stat.opens || 0) && !(stat.downloads || 0)) unopened.push({ title: resource.title, module: resource.module || '', programme: resource.programme, addedAt: resource.addedAt || null });
      }
      unopened.sort((a, b) => String(a.addedAt || '').localeCompare(String(b.addedAt || '')));
      sendJson(response, 200, {
        visitors: { ...getVisitorSummary(), hours },
        admins: adminStore.admins.map((admin) => publicAdmin(admin, true)),
        pendingCount: pendingStore.items.filter((item) => item.status === 'pending').length,
        openRequests: requestStore.items.filter((item) => item.status === 'open').length,
        byProgramme, unopened: unopened.slice(0, 20), unopenedTotal: unopened.length,
        programmeNames
      });
    }).catch((error) => sendJson(response, 500, { error: error.message }));
    return;
  }

  if (requestUrl.pathname === '/api/activity' && request.method === 'GET') {
    if (!requirePrincipal(request, response)) return;
    sendJson(response, 200, { entries: activityStore.entries.slice(0, 500) });
    return;
  }

  if (requestUrl.pathname === '/api/catalogue' && request.method === 'GET') {
    const admin = getSessionAdmin(request);
    if (!admin) {
      sendJson(response, 401, { error: 'Connexion administrateur requise.' });
      return;
    }
    readCatalogue().then((catalogue) => {
      const visible = admin.role === 'principal' ? catalogue : catalogue.filter((resource) => resource.programme === admin.programme);
      sendJson(response, 200, visible.map((resource) => ({ ...resource, opens: statsStore.resources[resource.href]?.opens || 0, downloads: statsStore.resources[resource.href]?.downloads || 0 })));
    }).catch((error) => {
      sendJson(response, 500, { error: error.message });
    });
    return;
  }

  if (requestUrl.pathname === '/api/resources' && request.method === 'POST') {
    const origin = request.headers.origin;
    if (origin && !sameOrigin(request)) {
      sendJson(response, 403, { error: 'Les ajouts sont autorisés uniquement depuis cet outil local.' });
      request.resume();
      return;
    }

    const actor = getSessionAdmin(request);
    if (!actor) {
      sendJson(response, 401, { error: 'Connexion administrateur requise.' });
      request.resume();
      return;
    }
    const operation = uploadQueue.then(() => saveResource(request, response, requestUrl, actor));
    uploadQueue = operation.catch(() => {});
    operation.catch((error) => sendJson(response, 500, { error: error.message }));
    return;
  }

  if (requestUrl.pathname === '/api/resources' && request.method === 'DELETE') {
    const origin = request.headers.origin;
    if (origin && !sameOrigin(request)) {
      sendJson(response, 403, { error: 'Les suppressions sont autorisées uniquement depuis cet outil local.' });
      return;
    }

    const actor = getSessionAdmin(request);
    if (!actor) {
      sendJson(response, 401, { error: 'Connexion administrateur requise.' });
      return;
    }
    const operation = uploadQueue.then(() => deleteResource(response, requestUrl, actor));
    uploadQueue = operation.catch(() => {});
    operation.catch((error) => sendJson(response, 500, { error: error.message }));
    return;
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end('Méthode non autorisée');
    return;
  }
  serveStatic(request, response, requestUrl.pathname);
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Le port ${port} est déjà utilisé : une ancienne copie du serveur tourne encore.`);
    console.error('Fermez-la (Ctrl+C dans son terminal) ou exécutez dans PowerShell :');
    console.error(`  Get-NetTCPConnection -LocalPort ${port} | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }`);
    console.error('Ou lancez celui-ci sur un autre port :  $env:PORT=4174; node admin-server.js');
  } else {
    console.error('Erreur du serveur :', error.message);
  }
  process.exit(1);
});

initializeDatabase().then(() => initializePrivateStores()).then(async () => {
  await migrateLocalResourcesToR2();
  await ensureDailyBackup();
  setInterval(ensureDailyBackup, 60 * 60 * 1000).unref();
  server.listen(port, host, () => {
    console.log(`Serveur prêt sur ${host}:${port} (${process.env.NODE_ENV || 'development'}).`);
    console.log(`Administration : /admin-login.html; comptes chargés : ${adminStore.admins.length}; parcours : ${programmes.size}.`);
  });
}).catch(async (error) => {
  if (databasePool) await databasePool.end().catch(() => {});
  console.error('Impossible d’initialiser les fichiers privés d’administration:', error.message);
  process.exitCode = 1;
});
)];
  if (!patterns.some(pattern=>pattern.test(p))) return null;
  url.hash=''; return url.toString();
}

async function handleDriveResource(request,response,actor) {
  if(actor.role!=='principal'){sendJson(response,403,{error:'Seul l’administrateur principal peut publier un lien Google Drive.'});request.resume();return;}
  try {
    const body=await readJsonBody(request,12*1024);
    const title=String(body.title||'').trim(), moduleName=String(body.module||'').trim();
    const category=String(body.category||''), type=String(body.type||''), programme=String(body.programme||''), semester=String(body.semester||'');
    const description=String(body.description||'').trim().slice(0,240), driveUrl=normalizeGoogleDriveUrl(body.driveUrl);
    if(!title||title.length>100||!moduleName||moduleName.length>100||!driveUrl||!uploadFolders.has(category)||!resourceTypes.has(type)||!programmes.has(programme)||!semesters.has(semester)){sendJson(response,400,{error:'Vérifiez le titre, le module, le parcours, le semestre, le type et le lien Google Drive.'});return;}
    const catalogue=await readCatalogue();
    if(catalogue.some(item=>item.driveUrl===driveUrl||item.href===driveUrl)){sendJson(response,409,{error:'Ce lien Google Drive existe déjà dans le catalogue.'});return;}
    const resource={title,module:moduleName,category,type,programme,semester,description,file:'Google Drive',href:driveUrl,driveUrl,addedAt:new Date().toISOString()};
    await writeCatalogue([...catalogue,resource]);
    await logActivity(actor,'drive_resource_created',{title,module:moduleName,programme,href:driveUrl});
    sendJson(response,201,{resource});
  } catch(error){sendJson(response,error.statusCode||400,{error:error.message||'Impossible d’enregistrer ce lien.'});}
}
async function deleteResource(response, requestUrl, actor) {
  const href = requestUrl.searchParams.get('href') || '';
  const catalogue = await readCatalogue();
  const resourceIndex = catalogue.findIndex((resource) => resource.href === href);
  if (resourceIndex < 0) {
    sendJson(response, 404, { error: 'Cette ressource n’existe plus dans le catalogue.' });
    return;
  }

  const resource = catalogue[resourceIndex];
  if (actor.role === 'programme' && actor.programme !== resource.programme) {
    sendJson(response, 403, { error: 'Votre compte ne peut supprimer que les ressources de son parcours.' });
    return;
  }
  let decodedHref;
  try {
    decodedHref = decodeURIComponent(resource.href);
  } catch {
    sendJson(response, 400, { error: 'Le chemin du fichier est invalide.' });
    return;
  }

  const expectedFolder = path.resolve(rootDirectory, 'fichiers', resource.category);
  const targetPath = path.resolve(rootDirectory, decodedHref);
  if (!uploadFolders.has(resource.category)
    || !decodedHref.startsWith(`fichiers/${resource.category}/`)
    || path.dirname(targetPath) !== expectedFolder
    || path.basename(targetPath) !== resource.file) {
    sendJson(response, 400, { error: 'La ressource ne pointe pas vers un fichier géré par le site.' });
    return;
  }

  const archivedPath = `${targetPath}.${randomUUID()}.deleting`;
  let fileArchived = false;
  const objectKey = r2KeyFromHref(resource.href);
  try {
    if (!r2Client) { try { await fs.rename(targetPath, archivedPath); fileArchived = true; } catch (error) { if (error.code !== 'ENOENT') throw error; } }
    const updatedCatalogue = catalogue.filter((_, index) => index !== resourceIndex);
    try { await writeCatalogue(updatedCatalogue); }
    catch (error) { if (!r2Client && fileArchived) await fs.rename(archivedPath, targetPath); throw error; }
    if (r2Client) await deleteR2Object(objectKey);
    if (fileArchived) await fs.rm(archivedPath, { force: true });
    await logActivity(actor, 'resource_deleted', { title: resource.title, module: resource.module || '', category: resource.category, type: resource.type || '', programme: resource.programme, semester: resource.semester || '', href: resource.href });
    sendJson(response, 200, { deleted: resource });
  } catch (error) {
    sendJson(response, 500, { error: error.message });
  }
}

function publicPending(item) {
  const { storedAs, ...rest } = item;
  return rest;
}

function pendingVisibleTo(admin, item) {
  return admin.role === 'principal' || item.submittedBy === admin.id;
}

async function handlePending(request, response, requestUrl) {
  const admin = getSessionAdmin(request);
  if (!admin) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  const pathname = requestUrl.pathname;

  if (pathname === '/api/pending' && request.method === 'GET') {
    sendJson(response, 200, { items: pendingStore.items.filter((item) => pendingVisibleTo(admin, item)).map(publicPending) });
    return;
  }
  const match = pathname.match(/^\/api\/pending\/([a-f0-9-]{36})(?:\/(approve|reject|file))?$/i);
  if (!match) { sendJson(response, 404, { error: 'Introuvable.' }); request.resume(); return; }
  const item = pendingStore.items.find((entry) => entry.id === match[1]);
  if (!item || !pendingVisibleTo(admin, item)) { sendJson(response, 404, { error: 'Soumission introuvable.' }); request.resume(); return; }
  const action = match[2];
  const storedPath = item.storedAs ? path.join(pendingDirectory, item.storedAs) : null;
  if (action === 'file' && request.method === 'GET') {
    try {
      const headers = { 'Content-Type': contentTypes[path.extname(item.file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(item.file)}` };
      if (r2Client && item.objectKey) {
        const object = await r2Client.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: item.objectKey }));
        if (object.ContentLength != null) headers['Content-Length'] = object.ContentLength;
        response.writeHead(200, headers); object.Body.pipe(response);
      } else {
        const stats = await fs.stat(storedPath); headers['Content-Length'] = stats.size;
        response.writeHead(200, headers); createReadStream(storedPath).pipe(response);
      }
    } catch { sendJson(response, 404, { error: 'Fichier introuvable.' }); }
    return;
  }

  if (request.method === 'GET') { sendJson(response, 200, { item: publicPending(item) }); return; }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }

  if (!action && request.method === 'DELETE') {
    if (item.status === 'pending' && admin.role !== 'principal' && item.submittedBy !== admin.id) { sendJson(response, 403, { error: 'Refusé.' }); return; }
    if (r2Client && item.objectKey) await deleteR2Object(item.objectKey);
    else if (storedPath) await fs.rm(storedPath, { force: true });
    pendingStore.items = pendingStore.items.filter((entry) => entry.id !== item.id);
    await writeJsonAtomic(pendingPath, pendingStore);
    await logActivity(admin, item.status === 'pending' ? 'submission_withdrawn' : 'submission_dismissed', { title: item.title, href: item.href });
    sendJson(response, 200, { removed: true });
    return;
  }

  if (admin.role !== 'principal' || request.method !== 'POST' || !['approve', 'reject'].includes(action)) {
    sendJson(response, 403, { error: 'Seul l’administrateur principal peut valider les ressources.' });
    request.resume();
    return;
  }
  if (item.status !== 'pending') { sendJson(response, 409, { error: 'Cette soumission a déjà été traitée.' }); request.resume(); return; }

  if (action === 'reject') {
    let reason = '';
    try { reason = String((await readJsonBody(request, 2048)).reason || '').trim().slice(0, 200); } catch { reason = ''; }
    if (r2Client && item.objectKey) await deleteR2Object(item.objectKey);
    else if (storedPath) await fs.rm(storedPath, { force: true });
    Object.assign(item, { status: 'rejected', reason, reviewedAt: new Date().toISOString(), reviewedBy: admin.id });
    await writeJsonAtomic(pendingPath, pendingStore);
    await logActivity(admin, 'submission_rejected', { title: item.title, module: item.module, programme: item.programme, href: item.href, submittedBy: item.submittedByName });
    sendJson(response, 200, { item: publicPending(item) });
    return;
  }

  request.resume();
  const operation = uploadQueue.then(async () => {
    const catalogue = await readCatalogue();
    if (catalogue.some((resource) => resource.href === item.href)) {
      sendJson(response, 409, { error: 'Un fichier portant ce nom existe déjà dans le catalogue.' });
      return;
    }
    const folderPath = path.join(rootDirectory, 'fichiers', item.category);
    const targetPath = path.join(folderPath, item.file);
    await fs.mkdir(folderPath, { recursive: true });
    const destinationKey = r2KeyFromHref(item.href);
    if (r2Client) await copyR2Object(item.objectKey, destinationKey);
    else await fs.copyFile(storedPath, targetPath, constants.COPYFILE_EXCL);
    const resource = {
      title: item.title, module: item.module, category: item.category, type: item.type, programme: item.programme,
      semester: item.semester, description: item.description, file: item.file, href: item.href, sha256: item.sha256, addedAt: new Date().toISOString()
    };
    try { await writeCatalogue([...catalogue, resource]); }
    catch (error) { if (r2Client) await deleteR2Object(destinationKey); else await fs.rm(targetPath, { force: true }); throw error; }
    if (r2Client) await deleteR2Object(item.objectKey);
    else if (storedPath) await fs.rm(storedPath, { force: true });
    pendingStore.items = pendingStore.items.filter((entry) => entry.id !== item.id);
    await writeJsonAtomic(pendingPath, pendingStore);
    await logActivity(admin, 'submission_approved', { title: item.title, module: item.module, programme: item.programme, href: item.href, submittedBy: item.submittedByName });
    sendJson(response, 200, { resource });
  });
  uploadQueue = operation.catch(() => {});
  operation.catch((error) => sendJson(response, error.code === 'EEXIST' ? 409 : 500, { error: error.code === 'EEXIST' ? 'Un fichier portant ce nom existe déjà.' : error.message }));
}


const quizGenerationAttempts = new Map();

function quizRateLimited(request) {
  const key = request.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (quizGenerationAttempts.get(key) || []).filter((time) => now - time < 60 * 60 * 1000);
  if (recent.length >= 3) { quizGenerationAttempts.set(key, recent); return true; }
  recent.push(now); quizGenerationAttempts.set(key, recent); return false;
}

function extractPdfText(buffer) {
  const chunks = [];
  const source = buffer.toString('latin1');
  const streamPattern = /<<(.*?)>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match;
  while ((match = streamPattern.exec(source)) && chunks.join('').length < 60000) {
    let raw = Buffer.from(match[2], 'latin1');
    if (/\/FlateDecode/.test(match[1])) {
      try { raw = zlib.inflateSync(raw); } catch { try { raw = zlib.inflateRawSync(raw); } catch { continue; } }
    }
    const content = raw.toString('latin1');
    const tokens = /\(((?:\\.|[^\\)])*)\)\s*Tj|\[((?:.|\n)*?)\]\s*TJ/g;
    let token;
    while ((token = tokens.exec(content))) {
      const value = token[1] !== undefined ? token[1] : (token[2].match(/\(((?:\\.|[^\\])*)\)/g) || []).join(' ');
      chunks.push(value.replace(/\\([()\\])/g, '$1').replace(/\\n/g, ' ').replace(/\\[rbtf]/g, ' '), ' ');
    }
  }
  return chunks.join('').replace(/[^\x20-\x7E\u0600-\u06FF\u00C0-\u024F\s]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 14000);
}

async function getQuizSourceContext(programme, semester, moduleName) {
  const catalogue = await readCatalogue();
  const matched = catalogue.filter((item) => item.programme === programme && item.semester === semester &&
    String(item.module || '').toLocaleLowerCase().includes(moduleName.toLocaleLowerCase()) &&
    ['cours','td','tp'].includes(String(item.type || '').toLowerCase())).slice(0, 4);
  const excerpts = [];
  let readableCount = 0;
  for (const item of matched) {
    let excerpt = [item.title, item.module, item.description].filter(Boolean).join(' — ');
    const key = r2KeyFromHref(item.href);
    if (key && r2Client && /\\.pdf$/i.test(item.file || '')) {
      try {
        const object = await r2Client.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key }));
        const bytes = Buffer.from(await object.Body.transformToByteArray());
        const extracted = extractPdfText(bytes);
        if (extracted.length > 100) readableCount += 1;
        excerpt += ' | Extrait du PDF: ' + extracted;
      } catch (error) { console.warn('Quiz PDF extraction skipped:', error.message); }
    }
    excerpts.push(excerpt.slice(0, 5000));
  }
  return { resources: matched.map(({title,module,type,description,href})=>({title,module,type,description,href})), excerpts: excerpts.join('\\n\\n').slice(0, 16000), readableCount, r2Available: Boolean(r2Client) };
}

async function handleQuizApi(request, response, requestUrl) {
  const admin = getSessionAdmin(request);
  const publicMatch = requestUrl.pathname === '/api/public/quizzes' || requestUrl.pathname.startsWith('/api/public/quizzes/');
  if (publicMatch && request.method === 'GET') {
    if (!databasePool) { sendJson(response, 503, { error: 'Base de données indisponible.' }); return; }
    const publicId = requestUrl.pathname.split('/').filter(Boolean)[3];
    if (publicId) {
      const result = await databasePool.query("SELECT id,programme,semester,module,title,language,payload FROM quiz_assessments WHERE id=$1 AND status='published'",[publicId]);
      if (!result.rowCount) { sendJson(response,404,{error:'Évaluation introuvable.'}); return; }
      const item=result.rows[0], payload=item.payload;
      const candidateId=String(requestUrl.searchParams.get('candidateId')||'');
      const validCandidate=/^[a-f0-9-]{36}$/i.test(candidateId);
      const attemptsResult=validCandidate?await databasePool.query("SELECT COUNT(*)::int AS count FROM quiz_attempts WHERE quiz_id=$1 AND answers->>'candidateId'=$2",[item.id,candidateId]):{rows:[{count:0}]};
      const questions=payload.questions.map(q=>{const opts=q.options.map((text,index)=>({text,index})).sort(()=>Math.random()-.5);return {id:q.id,prompt:q.prompt,options:opts.map(x=>x.text),optionKeys:opts.map(x=>x.index),difficulty:q.difficulty};}).sort(()=>Math.random()-.5);
      sendJson(response,200,{item:{id:item.id,programme:item.programme,semester:item.semester,module:item.module,title:item.title,language:item.language,description:payload.description,timeLimitMinutes:payload.timeLimitMinutes||30,maxAttempts:payload.maxAttempts||2,attemptsUsed:attemptsResult.rows[0].count,questions}});
      return;
    }
    const result = await databasePool.query("SELECT id,programme,semester,module,title,language,payload->>'description' AS description, jsonb_array_length(payload->'questions') AS question_count, COALESCE((payload->>'timeLimitMinutes')::int,30) AS time_limit_minutes, COALESCE((payload->>'maxAttempts')::int,2) AS max_attempts FROM quiz_assessments WHERE status='published' ORDER BY published_at DESC");
    sendJson(response, 200, { items: result.rows }); return;
  }
  if (publicMatch && request.method === 'POST') {
    if (!databasePool || !requestUrl.pathname.endsWith('/attempt')) { request.resume(); sendJson(response,404,{error:'Route introuvable.'}); return; }
    try {
      const quizId=requestUrl.pathname.split('/').filter(Boolean)[3];
      const body=await readJsonBody(request,12000);
      const found=await databasePool.query("SELECT payload FROM quiz_assessments WHERE id=$1 AND status='published'",[quizId]);
      if (!found.rowCount) { sendJson(response,404,{error:'Évaluation introuvable.'}); return; }
      const payload=found.rows[0].payload, questions=payload.questions;
      const candidateId=String(body.candidateId||'');
      if (!/^[a-f0-9-]{36}$/i.test(candidateId) || !Array.isArray(body.answers) || body.answers.length>questions.length) { sendJson(response,400,{error:'Réponses ou identifiant invalides.'}); return; }
      const maxAttempts=Math.max(1,Math.min(5,Number(payload.maxAttempts)||2));
      const attempts=await databasePool.query("SELECT COUNT(*)::int AS count FROM quiz_attempts WHERE quiz_id=$1 AND answers->>'candidateId'=$2",[quizId,candidateId]);
      if (attempts.rows[0].count>=maxAttempts) { sendJson(response,429,{error:'Nombre maximal de tentatives atteint.'}); return; }
      const elapsedSeconds=Number(body.elapsedSeconds), timeLimitSeconds=Math.max(5,Math.min(180,Number(payload.timeLimitMinutes)||30))*60;
      if (!Number.isFinite(elapsedSeconds)||elapsedSeconds<0||elapsedSeconds>timeLimitSeconds+5) { sendJson(response,400,{error:'Le temps imparti est dépassé.'}); return; }
      const submitted=new Map(body.answers.filter(a=>a&&typeof a.questionId==='string').map(a=>[a.questionId,Number(a.optionIndex)]));
      let score=0;
      const corrections=questions.map(q=>{const correct=submitted.get(q.id)===q.correctIndex;if(correct)score++;return {questionId:q.id,correctOption:q.options[q.correctIndex],correct,explanation:q.explanation||''};});
      await databasePool.query('INSERT INTO quiz_attempts(id,quiz_id,answers,score,total) VALUES($1,$2,$3::jsonb,$4,$5)',[randomUUID(),quizId,JSON.stringify({candidateId,answers:body.answers,elapsedSeconds}),score,questions.length]);
      sendJson(response,200,{score,total:questions.length,corrections});return;
    } catch(error) { sendJson(response,400,{error:'Impossible de corriger cette tentative.'});return; }
  }
  if (!admin) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  if (!databasePool) { sendJson(response, 503, { error: 'Stockage PostgreSQL indisponible.' }); request.resume(); return; }
  try {
    if (request.method === 'GET') {
      const result = await databasePool.query(
        'SELECT id,programme,semester,module,title,language,status,payload,created_at,published_at FROM quiz_assessments WHERE ($1=$2 OR programme=$3) ORDER BY created_at DESC LIMIT 50',
        [admin.role, 'principal', admin.programme || '']
      );
      sendJson(response, 200, { items: result.rows }); return;
    }
    if (request.method === 'POST' && requestUrl.pathname === '/api/quizzes/generate') {
      if (quizRateLimited(request)) { sendJson(response, 429, { error: 'Limite de génération atteinte : 3 générations par heure.' }); return; }
      const body = await readJsonBody(request, 8192);
      const programme = String(body.programme || '');
      const semester = String(body.semester || '');
      const moduleName = String(body.module || '').trim().slice(0,100);
      const count = Math.max(5, Math.min(20, Number(body.count) || 10));
      const timeLimitMinutes = Math.max(5, Math.min(180, Number(body.timeLimitMinutes) || 30));
      const maxAttempts = Math.max(1, Math.min(5, Number(body.maxAttempts) || 2));
      const kind = ['quiz','exam'].includes(body.kind) ? body.kind : 'quiz';
      if (!programmes.has(programme) || (admin.role === 'programme' && admin.programme !== programme) || !semesters.has(semester) || !moduleName) {
        sendJson(response, 400, { error: 'Parcours, semestre ou module invalide.' }); return;
      }
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) { sendJson(response, 503, { error: 'Gemini est indisponible.' }); return; }
      const context = await getQuizSourceContext(programme, semester, moduleName);
      const language = ['fr','ar','en'].includes(body.language) ? body.language : 'auto';
      const langInstruction = language === 'auto' ? 'Use the predominant language of the supplied course excerpts; if no excerpt exists, use French.' : ({fr:'French',ar:'Modern Standard Arabic',en:'English'})[language];
      const prompt = [
        'Create an original university-level assessment as strict JSON only.',
        'Return exactly: {"title":"...","description":"...","language":"fr|ar|en","questions":[{"prompt":"...","options":["A","B","C","D"],"correctIndex":0,"explanation":"...","difficulty":"easy|medium|hard"}]}',
        'Generate exactly '+count+' multiple-choice questions. Mix difficulty: roughly one third easy, one third medium, one third hard.',
        'Assessment strategy: time limit '+timeLimitMinutes+' minutes; maximum '+maxAttempts+' attempts per candidate browser profile; question and option order randomized.',
        'Language: '+langInstruction+'.',
        'Assessment type: '+(kind==='exam'?'practice exam':'quiz')+'.',
        'Academic scope: '+programme+', '+semester+', module '+moduleName+'.',
        'Use the provided resource excerpts as the primary source. You may supplement gaps with standard, well-established subject knowledge. Never invent claims about the University or its official examinations.',
        'Each question must have four distinct plausible options, exactly one correct answer, and a concise explanation. No markdown fences.',
        'SOURCE EXCERPTS:\\n'+(context.excerpts || 'No readable course file was found. Use standard subject knowledge and label the draft for careful teacher review.')
      ].join('\\n\\n');
      const model = /^[a-zA-Z0-9._-]{1,100}$/.test(process.env.GEMINI_MODEL || '') ? process.env.GEMINI_MODEL : 'gemini-3.5-flash-lite';
      const controller = new AbortController(); const timeout = setTimeout(()=>controller.abort(), 40000);
      let upstream;
      try {
        upstream = await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent', {
          method:'POST', headers:{'Content-Type':'application/json','x-goog-api-key':apiKey}, signal:controller.signal,
          body:JSON.stringify({contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{temperature:0.45,maxOutputTokens:6000,responseMimeType:'application/json'}})
        });
      } finally { clearTimeout(timeout); }
      if (!upstream.ok) { const e=await upstream.json().catch(()=>({})); console.error('Gemini quiz generation error',upstream.status,e.error?.status||''); sendJson(response, upstream.status===429?429:502,{error:upstream.status===429?'Quota Gemini atteinte temporairement.':'La génération Gemini a échoué.'}); return; }
      const raw = (await upstream.json()).candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('').trim() || '';
      let quiz;
      try { quiz=JSON.parse(raw.replace(/^\`\`\`(?:json)?\\s*/i,'').replace(/\`\`\`$/,'')); } catch { sendJson(response,502,{error:'Gemini a renvoyé un format invalide. Réessayez.'}); return; }
      if (!quiz || !Array.isArray(quiz.questions) || quiz.questions.length !== count || quiz.questions.some(q=>!q.prompt || !Array.isArray(q.options) || q.options.length!==4 || q.options.some(v=>!String(v).trim()) || !Number.isInteger(q.correctIndex) || q.correctIndex<0 || q.correctIndex>3 || !['easy','medium','hard'].includes(q.difficulty))) {
        sendJson(response,502,{error:'Le contenu généré ne respecte pas le format attendu.'}); return;
      }
      quiz.questions = quiz.questions.map((q,i)=>({id:randomUUID(),prompt:String(q.prompt).slice(0,1200),options:q.options.map(v=>String(v).slice(0,500)),correctIndex:q.correctIndex,explanation:String(q.explanation||'').slice(0,1000),difficulty:q.difficulty}));
      quiz.description=String(quiz.description||'').slice(0,500);
      const id=randomUUID();
      const payload={...quiz,sourceMode:'both',timeLimitMinutes,maxAttempts,shuffleQuestions:true,shuffleOptions:true,sourceResources:context.resources,reviewNote:context.readableCount?'Le texte de '+context.readableCount+' PDF de cours a été transmis à Gemini, avec les métadonnées du catalogue. Vérifiez chaque question avant publication.':(!context.r2Available?'R2 n’est pas configuré sur staging : seules les métadonnées des ressources ont été utilisées, avec les connaissances générales de Gemini. Configurez R2 pour exploiter le texte des PDF.':'Aucun texte de PDF lisible n’a été extrait : les métadonnées et les connaissances générales de Gemini ont servi de contexte.')};
      await databasePool.query('INSERT INTO quiz_assessments(id,programme,semester,module,title,language,status,payload,created_by) VALUES($1,$2,$3,$4,$5,$6,\'draft\',$7::jsonb,$8)',
        [id,programme,semester,moduleName,String(quiz.title||'Évaluation générée').slice(0,160),String(quiz.language||language),JSON.stringify(payload),admin.id]);
      await logActivity(admin,'quiz_generated',{id,module:moduleName,programme,questions:count});
      sendJson(response,201,{item:{id,programme,semester,module:moduleName,title:payload.title,language:payload.language,status:'draft',payload}});
      return;
    }
    const parts=requestUrl.pathname.split('/').filter(Boolean);
    if (parts.length===3 && parts[1]==='quizzes' && parts[2] && request.method==='PATCH') {
      const id=parts[2];
      const existing=await databasePool.query('SELECT * FROM quiz_assessments WHERE id=$1',[id]);
      if (!existing.rowCount) { sendJson(response,404,{error:'Évaluation introuvable.'}); return; }
      const row=existing.rows[0];
      if (row.status!=='draft' || (admin.role==='programme' && row.programme!==admin.programme)) { sendJson(response,403,{error:'Modification non autorisée.'}); return; }
      const body=await readJsonBody(request,20000);
      const payload=row.payload;
      if (typeof body.title==='string') payload.title=body.title.trim().slice(0,160);
      if (typeof body.description==='string') payload.description=body.description.trim().slice(0,500);
      if (Array.isArray(body.questions) && body.questions.length===payload.questions.length && body.questions.every(q=>q && typeof q.prompt==='string' && Array.isArray(q.options) && q.options.length===4 && Number.isInteger(q.correctIndex) && q.correctIndex>=0 && q.correctIndex<4)) {
        payload.questions=body.questions.map((q,i)=>({...payload.questions[i],prompt:q.prompt.slice(0,1200),options:q.options.map(v=>String(v).slice(0,500)),correctIndex:q.correctIndex,explanation:String(q.explanation||'').slice(0,1000)}));
      } else if (body.questions !== undefined) { sendJson(response,400,{error:'Format des questions invalide.'}); return; }
      await databasePool.query('UPDATE quiz_assessments SET title=$2,payload=$3::jsonb,updated_at=NOW() WHERE id=$1',[id,payload.title,JSON.stringify(payload)]);
      sendJson(response,200,{saved:true}); return;
    }
    if (parts.length===3 && parts[1]==='quizzes' && parts[2] && request.method==='POST') {
      const id=parts[2], action=requestUrl.searchParams.get('action');
      const existing=await databasePool.query('SELECT * FROM quiz_assessments WHERE id=$1',[id]);
      if (!existing.rowCount) { sendJson(response,404,{error:'Évaluation introuvable.'}); return; }
      const row=existing.rows[0];
      if (admin.role==='programme' && row.programme!==admin.programme) { sendJson(response,403,{error:'Accès refusé.'}); return; }
      if (action==='publish') {
        request.resume();
        await databasePool.query("UPDATE quiz_assessments SET status='published',published_at=NOW(),updated_at=NOW() WHERE id=$1",[id]);
        await logActivity(admin,'quiz_published',{id,title:row.title});
        sendJson(response,200,{published:true}); return;
      }
      if (action==='delete') {
        request.resume();
        await databasePool.query("DELETE FROM quiz_assessments WHERE id=$1 AND status='draft'",[id]);
        sendJson(response,200,{deleted:true}); return;
      }
    }
    sendJson(response,405,{error:'Méthode non prise en charge.'});
  } catch(error) { console.error('Quiz API error:',error.message); sendJson(response,error.statusCode||500,{error:'Impossible de traiter cette opération.'}); }
}

const aiRequestAttempts = new Map();

function aiRequestRateLimited(request) {
  const key = request.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (aiRequestAttempts.get(key) || []).filter((time) => now - time < 60 * 60 * 1000);
  if (recent.length >= 8) {
    aiRequestAttempts.set(key, recent);
    return true;
  }
  recent.push(now);
  aiRequestAttempts.set(key, recent);
  if (aiRequestAttempts.size > 5000) {
    for (const [address, attempts] of aiRequestAttempts) {
      if (!attempts.some((time) => now - time < 60 * 60 * 1000)) aiRequestAttempts.delete(address);
    }
  }
  return false;
}

async function handleAiChat(request, response) {
  if (request.method !== 'POST') {
    request.resume();
    sendJson(response, 405, { error: 'Méthode non prise en charge.' });
    return;
  }
  if (!sameOrigin(request)) {
    request.resume();
    sendJson(response, 403, { error: 'Origine refusée.' });
    return;
  }
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    request.resume();
    sendJson(response, 503, { error: 'Assistant IA temporairement indisponible.' });
    return;
  }
  if (aiRequestRateLimited(request)) {
    request.resume();
    sendJson(response, 429, { error: 'Limite de questions atteinte. Réessayez plus tard.' });
    return;
  }

  try {
    const body = await readJsonBody(request, 12 * 1024);
    const message = String(body.message || '').trim();
    if (!message || message.length > 1000) {
      sendJson(response, 400, { error: 'La question doit contenir entre 1 et 1000 caractères.' });
      return;
    }
    const history = Array.isArray(body.history) ? body.history.slice(-6) : [];
    const contents = history.map((item) => ({
      role: item?.role === 'model' ? 'model' : 'user',
      parts: [{ text: String(item?.text || '').trim().slice(0, 1000) }]
    })).filter((item) => item.parts[0].text);
    contents.push({ role: 'user', parts: [{ text: message }] });

    const model = /^[a-zA-Z0-9._-]{1,100}$/.test(process.env.GEMINI_MODEL || '')
      ? process.env.GEMINI_MODEL
      : 'gemini-3.5-flash-lite';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);
    let upstream;
    try {
      upstream = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: [
                'You are the academic study assistant for the University of Relizane in Algeria.',
                'Reply in the same language as the latest user message: French, Arabic, or English.',
                'Help students understand university subjects, explain concepts, solve learning exercises step by step, and suggest study methods.',
                'Be clear, supportive, concise, and adapt explanations to university level.',
                'Never invent University of Relizane official information, schedules, exam dates, policies, staff details, or available files.',
                'You cannot inspect the website catalogue. For a specific course, TD, TP, exam, correction, or PDF availability, tell the student to use the website resource search or contact the administrators.',
                'If a question depends on current or official information you do not know, say so plainly and direct the student to an official university source.',
                'Do not claim to have opened, uploaded, or checked any file or database.'
              ].join(' ') }]
            },
            contents,
            generationConfig: { temperature: 0.35, maxOutputTokens: 400 }
          })
        }
      );
    } finally {
      clearTimeout(timeout);
    }

    if (!upstream.ok) {
      let providerStatus = '';
      let providerMessage = '';
      try {
        const errorBody = await upstream.json();
        providerStatus = String(errorBody?.error?.status || '').slice(0, 100);
        providerMessage = String(errorBody?.error?.message || '').replace(/[\\r\\n\\t]+/g, ' ').slice(0, 500);
      } catch {
        providerMessage = 'Provider returned a non-JSON error response.';
      }
      console.error('Gemini API diagnostic:', JSON.stringify({
        httpStatus: upstream.status,
        model,
        providerStatus,
        providerMessage
      }));
      if (upstream.status === 429) {
        sendJson(response, 429, { error: 'Le service IA a atteint sa limite temporaire. Réessayez plus tard.' });
      } else if (upstream.status === 403 || upstream.status === 401) {
        sendJson(response, 503, { error: 'Assistant IA temporairement indisponible.' });
      } else {
        sendJson(response, 502, { error: 'Impossible de joindre le service IA.' });
      }
      return;
    }

    const result = await upstream.json();
    const answer = result.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || '')
      .join('')
      .trim();
    if (!answer) {
      sendJson(response, 502, { error: 'Aucune réponse IA disponible.' });
      return;
    }
    sendJson(response, 200, { reply: answer.slice(0, 6000) });
  } catch (error) {
    if (error.name === 'AbortError') {
      sendJson(response, 504, { error: 'Le délai de réponse IA est dépassé.' });
      return;
    }
    sendJson(response, error.statusCode || 502, {
      error: error.statusCode === 413 ? 'La question est trop volumineuse.' : 'Une erreur est survenue avec l’assistant IA.'
    });
  }
}

function requestRateLimited(request) {
  const key = request.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (requestAttempts.get(key) || []).filter((time) => now - time < 60 * 60 * 1000);
  if (recent.length >= maximumRequestsPerHour) { requestAttempts.set(key, recent); return true; }
  recent.push(now);
  requestAttempts.set(key, recent);
  return false;
}

async function handlePublicRequest(request, response) {
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  try {
    const body = await readJsonBody(request, 4096);
    if (body.website) { sendJson(response, 201, { received: true }); return; }
    const message = String(body.message || '').trim();
    const moduleName = String(body.module || '').trim().slice(0, 100);
    const name = String(body.name || '').trim().slice(0, 80);
    const programme = programmes.has(body.programme) ? body.programme : '';
    const type = resourceTypes.has(body.type) ? body.type : '';
    if (message.length < 5 || message.length > 400) {
      sendJson(response, 400, { error: 'Le message doit contenir entre 5 et 400 caractères.' });
      return;
    }
    if (requestRateLimited(request)) {
      sendJson(response, 429, { error: 'Trop de demandes. Réessayez plus tard.' });
      return;
    }
    if (requestStore.items.length >= 2000) requestStore.items = requestStore.items.filter((item) => item.status !== 'done').slice(-1500);
    requestStore.items.push({ id: randomUUID(), status: 'open', message, module: moduleName, name, programme, type, createdAt: new Date().toISOString() });
    await writeJsonAtomic(requestsPath, requestStore);
    sendJson(response, 201, { received: true });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

function requestVisibleTo(admin, item) {
  return admin.role === 'principal' || item.programme === admin.programme;
}

async function handleRequests(request, response, requestUrl) {
  const admin = getSessionAdmin(request);
  if (!admin) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  if (requestUrl.pathname === '/api/requests' && request.method === 'GET') {
    const items = requestStore.items.filter((item) => requestVisibleTo(admin, item)).slice().reverse().slice(0, 300);
    sendJson(response, 200, { items, programmeNames });
    return;
  }
  const match = requestUrl.pathname.match(/^\/api\/requests\/([a-f0-9-]{36})(?:\/(done|reopen))?$/i);
  const item = match && requestStore.items.find((entry) => entry.id === match[1]);
  if (!item || !requestVisibleTo(admin, item)) { sendJson(response, 404, { error: 'Demande introuvable.' }); request.resume(); return; }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  if (match[2] === 'done' && request.method === 'POST') {
    let note = '';
    try { note = String((await readJsonBody(request, 1024)).note || '').trim().slice(0, 200); } catch { note = ''; }
    Object.assign(item, { status: 'done', doneAt: new Date().toISOString(), doneBy: admin.profile?.fullName || admin.username, note });
    await logActivity(admin, 'request_done', { module: item.module, programme: item.programme, message: item.message.slice(0, 80) });
  } else if (match[2] === 'reopen' && request.method === 'POST') {
    request.resume();
    Object.assign(item, { status: 'open', doneAt: null, doneBy: null, note: '' });
  } else if (!match[2] && request.method === 'DELETE') {
    requestStore.items = requestStore.items.filter((entry) => entry.id !== item.id);
    await logActivity(admin, 'request_deleted', { module: item.module, programme: item.programme });
  } else {
    sendJson(response, 405, { error: 'Action non prise en charge.' });
    request.resume();
    return;
  }
  await writeJsonAtomic(requestsPath, requestStore);
  sendJson(response, 200, { item });
}

/* ---------- Calendrier des examens ---------- */
async function writePublicExams() {
  // Public clients load exams from the Node.js API; do not overwrite the API client script.
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function handleExams(request, response, requestUrl) {
  const admin = getSessionAdmin(request);
  if (!admin) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  const visible = (item) => admin.role === 'principal' || item.programme === admin.programme;
  if (request.method === 'GET') {
    sendJson(response, 200, { items: examStore.items.filter(visible).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))) });
    return;
  }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  if (request.method === 'POST') {
    try {
      const body = await readJsonBody(request, 4096);
      const programme = admin.role === 'principal' ? String(body.programme || '') : admin.programme;
      const moduleName = String(body.module || '').trim();
      const kind = String(body.kind || 'examen');
      const date = String(body.date || '');
      const time = String(body.time || '');
      const room = String(body.room || '').trim().slice(0, 40);
      const note = String(body.note || '').trim().slice(0, 200);
      if (!programmes.has(programme) || !moduleName || moduleName.length > 100 || !examKinds.has(kind) || !validDate(date) || (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) {
        sendJson(response, 400, { error: 'Parcours, module, type, date ou heure invalide.' });
        return;
      }
      const item = { id: randomUUID(), programme, module: moduleName, kind, date, time, room, note, authorId: admin.id, createdAt: new Date().toISOString() };
      examStore.items.push(item);
      await writeJsonAtomic(examsPath, examStore);
      await writePublicExams();
      await logActivity(admin, 'exam_created', { module: moduleName, programme, date, kind });
      sendJson(response, 201, { item });
    } catch (error) {
      sendJson(response, error.statusCode || 400, { error: error.message });
    }
    return;
  }
  if (request.method === 'DELETE') {
    const id = requestUrl.searchParams.get('id') || '';
    const item = examStore.items.find((entry) => entry.id === id);
    if (!item) { sendJson(response, 404, { error: 'Date introuvable.' }); return; }
    if (!visible(item)) { sendJson(response, 403, { error: 'Cette date appartient à un autre parcours.' }); return; }
    examStore.items = examStore.items.filter((entry) => entry.id !== id);
    await writeJsonAtomic(examsPath, examStore);
    await writePublicExams();
    await logActivity(admin, 'exam_deleted', { module: item.module, programme: item.programme, date: item.date });
    sendJson(response, 200, { removed: true });
    return;
  }
  sendJson(response, 405, { error: 'Méthode non prise en charge.' });
  request.resume();
}

/* ---------- Messages entre administrateurs ---------- */
function messageVisibleTo(admin, message) {
  return message.from === admin.id || message.to === admin.id || message.to === 'all' || (admin.role === 'principal' && message.to === 'principal');
}

async function handleMessages(request, response, requestUrl) {
  const admin = getSessionAdmin(request);
  if (!admin) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  const mine = admin.role === 'principal' ? 'principal' : admin.id;
  const nameOf = (id) => id === 'all' ? 'Tous les administrateurs' : (adminStore.admins.find((entry) => entry.id === id)?.profile?.fullName || adminStore.admins.find((entry) => entry.id === id)?.username || id);
  if (request.method === 'GET') {
    const items = messageStore.items.filter((message) => messageVisibleTo(admin, message)).slice(-100).reverse().map((message) => ({
      ...message, fromName: nameOf(message.from), toName: nameOf(message.to),
      unread: message.from !== admin.id && !message.readBy.includes(admin.id)
    }));
    const recipients = admin.role === 'principal'
      ? adminStore.admins.filter((entry) => entry.role !== 'principal' && entry.status === 'approved').map((entry) => ({ id: entry.id, name: entry.profile?.fullName || entry.username, programme: entry.programme }))
      : [{ id: 'principal', name: 'Administrateur principal', programme: null }];
    sendJson(response, 200, { items, recipients, unread: items.filter((message) => message.unread).length });
    return;
  }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  if (request.method === 'POST' && requestUrl.pathname === '/api/messages') {
    try {
      const body = await readJsonBody(request, 4096);
      const text = String(body.text || '').trim();
      let to = String(body.to || '');
      if (admin.role !== 'principal') to = 'principal';
      else if (to !== 'all' && !adminStore.admins.some((entry) => entry.id === to && entry.role !== 'principal' && entry.status === 'approved')) {
        sendJson(response, 400, { error: 'Destinataire invalide.' });
        return;
      }
      if (text.length < 2 || text.length > 500) { sendJson(response, 400, { error: 'Le message doit contenir entre 2 et 500 caractères.' }); return; }
      const message = { id: randomUUID(), from: mine, to, text, createdAt: new Date().toISOString(), readBy: [mine] };
      messageStore.items.push(message);
      if (messageStore.items.length > 500) messageStore.items = messageStore.items.slice(-500);
      await writeJsonAtomic(messagesPath, messageStore);
      sendJson(response, 201, { message });
    } catch (error) {
      sendJson(response, error.statusCode || 400, { error: error.message });
    }
    return;
  }
  const match = requestUrl.pathname.match(/^\/api\/messages\/([a-f0-9-]{36})(?:\/(read))?$/i);
  const message = match && messageStore.items.find((entry) => entry.id === match[1]);
  if (!message || !messageVisibleTo(admin, message)) { sendJson(response, 404, { error: 'Message introuvable.' }); request.resume(); return; }
  if (match[2] === 'read' && request.method === 'POST') {
    request.resume();
    if (!message.readBy.includes(mine)) { message.readBy.push(mine); await writeJsonAtomic(messagesPath, messageStore); }
    sendJson(response, 200, { read: true });
    return;
  }
  if (!match[2] && request.method === 'DELETE') {
    if (message.from !== mine && admin.role !== 'principal') { sendJson(response, 403, { error: 'Vous ne pouvez supprimer que vos messages.' }); return; }
    messageStore.items = messageStore.items.filter((entry) => entry.id !== message.id);
    await writeJsonAtomic(messagesPath, messageStore);
    sendJson(response, 200, { removed: true });
    return;
  }
  sendJson(response, 405, { error: 'Action non prise en charge.' });
  request.resume();
}

/* ---------- Sauvegardes automatiques ---------- */
async function buildBackup() {
  return {
    version: 1, createdAt: new Date().toISOString(),
    admins: adminStore, activity: activityStore, visitors: visitorStore, stats: statsStore,
    announcements: announcementStore, pending: pendingStore, requests: requestStore, exams: examStore, messages: messageStore,
    catalogue: await readCatalogue()
  };
}

async function pruneBackups() {
  const names = (await fs.readdir(backupsDirectory)).filter((name) => /^(auto|manual)-[0-9-]+\.json$/.test(name));
  for (const prefix of [['auto-', 7], ['manual-', 10]]) {
    const group = names.filter((name) => name.startsWith(prefix[0])).sort().reverse();
    for (const stale of group.slice(prefix[1])) await fs.rm(path.join(backupsDirectory, stale), { force: true });
  }
}

async function ensureDailyBackup() {
  try {
    const name = `auto-${new Date().toISOString().slice(0, 10)}.json`;
    const target = path.join(backupsDirectory, name);
    try { await fs.access(target); } catch {
      await fs.writeFile(target, JSON.stringify(await buildBackup()), { encoding: 'utf8', mode: 0o600 });
      await pruneBackups();
    }
    await writePublicExams();
  } catch (error) {
    console.error('Sauvegarde automatique impossible :', error.message);
  }
}

async function handleBackups(request, response, requestUrl) {
  const principal = requirePrincipal(request, response);
  if (!principal) { request.resume(); return; }
  if (request.method === 'GET' && requestUrl.pathname === '/api/backups') {
    const names = (await fs.readdir(backupsDirectory)).filter((name) => /^(auto|manual)-[0-9-]+\.json$/.test(name)).sort().reverse();
    const items = [];
    for (const name of names) { const stats = await fs.stat(path.join(backupsDirectory, name)); items.push({ name, size: stats.size, createdAt: stats.mtime.toISOString() }); }
    sendJson(response, 200, { items });
    return;
  }
  if (request.method === 'POST' && requestUrl.pathname === '/api/backups') {
    request.resume();
    if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); return; }
    const name = `manual-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.json`;
    await fs.writeFile(path.join(backupsDirectory, name), JSON.stringify(await buildBackup()), { encoding: 'utf8', mode: 0o600 });
    await pruneBackups();
    await logActivity(principal, 'backup_saved', { name });
    sendJson(response, 201, { name });
    return;
  }
  const match = requestUrl.pathname.match(/^\/api\/backups\/((?:auto|manual)-[0-9-]+\.json)$/);
  if (request.method === 'GET' && match) {
    try {
      const data = await fs.readFile(path.join(backupsDirectory, match[1]));
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${match[1]}"` });
      response.end(data);
      await logActivity(principal, 'backup_downloaded', { name: match[1] });
    } catch { sendJson(response, 404, { error: 'Sauvegarde introuvable.' }); }
    return;
  }
  sendJson(response, 405, { error: 'Action non prise en charge.' });
  request.resume();
}

/* ---------- Import d'une archive ZIP ---------- */
const importPrograms = { l1: 'licence-1', l2: 'licence-2', l3: 'licence-3', m1: 'master-1-ia', m2: 'master-2-ia' };
const importTypes = { cours: 'cours', cm: 'cours', td: 'td', tp: 'tp', exam: 'examen', examen: 'examen', corrige: 'correction', correction: 'correction', video: 'video' };
const importTypeLabels = { cours: 'Cours', td: 'TD', tp: 'TP', examen: 'Examen', correction: 'Correction', video: 'Vidéo' };

function parseImportName(baseName) {
  const extension = path.extname(baseName).toLowerCase();
  const stem = baseName.slice(0, baseName.length - extension.length);
  const parts = stem.split('_').map((part) => part.trim()).filter(Boolean);
  if (!allowedExtensions.has(extension)) return { error: 'Format non accepté (PDF, DOC, DOCX, MP4).' };
  if (parts.length < 4) return { error: 'Nom non reconnu. Attendu : L2_S1_Module_TD1.pdf' };
  const programme = importPrograms[parts[0].toLowerCase()];
  const semesterMatch = parts[1].toLowerCase().match(/^s([12])$/);
  const typeMatch = parts[parts.length - 1].normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().match(/^([a-z]+)(\d*)$/);
  const baseType = typeMatch && importTypes[typeMatch[1]];
  if (!programme || !semesterMatch || !baseType) return { error: 'Nom non reconnu. Attendu : L2_S1_Module_TD1.pdf' };
  const type = extension === '.mp4' ? 'video' : baseType;
  const moduleName = parts.slice(2, -1).join(' ');
  const title = `${moduleName} — ${importTypeLabels[type]}${typeMatch[2] ? ' ' + typeMatch[2] : ''}`;
  if (!moduleName || moduleName.length > 100 || title.length > 100) return { error: 'Module ou titre trop long.' };
  const category = type === 'video' ? 'videos' : type === 'examen' ? 'annales' : 'matieres';
  return { programme, semester: `semestre-${semesterMatch[1]}`, type, category, module: moduleName, title, file: normalizeFilename(baseName), extension };
}

async function readZipEntries(zipPath) {
  const handle = await fs.open(zipPath, 'r');
  try {
    const { size } = await handle.stat();
    if (size < 22) throw Object.assign(new Error('Archive ZIP invalide.'), { statusCode: 400 });
    const tailLength = Math.min(size, 66000);
    const tail = Buffer.alloc(tailLength);
    await handle.read(tail, 0, tailLength, size - tailLength);
    let eocd = -1;
    for (let index = tailLength - 22; index >= 0; index -= 1) { if (tail.readUInt32LE(index) === 0x06054b50) { eocd = index; break; } }
    if (eocd < 0) throw Object.assign(new Error('Archive ZIP invalide.'), { statusCode: 400 });
    const count = tail.readUInt16LE(eocd + 10);
    const directorySize = tail.readUInt32LE(eocd + 12);
    const directoryOffset = tail.readUInt32LE(eocd + 16);
    if (count === 0xffff || directoryOffset === 0xffffffff || directorySize > 8 * 1024 * 1024) throw Object.assign(new Error('Archive ZIP64 ou trop volumineuse non prise en charge.'), { statusCode: 400 });
    if (count > 300) throw Object.assign(new Error('Maximum 300 fichiers par archive.'), { statusCode: 400 });
    const directory = Buffer.alloc(directorySize);
    await handle.read(directory, 0, directorySize, directoryOffset);
    const entries = [];
    let cursor = 0;
    for (let index = 0; index < count; index += 1) {
      if (directory.readUInt32LE(cursor) !== 0x02014b50) throw Object.assign(new Error('Archive ZIP corrompue.'), { statusCode: 400 });
      const flags = directory.readUInt16LE(cursor + 8);
      const nameLength = directory.readUInt16LE(cursor + 28);
      const extraLength = directory.readUInt16LE(cursor + 30);
      const commentLength = directory.readUInt16LE(cursor + 32);
      const name = directory.toString((flags & 0x800) ? 'utf8' : 'utf8', cursor + 46, cursor + 46 + nameLength);
      entries.push({
        name, flags, method: directory.readUInt16LE(cursor + 10), compressedSize: directory.readUInt32LE(cursor + 20),
        size: directory.readUInt32LE(cursor + 24), offset: directory.readUInt32LE(cursor + 42)
      });
      cursor += 46 + nameLength + extraLength + commentLength;
    }
    return entries;
  } finally {
    await handle.close();
  }
}

async function extractZipEntry(zipPath, entry, outputPath) {
  const handle = await fs.open(zipPath, 'r');
  let dataStart;
  try {
    const header = Buffer.alloc(30);
    await handle.read(header, 0, 30, entry.offset);
    if (header.readUInt32LE(0) !== 0x04034b50) throw new Error('En-tête local invalide.');
    dataStart = entry.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
  } finally {
    await handle.close();
  }
  let produced = 0;
  const guard = new Transform({
    transform(chunk, encoding, callback) {
      produced += chunk.length;
      callback(produced > maximumFileSize ? Object.assign(new Error('Fichier trop volumineux.'), { statusCode: 413 }) : null, chunk);
    }
  });
  const source = createReadStream(zipPath, { start: dataStart, end: dataStart + entry.compressedSize - 1 });
  const stages = entry.method === 8 ? [source, zlib.createInflateRaw(), guard, createWriteStream(outputPath, { flags: 'wx' })] : [source, guard, createWriteStream(outputPath, { flags: 'wx' })];
  await pipeline(...stages);
  return produced;
}

async function hashAndHead(filePath) {
  const hash = createHash('sha256');
  let head = Buffer.alloc(0);
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
    if (head.length < 16) head = Buffer.concat([head, chunk.subarray(0, 16 - head.length)]);
  }
  return { sha256: hash.digest('hex'), head };
}

async function handleImport(request, response, requestUrl) {
  const actor = getSessionAdmin(request);
  if (!actor) { sendJson(response, 401, { error: 'Connexion administrateur requise.' }); request.resume(); return; }
  if (request.method !== 'POST') { sendJson(response, 405, { error: 'Méthode non prise en charge.' }); request.resume(); return; }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }
  const dry = requestUrl.searchParams.get('dry') === '1';
  const zipPath = path.join(temporaryDirectory, `${randomUUID()}.zip`);
  const created = [];
  const skipped = [];
  const moved = [];
  try {
    let received = 0;
    const guard = new Transform({
      transform(chunk, encoding, callback) {
        received += chunk.length;
        callback(received > maximumFileSize ? Object.assign(new Error('Archive trop volumineuse (1 Go maximum).'), { statusCode: 413 }) : null, chunk);
      }
    });
    await pipeline(request, guard, createWriteStream(zipPath, { flags: 'wx' }));
    const entries = await readZipEntries(zipPath);
    const catalogue = await readCatalogue();
    const seen = new Set();
    for (const entry of entries) {
      const base = path.posix.basename(entry.name.replaceAll('\\', '/'));
      if (!base || entry.name.endsWith('/') || entry.name.startsWith('__MACOSX') || base.startsWith('.')) continue;
      if (entry.flags & 1) { skipped.push({ name: base, reason: 'Fichier chiffré non pris en charge.' }); continue; }
      if (![0, 8].includes(entry.method) || entry.size === 0xffffffff) { skipped.push({ name: base, reason: 'Méthode de compression non prise en charge.' }); continue; }
      const meta = parseImportName(base);
      if (meta.error) { skipped.push({ name: base, reason: meta.error }); continue; }
      if (actor.role === 'programme' && actor.programme !== meta.programme) { skipped.push({ name: base, reason: 'Hors de votre parcours.' }); continue; }
      const href = `fichiers/${meta.category}/${encodeURIComponent(meta.file)}`;
      if (seen.has(href) || catalogue.some((item) => item.href === href) || pendingStore.items.some((item) => item.status === 'pending' && item.href === href)) {
        skipped.push({ name: base, reason: 'Un fichier portant ce nom existe déjà.' });
        continue;
      }
      seen.add(href);
      const summary = { name: base, title: meta.title, module: meta.module, type: meta.type, programme: meta.programme, semester: meta.semester };
      if (dry) { created.push(summary); continue; }

      const partPath = path.join(temporaryDirectory, `${randomUUID()}.part`);
      try {
        await extractZipEntry(zipPath, entry, partPath);
        const info = await hashAndHead(partPath);
        inspectIncoming(info, meta.extension, catalogue.concat(created.map((item) => ({ sha256: item.sha256, title: item.title }))));
        const resource = {
          title: meta.title, module: meta.module, category: meta.category, type: meta.type, programme: meta.programme, semester: meta.semester,
          description: '', file: meta.file, href, sha256: info.sha256
        };
        if (actor.role === 'programme') {
          const id = randomUUID();
          const objectKey = `pending/${id}${meta.extension}`;
          if (r2Client) await putR2File(partPath, objectKey, contentTypes[meta.extension]);
          else await fs.copyFile(partPath, path.join(pendingDirectory, `${id}${meta.extension}`), constants.COPYFILE_EXCL);
          pendingStore.items.push({
            id, status: 'pending', ...resource, storedAs: r2Client ? null : `${id}${meta.extension}`, objectKey, submittedBy: actor.id,
            submittedByName: actor.profile?.fullName || actor.username, submittedAt: new Date().toISOString()
          });
        } else {
          const folderPath = path.join(rootDirectory, 'fichiers', meta.category);
          await fs.mkdir(folderPath, { recursive: true });
          if (r2Client) await putR2File(partPath, r2KeyFromHref(href), contentTypes[meta.extension]);
          else { await fs.copyFile(partPath, path.join(folderPath, meta.file), constants.COPYFILE_EXCL); moved.push(path.join(folderPath, meta.file)); }
        }
        created.push({ ...summary, sha256: info.sha256, resource });
      } catch (error) {
        skipped.push({ name: base, reason: error.code === 'EEXIST' ? 'Un fichier portant ce nom existe déjà.' : error.message });
      } finally {
        await fs.rm(partPath, { force: true });
      }
    }
    if (!dry && created.length) {
      if (actor.role === 'programme') {
        await writeJsonAtomic(pendingPath, pendingStore);
      } else {
        try {
          const now = new Date().toISOString();
          await writeCatalogue([...catalogue, ...created.map((item) => ({ ...item.resource, addedAt: now }))]);
        } catch (error) {
          for (const file of moved) await fs.rm(file, { force: true });
          throw error;
        }
      }
      await logActivity(actor, 'zip_imported', { created: created.length, skipped: skipped.length, review: actor.role === 'programme' });
    }
    sendJson(response, 200, {
      dry, review: actor.role === 'programme',
      created: created.map(({ resource, sha256, ...rest }) => rest), skipped
    });
  } catch (error) {
    for (const file of moved) await fs.rm(file, { force: true });
    sendJson(response, error.statusCode || 500, { error: error.message });
  } finally {
    await fs.rm(zipPath, { force: true });
  }
}

function requireAdmin(request, response) {
  const admin = getSessionAdmin(request);
  if (!admin) sendJson(response, 401, { error: 'Connexion administrateur requise.' });
  return admin;
}

async function handleTrack(request, response) {
  if (!sameOrigin(request)) {
    sendJson(response, 403, { error: 'Origine refusée.' });
    request.resume();
    return;
  }
  try {
    const body = await readJsonBody(request, 1024);
    const href = String(body.href || '');
    const catalogue = await readCatalogue();
    if (!catalogue.some((resource) => resource.href === href)) {
      sendJson(response, 404, { error: 'Ressource inconnue.' });
      return;
    }
    const entry = statsStore.resources[href] || { opens: 0, downloads: 0, lastAt: null };
    if (body.kind === 'download') entry.downloads += 1; else entry.opens += 1;
    entry.lastAt = new Date().toISOString();
    statsStore.resources[href] = entry;
    await writeJsonAtomic(statsPath, statsStore);
    sendJson(response, 200, { recorded: true });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

function managedPath(resource) {
  let decodedHref;
  try {
    decodedHref = decodeURIComponent(resource.href);
  } catch {
    return null;
  }
  const expectedFolder = path.resolve(rootDirectory, 'fichiers', resource.category);
  const targetPath = path.resolve(rootDirectory, decodedHref);
  if (!uploadFolders.has(resource.category) || !decodedHref.startsWith(`fichiers/${resource.category}/`)
    || path.dirname(targetPath) !== expectedFolder || path.basename(targetPath) !== resource.file) return null;
  return targetPath;
}

async function updateResource(request, response, requestUrl, actor) {
  try {
    const body = await readJsonBody(request, 16 * 1024);
    const href = requestUrl.searchParams.get('href') || '';
    const catalogue = await readCatalogue();
    const resource = catalogue.find((item) => item.href === href);
    if (!resource) {
      sendJson(response, 404, { error: 'Cette ressource n’existe plus dans le catalogue.' });
      return;
    }
    if (actor.role === 'programme' && actor.programme !== resource.programme) {
      sendJson(response, 403, { error: 'Votre compte ne peut modifier que les ressources de son parcours.' });
      return;
    }
    const title = String(body.title ?? resource.title).trim();
    const moduleName = String(body.module ?? resource.module ?? '').trim();
    const type = String(body.type ?? resource.type);
    const semester = String(body.semester ?? resource.semester);
    const description = String(body.description ?? resource.description ?? '').trim();
    const programme = actor.role === 'principal' ? String(body.programme ?? resource.programme) : resource.programme;
    if (!title || title.length > 100 || !moduleName || moduleName.length > 100 || description.length > 240
      || !resourceTypes.has(type) || !semesters.has(semester) || !programmes.has(programme)) {
      sendJson(response, 400, { error: 'Titre, module, type, semestre ou parcours invalide.' });
      return;
    }
    const before = { title: resource.title, module: resource.module || '', type: resource.type, semester: resource.semester, programme: resource.programme };
    Object.assign(resource, { title, module: moduleName, type, semester, description, programme, updatedAt: new Date().toISOString() });
    await writeCatalogue(catalogue);
    await logActivity(actor, 'resource_updated', { title, module: moduleName, programme, href, before });
    sendJson(response, 200, { resource });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

async function replaceResourceFile(request, response, requestUrl, actor) {
  const href = requestUrl.searchParams.get('href') || '';
  try {
    const catalogue = await readCatalogue();
    const resource = catalogue.find((item) => item.href === href);
    if (!resource) {
      sendJson(response, 404, { error: 'Cette ressource n’existe plus dans le catalogue.' });
      request.resume();
      return;
    }
    if (actor.role === 'programme' && actor.programme !== resource.programme) {
      sendJson(response, 403, { error: 'Votre compte ne peut modifier que les ressources de son parcours.' });
      request.resume();
      return;
    }
    const targetPath = managedPath(resource);
    const uploadedName = normalizeFilename(requestUrl.searchParams.get('filename'));
    if (!targetPath || path.extname(uploadedName).toLowerCase() !== path.extname(resource.file).toLowerCase()) {
      sendJson(response, 400, { error: 'Le nouveau fichier doit avoir le même format que l’ancien.' });
      request.resume();
      return;
    }
    const temporaryPath = path.join(temporaryDirectory, `${randomUUID()}.upload`);
    let bytesReceived = 0;
    const sizeGuard = new Transform({
      transform(chunk, encoding, callback) {
        bytesReceived += chunk.length;
        callback(bytesReceived > maximumFileSize ? Object.assign(new Error('Le fichier dépasse la limite de 1 Go.'), { statusCode: 413 }) : null, chunk);
      }
    });
    try {
      await pipeline(request, sizeGuard, createWriteStream(temporaryPath, { flags: 'wx' }));
      if (bytesReceived === 0) throw Object.assign(new Error('Le fichier est vide.'), { statusCode: 400 });
      if (r2Client) await putR2File(temporaryPath, r2KeyFromHref(resource.href), contentTypes[path.extname(resource.file).toLowerCase()]);
      else await fs.rename(temporaryPath, targetPath);
    } catch (error) {
      await fs.rm(temporaryPath, { force: true });
      throw error;
    }
    resource.updatedAt = new Date().toISOString();
    await writeCatalogue(catalogue);
    await logActivity(actor, 'resource_file_replaced', { title: resource.title, module: resource.module || '', programme: resource.programme, href });
    sendJson(response, 200, { resource });
  } catch (error) {
    sendJson(response, error.statusCode || 500, { error: error.message });
  }
}

function canManageAnnouncement(admin, item) {
  return admin.role === 'principal' || item.authorId === admin.id || (item.programme && item.programme === admin.programme);
}

async function handleAnnouncements(request, response, requestUrl) {
  const admin = requireAdmin(request, response);
  if (!admin) { request.resume(); return; }
  if (request.method === 'GET') {
    sendJson(response, 200, { items: announcementStore.items.filter((item) => canManageAnnouncement(admin, item)) });
    return;
  }
  if (!sameOrigin(request)) {
    sendJson(response, 403, { error: 'Origine refusée.' });
    request.resume();
    return;
  }
  try {
    if (request.method === 'POST') {
      const body = await readJsonBody(request, 8 * 1024);
      const texts = Object.fromEntries(['fr', 'en', 'ar'].map((language) => [language, String(body[language] || '').trim()]));
      const requestedProgramme = String(body.programme || '');
      const level = body.level === 'important' ? 'important' : 'info';
      const expiresAt = body.expiresAt ? String(body.expiresAt) : null;
      if (!Object.values(texts).some(Boolean) || Object.values(texts).some((text) => text.length > 300)) {
        sendJson(response, 400, { error: 'Écrivez au moins un message (300 caractères maximum par langue).' });
        return;
      }
      if (requestedProgramme && !programmes.has(requestedProgramme)) {
        sendJson(response, 400, { error: 'Parcours invalide.' });
        return;
      }
      if (expiresAt && (!/^\d{4}-\d{2}-\d{2}$/.test(expiresAt) || Number.isNaN(Date.parse(expiresAt)))) {
        sendJson(response, 400, { error: 'Date d’expiration invalide.' });
        return;
      }
      const programme = admin.role === 'principal' ? (requestedProgramme || null) : admin.programme;
      const item = { id: randomUUID(), ...texts, programme, level, expiresAt, createdAt: new Date().toISOString(), authorId: admin.id, authorName: admin.profile?.fullName || admin.username };
      announcementStore.items.unshift(item);
      announcementStore.items.length = Math.min(announcementStore.items.length, 50);
      await writeJsonAtomic(announcementsPath, announcementStore);
      await writePublicAnnouncements();
      await logActivity(admin, 'announcement_created', { title: texts.fr || texts.en || texts.ar, programme });
      sendJson(response, 201, { item });
      return;
    }
    if (request.method === 'DELETE') {
      const id = requestUrl.searchParams.get('id') || '';
      const item = announcementStore.items.find((entry) => entry.id === id);
      if (!item || !canManageAnnouncement(admin, item)) {
        sendJson(response, item ? 403 : 404, { error: item ? 'Action non autorisée.' : 'Annonce introuvable.' });
        return;
      }
      announcementStore.items = announcementStore.items.filter((entry) => entry.id !== id);
      await writeJsonAtomic(announcementsPath, announcementStore);
      await writePublicAnnouncements();
      await logActivity(admin, 'announcement_deleted', { title: item.fr || item.en || item.ar, programme: item.programme });
      sendJson(response, 200, { deleted: id });
      return;
    }
    sendJson(response, 405, { error: 'Méthode non autorisée.' });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

async function handleBackup(request, response) {
  const principal = requirePrincipal(request, response);
  if (!principal) { request.resume(); return; }
  if (request.method === 'GET') {
    const backup = await buildBackup();
    const name = `sauvegarde-relizane-${new Date().toISOString().slice(0, 10)}.json`;
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${name}"` });
    response.end(JSON.stringify(backup, null, 2));
    await logActivity(principal, 'backup_downloaded');
    return;
  }
  if (!sameOrigin(request)) {
    sendJson(response, 403, { error: 'Origine refusée.' });
    request.resume();
    return;
  }
  try {
    const backup = await readJsonBody(request, maximumBackupBytes);
    const validAdmins = Array.isArray(backup?.admins?.admins) && backup.admins.admins.some((admin) => admin.role === 'principal' && admin.passwordHash && admin.passwordSalt);
    const validCatalogue = Array.isArray(backup?.catalogue) && backup.catalogue.every((item) => item && typeof item.href === 'string' && item.href.startsWith('fichiers/') && typeof item.title === 'string');
    if (backup?.version !== 1 || !validAdmins || !validCatalogue) {
      sendJson(response, 400, { error: 'Ce fichier n’est pas une sauvegarde valide.' });
      return;
    }
    adminStore = backup.admins;
    activityStore = Array.isArray(backup.activity?.entries) ? backup.activity : { entries: [] };
    visitorStore = backup.visitors && backup.visitors.days ? backup.visitors : { days: {}, visitorIds: [] };
    if (!Array.isArray(visitorStore.visitorIds)) visitorStore.visitorIds = [];
    statsStore = backup.stats && backup.stats.resources ? backup.stats : { resources: {} };
    announcementStore = Array.isArray(backup.announcements?.items) ? backup.announcements : { items: [] };
    requestStore = Array.isArray(backup.requests?.items) ? backup.requests : { items: [] };
    examStore = Array.isArray(backup.exams?.items) ? backup.exams : { items: [] };
    messageStore = Array.isArray(backup.messages?.items) ? backup.messages : { items: [] };
    await writeJsonAtomic(examsPath, examStore);
    await writeJsonAtomic(messagesPath, messageStore);
    await writePublicExams();
    pendingStore = { items: (Array.isArray(backup.pending?.items) ? backup.pending.items : []).filter((item) => item.status === 'rejected') };
    await writeJsonAtomic(requestsPath, requestStore);
    await writeJsonAtomic(pendingPath, pendingStore);
    await writeJsonAtomic(adminsPath, adminStore);
    await writeJsonAtomic(activityPath, activityStore);
    await writeJsonAtomic(visitorsPath, visitorStore);
    await writeJsonAtomic(statsPath, statsStore);
    await writeJsonAtomic(announcementsPath, announcementStore);
    await writePublicAnnouncements();
    await writeCatalogue(backup.catalogue);
    sessions.clear();
    accountFailures.clear();
    const restoredPrincipal = adminStore.admins.find((admin) => admin.role === 'principal');
    if (restoredPrincipal) await logActivity(restoredPrincipal, 'backup_restored', { resources: backup.catalogue.length, admins: adminStore.admins.length });
    sendJson(response, 200, { restored: true, resources: backup.catalogue.length, admins: adminStore.admins.length });
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

async function serveStatic(request, response, pathname) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    response.writeHead(400).end('Chemin invalide');
    return;
  }

  const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  const normalizedRelativePath = relativePath.replaceAll('\\', '/');
  if (normalizedRelativePath === 'admin-server.js' || normalizedRelativePath === 'README.md' || normalizedRelativePath === '.gitignore' || normalizedRelativePath.startsWith('.git/') || normalizedRelativePath.startsWith('data/')) {
    response.writeHead(404).end('Fichier introuvable');
    return;
  }
  if (normalizedRelativePath.startsWith('fichiers/') && r2Client) {
    const key = r2KeyFromHref(normalizedRelativePath);
    if (!key) { response.writeHead(404).end('Fichier introuvable'); return; }
    try {
      const meta = await r2Client.send(new HeadObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key }));
      const size = Number(meta.ContentLength || 0);
      let start = 0, end = Math.max(0, size - 1), status = 200;
      const headers = { 'Content-Type': meta.ContentType || contentTypes[path.extname(key).toLowerCase()] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes', 'Content-Length': size };
      const range = /^bytes=(\\d*)-(\\d*)$/.exec(request.headers.range || '');
      if (range && (range[1] || range[2]) && size > 0) {
        if (range[1] === '') start = Math.max(0, size - Number(range[2]));
        else { start = Number(range[1]); if (range[2] !== '') end = Math.min(Number(range[2]), size - 1); }
        if (start > end || start >= size) { response.writeHead(416, { 'Content-Range': `bytes */${size}` }).end(); return; }
        status = 206; headers['Content-Range'] = `bytes ${start}-${end}/${size}`; headers['Content-Length'] = end - start + 1;
      }
      response.writeHead(status, headers);
      if (request.method === 'HEAD' || size === 0) { response.end(); return; }
      const object = await r2Client.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key, ...(status === 206 ? { Range: `bytes=${start}-${end}` } : {}) }));
      object.Body.pipe(response);
    } catch { if (!response.headersSent) response.writeHead(404).end('Fichier introuvable'); else response.destroy(); }
    return;
  }

  const filePath = path.resolve(rootDirectory, relativePath);
  if (filePath !== rootDirectory && !filePath.startsWith(`${rootDirectory}${path.sep}`)) {
    response.writeHead(403).end('Accès refusé');
    return;
  }

  try {
    const stats = await fs.stat(filePath);
    const resolvedPath = stats.isDirectory() ? path.join(filePath, 'index.html') : filePath;
    const contentType = contentTypes[path.extname(resolvedPath).toLowerCase()] || 'application/octet-stream';
    const headers = { 'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff' };
    if (['.html', '.js', '.css'].includes(path.extname(resolvedPath).toLowerCase())) {
      headers['Cache-Control'] = 'no-cache';
    }
    if (['admin.html', 'profile.html', 'assets/js/admin.js', 'assets/js/admin-dashboard.js', 'assets/js/admin-panel.js', 'admin-login.html', 'assets/js/login.js'].includes(relativePath)) {
      headers['Cache-Control'] = 'no-store';
    }
    const size = (await fs.stat(resolvedPath)).size;
    headers['Accept-Ranges'] = 'bytes';
    let start = 0;
    let end = size - 1;
    let status = 200;
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range || '');
    if (range && (range[1] || range[2]) && size > 0) {
      if (range[1] === '') {
        start = Math.max(0, size - Number(range[2]));
      } else {
        start = Number(range[1]);
        if (range[2] !== '') end = Math.min(Number(range[2]), size - 1);
      }
      if (start > end || start >= size) {
        response.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
        return;
      }
      status = 206;
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    }
    headers['Content-Length'] = size === 0 ? 0 : end - start + 1;
    response.writeHead(status, headers);
    if (request.method === 'HEAD' || size === 0) {
      response.end();
      return;
    }
    createReadStream(resolvedPath, { start, end }).pipe(response);
  } catch {
    response.writeHead(404).end('Fichier introuvable');
  }
}

const server = http.createServer((request, response) => {
  const requestUrl = new URL(request.url, `http://${host}:${port}`);

  if (requestUrl.pathname === '/api/login' && request.method === 'POST') {
    handleLogin(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/session' && request.method === 'GET') {
    const admin = getSessionAdmin(request);
    sendJson(response, 200, { authenticated: Boolean(admin), admin: admin ? publicAdmin(admin, admin.role === 'principal') : null });
    return;
  }

  if (requestUrl.pathname === '/api/visit' && request.method === 'POST') {
    handleVisitorCount(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/track' && request.method === 'POST') {
    handleTrack(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/ai/chat') {
    handleAiChat(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/public/catalogue' && request.method === 'GET') {
    readCatalogue().then((items) => sendJson(response, 200, items))
      .catch(() => sendJson(response, 500, { error: 'Impossible de charger les ressources.' }));
    return;
  }
  if (requestUrl.pathname === '/api/public/announcements' && request.method === 'GET') {
    const today = new Date().toISOString().slice(0, 10);
    const items = (announcementStore?.items || []).filter((item) => !item.expiresAt || item.expiresAt >= today)
      .map(({ id, fr, en, ar, programme, level, expiresAt, createdAt }) => ({ id, fr, en, ar, programme, level, expiresAt, createdAt }));
    sendJson(response, 200, items);
    return;
  }
  if (requestUrl.pathname === '/api/public/exams' && request.method === 'GET') {
    const limit = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const items = (examStore?.items || []).filter((item) => item.date >= limit)
      .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')))
      .map(({ programme, module, kind, date, time, room, note }) => ({ programme, module, kind, date, time, room, note }));
    sendJson(response, 200, items);
    return;
  }
  if (requestUrl.pathname === '/api/requests' && request.method === 'POST') {
    handlePublicRequest(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/logout' && request.method === 'POST') {
    if (!sameOrigin(request)) {
      sendJson(response, 403, { error: 'Origine de déconnexion refusée.' });
      return;
    }
    const token = getSession(request);
    if (token) {
      sessions.delete(token);
    }
    response.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Set-Cookie': `${sessionCookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`
    });
    response.end(JSON.stringify({ authenticated: false }));
    return;
  }

  if (requestUrl.pathname === '/api/public/quizzes' || requestUrl.pathname.startsWith('/api/public/quizzes/')) {
    handleQuizApi(request,response,requestUrl).catch(error=>{if(!response.headersSent)sendJson(response,500,{error:'Impossible de charger cette évaluation.'});});
    return;
  }

  if (!protectAdminRoute(request, response, requestUrl.pathname)) {
    return;
  }

  if (requestUrl.pathname.startsWith('/api/') && requestUrl.pathname !== '/api/profile') {
    const pendingAdmin = getSessionAdmin(request);
    if (pendingAdmin?.mustChangePassword) {
      sendJson(response, 403, { error: 'Changez votre mot de passe avant de continuer.', mustChangePassword: true });
      request.resume();
      return;
    }
  }

  if (requestUrl.pathname === '/api/quizzes' || requestUrl.pathname.startsWith('/api/quizzes/')) {
    handleQuizApi(request,response,requestUrl).catch(error=>{if(!response.headersSent)sendJson(response,500,{error:'Impossible de traiter cette opération.'});});
    return;
  }

  if (requestUrl.pathname === '/api/pending' || requestUrl.pathname.startsWith('/api/pending/')) {
    handlePending(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/exams') {
    handleExams(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/messages' || requestUrl.pathname.startsWith('/api/messages/')) {
    handleMessages(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/backups' || requestUrl.pathname.startsWith('/api/backups/')) {
    handleBackups(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/import') {
    const operation = uploadQueue.then(() => handleImport(request, response, requestUrl));
    uploadQueue = operation.catch(() => {});
    operation.catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/requests' || requestUrl.pathname.startsWith('/api/requests/')) {
    handleRequests(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
    return;
  }

  if (requestUrl.pathname === '/api/announcements') {
    handleAnnouncements(request, response, requestUrl);
    return;
  }

  if (requestUrl.pathname === '/api/backup' || requestUrl.pathname === '/api/backup/restore') {
    handleBackup(request, response);
    return;
  }

  if ((requestUrl.pathname === '/api/resources' && request.method === 'PATCH') || (requestUrl.pathname === '/api/resources/replace' && request.method === 'POST')) {
    if (!sameOrigin(request)) {
      sendJson(response, 403, { error: 'Origine refusée.' });
      request.resume();
      return;
    }
    const actor = requireAdmin(request, response);
    if (!actor) { request.resume(); return; }
    const task = requestUrl.pathname === '/api/resources' ? updateResource : replaceResourceFile;
    const operation = uploadQueue.then(() => task(request, response, requestUrl, actor));
    uploadQueue = operation.catch(() => {});
    operation.catch((error) => sendJson(response, 500, { error: error.message }));
    return;
  }

  if (requestUrl.pathname === '/api/admins' || requestUrl.pathname.startsWith('/api/admins/')) {
    handleAdminManagement(request, response, requestUrl);
    return;
  }

  if (requestUrl.pathname === '/api/profile') {
    handleProfile(request, response);
    return;
  }

  if (requestUrl.pathname === '/api/overview' && request.method === 'GET') {
    const principal = requirePrincipal(request, response);
    if (!principal) return;
    readCatalogue().then((catalogue) => {
      const hours = new Array(24).fill(0);
      Object.values(visitorStore.days || {}).forEach((day) => { (day.hours || []).forEach((count, hour) => { hours[hour] += count || 0; }); });
      const byProgramme = {};
      for (const code of programmes) byProgramme[code] = { resources: 0, opens: 0, downloads: 0 };
      const unopened = [];
      for (const resource of catalogue) {
        const stat = statsStore.resources[resource.href] || { opens: 0, downloads: 0 };
        const row = byProgramme[resource.programme];
        if (row) { row.resources += 1; row.opens += stat.opens || 0; row.downloads += stat.downloads || 0; }
        if (!(stat.opens || 0) && !(stat.downloads || 0)) unopened.push({ title: resource.title, module: resource.module || '', programme: resource.programme, addedAt: resource.addedAt || null });
      }
      unopened.sort((a, b) => String(a.addedAt || '').localeCompare(String(b.addedAt || '')));
      sendJson(response, 200, {
        visitors: { ...getVisitorSummary(), hours },
        admins: adminStore.admins.map((admin) => publicAdmin(admin, true)),
        pendingCount: pendingStore.items.filter((item) => item.status === 'pending').length,
        openRequests: requestStore.items.filter((item) => item.status === 'open').length,
        byProgramme, unopened: unopened.slice(0, 20), unopenedTotal: unopened.length,
        programmeNames
      });
    }).catch((error) => sendJson(response, 500, { error: error.message }));
    return;
  }

  if (requestUrl.pathname === '/api/activity' && request.method === 'GET') {
    if (!requirePrincipal(request, response)) return;
    sendJson(response, 200, { entries: activityStore.entries.slice(0, 500) });
    return;
  }

  if (requestUrl.pathname === '/api/catalogue' && request.method === 'GET') {
    const admin = getSessionAdmin(request);
    if (!admin) {
      sendJson(response, 401, { error: 'Connexion administrateur requise.' });
      return;
    }
    readCatalogue().then((catalogue) => {
      const visible = admin.role === 'principal' ? catalogue : catalogue.filter((resource) => resource.programme === admin.programme);
      sendJson(response, 200, visible.map((resource) => ({ ...resource, opens: statsStore.resources[resource.href]?.opens || 0, downloads: statsStore.resources[resource.href]?.downloads || 0 })));
    }).catch((error) => {
      sendJson(response, 500, { error: error.message });
    });
    return;
  }

  if (requestUrl.pathname === '/api/resources' && request.method === 'POST') {
    const origin = request.headers.origin;
    if (origin && !sameOrigin(request)) {
      sendJson(response, 403, { error: 'Les ajouts sont autorisés uniquement depuis cet outil local.' });
      request.resume();
      return;
    }

    const actor = getSessionAdmin(request);
    if (!actor) {
      sendJson(response, 401, { error: 'Connexion administrateur requise.' });
      request.resume();
      return;
    }
    const operation = uploadQueue.then(() => saveResource(request, response, requestUrl, actor));
    uploadQueue = operation.catch(() => {});
    operation.catch((error) => sendJson(response, 500, { error: error.message }));
    return;
  }

  if (requestUrl.pathname === '/api/resources' && request.method === 'DELETE') {
    const origin = request.headers.origin;
    if (origin && !sameOrigin(request)) {
      sendJson(response, 403, { error: 'Les suppressions sont autorisées uniquement depuis cet outil local.' });
      return;
    }

    const actor = getSessionAdmin(request);
    if (!actor) {
      sendJson(response, 401, { error: 'Connexion administrateur requise.' });
      return;
    }
    const operation = uploadQueue.then(() => deleteResource(response, requestUrl, actor));
    uploadQueue = operation.catch(() => {});
    operation.catch((error) => sendJson(response, 500, { error: error.message }));
    return;
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end('Méthode non autorisée');
    return;
  }
  serveStatic(request, response, requestUrl.pathname);
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Le port ${port} est déjà utilisé : une ancienne copie du serveur tourne encore.`);
    console.error('Fermez-la (Ctrl+C dans son terminal) ou exécutez dans PowerShell :');
    console.error(`  Get-NetTCPConnection -LocalPort ${port} | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }`);
    console.error('Ou lancez celui-ci sur un autre port :  $env:PORT=4174; node admin-server.js');
  } else {
    console.error('Erreur du serveur :', error.message);
  }
  process.exit(1);
});

initializeDatabase().then(() => initializePrivateStores()).then(async () => {
  await migrateLocalResourcesToR2();
  await ensureDailyBackup();
  setInterval(ensureDailyBackup, 60 * 60 * 1000).unref();
  server.listen(port, host, () => {
    console.log(`Serveur prêt sur ${host}:${port} (${process.env.NODE_ENV || 'development'}).`);
    console.log(`Administration : /admin-login.html; comptes chargés : ${adminStore.admins.length}; parcours : ${programmes.size}.`);
  });
}).catch(async (error) => {
  if (databasePool) await databasePool.end().catch(() => {});
  console.error('Impossible d’initialiser les fichiers privés d’administration:', error.message);
  process.exitCode = 1;
});
