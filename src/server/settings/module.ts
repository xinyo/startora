import { Temporal } from "@js-temporal/polyfill";
import type {
  SettingsCapabilities,
  SettingsResponse,
  UserSettings,
} from "../../types/contracts.js";
import { AppError } from "../errors.js";
import type { SqliteDatabase } from "../db/database.js";

const DEFAULT_SETTINGS: UserSettings = {
  allowPrivateStatusChecks: false,
  allowInsecureStatusTls: false,
};

interface SettingsRow {
  allow_private_status_checks: number;
  allow_insecure_status_tls: number;
}

export interface SettingsClock {
  now(): Temporal.Instant;
}

export interface UserSettingsModule {
  get(userId: number): UserSettings;
  update(userId: number, input: unknown): UserSettings;
  response(userId: number): SettingsResponse;
  capabilities: SettingsCapabilities;
}

export interface UserSettingsModuleOptions {
  allowPrivateNetworks?: boolean;
  clock?: SettingsClock;
}

function parseSettings(input: unknown): UserSettings {
  if (typeof input !== "object" || input === null) {
    throw new AppError(400, "SETTINGS_INVALID", "Settings are invalid.");
  }
  const value = input as Record<string, unknown>;
  if (
    typeof value.allowPrivateStatusChecks !== "boolean" ||
    typeof value.allowInsecureStatusTls !== "boolean"
  ) {
    throw new AppError(400, "SETTINGS_INVALID", "Settings are invalid.");
  }
  return {
    allowPrivateStatusChecks: value.allowPrivateStatusChecks,
    allowInsecureStatusTls: value.allowInsecureStatusTls,
  };
}

function mapSettings(row: SettingsRow | undefined): UserSettings {
  if (!row) {
    return { ...DEFAULT_SETTINGS };
  }
  return {
    allowPrivateStatusChecks: row.allow_private_status_checks === 1,
    allowInsecureStatusTls: row.allow_insecure_status_tls === 1,
  };
}

export function createUserSettingsModule(
  database: SqliteDatabase,
  options: UserSettingsModuleOptions = {},
): UserSettingsModule {
  const clock = options.clock ?? { now: () => Temporal.Now.instant() };
  const capabilities: SettingsCapabilities = {
    statusChecksSupported: true,
    privateStatusChecksAllowedByServer:
      options.allowPrivateNetworks ?? false,
  };
  const findSettings = database.prepare(`
    SELECT allow_private_status_checks, allow_insecure_status_tls
    FROM user_settings WHERE user_id = ?
  `);
  const upsertSettings = database.prepare(`
    INSERT INTO user_settings (
      user_id,
      allow_private_status_checks,
      allow_insecure_status_tls,
      updated_at
    ) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      allow_private_status_checks = excluded.allow_private_status_checks,
      allow_insecure_status_tls = excluded.allow_insecure_status_tls,
      updated_at = excluded.updated_at
  `);

  const get = (userId: number): UserSettings =>
    mapSettings(findSettings.get(userId) as SettingsRow | undefined);

  return {
    capabilities,
    get,
    update(userId, input) {
      const settings = parseSettings(input);
      upsertSettings.run(
        userId,
        Number(settings.allowPrivateStatusChecks),
        Number(settings.allowInsecureStatusTls),
        clock.now().toString(),
      );
      return settings;
    },
    response(userId) {
      return { settings: get(userId), capabilities };
    },
  };
}
