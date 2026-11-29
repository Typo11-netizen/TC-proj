import { SYLLABUS } from './syllabus-data.mjs';
import { MODULE_LINKS } from './module-links.mjs';

/* =========================================================
   Configuration
   ========================================================= */
// The shared key stays on the server (netlify/functions/gemini.mjs).
const API_URL = '/api/gemini';
const PROGRESS_URL = '/api/syllabus-progress';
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

const allTopics = SYLLABUS.flatMap(({ topics }) => topics);
const completedTopics = new Set();
const pendingTopics = new Set();
let progressLoaded = false;
let progressLoading = false;

function activeSyllabus() {
  return SYLLABUS.find(({ name }) => name === $('filterSubject').value);
}

function updateSyllabusProgress() {
  const topics = activeSyllabus()?.topics ?? allTopics;
  const completed = topics.filter(([id]) => completedTopics.has(id)).length;
  const bar = $('syllabusBar');
  bar.max = topics.length;
  if (progressLoaded) bar.value = completed;
  else if (!progressLoading) bar.value = 0;
  else bar.removeAttribute('value');

  $('syllabusPercent').textContent = progressLoaded ? `${Math.round(completed / topics.length * 100)}%` : '—';
  $('syllabusCount').textContent = progressLoaded ? `${completed} of ${topics.length} modules complete` : '';

  $('syllabusTopics').querySelectorAll('input').forEach((input) => {
    input.checked = completedTopics.has(input.value);
    input.disabled = !progressLoaded;
    input.setAttribute('aria-disabled', String(pendingTopics.has(input.value)));
  });
}

function renderSyllabus() {
  const subject = activeSyllabus();
  $('syllabus').dataset.subject = subject?.id ?? 'all';
  $('syllabusScope').textContent = subject?.name ?? 'All subjects';
  $('syllabusHint').textContent = subject
    ? 'Tick each module as you finish it.'
    : 'Choose a subject to open its study checklist.';

  const list = el('ul', subject ? 'syllabus-checklist' : 'syllabus-subjects');
  if (subject) {
    subject.topics.forEach(([id, title]) => {
      const item = el('li');
      const label = el('label', 'syllabus-topic');
      const input = el('input');
      input.type = 'checkbox';
      input.value = id;
      input.addEventListener('change', () => saveSyllabusTopic(id, input.checked));
      label.append(input, el('span', '', title));
      item.append(label);
      list.append(item);
    });
  } else {
    SYLLABUS.forEach(({ id, name }) => {
      const item = el('li');
      const button = el('button', 'syllabus-subject', name);
      button.type = 'button';
      button.dataset.subject = id;
      button.addEventListener('click', () => {
        $('filterSubject').value = name;
        renderSubjectView();
        $('filterSubject').focus();
      });
      item.append(button);
      list.append(item);
    });
  }
  $('syllabusTopics').replaceChildren(list);
  updateSyllabusProgress();
}

async function requestSyllabus(options) {
  const response = await fetch(PROGRESS_URL, {
    cache: 'no-store', signal: AbortSignal.timeout(10000), ...options,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) throw new Error(response.status === 409 ? payload?.error : '');
  return payload;
}

async function loadSyllabusProgress() {
  if (progressLoading || progressLoaded) return;
  progressLoading = true;
  $('syllabusRetry').hidden = true;
  $('syllabusStatus').textContent = 'Loading progress…';
  updateSyllabusProgress();
  try {
    const { completed } = await requestSyllabus();
    if (!Array.isArray(completed)) throw new Error();
    completed.forEach((id) => completedTopics.add(id));
    progressLoaded = true;
    $('syllabusStatus').textContent = 'Progress is saved for this browser.';
  } catch {
    $('syllabusStatus').textContent = 'Progress couldn’t load. Check your connection and retry.';
    $('syllabusRetry').hidden = false;
  } finally {
    progressLoading = false;
    updateSyllabusProgress();
  }
}

async function saveSyllabusTopic(id, complete) {
  if (!progressLoaded || pendingTopics.has(id)) {
    updateSyllabusProgress();
    return;
  }

  const wasComplete = completedTopics.has(id);
  pendingTopics.add(id);
  if (complete) completedTopics.add(id);
  else completedTopics.delete(id);
  updateSyllabusProgress();
  $('syllabusStatus').textContent = 'Saving progress…';

  try {
    const result = await requestSyllabus({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topicId: id, complete }),
    });
    if (result.complete !== complete) throw new Error();
    if (complete) logActivity();
    if (pendingTopics.size === 1 && $('syllabusStatus').textContent === 'Saving progress…') {
      $('syllabusStatus').textContent = 'Progress saved for this browser.';
    }
  } catch (error) {
    if (wasComplete) completedTopics.add(id);
    else completedTopics.delete(id);
    $('syllabusStatus').textContent = error.message.startsWith('Allow cookies')
      ? error.message : 'That change couldn’t be saved. Try ticking the module again.';
  } finally {
    pendingTopics.delete(id);
    updateSyllabusProgress();
  }
}

