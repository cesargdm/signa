import {
  BackSide,
  BoxGeometry,
  Color,
  DataTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  LinearFilter,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  RepeatWrapping,
  RGBAFormat,
  Scene,
  Spherical,
  SRGBColorSpace,
  Texture,
  Vector3,
  WebGPURenderer,
} from "three/webgpu";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { loadLegs } from "../models";
import { SHOULDER } from "../core/body";
import { FOREARM, type Skeleton } from "../core/rig";
import type { MotionStep } from "../core/motion";
import type { JointName } from "../core/types";
import type { renderProfile } from "./models";
import { phraseAspect } from "./framing";
import { createCottonRoughnessTexture, createDenimBumpTexture } from "./cloth";
import { createFigure, portraitSkin, SLEEVE_REST } from "./figure";
import { createForearm } from "./forearm";
import { createTrail } from "./trail";

const STANDING = new Vector3(0, -0.45, 0);
const BODY = new Vector3(0, 0.08, 0);
const WAIST_Y = -0.34;
/** The narrowest frame, as width over height, that still holds the signing space. */
const MIN_ASPECT = 0.85;

/** Where the camera looks from. "own" is what signers see of their own hands. */
export const VIEWS = {
  front: [0, 0.01, 1],
  full: [0, 0, 1],
  quarter: [-0.7, 0.15, 0.7],
  side: [-1, 0.05, 0],
  own: [0, 0.55, -1],
} satisfies Record<string, [number, number, number]>;
export type View = keyof typeof VIEWS;

/** A canvas to draw on. Native canvases come with their context and must be presented. */
export type Surface = { canvas: any; context?: any; pixelRatio: number };

/** Deterministic 2D hash for seamless procedural skin pore/grain textures. */
function hash2(x: number, y: number, period: number) {
  const xi = ((x % period) + period) % period;
  const yi = ((y % period) + period) % period;
  let n = (xi * 374761393 + yi * 668265263) ^ 0x5bf03635;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function createSkinTextures() {
  const size = 128;
  const albedo = new Uint8Array(size * size * 4);
  const bump = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Silky, ultra-subtle organic skin grain matching hand_skin.webp (never noisy sandpaper).
      const med =
        (hash2(x >> 1, y >> 1, size >> 1) +
          hash2((x + 1) >> 1, y >> 1, size >> 1) +
          hash2(x >> 1, (y + 1) >> 1, size >> 1) +
          hash2((x + 1) >> 1, (y + 1) >> 1, size >> 1)) *
        0.25;
      const coarse =
        (hash2(x >> 3, y >> 3, size >> 3) +
          hash2((x + 4) >> 3, y >> 3, size >> 3) +
          hash2(x >> 3, (y + 4) >> 3, size >> 3) +
          hash2((x + 4) >> 3, (y + 4) >> 3, size >> 3)) *
        0.25;
      const soft = (coarse - 0.5) * 0.022 + (med - 0.5) * 0.014;
      const idx = (y * size + x) * 4;
      const base = 254;
      albedo[idx] = MathUtils.clamp(Math.round(base * (1 + soft)), 244, 255);
      albedo[idx + 1] = MathUtils.clamp(Math.round(base * (1 + soft * 0.9)), 243, 255);
      albedo[idx + 2] = MathUtils.clamp(Math.round(base * (1 + soft * 0.85)), 242, 255);
      albedo[idx + 3] = 255;

      const h = MathUtils.clamp(Math.round(128 + (med - 0.5) * 26 + (coarse - 0.5) * 18), 0, 255);
      bump[idx] = bump[idx + 1] = bump[idx + 2] = h;
      bump[idx + 3] = 255;
    }
  }
  const map = new DataTexture(albedo, size, size, RGBAFormat);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.minFilter = map.magFilter = LinearFilter;
  map.needsUpdate = true;

  const bumpMap = new DataTexture(bump, size, size, RGBAFormat);
  bumpMap.wrapS = bumpMap.wrapT = RepeatWrapping;
  bumpMap.minFilter = bumpMap.magFilter = LinearFilter;
  bumpMap.needsUpdate = true;

  return { map, bumpMap };
}

