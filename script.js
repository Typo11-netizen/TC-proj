'use strict';

/* =========================================================
   Configuration
   ========================================================= */
// The shared key stays on the server (netlify/functions/gemini.mjs).
const API_URL = '/api/gemini';
const TIMEOUT_MS = 30000;

const DATA_STORE = 'studydesk.resources.v1';

const SUBJECTS = [
  'Programming in C',
  'Engineering Chemistry',
  'Applied Mathematics-I',
  'Basic Electrical Engineering'
];
const TYPES = ['Lecture Notes', 'PYQs (2023–2025)', 'Question Banks'];

/* To share files with EVERY visitor, paste their links into the url fields
   below and redeploy. Links added through the website stay in one browser. */
const SEED = [
  { id: 's01', subject: SUBJECTS[0], type: TYPES[0], title: 'C Fundamentals: Data Types, Operators and Control Flow', url: '' },
  { id: 's02', subject: SUBJECTS[0], type: TYPES[1], title: 'Programming in C: End-Semester Papers', url: '' },
  { id: 's03', subject: SUBJECTS[0], type: TYPES[2], title: 'Arrays, Pointers and Functions: Practice Questions', url: '' },
  { id: 's04', subject: SUBJECTS[1], type: TYPES[0], title: 'Water Technology: Hardness and Softening', url: '' },
  { id: 's05', subject: SUBJECTS[1], type: TYPES[1], title: 'Engineering Chemistry: End-Semester Papers', url: '' },
  { id: 's06', subject: SUBJECTS[1], type: TYPES[2], title: 'Electrochemistry and Corrosion: Question Bank', url: '' },
  { id: 's07', subject: SUBJECTS[2], type: TYPES[0], title: 'Matrices: Rank, Eigenvalues and Cayley–Hamilton', url: '' },
  { id: 's08', subject: SUBJECTS[2], type: TYPES[1], title: 'Applied Mathematics-I: End-Semester Papers', url: '' },
  { id: 's09', subject: SUBJECTS[2], type: TYPES[2], title: 'Differential Calculus: Important Problems', url: '' },
  { id: 's10', subject: SUBJECTS[3], type: TYPES[0], title: 'DC Circuits: KCL, KVL and Network Theorems', url: '' },
  { id: 's11', subject: SUBJECTS[3], type: TYPES[1], title: 'Basic Electrical Engineering: End-Semester Papers', url: '' },
  { id: 's12', subject: SUBJECTS[3], type: TYPES[2], title: 'AC Circuits and Transformers: Question Bank', url: '' }
];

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

/* =========================================================
   Repository
   ========================================================= */
// Only user changes are saved, so edits to SEED still appear after redeploys.
function loadSaved() {
  try {
    const data = JSON.parse(store.get(DATA_STORE));
    return {
      added: Array.isArray(data?.added)
        ? data.added.filter((r) => r && typeof r.title === 'string' && SUBJECTS.includes(r.subject) && TYPES.includes(r.type))
        : [],
      links: data?.links && typeof data.links === 'object' ? data.links : {}
    };
  } catch { return { added: [], links: {} }; }
}

let saved = loadSaved();
let editingId = null; // seed item that is receiving its link

const allResources = () => [
  ...saved.added.map((r) => ({ ...r, custom: true })),
  ...SEED.map((r) => ({ ...r, url: r.url || saved.links[r.id] || '' }))
];

const persist = () => store.set(DATA_STORE, JSON.stringify(saved));

function renderResources() {
  const subject = $('filterSubject').value;
  const type = $('filterType').value;
  const items = allResources();
  const shown = items.filter((r) =>
    (subject === 'all' || r.subject === subject) && (type === 'all' || r.type === type));

  $('resultCount').textContent = `Showing ${shown.length} of ${items.length} resources`;
  const list = $('resourceList');
  list.replaceChildren();

  if (!shown.length) {
    const li = el('li');
    li.append(el('p', 'empty', 'No resources match these filters.'));
    list.append(li);
    return;
  }

  shown.forEach((r) => {
    const li = el('li', 'resource');
    const info = el('div', 'resource-info');
    const tags = el('div', 'tags');
    const url = safeUrl(r.url);
    tags.append(el('span', 'tag', r.subject), el('span', 'tag', r.type));
    if (!url) tags.append(el('span', 'tag pending', 'To be uploaded'));
    info.append(el('p', 'resource-title', r.title), tags);

    const actions = el('div', 'resource-actions');
    if (url) {
      const open = el('a', 'btn btn-small', 'Open ↗');
      open.href = url;
      open.target = '_blank';
      open.rel = 'noopener noreferrer';
      actions.append(open);
    } else {
      const add = el('button', 'btn btn-small', 'Add link');
      add.type = 'button';
      add.addEventListener('click', () => startLinkEdit(r));
      actions.append(add);
    }
    if (r.custom) {
      const del = el('button', 'btn btn-small', 'Delete');
      del.type = 'button';
      del.addEventListener('click', () => {
        if (!confirm(`Delete "${r.title}"?`)) return;
        saved.added = saved.added.filter((x) => x.id !== r.id);
        persist();
        renderResources();
      });
      actions.append(del);
    } else if (saved.links[r.id]) {
      const edit = el('button', 'btn btn-small', 'Change link');
      edit.type = 'button';
      edit.addEventListener('click', () => startLinkEdit(r));
      actions.append(edit);
    }
    li.append(info, actions);
    list.append(li);
  });
}

