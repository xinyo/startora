import { Temporal } from "@js-temporal/polyfill";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppCatalogModule } from "../../src/server/apps/module.js";
import type { UserSettingsModule } from "../../src/server/settings/module.js";
import {
  createAppStatusModule,
  isResolvedAddressAllowed,
} from "../../src/server/status/module.js";
import type { AppItem, UserSettings } from "../../src/types/contracts.js";

const baseApp: AppItem = {
  id: 1,
  name: "Service",
  icon: "default-app.svg",
  url: "https://service.example/path?probe=1",
  categoryId: null,
  sortId: 0,
  createdAt: "2026-08-21T00:00:00Z",
  updatedAt: "2026-08-21T00:00:00Z",
};

function appModule(list: () => AppItem[]): AppCatalogModule {
  return { list } as AppCatalogModule;
}

function settingsModule(
  get: () => UserSettings,
  serverAllowsPrivate = false,
): UserSettingsModule {
  return {
    get,
    capabilities: {
      statusChecksSupported: true,
      privateStatusChecksAllowedByServer: serverAllowsPrivate,
    },
  } as UserSettingsModule;
}

async function waitForComplete(
  statuses: ReturnType<typeof createAppStatusModule>,
): Promise<void> {
  await vi.waitFor(() => {
    expect(statuses.snapshot(1).refreshInProgress).toBe(false);
  });
}

