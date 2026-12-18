import { createAuthClient } from "better-auth/react";
import { phoneStorage } from "../home/phone-storage";
import { HOSTED_WEB_ENABLED, hostedBrowserSignOut } from "../hosted/browser-child";

export const authEnabled = import.meta.env.VITE_AUTH_ENABLED !== "false";

export const authClient = createAuthClient({
  baseURL: typeof window !== "undefined" ? window.location.origin : "http://localhost:8080",
});

/** Self-hosted Google OAuth sign-in. */
export async function signInWithGoogle(callbackURL = "/"): Promise<void> {
  const { data, error } = await authClient.signIn.social({
    provider: "google",
    callbackURL,
    errorCallbackURL: "/login",
    disableRedirect: true,
  });
  if (error) throw new Error(error.message ?? "Google で入れない");
  if (data?.url) window.location.assign(data.url);
}

/** Sign out of THIS app's local session, clear local home state, then redirect. */
export async function signOut(redirectTo = "/"): Promise<void> {
  try {
    if (HOSTED_WEB_ENABLED) {
      await hostedBrowserSignOut();
    } else {
      await authClient.signOut();
    }
  } finally {
    await phoneStorage.removeItem("yui-home").catch(() => undefined);
    try {
      await new Promise<void>((resolve) => {
        const req = window.indexedDB?.deleteDatabase("yui-phone");
        if (!req) return resolve();
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
      });
    } catch {
      // IndexedDB unavailable
    }
  }
  window.location.href = redirectTo;
}
