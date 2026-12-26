# text-to-sign

Bun, TypeScript, three.js. `bun test`, `bun run typecheck` and `bun run build` must pass.

- Sign data lives in `src/languages/`. Never invent a sign: transcribe it from a cited source and say so in the file.
- Don't edit sign data to hide a model or rig problem.
- `src/core/rig.ts` expects the 25 WebXR hand joint names and the current bind axes.
- Contact points and arm lengths in `src/core/body.ts` are measured against the figure in `src/render/figure.ts`.
- Tests don't see how a sign looks. After any visual change, compare `?sheet` and `?sheet&lang=asl` before and after.
- Never commit dictionary pages or photos.
