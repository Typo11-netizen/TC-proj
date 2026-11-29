import { SYLLABUS } from './syllabus-data.mjs';

/* =========================================================
   SUBJECT_MATERIAL_LINKS  (site owner: edit before deploying)
   One Google Drive folder/share link per subject, between the quotes.
   A subject left "" shows "Study Material Link Pending".
   ========================================================= */
const SUBJECT_MATERIAL_LINKS = {
  "Engineering Chemistry": "https://drive.google.com/drive/folders/1JjeAaPolnJeHXqbP4-tOCsKxD6XFK1bV?usp=sharing",
  "Applied Maths": "https://drive.google.com/drive/folders/1CUTURXputSRdVaey9WIdYY52dwvDaY2i?usp=sharing",
  "Programming": "https://drive.google.com/drive/folders/1H_vS3o6yXx5oumsb0z0iwezboezSGY4A?usp=sharing",
  "Basic Electrical Engineering": "https://drive.google.com/drive/folders/1PepezoVdymDCOGKKOGiudivrQLoY9OeB?usp=sharing"
};

/* =========================================================
   EXAM_SCHEDULE  (site owner: edit before deploying)
   End-Semester Exams only. The window is Dec 10 - Dec 21, 2026.
   Edit each subject's exact date below ("YYYY-MM-DD", inside the window).
   Every exam covers all modules of its subject.
   ========================================================= */
const EXAM_WINDOW_START = '2026-12-10';
const EXAM_WINDOW_END = '2026-12-21';
const EXAM_SCHEDULE = [
  { subject: 'Applied Maths', examTitle: 'End-Semester Exam', date: '2026-12-10' },
  { subject: 'Programming', examTitle: 'End-Semester Exam', date: '2026-12-14' },
  { subject: 'Engineering Chemistry', examTitle: 'End-Semester Exam', date: '2026-12-17' },
  // Exam-only subject: intentionally not in the syllabus, tabs, progress or material links.
  { subject: 'Technical Communication', examTitle: 'End-Semester Exam', date: '2026-12-18' },
  { subject: 'Basic Electrical Engineering', examTitle: 'End-Semester Exam', date: '2026-12-21' },
];

/* =========================================================
   Configuration
   ========================================================= */
// The shared key stays on the server (netlify/functions/gemini.mjs).
const API_URL = '/api/gemini';
const TIMEOUT_MS = 30000;

const SUBJECTS = SYLLABUS.map(({ name }) => name);

/* =========================================================
   Helpers
   ========================================================= */
const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// localStorage can throw (private mode, blocked storage, quota).
const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); return true; } catch { return false; } },
  remove(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } }
};

