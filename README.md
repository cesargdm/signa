# text-to-sign

Type text and a 3D signer signs it, in Mexican Sign Language (LSM) or American Sign Language (ASL).

**Demo:** https://texttosign.cesargdm.com

> Experimental. No sign has been reviewed by Deaf signers. It is not a substitute for a human interpreter.

## What it covers

- LSM: the alphabet, numbers 1–10 and nine words (mamá, papá, mujer, hombre, cama, casa, libro, escuela, agua). Everything else is fingerspelled.
- ASL: the alphabet, written from general knowledge and not checked against a source.
- Not yet: facial expression, sign language grammar (text is signed word by word), speech input.

## Run it

Needs [Bun](https://bun.sh).

```sh
bun install
bun run dev
```

URL parameters: `text`, `lang=asl`, `view=quarter|side|own`, `close` (zoom on the signing hand), `sheet` (every sign side by side, for review).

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
| `src/render/` | three.js signer |

A sign is data: a handshape, where the palm and fingers face, a place on the body and a movement. See `src/languages/lsm.ts`.

## Sources

- LSM signs were transcribed from *Manos con voz. Diccionario de Lengua de Señas Mexicana* (Libre Acceso / CONAPRED, 2011). The dictionary is not included here and this repository's license does not cover it.
- Hand model: [`@webxr-input-profiles/assets`](https://github.com/immersive-web/webxr-input-profiles) (MIT).
- Rendering: [three.js](https://threejs.org) (MIT).

## License

[PolyForm Noncommercial 1.0.0](LICENSE.md): free to use, change and share for noncommercial purposes. Commercial use needs written permission.