/** Grounded radial contact shadow for full-body standing mode. */
function createContactShadow() {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x / (size - 1)) * 2 - 1;
      const dy = (y / (size - 1)) * 2 - 1;
      const r = Math.hypot(dx * 0.85, dy * 1.15);
      const a = Math.max(0, 1 - MathUtils.smoothstep(r, 0.1, 1));
      const idx = (y * size + x) * 4;
      data[idx] = 4;
      data[idx + 1] = 7;
      data[idx + 2] = 13;
      data[idx + 3] = Math.round(a * a * 165);
    }
  }
  const tex = new DataTexture(data, size, size, RGBAFormat);
  tex.minFilter = tex.magFilter = LinearFilter;
  tex.needsUpdate = true;
  const mesh = new Mesh(
    new PlaneGeometry(0.82, 0.48),
    new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.visible = false;
  return mesh;
}

/** Procedural warm-neutral studio cyclorama for natural skin wrap, eye catchlights, and soft hair sheen. */
function createStudioEnvironment(renderer: WebGPURenderer) {
  const envScene = new Scene();
  const room = new Mesh(new BoxGeometry(10, 8, 10), new MeshBasicMaterial({ color: 0x7a7f8a, side: BackSide }));
  envScene.add(room);

  const panel = (w: number, h: number, color: number, intensity: number, pos: [number, number, number]) => {
    const c = new Color(color).multiplyScalar(intensity);
    const mesh = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: c }));
    mesh.position.set(...pos);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
  };
  // Soft warm key softbox (upper-front-left -> natural corneal catchlight)
  panel(3.2, 2.4, 0xfff7f0, 2.4, [-3.4, 2.2, 3.8]);
  // Broad warm-neutral fill card on the right
  panel(4.2, 3.2, 0xf2f0ee, 1.35, [4.2, 0.8, 2.6]);
  // Soft overhead daylight strip
  panel(3.8, 1.6, 0xf7f9ff, 1.35, [0, 3.8, 0.4]);
  // Soft neutral-daylight rear-right hair/shoulder rim strip (avoids cool blue tint on dark hair)
  panel(2.2, 3.8, 0xf2f4fa, 1.75, [3.0, 1.8, -4.0]);
  // Warm skin bounce floor
  panel(4.5, 3.5, 0xffeae0, 0.95, [0, -3.4, 1.6]);

  const pmrem = new PMREMGenerator(renderer);
  const target = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return target.texture;
}

/** Natural idle blink (~every 4.3s, 190ms organic closure). */
function idleBlink(seconds: number) {
  if (seconds <= 0) return 0;
  const period = 4.3;
  const phase = seconds % period;
  if (phase < 3.9 || phase > 4.09) return 0;
  const u = (phase - 3.9) / 0.19;
  return Math.sin(Math.min(1, u) * Math.PI) ** 1.6;
}

