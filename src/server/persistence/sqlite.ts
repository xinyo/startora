import type {
  AppRecord,
  CategoryRecord,
  Persistence,
  SessionRecord,
  UserRecord,
} from "../../shared/persistence.js";
import type { SqliteDatabase } from "../db/database.js";

interface UserRow {
  id: number;
  username: string;
  username_key: string;
  password_hash: string;
  created_at: string;
}

interface SessionRow {
  token_hash: string;
  user_id: number;
  expires_at: string;
  created_at: string;
  last_seen_at: string;
}

interface AppRow {
  id: number;
  user_id: number;
  name: string;
  icon: string;
  url: string;
  category_id: number | null;
  sort_id: number;
  created_at: string;
  updated_at: string;
}

interface CategoryRow {
  id: number;
  user_id: number;
  name: string;
  position: number;
  created_at: string;
  updated_at: string;
}

function mapUser(row: UserRow): UserRecord {
  return {
    id: row.id,
    username: row.username,
    usernameKey: row.username_key,
    passwordHash: row.password_hash,
    createdAt: row.created_at,
  };
}

function mapSession(row: SessionRow): SessionRecord {
  return {
    tokenHash: row.token_hash,
    userId: row.user_id,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
  };
}

function mapApp(row: AppRow): AppRecord {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    icon: row.icon,
    url: row.url,
    categoryId: row.category_id,
    sortId: row.sort_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCategory(row: CategoryRow): CategoryRecord {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    position: row.position,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createSqlitePersistence(database: SqliteDatabase): Persistence {
  const findUserByKey = database.prepare(`
    SELECT id, username, username_key, password_hash, created_at
    FROM users WHERE username_key = ?
  `);
  const findUserById = database.prepare(`
    SELECT id, username, username_key, password_hash, created_at
    FROM users WHERE id = ?
  `);
  const insertUser = database.prepare(`
    INSERT INTO users (username, username_key, password_hash, created_at)
    VALUES (?, ?, ?, ?)
  `);
  const findSession = database.prepare(`
    SELECT token_hash, user_id, expires_at, created_at, last_seen_at
    FROM sessions WHERE token_hash = ?
  `);
  const insertSession = database.prepare(`
    INSERT INTO sessions (token_hash, user_id, expires_at, created_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const updateSession = database.prepare(`
    UPDATE sessions SET user_id = ?, expires_at = ?, created_at = ?, last_seen_at = ?
    WHERE token_hash = ?
  `);
  const deleteSession = database.prepare("DELETE FROM sessions WHERE token_hash = ?");
  const deleteExpiredSessions = database.prepare(
    "DELETE FROM sessions WHERE expires_at <= ?",
  );
  const listApps = database.prepare(`
    SELECT id, user_id, name, icon, url, category_id, sort_id, created_at, updated_at
    FROM apps WHERE user_id = ?
  `);
  const findApp = database.prepare(`
    SELECT id, user_id, name, icon, url, category_id, sort_id, created_at, updated_at
    FROM apps WHERE user_id = ? AND id = ?
  `);
  const insertApp = database.prepare(`
    INSERT INTO apps (
      user_id, name, icon, url, category_id, sort_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const updateApp = database.prepare(`
    UPDATE apps
    SET name = ?, icon = ?, url = ?, category_id = ?, sort_id = ?,
        created_at = ?, updated_at = ?
    WHERE user_id = ? AND id = ?
  `);
  const deleteApp = database.prepare("DELETE FROM apps WHERE user_id = ? AND id = ?");
  const listCategories = database.prepare(`
    SELECT id, user_id, name, position, created_at, updated_at
    FROM categories WHERE user_id = ?
  `);
  const findCategory = database.prepare(`
    SELECT id, user_id, name, position, created_at, updated_at
    FROM categories WHERE user_id = ? AND id = ?
  `);
  const insertCategory = database.prepare(`
    INSERT INTO categories (user_id, name, position, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const updateCategory = database.prepare(`
    UPDATE categories
    SET name = ?, position = ?, created_at = ?, updated_at = ?
    WHERE user_id = ? AND id = ?
  `);
  const deleteCategory = database.prepare(
    "DELETE FROM categories WHERE user_id = ? AND id = ?",
  );

  return {
    transaction<T>(operation: () => T): T {
      return database.transaction(operation)();
    },

    users: {
      findByUsernameKey(usernameKey) {
        const row = findUserByKey.get(usernameKey) as UserRow | undefined;
        return row ? mapUser(row) : undefined;
      },
      findById(id) {
        const row = findUserById.get(id) as UserRow | undefined;
        return row ? mapUser(row) : undefined;
      },
      insert(input) {
        try {
          const result = insertUser.run(
            input.username,
            input.usernameKey,
            input.passwordHash,
            input.createdAt,
          );
          const row = findUserById.get(Number(result.lastInsertRowid)) as UserRow;
          return mapUser(row);
        } catch (error) {
          if (
            error instanceof Error &&
            error.message.includes("UNIQUE constraint failed")
          ) {
            return null;
          }
          throw error;
        }
      },
    },

    sessions: {
      findByTokenHash(tokenHash) {
        const row = findSession.get(tokenHash) as SessionRow | undefined;
        return row ? mapSession(row) : undefined;
      },
      insert(session) {
        insertSession.run(
          session.tokenHash,
          session.userId,
          session.expiresAt,
          session.createdAt,
          session.lastSeenAt,
        );
      },
      update(session) {
        updateSession.run(
          session.userId,
          session.expiresAt,
          session.createdAt,
          session.lastSeenAt,
          session.tokenHash,
        );
      },
      delete(tokenHash) {
        deleteSession.run(tokenHash);
      },
      deleteExpired(expiresAtOrBefore) {
        deleteExpiredSessions.run(expiresAtOrBefore);
      },
    },

    apps: {
      list(userId) {
        return (listApps.all(userId) as AppRow[]).map(mapApp);
      },
      find(userId, appId) {
        const row = findApp.get(userId, appId) as AppRow | undefined;
        return row ? mapApp(row) : undefined;
      },
      insert(input) {
        const result = insertApp.run(
          input.userId,
          input.name,
          input.icon,
          input.url,
          input.categoryId,
          input.sortId,
          input.createdAt,
          input.updatedAt,
        );
        const row = findApp.get(input.userId, Number(result.lastInsertRowid)) as AppRow;
        return mapApp(row);
      },
      update(app) {
        updateApp.run(
          app.name,
          app.icon,
          app.url,
          app.categoryId,
          app.sortId,
          app.createdAt,
          app.updatedAt,
          app.userId,
          app.id,
        );
      },
      delete(userId, appId) {
        return deleteApp.run(userId, appId).changes > 0;
      },
    },

    categories: {
      list(userId) {
        return (listCategories.all(userId) as CategoryRow[]).map(mapCategory);
      },
      find(userId, categoryId) {
        const row = findCategory.get(userId, categoryId) as
          | CategoryRow
          | undefined;
        return row ? mapCategory(row) : undefined;
      },
      insert(input) {
        const result = insertCategory.run(
          input.userId,
          input.name,
          input.position,
          input.createdAt,
          input.updatedAt,
        );
        const row = findCategory.get(
          input.userId,
          Number(result.lastInsertRowid),
        ) as CategoryRow;
        return mapCategory(row);
      },
      update(category) {
        updateCategory.run(
          category.name,
          category.position,
          category.createdAt,
          category.updatedAt,
          category.userId,
          category.id,
        );
      },
      delete(userId, categoryId) {
        return deleteCategory.run(userId, categoryId).changes > 0;
      },
    },
  };
}

