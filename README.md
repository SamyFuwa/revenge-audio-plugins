# Plugins de audio para Revenge

Dos plugins para [Revenge](https://github.com/revenge-mod) (cliente modificado de Discord en móvil).

## Audio como Nota de Voz

Adjunta un solo audio sin escribir texto y se envía como una nota de voz real (archivo `voice-message.<ext>`). Si escribes texto, se manda como archivo normal. Se puede activar o desactivar con el interruptor en los ajustes del plugin.

En canales sin permiso de notas de voz el audio se manda como archivo normal.

Aviso: los audios que no son Ogg Opus no se escuchan en iPhone.

## Descargar Audio

Mantén pulsado un mensaje con audio y aparecen **Descargar audio** y **Copiar enlace del audio**.

## Instalación

Ajustes → Revenge → Plugins → **+** → pega la URL:

- Audio como Nota de Voz: `https://samyfuwa.github.io/revenge-audio-plugins/plugins/audio-as-voice/`
- Descargar Audio: `https://samyfuwa.github.io/revenge-audio-plugins/plugins/download-audio/`

## Theme FuwaTalk

Theme con la estética de FuwaTalk VR: rosa, lavanda y celeste sobre morado noche, con el mismo fondo degradado.

Ajustes → Revenge → Themes → **+** → pega la URL:

- `https://samyfuwa.github.io/revenge-audio-plugins/themes/fuwatalk/theme.json`

Se genera con `python tools/make-fuwatalk-theme.py` (necesita Pillow).

## Desarrollo

- `npm test` ejecuta los tests.
- `npm run hash` actualiza el hash de cada `manifest.json`. Ejecútalo siempre tras cambiar un `index.js`, o Revenge no recargará el plugin.

## Aviso

Los mods de cliente incumplen los Términos del Servicio de Discord. Úsalos bajo tu responsabilidad.
