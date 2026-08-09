import { Temporal } from "@js-temporal/polyfill";
import { PASSWORD_LENGTH } from "./auth-policy.js";
import {
  notFoundError,
  ServiceError,
  unauthorizedError,
  validationError,
} from "./errors.js";
import type {
  AppRecord,
  CategoryRecord,
  Persistence,
  UserRecord,
} from "./persistence.js";
import type {
  AppItem,
  AppItemInput,
  AppReorderInput,
  CategoryItem,
  CategoryItemInput,
  User,
} from "../types/contracts.js";

const SESSION_HOURS = 7 * 24;
const USERNAME_PATTERN = /^[A-Za-z0-9._-]{3,50}$/;
const ICON_PATTERN =
  /^[A-Za-z0-9][A-Za-z0-9._-]*\.(?:svg|png|webp|jpe?g|avif)$/i;

export interface Clock {
  now(): Temporal.Instant;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, encoded: string): Promise<boolean>;
}

export interface SessionTokenProvider {
  generate(): string;
  digest(token: string): string;
}

export interface AccountSeed {
  categories: Array<{
    name: string;
    apps: Array<{ name: string; icon: string; url: string }>;
  }>;
}

export interface AuthResult {
  user: User;
  token: string;
  expiresAt: string;
}

export interface AuthenticatedSession {
  user: User;
  expiresAt: string;
}

export interface AuthService {
  register(credentials: {
    username: unknown;
    password: unknown;
  }): Promise<AuthResult>;
  login(credentials: {
    username: unknown;
    password: unknown;
  }): Promise<AuthResult>;
  authenticate(token: string | null): AuthenticatedSession;
  logout(token: string | null): void;
}

export interface AppService {
  list(userId: number): AppItem[];
  create(userId: number, input: unknown): AppItem;
  update(userId: number, appId: number, input: unknown): AppItem;
  delete(userId: number, appId: number): void;
  reorder(userId: number, input: unknown): AppItem[];
}

export interface CategoryService {
  list(userId: number): CategoryItem[];
  create(userId: number, input: unknown): CategoryItem;
  update(userId: number, categoryId: number, input: unknown): CategoryItem;
  delete(userId: number, categoryId: number): void;
  reorder(userId: number, orderedIds: number[]): void;
  belongsToUser(categoryId: number, userId: number): boolean;
}

export interface StartoraService {
  auth: AuthService;
  apps: AppService;
  categories: CategoryService;
}

export interface StartoraServiceDependencies {
  clock?: Clock;
  seed?: AccountSeed;
}

const systemClock: Clock = {
  now: () => Temporal.Now.instant(),
};

function publicUser(user: UserRecord): User {
  return { id: user.id, username: user.username };
}

function publicApp(app: AppRecord): AppItem {
  const { userId: _userId, ...item } = app;
  return item;
}

function publicCategory(category: CategoryRecord): CategoryItem {
  const { userId: _userId, ...item } = category;
  return item;
}

function validateCredentials(credentials: {
  username: unknown;
  password: unknown;
}): { username: string; usernameKey: string; password: string } {
  const username =
    typeof credentials.username === "string" ? credentials.username.trim() : "";
  const password =
    typeof credentials.password === "string" ? credentials.password : "";
  const fields: Record<string, string> = {};

  if (!USERNAME_PATTERN.test(username)) {
    fields.username = "USERNAME_INVALID";
  }
  if (
    password.length < PASSWORD_LENGTH.min ||
    password.length > PASSWORD_LENGTH.max
  ) {
    fields.password = "PASSWORD_INVALID";
  }
  if (Object.keys(fields).length > 0) {
    throw validationError(fields);
  }
  return { username, usernameKey: username.toLowerCase(), password };
}

function normalizeIcon(icon: string): string | null {
  try {
    const parsedUrl = new URL(icon);
    if (parsedUrl.protocol === "http:" || parsedUrl.protocol === "https:") {
      return icon.length <= 2_048 ? parsedUrl.toString() : null;
    }
  } catch {
    // Bundled icons are stored as basenames rather than URLs.
  }

  if (
    ICON_PATTERN.test(icon) &&
    !icon.includes("..") &&
    !icon.includes("/") &&
    !icon.includes("\\")
  ) {
    return icon;
  }
  return null;
}

