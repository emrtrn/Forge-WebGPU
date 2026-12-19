// The analog instrument cluster (hız, devir, vites, lambalar, yol sayacı) of the vehicle the
// player drives. It needs the browser's HUD overlay: a headless boot has none and
// the subsystem stays idle.

import { defineFeature, defineSubsystem, parseComponentTypeTag, type ComponentData, type WorldActor } from "../../core/index.ts";
import { advanceTrip, readVehicleDashboard, rpmDial, speedDial } from "../../engine/physics/vehicle/vehicleDashboard.ts";
import { VehicleHeadlightsKey, VehicleServiceKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { PlayerServiceKey } from "../../gameplay/player/playerSpawn.ts";
import { BrowserUiHostKey } from "../../runtime/ui/uiHost.ts";
import { createVehicleDashboard, type VehicleDashboardView } from "../../runtime/ui/vehicleDashboardView.ts";
import { VehicleDashboard } from "./schema.ts";

function dashboardOf(actor: WorldActor): ComponentData<typeof VehicleDashboard> | undefined {
  return Object.values(actor.components).find((entry) => parseComponentTypeTag(entry.type)?.name === VehicleDashboard.name) as
    unknown as ComponentData<typeof VehicleDashboard> | undefined;
}

export default defineFeature({
  id: "forge.vehicleDashboard",
  components: [VehicleDashboard],
  subsystems: [defineSubsystem({
    id: "forge.vehicleDashboard",
    tickGroups: ["renderSync"],
    create(world) {
      const host = world.services.get(BrowserUiHostKey);
      if (!host) return {};
      let shown: { readonly key: string; readonly view: VehicleDashboardView } | null = null;
      // Meters driven per vehicle this play session; it lives and dies with the world.
      const trips = new Map<string, number>();
      const hide = () => { shown?.view.dispose(); shown = null; };
      return {
        tick(_group, dt) {
          const actor = world.services.get(PlayerServiceKey)?.possessed();
          const settings = actor && dashboardOf(actor);
          const vehicles = world.services.get(VehicleServiceKey);
          const state = actor && settings ? vehicles?.state(actor.id) : null;
          const definition = actor && settings ? vehicles?.definition(actor.id) : null;
          if (!actor || !settings || !state || !definition) { hide(); return; }
          const maxRpm = definition.drivetrain?.engine.maxRpm ?? null;
          // An edit in Details or a different vehicle rebuilds the dials; the needles keep running otherwise.
          const key = `${actor.id}|${settings.speedUnit}|${settings.speedDialMax}|${settings.scale}|${maxRpm}`;
          if (shown?.key !== key) {
            hide();
            shown = { key, view: createVehicleDashboard(host.overlay, {
              unit: settings.speedUnit, speed: speedDial(settings.speedDialMax),
              rpm: maxRpm === null ? null : rpmDial(maxRpm), scale: settings.scale,
            }) };
          }
          const trip = advanceTrip(trips.get(actor.id) ?? 0, state.forwardSpeed, dt);
          trips.set(actor.id, trip);
          shown.view.update(readVehicleDashboard(state, settings.speedUnit, world.services.get(VehicleHeadlightsKey)?.enabled(actor.id) === true, trip), dt);
        },
        endPlay() { hide(); trips.clear(); },
        dispose: hide,
      };
    },
  })],
});
