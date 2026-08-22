import { useEffect, useState } from "react";
import { Dialog, Modal, ModalOverlay } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/base/buttons/button";
import { Toggle } from "@/components/base/toggle/toggle";
import { useTheme } from "@/hooks/use-theme";
import { useAppStore } from "@/store";
import { Moon01, Sun } from "@untitledui/icons";

interface GlobalSettingsDialogProps {
  isOpen: boolean;
  onOpenChange(isOpen: boolean): void;
}

export function GlobalSettingsDialog({
  isOpen,
  onOpenChange,
}: GlobalSettingsDialogProps) {
  const { t } = useTranslation();
  const settings = useAppStore((state) => state.settings);
  const capabilities = useAppStore((state) => state.settingsCapabilities);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const refreshAppStatuses = useAppStore((state) => state.refreshAppStatuses);
  const { setTheme } = useTheme();
  const [allowPrivate, setAllowPrivate] = useState(false);
  const [allowInsecureTls, setAllowInsecureTls] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setAllowPrivate(settings.allowPrivateStatusChecks);
    setAllowInsecureTls(settings.allowInsecureStatusTls);
    setDarkMode(settings.darkMode);
    setTheme(settings.darkMode ? "dark" : "light");
    setSaveFailed(false);
  }, [isOpen, settings, setTheme]);

  const closeWithoutSaving = () => {
    setTheme(settings.darkMode ? "dark" : "light");
    onOpenChange(false);
  };

  const handleOpenChange = (nextIsOpen: boolean) => {
    if (nextIsOpen) {
      onOpenChange(true);
      return;
    }
    closeWithoutSaving();
  };

  const handleThemeChange = (nextDarkMode: boolean) => {
    setDarkMode(nextDarkMode);
    setTheme(nextDarkMode ? "dark" : "light");
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveFailed(false);
    try {
      await updateSettings({
        allowPrivateStatusChecks: allowPrivate,
        allowInsecureStatusTls: allowInsecureTls,
        darkMode,
      });
      onOpenChange(false);
      if (
        capabilities.statusChecksSupported &&
        document.visibilityState === "visible"
      ) {
        void refreshAppStatuses().catch(() => undefined);
      }
    } catch {
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  };

  const statusSettingsDisabled = !capabilities.statusChecksSupported;

  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={handleOpenChange}
      isDismissable={!saving}
      className="dialog-overlay"
    >
      <Modal className="dialog-modal">
        <Dialog aria-label={t("settings.title")} className="dialog-content">
          <div className="dialog-heading">
            <h2>{t("settings.title")}</h2>
            <button
              className="icon-button"
              type="button"
              aria-label={t("common.close")}
              disabled={saving}
              onClick={closeWithoutSaving}
            >
              ×
            </button>
          </div>

          <div className="settings-list mb-8">
            <div className="theme-setting">
              <Toggle
                size="md"
                isSelected={darkMode}
                onChange={handleThemeChange}
                label={t(
                  darkMode
                    ? "settings.switchToLightMode"
                    : "settings.switchToDarkMode",
                )}
              />
              <span
                className="theme-setting-icon"
                data-theme-mode={darkMode ? "dark" : "light"}
                aria-hidden="true"
              >
                {darkMode ? <Sun /> : <Moon01 />}
              </span>
            </div>
            {!capabilities.statusChecksSupported && (
              <p className="dialog-copy">{t("settings.demoUnavailable")}</p>
            )}
            <Toggle
              size="md"
              isSelected={allowPrivate}
              isDisabled={
                statusSettingsDisabled ||
                !capabilities.privateStatusChecksAllowedByServer
              }
              onChange={setAllowPrivate}
              label={t("settings.allowPrivate")}
              hint={
                capabilities.privateStatusChecksAllowedByServer
                  ? t("settings.allowPrivateHint")
                  : t("settings.allowPrivateDisabledHint")
              }
            />
            <Toggle
              size="md"
              isSelected={allowInsecureTls}
              isDisabled={statusSettingsDisabled}
              onChange={setAllowInsecureTls}
              label={t("settings.allowInsecureTls")}
              hint={t("settings.allowInsecureTlsHint")}
            />
          </div>

          {saveFailed && (
            <p className="form-error" role="alert">
              {t("settings.saveFailed")}
            </p>
          )}

          <div className="dialog-actions">
            <Button
              color="secondary"
              isDisabled={saving}
              onPress={closeWithoutSaving}
            >
              {t("common.cancel")}
            </Button>
            <Button isLoading={saving} onPress={() => void handleSave()}>
              {t(saving ? "common.saving" : "common.save")}
            </Button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
