import { randomUUID } from 'node:crypto';
import type { Config } from '@netlify/functions';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/netlify-db';
import { syllabusProgress } from '../../db/schema.js';
import { SYLLABUS } from '../../public/syllabus-data.mjs';

function reply(status: number, data: object, cookie?: string) {
  const headers = new Headers({ 'Cache-Control': 'private, no-store' });
  if (cookie) headers.set('Set-Cookie', cookie);
  return Response.json(data, { status, headers });
}

export default async (request: Request) => {
  const cookieName = '__Host-studydesk-progress';
  const cookie = (request.headers.get('cookie') || '').split(/;\s*/)
    .find((entry) => entry.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
  const browserId = cookie && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(cookie)
    ? cookie : null;

  try {
    if (request.method === 'GET') {
      if (!browserId) {
        const session = `${cookieName}=${randomUUID()}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=31536000`;
        return reply(200, { completed: [] }, session);
      }
      const rows = await drizzle().select({ topicId: syllabusProgress.topicId })
        .from(syllabusProgress).where(eq(syllabusProgress.browserId, browserId));
      return reply(200, { completed: rows.map((row) => row.topicId) });
    }
    if (request.method !== 'POST') return reply(405, { error: 'Method not allowed.' });
    if (request.headers.get('origin') !== new URL(request.url).origin) {
      return reply(403, { error: 'Request not allowed.' });
    }
    if (!browserId) return reply(409, { error: 'Allow cookies for this site, then reload to save your progress.' });
    if (!request.headers.get('content-type')?.startsWith('application/json')) {
      return reply(415, { error: 'Expected JSON.' });
    }

    const input = await request.json().catch(() => null);
    const topicId = input?.topicId;
    if (typeof topicId !== 'string' || typeof input?.complete !== 'boolean' ||
        !SYLLABUS.some((subject) => subject.topics.some(([id]) => id === topicId))) {
      return reply(400, { error: 'Choose a valid syllabus topic.' });
    }

    const db = drizzle();
    if (input.complete) {
      await db.insert(syllabusProgress).values({ browserId, topicId }).onConflictDoNothing();
    } else {
      await db.delete(syllabusProgress).where(and(
        eq(syllabusProgress.browserId, browserId), eq(syllabusProgress.topicId, topicId),
      ));
    }
    return reply(200, { complete: input.complete });
  } catch {
    console.error('Syllabus progress database request failed.');
    return reply(503, { error: 'Progress is temporarily unavailable. Please try again.' });
  }
};

export const config: Config = {
  path: '/api/syllabus-progress',
  method: ['GET', 'POST'],
};
