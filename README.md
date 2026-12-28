<p align="center">
  <img src="assets/icon.png" width="88" alt="">
</p>
<h1 align="center">Signa</h1>
<p align="center">
  Type or speak a phrase and watch a 3D signer perform it in<br>
  Mexican Sign Language (LSM) or American Sign Language (ASL).
</p>
<p align="center">
  <a href="https://signa.cesargdm.com/?text=hola%20gracias"><strong>Try LSM in Spanish</strong></a> ·
  <a href="https://signa.cesargdm.com/en?text=hello%20thank%20you"><strong>Try ASL in English</strong></a> ·
  <a href="assets/readme/signa.mp4">Watch the video</a>
</p>
<p align="center">
  <a href="https://signa.cesargdm.com/en?text=hello%20thank%20you">
    <img src="assets/readme/signa.gif" width="800" alt="Signa highlights “hello” and “thank you” in turn as the 3D signer demonstrates each in ASL.">
  </a>
</p>

Browse the [LSM dictionary](https://signa.cesargdm.com/lsm) or [ASL dictionary](https://signa.cesargdm.com/asl) to practice a single sign. Slow down playback, switch angles or zoom in on the hand.

Signa runs on the web, iOS and Android with Expo. Signing works offline, including on the web after the first visit.

> Experimental. No sign has been reviewed by Deaf signers. It is not a substitute for a human interpreter.

## What it covers

- LSM: the alphabet, numbers 1–999,999, over 1,500 cited base signs (from _Manos con voz_ and the CDMX LSM dictionary), sense-verified WordNet synonyms, and Spanish morphological lemmatization (verb conjugations, enclitics, plurals and gender). Everything else is fingerspelled.
- ASL: the alphabet, numbers 0–999,999, over 2,400 cited base signs and multi-word phrases (from ASL-LEX 2.0 and Lifeprint), ~3,200 SignBank and sense-verified WordNet synonyms, and English morphological lemmatization and contraction expansion. Everything else is fingerspelled.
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

| Path             | What                                                     |
| ---------------- | -------------------------------------------------------- |
| `src/core/`      | Sign model, hand posing, arm reach, text to timeline     |
| `src/languages/` | One file of signs per language                           |
| `src/render/`    | three.js signer (WebGPU, WebGL 2 in browsers without it) |
| `src/app.tsx`    | The screen, shared by the three platforms                |

A sign is data: a handshape, where the palm and fingers face, a place on the body and a movement. See `src/languages/lsm.ts`.

## Sources

- LSM signs were transcribed from _Manos con voz. Diccionario de Lengua de Señas Mexicana_ (Libre Acceso / CONAPRED, 2011) and _Diccionario de Lengua de Señas Mexicana de la Ciudad de México_ (Gobierno de la Ciudad de México / Cruz Aldrete et al., 2017). Spanish synonym links use the [Multilingual Central Repository (MCR 3.0)](http://adimen.si.ehu.es/web/MCR/) ([CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)). The dictionaries are not included here and this repository's license does not cover them.
- ASL word and phrase signs were transcribed from [ASL-LEX 2.0](https://osf.io/zpha4/) (Sehyr, Z. S., Caselli, N., Cohen-Goldberg, A. M., & Emmorey, K., 2021, _Behavior Research Methods_, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), with numbers from [ASL University / Lifeprint](https://www.lifeprint.com/asl101/pages-signs/n/numbers.htm) and English synonym links from [Princeton WordNet 3.0](https://wordnet.princeton.edu/). Phonological codes were adapted into 3D keyframes for this rig.
- `src/render/signer.glb` uses the [MakeHuman base mesh and young male and female morph targets](https://github.com/makehumancommunity/makehuman/tree/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data) for the head and neck ([CC0 1.0](https://www.makehumancommunity.org/about/license.html)). The [MakeHuman system assets](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html) (CC0 1.0) supply the adapted face textures (young_caucasian_male and young_caucasian_female2), brown iris, eyebrow008 and eyebrow002, eyelashes01 and the shirt mesh, ambient occlusion and normal map from male_casualsuit06. Only the shirt is included from the outfit. Both heads, shirt weights, collar and fit were adapted for the signer.
- `src/render/right.glb` adapts `dist/profiles/generic-hand/right.glb` from [WebXR Input Profiles assets 1.0.20](https://www.npmjs.com/package/@webxr-input-profiles/assets/v/1.0.20) (MIT, copyright 2019 Amazon). Subdivision, wrist shaping, skin weights and vertex colors preserve the original skeleton. The hand file embeds the MIT notice.
- `signer.glb`, `right.glb`, `signer-lite.glb` and `right-lite.glb` are simplified and quantized with [meshoptimizer](https://github.com/zeux/meshoptimizer) (MIT) and WebP textures (standard glTF 2.0, no WebAssembly decoder required). Their respective source licenses and credits above apply.
- The hairstyles, hair and hand textures and vertex colors were generated for this project and share its [PolyForm Noncommercial 1.0.0 license](https://polyformproject.org/licenses/noncommercial/1.0.0).
- Sign-to-text uses [MediaPipe Tasks Vision 1.5.0](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/1.5.0) (Apache 2.0, license and notices included in the build). The browser loads Google's [Hand Landmarker float16 v1](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) on demand.
- `src/reader/poses.json` contains normalized hand measurements derived from Manos Conectadas’ LSM lessons [A–J](https://www.youtube.com/watch?v=_2CzOezakFM), [K–Q](https://www.youtube.com/watch?v=eOlrS8B3yOA) and [R–Z](https://www.youtube.com/watch?v=c3QUnaSYRfI), and [ASL Alphabets by YJ Colors](https://www.youtube.com/watch?v=QYUj5CVjFac) ([CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)), and [ASL fingerspelling alphabet by Daniel Parks](https://www.youtube.com/watch?v=XjvAwVhIb7o) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Each template is the median of scaled landmark offsets and distances from frames showing a held letter. Videos are excluded from the repository.
- Rendering: [three.js](https://threejs.org) (MIT).

## License

[PolyForm Noncommercial 1.0.0](LICENSE.md): free to use, change and share for noncommercial purposes. Commercial use needs written permission.
