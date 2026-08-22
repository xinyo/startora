import { Temporal } from "@js-temporal/polyfill";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAppCatalogModule } from "../../src/server/apps/module.js";
import { createAuthModule } from "../../src/server/auth/module.js";
import type { Clock } from "../../src/server/auth/module.js";
import { createCategoriesModule } from "../../src/server/categories/module.js";
import { openDatabase } from "../../src/server/db/database.js";
import type { SqliteDatabase } from "../../src/server/db/database.js";
import { createHttpApp } from "../../src/server/http/app.js";
import type { HttpAppOptions } from "../../src/server/http/app.js";
import { createUserSettingsModule } from "../../src/server/settings/module.js";
import { createAppStatusModule } from "../../src/server/status/module.js";

const origin = "http://localhost:5173";
const clock: Clock = {
  now: () => Temporal.Instant.from("2026-07-23T00:00:00Z"),
};

describe("Express HTTP adapter", () => {
  let database: SqliteDatabase;
  let app: ReturnType<typeof createHttpApp>;

  function createTestHttpApp(
    overrides: Partial<
      Pick<HttpAppOptions, "appOrigin" | "secureCookies" | "trustProxy">
    > = {},
  ): ReturnType<typeof createHttpApp> {
    const categories = createCategoriesModule(database, clock);
    const apps = createAppCatalogModule(database, clock, categories);
    const settings = createUserSettingsModule(database, {
      clock,
      allowPrivateNetworks: true,
    });
    return createHttpApp({
      auth: createAuthModule(database, {
        clock,
        generateToken: () => "http-test-token",
      }),
      apps,
      categories,
      settings,
      statuses: createAppStatusModule(apps, settings, {
        clock,
        resolve: async () => [{ address: "1.1.1.1", family: 4 }],
        request: async () => 204,
      }),
      ...overrides,
    });
  }

  beforeEach(() => {
    database = openDatabase(":memory:");
    app = createTestHttpApp({
      appOrigin: origin,
      secureCookies: true,
    });
  });

  afterEach(() => {
    database.close();
  });

  it("registers, sets a secure cookie, restores the session, and logs out", async () => {
    const registration = await request(app)
      .post("/api/auth/register")
      .set("Origin", origin)
      .send({ username: "Http.User", password: "password-one" })
      .expect(201);

    const cookie = registration.headers["set-cookie"][0] as string;
    expect(cookie).toContain("startora_session=");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Secure");
    expect(registration.body.user).toEqual({ id: 1, username: "Http.User" });

    await request(app)
      .get("/api/auth/session")
      .set("Cookie", cookie)
      .expect(200, { user: { id: 1, username: "Http.User" } });

    await request(app)
      .post("/api/auth/logout")
      .set("Origin", origin)
      .set("Cookie", cookie)
      .expect(204);

    await request(app)
      .get("/api/auth/session")
      .set("Cookie", cookie)
      .expect(401);
  }, 10_000);

  it("rejects mutations from another origin", async () => {
    await request(app)
      .post("/api/auth/register")
      .set("Origin", "https://attacker.example")
      .send({ username: "Http.User", password: "password-one" })
      .expect(403)
      .expect(({ body }) => {
        expect(body.error.code).toBe("ORIGIN_REJECTED");
      });
  });

  it("derives the allowed origin and cookie security from a direct request", async () => {
    const directApp = createTestHttpApp();
    const registration = await request(directApp)
      .post("/api/auth/register")
      .set("Host", "startora.test:3000")
      .set("Origin", "http://startora.test:3000")
      .send({ username: "Direct.User", password: "password-one" })
      .expect(201);

    const cookie = registration.headers["set-cookie"][0] as string;
    expect(cookie).not.toContain("Secure");
  });

  it("rejects mutations without an origin", async () => {
    await request(app)
      .post("/api/auth/register")
      .send({ username: "Http.User", password: "password-one" })
      .expect(403)
      .expect(({ body }) => {
        expect(body.error.code).toBe("ORIGIN_REJECTED");
      });
  });

  it("uses forwarded origin details only when the proxy is trusted", async () => {
    const proxyHeaders = {
      Host: "startora.internal:3000",
      Origin: "https://startora.example",
      "X-Forwarded-Host": "startora.example",
      "X-Forwarded-Proto": "https",
    };

    await request(createTestHttpApp())
      .post("/api/auth/register")
      .set(proxyHeaders)
      .send({ username: "Untrusted.Proxy", password: "password-one" })
      .expect(403);

    const registration = await request(
      createTestHttpApp({ trustProxy: true }),
    )
      .post("/api/auth/register")
      .set(proxyHeaders)
      .send({ username: "Trusted.Proxy", password: "password-one" })
      .expect(201);

    const cookie = registration.headers["set-cookie"][0] as string;
    expect(cookie).toContain("Secure");
  });

  it("supports authenticated app CRUD and JSON validation failures", async () => {
    const registration = await request(app)
      .post("/api/auth/register")
      .set("Origin", origin)
      .send({ username: "Http.User", password: "password-one" });
    const cookie = registration.headers["set-cookie"][0] as string;

    const creation = await request(app)
      .post("/api/apps")
      .set("Origin", origin)
      .set("Cookie", cookie)
      .send({
        name: "Docs",
        icon: "default-app.svg",
        url: "https://docs.example.com",
      })
      .expect(201);

    const appId = creation.body.app.id as number;
    await request(app)
      .get("/api/apps")
      .set("Cookie", cookie)
      .expect(200)
      .expect(({ body }) => {
        expect(body.apps).toHaveLength(1);
      });

    await request(app)
      .put(`/api/apps/${appId}`)
      .set("Origin", origin)
      .set("Cookie", cookie)
      .send({
        name: "Updated",
        icon: "default-app.svg",
        url: "https://updated.example.com",
      })
      .expect(200)
      .expect(({ body }) => {
        expect(body.app.name).toBe("Updated");
      });

    const customIconUrl = "https://cdn.example.com/icons/updated.svg";
    await request(app)
      .put(`/api/apps/${appId}`)
      .set("Origin", origin)
      .set("Cookie", cookie)
      .send({
        name: "Custom icon",
        icon: customIconUrl,
        url: "https://updated.example.com",
      })
      .expect(200)
      .expect(({ body }) => {
        expect(body.app.icon).toBe(customIconUrl);
      });

    await request(app)
      .post("/api/apps")
      .set("Origin", origin)
      .set("Cookie", cookie)
      .send({ name: "", icon: "bad.exe", url: "not-a-url" })
      .expect(400)
      .expect(({ body }) => {
        expect(body.error.code).toBe("VALIDATION_ERROR");
      });

    await request(app)
      .delete(`/api/apps/${appId}`)
      .set("Origin", origin)
      .set("Cookie", cookie)
      .expect(204);
  }, 10_000);

  it("serves per-account settings and aggregate status refreshes", async () => {
    const registration = await request(app)
      .post("/api/auth/register")
      .set("Origin", origin)
      .send({ username: "Status.User", password: "password-one" });
    const cookie = registration.headers["set-cookie"][0] as string;

    await request(app)
      .post("/api/apps")
      .set("Origin", origin)
      .set("Cookie", cookie)
      .send({
        name: "Docs",
        icon: "default-app.svg",
        url: "https://docs.example.com/path",
      })
      .expect(201);

    await request(app)
      .get("/api/settings")
      .set("Cookie", cookie)
      .expect(200)
      .expect(({ body }) => {
        expect(body).toEqual({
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
      });

    await request(app)
      .patch("/api/settings")
      .set("Origin", origin)
      .set("Cookie", cookie)
      .send({
        allowPrivateStatusChecks: true,
        allowInsecureStatusTls: true,
        darkMode: true,
      })
      .expect(200)
      .expect(({ body }) => {
        expect(body.settings).toEqual({
          allowPrivateStatusChecks: true,
          allowInsecureStatusTls: true,
          darkMode: true,
        });
      });

    const refresh = await request(app)
      .post("/api/apps/statuses/refresh")
      .set("Origin", origin)
      .set("Cookie", cookie)
      .expect(202);
    expect(refresh.body.statuses).toEqual([
      expect.objectContaining({
        appId: 1,
        url: "https://docs.example.com/path",
        state: "checking",
      }),
    ]);

    await request(app)
      .get("/api/apps/statuses")
      .set("Cookie", cookie)
      .expect(200)
      .expect(({ body }) => {
        expect(body.statuses).toEqual([
          expect.objectContaining({ appId: 1, state: "available" }),
        ]);
      });

    await request(app).get("/api/settings").expect(401);
    await request(app)
      .post("/api/apps/statuses/refresh")
      .set("Origin", origin)
      .expect(401);
  });

  it("updates categories with PATCH and persists their order", async () => {
    const registration = await request(app)
      .post("/api/auth/register")
      .set("Origin", origin)
      .send({ username: "Category.User", password: "password-one" });
    const cookie = registration.headers["set-cookie"][0] as string;

    const first = await request(app)
      .post("/api/categories")
      .set("Origin", origin)
      .set("Cookie", cookie)
      .send({ name: "Work" })
      .expect(201);
    const second = await request(app)
      .post("/api/categories")
      .set("Origin", origin)
      .set("Cookie", cookie)
      .send({ name: "Media" })
      .expect(201);
    const firstId = first.body.category.id as number;
    const secondId = second.body.category.id as number;

    await request(app)
      .patch(`/api/categories/${secondId}`)
      .set("Origin", origin)
      .set("Cookie", cookie)
      .send({ name: "Entertainment" })
      .expect(200)
      .expect(({ body }) => {
        expect(body.category).toMatchObject({
          id: secondId,
          name: "Entertainment",
          position: 1,
        });
      });

    await request(app)
      .put("/api/categories/order")
      .set("Origin", origin)
      .set("Cookie", cookie)
      .send({ orderedIds: [secondId, firstId] })
      .expect(204);

    await request(app)
      .get("/api/categories")
      .set("Cookie", cookie)
      .expect(200)
      .expect(({ body }) => {
        expect(
          body.categories.map(
            (category: { id: number; position: number }) => [
              category.id,
              category.position,
            ],
          ),
        ).toEqual([
          [secondId, 0],
          [firstId, 1],
        ]);
      });
  });

  it("persists app reorder requests and returns the reindexed group", async () => {
    const registration = await request(app)
      .post("/api/auth/register")
      .set("Origin", origin)
      .send({ username: "Reorder.User", password: "password-one" });
    const cookie = registration.headers["set-cookie"][0] as string;

    const first = await request(app)
      .post("/api/apps")
      .set("Origin", origin)
      .set("Cookie", cookie)
      .send({
        name: "First",
        icon: "default-app.svg",
        url: "https://first.example.com",
      });
    const second = await request(app)
      .post("/api/apps")
      .set("Origin", origin)
      .set("Cookie", cookie)
      .send({
        name: "Second",
        icon: "default-app.svg",
        url: "https://second.example.com",
      });

    await request(app)
      .put("/api/apps/reorder")
      .set("Origin", origin)
      .set("Cookie", cookie)
      .send({
        appId: first.body.app.id,
        categoryId: null,
        position: 0,
      })
      .expect(200)
      .expect(({ body }) => {
        expect(body.apps.map((item: { id: number; sortId: number }) => [
          item.id,
          item.sortId,
        ])).toEqual([
          [first.body.app.id, 0],
          [second.body.app.id, 1],
        ]);
      });

    await request(app)
      .put("/api/apps/reorder")
      .set("Origin", origin)
      .set("Cookie", cookie)
      .send({
        appId: first.body.app.id,
        categoryId: null,
        position: 9,
      })
      .expect(400);
  });
});
