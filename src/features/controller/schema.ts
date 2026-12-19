// Player controllers and Game Modes (plan S11, architecture §4.7): how the
// player sees and moves. A controller sits on the actor it controls; the one on
// the possessed actor runs. A Game Mode is data: which pawn to spawn, and where.
// Defaults are the pilots' values (Starter TPS and vehicle, FPS Sandbox M1,
// samples/rts; the top-down zoom, edge band and pan speeds are Forge's).

import { assetRef, bool, defineComponent, defineJsonAssetType, num, text, vec3, type ComponentData, type FieldValues } from "../../core/index.ts";

const sensitivity = (value: number) => num({
  default: value, min: 0, max: 0.02, step: 0.0001, label: "Look Sensitivity", hint: "Fare pikseli başına dönüş, radyan.",
});
const fov = (value: number) => num({ default: value, min: 10, max: 170, step: 1, label: "Field of View", hint: "Dikey görüş açısı, derece." });
const probeRadius = num({ default: 0.15, min: 0.01, max: 1, step: 0.01, hint: "Kameranın duvarlardan kaçmak için kullandığı küre yarıçapı, metre." });

export const ThirdPersonController = defineComponent("forge.thirdPersonController", 1, {
  cameraDistance: num({ default: 3.8, min: 0, max: 50, slider: [0, 15], step: 0.1, hint: "Kameranın karakterin arkasında durduğu mesafe, metre. Duvar kamerayı içeri çeker." }),
  pivotHeight: num({ default: 1.45, min: 0, max: 10, step: 0.05, hint: "Kameranın etrafında döndüğü noktanın ayaklardan yüksekliği, metre." }),
  fov: fov(60),
  lookSensitivity: sensitivity(0.003),
  pitchMinDeg: num({ default: -65.9, min: -89, max: 89, step: 0.1, label: "Pitch Min (°)", hint: "Kameranın en aşağı bakışı, derece." }),
  pitchMaxDeg: num({ default: 37.2, min: -89, max: 89, step: 0.1, label: "Pitch Max (°)", hint: "Kameranın en yukarı bakışı, derece." }),
  startPitchDeg: num({ default: -12.6, min: -89, max: 89, step: 0.1, label: "Start Pitch (°)", hint: "Kontrol başladığında ve araçtan inince kameranın eğimi, derece." }),
  probeRadius,
  faceMovement: bool({ default: true, hint: "Karakter yürüdüğü yöne döner." }),
  enterVehicles: bool({ default: true, hint: "Interact tuşu yakındaki sürülebilir araca bindirir." }),
}, { label: "Third Person Controller", hint: "Karakteri arkadan izleyen kamerayla, kameraya göre yürütür." });

export const FirstPersonController = defineComponent("forge.firstPersonController", 1, {
  eyeHeight: num({ default: 1.62, min: 0, max: 5, step: 0.01, hint: "Ayaktayken göz yüksekliği, metre." }),
  crouchedEyeHeight: num({ default: 1, min: 0, max: 5, step: 0.01, hint: "Çömelince göz yüksekliği, metre." }),
  crouchTransitionSeconds: num({ default: 0.1, min: 0, max: 2, step: 0.01, hint: "Göz yüksekliğinin ayakta ve çömelik arasında geçiş süresi, saniye." }),
  fov: fov(64),
  lookSensitivity: sensitivity(0.0022),
  stickLookSpeed: num({ default: 2.2, min: 0, max: 20, step: 0.1, hint: "Gamepad çubuğu tam itildiğinde dönüş hızı, radyan/saniye." }),
  pitchLimitDeg: num({ default: 85.9, min: 1, max: 89.9, step: 0.1, label: "Pitch Limit (°)", hint: "Yukarı ve aşağı en büyük bakış açısı, derece." }),
  enterVehicles: bool({ default: false, hint: "Interact tuşu yakındaki sürülebilir araca bindirir." }),
}, { label: "First Person Controller", hint: "Göz hizasından bakış, yürüme, zıplama ve çömelme. Silah ve view model sunumu oyundadır." });

export const VehicleController = defineComponent("forge.vehicleController", 1, {
  cameraDistance: num({ default: 6.4, min: 0, max: 50, slider: [0, 20], step: 0.1, hint: "Sürüş kamerasının aracın arkasındaki mesafesi, metre." }),
  pivotHeight: num({ default: 1.2, min: 0, max: 10, step: 0.05, hint: "Kameranın etrafında döndüğü noktanın araç merkezinden yüksekliği, metre." }),
  entryPitchDeg: num({ default: -19.5, min: -89, max: 89, step: 0.1, label: "Entry Pitch (°)", hint: "Araca binince kameranın eğimi, derece." }),
  fov: fov(60),
  lookSensitivity: sensitivity(0.003),
  pitchMinDeg: num({ default: -65.9, min: -89, max: 89, step: 0.1, label: "Pitch Min (°)", hint: "Kameranın en aşağı bakışı, derece." }),
  pitchMaxDeg: num({ default: 37.2, min: -89, max: 89, step: 0.1, label: "Pitch Max (°)", hint: "Kameranın en yukarı bakışı, derece." }),
  probeRadius,
  followHeading: bool({ default: true, hint: "Araç dönünce kamera da onunla döner." }),
  farCameraDistance: num({ default: 13, min: 0, max: 100, slider: [0, 40], step: 0.1, hint: "Uzak takip kamerasının aracın arkasındaki mesafesi, metre. C tuşu kameralar arasında geçer." }),
  cockpitEye: vec3({ default: [0.35, 1.25, 0.2], min: -50, max: 50, hint: "Kabin içi kamerasının araç uzayındaki konumu (x sol, y yukarı, z ileri), metre." }),
  cockpitFov: fov(75),
  bumperEye: vec3({ default: [0, 0.7, 2.4], min: -50, max: 50, hint: "Tampon kamerasının araç uzayındaki konumu (x sol, y yukarı, z ileri), metre." }),
  bumperFov: fov(80),
  interiorLookYawDeg: num({ default: 120, min: 0, max: 180, step: 1, label: "Interior Look Yaw (°)", hint: "Kabin içi ve tampon kameralarında fareyle sağa ve sola en çok bakılan açı, derece." }),
  interiorLookPitchDeg: num({ default: 50, min: 0, max: 89, step: 1, label: "Interior Look Pitch (°)", hint: "Kabin içi ve tampon kameralarında fareyle yukarı ve aşağı en çok bakılan açı, derece." }),
}, { label: "Vehicle Controller", hint: "Sürüş kamerası: takip, uzak takip, kabin içi ve tampon. C tuşu sırayla geçer. Sürüş girdisi Vehicle bileşeninin Player Input ayarındadır; Interact araçtan indirir." });

