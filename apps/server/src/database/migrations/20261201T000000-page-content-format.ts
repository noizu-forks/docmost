import { Kysely } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  // SemText mode: pages authored as whitelisted sem-* HTML keep their source
  // in text_content; markdown pages (the default) are untouched.
  await db.schema
    .alterTable('pages')
    .addColumn('content_format', 'text', (col) =>
      col.notNull().defaultTo('markdown'),
    )
    .execute();
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.alterTable('pages').dropColumn('content_format').execute();
}