function safeUrl(value) {
  try {
    const url = new URL(String(value).trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch { return ''; }
}

function fillSelect(select, values, allLabel) {
  select.replaceChildren();
  if (allLabel) select.add(new Option(allLabel, 'all'));
  values.forEach((v) => select.add(new Option(v, v)));
}


const PROGRESS_KEY = 'studydesk.moduleProgress.v1';
const SUBJECT_KEY = 'studydesk.subject.v1';
const completedTopics = new Set();
let activeSubjectId = 'all';

function loadProgress() {
  try {
    const saved = JSON.parse(store.get(PROGRESS_KEY));
    if (Array.isArray(saved)) saved.forEach((id) => completedTopics.add(id));
  } catch { /* start empty */ }
  const savedSubject = store.get(SUBJECT_KEY);
  if (savedSubject === 'all' || SYLLABUS.some(({ id }) => id === savedSubject)) activeSubjectId = savedSubject;
}

const activeSubjects = () => (activeSubjectId === 'all' ? SYLLABUS : SYLLABUS.filter(({ id }) => id === activeSubjectId));

function updateSyllabusProgress() {
  const topics = activeSubjects().flatMap((subject) => subject.topics);
  const completed = topics.filter(([id]) => completedTopics.has(id)).length;
  const bar = $('syllabusBar');
  bar.max = topics.length;
  bar.value = completed;
  $('syllabusPercent').textContent = `${Math.round(completed / topics.length * 100)}%`;
  $('syllabusScope').textContent = activeSubjectId === 'all' ? 'Overall Syllabus Coverage' : activeSubjects()[0].name;
  $('syllabusCount').textContent = `${completed} of ${topics.length} modules complete`;
  $('modulesList').querySelectorAll('input').forEach((input) => {
    input.checked = completedTopics.has(input.value);
  });
}

function toggleModule(id, complete) {
  if (complete) completedTopics.add(id);
  else completedTopics.delete(id);
  store.set(PROGRESS_KEY, JSON.stringify([...completedTopics]));
  if (complete) logActivity();
  updateSyllabusProgress();
}

function renderSubjectTabs() {
  const tabs = $('subjectTabs');
  tabs.replaceChildren();
  [{ id: 'all', name: 'All' }, ...SYLLABUS].forEach(({ id, name }) => {
    const button = el('button', 'subject-tab', name);
    button.type = 'button';
    button.setAttribute('role', 'tab');
    button.dataset.subject = id;
    button.setAttribute('aria-selected', String(id === activeSubjectId));
    button.addEventListener('click', () => setSubject(id));
    tabs.append(button);
  });
}

// Switching subject updates the tabs, progress bar, module list and resource links.
function setSubject(id) {
  activeSubjectId = id;
  store.set(SUBJECT_KEY, id);
  document.body.dataset.subject = id;
  $('syllabus').dataset.subject = id;
  $('workspace').dataset.subject = id;
  renderSubjectTabs();
  renderModules();
  renderDriveButton();
  const current = lastAccessedModule && findModule(lastAccessedModule.id);
  if (id !== 'all' && (!current || current.subjectId !== id)) openModule(activeSubjects()[0].topics[0][0]);
}

function renderModules() {
  const wrap = el('div', 'module-groups');
  activeSubjects().forEach((subject) => {
    const group = el('section', 'module-group');
    group.dataset.subject = subject.id;
    group.append(el('h4', 'subject-header', subject.name));
    const list = el('ul', 'module-list');
    subject.topics.forEach(([id, title]) => {
      const item = el('li', 'module-item');
      item.dataset.module = id;
      const row = el('div', 'module-row');
      const check = el('label', 'module-check');
      const input = el('input');
      input.type = 'checkbox';
      input.value = id;
      input.setAttribute('aria-label', `Mark ${title} complete`);
      input.addEventListener('change', () => toggleModule(id, input.checked));
      check.append(input);
      const name = el('button', 'module-name', title);
      name.type = 'button';
      name.addEventListener('click', () => openModule(id));
      row.append(check, name);
      item.append(row);
      list.append(item);
    });
    group.append(list);
    wrap.append(group);
  });
  $('modulesList').replaceChildren(wrap);
  $('modulesList').querySelectorAll('.module-item').forEach((item) => {
    item.classList.toggle('active', item.dataset.module === lastAccessedModule?.id);
  });
  updateSyllabusProgress();
}

function renderSubjectView() { renderModules(); }

/* =========================================================
   Study streak (saved in this browser)
   ========================================================= */
const STREAK_KEY = 'studydesk.streak.v1';
const DAY_LABELS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// Local calendar date as YYYY-MM-DD.
const dayKey = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

// Whole calendar days from a to b. UTC maths avoids daylight-saving errors.
function daysBetween(a, b) {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
}

function loadStreak() {
  try {
    const data = JSON.parse(store.get(STREAK_KEY));
    const valid = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
    return {
      current: Number.isInteger(data?.current) && data.current > 0 ? data.current : 0,
      longest: Number.isInteger(data?.longest) && data.longest > 0 ? data.longest : 0,
      last: valid(data?.last) ? data.last : '',
      days: Array.isArray(data?.days) ? data.days.filter(valid).slice(-30) : []
    };
  } catch { return { current: 0, longest: 0, last: '', days: [] }; }
}

let streak = loadStreak();

// Streak shown right now: a streak whose last day is before yesterday has already ended.
function liveStreak(today = dayKey()) {
  if (!streak.last) return 0;
  return daysBetween(streak.last, today) <= 1 ? streak.current : 0;
}

// Call when the student uploads material, completes a module or reviews flashcards.
function logActivity() {
  const today = dayKey();
  if (streak.last) {
    const gap = daysBetween(streak.last, today);
    if (gap < 0) return; // clock moved backwards: ignore
    if (gap === 0) { /* already logged today */ }
    else if (gap === 1) streak.current += 1;
    else streak.current = 1; // missed more than one day
  } else {
    streak.current = 1;
  }
  streak.last = today;
  streak.longest = Math.max(streak.longest, streak.current);
  if (!streak.days.includes(today)) streak.days = [...streak.days, today].slice(-30);
  store.set(STREAK_KEY, JSON.stringify(streak));
  renderStreak();
}

function renderStreak() {
  const now = new Date();
  const today = dayKey(now);
  const count = liveStreak(today);
  $('streak').dataset.active = String(count > 0);
  $('streakCount').textContent = `${count} Day Streak`;
  $('streakTip').textContent = `Longest streak: ${streak.longest} ${streak.longest === 1 ? 'day' : 'days'}`;

  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const dots = DAY_LABELS.map((label, i) => {
    const key = dayKey(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i));
    const on = streak.days.includes(key);
    const dot = el('span', 'streak-dot', label);
    dot.dataset.on = String(on);
    dot.dataset.today = String(key === today);
    dot.title = `${DAY_NAMES[i]}${on ? ': studied' : ''}`;
    return dot;
  });
  $('streakDots').replaceChildren(...dots);
  $('streakDots').setAttribute('aria-label',
    `Study days this week: ${dots.filter((d) => d.dataset.on === 'true').length} of 7`);
}

/* =========================================================
   Modules, last accessed module and material viewer
   ========================================================= */
// Links are set by the owner in module-links.mjs. Students can also open their own
// file; its text (not the file itself) is kept in this browser for flashcards.
const LAST_KEY = 'studydesk.lastModule.v1';
const TEXT_KEY = 'studydesk.text.v1.';
const CARDS_KEY = 'studydesk.cards.v1.';
const NOTES_KEY = 'studydesk.notes.v1.';
const AUTO_KEY = 'studydesk.autoFlashcards.v1';
const PHOTOS_KEY = 'studydesk.photos.v1.';
const MAX_PHOTOS = 12;

const MODULES = SYLLABUS.flatMap((subject) =>
  subject.topics.map(([id, title]) => ({ id, title, subject: subject.name, subjectId: subject.id })));
const findModule = (id) => MODULES.find((m) => m.id === id);

function loadLast() {
  try {
    const data = JSON.parse(store.get(LAST_KEY));
    return findModule(data?.id) ? data : null;
  } catch { return null; }
}

// lastAccessedModule: { id, title, text }
let lastAccessedModule = loadLast();

function setLastAccessed(id) {
  const module = findModule(id);
  if (!module) return;
  lastAccessedModule = { id, title: module.title, text: store.get(TEXT_KEY + id) ?? '' };
  store.set(LAST_KEY, JSON.stringify(lastAccessedModule));
}

// Runs whenever the student picks a module (or at start-up).
function openModule(id) {
  const module = findModule(id);
  if (!module) return;
  const changed = lastAccessedModule?.id !== id;
  setLastAccessed(id);
  if (activeSubjectId !== 'all' && module.subjectId !== activeSubjectId) {
    setSubject(module.subjectId);
    return;
  }
  $('modulesList').querySelectorAll('.module-item').forEach((item) => {
    item.classList.toggle('active', item.dataset.module === id);
  });
  renderNotes();
  renderFlashcards();
  if (changed && $('fcAuto').checked && aiReady && !loadDeck(id)) generateFlashcards();
}

/* =========================================================
   Flashcards
   ========================================================= */
const fc = { id: null, cards: [], status: {}, index: 0, flipped: false };
const generating = new Set();

function parseCards(text) {
  const data = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ''));
  const cards = (Array.isArray(data) ? data : [])
    .filter((c) => c && typeof c.front === 'string' && c.front.trim() && typeof c.back === 'string' && c.back.trim())
    .slice(0, 10)
    .map((c, i) => ({
      id: i + 1,
      front: c.front.trim(),
      back: c.back.trim(),
      tag: ['Key Formula', 'Definition', 'Concept'].includes(c.tag) ? c.tag : 'Concept'
    }));
  if (!cards.length) throw new Error('Gemini returned flashcards in an unexpected format.');
  return cards;
}

