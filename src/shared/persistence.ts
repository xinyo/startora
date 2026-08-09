import type { AppItem, CategoryItem, User } from "../types/contracts.js";

export interface UserRecord extends User {
  usernameKey: string;
  passwordHash: string;
  createdAt: string;
}

export interface SessionRecord {
  tokenHash: string;
  userId: number;
  expiresAt: string;
  createdAt: string;
  lastSeenAt: string;
}

export interface AppRecord extends AppItem {
  userId: number;
}

export interface CategoryRecord extends CategoryItem {
  userId: number;
}

export interface UserRepository {
  findByUsernameKey(usernameKey: string): UserRecord | undefined;
  findById(id: number): UserRecord | undefined;
  insert(input: Omit<UserRecord, "id">): UserRecord | null;
}

export interface SessionRepository {
  findByTokenHash(tokenHash: string): SessionRecord | undefined;
  insert(session: SessionRecord): void;
  update(session: SessionRecord): void;
  delete(tokenHash: string): void;
  deleteExpired(expiresAtOrBefore: string): void;
}

export interface AppRepository {
  list(userId: number): AppRecord[];
  find(userId: number, appId: number): AppRecord | undefined;
  insert(input: Omit<AppRecord, "id">): AppRecord;
  update(app: AppRecord): void;
  delete(userId: number, appId: number): boolean;
}

export interface CategoryRepository {
  list(userId: number): CategoryRecord[];
  find(userId: number, categoryId: number): CategoryRecord | undefined;
  insert(input: Omit<CategoryRecord, "id">): CategoryRecord;
  update(category: CategoryRecord): void;
  delete(userId: number, categoryId: number): boolean;
}

export interface Persistence {
  readonly users: UserRepository;
  readonly sessions: SessionRepository;
  readonly apps: AppRepository;
  readonly categories: CategoryRepository;
  transaction<T>(operation: () => T): T;
}

