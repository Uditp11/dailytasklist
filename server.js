// Daily Tasklist — local server
// Zero external dependencies. Requires only Node.js (v14+).
// Run with: node server.js
// Then open: http://localhost:3300

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = process.env.PORT || 3300;
const DATA_DIR = path.join(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

// ---------- SEED DATA (first run only) ----------
function seedStore() {
  const store = {
    nextId: 1,
    recurring: [],   // { id, title, category, note, skipped: [dateStr,...] }
    tasksByDate: {},  // { 'YYYY-MM-DD': [task, ...] }
  };
  const addRecurring = (title, category, note) => {
    const id = store.nextId++;
    store.recurring.push({ id, title, category, note: note || null, skipped: [], startDate: null });
    return id;
  };
  // Daily habits — recur forever from here on
  addRecurring('Duolingo streak', 'habits');
  addRecurring('Clean trash', 'habits');
  addRecurring('Shower', 'habits');
  addRecurring('Workout', 'habits');

  // One-off tasks for the originally requested day
  const seedDate = '2026-07-08';
  store.tasksByDate[seedDate] = [
    mkTask(store, seedDate, 'Build a general resume for LinkedIn', 'career'),
    mkTask(store, seedDate, 'Redefine the skills section on LinkedIn', 'career'),
    mkTask(store, seedDate, 'Add all certificates to LinkedIn', 'career'),
    mkTask(store, seedDate, 'Add more projects to the resume', 'career'),
    mkTask(store, seedDate, 'Add industry-relevant certificates to LinkedIn', 'career'),
    mkTask(store, seedDate, 'Add Shree Shyam Constructions website as a project', 'project'),
    mkTask(store, seedDate, 'Study Programming Paradigms — PDF 1', 'study', 'For the exam on the 20th'),
    mkTask(store, seedDate, 'Study Programming Paradigms — PDF 2', 'study', 'For the exam on the 20th'),
    mkTask(store, seedDate, 'Watch at least 2 DataCamp videos', 'learning', null, true),
  ];
  return store;
}

function mkTask(store, date, title, category, note, dual) {
  return {
    id: store.nextId++,
    date, title, category, note: note || null,
    done: false, seconds: 0, runningSince: null,
    dual: !!dual, v1: false, v2: false,
    recurringId: null, priority: false,
  };
}

// ---------- LOAD / SAVE ----------
let store;
function loadStore() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(STORE_PATH)) {
    try {
      store = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
      return;
    } catch (e) {
      console.error('Could not parse existing store.json, starting fresh seed. Backing up old file.');
      fs.renameSync(STORE_PATH, STORE_PATH + '.corrupt-' + Date.now());
    }
  }
  store = seedStore();
  saveStore();
}
function saveStore() {
  fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
}

// ---------- HELPERS ----------
function materializeDay(date) {
  if (!store.tasksByDate[date]) store.tasksByDate[date] = [];
  const existingRecurringIds = new Set(
    store.tasksByDate[date].filter(t => t.recurringId).map(t => t.recurringId)
  );
  store.recurring.forEach(tpl => {
    if (tpl.startDate && date < tpl.startDate) return; // don't backfill before creation
    if (tpl.skipped && tpl.skipped.includes(date)) return;
    if (existingRecurringIds.has(tpl.id)) return;
    store.tasksByDate[date].push({
      id: store.nextId++,
      date, title: tpl.title, category: tpl.category, note: tpl.note || null,
      done: false, seconds: 0, runningSince: null,
      dual: false, v1: false, v2: false,
      recurringId: tpl.id, priority: false,
    });
  });
  return store.tasksByDate[date];
}

function findTask(id) {
  for (const date of Object.keys(store.tasksByDate)) {
    const list = store.tasksByDate[date];
    const idx = list.findIndex(t => t.id === id);
    if (idx !== -1) return { task: list[idx], list, idx, date };
  }
  return null;
}

function pauseIfRunning(task) {
  if (task.runningSince) {
    const elapsed = Math.round((Date.now() - task.runningSince) / 1000);
    task.seconds += Math.max(0, elapsed);
    task.runningSince = null;
  }
}

function pauseAnyRunningTask() {
  for (const date of Object.keys(store.tasksByDate)) {
    for (const t of store.tasksByDate[date]) {
      if (t.runningSince) pauseIfRunning(t);
    }
  }
}

