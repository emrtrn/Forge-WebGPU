# @forge/sdk changelog

Every change to the SDK surface (`src/sdk/index.ts`, `src/editor-sdk/index.ts`)
gets an entry here, newest first, in the same commit as the change. The `API:`
line is the hash of `api.snapshot.txt`; `npm run verify:sdk-api` checks that it
matches, so the surface cannot change without this file changing too.

Before 1.0 every minor version may break: a project's `sdkVersion` must match
the engine's major.minor (architecture §4.8, A8).

## 0.1.48

API: bc6131bc1328091b

`SurfaceCondition` adds `meltWater` (0–1): melt water on paved roads, for the
picture alone. It rises while snow melts and dries slower than `wetness`. A
`setSurface` call that names `wetness` or `puddleFill` without it clears it.
Older saves start it at zero.

## 0.1.47

API: a00f22b2a633649c

`SurfaceCondition` adds `freshSnow`, `snowThaw` and `snowAge` (0–1). They
describe how much new snow covers tracks, how far the melt has opened
used ground and how old the snow is. Older saves start all three at zero.

## 0.1.46

API: 272038a7ef2cfd58

`ComponentPresentation` (editor SDK) takes `hiddenFields`: the top-level fields
a component's form leaves out for its current values, such as those a chosen
preset decides.

`forge.river` has a `waterPreset`: Auto takes the water's colour and clarity from
the river's ecosystem profile (`waterPreset` there), and a river saved before
this keeps its own as Custom.

## 0.1.45

API: 33cfd943144437a1

The widget editor shows a widget as a tree beside its preview, with the fields
of the selected node. In the preview a bound node shows its own `text` or
`image` as a sample; the game never shows it.

For editor extensions: an `AssetEditorExtension` may fill the wide area beside
the fields (`pane`), and `AssetEditorExtensionContext.form` draws the rows of
one part of the asset.

## 0.1.44

API: eea3df0a5ce4328a

A widget can be a whole HUD panel. `ui.show(asset, { interactive: "hud" })`
takes the mouse only where the widget stands (its buttons, and its top nodes
with a background or a picture); a press there does not reach the game, one
beside it does.

New in a `forge.uiWidget` asset: the Image node, and a picture behind a Panel,
Stack or Button (`image`, `fit`; with `slice` and `edge` it is a frame that
stretches). A Button holds other nodes. `showWhen` and `enableWhen` follow a
ViewModel field, `repeat` shows a node once for each entry of a list
(`cards.#.name`). `overlay` stands a node over its parent, and there are
`align`, `justify`, `grow`, `radius`, `bold` and the anchors `topCenter` and
`bottomCenter`. Existing widgets look as before; their buttons now brighten
under the cursor.

`AssetEditorExtensionContext.imageUrl(asset)` is an address the page can show a
texture asset from.

## 0.1.43

API: bb6613060c11982e

Ground a game changes while it runs. `TerrainGroundKey`: `change(actor,
patches)` makes the ground inside each `GroundPatch` level (`height`), paints it
with a terrain layer (`layer`, `strength`), blends both out over `falloff`
metres and keeps plants off it (`clear`). The drawing, the collision, the
navigation, the plants and standing Crowd Agents follow. It goes with the
actor, and the ground is as authored again; the level's terrain is never
written. `heightAt(x, z)` is the height of the terrain as it is now.

A Navigation Volume says how high its agents step (`agentStepHeight`, 0.45 m)
and how steep they walk (`agentMaxSlope`, 45 degrees). Until now they had no
step, so no slope was walkable at all.

## 0.1.42

API: c1aec7e5a347b2b2

`LocomotionAnimationKey`: `setClips(actor, clips)` changes the idle, walk and
sprint clips of an actor's Locomotion Animation for this run, as when it carries
something; null goes back to the component's own.

## 0.1.41

API: 8a6072598a2bb31a

A Skeletal Mesh takes a material for each slot of its model (`materials`), as a
Static Mesh does, and a model in a socket has an offset, a turn and a scale
(`attachments[].local`). `SkeletalMeshServiceKey` changes both for this run:
`setMaterials(actor, component, materials)` and `setAttachments(actor,
component, attachments)`, over the component's own; null goes back to them. The
old look stays until the new one has loaded. The service is in the editor's
world too, so a subsystem with `inEditor` can dress its actors there. A skeletal
mesh now draws with its model's default materials (the model's `materials`),
which it left out before.

