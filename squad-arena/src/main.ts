import './styles.css';
import { MatchEngine } from './game/MatchEngine';
import { GameUI } from './ui/GameUI';
import { OnlineUI } from './net/OnlineUI';

const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas');
const overlay = document.querySelector<HTMLCanvasElement>('#world-overlay');
const minimap = document.querySelector<HTMLCanvasElement>('#minimap-canvas');

if (!canvas || !overlay || !minimap) {
  throw new Error('Missing required canvas elements.');
}

const engine = new MatchEngine(canvas, overlay, minimap);
new GameUI(engine);
new OnlineUI(engine);
engine.start();

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    engine.dispose();
  });
}
