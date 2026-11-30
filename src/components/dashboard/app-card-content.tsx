import { DEFAULT_ICON_NAME, getIconUrl } from "@/assets/registry";
import { Dropdown } from "@/components/base/dropdown/dropdown";
import { Dot } from "@/components/foundations/dot-icon";
import { checkAppReachability } from "@/lib/app-reachability";
import type { AppReachability } from "@/lib/app-reachability";
import type { AppItem, AppServiceState } from "@/types/contracts";
import { cx } from "@/utils/cx";
import { DotsGrid, Edit01, Trash01 } from "@untitledui/icons";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

interface AppCardContentProps {
  appItem: AppItem;
  iconUrl?: string;
  serviceState?: AppServiceState;
  isEditMode: boolean;
  onEdit(): void;
  onDelete(): void;
}

function hostnameFrom(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function AppCardContent({
  appItem,
  iconUrl,
  serviceState,
  isEditMode,
  onEdit,
  onDelete,
}: AppCardContentProps) {
  const { t } = useTranslation();
  const { name, url } = appItem;
  const statusId = useId();
  const [result, setResult] = useState<{ url: string; status: AppReachability }>();
  const requestNetworkAccess = useRef<(() => void) | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let checking = false;
    let wasVisible = false;

    async function check(interactive = false) {
      if (checking || controller.signal.aborted) return;
      checking = true;
      if (interactive) setResult({ url, status: "checking" });
      const status = await checkAppReachability(url, controller.signal, interactive);
      if (!controller.signal.aborted) setResult({ url, status });
      checking = false;
    }

    function checkWhenVisible() {
      const isVisible = !document.hidden;
      if (isVisible && !wasVisible) void check();
      wasVisible = isVisible;
    }

    requestNetworkAccess.current = () => void check(true);
    document.addEventListener("visibilitychange", checkWhenVisible, {
      signal: controller.signal,
    });
    queueMicrotask(checkWhenVisible);

    return () => {
      controller.abort();
      requestNetworkAccess.current = null;
    };
  }, [url]);

  const status = result?.url === url ? result.status : "checking";
  const displayedServiceState =
    status === "checking" || status === "unverified" ? serviceState : undefined;
  const statusLabel = displayedServiceState
    ? t(`serviceStatus.${displayedServiceState}`)
    : t(`dashboard.reachability.${status}`);

  return (
    <>
      {!isEditMode && (
        <Dropdown.Root>
          <div className="app-card-dropdown">
            <Dropdown.DotsButton
              aria-label={t("dashboard.appCardMenu", { name })}
            />
          </div>
          <Dropdown.Popover
            className={status === "permissionRequired" ? "w-52" : "w-28"}
          >
            <Dropdown.Menu
              onAction={(key) => {
                if (key === "edit") onEdit();
                if (key === "delete") onDelete();
                if (key === "allow-network") requestNetworkAccess.current?.();
              }}
            >
              {status === "permissionRequired" && (
                <Dropdown.Item
                  id="allow-network"
                  label={t("dashboard.allowNetwork")}
                />
              )}
              <Dropdown.Item id="edit" icon={Edit01} label={t("common.edit")} />
              <Dropdown.Item
                id="delete"
                icon={Trash01}
                label={t("common.delete")}
                className="dropdown-item-destructive"
              />
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown.Root>
      )}
      {isEditMode && (
        <span className="app-card-drag-handle" aria-hidden="true">
          <DotsGrid aria-hidden="true" />
        </span>
      )}
      <a
        className="app-link"
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t("dashboard.openApp", { name })}
        aria-describedby={statusId}
        aria-disabled={isEditMode || undefined}
        tabIndex={isEditMode ? -1 : undefined}
        onClick={(event) => {
          if (isEditMode) event.preventDefault();
        }}
      >
        {iconUrl && (
          <img
            src={iconUrl}
            alt=""
            className="app-icon"
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={(event) => {
              const fallbackUrl = getIconUrl(DEFAULT_ICON_NAME);
              if (event.currentTarget.getAttribute("src") !== fallbackUrl) {
                event.currentTarget.src = fallbackUrl;
              }
            }}
          />
        )}
        <span className="app-card-copy">
          <strong>{name}</strong>
          <span className="app-address-row">
            {displayedServiceState ? (
              <span
                className={cx(
                  "app-status-dot",
                  `app-status-dot--${displayedServiceState}`,
                )}
                aria-hidden="true"
                title={statusLabel}
              />
            ) : (
              <span
                className="app-reachability"
                data-status={status}
                title={statusLabel}
              >
                <Dot size="sm" aria-hidden="true" />
              </span>
            )}
            <small>{hostnameFrom(url)}</small>
          </span>
          <span id={statusId} hidden>
            {statusLabel}
          </span>
        </span>
      </a>
    </>
  );
}