function loadDeck(id) {
  try {
    const data = JSON.parse(store.get(CARDS_KEY + id));
    if (!Array.isArray(data?.cards) || !data.cards.length) return null;
    const cards = data.cards.filter((c) => typeof c?.front === 'string' && typeof c?.back === 'string');
    return cards.length ? { cards, status: data.status && typeof data.status === 'object' ? data.status : {} } : null;
  } catch { return null; }
}

const saveDeck = () => store.set(CARDS_KEY + fc.id, JSON.stringify({ cards: fc.cards, status: fc.status, at: Date.now() }));

function showFcMsg(text) {
  $('fcMsg').textContent = text;
  $('fcMsg').hidden = !text;
}

async function generateFlashcards() {
  const module = findModule(lastAccessedModule?.id);
  if (!module || generating.has(module.id)) return;
  generating.add(module.id);
  showFcMsg('');
  renderFlashcards();
  try {
    if (!aiReady) throw apiError('Flashcards need the live Gemini connection, which is not available right now.');
    const text = store.get(TEXT_KEY + module.id) ?? '';
    const reply = await callGemini({
      mode: 'flashcards', title: module.title, subject: module.subject, text: text.slice(0, 12000)
    });
    const cards = parseCards(reply);
    store.set(CARDS_KEY + module.id, JSON.stringify({ cards, status: {}, at: Date.now() }));
  } catch (error) {
    if (lastAccessedModule?.id === module.id) {
      showFcMsg(`Couldn’t generate flashcards: ${error instanceof SyntaxError ? 'Gemini returned invalid JSON.' : friendlyError(error)}`);
    }
  } finally {
    generating.delete(module.id);
    if (lastAccessedModule?.id === module.id) {
      fc.id = null; // reload the saved deck
      renderFlashcards();
    }
  }
}

function setFlipped(flipped) {
  fc.flipped = flipped;
  const card = $('fcDeck').querySelector('.fc-card');
  if (card) {
    card.dataset.flipped = String(flipped);
    card.setAttribute('aria-label', flipped ? 'Answer. Press Space to show the question.' : 'Question. Press Space to show the answer.');
  }
}

function flipCard() {
  if (!fc.cards.length) return;
  setFlipped(!fc.flipped);
  logActivity();
}

function goToCard(delta) {
  if (!fc.cards.length) return;
  const next = fc.index + delta;
  if (next < 0 || next >= fc.cards.length) return;
  fc.index = next;
  fc.flipped = false;
  renderFlashcards({ keep: true });
}

function rateCard(mastered) {
  const card = fc.cards[fc.index];
  if (!card) return;
  fc.status[card.id] = mastered ? 'mastered' : 'learning';
  saveDeck();
  logActivity();
  const allMastered = fc.cards.every((c) => fc.status[c.id] === 'mastered');
  // Mastering every card completes the module in the progress tracker.
  if (allMastered && !completedTopics.has(fc.id)) toggleModule(fc.id, true);
  if (fc.index < fc.cards.length - 1) fc.index += 1;
  fc.flipped = false;
  renderFlashcards({ keep: true });
}

function renderFlashcards({ keep = false } = {}) {
  const module = findModule(lastAccessedModule?.id);
  $('fcTitle').textContent = module ? `${module.title} · ${module.subject}` : 'No module selected';
  const busy = module && generating.has(module.id);
  const deck = $('fcDeck');
  if (!module) { deck.replaceChildren(); return; }

  if (!keep && fc.id !== module.id) {
    const saved = loadDeck(module.id);
    fc.id = module.id;
    fc.cards = saved?.cards ?? [];
    fc.status = saved?.status ?? {};
    fc.index = Math.max(0, fc.cards.findIndex((c) => fc.status[c.id] !== 'mastered'));
    fc.flipped = false;
  }

  const button = $('fcGenerate');
  button.disabled = Boolean(busy);
  button.className = fc.cards.length ? 'btn' : 'btn btn-primary';
  button.textContent = busy ? 'Generating…'
    : fc.cards.length ? 'Regenerate'
      : `Generate Flashcards from ${module.title}`;

  if (busy) { deck.replaceChildren(el('p', 'empty', 'Writing flashcards…')); return; }
  if (!fc.cards.length) {
    deck.replaceChildren(el('p', 'empty', 'No flashcards yet for this module. Generate a set of 8 to 10 cards.'));
    return;
  }

  const card = fc.cards[fc.index];
  const status = fc.status[card.id] ?? '';
  const mastered = fc.cards.filter((c) => fc.status[c.id] === 'mastered').length;
  const learning = fc.cards.filter((c) => fc.status[c.id] === 'learning').length;

  const face = (cls, label, content, tag) => {
    const side = el('div', `fc-face ${cls}`);
    if (tag) side.append(el('span', 'fc-tag', tag));
    side.append(el('span', 'fc-side', label));
    const body = el('div', 'fc-text');
    inline(body, content);
    side.append(body);
    return side;
  };
  const cardEl = el('div', 'fc-card');
  cardEl.tabIndex = 0;
  cardEl.setAttribute('role', 'button');
  cardEl.dataset.status = status;
  const inner = el('div', 'fc-inner');
  inner.append(face('fc-front', 'Question', card.front, card.tag), face('fc-back', 'Answer', card.back, card.tag));
  cardEl.append(inner);
  cardEl.addEventListener('click', flipCard);

  const prev = el('button', 'btn btn-small', '← Previous');
  prev.type = 'button';
  prev.disabled = fc.index === 0;
  prev.addEventListener('click', () => goToCard(-1));
  const next = el('button', 'btn btn-small', 'Next →');
  next.type = 'button';
  next.disabled = fc.index === fc.cards.length - 1;
  next.addEventListener('click', () => goToCard(1));
  const count = el('span', 'fc-count', `Card ${fc.index + 1} of ${fc.cards.length}`);
  count.setAttribute('aria-live', 'polite');
  const nav = el('div', 'fc-nav');
  nav.append(prev, count, next);

  const learn = el('button', 'btn fc-learning', 'Still Learning');
  learn.type = 'button';
  learn.addEventListener('click', () => rateCard(false));
  const master = el('button', 'btn fc-mastered', 'Mastered');
  master.type = 'button';
  master.addEventListener('click', () => rateCard(true));
  const rate = el('div', 'fc-rate');
  rate.append(learn, master);

  const summary = mastered === fc.cards.length
    ? 'All cards mastered. This module is ticked off in your progress.'
    : `Mastered ${mastered} · Still learning ${learning} · Not rated ${fc.cards.length - mastered - learning}`;
  deck.replaceChildren(cardEl, nav, rate,
    el('p', 'fc-hint', `${summary} · Space flips, ← → move between cards`));
  setFlipped(fc.flipped);
}

