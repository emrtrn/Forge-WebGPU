import {
  BufferGeometry, CapsuleGeometry, ConeGeometry, CylinderGeometry, Float32BufferAttribute,
  Group, LineBasicNodeMaterial, LineSegments, Mesh, MeshBasicNodeMaterial, Vector3,
} from "three/webgpu";
import { parseComponentTypeTag, type ActorId, type WorldActor } from "../../core/index.ts";
import { playerStartPose } from "../../gameplay/player/playerSpawn.ts";
import { defineEditorRenderBinding } from "../../render/editor/editorBinding.ts";
import { tagActorObject } from "../../render/sync/pickTags.ts";
import { PlayerStart } from "./schema.ts";

// Forge's marker dimensions in metres. The capsule rests on the spawn point.
const RADIUS = 0.36;
const HALF_BODY = 0.5;
const CENTER_Y = HALF_BODY + RADIUS;

function capsuleWire(): BufferGeometry {
  const positions: number[] = [];
  const loop = (points: readonly Vector3[]) => {
    for (let i = 0; i < points.length; i++) {
      const a = points[i]!;
      const b = points[(i + 1) % points.length]!;
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
  };
  for (const alongX of [true, false]) {
    const profile: Vector3[] = [];
    for (const cap of [1, -1]) {
      for (let i = 0; i <= 16; i++) {
        const angle = i * Math.PI / 16;
        const across = cap * RADIUS * Math.cos(angle);
        const y = CENTER_Y + cap * (HALF_BODY + RADIUS * Math.sin(angle));
        profile.push(new Vector3(alongX ? across : 0, y, alongX ? 0 : across));
      }
    }
    loop(profile);
  }
  for (const y of [CENTER_Y - HALF_BODY, CENTER_Y + HALF_BODY]) {
    loop(Array.from({ length: 48 }, (_, i) => {
      const angle = i * Math.PI / 24;
      return new Vector3(RADIUS * Math.cos(angle), y, RADIUS * Math.sin(angle));
    }));
  }
  return new BufferGeometry().setAttribute("position", new Float32BufferAttribute(positions, 3));
}

export default defineEditorRenderBinding({
  feature: "forge.player",
  create(ctx) {
    const markers = new Map<ActorId, { key: string; holder: Group }[]>();
    const wireGeometry = capsuleWire();
    const pickGeometry = new CapsuleGeometry(RADIUS, 2 * HALF_BODY, 4, 12);
    const shaftGeometry = new CylinderGeometry(0.024, 0.024, 0.6, 8).rotateX(-Math.PI / 2);
    const headGeometry = new ConeGeometry(0.09, 0.24, 12).rotateX(-Math.PI / 2);
    const wireMaterial = new LineBasicNodeMaterial({ color: "#f5a623", transparent: true, depthWrite: false });
    wireMaterial.opacityNode = ctx.sceneVisibility.mul(0.9);
    const arrowMaterial = new MeshBasicNodeMaterial({ color: "#2b7fff", alphaTest: 0.5, toneMapped: false });
    arrowMaterial.opacityNode = ctx.sceneVisibility;
    // Pick the capsule volume so selection works between the wire segments.
    const pickMaterial = new MeshBasicNodeMaterial({ visible: false });

    const updatePose = (actor: WorldActor, key: string, holder: Group) => {
      const { p, r } = playerStartPose(ctx.world, actor, key);
      holder.position.fromArray(p);
      holder.quaternion.fromArray(r);
    };
    const add = (actor: WorldActor) => {
      const starts = Object.entries(actor.components).filter(([, component]) =>
        parseComponentTypeTag(component.type)?.name === PlayerStart.name,
      );
      if (!starts.length) return;
      markers.set(actor.id, starts.map(([key]) => {
        const holder = new Group();
        holder.name = `${actor.name}/${key} marker`;
        updatePose(actor, key, holder);
        tagActorObject(holder, actor.id);
        const wire = new LineSegments(wireGeometry, wireMaterial);
        wire.raycast = () => {};
        const pick = new Mesh(pickGeometry, pickMaterial);
        pick.position.y = CENTER_Y;
        const shaft = new Mesh(shaftGeometry, arrowMaterial);
        shaft.position.set(0, CENTER_Y, -0.3);
        const head = new Mesh(headGeometry, arrowMaterial);
        head.position.set(0, CENTER_Y, -0.72);
        holder.add(wire, pick, shaft, head);
        ctx.root.add(holder);
        return { key, holder };
      }));
    };
    const remove = (id: ActorId) => {
      for (const { holder } of markers.get(id) ?? []) holder.removeFromParent();
      markers.delete(id);
    };

    return {
      actorsAdded(actors) { for (const actor of actors) add(actor); },
      actorsRemoved(actors) { for (const { id } of actors) remove(id); },
      actorsChanged(changes) {
        for (const { actor, transformOnly } of changes) {
          if (transformOnly) continue;
          remove(actor.id);
          add(actor);
        }
      },
      sync() {
        for (const [id, starts] of markers) {
          const actor = ctx.world.actor(id);
          if (actor) for (const { key, holder } of starts) updatePose(actor, key, holder);
        }
      },
      dispose() {
        for (const id of markers.keys()) remove(id);
        for (const geometry of [wireGeometry, pickGeometry, shaftGeometry, headGeometry]) geometry.dispose();
        for (const material of [wireMaterial, arrowMaterial, pickMaterial]) material.dispose();
      },
    };
  },
});
