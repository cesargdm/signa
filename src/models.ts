import { Asset } from "expo-asset";
import { File } from "expo-file-system";
import { Platform } from "react-native";
import hand from "./render/right.glb";
import figure from "./render/signer.glb";

async function read(module: number) {
  const asset = await Asset.fromModule(module).downloadAsync();
  if (Platform.OS !== "web") return new File(asset.localUri!).arrayBuffer();
  return (await fetch(asset.uri)).arrayBuffer();
}

export const loadModels = async () => {
  const [a, b] = await Promise.all([read(hand), read(figure)]);
  return { hand: a, figure: b };
};