## 0.1.40

API: 58beca98f2fd8365

The engine walks a game's units. An actor with a Crowd Agent component
(`forge.crowdAgent`) goes where `CrowdService.moveTo(actor, goal)` sends it:
over the navigation mesh, around obstacles and the other agents, facing its
way. `stop` halts it, `configure` changes its speed and size for this run,
`motion` tells whether it moves, rests or found no way. The mesh is the
Navigation Volume's (Agent Radius, Agent Height); `NavigationService.path`
without an agent plans on the same one. A Collider can be `kinematic`: the game
moves its actor, rays hit it, it pushes dynamic bodies and stays out of the
navigation mesh. `PhysicsCastFilter.fixedOnly` looks past everything that moves.

## 0.1.39

API: f6d80f6acb2f132d

The way between the view and the world, for a game played with the cursor:
`CameraService.screenRay(point)` is the ray under a point of the view (0..1
from its top left, as `InputService.pointerPosition()` gives it) and
`screenPoint(position)` is where the view shows a world position, null behind
the camera. Both use the camera of the last frame, the one the player clicked
in. `WidgetHandle.setArea(area)` and `WidgetOptions.area` place a widget in a
rectangle of the view (null hides it), such as a selection box; a widget node
can `stretch` over its widget and has an `opacity`. The right button is the
game's: Play no longer opens the browser's menu.

## 0.1.38

API: 37a02d35b5a33362

`WorldEnvironmentService` has automatic seasons: `autoSeason` tells whether
each season becomes the next by itself, and `setAutoSeason(on)` turns that on
or off for this run, with the level's season length and transition time.
`setSeason` and `transitionSeason` turn it off. Saves keep it.

## 0.1.37

API: d62cbe9b13c2bb2a

`WorldEnvironmentService` has automatic weather: `autoWeather` tells whether
the weather changes by itself, by the season's chances in the level's World
Environment, and `setAutoWeather(on)` turns it on or off for this run.
`setWeather` and `transitionWeather` turn it off, so a quest asks for its
weather and calls `setAutoWeather(true)` when it is done. Saves keep it.
`SubsystemContext.mode` tells the editor's viewport (`editor`) from a running
game (`game`).

## 0.1.36

API: a343f32e7e92675c

No change to the surface. The snapshot prints the same unions
(`ActorTypeIcon`, `OutlinerType` and the fields typed with them) with their
members in another order, since `a6123a3` (World Builder geology) changed
the order in which the compiler meets these types. The weather and offroad
changes reordered these same union members again.

## 0.1.35

API: 6d8187c12eed9431

