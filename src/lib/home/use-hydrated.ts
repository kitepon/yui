import { useEffect, useState } from "react";
import { setHydrationOwner, useHome } from "./store";

let rehydrateStarted = false;

/** Loads the browser cache once the signed-in principal is known; only that principal's cache is accepted (SEC-241). */
export function rehydrateHomeFor(ownerId: string | null) {
  if (typeof window === "undefined" || rehydrateStarted) return;
  rehydrateStarted = true;
  setHydrationOwner(ownerId);
  void useHome.persist.rehydrate();
}

export function useHomeHydrated() {
  const [ready, setReady] = useState(() =>
    typeof window === "undefined" ? false : useHome.persist.hasHydrated(),
  );

  useEffect(() => {
    if (useHome.persist.hasHydrated()) {
      setReady(true);
      return;
    }
    return useHome.persist.onFinishHydration(() => setReady(true));
  }, []);

  return ready;
}