function normalizeAppInput(
  input: unknown,
  categoryExists: (categoryId: number) => boolean,
): AppItemInput {
  const value =
    typeof input === "object" && input !== null
      ? (input as Record<string, unknown>)
      : {};
  const name = typeof value.name === "string" ? value.name.trim() : "";
  const icon = typeof value.icon === "string" ? value.icon.trim() : "";
  const url = typeof value.url === "string" ? value.url.trim() : "";
  const rawCategoryId = value.categoryId;
  const fields: Record<string, string> = {};

  if (name.length < 1 || name.length > 100) {
    fields.name = "APP_NAME_INVALID";
  }
  const normalizedIcon = normalizeIcon(icon);
  if (normalizedIcon === null) {
    fields.icon = "APP_ICON_INVALID";
  }

  let normalizedUrl = url;
  try {
    const parsedUrl = new URL(url);
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      fields.url = "APP_URL_INVALID";
    } else {
      normalizedUrl = parsedUrl.toString();
    }
  } catch {
    fields.url = "APP_URL_INVALID";
  }
  if (url.length > 2_048) {
    fields.url = "APP_URL_INVALID";
  }

  let categoryId: number | null = null;
  if (rawCategoryId !== undefined && rawCategoryId !== null) {
    const parsedId = Number(rawCategoryId);
    if (!Number.isSafeInteger(parsedId) || parsedId <= 0) {
      fields.categoryId = "APP_CATEGORY_INVALID";
    } else if (!categoryExists(parsedId)) {
      fields.categoryId = "CATEGORY_NOT_FOUND";
    } else {
      categoryId = parsedId;
    }
  }
  if (Object.keys(fields).length > 0) {
    throw validationError(fields);
  }
  return { name, icon: normalizedIcon ?? icon, url: normalizedUrl, categoryId };
}

function normalizeCategoryInput(input: unknown): CategoryItemInput {
  const value =
    typeof input === "object" && input !== null
      ? (input as Record<string, unknown>)
      : {};
  const name = typeof value.name === "string" ? value.name.trim() : "";
  const position =
    typeof value.position === "number" ? value.position : undefined;
  if (name.length < 1 || name.length > 100) {
    throw validationError({ name: "CATEGORY_NAME_INVALID" });
  }
  return { name, position };
}

function normalizeReorderInput(
  input: unknown,
  categoryExists: (categoryId: number) => boolean,
): AppReorderInput {
  const value =
    typeof input === "object" && input !== null
      ? (input as Record<string, unknown>)
      : {};
  const fields: Record<string, string> = {};
  const appId = value.appId;
  const position = value.position;
  const rawCategoryId = value.categoryId;

  if (!Number.isSafeInteger(appId) || Number(appId) <= 0) {
    fields.appId = "APP_ID_INVALID";
  }
  if (!Number.isSafeInteger(position) || Number(position) < 0) {
    fields.position = "APP_POSITION_INVALID";
  }

  let categoryId: number | null = null;
  if (rawCategoryId !== null) {
    if (!Number.isSafeInteger(rawCategoryId) || Number(rawCategoryId) <= 0) {
      fields.categoryId = "APP_CATEGORY_INVALID";
    } else {
      categoryId = Number(rawCategoryId);
      if (!categoryExists(categoryId)) {
        fields.categoryId = "CATEGORY_NOT_FOUND";
      }
    }
  }
  if (Object.keys(fields).length > 0) {
    throw validationError(fields);
  }
  return { appId: Number(appId), categoryId, position: Number(position) };
}

