import type { HomeSnapshot } from "./snapshot.ts";

type ServerHome = HomeSnapshot & { host?: string };

export interface HomeSyncDeps {
  /** 304 / 変更なしのときは null を返す。 */
  pull: () => Promise<ServerHome | null>;
  push: (state: HomeSnapshot) => Promise<ServerHome>;
  /** 画面がいま持っている家。 */
  local: () => HomeSnapshot;
  apply: (snap: ServerHome, host: string, ownerId?: string | null) => void;
  /** 現在のログイン主体 ID（SEC-241: 別利用者のキャッシュを流用・押し戻ししない）。 */
  currentOwnerId?: () => string | null;
  /** ローカルキャッシュが紐づく主体 ID。 */
  localOwnerId?: () => string | null;
  /** 別主体または外部失効時にローカルキャッシュを消去する。 */
  clearCache?: () => void;
  /** 画面の家が変わるたびに呼ばれる。戻り値で解除する。 */
  subscribe: (listener: () => void) => () => void;
  setPin: (pin: string) => void;
  host: () => string;
  refreshMs: number;
}

const PUSH_DELAY_MS = 800;

// Phase-3 F6: server-originated snapshot/local updates (runCommand, runScene, serverSync)
// wrap their store writes with runWithoutPush so they do not schedule a spurious op=push.
let externalApplyingDepth = 0;
export function runWithoutPush<T>(fn: () => T): T {
  externalApplyingDepth++;
  try {
    return fn();
  } finally {
    externalApplyingDepth--;
  }
}

function hasCredential(credentials: HomeSnapshot["credentials"]) {
  return Object.values(credentials).some((v) => typeof v === "string" && v.trim());
}

/**
 * 画面とサーバーの家を合わせ続ける。戻り値で止める。
 *
 * 画面の変更は少し待ってまとめて送る。送り終えるまでは、サーバーから読んだ家で
 * 画面を上書きしない。読取の周期が待ち時間より短いので、上書きすると
 * 保存したばかりの変更が送る前に消える。
 */
export function startHomeSync(deps: HomeSyncDeps) {
  let ignore = false;
  let pushTimer: ReturnType<typeof setTimeout> | undefined;
  let pushing = false;
  let applying = false;
  let pulling = false;
  let revision = 0;
  // 画面の変更が、まだサーバーへ届いていない。
  let dirty = false;

  const pull = async () => {
    if (pulling || dirty) return;
    pulling = true;
    const startedRevision = revision;
    try {
      const snap = await deps.pull();
      if (!snap || ignore || dirty || revision !== startedRevision) return;
      if (snap.pairPin) deps.setPin(snap.pairPin);
      const local = deps.local();
      const activeOwner = deps.currentOwnerId?.() ?? null;
      const cachedOwner = deps.localOwnerId?.() ?? null;
      // An owner-tagged cache is used only for that confirmed owner; unknown (null) is not a match (SEC-241).
      const ownerMatches = cachedOwner === null || cachedOwner === activeOwner;
      if (!ownerMatches) {
        applying = true;
        deps.clearCache?.();
        deps.apply(snap, snap.host ?? deps.host(), activeOwner);
        applying = false;
        return;
      }
      const serverHasLife =
        Boolean(snap.savedAt) ||
        hasCredential(snap.credentials) ||
        snap.automations.length > 0 ||
        snap.devices.some((d) => d.source === "live");
      const localHasLife = ownerMatches && (hasCredential(local.credentials) || local.automations.length > 0);
      applying = true;
      if (serverHasLife) {
        deps.apply(snap, snap.host ?? deps.host(), activeOwner);
      } else if (localHasLife) {
        applying = false;
        const saved = await deps.push(local);
        if (ignore) return;
        applying = true;
        deps.apply(saved, deps.host(), activeOwner);
      } else {
        deps.apply(snap, snap.host ?? deps.host(), activeOwner);
      }
      applying = false;
    } catch (err) {
      applying = false;
      if (err instanceof Error && err.message === "ログインが必要です") {
        deps.clearCache?.();
      }
    } finally {
      pulling = false;
    }
  };

  const schedulePush = () => {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      pushing = true;
      const sent = revision;
      void deps
        .push(deps.local())
        .catch(() => undefined)
        .finally(() => {
          pushing = false;
          if (ignore) return;
          // 送っている間にまた変わっていたら、その分も送る。
          if (revision !== sent) schedulePush();
          else dirty = false;
        });
    }, PUSH_DELAY_MS);
  };

  const isHidden = () =>
    typeof document !== "undefined" && document.visibilityState === "hidden";

  let poll: ReturnType<typeof setInterval> | undefined;
  const startPolling = () => {
    if (poll !== undefined) return;
    poll = setInterval(() => {
      if (!isHidden()) void pull();
    }, deps.refreshMs);
  };
  const stopPolling = () => {
    if (poll === undefined) return;
    clearInterval(poll);
    poll = undefined;
  };

  // Phase-3 F5: pause 2s polling while the tab is hidden and pull immediately on return.
  const onVisibility = () => {
    if (ignore) return;
    if (isHidden()) {
      stopPolling();
    } else {
      void pull();
      startPolling();
    }
  };
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibility);
  }
  if (!isHidden()) {
    void pull();
    startPolling();
  }

  const unsub = deps.subscribe(() => {
    if (applying || externalApplyingDepth > 0) return;
    revision++;
    dirty = true;
    if (!pushing) schedulePush();
  });

  return () => {
    ignore = true;
    stopPolling();
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibility);
    }
    clearTimeout(pushTimer);
    unsub();
  };
}
