import i18n from "i18next";
import { initReactI18next } from "react-i18next";

void i18n.use(initReactI18next).init({
  lng: "en",
  fallbackLng: "en",
  interpolation: { escapeValue: false },
  resources: {
    en: {
      translation: {
        common: {
          cancel: "Cancel",
          close: "Close",
          delete: "Delete",
          edit: "Edit",
          save: "Save changes",
          saving: "Saving…",
        },
        auth: {
          brand: "Startora",
          heading: "Your apps, one clean start.",
          intro: "Manage the tools you use every day.",
          loginTab: "Log in",
          registerTab: "Create account",
          username: "Username",
          usernamePlaceholder: "3–50 characters, case-insensitive",
          password: "Password",
          passwordPlaceholder: "At least {{min}} characters",
          login: "Log in",
          loggingIn: "Logging in…",
          register: "Create account",
          registering: "Creating account…",
          invalidCredentials: "The username or password is incorrect.",
          usernameTaken: "That username is already in use.",
          usernameInvalid:
            "Use 3–50 letters, numbers, dots, underscores, or hyphens.",
          passwordInvalid:
            "Use a password between {{min}} and {{max}} characters.",
          requestFailed:
            "We could not complete that request. Please try again.",
        },
        dashboard: {
          eyebrow: "Welcome",
          greeting: "Welcome, {{username}}",
          subtitle: "Everything you need, one click away.",
          logout: "Log out",
          addApp: "Add app",
          actionsMenu: "Dashboard actions",
          noAppsTitle: "Build your launchpad",
          noAppsBody: "Add your first app to start your personal dashboard.",
          openApp: "Open {{name}}",
          editApp: "Edit {{name}}",
          deleteApp: "Delete {{name}}",
          appCardMenu: "Menu for {{name}}",
          enterEditMode: "Enter edit mode",
          exitEditMode: "Finish editing",
          dragApp: "Drag {{name}}",
          reorderFailed:
            "The new order could not be saved. Your previous order was restored.",
          loadFailed: "Your apps could not be loaded. Refresh to try again.",
          globalSettings: "Global settings",
        },
        serviceStatus: {
          available: "Service available",
          unavailable: "Service unavailable",
          checking: "Checking service availability",
          unknown: "Service availability not checked",
          blocked: "Service not checked because private checks are disabled",
        },
        settings: {
          title: "Global settings",
          allowPrivate: "Check private network addresses",
          allowPrivateHint:
            "Allow this account to check private and loopback services from the Startora server.",
          allowPrivateDisabledHint:
            "The server administrator has not enabled private network checks.",
          allowInsecureTls: "Allow invalid HTTPS certificates",
          allowInsecureTlsHint:
            "Accept self-signed or otherwise invalid certificates while checking services.",
          demoUnavailable:
            "Status settings are disabled because the browser-only demo has no backend checker.",
          saveFailed: "The settings could not be saved. Please try again.",
        },
        appForm: {
          createTitle: "Add an app",
          editTitle: "Edit app",
          name: "App name",
          namePlaceholder: "Figma",
          icon: "Icon",
          iconSearch: "Search icons",
          iconSearchPlaceholder: "Type to search for an icon",
          iconEmptyPrompt: "Type to search for an icon.",
          iconResults: "{{count}} icons found",
          iconNoResults: "No matching icon. The default icon is selected.",
          useCustomIcon: "Use custom icon URL",
          useBuiltInIcon: "Use built-in icons",
          customIconUrl: "Custom icon URL",
          customIconUrlPlaceholder: "https://example.com/icon.svg",
          url: "Web address",
          urlPlaceholder: "https://example.com",
          create: "Add app",
          creating: "Adding…",
          nameInvalid: "Enter an app name up to 100 characters.",
          iconInvalid:
            "Choose an available icon or enter a complete HTTP or HTTPS image URL.",
          urlInvalid: "Enter a complete HTTP or HTTPS address.",
          category: "Category",
          categoryNone: "No category",
          requestFailed: "The app could not be saved. Please try again.",
        },
        deleteDialog: {
          title: "Delete {{name}}?",
          body: "This removes the app from your dashboard. This action cannot be undone.",
          confirm: "Delete app",
          deleting: "Deleting…",
          requestFailed: "The app could not be deleted. Please try again.",
        },
        categories: {
          manage: "Manage categories",
          manageTitle: "Manage categories",
          addCategory: "Add category",
          editCategory: "Edit category",
          deleteCategory: "Delete category",
          name: "Category name",
          namePlaceholder: "Design tools",
          noCategories: "No categories yet. Add one to organize your apps.",
          deleteConfirmTitle: "Delete {{name}}?",
          deleteConfirmBody:
            "Apps in this category will move to the uncategorized section. This action cannot be undone.",
          deleteConfirm: "Delete category",
          deleteDeleting: "Deleting…",
          requestFailed: "The category could not be saved. Please try again.",
          deleteFailed: "The category could not be deleted. Please try again.",
          moveUp: "Move up",
          moveDown: "Move down",
          dragCategory: "Drag {{name}} category",
          uncategorized: "Uncategorized",
          nameInvalid: "Enter a category name up to 100 characters.",
        },
        status: {
          loading: "Loading your dashboard…",
        },
      },
    },
  },
});

export default i18n;
