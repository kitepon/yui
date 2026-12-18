import { useEffect } from "react";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { pullHome, pushHome, setControlPin } from "@/lib/home/control-client";
import { startHomeSync } from "@/lib/home/home-sync";
import { snapshotFromState, useHome } from "@/lib/home/store";
import { rehydrateHomeFor, useHomeHydrated } from "@/lib/home/use-hydrated";
import { HOME_REFRESH_SECONDS } from "@/lib/home/control-tick";

export function PersistHydrator() {
  const ready = useHomeHydrated();
  const { user, isPending } = useCurrentUserState();
  const activeOwnerId = user?.id ?? null;

  // The cache is read only after the principal is confirmed, so another owner's cache is never shown (SEC-241).
  useEffect(() => {
    if (!isPending) rehydrateHomeFor(activeOwnerId);
  }, [isPending, activeOwnerId]);

  useEffect(() => {
    if (!ready || isPending) return;
    // Clear browser cache if it belongs to a different principal, including after sign-out (SEC-241).
    const cachedOwner = useHome.getState().ownerId;
    if (cachedOwner !== null && cachedOwner !== activeOwnerId) {
      useHome.getState().clearOwnerCache();
    }
    return startHomeSync({
      pull: pullHome,
      push: pushHome,
      local: () => snapshotFromState(useHome.getState()),
      apply: (snap, host, ownerId) => useHome.getState().applySnapshot(snap, host, ownerId),
      currentOwnerId: () => activeOwnerId,
      localOwnerId: () => useHome.getState().ownerId,
      clearCache: () => useHome.getState().clearOwnerCache(),
      subscribe: (listener) => useHome.subscribe(listener),
      setPin: setControlPin,
      host: () => window.location.host,
      refreshMs: HOME_REFRESH_SECONDS * 1000,
    });
  }, [ready, isPending, activeOwnerId]);

  return null;
}
