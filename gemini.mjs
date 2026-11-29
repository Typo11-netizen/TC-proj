// Server-side proxy. The shared key lives only in the GEMINI_API_KEY
// environment variable on Netlify and is never sent to the browser.
const MODEL = 'gemini-3.5-flash-lite';
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const MAX_QUESTION = 6000;
const MAX_TOPIC = 200;
const MAX_HISTORY = 8;

const SYSTEM_PROMPT = `You are a patient tutor for first-year B.Tech students in India.
Subjects: Programming in C, Engineering Chemistry, Applied Mathematics-I, Basic Electrical Engineering.
Only help with studies; politely decline unrelated requests.
Answer in concise, structured Markdown: a short heading, then bullet points.
Show key formulas, steps or short code where useful. For exam questions, give an answer worth full marks.
Write maths in plain text or Unicode, not LaTeX. Keep it under 250 words unless a worked solution needs more.
If you are unsure, say so.`;

const QUIZ_SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      q: { type: 'STRING' },
      options: { type: 'ARRAY', items: { type: 'STRING' }, minItems: 4, maxItems: 4 },
      ans: { type: 'INTEGER' }
    },
    required: ['q', 'options', 'ans']
  }
};

const reply = (status, data) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

const isText = (value, max) =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;

// The browser sends only a question or a topic. The model and prompts are fixed here,
// so visitors cannot use the key as a general-purpose Gemini endpoint.
function buildRequest(input) {
  if (input?.mode === 'chat' && isText(input.question, MAX_QUESTION)) {
    const history = (Array.isArray(input.history) ? input.history : [])
      .slice(-MAX_HISTORY)
      .filter((t) => t && ['user', 'model'].includes(t.role) && isText(t.text, MAX_QUESTION * 2));
    return {
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [...history, { role: 'user', text: input.question }]
        .map((t) => ({ role: t.role, parts: [{ text: t.text }] })),
      generationConfig: { maxOutputTokens: 2048 }
    };
  }
  if (input?.mode === 'quiz' && isText(input.topic, MAX_TOPIC)) {
    const prompt = `Create 5 multiple-choice questions for a first-year B.Tech student.
Topic: ${JSON.stringify(input.topic)}
Return only a JSON array in this exact shape:
[{"q": "question", "options": ["a", "b", "c", "d"], "ans": 0}]
Rules: exactly 4 options, exactly one correct, "ans" is the zero-based index of the correct option,
vary the position of the correct answer, plain text only, check every answer carefully.`;
    return {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: QUIZ_SCHEMA,
        maxOutputTokens: 2048
      }
    };
  }
  return null;
}

export default async (req) => {
  const key = Netlify.env.get('GEMINI_API_KEY');

  // Status check used by the badge. It reveals only whether a key is set.
  if (req.method === 'GET') return reply(200, { configured: Boolean(key), model: MODEL });

  const origin = req.headers.get('origin');
  if (origin && origin !== new URL(req.url).origin) return reply(403, { error: 'Request not allowed.' });
  if (!key) return reply(503, { error: 'The shared API key is not set up yet.' });

  let body;
  try { body = buildRequest(await req.json()); } catch { body = null; }
  if (!body) return reply(400, { error: 'The question or topic is missing or too long.' });

  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(25000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      // Details go to the Netlify function log, not to visitors.
      console.error('Gemini error', res.status, data?.error?.message);
      if (res.status === 429) return reply(429, { error: 'The shared AI limit is reached. Try again shortly.' });
      return reply(502, { error: `Gemini request failed (code ${res.status}).` });
    }
    const text = (data?.candidates?.[0]?.content?.parts || [])
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text).join('').trim();
    return text ? reply(200, { text }) : reply(502, { error: 'Gemini returned an empty response.' });
  } catch (error) {
    console.error('Gemini request error', error.name);
    return reply(504, { error: 'Gemini did not respond in time.' });
  }
};

export const config = {
  path: '/api/gemini',
  method: ['GET', 'POST'],
  // A whole classroom on one Wi-Fi shares one IP address. Raise this if needed.
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] }
};
