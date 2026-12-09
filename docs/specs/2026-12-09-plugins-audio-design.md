# Plugins de audio para Revenge — diseño

## Para qué
El usuario usa un segundo Discord en Android con Revenge y quiere dos cosas que la app no trae:
1. **Descargar notas de voz y audios** que le mandan.
2. **Enviar un archivo de audio como nota de voz de verdad**, que también se vea como nota de voz en PC, no como un archivo.

## Objetivos
- Plugin **Descargar Audio**: al mantener pulsado un mensaje con una nota de voz o un audio adjunto, el menú muestra las opciones "Descargar audio" y "Copiar enlace del audio".
- Plugin **Audio como Nota de Voz**: si adjuntas **un solo archivo de audio sin texto** con el "+" de siempre y lo envías, sale como nota de voz real. Lleva el flag de nota de voz, la duración y la forma de onda en la petición que se manda a Discord. Así se ve como nota de voz en cualquier cliente.
- Que se instalen pegando una URL en Revenge, como cualquier otro plugin.

## Fuera de alcance
- Cambiar el botón del micrófono (opción A, descartada por el usuario).
- Convertir el audio a otro formato dentro del móvil, salvo que la prueba con el grabador nativo de Discord salga bien (ver Diseño).
- Grabar audio.

## Lo que lo haría un fracaso aunque "funcione"
- Que en PC siga llegando como archivo.
- Que convierta en nota de voz audios que el usuario quería mandar como archivo normal, sin una forma de evitarlo.
- Que rompa el envío normal de mensajes o archivos.

## Restricciones
- Revenge "clásico", el que instala Revenge Manager: los plugins son un `manifest.json` más un JS que se carga desde una URL.
- En el móvil no hay `AudioContext`, así que no se puede decodificar el audio para sacar la forma de onda real.
- Formato: un audio que no sea Ogg Opus se envía igual, pero **no se escucha en iPhone**. En Android y PC sí. Los audios de WhatsApp (`.opus`) ya son Ogg Opus.

## Enfoques considerados
- **A) Toque corto en el micrófono abre el selector de archivos.** Es lo que pidió al principio, pero depende de localizar el botón del micrófono en el código de Discord y es frágil ante actualizaciones. **Descartado por el usuario.**
- **B) Adjuntar con el "+" y convertir al enviar.** **Elegido.** Usa el flujo normal de adjuntar y solo toca la petición de envío, que es lo más estable.
- C) Copiar Custom Voice Messages tal cual. Descartado: en PC llega como archivo, porque solo cambia los datos locales y no la petición.

## Diseño
**Audio como Nota de Voz**
- Detecta la subida de un archivo de audio (como hace Custom Voice Messages con `uploadLocalFiles`/`CloudUpload`). Lee el archivo local y calcula la duración:
  - `.ogg`/`.opus`: la exacta, sacada de la última posición de granule entre 48000.
  - `.mp3`: estimada a partir del bitrate de la cabecera.
  - Resto de formatos: estimada por tamaño. Si no hay forma de calcularla, un valor por defecto.
- Intercepta el `POST /channels/:id/messages` (como RealVoiceMessage y Vencord). Si el mensaje lleva exactamente 1 adjunto de audio y no tiene texto, le añade `flags |= 8192`, `duration_secs` y `waveform`.
- Forma de onda: genérica, aunque variada a partir de los bytes del archivo para que no todas sean iguales.
- **Nombre del archivo** (petición del usuario): se envía como `voice-message.<ext>`, igual que las notas de voz de Discord (`voice-message.ogg`). La extensión real se mantiene (`.ogg` para ogg/opus, `.mp3` para mp3…), porque poner `.ogg` a un MP3 puede impedir que se reproduzca.
- **Convertir todo a Opus** (petición del usuario): **no se promete**. En el móvil, el JavaScript de los plugins no tiene WebAssembly ni decodificadores de audio, y un codificador Opus en JS puro sería demasiado lento. La única vía viable es reutilizar el grabador nativo que Discord ya usa para las notas de voz, si es que expone algo que sirva para convertir. Eso se investiga en el móvil del usuario como una prueba aparte, cuando los dos plugins ya funcionen. Si no hay forma, los archivos que no sean Opus se envían tal cual.
- **Para enviarlo como archivo normal:** escribir cualquier texto en el mensaje. Además, hay un interruptor en los ajustes del plugin para desactivarlo.

**Descargar Audio**
- Se engancha al menú de pulsación larga (`MessageLongPressActionSheet`), igual que Custom Voice Messages. Solo aparece en mensajes que tienen una nota de voz o un adjunto con `content_type` de audio.
- "Descargar audio" usa la propia función de descarga de Discord (`downloadMediaAsset`). Si con audio no funciona, se buscará otro método durante las pruebas.
- "Copiar enlace del audio" copia la URL del adjunto.

**Código y publicación**
- JavaScript plano, sin paso de compilación (como RealVoiceMessage), con la API global de `vendetta`.
- Una carpeta en `F:\Proyectos\revenge-audio-plugins` con un plugin por subcarpeta. Se publica en GitHub Pages en la cuenta del usuario, y la URL de cada plugin es la que se pega en Revenge.
- Pruebas: las funciones que calculan la duración llevan tests en Node. Lo demás se prueba en el móvil del usuario. Durante el desarrollo se puede servir el plugin desde el PC por la red local, para no tener que publicar cada cambio.

## Decisiones que quedan para quien lo construya
- Los nombres exactos de los módulos internos de Discord, que se verifican en el móvil durante las pruebas.
- La posición de las opciones dentro del menú de pulsación larga.
