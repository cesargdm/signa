import { Asset } from "expo-asset";
import { File } from "expo-file-system";
import { Platform } from "react-native";
import legs from "./render/legs.glb";
import hand from "./render/right.glb";
import lightHand from "./render/right-lite.glb";
import { canUpgrade } from "./render/models";
import figure from "./render/signer.glb";
import lightFigure from "./render/signer-lite.glb";

export type Models = { hand: ArrayBuffer; figure: ArrayBuffer };

async function read(module: number, signal?: AbortSignal) {
  const asset = await Asset.fromModule(module).downloadAsync();
  if (Platform.OS !== "web") return new File(asset.localUri!).arrayBuffer();
  let response = await fetch(asset.uri, { signal });
  // Let a missing preview fall through immediately. New hashed assets can briefly 404 during rollout.
  if (!signal && module !== lightHand && module !== lightFigure) {
    for (const delay of [500, 1500, 4000, 8000]) {
      if (response.status !== 404 || !navigator.onLine) break;
      await new Promise((resolve) => setTimeout(resolve, delay));
      response = await fetch(asset.uri, { cache: "reload" });
    }
  }
  if (!response.ok) throw new Error(`Model download failed (${response.status})`);
  return response.arrayBuffer();
}

export const loadLegs = () => read(legs);

async function pair(a: number, b: number, signal?: AbortSignal): Promise<Models> {
  const [first, second] = await Promise.all([read(a, signal), read(b, signal)]);
  return { hand: first, figure: second };
}

export async function loadModels(lite: boolean, sheet: boolean) {
  if (lite) return { models: await pair(lightHand, lightFigure).catch(() => pair(hand, figure)) };
  if (Platform.OS !== "web" || sheet) return { models: await pair(hand, figure) };
  const start = performance.now();
  const preview = await pair(lightHand, lightFigure).catch(() => null);
  if (!preview) return { models: await pair(hand, figure) };
  const elapsed = performance.now() - start;
  return { models: preview, upgrade: (apply: (models: Models) => Promise<void>) => upgrade(elapsed, apply) };
}

function upgrade(previewMs: number, apply: (models: Models) => Promise<void>) {
  const connection = (navigator as any).connection;
  let pending: AbortController | undefined;

  async function update() {
    if (!navigator.onLine || !canUpgrade(connection, previewMs)) {
      pending?.abort();
      pending = undefined;
      return;
    }
    if (pending) return;
    const controller = (pending = new AbortController());
    try {
      const models = await pair(hand, figure, controller.signal);
      if (controller.signal.aborted) return;
      await apply(models);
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
