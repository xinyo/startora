import type { AppService, Clock } from "../../shared/service.js";
import { createStartoraService } from "../../shared/service.js";
import type { SqliteDatabase } from "../db/database.js";
import { createSqlitePersistence } from "../persistence/sqlite.js";
import { createNodeTokenProvider, nodePasswordHasher } from "../security.js";
import type { CategoriesModule } from "../categories/module.js";

export type AppCatalogModule = AppService;

export function createAppCatalogModule(
  database: SqliteDatabase,
  clock?: Clock,
  _categories?: CategoriesModule,
): AppCatalogModule {
  return createStartoraService(
    createSqlitePersistence(database),
    nodePasswordHasher,
    createNodeTokenProvider(),
    { clock },
  ).apps;
}
