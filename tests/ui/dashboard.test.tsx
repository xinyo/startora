// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, type ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => {
  class ApiClientError extends Error {
    status: number;
    code: string;
    fields?: Record<string, string>;

    constructor(
      status: number,
      code: string,
      message: string,
      fields?: Record<string, string>,
    ) {
      super(message);
      this.status = status;
      this.code = code;
      this.fields = fields;
    }
  }

  return {
    ApiClientError,
    api: {
      session: vi.fn(),
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      listApps: vi.fn(),
      getAppStatuses: vi.fn(),
      refreshAppStatuses: vi.fn(),
      createApp: vi.fn(),
      updateApp: vi.fn(),
      deleteApp: vi.fn(),
      reorderApp: vi.fn(),
      listCategories: vi.fn(),
      createCategory: vi.fn(),
      updateCategory: vi.fn(),
      deleteCategory: vi.fn(),
      reorderCategories: vi.fn(),
      getSettings: vi.fn(),
      updateSettings: vi.fn(),
    },
  };
});

vi.mock("@/assets/registry", () => {
  const defaultIconName = "default-app.svg";
  const defaultIconUrl = "/default-app.svg";
  const iconLookup: Record<string, string> = {
    [defaultIconName]: defaultIconUrl,
    "figma.svg": "/figma.svg",
    "github-icon.svg": "/github-icon.svg",
  };
  return {
    DEFAULT_ICON_NAME: defaultIconName,
    iconManifest: Object.keys(iconLookup),
    getIconUrl: (iconName: string) => iconLookup[iconName] ?? defaultIconUrl,
    loadIconUrl: (iconName: string) =>
      Promise.resolve(iconLookup[iconName] ?? defaultIconUrl),
  };
});

import App from "@/App";
import { DEFAULT_ICON_NAME, getIconUrl } from "@/assets/registry";
import i18n from "@/i18n";
import { api } from "@/lib/api";
import { AccountThemeSync, ThemeProvider } from "@/providers/theme-provider";
import { AppRouter } from "@/router";
import { PASSWORD_LENGTH } from "@/shared/auth-policy";
import { useAppStore } from "@/store";
import type { AppItem, CategoryItem } from "@/types/contracts";

const firstApp: AppItem = {
  id: 1,
  name: "Missing icon app",
  icon: "missing.svg",
  url: "https://example.com/path",
  categoryId: null,
  sortId: 0,
  createdAt: "2026-07-23T00:00:00Z",
  updatedAt: "2026-07-23T00:00:00Z",
};

const dashboardCategories: CategoryItem[] = [
  {
    id: 4,
    name: "Work",
    position: 0,
    createdAt: "2026-07-23T00:00:00Z",
    updatedAt: "2026-07-23T00:00:00Z",
  },
  {
    id: 5,
    name: "Media",
    position: 1,
    createdAt: "2026-07-23T00:00:00Z",
    updatedAt: "2026-07-23T00:00:00Z",
  },
  {
    id: 6,
    name: "Archive",
    position: 2,
    createdAt: "2026-07-23T00:00:00Z",
    updatedAt: "2026-07-23T00:00:00Z",
  },
];

