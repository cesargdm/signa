# En Señas (text-to-sign)

Type or speak and a 3D signer signs it, in Mexican Sign Language (LSM) or American Sign Language (ASL).

**Demo:** https://ensenas.cesargdm.com

One Expo app for the web, iOS and Android. Signing works offline: on the web after the first visit.

> Experimental. No sign has been reviewed by Deaf signers. It is not a substitute for a human interpreter.

## What it covers

- LSM: the alphabet, numbers 1–10 and about 240 words (food, animals, house, family, calendar, colours, body, pronouns and common verbs). Everything else is fingerspelled.
- ASL: the alphabet, written from general knowledge and not checked against a source.
- Speech to sign: the system recognizer on iOS and Android, on the device when the language is installed; the Web Speech API in browsers (Chrome, Edge, Safari), which may send the audio to its servers and needs a connection. Signing is slower than speech, so phrases queue.
- Text can be read aloud with the system voice.
- Not yet: facial expression, sign language grammar (text is signed word by word).

## Run it

Needs [Bun](https://bun.sh).

```sh
bun install
bun run dev       # web
bun run ios       # development build, needs Xcode
bun run android   # development build, needs the Android SDK
```

URL parameters: `text`, `lang=asl`, `view=quarter|side|own`, `close` (zoom on the signing hand), `sheet` (every sign side by side, for review; add `only=food`, `animals`, `house`, `family`, `school` or `other` for one group), `debug` (show what the recognizer reports). Web only; `sheet` renders in the browser.

```sh
bun test
bun run typecheck
bun run deploy   # Cloudflare Workers, maintainer only
```

## Layout

| Path | What |
|---|---|
| `src/core/` | Sign model, hand posing, arm reach, text to timeline |
| `src/languages/` | One file of signs per language |
| `src/render/` | three.js signer (WebGPU, WebGL 2 in browsers without it) |
| `src/app.tsx` | The screen, shared by the three platforms |

A sign is data: a handshape, where the palm and fingers face, a place on the body and a movement. See `src/languages/lsm.ts`.

## Sources

- LSM signs were transcribed from *Manos con voz. Diccionario de Lengua de Señas Mexicana* (Libre Acceso / CONAPRED, 2011). The dictionary is not included here and this repository's license does not cover it.
- `src/render/signer.glb` uses the [MakeHuman base mesh and young male and female morph targets](https://github.com/makehumancommunity/makehuman/tree/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data) for the head and neck ([CC0 1.0](https://www.makehumancommunity.org/about/license.html)). The [MakeHuman system assets](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html) (CC0 1.0) supply the adapted face textures (young_caucasian_male and young_caucasian_female2), brown iris, eyebrow008 and eyebrow002, eyelashes01, short02 and long01 hair and the shirt mesh, ambient occlusion and normal map from male_casualsuit06. Only the shirt is included from the outfit. Both heads, hairstyles, shirt weights, collar and fit were adapted for the signer.
- `src/render/right.glb` adapts `dist/profiles/generic-hand/right.glb` from [WebXR Input Profiles assets 1.0.20](https://www.npmjs.com/package/@webxr-input-profiles/assets/v/1.0.20) (MIT, copyright 2019 Amazon). Subdivision, wrist shaping, skin weights and vertex colors preserve the original skeleton. The hand file embeds the MIT notice.
- `signer-lite.glb` and `right-lite.glb` are reduced meshes of the same assets, generated with [meshoptimizer 1.1.1](https://github.com/zeux/meshoptimizer) (MIT). Their respective source licenses and credits above apply.
- The hand skin texture and vertex colors were generated for this project and share its [PolyForm Noncommercial 1.0.0 license](https://polyformproject.org/licenses/noncommercial/1.0.0).
- Sign-to-text uses [MediaPipe Tasks Vision 1.5.0](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/1.5.0) (Apache 2.0, license and notices included in the build). The browser loads Google's [Hand Landmarker float16 v1](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) on demand.
- `src/reader/poses.json` contains normalized hand measurements derived from Manos Conectadas’ LSM lessons [A–J](https://www.youtube.com/watch?v=_2CzOezakFM), [K–Q](https://www.youtube.com/watch?v=eOlrS8B3yOA) and [R–Z](https://www.youtube.com/watch?v=c3QUnaSYRfI), and [ASL Alphabets by YJ Colors](https://www.youtube.com/watch?v=QYUj5CVjFac) ([CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)), and [ASL fingerspelling alphabet by Daniel Parks](https://www.youtube.com/watch?v=XjvAwVhIb7o) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Each template is the median of scaled landmark offsets and distances from frames showing a held letter. Videos are excluded from the repository.
- Rendering: [three.js](https://threejs.org) (MIT).

## License

[PolyForm Noncommercial 1.0.0](LICENSE.md): free to use, change and share for noncommercial purposes. Commercial use needs written permission.
