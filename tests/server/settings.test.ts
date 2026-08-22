import { Temporal } from "@js-temporal/polyfill";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "../../src/server/db/database.js";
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
      }),
    ).toEqual({
      allowPrivateStatusChecks: true,
      allowInsecureStatusTls: true,
    });
    expect(settings.get(1).allowPrivateStatusChecks).toBe(true);
    expect(settings.get(2).allowPrivateStatusChecks).toBe(false);
  });

  it("validates complete boolean settings and cascades with the user", () => {
    const settings = createUserSettingsModule(database);
    expect(() =>
      settings.update(1, { allowPrivateStatusChecks: "yes" }),
    ).toThrowError(expect.objectContaining({ status: 400 }));

    settings.update(1, {
      allowPrivateStatusChecks: false,
      allowInsecureStatusTls: true,
    });
    database.prepare("DELETE FROM users WHERE id = 1").run();
    expect(
      database
        .prepare("SELECT COUNT(*) AS count FROM user_settings")
        .get(),
    ).toEqual({ count: 0 });
  });
});
