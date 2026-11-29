import { pgTable, primaryKey, text, uuid } from 'drizzle-orm/pg-core';

export const syllabusProgress = pgTable('syllabus_progress', {
  browserId: uuid('browser_id').notNull(),
  topicId: text('topic_id').notNull(),
}, (table) => [primaryKey({ columns: [table.browserId, table.topicId] })]);
