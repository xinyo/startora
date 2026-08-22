import { Temporal } from "@js-temporal/polyfill";
import BetterSqlite3 from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  migrateDatabase,
  openDatabase,
} from "../../src/server/db/database.js";
import type { SqliteDatabase } from "../../src/server/db/database.js";
import { createUserSettingsModule } from "../../src/server/settings/module.js";

describe("user settings module", () => {
  let database: SqliteDatabase;

  beforeEach(() => {
    database = openDatabase(":memory:");
    database.prepare(`
      INSERT INTO users (username, username_key, password_hash, created_at)
      VALUES (?, ?, ?, ?), (?, ?, ?, ?)
    `).run(
      "One",
      "one",
      "hash",
      "2026-08-21T00:00:00Z",
      "Two",
      "two",
      "hash",
      "2026-08-21T00:00:00Z",
    );
  });

  afterEach(() => database.close());

  it("defaults settings off and persists them per account", () => {
    const settings = createUserSettingsModule(database, {
      allowPrivateNetworks: true,
      clock: { now: () => Temporal.Instant.from("2026-08-21T01:00:00Z") },
    });

    expect(settings.response(1)).toEqual({
      settings: {
        allowPrivateStatusChecks: false,
        allowInsecureStatusTls: false,
        darkMode: false,
      },
      capabilities: {
        statusChecksSupported: true,
        privateStatusChecksAllowedByServer: true,
      },
    });

    expect(
      settings.update(1, {
        allowPrivateStatusChecks: true,
        allowInsecureStatusTls: true,
        darkMode: true,
      }),
    ).toEqual({
      allowPrivateStatusChecks: true,
      allowInsecureStatusTls: true,
      darkMode: true,
    });
    expect(settings.get(1).allowPrivateStatusChecks).toBe(true);
    expect(settings.get(1).darkMode).toBe(true);
    expect(settings.get(2).allowPrivateStatusChecks).toBe(false);
    expect(settings.get(2).darkMode).toBe(false);
  });

  it("validates complete boolean settings and cascades with the user", () => {
    const settings = createUserSettingsModule(database);
    expect(() =>
      settings.update(1, { allowPrivateStatusChecks: "yes" }),
    ).toThrowError(expect.objectContaining({ status: 400 }));
    expect(() =>
      settings.update(1, {
        allowPrivateStatusChecks: false,
        allowInsecureStatusTls: false,
        darkMode: "yes",
      }),
    ).toThrowError(expect.objectContaining({ status: 400 }));

    settings.update(1, {
      allowPrivateStatusChecks: false,
      allowInsecureStatusTls: true,
      darkMode: false,
    });
    database.prepare("DELETE FROM users WHERE id = 1").run();
    expect(
      database
        .prepare("SELECT COUNT(*) AS count FROM user_settings")
        .get(),
    ).toEqual({ count: 0 });
  });

  it("migrates existing settings rows with a light-mode default", () => {
    const legacy = new BetterSqlite3(":memory:");
    try {
      legacy.exec(`
        CREATE TABLE user_settings (
          user_id INTEGER PRIMARY KEY,
          allow_private_status_checks INTEGER NOT NULL DEFAULT 0,
          allow_insecure_status_tls INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL
        ) STRICT;
        INSERT INTO user_settings (
          user_id,
          allow_private_status_checks,
          allow_insecure_status_tls,
          updated_at
        ) VALUES (1, 1, 1, '2026-08-21T00:00:00Z');
      `);
      legacy.pragma("user_version = 4");

      migrateDatabase(legacy);

      expect(legacy.pragma("user_version", { simple: true })).toBe(5);
      expect(
        legacy
          .prepare(`
            SELECT allow_private_status_checks, allow_insecure_status_tls,
              dark_mode, updated_at
            FROM user_settings WHERE user_id = 1
          `)
          .get(),
      ).toEqual({
        allow_private_status_checks: 1,
        allow_insecure_status_tls: 1,
        dark_mode: 0,
        updated_at: "2026-08-21T00:00:00Z",
      });
    } finally {
      legacy.close();
    }
  });
});
