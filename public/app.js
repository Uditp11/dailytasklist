(function(){
  'use strict';

  // ===== CONSTANTS =====
  const categories = {
    career:   { label: 'Career', color: 'var(--c-career)',   hex: '#6c93ff' },
    project:  { label: 'Project', color: 'var(--c-project)', hex: '#a78bfa' },
    study:    { label: 'Study', color: 'var(--c-study)',     hex: '#f0b429' },
    learning: { label: 'Learning', color: 'var(--c-learning)', hex: '#45c4b0' },
    habits:   { label: 'Daily basics', color: 'var(--c-habits)', hex: '#f1748c' },
    other:    { label: 'Other', color: 'var(--c-other)',     hex: '#9aa3b5' },
  };

  const ICONS = {
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="#1a1206" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12l5 5L20 6"/></svg>',
    play:  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5l12 7-12 7V5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
    reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 3v5h5"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13"/><path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
    star:  '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
    starEmpty: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
  };

  // ===== STATE =====
  let currentDate = todayStr(0);
  let dayData = { date: currentDate, tasks: [] };
  let filter = 'all';
  let currentView = 'tasks';
  let pendingDeleteId = null;
  let pendingLogTimeId = null;
  let useServer = false;
  let analyticsRange = 14;
  let chartInstances = {};

  // ===== DATE HELPERS =====
  function pad(n){ return String(n).padStart(2,'0'); }
  function toDateStr(d){ return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; }
  function todayStr(offsetDays){
    const d = new Date();
    d.setDate(d.getDate() + (offsetDays||0));
    return toDateStr(d);
  }
  function parseDate(str){
    const [y,m,dd] = str.split('-').map(Number);
    return new Date(y, m-1, dd);
  }
  function shiftDate(str, delta){
    const d = parseDate(str);
    d.setDate(d.getDate()+delta);
    return toDateStr(d);
  }
  function friendlyHeading(str){
    const d = parseDate(str);
    const today = todayStr(0), tomorrow = todayStr(1), yesterday = todayStr(-1);
    const base = d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    if(str === today) return `Today — ${base}`;
    if(str === tomorrow) return `Tomorrow — ${base}`;
    if(str === yesterday) return `Yesterday — ${base}`;
    return base;
  }
  function fmt(seconds){
    seconds = Math.max(0, Math.floor(seconds));
    const h = pad(Math.floor(seconds/3600));
    const m = pad(Math.floor((seconds%3600)/60));
    const s = pad(seconds%60);
    return `${h}:${m}:${s}`;
  }
  function fmtHours(seconds){
    const h = seconds / 3600;
    if(h >= 10) return Math.round(h) + 'h';
    if(h >= 1) return h.toFixed(1) + 'h';
    const m = Math.round(seconds / 60);
    return m + 'm';
  }

  // ===== LOCAL STORAGE LAYER =====
  const LOCAL_KEY = 'dailytasklist_store';

  function getLocalStore(){
    const raw = localStorage.getItem(LOCAL_KEY);
    if(raw){
      try { return JSON.parse(raw); } catch(e) { /* corrupted */ }
    }
    return { nextId: 1, recurring: [], tasksByDate: {} };
  }

  function saveLocalStore(store){
    localStorage.setItem(LOCAL_KEY, JSON.stringify(store));
  }

  function localMaterialize(store, date){
    if(!store.tasksByDate[date]) store.tasksByDate[date] = [];
    const existing = new Set(store.tasksByDate[date].filter(t => t.recurringId).map(t => t.recurringId));
    (store.recurring || []).forEach(tpl => {
      if(tpl.startDate && date < tpl.startDate) return;
      if(tpl.skipped && tpl.skipped.includes(date)) return;
      if(existing.has(tpl.id)) return;
      store.tasksByDate[date].push({
        id: store.nextId++, date, title: tpl.title, category: tpl.category, note: tpl.note || null,
        done: false, seconds: 0, runningSince: null, dual: false, v1: false, v2: false,
        recurringId: tpl.id, priority: false,
      });
    });
    return store.tasksByDate[date];
  }

  function localFindTask(store, id){
    for(const date of Object.keys(store.tasksByDate)){
      const list = store.tasksByDate[date];
      const idx = list.findIndex(t => t.id === id);
      if(idx !== -1) return { task: list[idx], list, idx, date };
    }
    return null;
  }

  function localPauseIfRunning(task){
    if(task.runningSince){
      task.seconds += Math.max(0, Math.round((Date.now() - task.runningSince) / 1000));
      task.runningSince = null;
    }
  }

  function localPauseAll(store){
    for(const date of Object.keys(store.tasksByDate)){
      for(const t of store.tasksByDate[date]){
        if(t.runningSince) localPauseIfRunning(t);
      }
    }
  }

  // ===== SERVER API =====
  async function serverApi(path, opts){
    const res = await fetch(path, Object.assign({ headers: { 'Content-Type': 'application/json' } }, opts));
    if(!res.ok){
      const err = await res.json().catch(()=>({error:'Request failed'}));
      throw new Error(err.error || 'Request failed');
    }
    return res.status === 204 ? null : res.json();
  }

  // ===== UNIFIED DATA LAYER =====
  const Data = {
    async loadDay(date){
      if(useServer) return serverApi(`/api/day/${date}`);
      const store = getLocalStore();
      const tasks = localMaterialize(store, date);
      saveLocalStore(store);
      return { date, tasks };
    },

    async createTask(date, body){
      if(useServer) return serverApi(`/api/day/${date}/tasks`, { method:'POST', body: JSON.stringify(body) });
      const store = getLocalStore();
      if(!store.tasksByDate[date]) store.tasksByDate[date] = [];
      const cat = body.category || 'other';
      let task;
      if(body.recurring){
        const tplId = store.nextId++;
        store.recurring.push({ id: tplId, title: body.title, category: cat, note: body.note || null, skipped: [], startDate: date });
        task = { id: store.nextId++, date, title: body.title, category: cat, note: body.note||null,
          done: !!body.done, seconds: Number(body.seconds)||0, runningSince: null,
          dual: false, v1: false, v2: false, recurringId: tplId, priority: !!body.priority };
      } else {
        task = { id: store.nextId++, date, title: body.title, category: cat, note: body.note||null,
          done: !!body.done, seconds: Number(body.seconds)||0, runningSince: null,
          dual: false, v1: false, v2: false, recurringId: null, priority: !!body.priority };
      }
      store.tasksByDate[date].push(task);
      saveLocalStore(store);
      return task;
    },

    async updateTask(id, body){
      if(useServer) return serverApi(`/api/tasks/${id}`, { method:'PATCH', body: JSON.stringify(body) });
      const store = getLocalStore();
      const found = localFindTask(store, id);
      if(!found) throw new Error('Task not found');
      const { task } = found;
      if(typeof body.done === 'boolean'){ task.done = body.done; if(task.done) localPauseIfRunning(task); }
      if(typeof body.title === 'string' && body.title.trim()) task.title = body.title.trim();
      if(typeof body.note === 'string') task.note = body.note;
      if(typeof body.category === 'string') task.category = body.category;
      if(typeof body.v1 === 'boolean') task.v1 = body.v1;
      if(typeof body.v2 === 'boolean') task.v2 = body.v2;
      if(typeof body.priority === 'boolean') task.priority = body.priority;
      if(task.dual && task.v1 && task.v2){ task.done = true; localPauseIfRunning(task); }
      saveLocalStore(store);
      return task;
    },

    async deleteTask(id, scope){
      if(useServer) return serverApi(`/api/tasks/${id}?scope=${scope}`, { method:'DELETE' });
      const store = getLocalStore();
      const found = localFindTask(store, id);
      if(!found) throw new Error('Task not found');
      found.list.splice(found.idx, 1);
      if(found.task.recurringId){
        if(scope === 'all'){
          store.recurring = store.recurring.filter(r => r.id !== found.task.recurringId);
        } else {
          const tpl = store.recurring.find(r => r.id === found.task.recurringId);
          if(tpl){ tpl.skipped = tpl.skipped || []; if(!tpl.skipped.includes(found.date)) tpl.skipped.push(found.date); }
        }
      }
      saveLocalStore(store);
      return { ok: true };
    },

    async timerAction(id, action){
      if(useServer) return serverApi(`/api/tasks/${id}/timer/${action}`, { method:'POST' });
      const store = getLocalStore();
      const found = localFindTask(store, id);
      if(!found) throw new Error('Task not found');
      const { task } = found;
      if(action === 'start'){
        if(!task.runningSince){ localPauseAll(store); task.runningSince = Date.now(); }
      } else if(action === 'pause'){
        localPauseIfRunning(task);
      } else if(action === 'reset'){
        if(!task.runningSince) task.seconds = 0;
      }
      saveLocalStore(store);
      return task;
    },

    async logTime(id, hours, minutes){
      if(useServer) return serverApi(`/api/tasks/${id}/log`, { method:'POST', body: JSON.stringify({ hours, minutes }) });
      const store = getLocalStore();
      const found = localFindTask(store, id);
      if(!found) throw new Error('Task not found');
      found.task.seconds += Math.max(0, hours) * 3600 + Math.max(0, minutes) * 60;
      saveLocalStore(store);
      return found.task;
    },

    async getHistory(dates){
      if(useServer) return serverApi(`/api/history?dates=${dates.join(',')}`);
      const store = getLocalStore();
      return dates.map(date => {
        const tasks = store.tasksByDate[date] || [];
        const seconds = tasks.reduce((a,t) => a + (t.seconds||0) + (t.runningSince ? Math.round((Date.now()-t.runningSince)/1000) : 0), 0);
        const done = tasks.filter(t => t.done).length;
        return { date, done, total: tasks.length, seconds };
      });
    },

    async getAnalytics(range){
      if(useServer) return serverApi(`/api/analytics?range=${range}`);
      const store = getLocalStore();
      const today = new Date();
      const days = [];
      const catTotals = {};
      let totalSeconds = 0, totalTasks = 0, totalDone = 0;
      let bestDay = { date: null, seconds: 0 };

      for(let i = range-1; i >= 0; i--){
        const d = new Date(today); d.setDate(d.getDate()-i);
        const dateStr = toDateStr(d);
        const tasks = store.tasksByDate[dateStr] || [];
        const daySec = tasks.reduce((a,t) => {
          let s = t.seconds||0;
          if(t.runningSince) s += Math.round((Date.now()-t.runningSince)/1000);
          return a+s;
        }, 0);
        const done = tasks.filter(t => t.done).length;
        const dayCats = {};
        tasks.forEach(t => {
          let s = t.seconds||0;
          if(t.runningSince) s += Math.round((Date.now()-t.runningSince)/1000);
          dayCats[t.category] = (dayCats[t.category]||0) + s;
          catTotals[t.category] = (catTotals[t.category]||0) + s;
        });
        days.push({ date: dateStr, seconds: daySec, done, total: tasks.length, categories: dayCats });
        totalSeconds += daySec; totalTasks += tasks.length; totalDone += done;
        if(daySec > bestDay.seconds) bestDay = { date: dateStr, seconds: daySec };
      }

      // Streak
      let streak = 0;
      for(let i = 0; i < range; i++){
        const d = new Date(today); d.setDate(d.getDate()-i);
        const dateStr = toDateStr(d);
        const tasks = store.tasksByDate[dateStr] || [];
        if(tasks.filter(t => t.done).length > 0) streak++;
        else if(i > 0) break;
      }

      return { days, streak, bestDay, totalSeconds, totalTasks, totalDone, categoryTotals: catTotals };
    },

    async exportData(){
      if(useServer) return serverApi('/api/export');
      return getLocalStore();
    },

    async importData(data){
      if(useServer) return serverApi('/api/import', { method:'POST', body: JSON.stringify(data) });
      saveLocalStore(data);
      return { ok: true };
    }
  };

  // ===== TOAST =====
  let toastTimer;
  function showToast(msg){
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    requestAnimationFrame(() => el.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => el.classList.add('hidden'), 300);
    }, 2500);
  }

  // ===== RENDER: TASKS VIEW =====
  function liveSeconds(t){
    return (t.seconds||0) + (t.runningSince ? Math.floor((Date.now() - t.runningSince)/1000) : 0);
  }

  function render(){
    document.getElementById('dateHeading').textContent = friendlyHeading(currentDate);
    document.getElementById('datePicker').value = currentDate;
    renderFilters();
    renderSections();
    renderDial();
    renderTotal();
    renderFooter();
  }

  function renderFilters(){
    const el = document.getElementById('filters');
    const present = new Set(dayData.tasks.map(t=>t.category));
    const cats = ['all', ...Object.keys(categories).filter(c => present.has(c))];
    el.innerHTML = cats.map(c => {
      const active = filter === c ? 'active' : '';
      const label = c === 'all' ? 'All tasks' : categories[c].label;
      const sw = c === 'all' ? '' : `<span class="sw" style="background:${categories[c].color}"></span>`;
      return `<button class="chip ${active}" data-filter="${c}">${sw}${label}</button>`;
    }).join('');
    el.querySelectorAll('.chip').forEach(btn=>{
      btn.addEventListener('click', ()=>{ filter = btn.dataset.filter; render(); });
    });
  }

  function renderSections(){
    const el = document.getElementById('sections');
    const empty = document.getElementById('emptyState');
    if(dayData.tasks.length === 0){
      el.innerHTML = '';
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');
    const cats = Object.keys(categories).filter(c => filter === 'all' || filter === c);
    el.innerHTML = cats.map(cat => {
      let tasks = dayData.tasks.filter(t => t.category === cat);
      if(!tasks.length) return '';
      // Sort: priority first, then by id
      tasks.sort((a,b) => (b.priority?1:0)-(a.priority?1:0) || a.id - b.id);
      const doneIn = tasks.filter(t=>t.done).length;
      return `
        <div class="section">
          <div class="section-head">
            <span class="bar" style="background:${categories[cat].color}"></span>
            <h2>${categories[cat].label}</h2>
            <span class="count">${doneIn}/${tasks.length}</span>
          </div>
          ${tasks.map(cardHTML).join('')}
        </div>`;
    }).join('');
    bindCardEvents();
  }

  function cardHTML(t){
    const isActive = !!t.runningSince;
    const catColor = categories[t.category] ? categories[t.category].color : 'var(--c-other)';
    const dual = t.dual ? `
      <button class="pill ${t.v1?'on':''}" data-pill="${t.id}-1">Video 1</button>
      <button class="pill ${t.v2?'on':''}" data-pill="${t.id}-2">Video 2</button>` : '';
    const noteEl = t.note ? `<span class="note">${escapeHTML(t.note)}</span>` : '';
    const recurEl = t.recurringId ? `<span class="recur-badge">↻ repeats daily</span>` : '';
    const canReset = (t.seconds||0) > 0 && !t.runningSince;
    const priClass = t.priority ? 'priority' : '';
    return `
      <div class="card ${t.done?'done':''} ${isActive?'active':''} ${priClass}" style="border-left-color:${t.done?'var(--border)':catColor}" data-card="${t.id}">
        <button class="check ${t.done?'checked':''}" data-check="${t.id}" aria-label="Mark task done">${ICONS.check}</button>
        <div class="card-body">
          <p class="card-title">${escapeHTML(t.title)}</p>
          <div class="card-meta">
            <span class="tag" style="background:color-mix(in srgb, ${catColor} 18%, transparent); color:${catColor}"><span class="sw" style="background:${catColor}"></span>${categories[t.category] ? categories[t.category].label : 'Other'}</span>
            ${noteEl}
            ${recurEl}
            ${dual}
          </div>
        </div>
        <div class="card-controls">
          ${isActive ? '<span class="status-dot"></span>' : ''}
          <span class="timer" id="timer-${t.id}">${fmt(liveSeconds(t))}</span>
          <button class="btn-icon log-time-btn" data-logtime="${t.id}" aria-label="Log past time" title="Log past time">${ICONS.clock}</button>
          <button class="btn-icon star-btn ${t.priority?'on':''}" data-star="${t.id}" aria-label="Toggle priority" title="Toggle priority">${t.priority ? ICONS.star : ICONS.starEmpty}</button>
          <button class="btn-icon reset ${canReset?'':'hidden'}" data-reset="${t.id}" aria-label="Reset timer">${ICONS.reset}</button>
          <button class="btn-icon ${isActive?'':'play'}" data-toggle="${t.id}" aria-label="${isActive?'Pause timer':'Start timer'}">${isActive?ICONS.pause:ICONS.play}</button>
          <button class="btn-icon danger" data-delete="${t.id}" aria-label="Delete task">${ICONS.trash}</button>
        </div>
      </div>`;
  }

  function escapeHTML(str){
    const d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
  }

  function bindCardEvents(){
    document.querySelectorAll('[data-check]').forEach(b=>{
      b.addEventListener('click', ()=> toggleDone(Number(b.dataset.check)));
    });
    document.querySelectorAll('[data-toggle]').forEach(b=>{
      b.addEventListener('click', ()=> toggleTimer(Number(b.dataset.toggle)));
    });
    document.querySelectorAll('[data-reset]').forEach(b=>{
      b.addEventListener('click', ()=> resetTimer(Number(b.dataset.reset)));
    });
    document.querySelectorAll('[data-delete]').forEach(b=>{
      b.addEventListener('click', ()=> requestDelete(Number(b.dataset.delete)));
    });
    document.querySelectorAll('[data-logtime]').forEach(b=>{
      b.addEventListener('click', ()=> openLogTime(Number(b.dataset.logtime)));
    });
    document.querySelectorAll('[data-star]').forEach(b=>{
      b.addEventListener('click', ()=> togglePriority(Number(b.dataset.star)));
    });
    document.querySelectorAll('[data-pill]').forEach(b=>{
      b.addEventListener('click', async ()=>{
        const [id, n] = b.dataset.pill.split('-').map(Number);
        const t = dayData.tasks.find(x=>x.id===id);
        const field = n===1 ? 'v1' : 'v2';
        await Data.updateTask(id, { [field]: !t[field] });
        await loadDay(currentDate);
      });
    });
  }

  function renderDial(){
    const total = dayData.tasks.length;
    const done = dayData.tasks.filter(t=>t.done).length;
    const circumference = 314.16;
    const offset = total ? circumference - (done/total)*circumference : circumference;
    document.getElementById('dialProgress').setAttribute('stroke-dashoffset', offset);
    document.getElementById('fracText').textContent = `${done}/${total}`;
  }

  function renderTotal(){
    const total = dayData.tasks.reduce((a,t)=>a+liveSeconds(t),0);
    const anyRunning = dayData.tasks.some(t=>t.runningSince);
    const el = document.getElementById('totalTime');
    el.textContent = fmt(total);
    el.className = 'val' + (anyRunning ? ' running' : '');
  }

  const FOOTER_MSGS = [
    "One task at a time. Start the clock and go.",
    "Momentum beats motivation. Keep the clock running.",
    "Halfway's a real place. You're in it.",
    "Down to the last few — finish strong.",
    "Every task down. That's a full day of work.",
  ];
  function renderFooter(){
    const total = dayData.tasks.length;
    const done = dayData.tasks.filter(t=>t.done).length;
    const el = document.getElementById('footerMsg');
    if(total === 0) el.textContent = "Add your first task for this day above.";
    else if(done === 0) el.textContent = FOOTER_MSGS[0];
    else if(done === total) el.textContent = FOOTER_MSGS[4];
    else if(done >= total*0.75) el.textContent = FOOTER_MSGS[3];
    else if(done >= total*0.4) el.textContent = FOOTER_MSGS[2];
    else el.textContent = FOOTER_MSGS[1];
  }

  // ===== ACTIONS =====
  async function loadDay(date){
    dayData = await Data.loadDay(date);
    render();
  }

  async function toggleDone(id){
    const t = dayData.tasks.find(x=>x.id===id);
    await Data.updateTask(id, { done: !t.done });
    await loadDay(currentDate);
    refreshStreak();
  }

  async function toggleTimer(id){
    const t = dayData.tasks.find(x=>x.id===id);
    const action = t.runningSince ? 'pause' : 'start';
    await Data.timerAction(id, action);
    await loadDay(currentDate);
  }

  async function resetTimer(id){
    await Data.timerAction(id, 'reset');
    await loadDay(currentDate);
  }

  async function togglePriority(id){
    const t = dayData.tasks.find(x=>x.id===id);
    await Data.updateTask(id, { priority: !t.priority });
    await loadDay(currentDate);
    showToast(t.priority ? 'Priority removed' : '⭐ Marked as priority');
  }

  function requestDelete(id){
    const t = dayData.tasks.find(x=>x.id===id);
    if(t.recurringId){
      pendingDeleteId = id;
      document.getElementById('scopeModal').classList.remove('hidden');
    } else {
      if(confirm(`Delete "${t.title}"?`)) doDelete(id, 'day');
    }
  }
  async function doDelete(id, scope){
    await Data.deleteTask(id, scope);
    await loadDay(currentDate);
    refreshHistory();
    showToast('Task deleted');
  }

  // ===== LOG TIME =====
  function openLogTime(id){
    pendingLogTimeId = id;
    document.getElementById('logHours').value = '';
    document.getElementById('logMinutes').value = '';
    document.getElementById('logTimeModal').classList.remove('hidden');
    document.getElementById('logHours').focus();
  }

  async function saveLogTime(){
    if(pendingLogTimeId == null) return;
    const hours = Math.max(0, parseInt(document.getElementById('logHours').value) || 0);
    const minutes = Math.max(0, parseInt(document.getElementById('logMinutes').value) || 0);
    if(hours === 0 && minutes === 0){
      document.getElementById('logHours').focus();
      return;
    }
    await Data.logTime(pendingLogTimeId, hours, minutes);
    document.getElementById('logTimeModal').classList.add('hidden');
    pendingLogTimeId = null;
    await loadDay(currentDate);
    refreshHistory();
    showToast(`⏱️ Added ${hours}h ${minutes}m`);
  }

  // ===== NAV =====
  async function goto(date){
    currentDate = date;
    await loadDay(currentDate);
    refreshHistory();
  }

  // ===== HISTORY (7-day bars) =====
  async function refreshHistory(){
    const dates = [];
    for(let i=6;i>=0;i--) dates.push(todayStr(-i));
    const data = await Data.getHistory(dates);
    const max = Math.max(1, ...data.map(d=>d.seconds));
    const today = todayStr(0);
    const el = document.getElementById('historyBars');
    el.innerHTML = data.map(d => {
      const heightPct = Math.max(3, (d.seconds/max)*100);
      const label = parseDate(d.date).toLocaleDateString(undefined,{ weekday:'short' });
      const isToday = d.date === today ? 'is-today' : '';
      return `
        <div class="history-bar-wrap ${isToday}" title="${d.date}: ${fmt(d.seconds)}, ${d.done}/${d.total} done" data-histdate="${d.date}">
          <div class="history-bar" style="height:${heightPct}%"></div>
          <div class="history-label">${label}</div>
        </div>`;
    }).join('');
    // Click to navigate
    el.querySelectorAll('[data-histdate]').forEach(w => {
      w.addEventListener('click', () => goto(w.dataset.histdate));
    });
  }

  // ===== STREAK BADGE =====
  async function refreshStreak(){
    try{
      const analytics = await Data.getAnalytics(30);
      document.getElementById('streakCount').textContent = analytics.streak;
      const badge = document.getElementById('streakBadge');
      if(analytics.streak > 0){
        badge.style.display = 'flex';
      } else {
        badge.style.display = 'flex'; // still show, just 0
      }
    } catch(e){ /* ignore */ }
  }

  // ===== TAB SWITCHING =====
  function switchView(view){
    currentView = view;
    document.querySelectorAll('.tab').forEach(t => {
      t.classList.toggle('active', t.dataset.tab === view);
    });
    document.getElementById('tasksView').classList.toggle('hidden', view !== 'tasks');
    document.getElementById('analyticsView').classList.toggle('hidden', view !== 'analytics');
    if(view === 'analytics') refreshAnalytics();
  }

  // ===== ANALYTICS =====
  async function refreshAnalytics(){
    try{
      const data = await Data.getAnalytics(analyticsRange);
      renderStats(data);
      renderHeatmap(data);
      renderDailyHoursChart(data);
      renderCategoryChart(data);
      renderCompletionChart(data);
    } catch(e){
      console.error('Analytics error:', e);
    }
  }

  function renderStats(data){
    document.getElementById('analyticsStreak').textContent = data.streak;
    document.getElementById('analyticsTotalHours').textContent = fmtHours(data.totalSeconds);
    const avgSec = data.days.length > 0 ? data.totalSeconds / data.days.length : 0;
    document.getElementById('analyticsAvgHours').textContent = fmtHours(avgSec);
    if(data.bestDay.date){
      const d = parseDate(data.bestDay.date);
      document.getElementById('analyticsBestDay').textContent =
        d.toLocaleDateString(undefined, { month:'short', day:'numeric' });
    } else {
      document.getElementById('analyticsBestDay').textContent = '—';
    }
    const rate = data.totalTasks > 0 ? Math.round((data.totalDone/data.totalTasks)*100) : 0;
    document.getElementById('analyticsCompletionRate').textContent = rate + '%';
    document.getElementById('analyticsTotalTasks').textContent = data.totalDone + '/' + data.totalTasks;
  }

  function renderHeatmap(data){
    const el = document.getElementById('heatmapGrid');
    const maxSec = Math.max(1, ...data.days.map(d => d.seconds));
    el.innerHTML = data.days.map(d => {
      const ratio = d.seconds / maxSec;
      let level = 0;
      if(ratio > 0.75) level = 4;
      else if(ratio > 0.5) level = 3;
      else if(ratio > 0.2) level = 2;
      else if(ratio > 0) level = 1;
      const dd = parseDate(d.date);
      const label = dd.toLocaleDateString(undefined, { month:'short', day:'numeric', weekday:'short' });
      return `<span class="heatmap-cell" style="background:var(--heat-${level})" title="${label}: ${fmtHours(d.seconds)}"></span>`;
    }).join('');
  }

  function renderDailyHoursChart(data){
    const ctx = document.getElementById('chartDailyHours');
    if(!ctx || typeof Chart === 'undefined') return;
    if(chartInstances.dailyHours) chartInstances.dailyHours.destroy();

    const labels = data.days.map(d => {
      const dd = parseDate(d.date);
      return dd.toLocaleDateString(undefined, { month:'short', day:'numeric' });
    });
    const values = data.days.map(d => +(d.seconds/3600).toFixed(2));

    chartInstances.dailyHours = new Chart(ctx, {
      type: 'line',
      data: {
        labels,
        datasets: [{
          label: 'Hours',
          data: values,
          borderColor: '#e8a33d',
          backgroundColor: 'rgba(232,163,61,0.08)',
          fill: true,
          tension: 0.4,
          pointBackgroundColor: '#e8a33d',
          pointBorderColor: '#e8a33d',
          pointRadius: 3,
          pointHoverRadius: 6,
          borderWidth: 2.5,
        }]
      },
      options: chartOptions('Hours logged per day'),
    });
  }

  function renderCategoryChart(data){
    const ctx = document.getElementById('chartCategory');
    if(!ctx || typeof Chart === 'undefined') return;
    if(chartInstances.category) chartInstances.category.destroy();

    const catKeys = Object.keys(data.categoryTotals || {}).filter(k => data.categoryTotals[k] > 0);
    if(catKeys.length === 0){
      // Show empty state
      if(chartInstances.category) chartInstances.category.destroy();
      return;
    }
    const labels = catKeys.map(k => categories[k] ? categories[k].label : k);
    const values = catKeys.map(k => +(data.categoryTotals[k]/3600).toFixed(2));
    const colors = catKeys.map(k => categories[k] ? categories[k].hex : '#9aa3b5');

    chartInstances.category = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels,
        datasets: [{
          data: values,
          backgroundColor: colors,
          borderColor: '#141820',
          borderWidth: 3,
          hoverBorderColor: '#141820',
          hoverOffset: 6,
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '62%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: '#8d94a6',
              font: { family: "'JetBrains Mono', monospace", size: 11 },
              padding: 14,
              usePointStyle: true,
              pointStyleWidth: 8,
            }
          },
          tooltip: {
            backgroundColor: '#1c2230',
            titleColor: '#edeff3',
            bodyColor: '#8d94a6',
            borderColor: '#2b3242',
            borderWidth: 1,
            titleFont: { family: "'Space Grotesk', sans-serif", weight: 600 },
            bodyFont: { family: "'JetBrains Mono', monospace", size: 11 },
            padding: 10,
            cornerRadius: 8,
            callbacks: {
              label: function(ctx){ return ctx.label + ': ' + ctx.parsed.toFixed(1) + 'h'; }
            }
          }
        }
      }
    });
  }

  function renderCompletionChart(data){
    const ctx = document.getElementById('chartCompletion');
    if(!ctx || typeof Chart === 'undefined') return;
    if(chartInstances.completion) chartInstances.completion.destroy();

    const labels = data.days.map(d => {
      const dd = parseDate(d.date);
      return dd.toLocaleDateString(undefined, { month:'short', day:'numeric' });
    });
    const doneValues = data.days.map(d => d.done);
    const remainingValues = data.days.map(d => Math.max(0, d.total - d.done));

    chartInstances.completion = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Done',
            data: doneValues,
            backgroundColor: 'rgba(232,163,61,0.7)',
            borderRadius: 4,
            borderSkipped: false,
          },
          {
            label: 'Remaining',
            data: remainingValues,
            backgroundColor: 'rgba(43,50,66,0.6)',
            borderRadius: 4,
            borderSkipped: false,
          }
        ]
      },
      options: {
        ...chartOptions('Tasks completed vs remaining'),
        scales: {
          ...chartOptions('').scales,
          x: {
            ...chartOptions('').scales.x,
            stacked: true,
          },
          y: {
            ...chartOptions('').scales.y,
            stacked: true,
            ticks: { ...chartOptions('').scales.y.ticks, stepSize: 1 },
          }
        }
      }
    });
  }

  function chartOptions(title){
    return {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#1c2230',
          titleColor: '#edeff3',
          bodyColor: '#8d94a6',
          borderColor: '#2b3242',
          borderWidth: 1,
          titleFont: { family: "'Space Grotesk', sans-serif", weight: 600 },
          bodyFont: { family: "'JetBrains Mono', monospace", size: 11 },
          padding: 10,
          cornerRadius: 8,
        },
      },
      scales: {
        x: {
          grid: { color: 'rgba(43,50,66,0.4)', drawBorder: false },
          ticks: {
            color: '#5b6274',
            font: { family: "'JetBrains Mono', monospace", size: 10 },
            maxRotation: 45,
          },
          border: { display: false },
        },
        y: {
          grid: { color: 'rgba(43,50,66,0.3)', drawBorder: false },
          ticks: {
            color: '#5b6274',
            font: { family: "'JetBrains Mono', monospace", size: 10 },
          },
          border: { display: false },
          beginAtZero: true,
        }
      },
      animation: { duration: 600, easing: 'easeOutQuart' },
    };
  }

  // ===== EXPORT / IMPORT =====
  async function exportData(){
    try{
      const data = await Data.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dailytasklist_backup_${todayStr(0)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('💾 Data exported successfully');
    } catch(e){
      showToast('Export failed: ' + e.message);
    }
  }

  async function importData(file){
    try{
      const text = await file.text();
      const data = JSON.parse(text);
      if(!data.tasksByDate || typeof data.nextId !== 'number'){
        showToast('Invalid file format');
        return;
      }
      if(!confirm('This will replace all your current data. Continue?')) return;
      await Data.importData(data);
      await goto(currentDate);
      refreshStreak();
      showToast('✅ Data imported successfully');
    } catch(e){
      showToast('Import failed: ' + e.message);
    }
  }

  // ===== INIT / EVENTS =====
  // Navigation
  document.getElementById('prevDay').addEventListener('click', ()=> goto(shiftDate(currentDate, -1)));
  document.getElementById('nextDay').addEventListener('click', ()=> goto(shiftDate(currentDate, 1)));
  document.getElementById('gotoToday').addEventListener('click', ()=> goto(todayStr(0)));
  document.getElementById('gotoTomorrow').addEventListener('click', ()=> goto(todayStr(1)));
  document.getElementById('datePicker').addEventListener('change', (e)=> goto(e.target.value));

  // Tabs
  document.getElementById('tabTasks').addEventListener('click', ()=> switchView('tasks'));
  document.getElementById('tabAnalytics').addEventListener('click', ()=> switchView('analytics'));

  // Analytics range
  document.querySelectorAll('[data-range]').forEach(btn => {
    btn.addEventListener('click', ()=> {
      analyticsRange = Number(btn.dataset.range);
      document.querySelectorAll('[data-range]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      refreshAnalytics();
    });
  });

  // Add form
  const addForm = document.getElementById('addForm');
  document.getElementById('addTaskBtn').addEventListener('click', ()=>{
    addForm.classList.toggle('hidden');
    if(!addForm.classList.contains('hidden')) document.getElementById('newTitle').focus();
  });
  document.getElementById('cancelAdd').addEventListener('click', ()=>{
    addForm.classList.add('hidden');
    resetAddForm();
  });

  // Already completed checkbox
  document.getElementById('newCompleted').addEventListener('change', (e)=>{
    document.getElementById('completedTimeInputs').classList.toggle('hidden', !e.target.checked);
    if(e.target.checked) document.getElementById('newHours').focus();
  });

  document.getElementById('saveAdd').addEventListener('click', async ()=>{
    const title = document.getElementById('newTitle').value.trim();
    if(!title){ document.getElementById('newTitle').focus(); return; }
    const category = document.getElementById('newCategory').value;
    const note = document.getElementById('newNote').value.trim();
    const recurring = document.getElementById('newRecurring').checked;
    const completed = document.getElementById('newCompleted').checked;
    const hours = parseInt(document.getElementById('newHours').value) || 0;
    const minutes = parseInt(document.getElementById('newMinutes').value) || 0;

    const body = { title, category, note, recurring };
    if(completed){
      body.done = true;
      body.seconds = Math.max(0, hours) * 3600 + Math.max(0, minutes) * 60;
    }

    await Data.createTask(currentDate, body);
    resetAddForm();
    addForm.classList.add('hidden');
    await loadDay(currentDate);
    refreshHistory();
    showToast(completed ? '✅ Completed task added' : '📋 Task added');
  });

  document.getElementById('newTitle').addEventListener('keydown', (e)=>{
    if(e.key === 'Enter') document.getElementById('saveAdd').click();
  });

  function resetAddForm(){
    document.getElementById('newTitle').value = '';
    document.getElementById('newNote').value = '';
    document.getElementById('newRecurring').checked = false;
    document.getElementById('newCompleted').checked = false;
    document.getElementById('newHours').value = '';
    document.getElementById('newMinutes').value = '';
    document.getElementById('completedTimeInputs').classList.add('hidden');
  }

  // Scope modal (recurring delete)
  document.getElementById('scopeCancel').addEventListener('click', ()=>{
    pendingDeleteId = null;
    document.getElementById('scopeModal').classList.add('hidden');
  });
  document.getElementById('scopeDay').addEventListener('click', async ()=>{
    document.getElementById('scopeModal').classList.add('hidden');
    if(pendingDeleteId != null) await doDelete(pendingDeleteId, 'day');
    pendingDeleteId = null;
  });
  document.getElementById('scopeAll').addEventListener('click', async ()=>{
    document.getElementById('scopeModal').classList.add('hidden');
    if(pendingDeleteId != null) await doDelete(pendingDeleteId, 'all');
    pendingDeleteId = null;
  });

  // Log time modal
  document.getElementById('logTimeCancel').addEventListener('click', ()=>{
    pendingLogTimeId = null;
    document.getElementById('logTimeModal').classList.add('hidden');
  });
  document.getElementById('logTimeSave').addEventListener('click', saveLogTime);
  document.getElementById('logMinutes').addEventListener('keydown', (e)=>{
    if(e.key === 'Enter') saveLogTime();
  });
  document.getElementById('logHours').addEventListener('keydown', (e)=>{
    if(e.key === 'Enter') document.getElementById('logMinutes').focus();
  });

  // Export / Import
  document.getElementById('exportBtn').addEventListener('click', exportData);
  document.getElementById('importFile').addEventListener('change', (e)=>{
    if(e.target.files.length > 0) importData(e.target.files[0]);
    e.target.value = ''; // reset
  });

  // Close modals on overlay click
  document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', (e) => {
      if(e.target === overlay) overlay.classList.add('hidden');
    });
  });

  // Keyboard shortcut: Escape to close modals
  document.addEventListener('keydown', (e) => {
    if(e.key === 'Escape'){
      document.querySelectorAll('.modal-overlay').forEach(m => m.classList.add('hidden'));
      pendingDeleteId = null;
      pendingLogTimeId = null;
    }
  });

  // Smooth local ticking for running timers
  setInterval(()=>{
    if(!dayData.tasks.some(t=>t.runningSince)) return;
    dayData.tasks.forEach(t=>{
      if(t.runningSince){
        const elText = document.getElementById(`timer-${t.id}`);
        if(elText) elText.textContent = fmt(liveSeconds(t));
      }
    });
    renderTotal();
  }, 1000);

  // ===== STARTUP =====
  async function init(){
    // Detect server mode
    try{
      const res = await fetch('/api/health');
      if(res.ok){
        const data = await res.json();
        useServer = data.ok === true;
      }
    } catch(e){
      useServer = false;
    }

    const modeEl = document.getElementById('storageMode');
    if(modeEl){
      modeEl.textContent = useServer ? 'on this computer\'s disk' : 'in your browser';
    }

    await goto(currentDate);
    refreshStreak();
  }

  init();
})();
