# Plugins de audio para Revenge — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dos plugins de Revenge: "Audio como Nota de Voz" (un audio adjunto sin texto se envía como nota de voz real) y "Descargar Audio" (opciones de descarga y copiar enlace en el menú de pulsación larga).

**Architecture:** Cada plugin es un `manifest.json` más un `index.js` en JS plano. Revenge lo evalúa como `vendetta=>{return <js>}`, así que el archivo tiene que ser **una sola expresión** (una IIFE) que devuelve `{ onLoad, onUnload, settings }`. La lógica pura (duración, forma de onda, reescritura del cuerpo de la petición) vive dentro de esa IIFE y se exporta también a Node para los tests. Se publica en GitHub Pages.

**Tech Stack:** JS ES2019 sin dependencias, la API global `vendetta` (metro, patcher, plugin.storage, ui), `node --test` para los tests, git y gh.

**Spec:** `docs/specs/2026-12-09-plugins-audio-design.md`

## Global Constraints
- `index.js` = una única expresión IIFE. No usar `import`, `export` ni JSX. React se usa con `vendetta.metro.common.React.createElement`.
- `vendetta` solo se toca dentro de funciones (`onLoad`, patches o `settings`), nunca al evaluar el archivo, para que Node pueda cargarlo en los tests.
- Exportar a Node solo cuando `typeof process === "object" && process.versions && process.versions.node`.
- `manifest.json` lleva `name`, `description`, `authors` (`[{ "name": "SamyFuwa", "id": "0" }]`), `main: "index.js"`, `vendetta.icon` y `hash` (sha256 en hex de `index.js`). Revenge solo actualiza un plugin cuando cambia `hash`.
- Flag de nota de voz: `8192` (`1 << 13`). Nombre del archivo enviado: `voice-message.<ext>`, manteniendo la extensión real.
- Duración por defecto, cuando no se puede calcular: `5` segundos. La forma de onda son 64 bins codificados en base64, con implementación propia (no depender de `btoa`).
- Todo lo que el usuario vea en la interfaz, en español.

## Review Focus
1. Un mensaje con texto y un audio adjunto **no** se toca: se envía como archivo normal. → test en Task 2.
2. Dos o más adjuntos, o un adjunto que no es audio (`.png`): no se toca. → test en Task 2.
3. Un archivo de audio corrupto o vacío: la duración vuelve al valor por defecto, sin lanzar excepción. → test en Task 1.
4. El cuerpo de la petición no es JSON (subida multipart, otro endpoint): se deja pasar sin cambios. → test en Task 2.
5. Interruptor desactivado en los ajustes: no se toca nada. → test en Task 2.

---

### Task 1: Metadatos de audio (duración, forma de onda, base64)

**Files:**
- Create: `plugins/audio-as-voice/index.js`, `package.json` (`{"private":true,"scripts":{"test":"node --test tests/"}}`), `.gitignore`
- Test: `tests/audio-meta.test.js`

**Interfaces:**
- Produces (en `module.exports` del IIFE, solo en Node):
  - `audioDuration(bytes: Uint8Array, ext: string): number | null`. Devuelve segundos, o null si no se puede calcular.
  - `fakeWaveform(bytes: Uint8Array, bins = 64): string`. Devuelve base64.
  - `base64(bytes: Uint8Array): string`
  - `DEFAULT_DURATION = 5`

- [ ] **Step 1: Inicializar el repositorio.** `git init` en `F:\Proyectos\revenge-audio-plugins`, y commit del spec y del plan.
- [ ] **Step 2: Escribir los tests que fallan.** Los fixtures se construyen en el propio test, con helpers para crear páginas Ogg y frames MP3:
  - `ogg opus: (granule - preSkip)/48000`: una página `OpusHead` con preSkip=312 y una última página con granule=480312 → `10`.
  - `ogg vorbis`: un paquete `\x01vorbis` con sampleRate=44100 y un granule final de 441000 → `10`.
  - `mp3 CBR`: ID3v2 de 100 bytes, frame header `FF FB 90 64` (128 kbps, 44.1 kHz) y 160000 bytes de audio → `10` (±0.1).
  - `mp3 con Xing`: 1000 frames a 44.1 kHz MPEG1 L3 → `1000*1152/44100` (±0.01).
  - `wav`: cabecera RIFF con byteRate=88200 y data de 882000 bytes → `10`.
  - `ext desconocida m4a`: devuelve `bytes.length*8/128000`.
  - `vacío o basura` (`new Uint8Array(0)`, 100 bytes aleatorios con ext `ogg`) → `null`, sin lanzar excepción.
  - `fakeWaveform`: es determinista con los mismos bytes, al decodificarla salen 64 bytes, y difiere entre dos entradas distintas.
  - `base64`: `[0,1,2,250,251,252,253]` da el mismo resultado que `Buffer.from(...).toString("base64")`.