function sendJSON(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => { data += chunk; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function serveStatic(req, res, pathname) {
  let filePath = pathname === '/' ? '/index.html' : pathname;
  const fullPath = path.normalize(path.join(PUBLIC_DIR, filePath));
  if (!fullPath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(fullPath, (err, content) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    const ext = path.extname(fullPath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(content);
  });
}

// ---------- ANALYTICS HELPERS ----------
function computeAnalytics(range) {
  const today = new Date();
  const days = [];
  const catTotals = {};
  let streak = 0;
  let streakBroken = false;
  let bestDay = { date: null, seconds: 0 };
  let totalSeconds = 0;
  let totalTasks = 0;
  let totalDone = 0;

  for (let i = range - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const dateStr = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    const tasks = store.tasksByDate[dateStr] || [];
    const daySec = tasks.reduce((a, t) => {
      let s = t.seconds || 0;
      if (t.runningSince) s += Math.round((Date.now() - t.runningSince) / 1000);
      return a + s;
    }, 0);
    const done = tasks.filter(t => t.done).length;
    const total = tasks.length;

    // Category breakdown
    const dayCats = {};
    tasks.forEach(t => {
      let s = t.seconds || 0;
      if (t.runningSince) s += Math.round((Date.now() - t.runningSince) / 1000);
      dayCats[t.category] = (dayCats[t.category] || 0) + s;
      catTotals[t.category] = (catTotals[t.category] || 0) + s;
    });

    days.push({ date: dateStr, seconds: daySec, done, total, categories: dayCats });
    totalSeconds += daySec;
    totalTasks += total;
    totalDone += done;
    if (daySec > bestDay.seconds) bestDay = { date: dateStr, seconds: daySec };
  }

  // Compute streak (count backwards from today)
  for (let i = 0; i < range; i++) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const dateStr = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    const tasks = store.tasksByDate[dateStr] || [];
    const done = tasks.filter(t => t.done).length;
    if (done > 0) {
      streak++;
    } else if (i > 0) { // don't break streak if today has 0 (day might not be over)
      break;
    }
  }

  return { days, streak, bestDay, totalSeconds, totalTasks, totalDone, categoryTotals: catTotals };
}

// ---------- ROUTES ----------
const DATE_RE = /^\/api\/day\/(\d{4}-\d{2}-\d{2})$/;
const DATE_TASKS_RE = /^\/api\/day\/(\d{4}-\d{2}-\d{2})\/tasks$/;
const TASK_RE = /^\/api\/tasks\/(\d+)$/;
const TASK_TIMER_RE = /^\/api\/tasks\/(\d+)\/timer\/(start|pause|reset)$/;
const TASK_LOG_RE = /^\/api\/tasks\/(\d+)\/log$/;

async function handleApi(req, res, url) {
  const { pathname, searchParams } = url;
  const method = req.method;

  // GET /api/health
  if (method === 'GET' && pathname === '/api/health') {
    return sendJSON(res, 200, { ok: true, mode: 'server' });
  }

  // GET /api/day/:date  -> materialize + return
  let m;
  if (method === 'GET' && (m = pathname.match(DATE_RE))) {
    const date = m[1];
    const tasks = materializeDay(date);
    saveStore();
    return sendJSON(res, 200, { date, tasks });
  }

  // POST /api/day/:date/tasks -> create task
  if (method === 'POST' && (m = pathname.match(DATE_TASKS_RE))) {
    const date = m[1];
    const body = await readBody(req);
    if (!body.title || !body.title.trim()) return sendJSON(res, 400, { error: 'Title is required' });
    const category = body.category && ['career', 'project', 'study', 'learning', 'habits', 'other'].includes(body.category)
      ? body.category : 'other';
    if (!store.tasksByDate[date]) store.tasksByDate[date] = [];
    let task;
    if (body.recurring) {
      const tplId = (() => {
        const id = store.nextId++;
        store.recurring.push({ id, title: body.title.trim(), category, note: body.note || null, skipped: [], startDate: date });
        return id;
      })();
      task = {
        id: store.nextId++, date, title: body.title.trim(), category, note: body.note || null,
        done: !!body.done, seconds: Number(body.seconds) || 0, runningSince: null,
        dual: false, v1: false, v2: false,
        recurringId: tplId, priority: !!body.priority,
      };
    } else {
      task = mkTask(store, date, body.title.trim(), category, body.note);
      if (body.done) task.done = true;
      if (body.seconds) task.seconds = Number(body.seconds);
      if (body.priority) task.priority = true;
    }
    store.tasksByDate[date].push(task);
    saveStore();
    return sendJSON(res, 201, task);
  }

  // PATCH /api/tasks/:id
  if (method === 'PATCH' && (m = pathname.match(TASK_RE))) {
    const id = Number(m[1]);
    const found = findTask(id);
    if (!found) return sendJSON(res, 404, { error: 'Task not found' });
    const body = await readBody(req);
    const { task } = found;
    if (typeof body.done === 'boolean') {
      task.done = body.done;
      if (task.done) pauseIfRunning(task);
    }
    if (typeof body.title === 'string' && body.title.trim()) task.title = body.title.trim();
    if (typeof body.note === 'string') task.note = body.note;
    if (typeof body.category === 'string') task.category = body.category;
    if (typeof body.v1 === 'boolean') task.v1 = body.v1;
    if (typeof body.v2 === 'boolean') task.v2 = body.v2;
    if (typeof body.priority === 'boolean') task.priority = body.priority;
    if (task.dual && task.v1 && task.v2) { task.done = true; pauseIfRunning(task); }
    saveStore();
    return sendJSON(res, 200, task);
  }

  // DELETE /api/tasks/:id?scope=day|all
  if (method === 'DELETE' && (m = pathname.match(TASK_RE))) {
    const id = Number(m[1]);
    const found = findTask(id);
    if (!found) return sendJSON(res, 404, { error: 'Task not found' });
    const scope = searchParams.get('scope') || 'day';
    const { task, list, idx, date } = found;
    list.splice(idx, 1);
    if (task.recurringId) {
      const tpl = store.recurring.find(r => r.id === task.recurringId);
      if (scope === 'all') {
        store.recurring = store.recurring.filter(r => r.id !== task.recurringId);
      } else if (tpl) {
        tpl.skipped = tpl.skipped || [];
        if (!tpl.skipped.includes(date)) tpl.skipped.push(date);
      }
    }
    saveStore();
    return sendJSON(res, 200, { ok: true });
  }

  // POST /api/tasks/:id/timer/:action
  if (method === 'POST' && (m = pathname.match(TASK_TIMER_RE))) {
    const id = Number(m[1]);
    const action = m[2];
    const found = findTask(id);
    if (!found) return sendJSON(res, 404, { error: 'Task not found' });
    const { task } = found;
    if (action === 'start') {
      if (!task.runningSince) {
        pauseAnyRunningTask();
        task.runningSince = Date.now();
      }
    } else if (action === 'pause') {
      pauseIfRunning(task);
    } else if (action === 'reset') {
      if (!task.runningSince) task.seconds = 0;
    }
    saveStore();
    return sendJSON(res, 200, task);
  }

  // POST /api/tasks/:id/log — add past time
  if (method === 'POST' && (m = pathname.match(TASK_LOG_RE))) {
    const id = Number(m[1]);
    const found = findTask(id);
    if (!found) return sendJSON(res, 404, { error: 'Task not found' });
    const body = await readBody(req);
    const hours = Math.max(0, Number(body.hours) || 0);
    const minutes = Math.max(0, Number(body.minutes) || 0);
    const addSec = hours * 3600 + minutes * 60;
    found.task.seconds += addSec;
    saveStore();
    return sendJSON(res, 200, found.task);
  }

  // GET /api/history?dates=2026-07-01,2026-07-02
  if (method === 'GET' && pathname === '/api/history') {
    const datesParam = searchParams.get('dates') || '';
    const dates = datesParam.split(',').map(s => s.trim()).filter(Boolean);
    const result = dates.map(date => {
      const tasks = store.tasksByDate[date] || [];
      const seconds = tasks.reduce((a, t) => a + t.seconds + (t.runningSince ? Math.round((Date.now() - t.runningSince) / 1000) : 0), 0);
      const done = tasks.filter(t => t.done).length;
      return { date, done, total: tasks.length, seconds };
    });
    return sendJSON(res, 200, result);
  }

  // GET /api/analytics?range=30
  if (method === 'GET' && pathname === '/api/analytics') {
    const range = Math.min(90, Math.max(7, Number(searchParams.get('range')) || 30));
    const data = computeAnalytics(range);
    return sendJSON(res, 200, data);
  }

  // GET /api/export
  if (method === 'GET' && pathname === '/api/export') {
    return sendJSON(res, 200, store);
  }

  // POST /api/import
  if (method === 'POST' && pathname === '/api/import') {
    const body = await readBody(req);
    if (!body.tasksByDate || typeof body.nextId !== 'number') {
      return sendJSON(res, 400, { error: 'Invalid store format' });
    }
    store = body;
    saveStore();
    return sendJSON(res, 200, { ok: true });
  }

  sendJSON(res, 404, { error: 'Unknown API route' });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else {
      serveStatic(req, res, url.pathname);
    }
  } catch (err) {
    console.error(err);
    sendJSON(res, 500, { error: 'Internal error', message: err.message });
  }
});

loadStore();
server.listen(PORT, () => {
  console.log(`\n  Daily Tasklist is running.\n  Open http://localhost:${PORT} in your browser.\n  Data is saved to ${STORE_PATH}\n  Press Ctrl+C to stop.\n`);
});