describe("app status module", () => {
  afterEach(() => vi.useRealTimers());

  it("probes exact URLs with HEAD inputs and classifies HTTP responses", async () => {
    const apps = [
      baseApp,
      { ...baseApp, id: 2, url: "https://redirect.example/login" },
      { ...baseApp, id: 3, url: "https://failed.example/health" },
    ];
    const requests: string[] = [];
    const statuses = createAppStatusModule(
      appModule(() => apps),
      settingsModule(() => ({
        allowPrivateStatusChecks: false,
        allowInsecureStatusTls: false,
        darkMode: false,
      })),
      {
        resolve: async () => [{ address: "1.1.1.1", family: 4 }],
        request: async ({ url, allowInsecureTls }) => {
          requests.push(url.toString());
          expect(allowInsecureTls).toBe(false);
          if (url.hostname === "redirect.example") return 302;
          if (url.hostname === "failed.example") return 503;
          return 401;
        },
      },
    );

    expect(statuses.refresh(1).refreshInProgress).toBe(true);
    await waitForComplete(statuses);
    expect(requests).toContain("https://service.example/path?probe=1");
    expect(statuses.snapshot(1).statuses.map(({ state }) => state)).toEqual([
      "available",
      "available",
      "unavailable",
    ]);
  });

  it("requires both private-network gates and always blocks link-local targets", async () => {
    let accountSettings: UserSettings = {
      allowPrivateStatusChecks: false,
      allowInsecureStatusTls: false,
      darkMode: false,
    };
    let currentApps = [
      { ...baseApp, url: "http://192.168.1.20/service" },
      { ...baseApp, id: 2, url: "http://169.254.169.254/metadata" },
    ];
    const request = vi.fn(async () => 204);
    const statuses = createAppStatusModule(
      appModule(() => currentApps),
      settingsModule(() => accountSettings, true),
      {
        resolve: async (hostname) => [
          { address: hostname, family: 4 },
        ],
        request,
      },
    );

    statuses.refresh(1);
    await waitForComplete(statuses);
    expect(statuses.snapshot(1).statuses.map(({ state }) => state)).toEqual([
      "blocked",
      "blocked",
    ]);
    expect(request).not.toHaveBeenCalled();

    accountSettings = { ...accountSettings, allowPrivateStatusChecks: true };
    currentApps = [...currentApps];
    statuses.refresh(1);
    await waitForComplete(statuses);
    expect(statuses.snapshot(1).statuses.map(({ state }) => state)).toEqual([
      "available",
      "blocked",
    ]);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("passes the per-account insecure TLS policy to the request", async () => {
    let allowInsecureStatusTls = false;
    const request = vi.fn(async () => 200);
    const statuses = createAppStatusModule(
      appModule(() => [baseApp]),
      settingsModule(() => ({
        allowPrivateStatusChecks: false,
        allowInsecureStatusTls,
      })),
      {
        resolve: async () => [{ address: "1.1.1.1", family: 4 }],
        request,
      },
    );

    statuses.refresh(1);
    await waitForComplete(statuses);
    allowInsecureStatusTls = true;
    statuses.refresh(1);
    await waitForComplete(statuses);

    expect(request.mock.calls.map(([input]) => input.allowInsecureTls)).toEqual([
      false,
      true,
    ]);
  });

  it("queues one follow-up sweep when settings change during a refresh", async () => {
    let allowInsecureStatusTls = false;
    let release: (() => void) | undefined;
    const firstRequest = new Promise<void>((resolve) => {
      release = resolve;
    });
    const seenPolicies: boolean[] = [];
    const statuses = createAppStatusModule(
      appModule(() => [baseApp]),
      settingsModule(() => ({
        allowPrivateStatusChecks: false,
        allowInsecureStatusTls,
      })),
      {
        resolve: async () => [{ address: "1.1.1.1", family: 4 }],
        request: async ({ allowInsecureTls }) => {
          seenPolicies.push(allowInsecureTls);
          if (seenPolicies.length === 1) await firstRequest;
          return 200;
        },
      },
    );

    statuses.refresh(1);
    await vi.waitFor(() => expect(seenPolicies).toEqual([false]));
    allowInsecureStatusTls = true;
    statuses.refresh(1);
    release?.();
    await vi.waitFor(() => expect(seenPolicies).toEqual([false, true]));
    await waitForComplete(statuses);
  });

  it("normalizes bracketed IPv6 literals before resolution", async () => {
    const resolve = vi.fn(async () => [{ address: "::1", family: 6 as const }]);
    const statuses = createAppStatusModule(
      appModule(() => [{ ...baseApp, url: "http://[::1]/health" }]),
      settingsModule(
        () => ({
          allowPrivateStatusChecks: true,
          allowInsecureStatusTls: false,
          darkMode: false,
        }),
        true,
      ),
      { resolve, request: async () => 200 },
    );

    statuses.refresh(1);
    await waitForComplete(statuses);
    expect(resolve).toHaveBeenCalledWith("::1");
    expect(statuses.snapshot(1).statuses[0]?.state).toBe("available");
  });

  it("deduplicates URLs, respects freshness, and refreshes after TTL", async () => {
    let now = Temporal.Instant.from("2026-08-21T00:00:00Z");
    const request = vi.fn(async () => 200);
    const duplicate = { ...baseApp, id: 2 };
    const statuses = createAppStatusModule(
      appModule(() => [baseApp, duplicate]),
      settingsModule(() => ({
        allowPrivateStatusChecks: false,
        allowInsecureStatusTls: false,
        darkMode: false,
      })),
      {
        clock: { now: () => now },
        resolve: async () => [{ address: "1.1.1.1", family: 4 }],
        request,
      },
    );

    statuses.refresh(1);
    await waitForComplete(statuses);
    expect(request).toHaveBeenCalledTimes(1);
    expect(statuses.refresh(1).refreshInProgress).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);

    now = now.add({ seconds: 61 });
    statuses.refresh(1);
    await waitForComplete(statuses);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("bounds concurrency for a large sweep", async () => {
    const apps = Array.from({ length: 25 }, (_, index) => ({
      ...baseApp,
      id: index + 1,
      url: `https://service-${index}.example/`,
    }));
    let active = 0;
    let maximumActive = 0;
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const statuses = createAppStatusModule(
      appModule(() => apps),
      settingsModule(() => ({
        allowPrivateStatusChecks: false,
        allowInsecureStatusTls: false,
        darkMode: false,
      })),
      {
        resolve: async () => [{ address: "1.1.1.1", family: 4 }],
        request: async () => {
          active += 1;
          maximumActive = Math.max(maximumActive, active);
          await gate;
          active -= 1;
          return 200;
        },
      },
    );

    statuses.refresh(1);
    await vi.waitFor(() => expect(maximumActive).toBe(20));
    release?.();
    await waitForComplete(statuses);
    expect(maximumActive).toBe(20);
  });

  it("times out one target without failing the batch", async () => {
    vi.useFakeTimers();
    const statuses = createAppStatusModule(
      appModule(() => [baseApp, { ...baseApp, id: 2, url: "https://ok.example" }]),
      settingsModule(() => ({
        allowPrivateStatusChecks: false,
        allowInsecureStatusTls: false,
        darkMode: false,
      })),
      {
        timeoutMs: 50,
        resolve: async () => [{ address: "1.1.1.1", family: 4 }],
        request: async ({ url }) =>
          url.hostname === "ok.example"
            ? 200
            : await new Promise<number>(() => undefined),
      },
    );

    statuses.refresh(1);
    await vi.advanceTimersByTimeAsync(50);
    await Promise.resolve();
    expect(statuses.snapshot(1).statuses.map(({ state }) => state)).toEqual([
      "unavailable",
      "available",
    ]);
  });

  it("evicts old cache entries when the configured bound is reached", async () => {
    let currentApps = [baseApp];
    const request = vi.fn(async () => 200);
    const statuses = createAppStatusModule(
      appModule(() => currentApps),
      settingsModule(() => ({
        allowPrivateStatusChecks: false,
        allowInsecureStatusTls: false,
        darkMode: false,
      })),
      {
        maxCacheEntries: 1,
        resolve: async () => [{ address: "1.1.1.1", family: 4 }],
        request,
      },
    );

    statuses.refresh(1);
    await waitForComplete(statuses);
    currentApps = [{ ...baseApp, url: "https://other.example/" }];
    statuses.refresh(1);
    await waitForComplete(statuses);
    currentApps = [baseApp];
    statuses.refresh(1);
    await waitForComplete(statuses);
    expect(request).toHaveBeenCalledTimes(3);
  });
});

describe("status target address policy", () => {
  it("allows public addresses and gates private ranges", () => {
    expect(
      isResolvedAddressAllowed({ address: "1.1.1.1", family: 4 }, false),
    ).toBe(true);
    expect(
      isResolvedAddressAllowed({ address: "192.168.1.10", family: 4 }, false),
    ).toBe(false);
    expect(
      isResolvedAddressAllowed({ address: "192.168.1.10", family: 4 }, true),
    ).toBe(true);
    expect(
      isResolvedAddressAllowed({ address: "169.254.169.254", family: 4 }, true),
    ).toBe(false);
    expect(
      isResolvedAddressAllowed({ address: "2606:4700:4700::1111", family: 6 }, false),
    ).toBe(true);
    expect(
      isResolvedAddressAllowed({ address: "fd00::1", family: 6 }, false),
    ).toBe(false);
    expect(
      isResolvedAddressAllowed({ address: "fd00::1", family: 6 }, true),
    ).toBe(true);
    expect(
      isResolvedAddressAllowed({ address: "fe80::1", family: 6 }, true),
    ).toBe(false);
  });
});