- [ ] **Step 3: Ejecutar `npm test`.** Esperado: FAIL (no existe el módulo).
- [ ] **Step 4: Implementar en `index.js`.** Ogg: recorrer las páginas `OggS` y tomar el granule (int64 LE, offset 6) de la última página válida. Opus: pre-skip uint16 LE en el offset 10 del paquete `OpusHead`, y dividir entre 48000. Vorbis: rate uint32 LE en el offset 12 del paquete `\x01vorbis`. MP3: saltar ID3v2 (tamaño syncsafe), parsear el primer header; si hay `Xing` o `Info` con flag de frames, `frames*samplesPerFrame/rate`, y si no, `bytesAudio*8/bitrate`. WAV: tamaño del chunk `data` entre `byteRate`. Forma de onda: dividir los bytes en 64 trozos y usar la media de |b-128| de cada trozo, normalizada a 0..255.
- [ ] **Step 5: Ejecutar `npm test`.** Esperado: PASS.
- [ ] **Step 6: Commit** `feat: metadatos de audio para notas de voz`.

### Task 2: Plugin Audio como Nota de Voz

**Files:**
- Modify: `plugins/audio-as-voice/index.js`
- Create: `plugins/audio-as-voice/manifest.json` (name `"Audio como Nota de Voz"`, icon `"voice_bar_mute_off"`)
- Test: `tests/inject.test.js`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `injectVoiceFlags(bodyStr: string, metaByName: Map<string,{duration:number,waveform:string}>, enabled: boolean): string | null`. Devuelve el JSON nuevo, o null si no hay que tocar nada.
  - `isAudioName(name: string): boolean`. Comprueba si la extensión es `ogg|opus|mp3|m4a|wav|aac|flac|amr|3gp`.
  - `voiceName(name: string): string`, que convierte `"cancion.mp3"` en `"voice-message.mp3"`.
  - `onLoad()`, `onUnload()`, `settings` (componente).

- [ ] **Step 1: Escribir los tests que fallan.**
  - `marca un audio solo`: el body `{content:"",attachments:[{id:"0",filename:"a.mp3",uploaded_filename:"x"}]}` con meta de `a.mp3` = `{duration:12.5,waveform:"QUJD"}` sale con `flags & 8192`, `duration_secs 12.5`, `waveform "QUJD"` y `filename "voice-message.mp3"`.
  - `sin meta usa los valores por defecto`: `duration_secs 5` y una waveform no vacía.
  - `respeta flags previos`: un body con `flags:4` termina con `flags === 4|8192`.
  - Review Focus 1, 2, 4 y 5: con texto `"hola"` → null; con 2 adjuntos → null; con `foto.png` → null; con `"no json"` → null; con `enabled=false` → null.
- [ ] **Step 2: Ejecutar `npm test`.** Esperado: FAIL.
- [ ] **Step 3: Implementar `injectVoiceFlags`, `isAudioName` y `voiceName`.**
- [ ] **Step 4: Ejecutar `npm test`.** Esperado: PASS.
- [ ] **Step 5: Implementar los patches del runtime (no se pueden testear en Node).**
  - Subida: `before` en `uploadLocalFiles` y en `CloudUpload` (con `findByProps`, como Custom Voice Messages), cada uno dentro de un try. Para cada item de audio: renombrar `item.filename` a `voiceName(...)`, leer los bytes con `fetch(item.uri ?? item.originalUri).then(r => r.arrayBuffer())` y guardar `{duration, waveform}` en `metaByName` con la clave del nombre nuevo. Si la lectura falla, no guardar nada (la petición usará los valores por defecto).
  - Envío: envolver `globalThis.fetch` y `XMLHttpRequest.prototype.open/send` como en RealVoiceMessage. Si es un `POST` a `/channels/\d+/messages` con body de tipo string, aplicar `injectVoiceFlags(body, metaByName, storage.enabled)`.
  - `storage.enabled ??= true`. `settings`: un `FormSwitchRow` con el texto "Enviar audios sueltos como nota de voz" y la subetiqueta "Escribe algo en el mensaje para mandarlo como archivo normal".
  - `onUnload`: restaurar `fetch` y XHR, y deshacer los patches.
