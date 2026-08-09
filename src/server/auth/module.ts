import type { SqliteDatabase } from "../db/database.js";
import { createSqlitePersistence } from "../persistence/sqlite.js";
import {
  createNodeTokenProvider,
  nodePasswordHasher,
} from "../security.js";
import {
  createStartoraService,
} from "../../shared/service.js";
import type {
  AuthenticatedSession,
  AuthResult,
  AuthService,
  Clock,
} from "../../shared/service.js";

export type { AuthenticatedSession, AuthResult, Clock };
export type AuthModule = AuthService;

export interface AuthModuleDependencies {
  clock?: Clock;
  generateToken?: () => string;
}

export function createAuthModule(
  database: SqliteDatabase,
  dependencies: AuthModuleDependencies = {},
): AuthModule {
  return createStartoraService(
    createSqlitePersistence(database),
    nodePasswordHasher,
    createNodeTokenProvider(dependencies.generateToken),
    { clock: dependencies.clock },
  ).auth;
}
