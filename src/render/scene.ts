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
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { loadModels } from "./models";
import { SHOULDER, solveElbow } from "../core/body";
import { FOREARM, type Skeleton } from "../core/rig";
import type { HandState, SignerState } from "../core/timeline";
import type { JointName } from "../core/types";
import { createFigure } from "./figure";
import { createForearm } from "./forearm";
import { createTrail } from "./trail";

const BODY = new Vector3(0, 0.08, 0);

/** Where the camera looks from. "own" is what signers see of their own hands. */
export const VIEWS = {
  front: [0, 0.01, 1],
  quarter: [-0.7, 0.15, 0.7],
  side: [-1, 0.05, 0],
  own: [0, 0.55, -1],
} satisfies Record<string, [number, number, number]>;
export type View = keyof typeof VIEWS;

export async function createSignerScene(canvas: HTMLCanvasElement, sheet: boolean) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setPixelRatio(devicePixelRatio);
  // The page draws the background, so it follows light and dark mode.
  renderer.setClearColor(0, 0);

  const scene = new Scene();
  const camera = new PerspectiveCamera(26, 1, 0.01, 10);
  camera.position.set(0, 0.1, 1.75);
  // Drag to look around a handshape.
  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(BODY);
  controls.enableZoom = false;
  controls.enablePan = false;
  controls.update();
  scene.add(new HemisphereLight(0xffffff, 0xbaafae, 1.25));
  const sun = new DirectionalLight(0xfff6ef, 2.24);
  sun.position.set(-0.65, 0.85, 1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -0.55, right: 0.55, top: 0.55, bottom: -0.55, near: 0.5, far: 2.5 });
  sun.shadow.normalBias = 0.0014;
  sun.shadow.intensity = 0.52;
  sun.shadow.radius = 3;
  scene.add(sun);
  const fill = new DirectionalLight(0xe7efff, 0.72);
  fill.position.set(0.8, 0.1, 0.6);
  const rim = new DirectionalLight(0xfff4e8, 1.75);
  rim.position.set(0.5, 0.7, -1);
  scene.add(fill, rim);

  const { models: [handModel, body], upgrade } = await loadModels(sheet);
  const figure = createFigure(body);
  const skin = new MeshStandardMaterial({ color: 0xc88866, roughness: 0.65 });

  const bind = {} as Skeleton;
  handModel.traverse((node) => {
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
    const mesh = clone(handModel);
    const hand = new Group();
    hand.add(mesh);
    const forearm = createForearm(skin);
    const sleeve = body.getObjectByName(mirrored ? "LeftSleeve" : "RightSleeve")!;
    const rest = new Vector3(mirrored ? 0.568 : -0.568, -0.823, 0).normalize();
    const side = new Group();
    side.add(hand, forearm.mesh);
    if (mirrored) side.scale.x = -1;
    signer.add(side);
    const bones = (Object.keys(bind) as JointName[]).map((name) => [name, mesh.getObjectByName(name)!] as const);

    return {
      hand,
      update(state: HandState) {
        for (const [name, bone] of bones) {
          bone.position.copy(state.joints[name].position);
          bone.quaternion.copy(state.joints[name].quaternion);
        }
        // Rotate about the wrist.
        hand.quaternion.copy(state.rotation);
        hand.position.copy(state.position).sub(bind.wrist.position.clone().applyQuaternion(state.rotation));
        const along = FOREARM.clone().applyQuaternion(state.rotation);
        const elbow = solveElbow(state.position, along);
        forearm.update(state.position, along, elbow, state.rotation, body.visible);
        const axis = elbow.sub(SHOULDER).normalize();
        if (mirrored) axis.x *= -1;
        sleeve.quaternion.setFromUnitVectors(rest, axis);
      },
    };
  }

  const dominant = createArm(false);
  const other = createArm(true);
  signer.traverse((node) => {
    if (node instanceof Mesh) node.castShadow = node.receiveShadow = !node.material.transparent;
  });
  if (upgrade) requestAnimationFrame(() => requestAnimationFrame(() => upgrade(signer)));

  return {
    bind,
    setFace: figure.setFace,
    look(view: View) {
      // From inside the signer the body would be in the way, and the light comes from behind them.
      const own = view === "own";
      body.visible = !own;
      sun.position.z = own ? -1 : 1;
      rim.position.z = -sun.position.z;
      const length = camera.position.distanceTo(controls.target);
      camera.position.set(...VIEWS[view]).setLength(length).add(controls.target);
    },
    render(state: SignerState, closeUp = false) {
      dominant.update(state.hand);
      other.update(state.other);
      signer.rotation.y = state.view * MathUtils.DEG2RAD;
      signer.updateMatrixWorld(true);

      const target = closeUp ? state.focus.clone().applyQuaternion(signer.quaternion) : BODY;
      const offset = camera.position.clone().sub(controls.target).setLength(closeUp ? 0.72 : 1.75);
      controls.target.copy(target);
      camera.position.copy(target).add(offset);
      camera.lookAt(target);

      const { clientWidth: w, clientHeight: h } = canvas;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (state.trail) {
        trail.add(state.hand.joints[state.trail].position.clone().applyMatrix4(dominant.hand.matrixWorld), w, h);
      } else trail.clear();
      renderer.render(scene, camera);
    },
  };
}