export function createStartoraService(
  persistence: Persistence,
  passwordHasher: PasswordHasher,
  tokenProvider: SessionTokenProvider,
  dependencies: StartoraServiceDependencies = {},
): StartoraService {
  const clock = dependencies.clock ?? systemClock;

  const categoryExists = (userId: number, categoryId: number): boolean =>
    persistence.categories.find(userId, categoryId) !== undefined;

  const getOwnedApp = (userId: number, appId: number): AppRecord => {
    const app = persistence.apps.find(userId, appId);
    if (!app) {
      throw notFoundError();
    }
    return app;
  };

  const getOwnedCategory = (
    userId: number,
    categoryId: number,
  ): CategoryRecord => {
    const category = persistence.categories.find(userId, categoryId);
    if (!category) {
      throw notFoundError();
    }
    return category;
  };

  const getGroup = (userId: number, categoryId: number | null): AppRecord[] =>
    persistence.apps
      .list(userId)
      .filter((app) => app.categoryId === categoryId)
      .sort((left, right) => left.sortId - right.sortId || left.id - right.id);

  const writeOrder = (
    orderedApps: AppRecord[],
    categoryId: number | null,
    timestamp: string,
  ): void => {
    orderedApps.forEach((app, sortId) => {
      persistence.apps.update({
        ...app,
        categoryId,
        sortId,
        updatedAt: timestamp,
      });
    });
  };

  const createApp = (userId: number, input: unknown): AppItem => {
    return persistence.transaction(() => {
      const appInput = normalizeAppInput(input, (categoryId) =>
        categoryExists(userId, categoryId),
      );
      const timestamp = clock.now().toString();
      const categoryId = appInput.categoryId ?? null;
      const existing = getGroup(userId, categoryId);
      for (const app of existing) {
        persistence.apps.update({
          ...app,
          sortId: app.sortId + 1,
          updatedAt: timestamp,
        });
      }
      return publicApp(
        persistence.apps.insert({
          userId,
          name: appInput.name,
          icon: appInput.icon,
          url: appInput.url,
          categoryId,
          sortId: 0,
          createdAt: timestamp,
          updatedAt: timestamp,
        }),
      );
    });
  };

  const createCategory = (userId: number, input: unknown): CategoryItem => {
    const categoryInput = normalizeCategoryInput(input);
    const timestamp = clock.now().toString();
    return persistence.transaction(() => {
      const categories = persistence.categories.list(userId);
      const nextPosition =
        categories.length === 0
          ? 0
          : Math.max(...categories.map((category) => category.position)) + 1;
      return publicCategory(
        persistence.categories.insert({
          userId,
          name: categoryInput.name,
          position: categoryInput.position ?? nextPosition,
          createdAt: timestamp,
          updatedAt: timestamp,
        }),
      );
    });
  };

  const seedAccount = (userId: number): void => {
    for (const seedCategory of dependencies.seed?.categories ?? []) {
      const category = createCategory(userId, { name: seedCategory.name });
      for (let index = 0; index < seedCategory.apps.length; index++) {
        const appInput = normalizeAppInput(
          {
            ...seedCategory.apps[index],
            categoryId: category.id,
          },
          (categoryId) => categoryExists(userId, categoryId),
        );
        const timestamp = clock.now().toString();
        persistence.apps.insert({
          userId,
          name: appInput.name,
          icon: appInput.icon,
          url: appInput.url,
          categoryId: category.id,
          sortId: index,
          createdAt: timestamp,
          updatedAt: timestamp,
        });
      }
    }
  };

  const issueSession = (user: UserRecord): AuthResult => {
    const token = tokenProvider.generate();
    const tokenHash = tokenProvider.digest(token);
    const now = clock.now();
    const expiresAt = now.add({ hours: SESSION_HOURS }).toString();
    persistence.sessions.insert({
      tokenHash,
      userId: user.id,
      expiresAt,
      createdAt: now.toString(),
      lastSeenAt: now.toString(),
    });
    return { user: publicUser(user), token, expiresAt };
  };

  const auth: AuthService = {
    async register(credentials) {
      const { username, usernameKey, password } =
        validateCredentials(credentials);
      const passwordHash = await passwordHasher.hash(password);
      const timestamp = clock.now().toString();
      return persistence.transaction(() => {
        const user = persistence.users.insert({
          username,
          usernameKey,
          passwordHash,
          createdAt: timestamp,
        });
        if (!user) {
          throw new ServiceError(
            409,
            "USERNAME_TAKEN",
            "That username is already in use.",
          );
        }
        seedAccount(user.id);
        return issueSession(user);
      });
    },

    async login(credentials) {
      const { usernameKey, password } = validateCredentials(credentials);
      const user = persistence.transaction(() =>
        persistence.users.findByUsernameKey(usernameKey),
      );
      if (!user || !(await passwordHasher.verify(password, user.passwordHash))) {
        throw new ServiceError(
          401,
          "INVALID_CREDENTIALS",
          "The username or password is incorrect.",
        );
      }
      return persistence.transaction(() => issueSession(user));
    },

    authenticate(token) {
      if (!token) {
        throw unauthorizedError();
      }
      return persistence.transaction(() => {
        const now = clock.now();
        persistence.sessions.deleteExpired(now.toString());
        const tokenHash = tokenProvider.digest(token);
        const session = persistence.sessions.findByTokenHash(tokenHash);
        if (!session) {
          throw unauthorizedError();
        }
        let expiresAt: Temporal.Instant;
        try {
          expiresAt = Temporal.Instant.from(session.expiresAt);
        } catch {
          persistence.sessions.delete(tokenHash);
          throw unauthorizedError();
        }
        if (Temporal.Instant.compare(expiresAt, now) <= 0) {
          persistence.sessions.delete(tokenHash);
          throw unauthorizedError();
        }
        const user = persistence.users.findById(session.userId);
        if (!user) {
          persistence.sessions.delete(tokenHash);
          throw unauthorizedError();
        }
        const nextExpiry = now.add({ hours: SESSION_HOURS }).toString();
        persistence.sessions.update({
          ...session,
          expiresAt: nextExpiry,
          lastSeenAt: now.toString(),
        });
        return { user: publicUser(user), expiresAt: nextExpiry };
      });
    },

    logout(token) {
      if (!token) {
        return;
      }
      persistence.transaction(() => {
        persistence.sessions.delete(tokenProvider.digest(token));
      });
    },
  };

  const categories: CategoryService = {
    list(userId) {
      return persistence.transaction(() =>
        persistence.categories
          .list(userId)
          .sort(
            (left, right) =>
              left.position - right.position || left.id - right.id,
          )
          .map(publicCategory),
      );
    },

    create: createCategory,

    update(userId, categoryId, input) {
      const categoryInput = normalizeCategoryInput(input);
      return persistence.transaction(() => {
        const existing = getOwnedCategory(userId, categoryId);
        const category = {
          ...existing,
          name: categoryInput.name,
          position: categoryInput.position ?? existing.position,
          updatedAt: clock.now().toString(),
        };
        persistence.categories.update(category);
        return publicCategory(category);
      });
    },

    delete(userId, categoryId) {
      persistence.transaction(() => {
        getOwnedCategory(userId, categoryId);
        const timestamp = clock.now().toString();
        const moved = getGroup(userId, categoryId);
        const uncategorized = getGroup(userId, null);
        writeOrder([...moved, ...uncategorized], null, timestamp);
        if (!persistence.categories.delete(userId, categoryId)) {
          throw notFoundError();
        }
      });
    },

    reorder(userId, orderedIds) {
      persistence.transaction(() => {
        for (const categoryId of orderedIds) {
          getOwnedCategory(userId, categoryId);
        }
        const timestamp = clock.now().toString();
        orderedIds.forEach((categoryId, position) => {
          persistence.categories.update({
            ...getOwnedCategory(userId, categoryId),
            position,
            updatedAt: timestamp,
          });
        });
      });
    },

    belongsToUser(categoryId, userId) {
      return persistence.transaction(() => categoryExists(userId, categoryId));
    },
  };

  const apps: AppService = {
    list(userId) {
      return persistence.transaction(() =>
        persistence.apps
          .list(userId)
          .sort(
            (left, right) => {
              const leftCategory = left.categoryId ?? -1;
              const rightCategory = right.categoryId ?? -1;
              return (
                leftCategory - rightCategory ||
                left.sortId - right.sortId ||
                left.id - right.id
              );
            },
          )
          .map(publicApp),
      );
    },

    create: createApp,

    update(userId, appId, input) {
      return persistence.transaction(() => {
        const appInput = normalizeAppInput(input, (categoryId) =>
          categoryExists(userId, categoryId),
        );
        const existing = getOwnedApp(userId, appId);
        const categoryId = appInput.categoryId ?? null;
        const timestamp = clock.now().toString();
        let app: AppRecord = {
          ...existing,
          name: appInput.name,
          icon: appInput.icon,
          url: appInput.url,
          categoryId,
          updatedAt: timestamp,
        };
        if (existing.categoryId !== categoryId) {
          const source = getGroup(userId, existing.categoryId).filter(
            (candidate) => candidate.id !== appId,
          );
          const target = getGroup(userId, categoryId);
          writeOrder(source, existing.categoryId, timestamp);
          writeOrder([app, ...target], categoryId, timestamp);
          app = { ...app, sortId: 0 };
        }
        persistence.apps.update(app);
        return publicApp(app);
      });
    },

    delete(userId, appId) {
      persistence.transaction(() => {
        const existing = getOwnedApp(userId, appId);
        if (!persistence.apps.delete(userId, appId)) {
          throw notFoundError();
        }
        writeOrder(
          getGroup(userId, existing.categoryId),
          existing.categoryId,
          clock.now().toString(),
        );
      });
    },

    reorder(userId, input) {
      return persistence.transaction(() => {
        const reorderInput = normalizeReorderInput(input, (categoryId) =>
          categoryExists(userId, categoryId),
        );
        const dragged = getOwnedApp(userId, reorderInput.appId);
        const source = getGroup(userId, dragged.categoryId).filter(
          (app) => app.id !== dragged.id,
        );
        const sameCategory = dragged.categoryId === reorderInput.categoryId;
        const target = sameCategory
          ? source
          : getGroup(userId, reorderInput.categoryId);
        if (reorderInput.position > target.length) {
          throw validationError({ position: "APP_POSITION_INVALID" });
        }
        const nextTarget = [...target];
        nextTarget.splice(reorderInput.position, 0, dragged);
        const timestamp = clock.now().toString();
        if (!sameCategory) {
          writeOrder(source, dragged.categoryId, timestamp);
        }
        writeOrder(nextTarget, reorderInput.categoryId, timestamp);
        const persistedTarget = getGroup(userId, reorderInput.categoryId);
        return (sameCategory
          ? persistedTarget
          : [...getGroup(userId, dragged.categoryId), ...persistedTarget]
        ).map(publicApp);
      });
    },
  };

  return { auth, apps, categories };
}
