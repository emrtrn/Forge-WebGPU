import { InstancedBufferAttribute, InstancedMesh, Matrix4, MeshBasicNodeMaterial, PlaneGeometry, Quaternion, Vector3, type Texture } from "three/webgpu";
import { attribute, texture, uv, vec2 } from "three/tsl";
import { normalizeJsonAsset, parseComponentTypeTag, type ActorId, type WorldActor } from "../../core/index.ts";
import { resourceKey } from "../../render/resources/resourceCache.ts";
import { tagActorObject } from "../../render/sync/pickTags.ts";
import { defineRenderBinding } from "../../render/sync/renderBinding.ts";
import { componentWorldMatrix } from "../../render/sync/transforms.ts";
import { ParticleEffect, ParticleEmitter, type ParticleEffectData } from "./schema.ts";

interface Particle {
  readonly position: Vector3;
  readonly velocity: Vector3;
  age: number;
}

/** Shared simulation and draw for a level emitter and the asset editor's draft. */
export function createParticleEmitterView(data: ParticleEffectData, image: Texture | null) {
  const capacity = Math.round(data.capacity);
  const particles: Particle[] = [];
  let carry = 0, seed = Math.round(data.seed);
  const random = () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return (seed >>> 0) / 0x1_0000_0000;
  };
  const geometry = new PlaneGeometry(1, 1);
  const progress = new InstancedBufferAttribute(new Float32Array(capacity), 1);
  geometry.setAttribute("forgeParticleProgress", progress);
  const life = attribute("forgeParticleProgress", "float");
  const material = new MeshBasicNodeMaterial({ color: data.tint, transparent: true, depthWrite: false });
  if (image) {
    const columns = Math.round(data.atlasColumns), rows = Math.round(data.atlasRows);
    const frames = Math.min(Math.round(data.atlasFrames), columns * rows);
    const frame = life.mul(frames).floor().min(frames - 1);
    const tile = vec2(frame.mod(columns), frame.div(columns).floor().negate().add(rows - 1));
    const sprite = texture(image, uv().add(tile).div(vec2(columns, rows)));
    material.colorNode = sprite.rgb;
    material.opacityNode = sprite.a.mul(life.oneMinus());
  } else {
    const mask = uv().sub(vec2(0.5)).length().mul(-2).add(1).max(0);
    material.opacityNode = mask.mul(life.oneMinus());
  }
  const mesh = new InstancedMesh(geometry, material, capacity);
  mesh.count = 0;
  mesh.frustumCulled = false;
  const transform = new Matrix4(), scale = new Vector3();
  return {
    mesh,
    advance(dt: number, origin: Vector3, facing: Quaternion, density: number) {
      carry += data.rate * density * dt;
      const count = Math.floor(carry);
      carry -= count;
      for (let i = 0; i < count && particles.length < capacity; i += 1) {
        const velocity = new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(data.spread);
        velocity.x += data.velocity[0]; velocity.y += data.velocity[1]; velocity.z += data.velocity[2];
        particles.push({ position: origin.clone(), velocity, age: 0 });
      }
      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const particle = particles[i]!;
        particle.age += dt;
        if (particle.age >= data.lifetime) {
          const tail = particles.pop()!;
          if (i < particles.length) particles[i] = tail;
          continue;
        }
        particle.velocity.y -= data.gravity * dt;
        particle.position.addScaledVector(particle.velocity, dt);
      }
      mesh.count = particles.length;
      particles.forEach((particle, index) => {
        const elapsed = particle.age / data.lifetime;
        const size = data.size + (data.endSize - data.size) * elapsed;
        mesh.setMatrixAt(index, transform.compose(particle.position, facing, scale.setScalar(size)));
        progress.setX(index, elapsed);
      });
      mesh.instanceMatrix.needsUpdate = true;
      progress.needsUpdate = true;
    },
    dispose() {
      mesh.removeFromParent();
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}

export default defineRenderBinding({
  feature: "forge.particles",
  create(ctx) {
    const emitters = new Map<string, { actor: ActorId; dispose(): void; advance(dt: number): void }>();
    const facing = new Quaternion(), origin = new Vector3(), transform = new Matrix4();
    const add = (actors: readonly WorldActor[]) => {
      for (const actor of actors) for (const [key, component] of Object.entries(actor.components)) {
        if (parseComponentTypeTag(component.type)?.name !== ParticleEmitter.name || component.enabled !== true || typeof component.effect !== "string") continue;
        const asset = component.effect;
        let view: ReturnType<typeof createParticleEmitterView> | null = null;
        let diffuse: string | null = null, live = true;
        emitters.set(`${actor.id}/${key}`, {
          actor: actor.id,
          dispose() {
            live = false;
            view?.dispose();
            if (diffuse) ctx.resources.release(resourceKey.texture(diffuse, "srgb"));
            ctx.resources.release(resourceKey.json(asset));
          },
          advance(dt) {
            const current = ctx.world.actor(actor.id);
            if (!view || !current) return;
            origin.setFromMatrixPosition(componentWorldMatrix(ctx.world, current, key, transform));
            view.advance(dt, origin, facing, ctx.quality().particleDensity);
          },
        });
        void ctx.resources.json(asset).then(async (value) => {
          if (!live) return;
          const data = normalizeJsonAsset(ParticleEffect, value, { strict: false }).value;
          if (!data) return;
          diffuse = data.texture;
          const image = diffuse ? await ctx.resources.texture(diffuse, "srgb").catch(() => null) : null;
          if (!live) return;
          view = createParticleEmitterView(data, image);
          view.mesh.name = `${actor.name}/${key}`;
          tagActorObject(view.mesh, actor.id);
          ctx.root.add(view.mesh);
        }, () => {});
      }
    };
    const remove = (actor: ActorId) => {
      for (const [key, entry] of emitters) if (entry.actor === actor) {
        emitters.delete(key);
        entry.dispose();
      }
    };
    return {
      actorsAdded: add,
      actorsRemoved(actors) { for (const { id } of actors) remove(id); },
      actorsChanged(changes) { for (const { actor, transformOnly } of changes) if (!transformOnly) { remove(actor.id); add([actor]); } },
      sync({ camera, dt }) {
        if (!camera) return;
        camera.getWorldQuaternion(facing);
        for (const emitter of emitters.values()) emitter.advance(dt);
      },
      dispose() { for (const entry of emitters.values()) entry.dispose(); emitters.clear(); },
    };
  },
});
