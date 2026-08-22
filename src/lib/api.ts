import demoSeed from "@/demo.json";
import { createBrowserSecurity } from "@/lib/browser-security";
import {
  createLocalStoragePersistence,
} from "@/lib/local-storage-persistence";
import { ServiceError } from "@/shared/errors";
import { createStartoraService } from "@/shared/service";
import type { AccountSeed } from "@/shared/service";
import type {
  AppItem,
  AppItemInput,
  AppReorderInput,
  AppStatusSnapshot,
  ApiErrorBody,
  CategoryItem,
  CategoryItemInput,
  SettingsResponse,
  User,
  UserSettingsInput,
} from "@/types/contracts";
import type { Temporal } from "@js-temporal/polyfill";

const DEFAULT_STORAGE_KEY = "startora.demo.database.v1";

export { ServiceError as ApiClientError };

export interface DataClient {
  register(username: string, password: string): Promise<User>;
  login(username: string, password: string): Promise<User>;
  session(): Promise<User>;
  logout(): Promise<void>;
  listApps(): Promise<AppItem[]>;
  getAppStatuses(signal?: AbortSignal): Promise<AppStatusSnapshot>;
  refreshAppStatuses(signal?: AbortSignal): Promise<AppStatusSnapshot>;
  createApp(input: AppItemInput): Promise<AppItem>;
  updateApp(id: number, input: AppItemInput): Promise<AppItem>;
  reorderApp(input: AppReorderInput): Promise<AppItem[]>;
  deleteApp(id: number): Promise<void>;
  listCategories(): Promise<CategoryItem[]>;
  createCategory(input: CategoryItemInput): Promise<CategoryItem>;
  updateCategory(id: number, input: CategoryItemInput): Promise<CategoryItem>;
  deleteCategory(id: number): Promise<void>;
  reorderCategories(orderedIds: number[]): Promise<void>;
  getSettings(): Promise<SettingsResponse>;
  updateSettings(input: UserSettingsInput): Promise<SettingsResponse>;
}