- [ ] **Step 6: Ejecutar `node -e "require('./plugins/audio-as-voice/index.js')"`.** Esperado: sin errores, lo que confirma que no toca `vendetta` al cargar.
- [ ] **Step 7: Commit** `feat: plugin Audio como Nota de Voz`.

### Task 3: Plugin Descargar Audio

**Files:**
- Create: `plugins/download-audio/index.js`, `plugins/download-audio/manifest.json` (name `"Descargar Audio"`, icon `"ic_download_24px"`)
- Test: `tests/download.test.js`

**Interfaces:**
- Produces: `audioAttachment(message): {url:string, filename:string} | null`. Devuelve el primer adjunto cuyo `content_type` empieza por `audio/`, o cualquier adjunto si `message.flags & 8192`.

- [ ] **Step 1: Escribir los tests que fallan.**
  - Nota de voz (flags 8192 y adjunto `voice-message.ogg`): devuelve su url.
  - Audio mp3 sin flag (`content_type:"audio/mpeg"`): devuelve su url.
  - Imagen: null. Sin adjuntos: null.
- [ ] **Step 2: Ejecutar `npm test`.** Esperado: FAIL.
- [ ] **Step 3: Implementar `audioAttachment` y el patch del menú.** Hacer `before("openLazy", ActionSheet)` cuando el nombre es `MessageLongPressActionSheet`, y luego `after("default")` en la instancia. Insertar dos filas tras el `ButtonRow` (usar `ActionSheetRow` si existe, y `FormRow` si no):
  - "Descargar audio" → `findByProps("downloadMediaAsset").downloadMediaAsset(url, 0)`, con un toast "Descargando audio…". Si lanza un error, toast "No se pudo descargar; copia el enlace".
  - "Copiar enlace del audio" → `clipboard.setString(url)`, con un toast "Enlace copiado".
- [ ] **Step 4: Ejecutar `npm test` y el require en Node.** Esperado: PASS.
- [ ] **Step 5: Commit** `feat: plugin Descargar Audio`.

### Task 4: Hashes y publicación

**Files:**
- Create: `tools/update-hashes.mjs`, `README.md` (en español, con las URLs de instalación)

- [ ] **Step 1: Escribir `tools/update-hashes.mjs`.** Para cada `plugins/*/`, escribe en `manifest.json` el campo `hash = sha256(index.js)`. Añadir `"hash": "node tools/update-hashes.mjs"` a `package.json`.
- [ ] **Step 2: Ejecutar `npm run hash` y después `npm test`.** Esperado: los dos manifest tienen un hash de 64 caracteres hex y los tests pasan.
- [ ] **Step 3: Pedir confirmación al usuario y publicar.** Crear el repositorio público `revenge-audio-plugins` en la cuenta `SamyFuwa` con gh, hacer push y activar Pages desde `main` / root. **Esto publica contenido, así que hay que confirmarlo con el usuario antes.**
- [ ] **Step 4: Comprobar** `curl https://samyfuwa.github.io/revenge-audio-plugins/plugins/audio-as-voice/manifest.json`. Esperado: 200 con el hash. Lo mismo para `download-audio`.
- [ ] **Step 5: Commit** `docs: README y hashes`, y push.

### Task 5: Prueba en el móvil (manual, con el usuario)
- [ ] Instalar los dos plugins desde sus URLs en Revenge.
- [ ] Enviar a otra cuenta un `.opus` de WhatsApp sin texto. Esperado: llega como nota de voz en el móvil **y en el PC**, con el nombre `voice-message.ogg` y una duración correcta.
- [ ] Enviar un `.mp3` sin texto. Esperado: llega como nota de voz y se reproduce en PC.
- [ ] Enviar un `.mp3` con texto. Esperado: llega como archivo normal.
- [ ] Mantener pulsada una nota de voz, "Descargar audio" y comprobar que el archivo aparece en Descargas.
- [ ] Si algo falla: revisar los logs de Revenge (Ajustes → Revenge → Logs), ajustar los nombres de los módulos, `npm run hash`, push y volver a probar.

### Task 6: Prueba de conversión a Opus (spike, solo si las Tasks 1-5 funcionan)
- [ ] Con un plugin de depuración temporal, listar `ReactNative.NativeModules` y las funciones de metro relacionadas con `voice`, `audio`, `record`, `opus` y `transcode` en el móvil del usuario.
- [ ] Si hay algo que convierta un archivo a Ogg Opus, proponer al usuario cómo integrarlo (supone un cambio de diseño). Si no lo hay, dejar documentado que no es posible.
