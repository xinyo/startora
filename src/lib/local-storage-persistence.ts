import { ServiceError } from "@/shared/errors";
import type {
  AppRecord,
  CategoryRecord,
  Persistence,
  SessionRecord,
  UserRecord,
} from "@/shared/persistence";
import type { UserSettings } from "@/types/contracts";

const DATABASE_VERSION = 3;
const LEGACY_TIMESTAMP = "1970-01-01T00:00:00Z";
const DEFAULT_SETTINGS: UserSettings = {
  allowPrivateStatusChecks: false,
  allowInsecureStatusTls: false,
  darkMode: false,
};

interface LocalDatabase {
  version: typeof DATABASE_VERSION;
  nextUserId: number;
  nextAppId: number;
  nextCategoryId: number;
  usersById: Record<number, UserRecord>;
  userIds: number[];
  appsById: Record<number, AppRecord>;
  categoriesById: Record<number, CategoryRecord>;
  settingsByUserId: Record<number, UserSettings>;
  sessionsByTokenHash: Record<string, SessionRecord>;
  activeSessionToken: string | null;
}

function emptyDatabase(): LocalDatabase {
  return {
    version: DATABASE_VERSION,
    nextUserId: 1,
    nextAppId: 1,
    nextCategoryId: 1,
    usersById: {},
    userIds: [],
    appsById: {},
    categoriesById: {},
    settingsByUserId: {},
    sessionsByTokenHash: {},
    activeSessionToken: null,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isUser(value: unknown): value is UserRecord {
  return (
    isRecord(value) &&
    isPositiveInteger(value.id) &&
    typeof value.username === "string" &&
    typeof value.usernameKey === "string" &&
    typeof value.passwordHash === "string" &&
    typeof value.createdAt === "string"
  );
}

function isApp(value: unknown): value is AppRecord {
  return (
    isRecord(value) &&
    isPositiveInteger(value.id) &&
    isPositiveInteger(value.userId) &&
    typeof value.name === "string" &&
    typeof value.icon === "string" &&
    typeof value.url === "string" &&
    (value.categoryId === null || isPositiveInteger(value.categoryId)) &&
    typeof value.sortId === "number" &&
    Number.isSafeInteger(value.sortId) &&
    value.sortId >= 0 &&
    typeof value.createdAt === "string" &&
    typeof value.updatedAt === "string"
  );
}

function isCategory(value: unknown): value is CategoryRecord {
  return (
    isRecord(value) &&
    isPositiveInteger(value.id) &&
    isPositiveInteger(value.userId) &&
    typeof value.name === "string" &&
    Number.isSafeInteger(value.position) &&
    typeof value.createdAt === "string" &&
    typeof value.updatedAt === "string"
  );
}

function isSession(value: unknown): value is SessionRecord {
  return (
    isRecord(value) &&
    typeof value.tokenHash === "string" &&
    isPositiveInteger(value.userId) &&
    typeof value.expiresAt === "string" &&
    typeof value.createdAt === "string" &&
    typeof value.lastSeenAt === "string"
  );
}

function isSettings(value: unknown): value is UserSettings {
  return (
    isRecord(value) &&
    typeof value.allowPrivateStatusChecks === "boolean" &&
    typeof value.allowInsecureStatusTls === "boolean" &&
    typeof value.darkMode === "boolean"
  );
}

function isDatabase(value: unknown): value is LocalDatabase {
  return (
    isRecord(value) &&
    value.version === DATABASE_VERSION &&
    isPositiveInteger(value.nextUserId) &&
    isPositiveInteger(value.nextAppId) &&
    isPositiveInteger(value.nextCategoryId) &&
    isRecord(value.usersById) &&
    Object.values(value.usersById).every(isUser) &&
    Array.isArray(value.userIds) &&
    value.userIds.every(isPositiveInteger) &&
    isRecord(value.appsById) &&
    Object.values(value.appsById).every(isApp) &&
    isRecord(value.categoriesById) &&
    Object.values(value.categoriesById).every(isCategory) &&
    isRecord(value.settingsByUserId) &&
    Object.entries(value.settingsByUserId).every(
      ([userId, settings]) =>
        isPositiveInteger(Number(userId)) && isSettings(settings),
    ) &&
    isRecord(value.sessionsByTokenHash) &&
    Object.values(value.sessionsByTokenHash).every(isSession) &&
    (value.activeSessionToken === null ||
      typeof value.activeSessionToken === "string")
  );
}

function migrateVersionTwo(value: unknown): LocalDatabase {
  if (!isRecord(value) || value.version !== 2) {
    throw requestFailed("The demo database is corrupt or unsupported.");
  }
  const migrated: unknown = {
    ...value,
    version: DATABASE_VERSION,
    settingsByUserId: {},
  };
  if (!isDatabase(migrated)) {
    throw requestFailed("The demo database is corrupt or unsupported.");
  }
  return migrated;
}

function requestFailed(message: string): ServiceError {
  return new ServiceError(500, "REQUEST_FAILED", message);
}

function migrateVersionOne(value: unknown): LocalDatabase {
  if (
    !isRecord(value) ||
    value.version !== 1 ||
    !isPositiveInteger(value.nextUserId) ||
    !isPositiveInteger(value.nextAppId) ||
    !isPositiveInteger(value.nextCategoryId) ||
    !isRecord(value.usersById) ||
    !Array.isArray(value.userIds) ||
    !value.userIds.every(isPositiveInteger) ||
    !isRecord(value.appsById) ||
    !isRecord(value.categoriesById)
  ) {
    throw requestFailed("The demo database is corrupt or unsupported.");
  }

  const database = emptyDatabase();
  database.nextUserId = value.nextUserId;
  database.nextAppId = value.nextAppId;
  database.nextCategoryId = value.nextCategoryId;
  database.userIds = [...value.userIds];

  for (const [id, candidate] of Object.entries(value.usersById)) {
    if (
      !isRecord(candidate) ||
      !isPositiveInteger(candidate.id) ||
      typeof candidate.username !== "string" ||
      typeof candidate.usernameKey !== "string" ||
      typeof candidate.passwordSalt !== "string" ||
      typeof candidate.passwordVerifier !== "string"
    ) {
      throw requestFailed("The demo database is corrupt or unsupported.");
    }
    database.usersById[Number(id)] = {
      id: candidate.id,
      username: candidate.username,
      usernameKey: candidate.usernameKey,
      passwordHash: `pbkdf2$100000$${candidate.passwordSalt}$${candidate.passwordVerifier}`,
      createdAt: LEGACY_TIMESTAMP,
    };
  }

  const apps: AppRecord[] = [];
  for (const candidate of Object.values(value.appsById)) {
    if (
      !isRecord(candidate) ||
      !isPositiveInteger(candidate.id) ||
      !isPositiveInteger(candidate.userId) ||
      typeof candidate.name !== "string" ||
      typeof candidate.icon !== "string" ||
      typeof candidate.url !== "string" ||
      !(candidate.categoryId === null || isPositiveInteger(candidate.categoryId)) ||
      typeof candidate.createdAt !== "string" ||
      typeof candidate.updatedAt !== "string"
    ) {
      throw requestFailed("The demo database is corrupt or unsupported.");
    }
    apps.push({
      id: candidate.id,
      userId: candidate.userId,
      name: candidate.name,
      icon: candidate.icon,
      url: candidate.url,
      categoryId: candidate.categoryId,
      sortId:
        Number.isSafeInteger(candidate.sortId) && Number(candidate.sortId) >= 0
          ? Number(candidate.sortId)
          : -1,
      createdAt: candidate.createdAt,
      updatedAt: candidate.updatedAt,
    });
  }

  const groupKeys = new Set(
    apps.map((app) => `${app.userId}:${app.categoryId ?? "null"}`),
  );
  for (const groupKey of groupKeys) {
    const group = apps.filter(
      (app) => `${app.userId}:${app.categoryId ?? "null"}` === groupKey,
    );
    if (group.some((app) => app.sortId < 0)) {
      group
        .sort(
          (left, right) =>
            right.createdAt.localeCompare(left.createdAt) || right.id - left.id,
        )
        .forEach((app, sortId) => {
          app.sortId = sortId;
        });
    }
  }
  for (const app of apps) {
    database.appsById[app.id] = app;
  }

  for (const [id, candidate] of Object.entries(value.categoriesById)) {
    if (
      !isRecord(candidate) ||
      !isPositiveInteger(candidate.id) ||
      !isPositiveInteger(candidate.userId) ||
      typeof candidate.name !== "string" ||
      !Number.isSafeInteger(candidate.position) ||
      typeof candidate.createdAt !== "string" ||
      typeof candidate.updatedAt !== "string"
    ) {
      throw requestFailed("The demo database is corrupt or unsupported.");
    }
    database.categoriesById[Number(id)] = {
      id: candidate.id,
      userId: candidate.userId,
      name: candidate.name,
      position: Number(candidate.position),
      createdAt: candidate.createdAt,
      updatedAt: candidate.updatedAt,
    };
  }

  const legacySession = value.session;
  if (legacySession !== null && legacySession !== undefined) {
    if (
      !isRecord(legacySession) ||
      !isPositiveInteger(legacySession.userId) ||
      typeof legacySession.expiresAt !== "string"
    ) {
      throw requestFailed("The demo database is corrupt or unsupported.");
    }
    const token = `legacy-${legacySession.userId}-${legacySession.expiresAt}`;
    database.activeSessionToken = token;
    database.sessionsByTokenHash[token] = {
      tokenHash: token,
      userId: legacySession.userId,
      expiresAt: legacySession.expiresAt,
      createdAt: LEGACY_TIMESTAMP,
      lastSeenAt: LEGACY_TIMESTAMP,
    };
  }

  if (!isDatabase(database)) {
    throw requestFailed("The demo database is corrupt or unsupported.");
  }
  return database;
}

export interface LocalStoragePersistence extends Persistence {
  getActiveSessionToken(): string | null;
  setActiveSessionToken(token: string | null): void;
  getUserSettings(userId: number): UserSettings;
  setUserSettings(userId: number, settings: UserSettings): void;
}

export function createLocalStoragePersistence(
  storage: Storage,
  storageKey: string,
): LocalStoragePersistence {
  let activeDatabase: LocalDatabase | null = null;

  const readDatabase = (): LocalDatabase => {
    let serialized: string | null;
    try {
      serialized = storage.getItem(storageKey);
    } catch {
      throw requestFailed("The demo database could not be read.");
    }
    if (serialized === null) {
      return emptyDatabase();
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(serialized);
    } catch {
      throw requestFailed("The demo database is corrupt or unsupported.");
    }
    if (isDatabase(parsed)) {
      return parsed;
    }
    if (isRecord(parsed) && parsed.version === 2) {
      return migrateVersionTwo(parsed);
    }
    return migrateVersionOne(parsed);
  };

  const writeDatabase = (database: LocalDatabase): void => {
    try {
      storage.setItem(storageKey, JSON.stringify(database));
    } catch {
      throw requestFailed("The demo database could not be saved.");
    }
  };

  const current = (): LocalDatabase => {
    if (!activeDatabase) {
      throw new Error("Local persistence operations require a transaction.");
    }
    return activeDatabase;
  };

  const persistence: LocalStoragePersistence = {
    transaction<T>(operation: () => T): T {
      if (activeDatabase) {
        return operation();
      }
      activeDatabase = readDatabase();
      try {
        const result = operation();
        writeDatabase(activeDatabase);
        return result;
      } finally {
        activeDatabase = null;
      }
    },

    getActiveSessionToken() {
      return persistence.transaction(() => current().activeSessionToken);
    },
    setActiveSessionToken(token) {
      persistence.transaction(() => {
        current().activeSessionToken = token;
      });
    },
    getUserSettings(userId) {
      return persistence.transaction(() => ({
        ...(current().settingsByUserId[userId] ?? DEFAULT_SETTINGS),
      }));
    },
    setUserSettings(userId, settings) {
      persistence.transaction(() => {
        current().settingsByUserId[userId] = { ...settings };
      });
    },

    users: {
      findByUsernameKey(usernameKey) {
        const database = current();
        const id = database.userIds.find(
          (userId) => database.usersById[userId]?.usernameKey === usernameKey,
        );
        const user = id === undefined ? undefined : database.usersById[id];
        return user ? { ...user } : undefined;
      },
      findById(id) {
        const user = current().usersById[id];
        return user ? { ...user } : undefined;
      },
      insert(input) {
        const database = current();
        if (
          database.userIds.some(
            (id) => database.usersById[id]?.usernameKey === input.usernameKey,
          )
        ) {
          return null;
        }
        const user = { ...input, id: database.nextUserId++ };
        database.usersById[user.id] = user;
        database.userIds.push(user.id);
        return { ...user };
      },
    },

    sessions: {
      findByTokenHash(tokenHash) {
        const session = current().sessionsByTokenHash[tokenHash];
        return session ? { ...session } : undefined;
      },
      insert(session) {
        const database = current();
        database.sessionsByTokenHash[session.tokenHash] = { ...session };
        database.activeSessionToken = session.tokenHash;
      },
      update(session) {
        current().sessionsByTokenHash[session.tokenHash] = { ...session };
      },
      delete(tokenHash) {
        const database = current();
        delete database.sessionsByTokenHash[tokenHash];
        if (database.activeSessionToken === tokenHash) {
          database.activeSessionToken = null;
        }
      },
      deleteExpired(expiresAtOrBefore) {
        const database = current();
        for (const [tokenHash, session] of Object.entries(
          database.sessionsByTokenHash,
        )) {
          if (session.expiresAt <= expiresAtOrBefore) {
            delete database.sessionsByTokenHash[tokenHash];
            if (database.activeSessionToken === tokenHash) {
              database.activeSessionToken = null;
            }
          }
        }
      },
    },

    apps: {
      list(userId) {
        return Object.values(current().appsById)
          .filter((app) => app.userId === userId)
          .map((app) => ({ ...app }));
      },
      find(userId, appId) {
        const app = current().appsById[appId];
        return app?.userId === userId ? { ...app } : undefined;
      },
      insert(input) {
        const database = current();
        const app = { ...input, id: database.nextAppId++ };
        database.appsById[app.id] = app;
        return { ...app };
      },
      update(app) {
        current().appsById[app.id] = { ...app };
      },
      delete(userId, appId) {
        const database = current();
        if (database.appsById[appId]?.userId !== userId) {
          return false;
        }
        delete database.appsById[appId];
        return true;
      },
    },

    categories: {
      list(userId) {
        return Object.values(current().categoriesById)
          .filter((category) => category.userId === userId)
          .map((category) => ({ ...category }));
      },
      find(userId, categoryId) {
        const category = current().categoriesById[categoryId];
        return category?.userId === userId ? { ...category } : undefined;
      },
      insert(input) {
        const database = current();
        const category = { ...input, id: database.nextCategoryId++ };
        database.categoriesById[category.id] = category;
        return { ...category };
      },
      update(category) {
        current().categoriesById[category.id] = { ...category };
      },
      delete(userId, categoryId) {
        const database = current();
        if (database.categoriesById[categoryId]?.userId !== userId) {
          return false;
        }
        delete database.categoriesById[categoryId];
        return true;
      },
    },
  };

  return persistence;
}
