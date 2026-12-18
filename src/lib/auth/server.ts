/**
 * Better Auth for self-hosted Yui (SQLite) and legacy `/api/claim` proof verification only.
 * Hosted production (`YUI_HOSTED=1`) uses `@kitepon/login-billing` device keys and blocks `/api/auth/*`.
 */
import { betterAuth } from "better-auth";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { getCookie } from "@tanstack/react-start/server";
import { randomBytes } from "node:crypto";
import { emailAndPasswordEnabled } from "./email-password";
import { googleAuthConfigured } from "./google";
import { OAUTH_TOKEN_DISABLED_PATHS, oauthTokenPolicy } from "./oauth-token-policy";
import { hostedEnabled } from "../server/hosted/config";
import { deleteAccountData } from "../server/hosted/entry-events";
import { getSqlite } from "../server/sqlite";
import { nodeSqliteDialect } from "../server/sqlite-dialect";

void getSqlite();

const globalAuthRef = globalThis as typeof globalThis & {
  __yuiDevAuthSecret__?: string;
};
function devAuthSecret(): string {
  globalAuthRef.__yuiDevAuthSecret__ ??= randomBytes(32).toString("hex");
  return globalAuthRef.__yuiDevAuthSecret__;
}

const env = (key: string): string | undefined => {
  const value = process.env[key]?.trim();
  return value ? value : undefined;
};

const authDisabled = env("VITE_AUTH_ENABLED") === "false";
const googleClientId = env("GOOGLE_CLIENT_ID");
const googleClientSecret = env("GOOGLE_CLIENT_SECRET");
const googleOn = googleAuthConfigured();
const appleBundleId = env("APPLE_APP_ID") ?? "dev.kitepon.yuihome";
const appleOn = !authDisabled && Boolean(env("APPLE_APP_ID") || env("APPLE_SIGNIN_TEAM_ID"));

export const authConfigured = !authDisabled && (emailAndPasswordEnabled || googleOn);

const explicitBaseURL = env("BETTER_AUTH_URL");
const localDevOrigins = [
  "http://localhost:8080",
  "http://127.0.0.1:8080",
  "http://[::1]:8080",
];
const baseURL = explicitBaseURL ?? "http://localhost:8080";
const trustedOrigins = explicitBaseURL
  ? [new URL(explicitBaseURL).origin, ...localDevOrigins]
  : localDevOrigins;

export const SESSION_TOKEN_COOKIE = "__Host-grok-auth.session_token";

const database = { dialect: nodeSqliteDialect(getSqlite), type: "sqlite" as const };

export const auth = betterAuth({
  baseURL,
  secret: env("BETTER_AUTH_SECRET") ?? devAuthSecret(),
  database,
  trustedOrigins,
  disabledPaths: OAUTH_TOKEN_DISABLED_PATHS,

  account: {
    encryptOAuthTokens: true,
    accountLinking: {
      enabled: true,
      trustedProviders: [
        ...(googleOn ? (["google"] as const) : []),
        ...(appleOn ? (["apple"] as const) : []),
      ],
      requireLocalEmailVerified: true,
    },
  },

  ...(googleOn || appleOn
    ? {
        socialProviders: {
          ...(googleOn
            ? {
                google: {
                  clientId: googleClientId as string,
                  clientSecret: googleClientSecret as string,
                  prompt: "select_account" as const,
                },
              }
            : {}),
          ...(appleOn
            ? {
                apple: {
                  clientId: appleBundleId,
                  appBundleIdentifier: appleBundleId,
                  mapProfileToUser: async (profile: { sub: string; email?: string }) => {
                    if (profile.email) return {};
                    const row = getSqlite()
                      .prepare(
                        `SELECT u.email FROM account a JOIN "user" u ON u.id = a.userId
                         WHERE a.providerId = 'apple' AND a.accountId = ?`,
                      )
                      .get(profile.sub) as { email: string } | undefined;
                    return row ? { email: row.email } : {};
                  },
                },
              }
            : {}),
        },
      }
    : {}),

  session: { cookieCache: { enabled: true, maxAge: 300 } },

  databaseHooks: {
    session: {
      create: {
        before: async (session) => ({ data: { ...session, ipAddress: null, userAgent: null } }),
      },
    },
  },

  user: {
    deleteUser: {
      enabled: true,
      beforeDelete: async (user) => {
        deleteAccountData(getSqlite(), user.id);
      },
      afterDelete: async () => {
        const { backupConfigured, pushBackup } = await import("../server/home-backup.ts");
        if (backupConfigured()) {
          void pushBackup().catch((error) => console.error("[yui] アカウント削除後のバックアップに失敗", error));
        }
      },
    },
  },

  ...(emailAndPasswordEnabled
    ? { emailAndPassword: { enabled: true, disableSignUp: hostedEnabled() } }
    : {}),

  advanced: {
    useSecureCookies: false,
    defaultCookieAttributes: { secure: true, sameSite: "lax", path: "/" },
    cookies: {
      session_token: { name: SESSION_TOKEN_COOKIE },
      session_data: { name: "__Host-grok-auth.session_data" },
      account_data: { name: "__Host-grok-auth.account_data" },
      dont_remember: { name: "__Host-grok-auth.dont_remember" },
    },
  },

  plugins: [
    oauthTokenPolicy(),
    tanstackStartCookies(),
  ],
});

export function readSessionToken(): string | null {
  return getCookie(SESSION_TOKEN_COOKIE) ?? null;
}
