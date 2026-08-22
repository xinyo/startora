import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import { Temporal } from "@js-temporal/polyfill";
import type { AppCatalogModule } from "../apps/module.js";
import type { UserSettingsModule } from "../settings/module.js";
import type {
  AppItem,
  AppServiceState,
  AppServiceStatus,
  AppStatusSnapshot,
} from "../../types/contracts.js";

const DEFAULT_CONCURRENCY = 20;
const DEFAULT_TIMEOUT_MS = 2_000;
const DEFAULT_TTL_SECONDS = 60;
const DEFAULT_CACHE_SIZE = 10_000;

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

export interface StatusClock {
  now(): Temporal.Instant;
}

export interface StatusProbeRequest {
  url: URL;
  address: ResolvedAddress;
  allowInsecureTls: boolean;
  signal: AbortSignal;
}

export interface AppStatusModuleOptions {
  clock?: StatusClock;
  resolve?: (hostname: string) => Promise<ResolvedAddress[]>;
  request?: (input: StatusProbeRequest) => Promise<number>;
  concurrency?: number;
  timeoutMs?: number;
  ttlSeconds?: number;
  maxCacheEntries?: number;
}

export interface AppStatusModule {
  refresh(userId: number): AppStatusSnapshot;
  snapshot(userId: number): AppStatusSnapshot;
}

interface CacheEntry {
  state: Exclude<AppServiceState, "unknown" | "checking">;
  refreshedAt: Temporal.Instant;
}

interface UserStatusEntry extends AppServiceStatus {
  settingsKey: string;
  refreshedAt: Temporal.Instant | null;
}

const ipv6PublicExceptions = new BlockList();
ipv6PublicExceptions.addSubnet("2001:2::", 48, "ipv6");
ipv6PublicExceptions.addSubnet("2001:db8::", 32, "ipv6");
ipv6PublicExceptions.addSubnet("3fff::", 20, "ipv6");
const ipv6PrivateAddresses = new BlockList();
ipv6PrivateAddresses.addAddress("::1", "ipv6");
ipv6PrivateAddresses.addSubnet("fc00::", 7, "ipv6");
const ipv6PublicAddresses = new BlockList();
ipv6PublicAddresses.addSubnet("2000::", 3, "ipv6");

function ipv4Number(address: string): number | null {
  const parts = address.split(".").map(Number);
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return null;
  }
  return (
    (((parts[0] ?? 0) << 24) >>> 0) +
    ((parts[1] ?? 0) << 16) +
    ((parts[2] ?? 0) << 8) +
    (parts[3] ?? 0)
  ) >>> 0;
}

function ipv4InRange(value: number, base: string, prefix: number): boolean {
  const baseValue = ipv4Number(base);
  if (baseValue === null) return false;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (value & mask) === (baseValue & mask);
}

function classifyIpv4(
  address: string,
): "public" | "private" | "forbidden" {
  const value = ipv4Number(address);
  if (value === null) return "forbidden";

  if (
    ipv4InRange(value, "10.0.0.0", 8) ||
    ipv4InRange(value, "172.16.0.0", 12) ||
    ipv4InRange(value, "192.168.0.0", 16) ||
    ipv4InRange(value, "127.0.0.0", 8)
  ) {
    return "private";
  }

  if (
    ipv4InRange(value, "0.0.0.0", 8) ||
    ipv4InRange(value, "100.64.0.0", 10) ||
    ipv4InRange(value, "169.254.0.0", 16) ||
    ipv4InRange(value, "192.0.0.0", 24) ||
    ipv4InRange(value, "192.0.2.0", 24) ||
    ipv4InRange(value, "192.88.99.0", 24) ||
    ipv4InRange(value, "198.18.0.0", 15) ||
    ipv4InRange(value, "198.51.100.0", 24) ||
    ipv4InRange(value, "203.0.113.0", 24) ||
    ipv4InRange(value, "224.0.0.0", 4) ||
    ipv4InRange(value, "240.0.0.0", 4)
  ) {
    return "forbidden";
  }

  return "public";
}

function classifyIpv6(
  address: string,
): "public" | "private" | "forbidden" {
  if (ipv6PrivateAddresses.check(address, "ipv6")) return "private";
  if (
    ipv6PublicAddresses.check(address, "ipv6") &&
    !ipv6PublicExceptions.check(address, "ipv6")
  ) {
    return "public";
  }
  return "forbidden";
}

export function isResolvedAddressAllowed(
  resolved: ResolvedAddress,
  allowPrivateNetworks: boolean,
): boolean {
  const detectedFamily = isIP(resolved.address);
  if (detectedFamily !== resolved.family) return false;
  const classification =
    resolved.family === 4
      ? classifyIpv4(resolved.address)
      : classifyIpv6(resolved.address);
  return (
    classification === "public" ||
    (allowPrivateNetworks && classification === "private")
  );
}

