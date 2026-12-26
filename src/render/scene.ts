import {
  DirectionalLight,
  Group,
  HemisphereLight,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import handUrl from "@webxr-input-profiles/assets/dist/profiles/generic-hand/right.glb" with { type: "file" };
import { solveElbow } from "../core/body";
import { FOREARM, type Skeleton } from "../core/rig";
import type { HandState, SignerState } from "../core/timeline";
import type { JointName } from "../core/types";
import { createFigure, createUpperArm } from "./figure";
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

export async function createSignerScene(canvas: HTMLCanvasElement) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setPixelRatio(devicePixelRatio);
  renderer.setClearColor(0xeef1f5);

  const scene = new Scene();
  const camera = new PerspectiveCamera(26, 1, 0.01, 10);
  camera.position.set(0, 0.1, 1.75);
  // Drag to look around a handshape.
  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(BODY);
  controls.enableZoom = false;
  controls.enablePan = false;
  controls.update();
  scene.add(new HemisphereLight(0xffffff, 0x8a7a70, 1.6));
  const sun = new DirectionalLight(0xffffff, 1.8);
  sun.position.set(0.5, 0.8, 1);
  scene.add(sun);
  const fill = new DirectionalLight(0xffffff, 0.7);
  fill.position.set(-0.8, -0.2, 0.6);
  scene.add(fill);

  const gltf = await new GLTFLoader().loadAsync(handUrl);
  const skin = new MeshStandardMaterial({ color: 0xc98f70, roughness: 0.65 });
  gltf.scene.traverse((node) => {
    if (node instanceof Mesh) {
      node.material = skin;
      node.frustumCulled = false;
    }
  });

  const bind = {} as Skeleton;
  gltf.scene.traverse((node) => {
    if (node.type !== "Bone") return;
    bind[node.name as JointName] = { position: node.position.clone(), quaternion: node.quaternion.clone() };
  });

  const shirt = new MeshStandardMaterial({ color: 0x2f3d52, roughness: 0.9 });
  const trail = createTrail();
  const signer = new Group();
  const figure = createFigure(skin, shirt);
  signer.add(figure);
  scene.add(signer, trail.line);

  // Both arms are built as right arms; mirroring the group makes the left one.
  function createArm(mirrored: boolean) {
    const mesh = clone(gltf.scene);
    const hand = new Group();
    hand.add(mesh);
    const forearm = createForearm(skin);
    const upper = createUpperArm(skin, shirt);
    const side = new Group();
    side.add(hand, forearm.mesh, upper.group);
    if (mirrored) side.scale.x = -1;
    signer.add(side);
    const bones = (Object.keys(bind) as JointName[]).map((name) => [name, mesh.getObjectByName(name)!] as const);

    return {
      hand,
      clothes: upper.clothes,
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
        forearm.update(state.position, along, elbow, state.rotation);
        upper.update(elbow);
      },
    };
  }

  const dominant = createArm(false);
  const other = createArm(true);

  return {
    bind,
    look(view: View) {
      // From inside the signer the body would be in the way, and the light comes from behind them.
      const own = view === "own";
      figure.visible = !own;
      for (const part of [...dominant.clothes, ...other.clothes]) part.visible = !own;
      sun.position.z = own ? -1 : 1;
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