export const TopDownCamera = defineComponent("forge.topDownCamera", 1, {
  yawDeg: num({ default: 0, min: -180, max: 180, step: 1, label: "Yaw (°)", hint: "Kameranın sabit pusula yönü; 0 = -Z'ye bakar." }),
  pitchDeg: num({ default: 39, min: 5, max: 90, step: 0.5, label: "Pitch (°)", hint: "Kameranın aşağı eğimi; 90 tam tepeden." }),
  fov: fov(44),
  startDistance: num({ default: 27, min: 0.1, max: 1000, step: 0.5, hint: "Başlangıçta kameranın odak noktasına uzaklığı, metre." }),
  minDistance: num({ default: 10, min: 0.1, max: 1000, step: 0.5, hint: "En yakın yakınlaştırma, metre." }),
  maxDistance: num({ default: 60, min: 0.1, max: 5000, step: 0.5, hint: "En uzak uzaklaştırma, metre." }),
  zoomPerNotch: num({ default: 0.15, min: 0, max: 1, step: 0.01, hint: "Tekerleğin bir çentiğinin mesafeye eklediği oran." }),
  edgeMargin: num({ default: 0.04, min: 0, max: 0.5, step: 0.005, hint: "İmlecin kaydırdığı ekran kenarı bandı, ekranın oranı; 0 kapalı." }),
  panSpeedNear: num({ default: 14, min: 0, max: 500, step: 0.5, hint: "En yakındayken kaydırma hızı, metre/saniye." }),
  panSpeedFar: num({ default: 45, min: 0, max: 2000, step: 0.5, hint: "En uzaktayken kaydırma hızı, metre/saniye." }),
}, { label: "Top Down Camera", hint: "Tepeden kamera: WASD ve ekran kenarıyla kaydırma, tekerlekle yakınlaştırma. Aktörün konumu odak noktasıdır." });

export const LocomotionAnimation = defineComponent("forge.locomotionAnimation", 1, {
  mesh: text({ default: "body", hint: "Klipleri oynatılacak Skeletal Mesh bileşeninin anahtarı." }),
  idleClip: text({ default: "Idle_Loop", hint: "Dururken oynatılan klip." }),
  walkClip: text({ default: "Walk_Loop", hint: "Yürürken oynatılan klip." }),
  walkSpeed: num({ default: 1.6, min: 0.01, max: 50, step: 0.1, hint: "Yürüme klibinin tam oynadığı hız, metre/saniye." }),
  sprintClip: text({ default: "Sprint_Loop", hint: "Koşarken oynatılan klip; boşsa yok." }),
  sprintSpeed: num({ default: 5.5, min: 0.01, max: 50, step: 0.1, hint: "Koşu klibinin tam oynadığı hız, metre/saniye." }),
  airborneClip: text({ default: "Jump_Loop", hint: "Karakter havadayken oynatılan klip; boşsa yok." }),
  smoothing: num({ default: 12, min: 0, max: 60, step: 0.5, hint: "Ölçülen hızın yumuşatılması; büyük değer daha çabuk tepki verir." }),
}, { label: "Locomotion Animation", hint: "Aktörün yatay hızına göre durma, yürüme ve koşu kliplerini harmanlar." });

export const GameModeAsset = defineJsonAssetType("forge.gameMode", 1, {
  suffix: ".gamemode.json",
  fields: {
    pawn: assetRef({ assetType: "forge.actorClass", hint: "Oyuncunun ele aldığı aktör sınıfı; denetleyici bileşenini taşır." }),
    startTag: text({ hint: "Doğuş için kullanılan Player Start etiketi; boşsa ilk Player Start." }),
    usePlacedPawn: bool({ default: true, hint: "Level'da Player işaretli bir karakter varsa yenisi doğmaz, o ele alınır." }),
  },
}, { label: "Game Mode", hint: "Oyuncu piyonunu ve doğuş yerini seçer; World Settings > Game Mode ile level'a bağlanır." });

export type ThirdPersonControllerData = ComponentData<typeof ThirdPersonController>;
export type FirstPersonControllerData = ComponentData<typeof FirstPersonController>;
export type VehicleControllerData = ComponentData<typeof VehicleController>;
export type TopDownCameraData = ComponentData<typeof TopDownCamera>;
export type LocomotionAnimationData = ComponentData<typeof LocomotionAnimation>;
export type GameModeData = FieldValues<typeof GameModeAsset.json.fields>;
