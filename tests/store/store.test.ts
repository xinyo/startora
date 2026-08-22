import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => {
  class ApiClientError extends Error {
    status: number;
    code: string;
    fields?: Record<string, string>;

    constructor(
      status: number,
      code: string,
      message: string,
      fields?: Record<string, string>,
    ) {
      super(message);
      this.status = status;
      this.code = code;
      this.fields = fields;
    }
  }

  return {
    ApiClientError,
    api: {
      session: vi.fn(),
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      listApps: vi.fn(),
      getAppStatuses: vi.fn(),
      refreshAppStatuses: vi.fn(),
      createApp: vi.fn(),
      updateApp: vi.fn(),
      deleteApp: vi.fn(),
      reorderApp: vi.fn(),
      listCategories: vi.fn(),
      createCategory: vi.fn(),
      updateCategory: vi.fn(),
      deleteCategory: vi.fn(),
      reorderCategories: vi.fn(),
      getSettings: vi.fn(),
      updateSettings: vi.fn(),
    },
  };
});

import { api, ApiClientError } from "@/lib/api";
import { reorderAppsById, useAppStore } from "@/store";
import type {
  AppItem,
  AppServiceStatus,
  CategoryItem,
} from "@/types/contracts";

const appItem: AppItem = {
  id: 7,
  name: "Docs",
  icon: "default-app.svg",
  url: "https://docs.example.com/",
  categoryId: null,
  sortId: 0,
  createdAt: "2026-07-23T00:00:00Z",
  updatedAt: "2026-07-23T00:00:00Z",
};

const firstCategory: CategoryItem = {
  id: 4,
  name: "Work",
  position: 0,
  createdAt: "2026-07-23T00:00:00Z",
  updatedAt: "2026-07-23T00:00:00Z",
};

const secondCategory: CategoryItem = {
  ...firstCategory,
  id: 5,
  name: "Media",
  position: 1,
};

function resetStore(): void {
  useAppStore.setState({
    authStatus: "idle",
    user: null,
    appsById: {},
    appIds: [],
    categoriesById: {},
    categoryIds: [],
    statusesByAppId: {},
    statusRefreshInProgress: false,
    settings: {
      allowPrivateStatusChecks: false,
      allowInsecureStatusTls: false,
      darkMode: false,
    },
    settingsCapabilities: {
      statusChecksSupported: true,
      privateStatusChecksAllowedByServer: false,
    },
    errorCode: null,
  });
}

