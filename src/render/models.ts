import { Mesh, type Group, type MeshStandardMaterial } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import hand from "./right.glb" with { type: "file" };
import body from "./signer.glb" with { type: "file" };
import lightHand from "./right-lite.glb" with { type: "file" };
import lightBody from "./signer-lite.glb" with { type: "file" };

type Connection = { saveData?: boolean; effectiveType?: string; downlink?: number };

export function canUpgrade(connection: Connection | undefined, previewMs: number) {
  if (connection?.saveData || ["slow-2g", "2g", "3g"].includes(connection?.effectiveType ?? "")) return false;
  // The 1.5 MB preview doubles as a bandwidth sample on browsers without Network Information.
  return connection?.downlink != null ? connection.downlink >= 3 : previewMs < 3800;
}

async function load(url: string, signal?: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Model download failed (${response.status})`);
  return (await new GLTFLoader().parseAsync(await response.arrayBuffer(), "")).scene;
}

export async function loadModels(sheet: boolean) {
  const start = performance.now();
  const full = () => Promise.all([load(hand), load(body)] as const);
  if (sheet) return { models: await full() };

  const preview = await Promise.all([load(lightHand), load(lightBody)] as const).catch(() => null);
  if (!preview) return { models: await full() };

  const elapsed = performance.now() - start;
  return { models: preview, upgrade: (signer: Group) => upgrade(signer, elapsed) };
}

function upgrade(signer: Group, previewMs: number) {
  const connection = (navigator as Navigator & { connection?: Connection & EventTarget }).connection;
  let pending: AbortController | undefined;

  async function update() {
    if (!navigator.onLine || !canUpgrade(connection, previewMs)) {
      pending?.abort();
      pending = undefined;
      return;
    }
    if (pending) return;
    const controller = pending = new AbortController();
    try {
      const models = await Promise.all([load(hand, controller.signal), load(body, controller.signal)]);
      if (controller.signal.aborted) return;

      // Both clones share geometry. Keep the live bones, visibility and camera intact.
      const retired = new Set<Mesh["geometry"]>();
      const materials = new Set<MeshStandardMaterial>();
      signer.traverse((node) => {
        if (!(node instanceof Mesh) || !node.name) return;
        const replacement = models[0].getObjectByName(node.name) ?? models[1].getObjectByName(node.name);
        if (replacement instanceof Mesh) {
          retired.add(node.geometry);
          node.geometry = replacement.geometry;
          materials.add(node.material);
          node.material = replacement.material;
        }
      });
      retired.forEach(geometry => geometry.dispose());
      for (const material of materials) {
        material.map?.dispose();
        material.normalMap?.dispose();
        material.dispose();
      }
      connection?.removeEventListener("change", update);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    } catch {
      controller.abort();
      if (pending === controller) pending = undefined;
    }
  }

  connection?.addEventListener("change", update);
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  void update();
}
