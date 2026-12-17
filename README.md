# Squad Arena

Proyecto web 3D hecho con TypeScript, Three.js y Vite. El juego incluye partidas locales contra bots, selección de escuadrón, distintos mapas y controles de teclado y táctiles.

## Cómo se ve jugando

**Partida en escritorio**

![Partida de Squad Arena con varios escuadrones en Mundo Verde](capturas/partida-escritorio.png)

**Plaza principal**

![Plaza de Squad Arena con sus menús y el botón Jugar](capturas/plaza.png)

**Otros mapas**

![Partida en el bosque nocturno](capturas/bosque-nocturno.png)

**Partida en móvil**

<img src="capturas/partida-movil.png" width="300" alt="Partida en móvil con el joystick y los botones táctiles">

## Código y ejecución local

El código está en `squad-arena/`. La lógica de juego está en `src/game/`, la interfaz en `src/ui/` y la carga de escenas y modelos en `src/world/`.

Para ejecutar el juego completo hacen falta los recursos compatibles de tu copia local en `asset_pack/` y `local_converted/`, junto con el módulo de datos local `squad-arena/src/data/apkLogicData.ts`. Esos archivos se conservan fuera de esta edición pública.

Con esos archivos disponibles y Node.js 22.12 o posterior, ejecuta desde la raíz del proyecto:

```sh
cd squad-arena
npm ci
npm run dev
```

Proyecto de fans independiente, sin afiliación con Supercell. Las capturas muestran la versión local del proyecto.
