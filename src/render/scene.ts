import {
  DirectionalLight,
  Group,
  HemisphereLight,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Texture,
  Vector3,
  Spherical,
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
import { createFigure } from "./figure";
import { createForearm } from "./forearm";
import { createTrail } from "./trail";

const STANDING = new Vector3(0, -0.45, 0);
const BODY = new Vector3(0, 0.08, 0);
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
  renderer.setPixelRatio(Math.min(pixelRatio, profile.maxPixelRatio));
  // The app draws the background, so it follows light and dark mode.
  renderer.setClearColor(0, 0);

  const scene = new Scene();
  const camera = new PerspectiveCamera(26, 1, 0.01, 10);
  camera.position.set(0, 0.1, 1.75);
  const centre = BODY.clone();
  camera.lookAt(centre);
  scene.add(new HemisphereLight(0xfffcfa, 0xffe6dc, 1.52));
  const sun = new DirectionalLight(0xfff9f5, 2.1);
  sun.position.set(-0.74, 0.59, 1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(profile.shadowSize, profile.shadowSize);
  Object.assign(sun.shadow.camera, { left: -0.55, right: 0.55, top: 0.55, bottom: -0.55, near: 0.5, far: 2.5 });
  sun.shadow.normalBias = 0.0018;
  sun.shadow.intensity = 0.55;
  sun.shadow.radius = 4;
  scene.add(sun);
  const fill = new DirectionalLight(0xe5efff, 0.69);
  fill.position.set(0.8, 0.1, 0.6);
  const rim = new DirectionalLight(0xfff4eb, 1.75);
  rim.position.set(0.65, 0.58, -1);
  scene.add(fill, rim);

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
  const figure = createFigure(body.scene);
  const skin = new MeshStandardMaterial({ color: 0xc88866, emissive: 0x341b12, roughness: 0.58, vertexColors: true });

  const bind = {} as Skeleton;
  gltf.scene.traverse((node) => {
    if (node instanceof Mesh) node.frustumCulled = false;
    if (node.type !== "Bone") return;
    bind[node.name as JointName] = { position: node.position.clone(), quaternion: node.quaternion.clone() };
  });

  const trail = createTrail();
  const signer = new Group();
  signer.add(figure.scene);
  scene.add(signer, trail.line);

  // Both arms are built as right arms; mirroring the group makes the left one.
  function createArm(mirrored: boolean) {
    const mesh = clone(gltf.scene);
    const hand = new Group();
    hand.add(mesh);
    const wrist = mesh.getObjectByName("wrist")!;
    const forearm = createForearm(skin);
    const sleeve = body.scene.getObjectByName(mirrored ? "LeftSleeve" : "RightSleeve")!;
    const rest = new Vector3(mirrored ? 0.568 : -0.568, -0.823, 0).normalize();
    const side = new Group();
    side.add(hand, forearm.mesh);
    if (mirrored) side.scale.x = -1;
    signer.add(side);
    const bones = (Object.keys(bind) as JointName[]).map((name) => [name, mesh.getObjectByName(name)!] as const);
    const wristOffset = new Vector3();
    const along = new Vector3();
    const sleeveDir = new Vector3();

    return {
      hand,
      update(state: MotionStep["state"]["hand"]) {
        for (let i = 0; i < bones.length; i++) {
          const [name, bone] = bones[i]!;
          const j = state.joints[name];
          bone.position.copy(j.position);
          bone.quaternion.copy(j.quaternion);
        }
        // Rotate about the wrist.
        hand.quaternion.copy(state.rotation);
        wristOffset.copy(bind.wrist.position).applyQuaternion(state.rotation);
        hand.position.subVectors(state.position, wristOffset);
        along.copy(FOREARM).applyQuaternion(state.rotation);
        const { elbow } = state;
        const tilt = forearm.update(state.position, along, elbow, state.rotation, body.scene.visible);
        wrist.quaternion.premultiply(tilt);
        // Follow the upper arm closely while softening inward armpit collapse and extreme shoulder twist.
        sleeveDir.subVectors(elbow, SHOULDER).normalize();
        if (sleeveDir.x > -0.22) sleeveDir.x = -0.22 + (sleeveDir.x + 0.22) * 0.5;
        if (mirrored) sleeveDir.x *= -1;
        sleeveDir.lerp(rest, 0.08).normalize();
        sleeve.quaternion.setFromUnitVectors(rest, sleeveDir);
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
    if (node instanceof Mesh) node.castShadow = node.receiveShadow = !node.material.transparent;
  });

  let legs: Group | undefined;
  let pending: Promise<void> | undefined;
  let female = false;
  let full = false;
  let framing = "body";
  let phrase: readonly MotionStep[] = [];

  function fitLegs() {
    if (!legs) return;
    legs.getObjectByName("FemaleLegs")!.visible = female;
    legs.getObjectByName("MaleLegs")!.visible = !female;
  }

  return {
    bind,
    setFace(face: string, language = "lsm") {
      figure.setFace(face, language);
      female = face === "female";
      fitLegs();
    },
    prepareFullBody() {
      pending ??= loadLegs()
        .then((bytes) => loader.parseAsync(bytes, ""))
        .then(({ scene }) => {
          legs = scene;
          fitLegs();
          body.scene.add(legs);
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
      signer.traverse((node) => {
        if (!(node instanceof Mesh) || !node.name) return;
        const replacement = a.scene.getObjectByName(node.name) ?? b.scene.getObjectByName(node.name);
        if (replacement instanceof Mesh) {
          retired.add(node.geometry);
          node.geometry = replacement.geometry;
          materials.add(node.material);
          node.material = replacement.material;
        }
      });
      figure.retireShirt(retired);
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
      sun.position.z = own ? -1 : 1;
      rim.position.z = -sun.position.z;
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
    render({ state, torsoTurn, blink }: Pick<MotionStep, "state" | "torsoTurn"> & { blink: number }, closeUp = false) {
      figure.blink(blink);
      dominant.update(state.hand);
      other.update(state.other);
      signer.rotation.y = (state.view + torsoTurn) * MathUtils.DEG2RAD;

      if (legs) {
        legs.visible = !closeUp;
        legs.rotation.y = -torsoTurn * MathUtils.DEG2RAD;
      }
      const mode = closeUp ? "hand" : full ? "standing" : "body";
      const standing = mode === "standing";
      _offset.subVectors(camera.position, centre).normalize();
      const target = closeUp
        ? _target.copy(state.focus).applyQuaternion(signer.quaternion)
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
        dominant.hand.updateWorldMatrix(true, false);
        trail.add(_trailPoint.copy(state.hand.joints[state.trail].position).applyMatrix4(dominant.hand.matrixWorld));
      } else trail.clear();
      renderer.render(scene, camera);
      context?.present?.();
    },
  };
}