function flashcardKeys(event) {
  if ($('panelFlash').hidden || event.altKey || event.ctrlKey || event.metaKey) return;
  const target = event.target;
  if (target.closest('input, textarea, select, [contenteditable="true"], dialog')) return;
  if (event.key === 'ArrowLeft') { event.preventDefault(); goToCard(-1); }
  else if (event.key === 'ArrowRight') { event.preventDefault(); goToCard(1); }
  else if ((event.key === ' ' && !target.closest('button, a, summary') && fc.cards.length) ||
           (event.key === 'Enter' && target.classList.contains('fc-card'))) {
    event.preventDefault();
    flipCard();
  }
}

/* =========================================================
   Quick notes
   ========================================================= */
let notesTimer = 0;

function renderNotes() {
  const module = findModule(lastAccessedModule?.id);
  $('notesTitle').textContent = module?.title ?? '';
  $('notesInput').value = module ? store.get(NOTES_KEY + module.id) ?? '' : '';
  $('notesSaved').textContent = '';
  $('photoMsg').textContent = '';
  renderPhotos();
}

function saveNotes() {
  const id = lastAccessedModule?.id;
  if (!id) return;
  const value = $('notesInput').value;
  const ok = value ? store.set(NOTES_KEY + id, value) : (store.remove(NOTES_KEY + id), true);
  $('notesSaved').textContent = ok ? 'Saved in this browser.' : 'This browser blocked saving.';
}

/* Photos are shrunk to JPEG (max 1280 px) before they are saved in this browser. */
function loadPhotos(id) {
  try {
    const data = JSON.parse(store.get(PHOTOS_KEY + id));
    return Array.isArray(data) ? data.filter((p) => typeof p?.data === 'string' && p.data.startsWith('data:image/jpeg')) : [];
  } catch { return []; }
}

async function compressImage(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  let quality = 0.7;
  let data = canvas.toDataURL('image/jpeg', quality);
  while (data.length > 250000 && quality > 0.4) {
    quality -= 0.1;
    data = canvas.toDataURL('image/jpeg', quality);
  }
  return data;
}

function renderPhotos() {
  const id = lastAccessedModule?.id;
  const photos = id ? loadPhotos(id) : [];
  $('photoGrid').replaceChildren(...photos.map((photo) => {
    const item = el('div', 'photo-item');
    const img = el('img');
    img.src = photo.data;
    img.alt = 'Note photo';
    const open = el('button', 'photo-open');
    open.type = 'button';
    open.setAttribute('aria-label', 'View photo');
    open.addEventListener('click', () => { $('photoFull').src = photo.data; $('photoDialog').showModal(); });
    const del = el('button', 'photo-del', '×');
    del.type = 'button';
    del.setAttribute('aria-label', 'Delete photo');
    del.addEventListener('click', () => {
      if (!confirm('Delete this photo?')) return;
      store.set(PHOTOS_KEY + id, JSON.stringify(loadPhotos(id).filter((p) => p.id !== photo.id)));
      renderPhotos();
    });
    item.append(img, open, del);
    return item;
  }));
}

async function addPhotos(files) {
  const id = lastAccessedModule?.id;
  if (!id || !files.length) return;
  const photos = loadPhotos(id);
  let added = 0;
  let problem = '';
  for (const file of files) {
    if (photos.length >= MAX_PHOTOS) { problem = `Limit is ${MAX_PHOTOS} photos per module.`; break; }
    if (!file.type.startsWith('image/')) { problem = 'Only image files can be added.'; continue; }
    try {
      photos.push({ id: `p${Date.now()}${added}`, data: await compressImage(file) });
      added += 1;
    } catch { problem = 'One photo couldn’t be read. Try a JPEG or PNG.'; }
  }
  if (added && !store.set(PHOTOS_KEY + id, JSON.stringify(photos))) {
    problem = 'This browser has no space left. Delete a photo and try again.';
    added = 0;
  }
  renderPhotos();
  $('photoMsg').textContent = problem || (added ? `Added ${added} photo${added > 1 ? 's' : ''}, compressed to save space.` : '');
}

/* =========================================================
   AI connection (through the server function)
   ========================================================= */
let aiReady = false; // true when the server reports that a shared key is set

function setStatus(state, text) {
  $('status').dataset.state = state;
  $('statusText').textContent = text;
}