export interface DemoApiDependencies {
  storage?: Storage;
  storageKey?: string;
  crypto?: Crypto;
  now?: () => Temporal.Instant;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: "include",
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });

  if (!response.ok) {
    let body: ApiErrorBody | null = null;
    try {
      body = (await response.json()) as ApiErrorBody;
    } catch {
      // Non-JSON proxy and network responses use the fallback below.
    }
    throw new ServiceError(
      response.status,
      body?.error.code ?? "REQUEST_FAILED",
      body?.error.message ?? "The request failed.",
      body?.error.fields,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export const httpApi: DataClient = {
  async register(username, password) {
    const response = await request<{ user: User }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
    return response.user;
  },
  async login(username, password) {
    const response = await request<{ user: User }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
    return response.user;
  },
  async session() {
    return (await request<{ user: User }>("/api/auth/session")).user;
  },
  logout: () => request("/api/auth/logout", { method: "POST" }),
  async listApps() {
    return (await request<{ apps: AppItem[] }>("/api/apps")).apps;
  },
  getAppStatuses: (signal) =>
    request<AppStatusSnapshot>("/api/apps/statuses", { signal }),
  refreshAppStatuses: (signal) =>
    request<AppStatusSnapshot>("/api/apps/statuses/refresh", {
      method: "POST",
      signal,
    }),
  async createApp(input) {
    return (
      await request<{ app: AppItem }>("/api/apps", {
        method: "POST",
        body: JSON.stringify(input),
      })
    ).app;
  },
  async updateApp(id, input) {
    return (
      await request<{ app: AppItem }>(`/api/apps/${id}`, {
        method: "PUT",
        body: JSON.stringify(input),
      })
    ).app;
  },
  async reorderApp(input) {
    return (
      await request<{ apps: AppItem[] }>("/api/apps/reorder", {
        method: "PUT",
        body: JSON.stringify(input),
      })
    ).apps;
  },
  deleteApp: (id) => request(`/api/apps/${id}`, { method: "DELETE" }),
  async listCategories() {
    return (
      await request<{ categories: CategoryItem[] }>("/api/categories")
    ).categories;
  },
  async createCategory(input) {
    return (
      await request<{ category: CategoryItem }>("/api/categories", {
        method: "POST",
        body: JSON.stringify(input),
      })
    ).category;
  },
  async updateCategory(id, input) {
    return (
      await request<{ category: CategoryItem }>(`/api/categories/${id}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      })
    ).category;
  },
  deleteCategory: (id) =>
    request(`/api/categories/${id}`, { method: "DELETE" }),
  reorderCategories: (orderedIds) =>
    request("/api/categories/order", {
      method: "PUT",
      body: JSON.stringify({ orderedIds }),
    }),
  getSettings: () => request<SettingsResponse>("/api/settings"),
  updateSettings: (input) =>
    request<SettingsResponse>("/api/settings", {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
};

export function createDemoApi(
  dependencies: DemoApiDependencies = {},
): DataClient {
  const storage = dependencies.storage ?? globalThis.localStorage;
  const storageKey = dependencies.storageKey ?? DEFAULT_STORAGE_KEY;
  const cryptoProvider = dependencies.crypto ?? globalThis.crypto;
  const persistence = createLocalStoragePersistence(storage, storageKey);
  const { passwordHasher, tokenProvider } =
    createBrowserSecurity(cryptoProvider);
  const service = createStartoraService(
    persistence,
    passwordHasher,
    tokenProvider,
    {
      seed: demoSeed as AccountSeed,
      ...(dependencies.now
        ? { clock: { now: dependencies.now } }
        : {}),
    },
  );

  const authenticatedUser = (): User => {
    const token = persistence.getActiveSessionToken();
    return service.auth.authenticate(token).user;
  };

  return {
    async register(username, password) {
      const result = await service.auth.register({ username, password });
      return result.user;
    },
    async login(username, password) {
      const result = await service.auth.login({ username, password });
      return result.user;
    },
    async session() {
      return authenticatedUser();
    },
    async logout() {
      const token = persistence.getActiveSessionToken();
      service.auth.logout(token);
      persistence.setActiveSessionToken(null);
    },
    async listApps() {
      return service.apps.list(authenticatedUser().id);
    },
    async getAppStatuses() {
      return {
        statuses: service.apps.list(authenticatedUser().id).map((appItem) => ({
          appId: appItem.id,
          url: appItem.url,
          state: "unavailable" as const,
          checkedAt: null,
        })),
        refreshInProgress: false,
      };
    },
    async refreshAppStatuses() {
      return this.getAppStatuses();
    },
    async createApp(input) {
      return service.apps.create(authenticatedUser().id, input);
    },
    async updateApp(id, input) {
      return service.apps.update(authenticatedUser().id, id, input);
    },
    async reorderApp(input) {
      return service.apps.reorder(authenticatedUser().id, input);
    },
    async deleteApp(id) {
      service.apps.delete(authenticatedUser().id, id);
    },
    async listCategories() {
      return service.categories.list(authenticatedUser().id);
    },
    async createCategory(input) {
      return service.categories.create(authenticatedUser().id, input);
    },
    async updateCategory(id, input) {
      return service.categories.update(authenticatedUser().id, id, input);
    },
    async deleteCategory(id) {
      service.categories.delete(authenticatedUser().id, id);
    },
    async reorderCategories(orderedIds) {
      service.categories.reorder(authenticatedUser().id, orderedIds);
    },
    async getSettings() {
      const user = authenticatedUser();
      return {
        settings: persistence.getUserSettings(user.id),
        capabilities: {
          statusChecksSupported: false,
          privateStatusChecksAllowedByServer: false,
        },
      };
    },
    async updateSettings(input) {
      const user = authenticatedUser();
      if (
        typeof input.allowPrivateStatusChecks !== "boolean" ||
        typeof input.allowInsecureStatusTls !== "boolean" ||
        typeof input.darkMode !== "boolean"
      ) {
        throw new ServiceError(
          400,
          "SETTINGS_INVALID",
          "Settings are invalid.",
        );
      }
      persistence.setUserSettings(user.id, {
        allowPrivateStatusChecks: false,
        allowInsecureStatusTls: false,
        darkMode: input.darkMode,
      });
      return this.getSettings();
    },
  };
}

export function selectDataClient(
  mode: string,
  demoDependencies?: DemoApiDependencies,
): DataClient {
  return mode === "demo" ? createDemoApi(demoDependencies) : httpApi;
}

export const api = selectDataClient(
  import.meta.env.VITE_DATA_MODE ?? import.meta.env.MODE,
);
