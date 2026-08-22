export interface User {
  id: number;
  username: string;
}

export interface AppItem {
  id: number;
  name: string;
  icon: string;
  url: string;
  categoryId: number | null;
  sortId: number;
  createdAt: string;
  updatedAt: string;
}

export interface AppItemInput {
  name: string;
  icon: string;
  url: string;
  categoryId?: number | null;
}

export interface AppReorderInput {
  appId: number;
  categoryId: number | null;
  position: number;
}

export type AppServiceState =
  | "unknown"
  | "checking"
  | "available"
  | "unavailable"
  | "blocked";

export interface AppServiceStatus {
  appId: number;
  url: string;
  state: AppServiceState;
  checkedAt: string | null;
}

export interface AppStatusSnapshot {
  statuses: AppServiceStatus[];
  refreshInProgress: boolean;
}

export interface UserSettings {
  allowPrivateStatusChecks: boolean;
  allowInsecureStatusTls: boolean;
  darkMode: boolean;
}

export interface UserSettingsInput {
  allowPrivateStatusChecks: boolean;
  allowInsecureStatusTls: boolean;
  darkMode: boolean;
}

export interface SettingsCapabilities {
  statusChecksSupported: boolean;
  privateStatusChecksAllowedByServer: boolean;
}

export interface SettingsResponse {
  settings: UserSettings;
  capabilities: SettingsCapabilities;
}

export interface CategoryItem {
  id: number;
  name: string;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryItemInput {
  name: string;
  position?: number;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string>;
  };
}
