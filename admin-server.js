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
const resourceTypes = new Set(['cours', 'td', 'tp', 'examen', 'video']);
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
  '.webp': 'image/webp'
};

let uploadQueue = Promise.resolve();
const sessions = new Map();
const loginAttempts = new Map();
let adminStore;
let activityStore;
let visitorStore;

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
    approvedAt: admin.approvedAt || null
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
    pageViews: allPageViews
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
        id: randomUUID(), username, ...passwordRecord, role: 'programme', programme, status: 'pending',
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
          id: randomUUID(), username, ...makePasswordRecord(password), role: 'programme', programme,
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
      if (newPassword && newPassword.length < 12) {
        sendJson(response, 400, { error: 'Le nouveau mot de passe doit contenir au moins 12 caractères.' });
        return;
      }
    }
    const previousUsername = admin.username;
    admin.username = newUsername;
    admin.profile = { fullName, age, nin };
    if (newPassword) Object.assign(admin, makePasswordRecord(newPassword));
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
    const validPassword = account
      ? verifyPassword(credentials.password, account.passwordSalt, account.passwordHash)
      : (scryptSync(String(credentials.password || ''), adminPasswordSalt, adminPasswordHash.length), false);
    if (!account || !validPassword || account.status !== 'approved') {
      registerFailedLogin(clientAddress);
      const message = account && validPassword && account.status === 'pending' ? 'Ce compte attend encore l’approbation du principal.'
        : account && validPassword && account.status === 'revoked' ? 'Cet accès a été révoqué par l’administrateur principal.'
        : 'Identifiant ou mot de passe incorrect.';
      sendJson(response, 401, { error: message });
      return;
    }

    loginAttempts.delete(clientAddress);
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
    && !(pathname === '/api/resources' && ['POST', 'DELETE'].includes(request.method))
    && !(pathname === '/api/admins' || pathname.startsWith('/api/admins/'))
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
    if (catalogue.some((resource) => resource.href === href)) {
      sendJson(response, 409, { error: 'Un fichier portant ce nom existe déjà dans cette rubrique.' });
      request.resume();
      return;
    }

    await fs.mkdir(folderPath, { recursive: true });
    await receiveUpload(request, targetPath);
    const resource = { title, module: moduleName, category, type, programme, semester, description, file, href };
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
    response.writeHead(200, headers);
    if (request.method === 'HEAD') {
      response.end();
      return;
    }
    createReadStream(resolvedPath).pipe(response);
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
      sendJson(response, 200, visible);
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