function renderWithProviders(ui: ReactNode) {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <AccountThemeSync />
        <MemoryRouter>{ui}</MemoryRouter>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

function setAuthenticated(
  apps: AppItem[] = [],
  categories: CategoryItem[] = [],
): void {
  useAppStore.setState({
    authStatus: "authenticated",
    user: { id: 1, username: "Ada" },
    appsById: Object.fromEntries(apps.map((appItem) => [appItem.id, appItem])),
    appIds: apps.map((appItem) => appItem.id),
    categoriesById: Object.fromEntries(
      categories.map((category) => [category.id, category]),
    ),
    categoryIds: categories.map((category) => category.id),
    statusesByAppId: {},
    statusRefreshInProgress: false,
    settings: {
      allowPrivateStatusChecks: false,
      allowInsecureStatusTls: false,
      darkMode: false,
    },
    settingsCapabilities: {
      statusChecksSupported: true,
      privateStatusChecksAllowedByServer: false,
    },
    errorCode: null,
    initialized: true,
  });
}

async function chooseDashboardAction(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
): Promise<void> {
  await user.click(screen.getByRole("button", { name: "Dashboard actions" }));
  await user.click(await screen.findByRole("menuitem", { name }));
}

describe("dashboard UI", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.error()));
    const emptyStatuses = { statuses: [], refreshInProgress: false };
    vi.mocked(api.refreshAppStatuses).mockResolvedValue(emptyStatuses);
    vi.mocked(api.getAppStatuses).mockResolvedValue(emptyStatuses);
    setAuthenticated();
    const { settings, settingsCapabilities } = useAppStore.getState();
    vi.mocked(api.getSettings).mockResolvedValue({
      settings,
      capabilities: settingsCapabilities,
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    document.documentElement.classList.remove("dark-mode");
  });

  it("shows reachable dots for a private HTTP app and the Tailscale admin URL", async () => {
    const privateUrl = "http://10.155.129.107:4533/";
    const tailscaleUrl = "https://login.tailscale.com/admin/machines";
    const opaque = Response.error();
    Object.defineProperty(opaque, "type", { value: "opaque" });
    vi.mocked(fetch).mockImplementation(async (url) => {
      if (url === privateUrl) return new Response(null, { status: 405 });
      if (url === tailscaleUrl) return opaque;
      throw new TypeError("Failed to fetch");
    });
    setAuthenticated([
      { ...firstApp, name: "Music", url: privateUrl },
      { ...firstApp, id: 2, name: "Tailscale", url: tailscaleUrl, sortId: 1 },
      { ...firstApp, id: 3, name: "Unavailable", sortId: 2 },
    ]);
    const status = {
      appId: firstApp.id,
      url: privateUrl,
      state: "blocked" as const,
      checkedAt: null,
    };
    useAppStore.setState({ statusesByAppId: { [firstApp.id]: status } });
    vi.mocked(api.refreshAppStatuses).mockResolvedValue({
      statuses: [status],
      refreshInProgress: false,
    });
    renderWithProviders(<App />);

    for (const name of ["Music", "Tailscale"]) {
      const link = await screen.findByRole("link", {
        name: `Open ${name}`,
        description: "Reachable",
      });
      expect(link.querySelector(".app-reachability")).toHaveAttribute(
        "data-status",
        "reachable",
      );
    }
    expect(
      await screen.findByRole("link", {
        name: "Open Unavailable",
        description: "Reachability could not be verified",
      }),
    ).toBeVisible();
    expect(fetch).toHaveBeenCalledWith(
      privateUrl,
      expect.objectContaining({
        method: "HEAD",
        mode: "no-cors",
        targetAddressSpace: "local",
      }),
    );
    expect(fetch).toHaveBeenCalledWith(
      tailscaleUrl,
      expect.objectContaining({ method: "HEAD", mode: "no-cors" }),
    );
  });

  it("checks once on load and again when returning to the dashboard", async () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    vi.useFakeTimers();
    try {
      vi.mocked(fetch).mockResolvedValueOnce(new Response());
      setAuthenticated([firstApp]);
      renderWithProviders(
        <StrictMode>
          <App />
        </StrictMode>,
      );
      await act(async () => {});
      const link = screen.getByRole("link", { name: "Open Missing icon app" });
      expect(link).toHaveAccessibleDescription("Reachable");
      expect(fetch).toHaveBeenCalledTimes(1);

      await act(() => vi.advanceTimersByTimeAsync(120_000));
      expect(fetch).toHaveBeenCalledTimes(1);

      hidden.mockReturnValue(true);
      fireEvent(document, new Event("visibilitychange"));
      expect(fetch).toHaveBeenCalledTimes(1);

      hidden.mockReturnValue(false);
      await act(async () => {
        fireEvent(document, new Event("visibilitychange"));
      });
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(link).toHaveAccessibleDescription(
        "Reachability could not be verified",
      );
    } finally {
      vi.useRealTimers();
      hidden.mockRestore();
    }
  });

  it("waits until a dashboard opened in a background tab is visible", async () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    try {
      setAuthenticated([firstApp]);
      renderWithProviders(<App />);
      await act(async () => {});
      expect(fetch).not.toHaveBeenCalled();

      hidden.mockReturnValue(false);
      await act(async () => {
        fireEvent(document, new Event("visibilitychange"));
      });
      expect(fetch).toHaveBeenCalledTimes(1);
    } finally {
      hidden.mockRestore();
    }
  });

  it("shows the username, safe external link attributes, and missing-icon fallback", async () => {
    setAuthenticated([firstApp]);
    renderWithProviders(<App />);

    expect(screen.getByRole("heading", { name: "Welcome, Ada" })).toBeVisible();
    const link = screen.getByRole("link", { name: "Open Missing icon app" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveAttribute("href", firstApp.url);
    await waitFor(() => {
      expect(link.querySelector("img")).toHaveAttribute(
        "src",
        getIconUrl(DEFAULT_ICON_NAME),
      );
    });
  });

  it("shows translated accessible service states beside the address", async () => {
    setAuthenticated([firstApp]);
    const status = {
      appId: firstApp.id,
      url: firstApp.url,
      state: "available" as const,
      checkedAt: "2026-08-21T00:00:00Z",
    };
    useAppStore.setState({ statusesByAppId: { 1: status } });
    vi.mocked(api.refreshAppStatuses).mockResolvedValue({
      statuses: [status],
      refreshInProgress: false,
    });
    renderWithProviders(<App />);

    await act(async () => {});
    expect(fetch).toHaveBeenCalledWith(firstApp.url, expect.anything());
    const link = screen.getByRole("link", { name: "Open Missing icon app" });
    expect(link).toHaveAccessibleDescription("Service available");
    const addressRow = screen.getByText("example.com").closest("span");
    expect(
      addressRow?.querySelector(".app-status-dot--available"),
    ).toBeVisible();
  });

  it("uses browser reachability when the demo has no server checker", async () => {
    setAuthenticated([firstApp]);
    useAppStore.setState({
      settingsCapabilities: {
        statusChecksSupported: false,
        privateStatusChecksAllowedByServer: false,
      },
    });
    vi.mocked(api.refreshAppStatuses).mockResolvedValue({
      statuses: [
        {
          appId: firstApp.id,
          url: firstApp.url,
          state: "unavailable",
          checkedAt: null,
        },
      ],
      refreshInProgress: false,
    });
    renderWithProviders(<App />);

    const link = await screen.findByRole("link", {
      name: "Open Missing icon app",
      description: "Reachability could not be verified",
    });
    expect(link).toBeVisible();
  });

  it("refreshes on mount and when the page becomes visible", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get");
    visibility.mockReturnValue("visible");
    try {
      setAuthenticated([firstApp]);
      renderWithProviders(<App />);
      await waitFor(() =>
        expect(api.refreshAppStatuses).toHaveBeenCalledTimes(1),
      );

      visibility.mockReturnValue("hidden");
      fireEvent(document, new Event("visibilitychange"));
      visibility.mockReturnValue("visible");
      fireEvent(document, new Event("visibilitychange"));

      await waitFor(() =>
        expect(api.refreshAppStatuses).toHaveBeenCalledTimes(2),
      );
    } finally {
      visibility.mockRestore();
    }
  });

  it("saves global settings and keeps theme available in demo capability mode", async () => {
    useAppStore.setState({
      settingsCapabilities: {
        statusChecksSupported: true,
        privateStatusChecksAllowedByServer: true,
      },
    });
    vi.mocked(api.updateSettings).mockResolvedValue({
      settings: {
        allowPrivateStatusChecks: true,
        allowInsecureStatusTls: true,
        darkMode: true,
      },
      capabilities: {
        statusChecksSupported: true,
        privateStatusChecksAllowedByServer: true,
      },
    });
    const user = userEvent.setup();
    renderWithProviders(<App />);
    await chooseDashboardAction(user, "Global settings");
    let dialog = await screen.findByRole("dialog", { name: "Global settings" });
    await user.click(
      within(dialog).getByRole("switch", { name: "Switch to dark mode" }),
    );
    await user.click(
      within(dialog).getByRole("switch", {
        name: /Check private network addresses/,
      }),
    );
    await user.click(
      within(dialog).getByRole("switch", {
        name: /Allow invalid HTTPS certificates/,
      }),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );
    await waitFor(() => {
      expect(api.updateSettings).toHaveBeenCalledWith({
        allowPrivateStatusChecks: true,
        allowInsecureStatusTls: true,
        darkMode: true,
      });
    });
    expect(document.documentElement).toHaveClass("dark-mode");

    cleanup();
    setAuthenticated();
    useAppStore.setState({
      settingsCapabilities: {
        statusChecksSupported: false,
        privateStatusChecksAllowedByServer: false,
      },
    });
    renderWithProviders(<App />);
    await chooseDashboardAction(user, "Global settings");
    dialog = await screen.findByRole("dialog", { name: "Global settings" });
    expect(
      within(dialog).getByRole("switch", { name: "Switch to dark mode" }),
    ).toBeEnabled();
    expect(
      within(dialog).getByRole("switch", {
        name: /Check private network addresses/,
      }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole("switch", {
        name: /Allow invalid HTTPS certificates/,
      }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole("button", { name: "Save changes" }),
    ).toBeEnabled();
    expect(
      within(dialog).getByText(/browser-only demo has no backend checker/i),
    ).toBeVisible();
  });

  it("previews the current theme icon and restores the saved theme on cancel", async () => {
    const user = userEvent.setup();
    renderWithProviders(<App />);

    await chooseDashboardAction(user, "Global settings");
    const dialog = await screen.findByRole("dialog", {
      name: "Global settings",
    });
    expect(
      dialog.querySelector('[data-theme-mode="light"] svg'),
    ).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole("switch", { name: "Switch to dark mode" }),
    );
    expect(document.documentElement).toHaveClass("dark-mode");
    expect(
      within(dialog).getByRole("switch", { name: "Switch to light mode" }),
    ).toBeChecked();
    expect(
      dialog.querySelector('[data-theme-mode="dark"] svg'),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(
      screen.queryByRole("dialog", { name: "Global settings" }),
    ).not.toBeInTheDocument();
    expect(document.documentElement).not.toHaveClass("dark-mode");
    expect(api.updateSettings).not.toHaveBeenCalled();
  });

  it("applies the authenticated account theme and resets anonymous screens to light", async () => {
    useAppStore.setState({
      settings: {
        allowPrivateStatusChecks: false,
        allowInsecureStatusTls: false,
        darkMode: true,
      },
    });
    renderWithProviders(<App />);

    await waitFor(() => {
      expect(document.documentElement).toHaveClass("dark-mode");
    });
    useAppStore.setState({ authStatus: "anonymous" });
    await waitFor(() => {
      expect(document.documentElement).not.toHaveClass("dark-mode");
    });
  });

  it("keeps a failed theme preview available for retry and restores it on dismissal", async () => {
    vi.mocked(api.updateSettings).mockRejectedValue(new Error("offline"));
    const user = userEvent.setup();
    renderWithProviders(<App />);

    await chooseDashboardAction(user, "Global settings");
    const dialog = await screen.findByRole("dialog", {
      name: "Global settings",
    });
    await user.click(
      within(dialog).getByRole("switch", { name: "Switch to dark mode" }),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "The settings could not be saved",
    );
    expect(document.documentElement).toHaveClass("dark-mode");
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Global settings" }),
      ).not.toBeInTheDocument();
    });
    expect(document.documentElement).not.toHaveClass("dark-mode");
  });

  it("shows the dashboard footer links with icons and safe external navigation", async () => {
    renderWithProviders(<App />);

    const footer = screen.getByRole("contentinfo");
    const github = within(footer).getByRole("link", {
      name: "Open Startora on GitHub",
    });
    const dockerHub = within(footer).getByRole("link", {
      name: "Open Startora on Docker Hub",
    });
    expect(github).toHaveAttribute("href", "https://github.com/xinyo/startora");
    expect(dockerHub).toHaveAttribute(
      "href",
      "https://hub.docker.com/r/xinyo/startora",
    );
    for (const link of [github, dockerHub]) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
      expect(link.querySelector("svg")).toBeInTheDocument();
    }
    expect(within(github).getByText("GitHub")).toBeVisible();
    expect(within(dockerHub).getByText("Docker Hub")).toBeVisible();

    cleanup();
    useAppStore.setState({ authStatus: "anonymous", initialized: true });
    renderWithProviders(<AppRouter />);
    expect(screen.queryByRole("contentinfo")).not.toBeInTheDocument();
  });

  it("groups dashboard actions in an icon menu", async () => {
    const user = userEvent.setup();
    renderWithProviders(<App />);

    const addAppButton = screen.getByRole("button", { name: "Add app" });
    expect(addAppButton.querySelector("svg")).toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: "Manage categories" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Dashboard actions" }));

    const editModeItem = await screen.findByRole("menuitem", {
      name: "Enter edit mode",
    });
    const manageCategoriesItem = screen.getByRole("menuitem", {
      name: "Manage categories",
    });
    const globalSettingsItem = screen.getByRole("menuitem", {
      name: "Global settings",
    });
    const logoutItem = screen.getByRole("menuitem", { name: "Log out" });
    expect(editModeItem.querySelector("svg")).toBeInTheDocument();
    expect(manageCategoriesItem.querySelector("svg")).toBeInTheDocument();
    expect(globalSettingsItem.querySelector("svg")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    expect(logoutItem.querySelector("svg")).toBeInTheDocument();
    expect(logoutItem.previousElementSibling).toHaveAttribute(
      "role",
      "separator",
    );
    await user.click(manageCategoriesItem);
    expect(
      await screen.findByRole("dialog", { name: "Manage categories" }),
    ).toBeVisible();
  });

  it("toggles edit mode and reorders draggable cards", async () => {
    const secondApp: AppItem = {
      ...firstApp,
      id: 2,
      name: "Second app",
      url: "https://second.example.com/",
      sortId: 1,
    };
    setAuthenticated([firstApp, secondApp]);
    vi.mocked(api.reorderApp).mockResolvedValue([
      { ...secondApp, sortId: 0 },
      { ...firstApp, sortId: 1 },
    ]);
    const user = userEvent.setup();
    renderWithProviders(<App />);

    await chooseDashboardAction(user, "Enter edit mode");
    expect(
      screen.queryByRole("button", { name: "Menu for Missing icon app" }),
    ).not.toBeInTheDocument();
    const firstCard = screen.getByRole("article", {
      name: "Drag Missing icon app",
    });
    expect(firstCard).toHaveAttribute("draggable", "true");
    expect(
      firstCard.querySelector(".app-card-drag-handle"),
    ).not.toHaveAttribute("draggable");
    const firstLink = screen.getByRole("link", {
      name: "Open Missing icon app",
    });
    expect(firstLink).toHaveAttribute("aria-disabled", "true");
    expect(firstLink).toHaveAttribute("tabindex", "-1");
    expect(fireEvent.click(firstLink)).toBe(false);

    const secondCard = screen.getByRole("article", {
      name: "Drag Second app",
    });
    vi.spyOn(secondCard, "getBoundingClientRect").mockReturnValue({
      left: 0,
      right: 100,
      top: 0,
      bottom: 60,
      width: 100,
      height: 60,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const dataTransfer = {
      effectAllowed: "none",
      dropEffect: "none",
      setData: vi.fn(),
      getData: vi.fn(),
    } as unknown as DataTransfer;

    fireEvent.dragStart(firstCard, { dataTransfer });
    fireEvent.dragOver(secondCard, { dataTransfer, clientX: 90, clientY: 30 });
    const uncategorizedSection = secondCard.closest("section") as HTMLElement;
    expect(uncategorizedSection).toHaveClass("category-section--drop-target");
    expect(secondCard).toHaveClass("app-card--drop-after");
    fireEvent.drop(uncategorizedSection, { dataTransfer });

    await waitFor(() => {
      expect(api.reorderApp).toHaveBeenCalledWith({
        appId: 1,
        categoryId: null,
        position: 1,
      });
    });
    await waitFor(() => {
      expect(
        [...uncategorizedSection.querySelectorAll("[data-app-id]")].map(
          (element) => Number((element as HTMLElement).dataset.appId),
        ),
      ).toEqual([2, 1]);
    });

    await chooseDashboardAction(user, "Finish editing");
    expect(
      screen.getByRole("button", { name: "Menu for Missing icon app" }),
    ).toBeVisible();
  });

  it("supports empty category targets and rolls back failed persistence", async () => {
    setAuthenticated([firstApp]);
    useAppStore.setState({
      categoriesById: {
        4: {
          id: 4,
          name: "Design",
          position: 0,
          createdAt: "2026-07-23T00:00:00Z",
          updatedAt: "2026-07-23T00:00:00Z",
        },
      },
      categoryIds: [4],
    });
    vi.mocked(api.reorderApp).mockRejectedValue(new Error("offline"));
    const user = userEvent.setup();
    renderWithProviders(<App />);
    await chooseDashboardAction(user, "Enter edit mode");

    const uncategorizedSection = screen
      .getByLabelText("Uncategorized")
      .closest("section") as HTMLElement;
    const designSection = screen
      .getByRole("heading", { name: "Design" })
      .closest("section") as HTMLElement;
    const card = screen.getByRole("article", {
      name: "Drag Missing icon app",
    });
    const dataTransfer = {
      effectAllowed: "none",
      dropEffect: "none",
      setData: vi.fn(),
      getData: vi.fn(),
    } as unknown as DataTransfer;

    fireEvent.dragStart(card, { dataTransfer });
    fireEvent.dragOver(designSection, { dataTransfer });
    expect(designSection).toHaveClass("category-section--drop-target");
    fireEvent.drop(designSection, { dataTransfer });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Your previous order was restored",
    );
    expect(api.reorderApp).toHaveBeenCalledWith({
      appId: 1,
      categoryId: 4,
      position: 0,
    });
    expect(
      uncategorizedSection.querySelector('[data-app-id="1"]'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Dashboard actions" }),
    ).toBeVisible();
  });

  it("reorders categories from their title handles and keeps Uncategorized first", async () => {
    setAuthenticated([firstApp], dashboardCategories);
    vi.mocked(api.reorderCategories).mockResolvedValue();
    const user = userEvent.setup();
    renderWithProviders(<App />);

    const workHeading = screen.getByRole("heading", { name: "Work" });
    expect(workHeading).toHaveAttribute("draggable", "false");
    expect(
      workHeading.querySelector(".category-section-heading-icon"),
    ).not.toBeInTheDocument();

    await chooseDashboardAction(user, "Enter edit mode");

    const uncategorizedSection = screen.getByLabelText("Uncategorized");
    expect(
      uncategorizedSection.querySelector("[data-category-drag-handle]"),
    ).not.toBeInTheDocument();

    const draggableWorkHeading = screen.getByRole("heading", { name: "Work" });
    const workSection = draggableWorkHeading.closest("section") as HTMLElement;
    expect(draggableWorkHeading).toHaveAttribute("draggable", "true");
    expect(draggableWorkHeading).toHaveAccessibleDescription(
      "Drag Work category",
    );
    expect(
      draggableWorkHeading.querySelector(".category-section-heading-icon"),
    ).toBeInTheDocument();
    expect(workSection).not.toHaveAttribute("draggable");

    const mediaHeading = screen.getByRole("heading", { name: "Media" });
    const mediaSection = mediaHeading.closest("section") as HTMLElement;
    vi.spyOn(mediaSection, "getBoundingClientRect").mockReturnValue({
      left: 0,
      right: 500,
      top: 0,
      bottom: 100,
      width: 500,
      height: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const dataTransfer = {
      effectAllowed: "none",
      dropEffect: "none",
      setData: vi.fn(),
      getData: vi.fn(),
    } as unknown as DataTransfer;

    fireEvent.dragStart(draggableWorkHeading, { dataTransfer });
    fireEvent.dragOver(mediaSection, { dataTransfer, clientY: 80 });
    expect(mediaSection).toHaveClass("category-section--category-drop-after");
    fireEvent.drop(mediaSection, { dataTransfer });

    await waitFor(() => {
      expect(api.reorderCategories).toHaveBeenCalledWith([5, 4, 6]);
    });
    expect(useAppStore.getState().categoriesById[5].position).toBe(0);
    expect(useAppStore.getState().categoriesById[4].position).toBe(1);
    expect(useAppStore.getState().categoriesById[6].position).toBe(2);
    expect(
      [...document.querySelectorAll("main > section[data-category-id]")].map(
        (section) => section.getAttribute("data-category-id"),
      ),
    ).toEqual(["uncategorized", "5", "4", "6"]);
  });

  it("restores category order and positions when a dropped order cannot save", async () => {
    setAuthenticated([firstApp], dashboardCategories.slice(0, 2));
    vi.mocked(api.reorderCategories).mockRejectedValue(new Error("offline"));
    const user = userEvent.setup();
    renderWithProviders(<App />);
    await chooseDashboardAction(user, "Enter edit mode");

    const mediaHeading = screen.getByRole("heading", { name: "Media" });
    const categoryRect = {
      left: 0,
      right: 500,
      top: 0,
      bottom: 100,
      width: 500,
      height: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    };
    const dataTransfer = {
      effectAllowed: "none",
      dropEffect: "none",
      setData: vi.fn(),
      getData: vi.fn(),
    } as unknown as DataTransfer;

    fireEvent.dragStart(mediaHeading, { dataTransfer });
    const activeWorkSection = screen
      .getByRole("heading", { name: "Work" })
      .closest("section") as HTMLElement;
    vi.spyOn(activeWorkSection, "getBoundingClientRect").mockReturnValue(
      categoryRect,
    );
    const dragOverEvent = new Event("dragover", {
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperties(dragOverEvent, {
      clientY: { value: 20 },
      dataTransfer: { value: dataTransfer },
    });
    fireEvent(activeWorkSection, dragOverEvent);
    expect(activeWorkSection).toHaveClass(
      "category-section--category-drop-before",
    );
    fireEvent.drop(activeWorkSection, { dataTransfer });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Your previous order was restored",
    );
    expect(api.reorderCategories).toHaveBeenCalledWith([5, 4]);
    expect(useAppStore.getState().categoryIds).toEqual([4, 5]);
    expect(useAppStore.getState().categoriesById[4].position).toBe(0);
    expect(useAppStore.getState().categoriesById[5].position).toBe(1);
    expect(
      [...document.querySelectorAll("main > section[data-category-id]")].map(
        (section) => section.getAttribute("data-category-id"),
      ),
    ).toEqual(["uncategorized", "4", "5"]);
  });

  it("creates, edits, and deletes an app through accessible dialogs", async () => {
    const user = userEvent.setup();
    renderWithProviders(<App />);
    const created: AppItem = {
      ...firstApp,
      id: 2,
      name: "Figma",
      icon: "figma.svg",
      url: "https://figma.com/",
    };
    vi.mocked(api.createApp).mockResolvedValue(created);

    await user.click(screen.getAllByRole("button", { name: "Add app" })[0]);
    let dialog = await screen.findByRole("dialog", { name: "Add an app" });
    await user.type(within(dialog).getByLabelText("App name"), "Figma");
    expect(within(dialog).getByLabelText("Search icons")).toHaveValue("Figma");
    await user.click(
      within(dialog).getByRole("radio", {
        name: "figma",
      }),
    );
    await user.type(
      within(dialog).getByLabelText("Web address"),
      "https://figma.com",
    );
    await user.click(within(dialog).getByRole("button", { name: "Add app" }));
    expect(await screen.findByText("Figma")).toBeVisible();
    expect(api.createApp).toHaveBeenCalledWith({
      name: "Figma",
      icon: "figma.svg",
      url: "https://figma.com",
    });

    const figmaLink = screen.getByRole("link", { name: "Open Figma" });
    await waitFor(() => {
      expect(figmaLink.querySelector("img")).not.toBeNull();
    });
    const createdIcon = figmaLink.querySelector("img");
    expect(createdIcon).toHaveAttribute("loading", "lazy");
    fireEvent.error(createdIcon as HTMLImageElement);
    expect(createdIcon).toHaveAttribute("src", getIconUrl(DEFAULT_ICON_NAME));

    const updated = {
      ...created,
      name: "Figma Design",
      icon: "github-icon.svg",
    };
    vi.mocked(api.updateApp).mockResolvedValue(updated);
    await user.click(screen.getByRole("button", { name: "Menu for Figma" }));
    await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
    dialog = await screen.findByRole("dialog", { name: "Edit app" });
    const nameInput = within(dialog).getByLabelText("App name");
    const iconSearch = within(dialog).getByLabelText("Search icons");
    expect(iconSearch).toHaveValue("Figma");
    await user.clear(iconSearch);
    await user.type(iconSearch, "github icon");
    await user.clear(nameInput);
    await user.type(nameInput, "Figma Design");
    expect(iconSearch).toHaveValue("github icon");
    await user.click(
      within(dialog).getByRole("radio", {
        name: "github icon",
      }),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );
    expect(await screen.findByText("Figma Design")).toBeVisible();
    expect(api.updateApp).toHaveBeenCalledWith(2, {
      name: "Figma Design",
      icon: "github-icon.svg",
      url: "https://figma.com/",
    });

    vi.mocked(api.deleteApp).mockResolvedValue();
    await user.click(
      screen.getByRole("button", { name: "Menu for Figma Design" }),
    );
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    dialog = await screen.findByRole("dialog", {
      name: "Delete Figma Design?",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Delete app" }),
    );
    await waitFor(() => {
      expect(screen.queryByText("Figma Design")).not.toBeInTheDocument();
    });
  }, 10_000);

  it("creates an app with a custom icon URL and falls back when it fails", async () => {
    const user = userEvent.setup();
    const customIconUrl = "https://cdn.example.com/icons/custom.svg";
    const created: AppItem = {
      ...firstApp,
      id: 3,
      name: "Custom",
      icon: customIconUrl,
      url: "https://custom.example.com/",
    };
    vi.mocked(api.createApp).mockResolvedValue(created);
    renderWithProviders(<App />);

    await user.click(screen.getAllByRole("button", { name: "Add app" })[0]);
    const dialog = await screen.findByRole("dialog", { name: "Add an app" });
    await user.type(within(dialog).getByLabelText("App name"), "Custom");
    await user.click(
      within(dialog).getByRole("button", { name: "Use custom icon URL" }),
    );
    await user.type(
      within(dialog).getByLabelText("Custom icon URL"),
      customIconUrl,
    );
    await user.type(
      within(dialog).getByLabelText("Web address"),
      "https://custom.example.com",
    );
    await user.click(within(dialog).getByRole("button", { name: "Add app" }));

    expect(api.createApp).toHaveBeenCalledWith({
      name: "Custom",
      icon: customIconUrl,
      url: "https://custom.example.com",
    });
    const link = await screen.findByRole("link", { name: "Open Custom" });
    const image = await waitFor(() => {
      const icon = link.querySelector("img");
      expect(icon).toHaveAttribute("src", customIconUrl);
      return icon;
    });
    expect(image).toHaveAttribute("referrerpolicy", "no-referrer");
    fireEvent.error(image as HTMLImageElement);
    expect(image).toHaveAttribute("src", getIconUrl(DEFAULT_ICON_NAME));

    await user.click(screen.getByRole("button", { name: "Menu for Custom" }));
    await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
    const editDialog = await screen.findByRole("dialog", { name: "Edit app" });
    expect(within(editDialog).getByLabelText("Custom icon URL")).toHaveValue(
      customIconUrl,
    );
    expect(
      within(editDialog).getByRole("button", { name: "Use built-in icons" }),
    ).toBeVisible();
  }, 10_000);

  it("redirects protected pages and auto-enters the dashboard after registration", async () => {
    useAppStore.setState({
      authStatus: "anonymous",
      user: null,
      appsById: {},
      appIds: [],
      errorCode: null,
    });
    const user = userEvent.setup();
    vi.mocked(api.register).mockResolvedValue({ id: 3, username: "New.User" });
    vi.mocked(api.listApps).mockResolvedValue([]);
    vi.mocked(api.listCategories).mockResolvedValue([]);

    render(
      <I18nextProvider i18n={i18n}>
        <ThemeProvider>
          <AccountThemeSync />
          <MemoryRouter initialEntries={["/"]}>
            <AppRouter />
          </MemoryRouter>
        </ThemeProvider>
      </I18nextProvider>,
    );

    expect(
      await screen.findByRole("heading", {
        name: "Your apps, one clean start.",
      }),
    ).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "Create account" }));
    await user.type(screen.getByLabelText("Username"), "New.User");
    const passwordInput = screen.getByLabelText("Password");
    expect(passwordInput).toHaveAttribute(
      "minlength",
      String(PASSWORD_LENGTH.min),
    );
    expect(passwordInput).toHaveAttribute(
      "maxlength",
      String(PASSWORD_LENGTH.max),
    );
    expect(passwordInput).toHaveAttribute(
      "placeholder",
      `At least ${PASSWORD_LENGTH.min} characters`,
    );
    await user.type(passwordInput, "password-one");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(
      await screen.findByRole("heading", { name: "Welcome, New.User" }),
    ).toBeVisible();
  });

  it("clears the session and returns to welcome on logout", async () => {
    const user = userEvent.setup();
    vi.mocked(api.logout).mockResolvedValue();

    render(
      <I18nextProvider i18n={i18n}>
        <ThemeProvider>
          <AccountThemeSync />
          <MemoryRouter initialEntries={["/"]}>
            <AppRouter />
          </MemoryRouter>
        </ThemeProvider>
      </I18nextProvider>,
    );
    await chooseDashboardAction(user, "Log out");

    expect(
      await screen.findByRole("heading", {
        name: "Your apps, one clean start.",
      }),
    ).toBeVisible();
    expect(useAppStore.getState().user).toBeNull();
  });
});