function apiError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function request(options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(API_URL, { ...options, cache: 'no-store', signal: controller.signal });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      const fallback = res.status === 429
        ? 'Too many requests. Wait a minute and retry.'
        : 'The AI service is unavailable.';
      throw apiError(data?.error || fallback, res.status);
    }
    return data;
  } catch (error) {
    if (error.name === 'AbortError') throw apiError('The request timed out.', 0);
    if (error instanceof TypeError) throw apiError('Network error. Check your internet connection.', 0);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini(payload) {
  const data = await request({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (typeof data.text !== 'string') throw apiError('The AI service sent an unexpected reply.', 0);
  setStatus('connected', 'Connected · Gemini 3.5 Flash-Lite');
  return data.text;
}

const friendlyError = (error) => (error.message || 'Unknown error').slice(0, 160);

async function checkConnection() {
  if (!navigator.onLine) { setStatus('error', 'Offline · demo answers'); return; }
  setStatus('checking', 'Checking AI…');
  try {
    const data = await request();
    aiReady = data.configured === true;
    if (aiReady) {
      setStatus('connected', 'AI ready');
      const id = lastAccessedModule?.id;
      if ($('fcAuto').checked && id && !loadDeck(id)) generateFlashcards();
    }
    else setStatus('demo', 'Demo Mode');
  } catch {
    aiReady = false;
    setStatus('demo', 'Demo Mode');
  }
}

/* =========================================================
   Demo Mode content
   ========================================================= */
const DEMO_ANSWERS = [
  {
    match: /pointer|call by (value|reference)|swap/i,
    text: `### Pointers in C
- A **pointer** is a variable that stores the memory address of another variable.
- \`&x\` gives the address of \`x\`; \`*p\` reads or writes the value at address \`p\`.
- **Call by value** copies the argument; **call by reference** (using pointers) lets a function change the original.
\`\`\`
void swap(int *a, int *b) {
    int t = *a;
    *a = *b;
    *b = t;
}
// call: swap(&x, &y);
\`\`\`
- **Exam tip:** never dereference an uninitialised or \`NULL\` pointer.`
  },
  {
    match: /hardness|hard water|soften|zeolite|edta/i,
    text: `### Hardness of Water
- **Cause:** dissolved calcium and magnesium salts.
- **Temporary hardness:** bicarbonates of Ca and Mg; removed by boiling.
- **Permanent hardness:** chlorides and sulphates of Ca and Mg; removed by lime–soda, zeolite or ion-exchange methods.
- **Unit:** usually expressed in ppm as CaCO₃ equivalent.
- **Estimation:** EDTA titration at pH ≈ 10 with Eriochrome Black T; end point changes from wine red to blue.`
  },
  {
    match: /eigen|cayley|matri(x|ces)|rank/i,
    text: `### Eigenvalues and Cayley–Hamilton
- **Eigenvalues** λ satisfy the characteristic equation \`det(A − λI) = 0\`.
- Sum of eigenvalues = trace of A; product = det(A).
- **Cayley–Hamilton theorem:** every square matrix satisfies its own characteristic equation.
- **Example:** for A = [[2, 1], [1, 2]], λ² − 4λ + 3 = 0, so λ = 1, 3.
- Hence \`A² − 4A + 3I = 0\` and \`A⁻¹ = (4I − A) / 3\`.`
  },
  {
    match: /kirchhoff|\bkcl\b|\bkvl\b/i,
    text: `### Kirchhoff's Laws
- **KCL:** the algebraic sum of currents at a node is zero (conservation of charge).
- **KVL:** the algebraic sum of voltages around a closed loop is zero (conservation of energy).
- **Method:** mark current directions, apply KCL at nodes, apply KVL to independent loops, then solve.
- A negative answer means the actual current flows opposite to the assumed direction.`
  },
  {
    match: /thevenin|thévenin|norton/i,
    text: `### Thevenin's Theorem
- Any linear two-terminal network can be replaced by a voltage source **Vth** in series with a resistance **Rth**.
- **Vth:** open-circuit voltage across the load terminals.
- **Rth:** resistance seen from the terminals with independent voltage sources shorted and current sources opened.
- **Load current:** \`IL = Vth / (Rth + RL)\`.`
  },
  {
    match: /corrosion|electrochem|galvanic/i,
    text: `### Electrochemical Corrosion
- Needs an **anode**, a **cathode**, a metallic path and an **electrolyte**.
- **Anode:** metal is oxidised, e.g. \`Fe → Fe²⁺ + 2e⁻\`.
- **Cathode:** typically oxygen reduction, \`O₂ + 2H₂O + 4e⁻ → 4OH⁻\`.
- **Prevention:** coatings, galvanising, cathodic protection and careful material selection.`
  },
  {
    match: /loop|while|for\b/i,
    text: `### Loops in C
- **for:** best when the number of iterations is known.
- **while:** entry-controlled; the condition is checked before the body.
- **do-while:** exit-controlled; the body runs at least once.
- \`break\` leaves the loop; \`continue\` skips to the next iteration.`
  },
  {
    match: /\bintegrals?\b|\bintegrat(?:e|ing|ion)\b|\bdel\b|nabla|gradient|partial derivative|greek|\balpha\b|\bbeta\b|∇|∂|∫|α|β/i,
    text: String.raw`### Calculus notation
- **Del** (or nabla), \(\nabla\), gives the gradient when applied to a scalar function. For \(f(x,y)=x^2y\):
\[
\nabla f = \left(\frac{\partial f}{\partial x}, \frac{\partial f}{\partial y}\right) = (2xy, x^2).
\]
- **Integrals** can use Greek letters such as \(\alpha\) and \(\beta\) for their bounds:
\[
\int_{\alpha}^{\beta} x\,dx = \frac{\beta^2-\alpha^2}{2}.
\]`
  },
  {
    match: /leibni|successive diff|derivative|differentiat/i,
    text: `### Leibniz Theorem
- Gives the **n-th derivative** of a product of two functions.
- \`(uv)ₙ = Σ nCr · u(n−r) · v(r)\`, for r = 0 to n.
- **Choose v** as the polynomial, because its higher derivatives become zero.
- **Example:** (x·eˣ)ₙ = eˣ(x + n).`
  }
];

const DEMO_FALLBACK = `### Demo Mode
I have prepared sample answers for these topics:
- Pointers and loops in C
- Hardness of water and corrosion
- Eigenvalues, Cayley–Hamilton, Leibniz theorem and calculus notation
- Kirchhoff's laws and Thevenin's theorem

Other questions can be answered when the live AI is available.`;

const q = (question, options, ans) => ({ q: question, options, ans });

const DEMO_QUIZZES = [
  {
    name: 'Programming in C',
    match: /\bc\b|program|pointer|array|loop|function|string|struct/i,
    items: [
      q('Which operator gives the address of a variable?', ['*', '&', '->', '%'], 1),
      q('What is the index of the first element of a C array?', ['0', '1', '-1', 'It depends on the compiler'], 0),
      q('Which loop always executes its body at least once?', ['for', 'while', 'do-while', 'None of these'], 2),
      q('What does the expression 7 / 2 evaluate to with int operands?', ['3.5', '4', '2', '3'], 3),
      q('Which function allocates memory dynamically?', ['alloc()', 'malloc()', 'new()', 'create()'], 1)
    ]
  },
  {
    name: 'Engineering Chemistry',
    match: /chem|water|hardness|corrosion|electro|polymer|fuel|edta/i,
    items: [
      q('Temporary hardness of water is mainly caused by:', ['Chlorides of Ca and Mg', 'Sulphates of Ca and Mg', 'Bicarbonates of Ca and Mg', 'Sodium chloride'], 2),
      q('Which indicator is used in EDTA titration for total hardness?', ['Eriochrome Black T', 'Phenolphthalein', 'Methyl orange', 'Starch'], 0),
      q('In an electrochemical cell, oxidation occurs at the:', ['Cathode', 'Anode', 'Salt bridge', 'Voltmeter'], 1),
      q('Galvanising means coating iron with:', ['Tin', 'Copper', 'Nickel', 'Zinc'], 3),
      q('The monomer of PVC is:', ['Ethene', 'Styrene', 'Vinyl chloride', 'Propene'], 2)
    ]
  },
  {
    name: 'Applied Mathematics-I',
    match: /math|matri|eigen|calculus|deriv|differen|integral|series|leibni|cayley|rank/i,
    items: [
      q('The sum of the eigenvalues of a square matrix equals its:', ['Determinant', 'Rank', 'Trace', 'Order'], 2),
      q('The rank of a 3 × 3 identity matrix is:', ['3', '1', '0', '9'], 0),
      q('The n-th derivative of e^(ax) is:', ['e^(ax)', 'a^n e^(ax)', 'n a e^(ax)', 'a e^(nx)'], 1),
      q('Cayley–Hamilton theorem states that every square matrix:', ['Is invertible', 'Is diagonalisable', 'Has real eigenvalues', 'Satisfies its characteristic equation'], 3),
      q('If u = x²y, then ∂u/∂x equals:', ['x²', '2xy', '2x', 'xy²'], 1)
    ]
  },
  {
    name: 'Basic Electrical Engineering',
    match: /electric|circuit|kirchhoff|kcl|kvl|ohm|thevenin|norton|transformer|\bac\b|\bdc\b|resist/i,
    items: [
      q('Kirchhoff’s Current Law is based on conservation of:', ['Charge', 'Energy', 'Momentum', 'Flux'], 0),
      q('The equivalent of two 10 Ω resistors in parallel is:', ['20 Ω', '10 Ω', '5 Ω', '100 Ω'], 2),
      q('The RMS value of a sine wave with peak value Vm is:', ['Vm', 'Vm / √2', '2Vm / π', 'Vm / 2'], 1),
      q('A transformer works on the principle of:', ['Electrostatic induction', 'Photoelectric effect', 'Self-heating', 'Mutual induction'], 3),
      q('The power factor of a purely resistive AC circuit is:', ['0', '0.5', '1', '0.707'], 2)
    ]
  }
];

function demoAnswer(question) {
  return DEMO_ANSWERS.find((a) => a.match.test(question))?.text || DEMO_FALLBACK;
}

function demoQuiz(topic) {
  // Maths, chemistry and electrical are checked before C, whose keywords are broad.
  const order = [2, 1, 3, 0];
  const found = order.map((i) => DEMO_QUIZZES[i]).find((set) => set.match.test(topic));
  const set = found || DEMO_QUIZZES[0];
  return {
    items: set.items,
    label: found
      ? `Sample ${set.name} questions.`
      : `No sample questions for "${topic}". Showing ${set.name} samples instead.`
  };
}

/* =========================================================
   Chat
   ========================================================= */
const history = []; // live conversation only; demo replies are not sent to the API
let chatBusy = false;

function appendMath(parent, source) {
  const displayMode = source.startsWith('$$') || source.startsWith('\\[');
  const delimiterSize = source.startsWith('\\') || source.startsWith('$$') ? 2 : 1;
  const formula = source.slice(delimiterSize, -delimiterSize).trim();
  const node = el('span', displayMode ? 'chat-math chat-math-display' : 'chat-math', formula);
  if (globalThis.katex && formula.length <= 5000) {
    try {
      globalThis.katex.render(formula, node, {
        displayMode, trust: false, maxExpand: 200, maxSize: 16,
      });
    } catch {
      node.textContent = formula;
    }
  }
  parent.append(node);
}

// Minimal Markdown renderer. Builds DOM nodes, so model output is never run as HTML.
function inline(parent, text) {
  text.split(/(`[^`\n]+`|(?<!\\)\$\$[\s\S]+?(?<!\\)\$\$|\\\[[\s\S]+?\\\]|\\\(.+?\\\)|(?<![\\$])\$(?![\s$])[^\n$]+?(?<![\\\s])\$(?![\d$])|\*\*[^*]+\*\*)/).forEach((part, index) => {
    if (/^`[^`]+`$/.test(part)) parent.append(el('code', '', part.slice(1, -1)));
    else if (/^\*\*[^*]+\*\*$/.test(part)) {
      const strong = el('strong');
      inline(strong, part.slice(2, -2));
      parent.append(strong);
    } else if (index % 2 === 1) {
      appendMath(parent, part);
    } else if (part) parent.append(part);
  });
}

function renderMarkdown(container, markdown) {
  let list = null;
  let code = null;
  const lines = markdown.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    let line = lines[index];
    if (line.trim().startsWith('```')) {
      if (code) code = null;
      else {
        const pre = el('pre');
        code = el('code');
        pre.append(code);
        container.append(pre);
        list = null;
      }
      continue;
    }
    if (code) { code.textContent += `${line}\n`; continue; }

    const display = line.match(/^\s*(?:(?:[-*•]|\d+[.)])\s+)?(\$\$|\\\[)(.*)$/);
    if (display) {
      const close = display[1] === '$$' ? '$$' : '\\]';
      if (!display[2].includes(close)) {
        let end = index + 1;
        while (end < lines.length && !lines[end].includes(close) && !lines[end].trim().startsWith('```')) end++;
        if (end < lines.length && !lines[end].trim().startsWith('```')) {
          line = lines.slice(index, end + 1).join('\n');
          index = end;
        }
      }
    }

    const bullet = line.match(/^\s*([-*•]|\d+[.)])\s+(.*)/s);
    const heading = line.match(/^\s*#{1,6}\s+(.*)/);
    if (bullet) {
      const ordered = /\d/.test(bullet[1]);
      const tag = ordered ? 'OL' : 'UL';
      if (!list || list.tagName !== tag) {
        list = el(tag.toLowerCase());
        if (ordered) list.start = parseInt(bullet[1], 10);
        container.append(list);
      }
      const li = el('li');
      inline(li, bullet[2]);
      list.append(li);
      continue;
    }
    list = null;
    if (!line.trim()) continue;
    const block = el(heading ? 'h4' : 'p');
    inline(block, heading ? heading[1] : line);
    container.append(block);
  }
}

function addMessage(node) {
  const log = $('chatLog');
  log.append(node);
  // Typeset any remaining $...$ / $$...$$ left in the new message.
  if (typeof globalThis.renderMathInElement === 'function') {
    try {
      globalThis.renderMathInElement(node, {
        delimiters: [
          { left: '$$', right: '$$', display: true },
          { left: '\\[', right: '\\]', display: true },
          { left: '$', right: '$', display: false },
          { left: '\\(', right: '\\)', display: false },
        ],
        throwOnError: false,
      });
    } catch { /* leave text as is */ }
  }
  // Show the start of long replies instead of jumping to the end.
  log.scrollTop += node.getBoundingClientRect().top - log.getBoundingClientRect().top - 12;
}

function addBotMessage(text, note) {
  const node = el('div', 'msg bot');
  renderMarkdown(node, text);
  if (note) node.append(el('p', 'msg-note', note));
  addMessage(node);
}

async function ask(question) {
  question = question.trim();
  if (!question || chatBusy) return;
  chatBusy = true;
  $('sendBtn').disabled = true;
  addMessage(el('div', 'msg user', question));
  $('chatInput').value = '';
  $('suggestions').hidden = true;

  const pending = el('div', 'msg bot', 'Thinking…');
  addMessage(pending);

  try {
    if (!aiReady) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      pending.remove();
      addBotMessage(demoAnswer(question), 'Demo Mode · sample answer');
      return;
    }
    const answer = await callGemini({ mode: 'chat', question, history: history.slice(-8) });
    history.push({ role: 'user', text: question }, { role: 'model', text: answer });
    pending.remove();
    addBotMessage(answer, 'Gemini');
  } catch (error) {
    pending.remove();
    setStatus('error', navigator.onLine ? 'Request failed · demo answers' : 'Offline · demo answers');
    addBotMessage(demoAnswer(question), `Sample answer shown because the live request failed: ${friendlyError(error)}`);
  } finally {
    chatBusy = false;
    $('sendBtn').disabled = false;
  }
}

