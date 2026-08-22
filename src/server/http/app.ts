import { existsSync } from "node:fs";
import { resolve } from "node:path";
import express from "express";
import type {
  ErrorRequestHandler,
  Express,
  NextFunction,
  Request,
  RequestHandler,
  Response,
} from "express";
import type { AppCatalogModule } from "../apps/module.js";
import type { AuthenticatedSession, AuthModule } from "../auth/module.js";
import type { CategoriesModule } from "../categories/module.js";
import type { TrustProxySetting } from "../config.js";
import { AppError, notFoundError } from "../errors.js";
import type { UserSettingsModule } from "../settings/module.js";
import type { AppStatusModule } from "../status/module.js";
import {
  clearSessionCookie,
  readSessionToken,
  setSessionCookie,
} from "./cookies.js";

export interface HttpAppOptions {
  auth: AuthModule;
  apps: AppCatalogModule;
  categories: CategoriesModule;
  settings: UserSettingsModule;
  statuses: AppStatusModule;
  appOrigin?: string;
  secureCookies?: boolean;
  trustProxy?: TrustProxySetting;
  clientDirectory?: string;
}

type AsyncHandler = (
  request: Request,
  response: Response,
  next: NextFunction,
) => Promise<void>;

type IdRouteParams = {
  id: string;
};

type CategoryRouteParams = {
  categoryId: string;
};

function asyncHandler(handler: AsyncHandler): RequestHandler {
  return (request, response, next) => {
    void handler(request, response, next).catch(next);
  };
}

function sessionFrom(response: Response): AuthenticatedSession {
  return (response.locals as { auth: AuthenticatedSession }).auth;
}

function originRejectedError(): AppError {
  return new AppError(
    403,
    "ORIGIN_REJECTED",
    "The request origin is not allowed.",
  );
}

function normalizeOrigin(origin: string): string {
  return new URL(origin).origin;
}

function getRequestOrigin(request: Request): string {
  if (!request.host) {
    throw originRejectedError();
  }
  return normalizeOrigin(`${request.protocol}://${request.host}`);
}

function parseAppId(rawId: string): number {
  const appId = Number(rawId);
  if (!Number.isSafeInteger(appId) || appId <= 0) {
    throw notFoundError();
  }
  return appId;
}

function parseCategoryId(rawId: string): number {
  const categoryId = Number(rawId);
  if (!Number.isSafeInteger(categoryId) || categoryId <= 0) {
    throw notFoundError();
  }
  return categoryId;
}

