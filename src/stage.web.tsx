import { createElement } from "react";
import { View, type ViewStyle } from "react-native";
import type { Surface } from "./render/scene";

/** A plain canvas: three uses WebGPU where the browser has it and WebGL 2 where not. */
export function Stage({ onSurface, style }: { onSurface(surface: Surface): void; style?: ViewStyle }) {
  return (
    <View style={style}>
      {createElement("canvas", {
        ref: (canvas: HTMLCanvasElement | null) => {
          if (!canvas || canvas.dataset.ready) return;
          canvas.dataset.ready = "1";
          onSurface({ canvas, pixelRatio: devicePixelRatio });
        },
        "aria-label": "Persona 3D haciendo la seña",
        role: "img",
        style: { position: "absolute", inset: 0, width: "100%", height: "100%" },
      })}
    </View>
  );
}