/* =========================================================
   Quiz
   ========================================================= */
const quiz = { items: [], score: 0, answered: 0 };

function parseQuiz(text) {
  const clean = text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '');
  const data = JSON.parse(clean);
  const valid = (Array.isArray(data) ? data : []).filter((item) =>
    item && typeof item.q === 'string' && item.q.trim() &&
    Array.isArray(item.options) && item.options.length === 4 &&
    item.options.every((o) => typeof o === 'string' && o.trim()) &&
    Number.isInteger(item.ans) && item.ans >= 0 && item.ans < 4);
  if (!valid.length) throw new Error('Gemini returned a quiz in an unexpected format.');
  return valid;
}

function updateScore() {
  const total = quiz.items.length;
  const done = quiz.answered === total;
  $('scoreText').textContent = done
    ? `Final score: ${quiz.score} / ${total} (${Math.round((quiz.score / total) * 100)}%)`
    : `Score: ${quiz.score} · Answered ${quiz.answered} of ${total}`;
}

function startQuiz(items) {
  quiz.items = items;
  quiz.score = 0;
  quiz.answered = 0;
  const area = $('quizArea');
  area.replaceChildren();

  items.forEach((item, index) => {
    const card = el('div', 'question');
    const set = el('fieldset');
    const options = el('div', 'options');
    const feedback = el('p', 'feedback');
    feedback.setAttribute('role', 'status');
    set.append(el('legend', '', `${index + 1}. ${item.q}`));

    item.options.forEach((label, choice) => {
      const button = el('button', 'option', `${'ABCD'[choice]}. ${label}`);
      button.type = 'button';
      button.addEventListener('click', () => {
        const buttons = [...options.children];
        buttons.forEach((b) => { b.disabled = true; });
        const right = choice === item.ans;
        buttons[item.ans].classList.add('correct');
        buttons[item.ans].textContent += ' ✓';
        if (!right) {
          button.classList.add('wrong');
          button.textContent += ' ✗';
        }
        feedback.textContent = right ? 'Correct' : `Incorrect. The answer is ${'ABCD'[item.ans]}.`;
        feedback.className = `feedback ${right ? 'ok' : 'no'}`;
        quiz.score += right ? 1 : 0;
        quiz.answered += 1;
        updateScore();
      });
      options.append(button);
    });

    set.append(options);
    card.append(set, feedback);
    area.append(card);
  });

  $('scoreBar').hidden = false;
  updateScore();
}