function renderSubjectView() {
  renderSyllabus();
}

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
const SPLIT_KEY = 'studydesk.split.v1';
const MAX_STORED_TEXT = 40000;
const MAX_FILE_BYTES = 25 * 1024 * 1024;

const MODULES = SYLLABUS.flatMap((subject) =>
  subject.topics.map(([id, title]) => ({ id, title, subject: subject.name })));
const findModule = (id) => MODULES.find((m) => m.id === id);

function loadLast() {
  try {
    const data = JSON.parse(store.get(LAST_KEY));
    return findModule(data?.id) ? data : null;
  } catch { return null; }
}

// lastAccessedModule: { id, title, text }
let lastAccessedModule = loadLast();
let localPdf = null; // { id, url } kept in memory only

function setLastAccessed(id) {
  const module = findModule(id);
  if (!module) return;
  lastAccessedModule = { id, title: module.title, text: store.get(TEXT_KEY + id) ?? '' };
  store.set(LAST_KEY, JSON.stringify(lastAccessedModule));
}

// Google Drive pages refuse to load inside frames unless they use the preview address.
function embedUrl(link) {
  const url = safeUrl(link);
  if (!url) return '';
  const file = url.match(/^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)/);
  if (file) return `https://drive.google.com/file/d/${file[1]}/preview`;
  const folder = url.match(/^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([\w-]+)/);
  if (folder) return `https://drive.google.com/embeddedfolderview?id=${folder[1]}#list`;
  if (/\.pptx?(?:$|[?#])/i.test(new URL(url).pathname + new URL(url).search)) {
    return `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(url)}`;
  }
  return url;
}

function setLink(anchor, href) {
  const url = safeUrl(href);
  if (url) { anchor.href = url; anchor.removeAttribute('aria-disabled'); anchor.removeAttribute('tabindex'); }
  else { anchor.removeAttribute('href'); anchor.setAttribute('aria-disabled', 'true'); anchor.tabIndex = -1; }
}

function setViewerMsg(text) { $('viewerMsg').textContent = text; }

function renderViewer() {
  const id = lastAccessedModule?.id;
  const module = findModule(id);
  const viewer = $('viewer');
  const links = MODULE_LINKS[id] ?? {};
  setLink($('linkMaterial'), links.material);
  setLink($('linkPractice'), links.practice);
  if (!module) { viewer.replaceChildren(el('p', 'empty', 'Choose a module to start.')); return; }

  const text = store.get(TEXT_KEY + id);
  if (localPdf?.id === id) {
    const frame = el('iframe');
    frame.src = localPdf.url;
    frame.title = `${module.title} (your PDF)`;
    viewer.replaceChildren(frame);
  } else if (text) {
    const box = el('div', 'viewer-text');
    renderMarkdown(box, text);
    viewer.replaceChildren(box);
  } else if (embedUrl(links.material)) {
    const frame = el('iframe');
    frame.src = embedUrl(links.material);
    frame.title = `${module.title} material`;
    frame.referrerPolicy = 'no-referrer';
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-forms');
    viewer.replaceChildren(frame);
    setViewerMsg('If the material does not appear, use “Material ↗” to open it in a new tab.');
    return;
  } else {
    viewer.replaceChildren(el('p', 'empty',
      'No material for this module yet. Use “Open file” to read your own PDF, PPT or PPTX here.'));
  }
  setViewerMsg('');
}

function fillSubjectSelect() {
  fillSelect($('workspaceSubject'), SUBJECTS);
}

// Lists only the modules of the chosen subject.
function fillModuleSelect(subjectName) {
  const select = $('moduleSelect');
  select.replaceChildren();
  SYLLABUS.find(({ name }) => name === subjectName)?.topics
    .forEach(([id, title]) => select.add(new Option(title, id)));
}

// Runs whenever the student switches to a module (dropdown, upload or start-up).
function openModule(id, { fromUpload = false } = {}) {
  if (!findModule(id)) return;
  const changed = lastAccessedModule?.id !== id;
  setLastAccessed(id);
  const subject = findModule(id).subject;
  if ($('workspaceSubject').value !== subject) {
    $('workspaceSubject').value = subject;
    fillModuleSelect(subject);
  }
  $('moduleSelect').value = id;
  setViewerMsg('');
  renderViewer();
  renderNotes();
  renderFlashcards();
  if ((changed || fromUpload) && $('fcAuto').checked && aiReady && !loadDeck(id)) generateFlashcards();
}

// A .pptx file is a zip archive. Read the slide XML files and keep their text.
async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function readPptxText(file) {
  const buffer = await file.arrayBuffer();
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let end = -1;
  for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 66000); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error('Not a valid .pptx file.');
  const count = view.getUint16(end + 10, true);
  let pos = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const slides = [];
  for (let n = 0; n < count && pos + 46 <= buffer.byteLength; n++) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const method = view.getUint16(pos + 10, true);
    const size = view.getUint32(pos + 20, true);
    const nameLength = view.getUint16(pos + 28, true);
    const extraLength = view.getUint16(pos + 30, true);
    const commentLength = view.getUint16(pos + 32, true);
    const offset = view.getUint32(pos + 42, true);
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLength));
    pos += 46 + nameLength + extraLength + commentLength;
    const match = name.match(/^ppt\/slides\/slide(\d+)\.xml$/);
    if (!match || size > 5_000_000) continue;
    const start = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
    const raw = bytes.subarray(start, start + size);
    const xml = decoder.decode(method === 8 ? await inflateRaw(raw) : raw);
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const lines = [...doc.getElementsByTagName('a:p')]
      .map((p) => [...p.getElementsByTagName('a:t')].map((t) => t.textContent).join('').trim())
      .filter(Boolean);
    slides.push({ number: Number(match[1]), lines });
  }
  return slides.sort((x, y) => x.number - y.number)
    .map(({ number, lines }) => `### Slide ${number}\n${lines.map((l) => `- ${l.replace(/`/g, "'")}`).join('\n')}`)
    .join('\n\n');
}

async function handleFile(file) {
  const id = lastAccessedModule?.id;
  if (!file || !id) return;
  const name = file.name.toLowerCase();
  const kind = name.endsWith('.pdf') ? 'pdf' : name.endsWith('.pptx') ? 'pptx' : name.endsWith('.ppt') ? 'ppt' : '';
  if (!kind) { setViewerMsg('Choose a PDF, PPT or PPTX file.'); return; }
  if (file.size > MAX_FILE_BYTES) { setViewerMsg('That file is over 25 MB. Choose a smaller one.'); return; }

  if (localPdf?.id === id) { URL.revokeObjectURL(localPdf.url); localPdf = null; }
  let message;
  if (kind === 'pdf') {
    localPdf = { id, url: URL.createObjectURL(file) };
    store.remove(TEXT_KEY + id);
    message = 'PDF opened for this visit only. Flashcards use the module name, since PDF text can’t be read here. A .pptx file gives the AI its real text.';
  } else if (kind === 'pptx') {
    let text = '';
    try { text = (await readPptxText(file)).slice(0, MAX_STORED_TEXT); } catch { /* handled below */ }
    if (!text) { setViewerMsg('Couldn’t read any text from that PPTX. Try exporting it as a PDF.'); return; }
    message = store.set(TEXT_KEY + id, text)
      ? 'Slide text saved in this browser.' : 'Opened, but this browser blocked saving it.';
  } else {
    store.remove(TEXT_KEY + id);
    message = 'Old .ppt files can’t be previewed here. Save the file as .pptx or PDF to read it in the viewer.';
  }
  openModule(id, { fromUpload: true });
  setViewerMsg(message);
  logActivity();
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
  if (allMastered && !completedTopics.has(fc.id)) saveSyllabusTopic(fc.id, true);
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
   Split-screen layout
   ========================================================= */
let split = 0.5;

function setSplit(value, { save = true } = {}) {
  split = Math.min(0.8, Math.max(0.2, value));
  $('wsPanes').style.setProperty('--split', String(split));
  $('divider').setAttribute('aria-valuenow', String(Math.round(split * 100)));
  if (save) store.set(SPLIT_KEY, String(split));
}

function initSplit() {
  const saved = Number(store.get(SPLIT_KEY));
  setSplit(saved >= 0.2 && saved <= 0.8 ? saved : 0.5, { save: false });
  const divider = $('divider');
  divider.addEventListener('pointerdown', (event) => {
    divider.setPointerCapture(event.pointerId);
    divider.classList.add('dragging');
  });
  divider.addEventListener('pointermove', (event) => {
    if (!divider.hasPointerCapture(event.pointerId)) return;
    const rect = $('wsPanes').getBoundingClientRect();
    setSplit((event.clientX - rect.left) / (rect.width - 12), { save: false });
  });
  const stop = (event) => {
    if (divider.hasPointerCapture(event.pointerId)) divider.releasePointerCapture(event.pointerId);
    divider.classList.remove('dragging');
    store.set(SPLIT_KEY, String(split));
  };
  divider.addEventListener('pointerup', stop);
  divider.addEventListener('pointercancel', stop);
  divider.addEventListener('keydown', (event) => {
    const step = { ArrowLeft: -0.05, ArrowRight: 0.05 }[event.key];
    if (step) { event.preventDefault(); setSplit(split + step); }
    else if (event.key === 'Home') { event.preventDefault(); setSplit(0.2); }
    else if (event.key === 'End') { event.preventDefault(); setSplit(0.8); }
  });
  $('splitLeft').addEventListener('click', () => setSplit(0.8));
  $('splitRight').addEventListener('click', () => setSplit(0.2));
  $('splitReset').addEventListener('click', () => setSplit(0.5));

  const showPane = (pane) => {
    $('workspace').dataset.mobile = pane;
    $('mtMaterial').setAttribute('aria-pressed', String(pane === 'material'));
    $('mtTools').setAttribute('aria-pressed', String(pane === 'tools'));
  };
  $('mtMaterial').addEventListener('click', () => showPane('material'));
  $('mtTools').addEventListener('click', () => showPane('tools'));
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
        displayMode, output: 'mathml', trust: false, maxExpand: 200, maxSize: 16,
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
  fillSelect($('filterSubject'), SUBJECTS, 'All subjects');
  $('filterSubject').addEventListener('change', renderSubjectView);
  $('syllabusRetry').addEventListener('click', loadSyllabusProgress);
  window.addEventListener('online', loadSyllabusProgress);
  $('nextSemBtn').addEventListener('click', () => $('semDialog').showModal());
  $('semClose').addEventListener('click', () => $('semDialog').close());
  renderSubjectView();
  loadSyllabusProgress();

  fillSubjectSelect();
  fillModuleSelect(SUBJECTS[0]);
  $('workspaceSubject').addEventListener('change', () => {
    fillModuleSelect($('workspaceSubject').value);
    openModule($('moduleSelect').value);
  });
  $('moduleSelect').addEventListener('change', () => openModule($('moduleSelect').value));
  $('openFileBtn').addEventListener('click', () => $('fileInput').click());
  $('fileInput').addEventListener('change', () => {
    const [file] = $('fileInput').files;
    $('fileInput').value = '';
    handleFile(file);
  });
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
  initSplit();
  renderStreak();
  openModule(lastAccessedModule?.id ?? MODULES[0].id);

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

  addBotMessage('Hi! Ask a Semester 1 syllabus question or paste a PYQ. If the live AI is unavailable, I answer from built-in samples.');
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
