import { actorRef, array, assetRef, bool, defineComponent, defineJsonAssetType, defineSaveState, enumOf, num, object, text, vec3 } from "../../core/index.ts";

const steeringPoint = (max: number) => object({
  speedMps: num({ default: 0, min: 0 }),
  scale: num({ default: 1, min: max === 1 ? 0 : 0.01, max }),
});

export const VehicleAsset = defineJsonAssetType("forge.vehicle", 1, {
  suffix: ".vehicle.json",
  fields: {
    massKg: num({ default: 1150, min: 1 }),
    centerOfMassOffset: vec3({ default: [0, -0.25, 0] }),
    maxEngineForce: num({ default: 5400, min: 0 }),
    maxReverseForce: num({ default: 3800, min: 0 }),
    maxBrakeForce: num({ default: 8500, min: 0 }),
    handbrakeForce: num({ default: 3700, min: 0 }),
    rollingResistanceForce: num({ default: 300, min: 0 }),
    maxSteerAngleDeg: num({ default: 32, min: 0, max: 85 }),
    steerSpeed: num({ default: 2.4, min: 0 }),
    steeringSpeedCurve: array(steeringPoint(1), { hint: "Hıza göre direksiyon açısı çarpanı." }),
    steerRateCurve: array(steeringPoint(4), { hint: "Hıza göre direksiyon çevirme hızı çarpanı." }),
    steerReturnSpeed: num({ default: 0, min: 0, max: 50 }),
    steerGamma: num({ default: 1, min: 0.25, max: 4 }),
    reverseSpeedThreshold: num({ default: 0.5, min: 0 }),
    handbrakeSideFrictionMultiplier: num({ default: 1, min: 0, max: 1 }),
    aerodynamics: object({
      dragCoefficient: num({ default: 0, min: 0 }),
      downforceCoefficient: num({ default: 0, min: 0 }),
    }),
    drivetrain: object({
      enabled: bool({ default: false, hint: "Tork eğrisi, otomatik vites ve diferansiyeli etkinleştirir." }),
      engine: object({
        idleRpm: num({ default: 900, min: 100, max: 20000 }),
        maxRpm: num({ default: 6500, min: 200, max: 30000 }),
        torqueCurve: array(object({
          rpm: num({ default: 900, min: 0 }),
          torqueNm: num({ default: 160, min: 0 }),
        })),
        engineBrakeTorqueNm: num({ default: 40, min: 0 }),
      }),
      transmission: object({
        forwardRatios: array(num({ default: 1, min: 0.01, max: 20 }), { default: [3.4, 2.1, 1.4, 1, 0.8] }),
        reverseRatio: num({ default: 3.2, min: 0.01, max: 20 }),
        finalDriveRatio: num({ default: 3.42, min: 0.01, max: 20 }),
        efficiency: num({ default: 0.9, min: 0, max: 1 }),
        upshiftRpm: num({ default: 5500, min: 150, max: 30000 }),
        downshiftRpm: num({ default: 1800, min: 100, max: 30000 }),
        shiftDurationSeconds: num({ default: 0.2, min: 0, max: 5 }),
      }),
      differential: object({
        driveType: enumOf(["FWD", "RWD", "AWD"], { default: "RWD" }),
        frontTorqueShare: num({ default: 0.5, min: 0, max: 1 }),
      }),
    }),
    sound: assetRef({ assetType: "forge.audio", hint: "Motorun döngü ses kaydı." }),
    soundMix: object({
      idlePitch: num({ default: 1, min: 0.1, max: 4 }),
      maxPitch: num({ default: 2.2, min: 0.1, max: 4 }),
      idleVolume: num({ default: 0.35, min: 0, max: 1 }),
      loadVolume: num({ default: 0.9, min: 0, max: 1 }),
      speedForMaxPitch: num({ default: 30, min: 0.1, max: 200 }),
      refDistance: num({ default: 6, min: 0.1, max: 1000 }),
      maxDistance: num({ default: 80, min: 1.1, max: 5000 }),
    }),
    wheels: array(object({
      visualNode: text(),
      position: vec3({ default: [0, 0, 0] }),
      axle: enumOf(["front", "rear"], { default: "front" }),
      radius: num({ default: 0.34, min: 0.01 }),
      width: num({ default: 0.24, min: 0.01 }),
      suspensionRestLength: num({ default: 0.32, min: 0 }),
      suspensionMaxTravel: num({ default: 0.22, min: 0 }),
      suspensionStiffness: num({ default: 34, min: 0 }),
      suspensionCompression: num({ default: 4.4, min: 0 }),
      suspensionRelaxation: num({ default: 5.6, min: 0 }),
      maxSuspensionForce: num({ default: 8500, min: 0 }),
      frictionSlip: num({ default: 1.35, min: 0 }),
      sideFrictionStiffness: num({ default: 1, min: 0 }),
      steer: bool({ default: true }),
      drive: bool({ default: true }),
      brake: bool({ default: true }),
      handbrake: bool({ default: false }),
    })),
  },
}, { label: "Vehicle", hint: "Ray-cast araç şasisi, süspansiyonu ve tekerlekleri." });

export const Vehicle = defineComponent("forge.vehicle", 1, {
  definition: assetRef({ assetType: "forge.vehicle", hint: "Araç verisi. Boşsa referans şasi ve tekerlek değerleri kullanılır." }),
  model: assetRef({ assetType: "forge.model", hint: "Şasi ve isteğe bağlı tekerlek node'larını taşıyan model." }),
  playerInput: bool({ default: false, hint: "Oyuncu bu aracı ele aldığında varsayılan araç girdisini kullanır." }),
}, { label: "Vehicle", spatial: true, persistTransform: true });

export const VehicleAiDriver = defineComponent("forge.vehicleAiDriver", 1, {
  enabled: bool({ default: true }),
  route: actorRef({ hint: "Güzergâhın Spline bileşenini taşıyan aktör." }),
  entry: enumOf(["nearest", "start"], { default: "nearest" }),
  wrapMode: enumOf(["spline", "loop", "stop"], { default: "spline" }),
  targetSpeed: num({ default: 12, min: 0, hint: "Düz kesimde hedef hız, metre/saniye." }),
  lookAheadDistance: num({ default: 5, min: 0.1, hint: "Dururken ileri bakış mesafesi, metre." }),
}, { label: "Vehicle AI Driver" });

/**
 * Runtime tracks in soft terrain (plan phase 8d, INV-F28): the engine's
 * deformation codec payload (engine/terrain/deformationStateCodec.ts) as JSON,
 * written at save time. Only the engine writes it.
 */
export const TerrainTracksState = defineSaveState("forge.terrainTracks", 1, {
  payload: text({ hint: "Araçların arazide bıraktığı izler; motor kayıt anında yazar, boşsa iz yok." }),
}, { label: "Terrain Tracks" });