function showNotice(text) {
  $('quizNotice').textContent = text;
  $('quizNotice').hidden = !text;
}

async function generateQuiz(event) {
  event?.preventDefault();
  const topic = $('quizTopic').value.trim();
  if (!topic || $('quizBtn').disabled) return;
  $('quizBtn').disabled = true;
  $('quizBtn').textContent = 'Generating…';
  $('scoreBar').hidden = true;
  showNotice('');
  $('quizArea').replaceChildren(el('p', 'empty', 'Preparing questions…'));

  try {
    if (!aiReady) {
      const demo = demoQuiz(topic);
      startQuiz(demo.items);
      showNotice(`Demo Mode: ${demo.label}`);
      return;
    }
    const text = await callGemini({ mode: 'quiz', topic });
    startQuiz(parseQuiz(text));
  } catch (error) {
    const demo = demoQuiz(topic);
    startQuiz(demo.items);
    const reason = error instanceof SyntaxError ? 'Gemini returned invalid JSON.' : friendlyError(error);
    showNotice(`Live quiz failed: ${reason} ${demo.label}`);
    if (error.status !== undefined) setStatus('error', 'Request failed · demo answers');
  } finally {
    $('quizBtn').disabled = false;
    $('quizBtn').textContent = 'Generate Quiz';
  }
}

/* =========================================================
   Tabs, install and start-up
   ========================================================= */
const TAB_IDS = ['tabChat', 'tabFlash', 'tabQuiz', 'tabNotes'];

function selectTab(tab) {
  TAB_IDS.forEach((id) => {
    const button = $(id);
    const active = button === tab;
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
    $(button.getAttribute('aria-controls')).hidden = !active;
  });
}

function addChips(container, labels, onClick) {
  labels.forEach((label) => {
    const chip = el('button', 'chip', label);
    chip.type = 'button';
    chip.addEventListener('click', () => onClick(label));
    container.append(chip);
  });
}

