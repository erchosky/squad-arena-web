# Squad Arena

**Partidas 3D de escuadrones en el navegador, contra bots o en línea.**

![Plaza del juego con sus menús y el botón Jugar](docs/capturas/plaza.webp)

| Estado | Dónde funciona | Hecho con |
| --- | --- | --- |
| 👉🏼👈🏻 A medias | Navegador, con teclado o pantalla táctil | TypeScript, Three.js, Vite y Node.js |

Proyecto web 3D hecho con TypeScript, Three.js y Vite. El juego incluye partidas locales contra bots, selección de escuadrón, distintos mapas y controles de teclado y táctiles. También hay búsqueda de partida online, evoluciones 3D y un modo Fiesta de Piñatas.

[Así se ve](#así-se-ve) · [Cómo arrancarlo](#cómo-arrancarlo)

## Así se ve

**En partida**

![Partida con varios escuadrones en Mundo Verde](docs/capturas/partida-escritorio.webp)

**Bosque nocturno**

![Partida en el bosque nocturno](docs/capturas/bosque-nocturno.webp)

**Fiesta de Piñatas**

![Piñata gigante en plena partida](docs/capturas/fiesta-pinatas.webp)

**Modo online**

![Resultado de una partida en línea de prueba](docs/capturas/partida-online.webp)

**En el móvil**

<img src="docs/capturas/partida-movil.webp" alt="Partida en móvil con joystick y botones táctiles" width="300">

*Capturas de la versión local completa. Los recursos gráficos no se publican aquí, así que con solo este código el juego no se ve igual.*

## Cómo arrancarlo

El código está en `squad-arena/`. La lógica de juego está en `src/game/`, la interfaz en `src/ui/` y la carga de escenas y modelos en `src/world/`.

Para ejecutar el juego completo hacen falta los recursos compatibles de tu copia local en `asset_pack/` y `local_converted/`, junto con las tablas locales de `squad-arena/src/data` (incluido `apkLogicData.ts`). Esos archivos se conservan fuera de esta edición pública.

Con esos archivos disponibles y Node.js 22.12 o posterior, ejecuta desde la raíz del proyecto:

```sh
cd squad-arena
npm ci
npm run dev
```

El servidor de emparejamiento está en `squad-arena/server/` y tiene sus propias dependencias:

```sh
cd squad-arena/server
npm ci
node --test
```

Las capturas online corresponden a pruebas locales. Este repositorio sirve para ver el código y las capturas.

Proyecto de fans independiente, sin afiliación con Supercell. Las capturas muestran la versión local del proyecto.
