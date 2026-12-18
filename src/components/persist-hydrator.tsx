import { useEffect } from "react";
import { useCurrentUser } from "@/lib/auth/use-current-user";
import { pullHome, pushHome, setControlPin } from "@/lib/home/control-client";
import { startHomeSync } from "@/lib/home/home-sync";
import { snapshotFromState, useHome } from "@/lib/home/store";
import { useHomeHydrated } from "@/lib/home/use-hydrated";
import { HOME_REFRESH_SECONDS } from "@/lib/home/control-tick";

export function PersistHydrator() {
  const ready = useHomeHydrated();
  const user = useCurrentUser();
  const activeOwnerId = user?.id ?? null;

  useEffect(() => {
    if (!ready) return;
    // Clear browser cache immediately if the hydrated snapshot belongs to a different principal (SEC-241).
    const cachedOwner = useHome.getState().ownerId;
    if (activeOwnerId && cachedOwner !== activeOwnerId) {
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
  }, [ready, activeOwnerId]);

  return null;
}