function init() {
  $('nextSemBtn').addEventListener('click', () => $('semDialog').showModal());
  $('semClose').addEventListener('click', () => $('semDialog').close());
  loadProgress();
  document.body.dataset.subject = activeSubjectId;
  $('syllabus').dataset.subject = activeSubjectId;
  $('workspace').dataset.subject = activeSubjectId;
  renderSubjectTabs();
  renderModules();
  $('fcAuto').checked = store.get(AUTO_KEY) === '1';
  $('fcAuto').addEventListener('change', () => {
    store.set(AUTO_KEY, $('fcAuto').checked ? '1' : '0');
    if ($('fcAuto').checked && aiReady && lastAccessedModule && !loadDeck(lastAccessedModule.id)) generateFlashcards();
  });
  $('fcGenerate').addEventListener('click', () => {
    if (fc.cards.length && !confirm('Replace these flashcards and clear your Mastered / Still Learning marks?')) return;
    generateFlashcards();
  });
  $('notesInput').addEventListener('input', () => {
    $('notesSaved').textContent = 'Saving…';
    clearTimeout(notesTimer);
    notesTimer = setTimeout(saveNotes, 400);
  });
  $('photoBtn').addEventListener('click', () => $('photoInput').click());
  $('photoInput').addEventListener('change', () => {
    const files = [...$('photoInput').files];
    $('photoInput').value = '';
    addPhotos(files);
  });
  $('photoClose').addEventListener('click', () => $('photoDialog').close());
  document.addEventListener('keydown', flashcardKeys);
  renderStreak();
  const startModule = findModule(lastAccessedModule?.id) && (activeSubjectId === 'all' || findModule(lastAccessedModule.id).subjectId === activeSubjectId)
    ? lastAccessedModule.id : activeSubjects()[0].topics[0][0];
  openModule(startModule);

  store.remove('studydesk.geminiKey'); // clear keys saved by the earlier version

  TAB_IDS.forEach((id, index) => {
    $(id).addEventListener('click', () => selectTab($(id)));
    $(id).addEventListener('keydown', (event) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!step) return;
      event.stopPropagation();
      const other = $(TAB_IDS[(index + step + TAB_IDS.length) % TAB_IDS.length]);
      selectTab(other);
      other.focus();
    });
  });

  addBotMessage('Hi! Ask a Semester 1 syllabus question or paste a question. If the live AI is unavailable, I answer from built-in samples.');
  addChips($('suggestions'),
    ['Explain pointers in C', 'What is hardness of water?', 'State Kirchhoff’s laws', 'Cayley–Hamilton theorem', 'Show an integral with α and β'], ask);
  $('chatForm').addEventListener('submit', (event) => { event.preventDefault(); ask($('chatInput').value); });
  $('chatInput').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      ask($('chatInput').value);
    }
  });

  addChips($('topicChips'), SUBJECTS, (topic) => { $('quizTopic').value = topic; generateQuiz(); });
  $('quizForm').addEventListener('submit', generateQuiz);
  $('retryBtn').addEventListener('click', () => startQuiz(quiz.items));

  window.addEventListener('offline', () => setStatus('error', 'Offline · demo answers'));
  window.addEventListener('online', checkConnection);

  let installPrompt = null;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
    $('installBtn').hidden = false;
  });
  $('installBtn').addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    $('installBtn').hidden = true;
  });
  window.addEventListener('appinstalled', () => { $('installBtn').hidden = true; });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch((error) => console.warn('Service worker failed:', error));
  }

  checkConnection();
}

init();

/* =========================================================
   Study material button and exam reminders
   ========================================================= */
const SUBJECT_COLORS = {
  'Applied Maths': '#7C3AED', 'Programming': '#EC4899',
  'Engineering Chemistry': '#EF4444', 'Basic Electrical Engineering': '#4F46E5',
  'Technical Communication': '#10B981',
};

function renderDriveButton() {
  const slot = $('driveSlot');
  const subjects = activeSubjectId === 'all' ? SYLLABUS : SYLLABUS.filter(({ id }) => id === activeSubjectId);
  const linked = subjects.filter(({ name }) => safeUrl(SUBJECT_MATERIAL_LINKS[name]));
  if (!linked.length) {
    const node = el('button', 'btn drive-btn', 'Study Material Link Pending');
    node.type = 'button';
    node.disabled = true;
    slot.replaceChildren(node);
    return;
  }
  slot.replaceChildren(...linked.map(({ name }) => {
    const node = el('a', 'btn drive-btn', subjects.length === 1 ? 'Open Study Material (Drive)' : `Open ${name} Material (Drive)`);
    node.href = safeUrl(SUBJECT_MATERIAL_LINKS[name]);
    node.target = '_blank';
    node.rel = 'noopener noreferrer';
    return node;
  }));
}

const parseDay = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const startOfToday = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
const daysUntil = (iso) => Math.round((parseDay(iso) - startOfToday()) / 86400000);

function renderExams() {
  const list = el('ul', 'exam-list');
  [...EXAM_SCHEDULE].sort((x, y) => x.date.localeCompare(y.date)).forEach((exam) => {
    const days = daysUntil(exam.date);
    const item = el('li', 'exam-row');
    const color = SUBJECT_COLORS[exam.subject] ?? '#4F46E5';
    item.style.borderLeftColor = color;
    const badge = el('span', 'exam-badge', exam.subject);
    badge.style.background = color;
    const info = el('div', 'exam-info');
    info.append(el('p', 'exam-title', 'End-Semester Exam'));
    info.append(el('p', 'muted', parseDay(exam.date).toLocaleDateString(undefined,
      { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })));
    const tag = el('span', 'all-modules-tag', 'All Modules');
    const pill = days < 0 ? el('span', 'days-pill past', 'Completed')
      : el('span', `days-pill ${days <= 7 ? 'soon' : 'upcoming'}`,
        days === 0 ? 'Today' : days === 1 ? '1 day left' : `${days} days left`);
    item.append(badge, info, tag, pill);
    list.append(item);
  });
  $('examList').replaceChildren(list);
  const start = daysUntil(EXAM_WINDOW_START);
  const end = daysUntil(EXAM_WINDOW_END);
  $('examCountdown').textContent = end < 0 ? 'Completed' : start > 0 ? `${start} day${start === 1 ? '' : 's'} to go`
    : 'In progress';
}

renderDriveButton();
renderExams();