async function resolveHostname(hostname: string): Promise<ResolvedAddress[]> {
  const addresses = await dnsLookup(hostname, { all: true, verbatim: true });
  return addresses.flatMap((entry) =>
    entry.family === 4 || entry.family === 6
      ? [{ address: entry.address, family: entry.family }]
      : [],
  );
}

function requestHead(input: StatusProbeRequest): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = (input.url.protocol === "https:" ? httpsRequest : httpRequest)(
      input.url,
      {
        method: "HEAD",
        signal: input.signal,
        rejectUnauthorized: !input.allowInsecureTls,
        lookup: (_hostname, _options, callback) => {
          callback(null, input.address.address, input.address.family);
        },
      },
      (response) => {
        const statusCode = response.statusCode ?? 500;
        response.destroy();
        resolve(statusCode);
      },
    );
    request.once("error", reject);
    request.end();
  });
}

function createTaskPool(concurrency: number) {
  let active = 0;
  const queue: Array<() => void> = [];

  const runNext = (): void => {
    while (active < concurrency) {
      const start = queue.shift();
      if (!start) return;
      active += 1;
      start();
    }
  };

  return function run<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      queue.push(() => {
        void task()
          .then(resolve, reject)
          .finally(() => {
            active -= 1;
            runNext();
          });
      });
      runNext();
    });
  };
}

function isFresh(
  refreshedAt: Temporal.Instant | null,
  now: Temporal.Instant,
  ttlSeconds: number,
): boolean {
  return (
    refreshedAt !== null &&
    Temporal.Instant.compare(refreshedAt.add({ seconds: ttlSeconds }), now) > 0
  );
}

