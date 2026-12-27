import { useRef } from "react";
import { PixelRatio, View, type ViewStyle } from "react-native";
import { Canvas, type CanvasRef } from "react-native-webgpu";
import type { Surface } from "./render/scene";

/** The native drawing surface, handed over once it has a size. */
export function Stage({ onSurface, style }: { onSurface(surface: Surface): void; style?: ViewStyle }) {
  const ref = useRef<CanvasRef>(null);
  const done = useRef(false);
  return (
    <View
      style={style}
      onLayout={() => {
        if (done.current) return;
        done.current = true;
        requestAnimationFrame(() => {
          const context = ref.current!.getContext("webgpu")!;
          onSurface({ canvas: context.canvas, context, pixelRatio: PixelRatio.get() });
        });
      }}
    >
      <Canvas ref={ref} style={{ flex: 1 }} android={{ opaque: false }} />
    </View>
  );
}
