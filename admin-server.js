const http = require('node:http');
const path = require('node:path');
const { constants, createReadStream, createWriteStream, promises: fs } = require('node:fs');
const { randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual } = require('node:crypto');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const rootDirectory = __dirname;
const host = '127.0.0.1';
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
let requestStore;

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
  return !origin || origin === `http://${host}:${port}` || origin === `http://localhost:${port}`;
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
  const temporaryPath = `${filePath}.${randomUUID()}.tmp`;
  await fs.writeFile(temporaryPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  await fs.rename(temporaryPath, filePath);
}

async function readJsonFile(filePath, fallback) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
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
  await fs.mkdir(pendingDirectory, { recursive: true, mode: 0o700 });
  try {
    await fs.access(publicAnnouncementsPath);
  } catch {
    await writePublicAnnouncements();
  }
}

async function writePublicAnnouncements() {
  const items = announcementStore.items.map(({ id, fr, en, ar, programme, level, expiresAt, createdAt }) => ({ id, fr, en, ar, programme, level, expiresAt, createdAt }));
  const temporaryPath = `${publicAnnouncementsPath}.${randomUUID()}.tmp`;
  await fs.mkdir(path.dirname(publicAnnouncementsPath), { recursive: true });
  await fs.writeFile(temporaryPath, `window.ANNOUNCEMENTS = ${JSON.stringify(items, null, 2)};\n`, 'utf8');
  await fs.rename(temporaryPath, publicAnnouncementsPath);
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
    const allowedPages = new Set(['/', '/index.html', '/matieres.html', '/annales.html', '/videos.html']);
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
    visitorStore.days[dayKey] = day;
    await writeJsonAtomic(visitorsPath, visitorStore);

    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
    if (isNewVisitor) headers['Set-Cookie'] = `relizane_visitor=${visitorId}; SameSite=Lax; Path=/; Max-Age=31536000`;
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
      'Set-Cookie': `${sessionCookieName}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sessionLifetimeMs / 1000}`
    });
    response.end(JSON.stringify({ authenticated: true, admin: publicAdmin(account, account.role === 'principal') }));
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
  }
}

