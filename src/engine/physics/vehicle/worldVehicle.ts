import { createServiceKey, type ActorId } from "../../../core/index.ts";
import type { VehicleDefinition, VehicleInput, VehicleState } from "./vehicleTypes.ts";

export interface VehicleService {
  input(actor: ActorId, input: VehicleInput): boolean;
  state(actor: ActorId): VehicleState | null;
  definition(actor: ActorId): VehicleDefinition | null;
}

export const VehicleServiceKey = createServiceKey<VehicleService>("forge.vehicle");

export const VehicleHeadlightsKey = createServiceKey<{ enabled(actor: ActorId): boolean }>("forge.vehicle.headlights");

export interface VehicleEntryService {
  /** Transfers possession from the current character to the nearest player vehicle. */
  enter(): ActorId | null;
  /** Requests parking and dismount. A moving vehicle brakes before attempting the exit. */
  exit(): void;
  mounted(): ActorId | null;
}

export const VehicleEntryKey = createServiceKey<VehicleEntryService>("forge.vehicle.entry");
export const VehicleDriverKey = createServiceKey<{ seated(actor: ActorId): boolean }>("forge.vehicle.driver");
