import { resolve } from "node:path";
import { createStartoraService } from "../shared/service.js";
import {
  parseBooleanWithDefault,
  parseOptionalBoolean,
  parseOptionalOrigin,
  parseTrustProxy,
} from "./config.js";
import { openDatabase } from "./db/database.js";
import { createHttpApp } from "./http/app.js";
import { createSqlitePersistence } from "./persistence/sqlite.js";
import { createNodeTokenProvider, nodePasswordHasher } from "./security.js";
import { createUserSettingsModule } from "./settings/module.js";
import { createAppStatusModule } from "./status/module.js";

const port = Number(process.env.PORT ?? 3000);
if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
  throw new Error("PORT must be a valid TCP port.");
}

const databasePath =
  process.env.DATABASE_PATH ?? resolve(process.cwd(), "data/startora.sqlite");
const appOrigin = parseOptionalOrigin(process.env.APP_ORIGIN);
const secureCookies = parseOptionalBoolean(
  process.env.COOKIE_SECURE,
  "COOKIE_SECURE",
);
const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);
const allowPrivateStatusChecks = parseBooleanWithDefault(
  process.env.STATUS_CHECK_ALLOW_PRIVATE_NETWORKS,
  "STATUS_CHECK_ALLOW_PRIVATE_NETWORKS",
  false,
);
const database = openDatabase(databasePath);
const service = createStartoraService(
  createSqlitePersistence(database),
  nodePasswordHasher,
  createNodeTokenProvider(),
);
const settings = createUserSettingsModule(database, {
  allowPrivateNetworks: allowPrivateStatusChecks,
});
const statuses = createAppStatusModule(service.apps, settings);
const app = createHttpApp({
  auth: service.auth,
  apps: service.apps,
  categories: service.categories,
  settings,
  statuses,
  appOrigin,
  secureCookies,
  trustProxy,
  clientDirectory: resolve(process.cwd(), "dist/client"),
});

const server = app.listen(port, () => {
  console.log(`Startora is listening on http://localhost:${port}`);
});

function shutdown(): void {
  server.close(() => {
    database.close();
    process.exit(0);
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