function protectAdminRoute(request, response, pathname) {
  if (!['/admin.html', '/profile.html', '/assets/js/admin.js', '/assets/js/admin-dashboard.js', '/assets/js/admin-panel.js', '/api/catalogue'].includes(pathname)
    && !(pathname === '/api/resources' && ['POST', 'DELETE', 'PATCH'].includes(request.method))
    && !(pathname === '/api/resources/replace' && request.method === 'POST')
    && !(pathname === '/api/announcements' || pathname === '/api/backup' || pathname === '/api/backup/restore')
    && !(pathname === '/api/admins' || pathname.startsWith('/api/admins/'))
    && !(pathname === '/api/pending' || pathname.startsWith('/api/pending/'))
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
  const cataloguePath = path.join(rootDirectory, 'assets', 'js', 'catalogue.js');
  const source = await fs.readFile(cataloguePath, 'utf8');
  const match = source.match(/^\s*window\.CATALOGUE\s*=\s*([\s\S]*?)\s*;\s*$/);
  if (!match) {
    throw new Error('Le fichier catalogue.js ne contient pas le format attendu.');
  }

  const catalogue = JSON.parse(match[1]);
  if (!Array.isArray(catalogue)) {
    throw new Error('Le catalogue doit être une liste de ressources.');
  }
  return catalogue;
}

async function writeCatalogue(catalogue) {
  const cataloguePath = path.join(rootDirectory, 'assets', 'js', 'catalogue.js');
  const temporaryPath = `${cataloguePath}.${randomUUID()}.tmp`;
  const source = `window.CATALOGUE = ${JSON.stringify(catalogue, null, 2)};\n`;
  await fs.writeFile(temporaryPath, source, 'utf8');
  await fs.rename(temporaryPath, cataloguePath);
}

async function receiveUpload(request, targetPath) {
  const temporaryPath = `${targetPath}.${randomUUID()}.upload`;
  let bytesReceived = 0;
  const sizeGuard = new Transform({
    transform(chunk, encoding, callback) {
      bytesReceived += chunk.length;
      if (bytesReceived > maximumFileSize) {
        callback(Object.assign(new Error('Le fichier dépasse la limite de 1 Go.'), { statusCode: 413 }));
        return;
      }
      callback(null, chunk);
    }
  });

  try {
    await pipeline(request, sizeGuard, createWriteStream(temporaryPath, { flags: 'wx' }));
    if (bytesReceived === 0) {
      throw Object.assign(new Error('Le fichier est vide.'), { statusCode: 400 });
    }
    await fs.copyFile(temporaryPath, targetPath, constants.COPYFILE_EXCL);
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
      const storedPath = path.join(pendingDirectory, `${id}${extension}`);
      await fs.mkdir(pendingDirectory, { recursive: true });
      await receiveUpload(request, storedPath);
      const item = {
        id, status: 'pending', title, module: moduleName, category, type, programme, semester, description, file, href,
        storedAs: `${id}${extension}`, submittedBy: actor.id, submittedByName: actor.profile?.fullName || actor.username, submittedAt: new Date().toISOString()
      };
      pendingStore.items.push(item);
      await writeJsonAtomic(pendingPath, pendingStore);
      await logActivity(actor, 'resource_submitted', { title, module: moduleName, category, type, programme, semester, href });
      sendJson(response, 202, { pending: true, resource: { title, module: moduleName, href, type } });
      return;
    }

    await fs.mkdir(folderPath, { recursive: true });
    await receiveUpload(request, targetPath);
    const resource = { title, module: moduleName, category, type, programme, semester, description, file, href, addedAt: new Date().toISOString() };
    try {
      await writeCatalogue([...catalogue, resource]);
    } catch (error) {
      await fs.rm(targetPath, { force: true });
      throw error;
    }
    await logActivity(actor, 'resource_created', { title, module: moduleName, category, type, programme, semester, href });
    sendJson(response, 201, { resource });
  } catch (error) {
    const status = error.code === 'EEXIST' ? 409 : error.statusCode || 500;
    sendJson(response, status, { error: status === 409 ? 'Un fichier portant ce nom existe déjà.' : error.message });
  }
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
  try {
    try {
      await fs.rename(targetPath, archivedPath);
      fileArchived = true;
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }

    const updatedCatalogue = catalogue.filter((_, index) => index !== resourceIndex);
    try {
      await writeCatalogue(updatedCatalogue);
    } catch (error) {
      if (fileArchived) {
        await fs.rename(archivedPath, targetPath);
      }
      throw error;
    }

    if (fileArchived) {
      await fs.rm(archivedPath, { force: true });
    }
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
  const storedPath = path.join(pendingDirectory, item.storedAs);

  if (action === 'file' && request.method === 'GET') {
    try {
      const stats = await fs.stat(storedPath);
      response.writeHead(200, {
        'Content-Type': contentTypes[path.extname(item.file).toLowerCase()] || 'application/octet-stream',
        'Content-Length': stats.size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(item.file)}`
      });
      createReadStream(storedPath).pipe(response);
    } catch {
      sendJson(response, 404, { error: 'Fichier introuvable.' });
    }
    return;
  }

  if (request.method === 'GET') { sendJson(response, 200, { item: publicPending(item) }); return; }
  if (!sameOrigin(request)) { sendJson(response, 403, { error: 'Origine refusée.' }); request.resume(); return; }

  if (!action && request.method === 'DELETE') {
    if (item.status === 'pending' && admin.role !== 'principal' && item.submittedBy !== admin.id) { sendJson(response, 403, { error: 'Refusé.' }); return; }
    await fs.rm(storedPath, { force: true });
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
    await fs.rm(storedPath, { force: true });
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
    await fs.copyFile(storedPath, targetPath, constants.COPYFILE_EXCL);
    const resource = {
      title: item.title, module: item.module, category: item.category, type: item.type, programme: item.programme,
      semester: item.semester, description: item.description, file: item.file, href: item.href, addedAt: new Date().toISOString()
    };
    try {
      await writeCatalogue([...catalogue, resource]);
    } catch (error) {
      await fs.rm(targetPath, { force: true });
      throw error;
    }
    await fs.rm(storedPath, { force: true });
    pendingStore.items = pendingStore.items.filter((entry) => entry.id !== item.id);
    await writeJsonAtomic(pendingPath, pendingStore);
    await logActivity(admin, 'submission_approved', { title: item.title, module: item.module, programme: item.programme, href: item.href, submittedBy: item.submittedByName });
    sendJson(response, 200, { resource });
  });
  uploadQueue = operation.catch(() => {});
  operation.catch((error) => sendJson(response, error.code === 'EEXIST' ? 409 : 500, { error: error.code === 'EEXIST' ? 'Un fichier portant ce nom existe déjà.' : error.message }));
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
    const temporaryPath = `${targetPath}.${randomUUID()}.upload`;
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
      await fs.rename(temporaryPath, targetPath);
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
    const backup = {
      version: 1, createdAt: new Date().toISOString(),
      admins: adminStore, activity: activityStore, visitors: visitorStore, stats: statsStore,
      announcements: announcementStore, pending: pendingStore, requests: requestStore, catalogue: await readCatalogue()
    };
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

  if (requestUrl.pathname === '/api/pending' || requestUrl.pathname.startsWith('/api/pending/')) {
    handlePending(request, response, requestUrl).catch((error) => { if (!response.headersSent) sendJson(response, 500, { error: error.message }); });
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
    sendJson(response, 200, {
      visitors: getVisitorSummary(),
      admins: adminStore.admins.map((admin) => publicAdmin(admin, true)),
      pendingCount: pendingStore.items.filter((item) => item.status === 'pending').length,
      openRequests: requestStore.items.filter((item) => item.status === 'open').length,
      programmeNames
    });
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

initializePrivateStores().then(() => {
  server.listen(port, host, () => {
    console.log(`Administration locale : http://${host}:${port}/admin-login.html`);
    console.log('Serveur lié uniquement à cet ordinateur. Arrêt : Ctrl+C.');
    console.log(`Comptes admin locaux : ${adminStore.admins.length}; parcours disponibles : ${programmes.size}.`);
  });
}).catch((error) => {
  console.error('Impossible d’initialiser les fichiers privés d’administration:', error.message);
  process.exitCode = 1;
});