`DamageServiceKey` gives games the run-time damage of plan phase 8f.
`breakActor(actor)` breaks a fracturable actor. A partly standing actor
loses what still stands. `applyDamage(actor, amount)` adds damage and breaks
the actor at its asset's `damageToBreak`. `dent(actor, point, direction,
impulse)` queues a dent at a world point. `snapshot()` returns the counts
of dents, broken actors and chunks. Actors take part through the
`forge.deformable` and `forge.fracturable` components and their assets.

## 0.1.34

API: 4d603bb994e0f302

`CheckpointService.provideState(definition, provider)` registers a save
state that is captured when the game is saved. Each `capture` and `save`
calls the provider first and stores its value as `setState` would. A null
value keeps the stored state. Use it for state that is too costly to write
on every change. The engine uses it to save runtime terrain tracks in
`forge.terrainTracks` (plan phase 8d).

## 0.1.33

API: 2a7e13e77e85151d

The SDK types reference the shared vector type and standard string ids. The
schema-based runtime carries no dependencies on the WebGL test adapters.

## 0.1.32

API: 74c1e12054a918e8

Game modules can supply `validateData(assets)` to check project data in
the editor. It reads through `DataAssets`, with the current table drafts
included, and returns a list of issues for the author.

## 0.1.31

API: 8bb8284e8dbc2197

Data assets (plan S10a). `DataAssetsKey` reads saved JSON assets through
their registered schema. `get(type, id)` returns `null` for an unknown id and
rejects mismatched types or invalid documents. `list(type)` returns all
documents of that type, ordered by asset id. Both methods apply schema
migrations before returning the typed values.

## 0.1.30

API: 75900df28517f03c

Animation events (plan S5). Author named markers in the model's clip timeline.
`world.services.get(SkeletalClipsKey)?.onAnimationEvent(listener)` delivers
the actor, component, clip, event name, and clip time when playback crosses
a marker. The callback runs in the following gameplay tick.

## 0.1.29

API: a896379f734f4cdf

Model sockets (plan S4). The editor's model preview reports bone names and
can show the selected socket. `forge.model@2` stores optional sockets in its
import settings. `forge.skeletalMesh@1` accepts an optional list of models to
draw at those sockets.

## 0.1.28

API: 4d08a74c8770cef5

Water authoring (plan phase 7). An editor placement entry (`AddActorEntry`)
may name a component in `terrainLink`: an actor placed on a terrain becomes its
child and that component's `terrain` field points at it, so moving the terrain
moves the actor. Lake, River and Ocean use it.

## 0.1.27

API: 6dce096267cff04c

Interaction (plan S1). `InteractionKey` tells the game which interactable
(`forge.interaction`) the possessed character would use: within the actor's
`distance` of the chest, inside 60° of the camera's horizontal forward, with a
clear line of sight; smallest angle first. `focused()` gives it for the
prompt; `interact()` uses it and `onInteract()` hears every use. The used
actor's behaviors get a new `BehaviorEvent`, `{ kind: "interact", instigator }`.
The third- and first-person controllers call `interact()` on the interact key
before getting into a vehicle. The prompt text and the result are the game's.

## 0.1.26

API: fc5c2e82b6c555e2

Player controllers (plan S11). The third-person, first-person, vehicle and
top-down camera controllers are components (`forge.thirdPersonController@1`
and the rest) that run on the possessed actor; a `forge.gameMode` asset
selected in World Settings spawns and possesses the pawn. `PlayerViewKey`
gives game code the running controller's look angles and a field-of-view
override. `InputService` adds `pointerPosition()` and `wheel()`,
`CharacterMovementService.motion(actor)` returns the last move's result, and
`PlayerService.spawn` takes an actor `class`.

## 0.1.25

API: 9192ef42c942e798

`VehicleEntryKey` lets game modes board a nearby player vehicle and request
a stop followed by a clearance-checked exit back to their character.

## 0.1.24

API: 2f3b3286a2f0b3a4

`SkeletalClips` accepts weighted playback alongside single-clip selection.
The SDK exports the blend-space resolver and its data types.

## 0.1.23

API: 0d67d040d393d27a

`CameraService.setViewModel(actor, component, options)` can override the
camera-space placement at runtime. `visible: false` suppresses the overlay
while keeping the selected model loaded for immediate reuse.

## 0.1.22

API: 11c5098566d88a9e

`defineGameModule({ gameModes })` registers the modes offered in World Settings.
Play activates the mode stored in `LevelSettings.gameMode`. A mode can tick
before physics and clean up when Play ends.
`SkeletalClipsKey` selects a clip on a skeletal mesh during Play.

## 0.1.21

API: 02b5a8d8c60f9c1d

`CameraService.setViewModel(actor, component)` selects a `forge.viewModel@1`
component on an active actor. Its model asset, local transform and vertical FOV
define a separate camera-space draw. The camera looks along local −Z.
`currentViewModel()` reads the current selection and `setViewModel(null)` clears it.

## 0.1.20

API: a5c50aa596e2f3a7

`PhysicsCastFilter.physicalChannel` selects solid blockers for an object
channel. Trace channels continue to select query responses. Colliders,
blocking volumes and models share the Block, Overlap and Ignore rules.
`PhysicsService.setCollisionEnabled` toggles a whole actor and can include
the change in a checkpoint. Code behaviors can configure tick intervals,
pause individual tick callbacks, schedule self-targeted messages and expire
their actors on the simulation clock.

## 0.1.19

API: e1383ca426aef2a5

`PhysicsServiceKey` exposes World ray and shape casts with optional trace channels. Results identify
the actor, component, contact position, normal and physical material.
`InputServiceKey`, `TimeControlKey` and `ActorMotionKey` expose World input,
simulation time and runtime transforms. Game modules register code-owned
actor behaviors with `defineBehavior`.
`PlayerServiceKey`, `CharacterMovementKey` and `CameraServiceKey` provide
spawn, possession, capsule movement and an optional game-controlled view.
`PlayerService.spawn()` can supply the default tagged pawn.
`CheckpointKey` captures a schema-based save and writes, lists, deletes and
restores its slots with level information. `AudioServiceKey` mounts game audio.
`UiServiceKey` mounts HUD and world widgets with themes and locale tables.
`VehicleServiceKey`, `NavigationServiceKey` and
`PerceptionServiceKey` expose ray-cast vehicles, Recast paths and perception.

## 0.1.18

API: 82db39f5c4696e11

`ComponentPresentation` (editor SDK) takes `groups: "accordion"` (the form's
groups start closed, and opening one closes its sibling groups) and
`extension: "top"` (the Details extension comes first in the panel, above the
component sections). The World Environment uses both.

## 0.1.17

API: f3e1fb19d6dc763a

`transitionWeather({ preset, intensity?, seconds })` on the World Environment
service (plan phase W2): the weather changes over simulation seconds, fog,
clouds, sun, wind and precipitation blending from where they are (rain and snow
both fall while one turns into the other). It resolves true when reached; a new
weather change, `setWeather`, the level ending or a missing World Environment
resolve it false; no seconds sets the weather at once. While it runs, the live
state carries `weatherFrom` (a `WeatherMix`: the shares of the presets it
started from), `weatherProgress` and `weatherSeconds`, and `weather` is the
target. A save taken mid-way resumes from there.

## 0.1.16

API: 362cbad47a0e51fa

`WorldEnvironmentServiceKey` (plan phase W): a game reads and changes the level's
hour, season and weather through `world.services`: `current()` (null without a
World Environment), `precipitation()` (rain and snow, 0..1), `transitionTo`,
`transitionSeason`, `setWeather`, `setSurface` / `setSurfaceTarget`. The surface
state carries `puddleFill` and `snowDepth`; both stay 0 until the weather drives
them (phase W5).

## 0.1.15

API: 746e548859aa3406

An asset preview may offer `select(key)`: an asset editor's tools show one part
of the asset in it. The family sheet's list shows the selected recipe's
generated output.

## 0.1.14

API: adbd54da1880bca0

A component's editor presentation may set `details: "tool"` (plan 5d,
Forge's Landscape layout): the actor's Details show the component's Details
extension, the other components, and the component's own fields last in a
closed section, with no name, Class row, transform, pivot, placement, Remove,
Advanced or Add Component. `details: "embedded"` gives a component no section of
its own on such an actor (the tool edits it). The World Terrain uses both
(its Auto Paint rules are embedded).

## 0.1.13

API: 99e95314c9991702

An asset editor can register a labelled `publish` action. Its callback receives
the validated draft, file path and base revision. The shared window owns the
busy state, conflict handling and reload after publication. The tree recipe
uses it to save the draft and generated family together.

## 0.1.12

API: 188fc6a99722ea29

Phase 5a step 7: level settings include the base wind. WES v2 migrates v1,
adds independent surface targets/rates and an optional wind override, and
persists its shared live cover/targets through the A7 component state codec.
The cover advances in simulation seconds; hour transitions do not add elapsed
time. Editor preview stays transient; plants consume this state in 5c.

## 0.1.11

API: f4d677b0cd5e7178

Details extensions (plan phase 5a step 6), additive, in `@forge/editor-sdk`:
`DetailsExtensionContext.target()` gives the primary selected actor's id and
the component's key in it (null when none), so an extension can ask a world
service about that component (the puddle's fill outcome). Nothing else changed.

## 0.1.10

API: bb3bd9b259905ae0

Asset editors (phase 4 step 7), additive in `@forge/editor-sdk`:
`defineFeatureEditor({ assetEditors })` registers an `AssetEditorPresentation`
by asset type, an optional renderer-free preview key, handled field paths and
tools. `AssetEditorExtensionContext` exposes the draft, schema fields, asset
catalog, read-only state, edit transactions and the `AssetPreviewController`;
extensions return an element with optional update/dispose hooks. Preview
information lists material slots and mesh primitive identities. Existing
feature editor registrations default to an empty list. HTTP and asset data
schemas are unchanged; game schemas automatically get the generic form/table.

## 0.1.9

API: 0ef8cb3a58b5d2b9

Asset drop rules (plan phase 4 step 6f), additive, in `@forge/editor-sdk`:
`defineFeatureEditor({ assets })` says what an asset type dragged from the
Content Browser into the viewport does (`AssetDropRule`): `place` makes a new
actor where it is dropped (`AssetPlacement`: components, icon, rotation, lift,
resting on the surface; the engine's model -> static mesh), `assign` writes
fields into a component of the actor it is dropped on, given the model
material slot under the pointer (the engine's material -> static mesh slot).
`DroppedAsset` is the asset's GUID and name.

## 0.1.8

API: 6b506d5a781c666c

New asset templates (plan phase 4 step 6d), additive, in `@forge/editor-sdk`:
`defineFeatureEditor({ newAssets })` lists starting points the Content
Browser's New menu offers for a JSON asset type the feature defines
(`NewAssetTemplate`: type, label, an optional description, and the fields
that differ from the type's defaults; the engine's material presets use it).
A JSON asset type without templates is created from its defaults.

## 0.1.7

API: 9922fe4a6eb5ceea

Details extensions (plan phase 4 step 5e), additive, in `@forge/editor-sdk`:
`defineFeatureEditor({ details })` maps a component name to a
`DetailsExtension`, which builds what its Details section shows below the
schema form (a preset button, a preview strip) from a
`DetailsExtensionContext`: the component's `value()`, `edit(label, fields)`
(one undo step on every selected actor), `service(key)` of the editor's
world, `onFrame(listener)` and `status`. Its `dispose` runs when Details draws
again.

## 0.1.6

API: 05d1c06309f53adc

Add Actor entries (plan phase 4 step 5d), additive, in `@forge/editor-sdk`:
`defineFeatureEditor({ addActor })` lists a feature's entries for the
editor's "+ Add Actor" menu (`AddActorEntry`: key, label, category, icon, the
components the new actor carries in stored form, and Forge's placement:
`rotation` in degrees, `lift` above the surface, `restOnSurface` for a
mesh's base). `ADD_ACTOR_CATEGORIES` is Forge's category order; a game's own
categories follow it. An entry whose component is a singleton is clicked,
never dragged.

## 0.1.5

API: 11a5c4d25d1025eb

A feature's editor side (plan phase 4 step 5a), additive, in
`@forge/editor-sdk`: `features/<name>/editor.ts` default-exports
`defineFeatureEditor({ feature, components })`; the editor collects those files
itself (the game never names them). `components` maps a component name to how
actors carrying it show in the Outliner (`ComponentPresentation`: Forge's
actor-type icon, `ActorTypeIcon`, or a function of the component's fields, and
the type filter group, `OutlinerType` / `OUTLINER_TYPES`). Later steps add Add
Actor entries and Details actions to the same definition.

## 0.1.4

API: ee63abe72d9159bd

The editor's world and edits (plan phase 4 step 2, user decisions 2026-11-13),
additive: `defineSubsystem({ inEditor })` marks a subsystem the editor's world
installs too (default false: physics and gameplay never run in the editor);
`SubsystemInstance.actorsChanged(changes)` hears edited actors as
`WorldActorChange { actor, previous, transformOnly }` (a moved actor's
descendants come along as transform-only changes). A subsystem without the hook
hears `actorsRemoved(previous)` then `actorsAdded(actor)`.

## 0.1.3

API: 0a371596f209279c

Data document references (plan phase 3 step 8, user decision 2026-11-13),
additive: a data document type names where in its `data` asset references
sit (`DataDocumentShape.references`, `DataDocumentReference`: a dotted path,
`[]` walking an array, and the accepted asset type), so the asset index
collects them and a dangling one fails the asset gate. The terrain's and the
ground cover's paint layer materials (`layers[].material`) are GUIDs.

## 0.1.2

API: 6153d070f1d75c42

Schema-defined JSON asset types (architecture §4.6, phase 3 decision 5; the
ground for A13), additive: `defineJsonAssetType(name, version, { suffix,
fields }, { migrations })` for a JSON asset whose content is a field map
(`{ "schema": "<type>/<version>", "id": "ast_…", …fields }`; normalised,
migrated, its `assetRef` fields walked by the asset index, its form and JSON
Schema from the fields), registered through `defineFeature({ assetTypes })`
next to binary types (`FeatureAssetTypeDef`). `color({ default: null })`
makes a colour optional: its value is `#rrggbb` or null ("none").

## 0.1.1

API: d8bb500ca5f4f90d

Save game (architecture A7), additive: a field's `persist` flag (a save keeps
its run-time value; top-level component fields only), a component's `state`
section (run-time-only values, never in a level, always saved) and
`persistTransform` option, `defineSaveState` for game-wide save state and
`defineFeature({ saveStates })`. No untyped `flags`.

## 0.1.0

API: 98af92859f3f882b

First surface: ids, the component schema DSL, binary asset types, features,
subsystems, typed services, world actors, game modules.