function startLinkEdit(r) {
  resetUploadForm();
  editingId = r.id;
  $('upTitle').value = r.title;
  $('upSubject').value = r.subject;
  $('upType').value = r.type;
  $('upLink').value = r.url;
  ['upTitle', 'upSubject', 'upType'].forEach((id) => { $(id).disabled = true; });
  $('uploadSubmit').textContent = 'Save link';
  $('uploadBox').open = true;
  $('uploadBox').scrollIntoView({ block: 'nearest' });
  $('upLink').focus();
}

function resetUploadForm() {
  editingId = null;
  $('uploadForm').reset();
  ['upTitle', 'upSubject', 'upType'].forEach((id) => { $(id).disabled = false; });
  $('uploadSubmit').textContent = 'Add material';
  $('uploadMsg').textContent = '';
}

function handleUpload(event) {
  event.preventDefault();
  const title = $('upTitle').value.trim();
  const url = safeUrl($('upLink').value);
  if (!title) { $('uploadMsg').textContent = 'Please enter a title.'; return; }
  if (!url) { $('uploadMsg').textContent = 'Enter a full link starting with https:// or http://'; return; }

  if (editingId) {
    saved.links[editingId] = url;
  } else {
    const subject = $('upSubject').value;
    const type = $('upType').value;
    saved.added.unshift({ id: `u${Date.now()}`, title, subject, type, url });
    // Make sure the new item is visible under the current filters.
    if (!['all', subject].includes($('filterSubject').value)) $('filterSubject').value = 'all';
    if (!['all', type].includes($('filterType').value)) $('filterType').value = 'all';
  }

  const ok = persist();
  resetUploadForm();
  renderResources();
  if (ok) $('uploadBox').open = false;
  else $('uploadMsg').textContent = 'Added for now, but this browser blocked saving. It will be lost on reload.';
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
    if (aiReady) setStatus('connected', 'AI ready');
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
- Eigenvalues, Cayley–Hamilton and Leibniz theorem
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

// Minimal Markdown renderer. Builds DOM nodes, so model output is never run as HTML.
function inline(parent, text) {
  text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).forEach((part) => {
    if (/^`[^`]+`$/.test(part)) parent.append(el('code', '', part.slice(1, -1)));
    else if (/^\*\*[^*]+\*\*$/.test(part)) {
      const strong = el('strong');
      inline(strong, part.slice(2, -2));
      parent.append(strong);
    } else if (part) parent.append(part);
  });
}

function renderMarkdown(container, markdown) {
  let list = null;
  let code = null;
  markdown.split('\n').forEach((line) => {
    if (line.trim().startsWith('```')) {
      if (code) code = null;
      else {
        const pre = el('pre');
        code = el('code');
        pre.append(code);
        container.append(pre);
        list = null;
      }
      return;
    }
    if (code) { code.textContent += `${line}\n`; return; }

    const bullet = line.match(/^\s*([-*•]|\d+[.)])\s+(.*)/);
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
      return;
    }
    list = null;
    if (!line.trim()) return;
    const block = el(heading ? 'h4' : 'p');
    inline(block, heading ? heading[1] : line);
    container.append(block);
  });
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
function selectTab(tab) {
  ['tabChat', 'tabQuiz'].forEach((id) => {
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
  fillSelect($('filterType'), TYPES, 'All types');
  fillSelect($('upSubject'), SUBJECTS);
  fillSelect($('upType'), TYPES);
  $('filterSubject').addEventListener('change', renderResources);
  $('filterType').addEventListener('change', renderResources);
  $('uploadForm').addEventListener('submit', handleUpload);
  $('uploadCancel').addEventListener('click', () => { resetUploadForm(); $('uploadBox').open = false; });
  $('uploadBox').addEventListener('toggle', () => { if (!$('uploadBox').open && editingId) resetUploadForm(); });
  renderResources();

  store.remove('studydesk.geminiKey'); // clear keys saved by the earlier version

  ['tabChat', 'tabQuiz'].forEach((id) => {
    $(id).addEventListener('click', () => selectTab($(id)));
    $(id).addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      const other = $(id === 'tabChat' ? 'tabQuiz' : 'tabChat');
      selectTab(other);
      other.focus();
    });
  });

  addBotMessage('Hi! Ask a Semester 1 syllabus question or paste a PYQ. If the live AI is unavailable, I answer from built-in samples.');
  addChips($('suggestions'),
    ['Explain pointers in C', 'What is hardness of water?', 'State Kirchhoff’s laws', 'Cayley–Hamilton theorem'], ask);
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