export function createAppStatusModule(
  apps: AppCatalogModule,
  settings: UserSettingsModule,
  options: AppStatusModuleOptions = {},
): AppStatusModule {
  const clock = options.clock ?? { now: () => Temporal.Now.instant() };
  const resolve = options.resolve ?? resolveHostname;
  const request = options.request ?? requestHead;
  const concurrency = options.concurrency ?? DEFAULT_CONCURRENCY;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const ttlSeconds = options.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  const maxCacheEntries = options.maxCacheEntries ?? DEFAULT_CACHE_SIZE;
  const runLimited = createTaskPool(concurrency);
  const cache = new Map<string, CacheEntry>();
  const inFlight = new Map<string, Promise<CacheEntry>>();
  const statusesByUser = new Map<number, Map<number, UserStatusEntry>>();
  const refreshesByUser = new Map<number, Promise<void>>();
  const pendingRefreshesByUser = new Set<number>();

  const pruneCache = (now: Temporal.Instant): void => {
    for (const [key, entry] of cache) {
      if (!isFresh(entry.refreshedAt, now, ttlSeconds)) cache.delete(key);
    }
    while (cache.size > maxCacheEntries) {
      const oldestKey = cache.keys().next().value as string | undefined;
      if (oldestKey === undefined) break;
      cache.delete(oldestKey);
    }
  };

  const writeCache = (key: string, entry: CacheEntry): CacheEntry => {
    cache.delete(key);
    cache.set(key, entry);
    pruneCache(entry.refreshedAt);
    return entry;
  };

  const performProbe = async (
    url: URL,
    allowPrivateNetworks: boolean,
    allowInsecureTls: boolean,
  ): Promise<CacheEntry> => {
    const checkedAt = clock.now();
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const timedOut = new Promise<CacheEntry>((resolveTimeout) => {
      timeoutId = setTimeout(() => {
        controller.abort();
        resolveTimeout({ state: "unavailable", refreshedAt: clock.now() });
      }, timeoutMs);
    });
    const probe = (async (): Promise<CacheEntry> => {
      try {
        const hostname =
          url.hostname.startsWith("[") && url.hostname.endsWith("]")
            ? url.hostname.slice(1, -1)
            : url.hostname;
        const addresses = await resolve(hostname);
        if (
          addresses.length === 0 ||
          addresses.some(
            (address) =>
              !isResolvedAddressAllowed(address, allowPrivateNetworks),
          )
        ) {
          return { state: "blocked", refreshedAt: checkedAt };
        }
        if (controller.signal.aborted) {
          return { state: "unavailable", refreshedAt: clock.now() };
        }
        const statusCode = await request({
          url,
          address: addresses[0] as ResolvedAddress,
          allowInsecureTls,
          signal: controller.signal,
        });
        return {
          state: statusCode < 500 ? "available" : "unavailable",
          refreshedAt: clock.now(),
        };
      } catch {
        return { state: "unavailable", refreshedAt: clock.now() };
      }
    })();

    const result = await Promise.race([probe, timedOut]);
    if (timeoutId !== undefined) clearTimeout(timeoutId);
    return result;
  };

  const check = (
    app: AppItem,
    allowPrivateNetworks: boolean,
    allowInsecureTls: boolean,
  ): Promise<CacheEntry> => {
    const key = `${app.url}\u0000${Number(allowPrivateNetworks)}\u0000${Number(
      allowInsecureTls,
    )}`;
    const now = clock.now();
    const cached = cache.get(key);
    if (cached && isFresh(cached.refreshedAt, now, ttlSeconds)) {
      cache.delete(key);
      cache.set(key, cached);
      return Promise.resolve(cached);
    }
    const pending = inFlight.get(key);
    if (pending) return pending;

    let url: URL;
    try {
      url = new URL(app.url);
    } catch {
      return Promise.resolve({ state: "unavailable", refreshedAt: now });
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return Promise.resolve({ state: "blocked", refreshedAt: now });
    }

    const created = runLimited(() =>
      performProbe(url, allowPrivateNetworks, allowInsecureTls),
    )
      .then((entry) => writeCache(key, entry))
      .finally(() => inFlight.delete(key));
    inFlight.set(key, created);
    return created;
  };

  const syncCurrentApps = (userId: number): Map<number, UserStatusEntry> => {
    const currentApps = apps.list(userId);
    const current = statusesByUser.get(userId) ?? new Map();
    const currentIds = new Set(currentApps.map((app) => app.id));
    for (const id of current.keys()) {
      if (!currentIds.has(id)) current.delete(id);
    }
    for (const app of currentApps) {
      const existing = current.get(app.id);
      if (!existing || existing.url !== app.url) {
        current.set(app.id, {
          appId: app.id,
          url: app.url,
          state: "unknown",
          checkedAt: null,
          settingsKey: "",
          refreshedAt: null,
        });
      }
    }
    statusesByUser.set(userId, current);
    return current;
  };

  const snapshot = (userId: number): AppStatusSnapshot => {
    const current = syncCurrentApps(userId);
    return {
      statuses: [...current.values()].map(
        ({ settingsKey: _settingsKey, refreshedAt: _refreshedAt, ...status }) =>
          status,
      ),
      refreshInProgress: refreshesByUser.has(userId),
    };
  };

  const refresh = (userId: number): AppStatusSnapshot => {
      if (refreshesByUser.has(userId)) {
        pendingRefreshesByUser.add(userId);
        return snapshot(userId);
      }

      const accountSettings = settings.get(userId);
      const allowPrivateNetworks =
        settings.capabilities.privateStatusChecksAllowedByServer &&
        accountSettings.allowPrivateStatusChecks;
      const settingsKey = `${Number(allowPrivateNetworks)}:${Number(
        accountSettings.allowInsecureStatusTls,
      )}`;
      const now = clock.now();
      pruneCache(now);
      const current = syncCurrentApps(userId);
      const currentApps = apps.list(userId);
      const staleApps = currentApps.filter((app) => {
        const status = current.get(app.id);
        return (
          !status ||
          status.url !== app.url ||
          status.settingsKey !== settingsKey ||
          !isFresh(status.refreshedAt, now, ttlSeconds)
        );
      });

      if (staleApps.length === 0) return snapshot(userId);

      for (const app of staleApps) {
        current.set(app.id, {
          appId: app.id,
          url: app.url,
          state: "checking",
          checkedAt: null,
          settingsKey,
          refreshedAt: null,
        });
      }

      const tasks = staleApps.map(async (app) => {
        const result = await check(
          app,
          allowPrivateNetworks,
          accountSettings.allowInsecureStatusTls,
        );
        const existing = current.get(app.id);
        if (existing?.url !== app.url || existing.settingsKey !== settingsKey) {
          return;
        }
        current.set(app.id, {
          appId: app.id,
          url: app.url,
          state: result.state,
          checkedAt:
            result.state === "blocked" ? null : result.refreshedAt.toString(),
          settingsKey,
          refreshedAt: result.refreshedAt,
        });
      });
      const refresh = Promise.all(tasks)
        .then(() => undefined)
        .finally(() => {
          if (refreshesByUser.get(userId) === refresh) {
            refreshesByUser.delete(userId);
            if (pendingRefreshesByUser.delete(userId)) {
              refreshUser(userId);
            }
          }
        });
      refreshesByUser.set(userId, refresh);
      void refresh;
      return snapshot(userId);
  };
  const refreshUser = refresh;

  return {
    snapshot,
    refresh,
  };
}