export function createHttpApp(options: HttpAppOptions): Express {
  const app = express();
  const configuredAppOrigin = options.appOrigin
    ? normalizeOrigin(options.appOrigin)
    : undefined;

  if (options.trustProxy !== undefined) {
    app.set("trust proxy", options.trustProxy);
  }

  app.disable("x-powered-by");
  app.use((_request, response, next) => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-Frame-Options", "DENY");
    response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });
  app.use(express.json({ limit: "16kb" }));

  app.use("/api", (request, _response, next) => {
    if (request.method === "GET" || request.method === "HEAD") {
      next();
      return;
    }

    const originHeader = request.get("origin");
    if (!originHeader) {
      next(originRejectedError());
      return;
    }

    try {
      const requestOrigin = normalizeOrigin(originHeader);
      const allowedOrigin = configuredAppOrigin ?? getRequestOrigin(request);
      if (requestOrigin !== allowedOrigin) {
        next(originRejectedError());
        return;
      }
    } catch (error) {
      next(error instanceof AppError ? error : originRejectedError());
      return;
    }

    next();
  });

  const shouldUseSecureCookies = (request: Request): boolean =>
    options.secureCookies ?? request.secure;

  const requireSession: RequestHandler = (request, response, next) => {
    try {
      const token = readSessionToken(request.headers.cookie);
      const authenticated = options.auth.authenticate(token);
      response.locals.auth = authenticated;
      if (token) {
        setSessionCookie(response, token, shouldUseSecureCookies(request));
      }
      next();
    } catch (error) {
      clearSessionCookie(response, shouldUseSecureCookies(request));
      next(error);
    }
  };

  app.post(
    "/api/auth/register",
    asyncHandler(async (request, response) => {
      const result = await options.auth.register(request.body ?? {});
      setSessionCookie(response, result.token, shouldUseSecureCookies(request));
      response.status(201).json({ user: result.user });
    }),
  );

  app.post(
    "/api/auth/login",
    asyncHandler(async (request, response) => {
      const result = await options.auth.login(request.body ?? {});
      setSessionCookie(response, result.token, shouldUseSecureCookies(request));
      response.json({ user: result.user });
    }),
  );

  app.get("/api/auth/session", requireSession, (_request, response) => {
    response.json({ user: sessionFrom(response).user });
  });

  app.post("/api/auth/logout", (request, response) => {
    options.auth.logout(readSessionToken(request.headers.cookie));
    clearSessionCookie(response, shouldUseSecureCookies(request));
    response.status(204).send();
  });

  app.get("/api/apps", requireSession, (_request, response) => {
    response.json({ apps: options.apps.list(sessionFrom(response).user.id) });
  });

  app.post("/api/apps/statuses/refresh", requireSession, (_request, response) => {
    response
      .status(202)
      .json(options.statuses.refresh(sessionFrom(response).user.id));
  });

  app.get("/api/apps/statuses", requireSession, (_request, response) => {
    response.json(options.statuses.snapshot(sessionFrom(response).user.id));
  });

  app.get("/api/settings", requireSession, (_request, response) => {
    response.json(options.settings.response(sessionFrom(response).user.id));
  });

  app.patch("/api/settings", requireSession, (request, response, next) => {
    try {
      options.settings.update(
        sessionFrom(response).user.id,
        request.body,
      );
      response.json(options.settings.response(sessionFrom(response).user.id));
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/apps", requireSession, (request, response, next) => {
    try {
      const appItem = options.apps.create(
        sessionFrom(response).user.id,
        request.body,
      );
      response.status(201).json({ app: appItem });
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/apps/reorder", requireSession, (request, response, next) => {
    try {
      const apps = options.apps.reorder(
        sessionFrom(response).user.id,
        request.body,
      );
      response.json({ apps });
    } catch (error) {
      next(error);
    }
  });

  app.put<IdRouteParams>("/api/apps/:id", requireSession, (request, response, next) => {
    try {
      const appItem = options.apps.update(
        sessionFrom(response).user.id,
        parseAppId(request.params.id),
        request.body,
      );
      response.json({ app: appItem });
    } catch (error) {
      next(error);
    }
  });

  app.delete<IdRouteParams>("/api/apps/:id", requireSession, (request, response, next) => {
    try {
      options.apps.delete(
        sessionFrom(response).user.id,
        parseAppId(request.params.id),
      );
      response.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/categories", requireSession, (_request, response) => {
    response.json({
      categories: options.categories.list(sessionFrom(response).user.id),
    });
  });

  app.post("/api/categories", requireSession, (request, response, next) => {
    try {
      const categoryItem = options.categories.create(
        sessionFrom(response).user.id,
        request.body,
      );
      response.status(201).json({ category: categoryItem });
    } catch (error) {
      next(error);
    }
  });

  app.put(
    "/api/categories/order",
    requireSession,
    (request, response, next) => {
      try {
        const body = request.body as { orderedIds?: number[] } | undefined;
        if (!body?.orderedIds || !Array.isArray(body.orderedIds)) {
          throw new AppError(
            400,
            "INVALID_REQUEST",
            "orderedIds array is required.",
          );
        }
        options.categories.reorder(
          sessionFrom(response).user.id,
          body.orderedIds,
        );
        response.status(204).send();
      } catch (error) {
        next(error);
      }
    },
  );

  app.patch<CategoryRouteParams>(
    "/api/categories/:categoryId",
    requireSession,
    (request, response, next) => {
      try {
        const categoryItem = options.categories.update(
          sessionFrom(response).user.id,
          parseCategoryId(request.params.categoryId),
          request.body,
        );
        response.json({ category: categoryItem });
      } catch (error) {
        next(error);
      }
    },
  );

  app.delete<CategoryRouteParams>(
    "/api/categories/:categoryId",
    requireSession,
    (request, response, next) => {
      try {
        options.categories.delete(
          sessionFrom(response).user.id,
          parseCategoryId(request.params.categoryId),
        );
        response.status(204).send();
      } catch (error) {
        next(error);
      }
    },
  );

  app.use("/api", (_request, _response, next) => {
    next(notFoundError());
  });

  const clientDirectory = options.clientDirectory
    ? resolve(options.clientDirectory)
    : null;
  if (clientDirectory && existsSync(resolve(clientDirectory, "index.html"))) {
    app.use(express.static(clientDirectory));
    app.use((request, response, next) => {
      if (request.method === "GET" && !request.path.startsWith("/api")) {
        response.sendFile(resolve(clientDirectory, "index.html"));
        return;
      }
      next();
    });
  }

  const errorHandler: ErrorRequestHandler = (
    error,
    _request,
    response,
    _next,
  ) => {
    if (error instanceof AppError) {
      response.status(error.status).json({
        error: {
          code: error.code,
          message: error.message,
          ...(error.fields ? { fields: error.fields } : {}),
        },
      });
      return;
    }

    if (
      error instanceof SyntaxError &&
      "status" in error &&
      error.status === 400
    ) {
      response.status(400).json({
        error: {
          code: "INVALID_JSON",
          message: "The request body is not valid JSON.",
        },
      });
      return;
    }

    console.error("Unhandled server error", error);
    response.status(500).json({
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
      },
    });
  };
  app.use(errorHandler);

  return app;
}