export async function createSignerScene(
  { canvas, context, pixelRatio }: Surface,
  models: { hand: ArrayBuffer; figure: ArrayBuffer },
  profile: ReturnType<typeof renderProfile>,
) {
  const renderer = new WebGPURenderer({ canvas, context, antialias: !profile.lite, alpha: true });
  await renderer.init();
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 0.96;
  renderer.setPixelRatio(Math.min(pixelRatio, profile.maxPixelRatio));
  // The app draws the background, so it follows light and dark mode.
  renderer.setClearColor(0, 0);

  const scene = new Scene();
  try {
    scene.environment = createStudioEnvironment(renderer);
  } catch {
    // Fallback gracefully on minimal backends where PMREM isn't supported.
  }

  const camera = new PerspectiveCamera(26, 1, 0.01, 10);
  camera.position.set(0, 0.1, 1.75);
  const centre = BODY.clone();
  camera.lookAt(centre);

  scene.add(new HemisphereLight(0xf5f8ff, 0xfff0e8, 1.35));
  const sun = new DirectionalLight(0xfff9f4, 2.18);
  sun.position.set(-0.84, 0.52, 1.05);
  sun.castShadow = true;
  sun.shadow.mapSize.set(profile.shadowSize, profile.shadowSize);
  Object.assign(sun.shadow.camera, { left: -0.55, right: 0.55, top: 0.55, bottom: -0.55, near: 0.5, far: 2.8 });
  sun.shadow.normalBias = 0.0017;
  sun.shadow.intensity = 0.48;
  sun.shadow.radius = 4.2;
  scene.add(sun);

  const rim = new DirectionalLight(0xf6f7fc, 0.52);
  rim.position.set(0.95, 0.65, -1.0);
  scene.add(rim);

  const bounce = new DirectionalLight(0xffebe0, 0.26);
  bounce.position.set(0.5, -0.4, 0.8);
  scene.add(bounce);

  const loader = new GLTFLoader();
  // React Native can't build a Blob from bytes, so GLTFLoader can't read the embedded images there.
  // react-native-webgpu decodes the bytes directly. Only native canvases come with a context.
  if (context) {
    loader.register((parser) => {
      parser.loadImageSource = async (index: number) => {
        const bytes = await parser.getDependency("bufferView", parser.json.images[index].bufferView);
        const texture = new Texture(await createImageBitmap(bytes));
        texture.needsUpdate = true;
        return texture;
      };
      return { name: "embedded-images" };
    });
  }
  const [gltf, body] = await Promise.all([loader.parseAsync(models.hand, ""), loader.parseAsync(models.figure, "")]);
  const skinTex = createSkinTextures();
  const cottonRoughness = createCottonRoughnessTexture();
  const denimBump = createDenimBumpTexture();
  const figure = createFigure(body.scene, profile.lite ? 1 : 2, cottonRoughness);
  const skinBase = new Color(0xb98166);
  const handBase = new Color(0.84, 0.91, 1.0);
  const skin = new MeshStandardMaterial({
    color: skinBase.clone(),
    emissive: 0x25120d,
    roughness: 0.65,
    envMapIntensity: 0.28,
    map: skinTex.map,
    bumpMap: skinTex.bumpMap,
    bumpScale: 0.00018,
    vertexColors: true,
  });

  const bind = {} as Skeleton;
  gltf.scene.traverse((node) => {
    if (node instanceof Mesh) node.frustumCulled = false;
    if (node.type !== "Bone") return;
    bind[node.name as JointName] = { position: node.position.clone(), quaternion: node.quaternion.clone() };
  });

  const trail = createTrail();
  const signer = new Group();
  // Pivot the upper body at the waist so torso lean, roll, and breathing keep hand-to-body contacts exact.
  const upperPivot = new Group();
  upperPivot.position.y = WAIST_Y;
  const upperBody = new Group();
  upperBody.position.y = -WAIST_Y;
  upperBody.add(figure.scene);
  upperPivot.add(upperBody);
  const shadowDisc = createContactShadow();
  signer.add(upperPivot, shadowDisc);
  scene.add(signer, trail.line);

  const spine = body.scene.getObjectByName("Spine");
  const handMaterials = new Set<MeshStandardMaterial>();
  function tuneHandMaterials(root: Object3D) {
    root.traverse((node) => {
      if (node instanceof Mesh && node.material instanceof MeshStandardMaterial) {
        node.material.roughness = 0.65;
        node.material.envMapIntensity = 0.28;
        handMaterials.add(node.material);
      }
    });
  }

  // Both arms are built as right arms; mirroring the group makes the left one.
  function createArm(mirrored: boolean) {
    const mesh = clone(gltf.scene);
    tuneHandMaterials(mesh);
    const hand = new Group();
    hand.add(mesh);
    const wrist = mesh.getObjectByName("wrist")!;
    const forearm = createForearm(skin);
    const sleeve = body.scene.getObjectByName(mirrored ? "LeftSleeve" : "RightSleeve")!;
    const sleeveBind = sleeve.position.clone();
    const rest = new Vector3(mirrored ? SLEEVE_REST.x : -SLEEVE_REST.x, SLEEVE_REST.y, 0).normalize();
    const side = new Group();
    side.add(hand, forearm.mesh);
    if (mirrored) side.scale.x = -1;
    upperBody.add(side);
    const bones = (Object.keys(bind) as JointName[]).map((name) => [name, mesh.getObjectByName(name)!] as const);
    const wristOffset = new Vector3();
    const along = new Vector3();
    const sleeveDir = new Vector3();
    const liveShoulder = new Vector3();

    let smoothRaise = 0;
    let smoothProtract = 0;
    const armPos = new Vector3();
    const armElbow = new Vector3();

    return {
      hand,
      update(state: MotionStep["state"]["hand"], breathLift: number, counterDrop = 0, dt = 0, breathFloat = 0) {
        for (let i = 0; i < bones.length; i++) {
          const [name, bone] = bones[i]!;
          const j = state.joints[name];
          bone.position.copy(j.position);
          bone.quaternion.copy(j.quaternion);
        }
        // Subtle organic breath float on both resting and mid-space arms so holds never freeze like plastic.
        const isRest = state.position.y < -0.3;
        armPos.copy(state.position);
        armElbow.copy(state.elbow);
        if (breathFloat) {
          if (isRest) {
            armPos.y += breathFloat * 0.003;
            armPos.z += breathFloat * 0.002;
            armElbow.y += breathFloat * 0.0025;
          } else if (state.position.y < 0.16) {
            armPos.y += breathFloat * 0.0011;
            armElbow.y += breathFloat * 0.0018;
          }
        }
        // Rotate about the wrist.
        hand.quaternion.copy(state.rotation);
        wristOffset.copy(bind.wrist.position).applyQuaternion(state.rotation);
        hand.position.subVectors(armPos, wristOffset);
        along.copy(FOREARM).applyQuaternion(state.rotation);

        // Clavicle elevation & protraction follow arm height and forward reach with soft natural inertia.
        const targetRaise =
          MathUtils.smoothstep(armElbow.y, SHOULDER.y - 0.16, SHOULDER.y + 0.04) * 0.65 +
          MathUtils.smoothstep(armPos.y, SHOULDER.y + 0.06, SHOULDER.y + 0.28) * 0.35;
        const targetProtract =
          MathUtils.smoothstep(armElbow.z, 0.02, 0.18) * 0.6 + MathUtils.smoothstep(armPos.x, -0.08, 0.08) * 0.4;
        const alpha = dt > 0 ? 1 - Math.exp(-14 * Math.min(dt, 0.05)) : 1;
        smoothRaise += (targetRaise - smoothRaise) * alpha;
        smoothProtract += (targetProtract - smoothProtract) * alpha;
        const raise = smoothRaise;
        const protract = smoothProtract;
        const liftY = raise * 0.014 + breathLift - counterDrop * (1 - raise);
        const shrugX = raise * 0.004;
        const pushZ = protract * 0.011;

        liveShoulder.set(SHOULDER.x + shrugX, SHOULDER.y + liftY, SHOULDER.z + pushZ);
        sleeve.position.set(sleeveBind.x + (mirrored ? -shrugX : shrugX), sleeveBind.y + liftY, sleeveBind.z + pushZ);

        const tilt = forearm.update(armPos, along, armElbow, state.rotation, body.scene.visible, female, liveShoulder);
        wrist.quaternion.premultiply(tilt);
        // Keep the cuff aligned with the upper arm while dampening extreme upward tilt so the shoulder cap stays smooth.
        sleeveDir.subVectors(armElbow, liveShoulder).normalize();
        if (sleeveDir.x > -0.22) {
          sleeveDir.x = -0.22 + (sleeveDir.x + 0.22) * 0.5;
          sleeveDir.normalize();
        }
        if (mirrored) sleeveDir.x *= -1;
        sleeveDir.lerp(rest, 0.14 * raise).normalize();
        sleeve.quaternion.setFromUnitVectors(rest, sleeveDir);
        return { raise, protract };
      },
    };
  }

  // Shares of the canvas that controls cover at the top and bottom.
  let covered = { top: 0, bottom: 0 };
  let lastW = 0;
  let lastH = 0;
  let layoutDirty = true;
  const _target = new Vector3();
  const _offset = new Vector3();
  const _trailPoint = new Vector3();
  const _orbitVec = new Vector3();
  const _around = new Spherical();
  const dominant = createArm(false);
  const other = createArm(true);
  signer.traverse((node) => {
    if (node instanceof Mesh && node !== shadowDisc) node.castShadow = node.receiveShadow = !node.material.transparent;
  });

  let legs: Group | undefined;
  let pending: Promise<void> | undefined;
  let female = false;
  let activeLang = "lsm";
  let full = false;
  let framing = "body";
  let phrase: readonly MotionStep[] = [];

  function applySkinTone() {
    const { gain } = portraitSkin(female ? "female" : "male", activeLang);
    // Scale both forearm and hand in linear space by the exact same gain so the wrist seam stays invisible.
    skin.color.copy(skinBase).multiplyScalar(gain);
    for (const mat of handMaterials) mat.color.copy(handBase).multiplyScalar(gain);
  }

  function fitLegs() {
    if (!legs) return;
    legs.getObjectByName("FemaleLegs")!.visible = female;
    legs.getObjectByName("MaleLegs")!.visible = !female;
    shadowDisc.position.y = female ? -1.224 : -1.34;
  }

  let lastLiveSeconds = 0;
  let smoothTorsoTurn = 0;
  let smoothTorsoPitch = 0;
  let smoothTorsoRoll = 0;
  let smoothHeadTurn = 0;
  let smoothHeadPitch = 0;
  let smoothHeadRoll = 0;

  return {
    bind,
    setFace(face: string, language = "lsm") {
      figure.setFace(face, language);
      female = face === "female";
      activeLang = language;
      applySkinTone();
      fitLegs();
    },
    prepareFullBody() {
      pending ??= loadLegs()
        .then((bytes) => loader.parseAsync(bytes, ""))
        .then(({ scene: legScene }) => {
          legs = legScene;
          legs.traverse((node) => {
            if (node instanceof Mesh && node.material instanceof MeshStandardMaterial) {
              node.material.roughness = 0.9;
              node.material.envMapIntensity = 0.36;
              node.material.bumpMap = denimBump;
              node.material.bumpScale = 0.0012;
              node.castShadow = node.receiveShadow = true;
            }
          });
          fitLegs();
          signer.add(legs);
        })
        .catch((error) => {
          pending = undefined;
          throw error;
        });
      return pending;
    },
    /** Swaps in finer meshes, keeping the live bones, visibility and camera. */
    async refine(finer: { hand: ArrayBuffer; figure: ArrayBuffer }) {
      const [a, b] = await Promise.all([loader.parseAsync(finer.hand, ""), loader.parseAsync(finer.figure, "")]);
      // Clones share geometry.
      const retired = new Set<Mesh["geometry"]>();
      const materials = new Set<MeshStandardMaterial>();
      handMaterials.clear();
      signer.traverse((node) => {
        if (!(node instanceof Mesh) || !node.name) return;
        const replacement = a.scene.getObjectByName(node.name) ?? b.scene.getObjectByName(node.name);
        if (replacement instanceof Mesh) {
          retired.add(node.geometry);
          node.geometry = replacement.geometry;
          materials.add(node.material);
          node.material = replacement.material;
          if (a.scene.getObjectByName(node.name) && node.material instanceof MeshStandardMaterial) {
            node.material.roughness = 0.65;
            node.material.envMapIntensity = 0.28;
            handMaterials.add(node.material);
          }
        }
      });
      figure.retireShirt(retired);
      applySkinTone();
      retired.forEach((geometry) => geometry.dispose());
      for (const material of materials) {
        material.map?.dispose();
        material.normalMap?.dispose();
        material.dispose();
      }
    },
    /** Frames the signer in what the controls floating over the canvas leave free. */
    cover(top: number, bottom: number) {
      if (covered.top === top && covered.bottom === bottom) return;
      covered = { top, bottom };
      layoutDirty = true;
    },
    frame(steps: readonly MotionStep[]) {
      phrase = steps;
      layoutDirty = true;
    },
    look(view: View) {
      layoutDirty = true;
      if (view === "full" && !legs) return;
      full = view === "full";
      // From inside the signer the body would be in the way, and the light comes from behind them.
      const own = view === "own";
      body.scene.visible = !own;
      sun.position.z = own ? -1.15 : 1.15;
      rim.position.z = own ? 1.05 : -1.05;
      const length = camera.position.distanceTo(centre);
      camera.position
        .set(...VIEWS[view])
        .setLength(length)
        .add(centre);
    },
    /** Drag to look around a handshape; a full height turns once around. */
    orbit(dx: number, dy: number) {
      _around.setFromVector3(_orbitVec.subVectors(camera.position, centre));
      const turn = (2 * Math.PI) / canvas.clientHeight;
      _around.theta -= dx * turn;
      _around.phi -= dy * turn;
      _around.makeSafe();
      camera.position.setFromSpherical(_around).add(centre);
    },
    render(
      {
        state,
        torsoTurn,
        torsoPitch = 0,
        torsoRoll = 0,
        headTurn,
        headPitch = 0,
        headRoll = 0,
        browLift = 0,
        gazeX = 0,
        gazeY = 0,
        blink,
      }: Pick<MotionStep, "state" | "torsoTurn" | "headTurn"> &
        Partial<
          Pick<MotionStep, "torsoPitch" | "torsoRoll" | "headPitch" | "headRoll" | "browLift" | "gazeX" | "gazeY">
        > & {
          blink: number;
        },
      closeUp = false,
      liveSeconds = 0,
      recordTrail = true,
    ) {
      // Subtle living breathing, idle micro-sway, and natural periodic blink (disabled when liveSeconds === 0, e.g. ?sheet).
      const alive = liveSeconds > 0 && !closeUp;
      const breath = alive ? 0.5 + 0.5 * Math.sin(liveSeconds * 1.48) : 0;
      const swayYaw = alive ? Math.sin(liveSeconds * 0.62) * 0.45 : 0;
      const swayRoll = alive ? Math.sin(liveSeconds * 0.47 + 1.1) * 0.35 : 0;
      const microGazeX = alive ? Math.sin(liveSeconds * 0.85) * 0.12 : 0;
      const microGazeY = alive ? Math.cos(liveSeconds * 0.55) * 0.08 : 0;
      const totalBlink = alive ? Math.max(blink, idleBlink(liveSeconds)) : blink;
      const totalTorsoTurn = torsoTurn + swayYaw;

      if (spine) {
        spine.position.y = breath * 0.0024;
        spine.scale.set(1 + breath * 0.005, 1 + breath * 0.003, 1 + breath * 0.011);
      }

      const dt = liveSeconds > 0 && lastLiveSeconds > 0 ? Math.max(0, liveSeconds - lastLiveSeconds) : 0;
      lastLiveSeconds = liveSeconds;

      // Smooth live upper-body & head inertia so posture shifts glide organically instead of snapping rigidly.
      const bodyAlpha = closeUp || dt <= 0 || dt > 0.25 ? 1 : 1 - Math.exp(-15 * Math.min(dt, 0.05));
      const targetTorsoPitch = torsoPitch + (alive ? (breath - 0.5) * 0.35 : 0);
      const targetTorsoRoll = torsoRoll + swayRoll;
      const targetHeadTurn = headTurn - swayYaw * 0.5;
      const targetHeadPitch = headPitch + (alive ? (breath - 0.5) * 0.5 : 0);
      const targetHeadRoll = headRoll - swayRoll * 0.4;
      smoothTorsoTurn += (totalTorsoTurn - smoothTorsoTurn) * bodyAlpha;
      smoothTorsoPitch += (targetTorsoPitch - smoothTorsoPitch) * bodyAlpha;
      smoothTorsoRoll += (targetTorsoRoll - smoothTorsoRoll) * bodyAlpha;
      smoothHeadTurn += (targetHeadTurn - smoothHeadTurn) * bodyAlpha;
      smoothHeadPitch += (targetHeadPitch - smoothHeadPitch) * bodyAlpha;
      smoothHeadRoll += (targetHeadRoll - smoothHeadRoll) * bodyAlpha;

      figure.animateFace(
        totalBlink,
        smoothTorsoTurn,
        smoothHeadTurn,
        smoothHeadPitch,
        smoothHeadRoll,
        browLift,
        gazeX + microGazeX,
        gazeY + microGazeY,
      );

      const breathLift = breath * 0.0028;
      const breathFloat = alive ? breath - 0.5 : 0;
      const dom = dominant.update(state.hand, breathLift, 0, dt, breathFloat);
      const oth = other.update(state.other, breathLift, dom.raise * 0.004, dt, breathFloat);
      figure.updateCloth({
        raiseR: dom.raise,
        raiseL: oth.raise,
        protractR: dom.protract,
        protractL: oth.protract,
        torsoTurn: smoothTorsoTurn,
        torsoPitch: smoothTorsoPitch,
        torsoRoll: smoothTorsoRoll,
        breath,
        dt,
      });

      signer.rotation.y = state.view * MathUtils.DEG2RAD;
      upperPivot.rotation.set(
        smoothTorsoPitch * MathUtils.DEG2RAD,
        smoothTorsoTurn * MathUtils.DEG2RAD,
        smoothTorsoRoll * MathUtils.DEG2RAD,
        "YXZ",
      );

      if (legs) {
        legs.visible = !closeUp && body.scene.visible;
        legs.rotation.y = 0;
      }
      shadowDisc.visible = Boolean(full && legs && !closeUp && body.scene.visible);

      const mode = closeUp ? "hand" : full ? "standing" : "body";
      const standing = mode === "standing";
      _offset.subVectors(camera.position, centre).normalize();
      const target = closeUp
        ? (() => {
            // Rotate the focus around the waist pivot so close-up framing tracks upperBody's exact world transform.
            _target.copy(state.focus);
            _target.y -= WAIST_Y;
            _target.applyQuaternion(upperPivot.quaternion);
            _target.y += WAIST_Y;
            return _target.applyQuaternion(signer.quaternion);
          })()
        : standing
          ? STANDING
          : _target.copy(BODY);
      // In profile the hands extend in front of the torso, toward the edge of the frame.
      const sideView = MathUtils.smoothstep(Math.abs(_offset.x), 0, 0.85);
      if (mode === "body" && body.scene.visible) target.z = 0.165 * sideView;
      _offset.multiplyScalar(closeUp ? 0.72 : standing ? 4.25 : 1.75);
      centre.copy(target);
      camera.position.addVectors(target, _offset);
      camera.lookAt(target);

      const { clientWidth: w, clientHeight: h } = canvas;
      if (w !== lastW || h !== lastH || layoutDirty || mode !== framing) {
        if (w !== lastW || h !== lastH) renderer.setSize(w, h, false);
        framing = mode;
        lastW = w;
        lastH = h;
        layoutDirty = false;
        camera.aspect = w / h;
        const free = Math.max(0.3, 1 - covered.top - covered.bottom);
        let width = standing ? 0.55 : MIN_ASPECT;
        if (mode === "body" && body.scene.visible) {
          width = Math.max(MIN_ASPECT + 0.11 * sideView, phraseAspect(camera, phrase, bind.wrist.position));
        }
        camera.zoom = Math.min(free, camera.aspect / width);
        camera.setViewOffset(w, h, 0, (h * (covered.bottom - covered.top)) / 2, w, h);
      }
      if (state.trail) {
        if (recordTrail) {
          dominant.hand.updateWorldMatrix(true, false);
          trail.add(_trailPoint.copy(state.hand.joints[state.trail].position).applyMatrix4(dominant.hand.matrixWorld));
        }
      } else trail.clear();
      renderer.render(scene, camera);
      context?.present?.();
    },
  };
}
