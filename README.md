# 🎯 Fogueo

Tiroteo de mentira con la cámara del móvil. Apunta a tus amigos, toca la pantalla para disparar y la tele lleva el marcador.

- **Sin apps ni cuentas:** es una web estática. La tele abre la sala y los móviles se conectan por WebRTC (PeerJS).
- **Detección en el propio móvil:** [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) encuentra a las personas en la imagen. No se envía ninguna imagen a ningún servidor.
- **Puntos:** cabeza 30 · cuerpo 10 · brazos y piernas 5 · eliminación +50.
- **Vida:** 100. Cabeza −50, cuerpo −25, brazos y piernas −10. Al llegar a 0 quedas eliminado 6 segundos y reapareces.

## Cómo sabe a quién le das

Al entrar, cada jugador se hace un selfie de cintura para arriba y el móvil guarda el color de su ropa. Al disparar, el móvil del que dispara mira el color del pecho de la persona a la que apunta y la tele busca, entre todos los demás jugadores, el que tenga la ropa más parecida. A ese le baja la vida, y su móvil se pone rojo y vibra con «¡Ana te ha dado!». Si nadie se parece lo bastante (alguien que no juega), los puntos cuentan pero nadie pierde vida.

Por eso **cada jugador debe llevar un color bien distinto**. La tele avisa con ⚠️ si dos jugadores van de colores parecidos.

## Cómo se juega

1. Abre `tv.html` en la tele o el portátil.
2. Cada jugador escanea el QR con el móvil, escribe su nombre, activa la cámara y se hace el selfie de la ropa.
3. Pulsa **Empezar** en la tele. Tras la cuenta atrás, a disparar hasta que se acabe el tiempo.
4. Al final salen el podio y los premios (mejor puntería, rey de las cabezas, gatillo fácil).

Sin tele: `play.html?solo=1` es una práctica de un minuto.

En el móvil: 10 balas por cargador, recarga automática al vaciarlo o con el botón ⟳. «👁 Siluetas» muestra u oculta lo que detecta la cámara. En un portátil, la barra espaciadora dispara y la R recarga.

## Juega con cabeza

Nada de correr por escaleras ni cerca de cristales, aparta lo que se pueda romper y apunta solo a quien está jugando.

## Desarrollo

No hace falta compilar nada. La cámara necesita HTTPS (o `localhost`):

```sh
python3 -m http.server 8000
# abre http://localhost:8000/tv.html y http://localhost:8000/play.html
```

| Archivo | Qué hace |
| --- | --- |
| `js/tv.js` | Sala, QR, marcador oficial, feed de impactos, podio |
| `js/play.js` | Cámara, HUD, disparo, munición, conexión con la tele |
| `js/detector.js` | Carga MediaPipe, decide si la mira está en cabeza, cuerpo o extremidades y saca el color del pecho |
| `js/audio.js` | Sonidos sintetizados con WebAudio |
| `js/net.js` | Constantes compartidas (prefijo de sala, colores, puntos) |

### Pendiente

- Si el color de ropa falla mucho con poca luz, probar con marcadores impresos en el pecho.
