import { createServiceKey, type ActorId, type AssetId, type Transform } from "../../core/index.ts";

/** A model in one of the skeletal model's sockets. */
export interface SocketModel {
  readonly socket: string;
  readonly model: AssetId | null;
  /** From the socket, metres. */
  readonly local: Readonly<Transform>;
}

/** What a Skeletal Mesh wears and holds in this run, over its component's own fields. An edited actor goes back to its component. */
export interface SkeletalMeshService {
  /** A material for each slot of the model; null keeps the model's. A null list goes back to the component's. False when the actor has no such mesh. */
  setMaterials(actor: ActorId, component: string, materials: readonly (AssetId | null)[] | null): boolean;
  /** The models in its sockets, in place of the component's; an empty list empties them, null goes back to the component's. */
  setAttachments(actor: ActorId, component: string, attachments: readonly SocketModel[] | null): boolean;
  /** What was set; undefined while the component's own applies. */
  materials(actor: ActorId, component: string): readonly (AssetId | null)[] | undefined;
  attachments(actor: ActorId, component: string): readonly SocketModel[] | undefined;
}

export const SkeletalMeshServiceKey = createServiceKey<SkeletalMeshService>("forge.skeletalMeshes");