describe("Zustand app store", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getSettings).mockResolvedValue({
      settings: {
        allowPrivateStatusChecks: false,
        allowInsecureStatusTls: false,
        darkMode: false,
      },
      capabilities: {
        statusChecksSupported: true,
        privateStatusChecksAllowedByServer: false,
      },
    });
    vi.mocked(api.getAppStatuses).mockResolvedValue({
      statuses: [],
      refreshInProgress: false,
    });
    resetStore();
  });

  it("restores the session and indexes apps and their current statuses", async () => {
    vi.mocked(api.session).mockResolvedValue({ id: 1, username: "Ada" });
    vi.mocked(api.listApps).mockResolvedValue([appItem]);
    vi.mocked(api.listCategories).mockResolvedValue([]);
    const available: AppServiceStatus = {
      appId: appItem.id,
      url: appItem.url,
      state: "available",
      checkedAt: "2026-08-21T00:00:00Z",
    };
    vi.mocked(api.getAppStatuses).mockResolvedValue({
      statuses: [available],
      refreshInProgress: true,
    });

    await useAppStore.getState().initialize();

    expect(useAppStore.getState()).toMatchObject({
      authStatus: "authenticated",
      user: { id: 1, username: "Ada" },
      appIds: [7],
      appsById: { 7: appItem },
      statusesByAppId: { 7: available },
      statusRefreshInProgress: true,
    });
    expect(api.getAppStatuses).toHaveBeenCalledOnce();
  });

  it("keeps initialization successful when the status snapshot is unavailable", async () => {
    vi.mocked(api.session).mockResolvedValue({ id: 1, username: "Ada" });
    vi.mocked(api.listApps).mockResolvedValue([appItem]);
    vi.mocked(api.listCategories).mockResolvedValue([]);
    vi.mocked(api.getAppStatuses).mockRejectedValue(new Error("offline"));

    await useAppStore.getState().initialize();

    expect(useAppStore.getState()).toMatchObject({
      authStatus: "authenticated",
      initialized: true,
      appIds: [7],
      statusesByAppId: {},
      statusRefreshInProgress: false,
      errorCode: null,
    });
  });

  it("becomes anonymous when session restoration returns 401", async () => {
    vi.mocked(api.session).mockRejectedValue(
      new ApiClientError(401, "UNAUTHENTICATED", "Authentication is required."),
    );

    await useAppStore.getState().initialize();

    expect(useAppStore.getState().authStatus).toBe("anonymous");
    expect(useAppStore.getState().user).toBeNull();
  });

  it("logs in, registers, and always clears state on logout", async () => {
    vi.mocked(api.login).mockResolvedValue({ id: 2, username: "Grace" });
    vi.mocked(api.listApps).mockResolvedValue([]);
    vi.mocked(api.listCategories).mockResolvedValue([]);
    await useAppStore.getState().login("Grace", "password-one");
    expect(useAppStore.getState().user?.username).toBe("Grace");

    vi.mocked(api.logout).mockRejectedValue(new Error("offline"));
    await useAppStore.getState().logout();
    expect(useAppStore.getState().authStatus).toBe("anonymous");

    vi.mocked(api.register).mockResolvedValue({ id: 3, username: "Linus" });
    await useAppStore.getState().register("Linus", "password-two");
    expect(useAppStore.getState()).toMatchObject({
      authStatus: "authenticated",
      user: { id: 3, username: "Linus" },
      initialized: true,
    });
    expect(api.listApps).toHaveBeenCalledTimes(2);
    expect(api.listCategories).toHaveBeenCalledTimes(2);
  });

  it("applies create, update, and delete results without refetching", async () => {
    useAppStore.setState({
      authStatus: "authenticated",
      user: { id: 1, username: "Ada" },
    });
    vi.mocked(api.createApp).mockResolvedValue(appItem);

    await useAppStore.getState().createApp({
      name: appItem.name,
      icon: appItem.icon,
      url: appItem.url,
      categoryId: undefined,
    });
    expect(useAppStore.getState().appIds).toEqual([7]);

    const updated = { ...appItem, name: "Documentation" };
    vi.mocked(api.updateApp).mockResolvedValue(updated);
    await useAppStore.getState().updateApp(7, {
      name: updated.name,
      icon: updated.icon,
      url: updated.url,
    });
    expect(useAppStore.getState().appsById[7]?.name).toBe("Documentation");

    vi.mocked(api.deleteApp).mockResolvedValue();
    await useAppStore.getState().deleteApp(7);
    expect(useAppStore.getState().appIds).toEqual([]);
    expect(useAppStore.getState().appsById[7]).toBeUndefined();
  });

  it("indexes progressive status snapshots and ignores stale URLs", async () => {
    useAppStore.setState({
      appsById: { 7: appItem },
      appIds: [7],
    });
    vi.mocked(api.refreshAppStatuses).mockResolvedValue({
      statuses: [
        {
          appId: 7,
          url: appItem.url,
          state: "checking",
          checkedAt: null,
        },
        {
          appId: 8,
          url: "https://removed.example/",
          state: "available",
          checkedAt: "2026-08-21T00:00:00Z",
        },
      ],
      refreshInProgress: true,
    });
    const available: AppServiceStatus = {
      appId: 7,
      url: appItem.url,
      state: "available",
      checkedAt: "2026-08-21T00:00:01Z",
    };
    vi.mocked(api.getAppStatuses).mockResolvedValue({
      statuses: [available],
      refreshInProgress: false,
    });

    vi.useFakeTimers();
    const refresh = useAppStore.getState().refreshAppStatuses();
    await vi.waitFor(() => {
      expect(useAppStore.getState().statusRefreshInProgress).toBe(true);
    });
    await vi.advanceTimersByTimeAsync(1_000);
    await refresh;
    vi.useRealTimers();

    expect(useAppStore.getState().statusesByAppId).toEqual({ 7: available });

    vi.mocked(api.refreshAppStatuses).mockResolvedValue({
      statuses: [{ ...available, url: "https://old.example/" }],
      refreshInProgress: false,
    });
    await useAppStore.getState().refreshAppStatuses();
    expect(useAppStore.getState().statusesByAppId).toEqual({});
  });

  it("retains known statuses when a refresh request fails", async () => {
    const known: AppServiceStatus = {
      appId: 7,
      url: appItem.url,
      state: "available",
      checkedAt: "2026-08-21T00:00:00Z",
    };
    useAppStore.setState({
      appsById: { 7: appItem },
      appIds: [7],
      statusesByAppId: { 7: known },
    });
    vi.mocked(api.refreshAppStatuses).mockRejectedValue(new Error("offline"));

    await expect(
      useAppStore.getState().refreshAppStatuses(),
    ).rejects.toThrow("offline");
    expect(useAppStore.getState().statusesByAppId).toEqual({ 7: known });
  });

  it("saves per-account settings and capabilities", async () => {
    vi.mocked(api.updateSettings).mockResolvedValue({
      settings: {
        allowPrivateStatusChecks: true,
        allowInsecureStatusTls: true,
        darkMode: true,
      },
      capabilities: {
        statusChecksSupported: true,
        privateStatusChecksAllowedByServer: true,
      },
    });

    await useAppStore.getState().updateSettings({
      allowPrivateStatusChecks: true,
      allowInsecureStatusTls: true,
      darkMode: true,
    });
    expect(useAppStore.getState()).toMatchObject({
      settings: {
        allowPrivateStatusChecks: true,
        allowInsecureStatusTls: true,
        darkMode: true,
      },
      settingsCapabilities: {
        privateStatusChecksAllowedByServer: true,
      },
    });
  });

  it("reindexes same-category and cross-category moves", () => {
    const second = { ...appItem, id: 8, name: "Status", sortId: 1 };
    const categorized = {
      ...appItem,
      id: 9,
      name: "Design",
      categoryId: 4,
      sortId: 0,
    };
    const indexed = { 7: appItem, 8: second, 9: categorized };

    const withinCategory = reorderAppsById(indexed, 7, null, 1);
    expect(withinCategory[8].sortId).toBe(0);
    expect(withinCategory[7].sortId).toBe(1);

    const acrossCategories = reorderAppsById(withinCategory, 8, 4, 1);
    expect(acrossCategories[7]).toMatchObject({ categoryId: null, sortId: 0 });
    expect(acrossCategories[9]).toMatchObject({ categoryId: 4, sortId: 0 });
    expect(acrossCategories[8]).toMatchObject({ categoryId: 4, sortId: 1 });
  });

  it("optimistically reorders apps and merges the server result", async () => {
    const second = { ...appItem, id: 8, name: "Status", sortId: 1 };
    useAppStore.setState({
      appsById: { 7: appItem, 8: second },
      appIds: [7, 8],
    });
    const serverResult = [
      { ...second, sortId: 0 },
      { ...appItem, sortId: 1 },
    ];
    vi.mocked(api.reorderApp).mockResolvedValue(serverResult);

    const saving = useAppStore.getState().reorderApp(7, null, 1);
    expect(useAppStore.getState().appsById[8].sortId).toBe(0);
    expect(useAppStore.getState().appsById[7].sortId).toBe(1);
    await saving;

    expect(api.reorderApp).toHaveBeenCalledWith({
      appId: 7,
      categoryId: null,
      position: 1,
    });
    expect(useAppStore.getState().appsById[7]).toEqual(serverResult[1]);
  });

  it("restores the previous order when persistence fails", async () => {
    const second = { ...appItem, id: 8, name: "Status", sortId: 1 };
    useAppStore.setState({
      appsById: { 7: appItem, 8: second },
      appIds: [7, 8],
    });
    vi.mocked(api.reorderApp).mockRejectedValue(new Error("offline"));

    await expect(
      useAppStore.getState().reorderApp(7, null, 1),
    ).rejects.toThrow("offline");
    expect(useAppStore.getState().appsById[7].sortId).toBe(0);
    expect(useAppStore.getState().appsById[8].sortId).toBe(1);
  });

  it("optimistically reorders categories and updates their positions", async () => {
    useAppStore.setState({
      categoriesById: { 4: firstCategory, 5: secondCategory },
      categoryIds: [4, 5],
    });
    vi.mocked(api.reorderCategories).mockResolvedValue();

    const saving = useAppStore.getState().reorderCategories([5, 4]);

    expect(useAppStore.getState().categoryIds).toEqual([5, 4]);
    expect(useAppStore.getState().categoriesById[5].position).toBe(0);
    expect(useAppStore.getState().categoriesById[4].position).toBe(1);
    await saving;
    expect(api.reorderCategories).toHaveBeenCalledWith([5, 4]);
  });

  it("restores category order and positions when persistence fails", async () => {
    useAppStore.setState({
      categoriesById: { 4: firstCategory, 5: secondCategory },
      categoryIds: [4, 5],
    });
    vi.mocked(api.reorderCategories).mockRejectedValue(new Error("offline"));

    await expect(
      useAppStore.getState().reorderCategories([5, 4]),
    ).rejects.toThrow("offline");

    expect(useAppStore.getState().categoryIds).toEqual([4, 5]);
    expect(useAppStore.getState().categoriesById[4].position).toBe(0);
    expect(useAppStore.getState().categoriesById[5].position).toBe(1);
  });
});
