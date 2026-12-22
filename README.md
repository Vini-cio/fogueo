# 🎯 Fogueo

Tiroteo de mentira con la cámara del móvil. Apunta a tus amigos, toca la pantalla para disparar y la tele lleva el marcador.

- **Sin apps ni cuentas:** es una web estática. La tele abre la sala y los móviles se conectan por WebRTC (PeerJS).
- **Detección en el propio móvil:** [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) encuentra a las personas en la imagen. No se envía ninguna imagen a ningún servidor.
- **Puntos:** cabeza 30 · cuerpo 10 · brazos y piernas 5.

## Cómo se juega

1. Abre `tv.html` en la tele o el portátil.
2. Cada jugador escanea el QR con el móvil, escribe su nombre y activa la cámara.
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
| `js/detector.js` | Carga MediaPipe y decide si la mira está en cabeza, cuerpo o extremidades |
| `js/audio.js` | Sonidos sintetizados con WebAudio |
| `js/net.js` | Constantes compartidas (prefijo de sala, colores, puntos) |

### Pendiente

- Saber **a quién** le has dado (por color de ropa o con marcadores impresos) para tener vidas y eliminaciones.
