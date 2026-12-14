import { AppError } from "../errors.js";

/** What the sign-in service hands back after a successful login or refresh. */
export interface GoTrueSession {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  expiresAt: number;
  userId: string;
  email: string | null;
}

/**
 * The few things the API needs from the sign-in service, behind an interface so the provider's own types never reach
 * the domain (handoff section 4.1). Methods that can fail in an expected way return a named outcome instead of throwing;
 * anything unexpected (the service down, a bad response) throws AppError("unavailable").
 */
export interface GoTrue {
  passwordLogin(email: string, password: string): Promise<GoTrueSession | "invalid_credentials">;
  refresh(refreshToken: string): Promise<GoTrueSession | "invalid">;
  logout(accessToken: string): Promise<void>;
  /** Sends the reset email. Never reveals whether the address has an account. */
  recover(email: string, redirectTo: string): Promise<void>;
  updatePassword(accessToken: string, newPassword: string): Promise<"ok" | "invalid_token" | "weak_password">;
  /** Privileged: creates a confirmed account for an invited address. Only invitation acceptance may call this. */
  adminCreateUser(email: string, password: string): Promise<{ userId: string } | "exists">;
  /** Privileged: removes an account, used to roll back a half-finished acceptance. */
  adminDeleteUser(userId: string): Promise<void>;
}

export interface GoTrueOptions {
  /** Base URL of the project, for example http://127.0.0.1:54321 */
  baseUrl: string;
  publishableKey: string;
  secretKey: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

interface TokenBody {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  expires_at?: unknown;
  user?: { id?: unknown; email?: unknown };
}

const unavailable = () => new AppError("unavailable", "Sign-in is temporarily unavailable. Try again in a moment.");

export function createGoTrue(options: GoTrueOptions): GoTrue {
  const base = `${options.baseUrl.replace(/\/+$/, "")}/auth/v1`;
  const doFetch = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 8_000;

  async function call(path: string, init: { method: string; key: string; bearer?: string; body?: unknown }): Promise<{ status: number; json: unknown }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await doFetch(`${base}${path}`, {
        method: init.method,
        headers: {
          apikey: init.key,
          authorization: `Bearer ${init.bearer ?? init.key}`,
          ...(init.body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        signal: controller.signal,
      });
      let json: unknown = null;
      const text = await response.text();
      if (text.length > 0) {
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
      }
      return { status: response.status, json };
    } catch {
      throw unavailable();
    } finally {
      clearTimeout(timer);
    }
  }

  function toSession(json: unknown): GoTrueSession {
    const body = (json ?? {}) as TokenBody;
    const userId = body.user?.id;
    if (
      typeof body.access_token !== "string" ||
      typeof body.refresh_token !== "string" ||
      typeof body.expires_in !== "number" ||
      typeof body.expires_at !== "number" ||
      typeof userId !== "string"
    ) {
      throw unavailable();
    }
    return {
      accessToken: body.access_token,
      refreshToken: body.refresh_token,
      expiresIn: body.expires_in,
      expiresAt: body.expires_at,
      userId,
      email: typeof body.user?.email === "string" ? body.user.email : null,
    };
  }

  const errorCode = (json: unknown): string => {
    const code = (json as { error_code?: unknown } | null)?.error_code;
    return typeof code === "string" ? code : "";
  };

  return {
    async passwordLogin(email, password) {
      const { status, json } = await call("/token?grant_type=password", { method: "POST", key: options.publishableKey, body: { email, password } });
      if (status === 200) return toSession(json);
      if (status === 400 || status === 401 || status === 422) return "invalid_credentials";
      throw unavailable();
    },

    async refresh(refreshToken) {
      const { status, json } = await call("/token?grant_type=refresh_token", { method: "POST", key: options.publishableKey, body: { refresh_token: refreshToken } });
      if (status === 200) return toSession(json);
      if (status === 400 || status === 401 || status === 403 || status === 422) return "invalid";
      throw unavailable();
    },

    async logout(accessToken) {
      const { status } = await call("/logout?scope=local", { method: "POST", key: options.publishableKey, bearer: accessToken });
      // A token that is already invalid is as good as logged out.
      if (status >= 500) throw unavailable();
    },

    async recover(email, redirectTo) {
      const { status } = await call(`/recover?redirect_to=${encodeURIComponent(redirectTo)}`, { method: "POST", key: options.publishableKey, body: { email } });
      // Rate limits and unknown addresses must look the same to the caller; only a service outage is surfaced.
      if (status >= 500) throw unavailable();
    },

    async updatePassword(accessToken, newPassword) {
      const { status, json } = await call("/user", { method: "PUT", key: options.publishableKey, bearer: accessToken, body: { password: newPassword } });
      if (status === 200) return "ok";
      if (status === 401 || status === 403) return "invalid_token";
      if (status === 422 && errorCode(json) === "weak_password") return "weak_password";
      if (status === 422) return "weak_password";
      throw unavailable();
    },

    async adminCreateUser(email, password) {
      const { status, json } = await call("/admin/users", { method: "POST", key: options.secretKey, body: { email, password, email_confirm: true } });
      if (status === 200 || status === 201) {
        const id = (json as { id?: unknown } | null)?.id;
        if (typeof id !== "string") throw unavailable();
        return { userId: id };
      }
      if (status === 422 && (errorCode(json) === "email_exists" || errorCode(json) === "user_already_exists")) return "exists";
      throw unavailable();
    },

    async adminDeleteUser(userId) {
      const { status } = await call(`/admin/users/${encodeURIComponent(userId)}`, { method: "DELETE", key: options.secretKey });
      if (status >= 500) throw unavailable();
    },
  };
}
