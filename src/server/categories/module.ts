import type { CategoryService, Clock } from "../../shared/service.js";
import { createStartoraService } from "../../shared/service.js";
import type { SqliteDatabase } from "../db/database.js";
import { createSqlitePersistence } from "../persistence/sqlite.js";
import { createNodeTokenProvider, nodePasswordHasher } from "../security.js";

export type CategoriesModule = CategoryService;

export function createCategoriesModule(
  database: SqliteDatabase,
  clock?: Clock,
): CategoriesModule {
  return createStartoraService(
    createSqlitePersistence(database),
    nodePasswordHasher,
    createNodeTokenProvider(),
    { clock },
  ).categories;
}
