import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AutomationEditor } from "@/components/automation-editor";
import { DeviceGroupEditor } from "@/components/device-group-editor";
import { SceneEditor } from "@/components/scene-editor";
import { AppShell } from "@/components/app-shell";
import { RequireAuth } from "@/lib/auth/gates";
import { ReorderButtons } from "@/components/reorder-buttons";
import { Button } from "@/components/ui/button";
import { describeAction, describeTrigger, executeAutomation } from "@/lib/home/run-automation";
import { runScene } from "@/lib/home/run";
import { groupLockNote } from "@/lib/home/device-group";
import { useHome } from "@/lib/home/store";
import type { Automation, DeviceGroup, Scene } from "@/lib/home/types";
import { useAppLocale } from "@/lib/i18n/app-locale";
import { cn } from "@/lib/cn";

export const Route = createFileRoute("/scenes")({
  head: () => ({ meta: [{ title: "場面・自動化 | 結 Yui" }] }),
  component: () => (
    <RequireAuth>
      <ScenesPage />
    </RequireAuth>
  ),
});

export function ScenesPage() {
  const { t } = useAppLocale();
  const lastScene = useHome((s) => s.lastScene);
  const scenes = useHome((s) => s.scenes);
  const moveScene = useHome((s) => s.moveScene);
  const removeScene = useHome((s) => s.removeScene);
  const automations = useHome((s) => s.automations);
  const moveAutomation = useHome((s) => s.moveAutomation);
  const toggleAutomation = useHome((s) => s.toggleAutomation);
  const removeAutomation = useHome((s) => s.removeAutomation);
  const devices = useHome((s) => s.devices);
  const deviceGroups = useHome((s) => s.deviceGroups);
  const deviceGroupStates = useHome((s) => s.deviceGroupStates);
  const removeDeviceGroup = useHome((s) => s.removeDeviceGroup);
  const [editingAuto, setEditingAuto] = useState<Automation | null | "new">(null);
  const [editingGroup, setEditingGroup] = useState<DeviceGroup | null | "new">(null);
  const [editingScene, setEditingScene] = useState<Scene | null | "new">(null);

  useEffect(() => {
    document.title = t("scenes.pageTitle");
  }, [t]);

  return (
    <AppShell>
      <header className="px-4 pt-5">
        <p className="text-[11px] tracking-[0.22em] text-faint">SCENES</p>
        <h1 className="mt-1 font-display text-3xl font-medium text-fg">{t("tabs.scenes")}</h1>
        <p className="mt-2 text-sm text-muted">{t("scenes.webSubtitle")}</p>
      </header>
      <div className="mt-6 space-y-3 px-4">
        {scenes.map((scene, index) => (
          <div
            key={scene.id}
            className={cn(
              "flex items-stretch gap-2 rounded-lg border px-3 py-2",
              lastScene === scene.id ? "border-primary/40 bg-surface" : "border-border bg-bg-2",
            )}
          >
            <ReorderButtons
              disableUp={index === 0}
              disableDown={index === scenes.length - 1}
              onUp={() => moveScene(scene.id, -1)}
              onDown={() => moveScene(scene.id, 1)}
            />
            <button
              type="button"
              onClick={() => runScene(scene.id, scene.name)}
              className="min-h-16 min-w-0 flex-1 py-2 text-left"
            >
              <span className="block font-display text-2xl text-fg">{scene.name}</span>
              {scene.hint ? <span className="mt-1 block text-sm text-muted">{scene.hint}</span> : null}
            </button>
            <div className="flex flex-col justify-center gap-1">
              <button type="button" className="h-10 px-2 text-sm text-fg" onClick={() => setEditingScene(scene)}>
                {t("common.edit")}
              </button>
              <button type="button" className="h-10 px-2 text-sm text-muted" onClick={() => removeScene(scene.id)}>
                {t("common.delete")}
              </button>
            </div>
          </div>
        ))}
        <Button className="h-12 w-full" variant="outline" onClick={() => setEditingScene("new")}>
          {t("scenes.create")}
        </Button>
      </div>

      <section className="mt-10 px-4">
        <p className="text-[11px] tracking-[0.22em] text-faint">AUTOMATION</p>
        <h2 className="mt-1 font-display text-2xl text-fg">{t("auto.title")}</h2>
        <p className="mt-2 text-sm text-muted">{t("auto.webSubtitle")}</p>
        <Button className="mt-4 h-12 w-full" onClick={() => setEditingAuto("new")}>
          {t("auto.create")}
        </Button>

        <div className="mt-4 space-y-2">
          {automations.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">{t("analysis.noneYet")}</p>
          ) : (
            automations.map((auto, index) => (
              <div key={auto.id} className="flex items-stretch gap-2 rounded-lg border border-border bg-bg-2 px-3 py-3">
                <ReorderButtons
                  disableUp={index === 0}
                  disableDown={index === automations.length - 1}
                  onUp={() => moveAutomation(auto.id, -1)}
                  onDown={() => moveAutomation(auto.id, 1)}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-base text-fg">{auto.name}</p>
                  <p className="mt-1 text-xs text-faint">
                    {describeTrigger(auto)} : {auto.actions.map(describeAction).join(", ") || t("scenes.noActions")}
                    {auto.stopOnMatch ? t("auto.stopBelowBadge") : ""}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="h-11 rounded-md bg-surface px-3 text-sm text-fg"
                      onClick={() => toggleAutomation(auto.id)}
                    >
                      {auto.enabled ? t("common.stop") : t("common.enable")}
                    </button>
                    <button
                      type="button"
                      className="h-11 rounded-md bg-surface px-3 text-sm text-fg"
                      onClick={() => setEditingAuto(auto)}
                    >
                      {t("common.edit")}
                    </button>
                    <button
                      type="button"
                      className="h-11 rounded-md bg-surface px-3 text-sm text-fg"
                      onClick={() => void executeAutomation({ ...auto, enabled: true })}
                    >
                      {t("common.runNow")}
                    </button>
                    <button
                      type="button"
                      className="h-11 rounded-md px-3 text-sm text-muted"
                      onClick={() => removeAutomation(auto.id)}
                    >
                      {t("common.delete")}
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {deviceGroups ? (
        <section className="mt-10 px-4">
          <p className="text-[11px] tracking-[0.22em] text-faint">GROUP</p>
          <h2 className="mt-1 font-display text-2xl text-fg">{t("group.title")}</h2>
          <p className="mt-2 text-sm text-muted">{t("group.subtitle")}</p>
          <Button className="mt-4 h-12 w-full" variant="outline" onClick={() => setEditingGroup("new")}>
            {t("group.create")}
          </Button>

          <div className="mt-4 space-y-2">
            {deviceGroups.map((group) => {
              const names = group.deviceIds.map((id) => devices.find((d) => d.id === id)?.name ?? t("group.missingDevice"));
              const note = groupLockNote(group, deviceGroupStates[group.id], automations, Date.now());
              return (
                <div key={group.id} className="rounded-lg border border-border bg-bg-2 px-3 py-3">
                  <p className="text-base text-fg">{group.name}</p>
                  <p className="mt-1 text-xs text-faint">
                    {names.join(", ") || t("group.noDevices")} · {t("group.lockMinutesSummary", { minutes: group.lockMinutes })}
                  </p>
                  {note ? <p className="mt-1 text-xs text-muted">{note}</p> : null}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="h-11 rounded-md bg-surface px-3 text-sm text-fg"
                      onClick={() => setEditingGroup(group)}
                    >
                      {t("common.edit")}
                    </button>
                    <button
                      type="button"
                      className="h-11 rounded-md px-3 text-sm text-muted"
                      onClick={() => removeDeviceGroup(group.id)}
                    >
                      {t("common.delete")}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {editingGroup ? (
        <DeviceGroupEditor
          initial={editingGroup === "new" ? null : editingGroup}
          onClose={() => setEditingGroup(null)}
        />
      ) : null}
      {editingAuto ? (
        <AutomationEditor
          initial={editingAuto === "new" ? null : editingAuto}
          onClose={() => setEditingAuto(null)}
        />
      ) : null}
      {editingScene ? (
        <SceneEditor
          initial={editingScene === "new" ? null : editingScene}
          onClose={() => setEditingScene(null)}
        />
      ) : null}
    </AppShell>
  );
}
