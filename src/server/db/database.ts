import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import BetterSqlite3 from "better-sqlite3";

export type SqliteDatabase = BetterSqlite3.Database;

const migrations = [
  {
    version: 1,
    sql: `
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL,
        username_key TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;

      CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL
      ) STRICT;

      CREATE INDEX sessions_user_id_idx ON sessions(user_id);
      CREATE INDEX sessions_expires_at_idx ON sessions(expires_at);

      CREATE TABLE apps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        icon TEXT NOT NULL,
        url TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;

      CREATE INDEX apps_user_created_idx ON apps(user_id, created_at DESC, id DESC);
    `,
  },
  {
    version: 2,
    sql: `
      CREATE TABLE categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;

      CREATE INDEX categories_user_position_idx ON categories(user_id, position, id);

      ALTER TABLE apps ADD COLUMN category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL;
      CREATE INDEX apps_category_idx ON apps(user_id, category_id);
    `,
  },
  {
    version: 3,
    sql: `
      ALTER TABLE apps ADD COLUMN sort_id INTEGER NOT NULL DEFAULT 0 CHECK(sort_id >= 0);

      WITH ranked AS (
        SELECT
          id,
          ROW_NUMBER() OVER (
            PARTITION BY user_id, category_id
            ORDER BY created_at DESC, id DESC
          ) - 1 AS next_sort_id
        FROM apps
      )
      UPDATE apps
      SET sort_id = (
        SELECT next_sort_id FROM ranked WHERE ranked.id = apps.id
      );

      CREATE INDEX apps_user_category_sort_idx
        ON apps(user_id, category_id, sort_id, id);
    `,
  },
  {
    version: 4,
    sql: `
      CREATE TABLE user_settings (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        allow_private_status_checks INTEGER NOT NULL DEFAULT 0
          CHECK(allow_private_status_checks IN (0, 1)),
        allow_insecure_status_tls INTEGER NOT NULL DEFAULT 0
          CHECK(allow_insecure_status_tls IN (0, 1)),
        updated_at TEXT NOT NULL
      ) STRICT;
    `,
  },
  {
    version: 5,
    sql: `
      ALTER TABLE user_settings ADD COLUMN dark_mode INTEGER NOT NULL DEFAULT 0
        CHECK(dark_mode IN (0, 1));
    `,
  },
] as const;

export function openDatabase(databasePath: string): SqliteDatabase {
  const resolvedPath =
    databasePath === ":memory:" ? databasePath : resolve(databasePath);

  if (resolvedPath !== ":memory:") {
    mkdirSync(dirname(resolvedPath), { recursive: true });
  }

  const database = new BetterSqlite3(resolvedPath);
  database.pragma("foreign_keys = ON");
  database.pragma("busy_timeout = 5000");

  if (resolvedPath !== ":memory:") {
    database.pragma("journal_mode = WAL");
  }

  migrateDatabase(database);
  return database;
}

export function migrateDatabase(database: SqliteDatabase): void {
  const currentVersion = database.pragma("user_version", {
    simple: true,
  }) as number;

  for (const migration of migrations) {
    if (migration.version <= currentVersion) {
      continue;
    }

    database.transaction(() => {
      database.exec(migration.sql);
      database.pragma(`user_version = ${migration.version}`);
    })();
  }
}
