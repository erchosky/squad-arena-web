import { portraits, portraitUrl } from '../data/avatars';
import type { MatchEngine } from '../game/MatchEngine';
import './profile.css';

export function bindProfile(engine: MatchEngine) {
  const panel = document.querySelector<HTMLDialogElement>('#dialog-profile')!;
  const grid = panel.querySelector<HTMLElement>('.portrait-grid')!;
  const preview = panel.querySelector<HTMLImageElement>('.portrait-preview')!;
  const name = panel.querySelector<HTMLInputElement>('input')!;
  let selected = '';
  function select(id: string) {
    selected = id;
    preview.src = portraitUrl(id);
    panel.querySelector('.portrait-caption')!.textContent = portraits.find(p => p.id === id)!.name;
    grid.querySelectorAll('button').forEach(button =>
      button.setAttribute('aria-pressed', String(button.dataset.avatar === id)));
  }
  document.querySelector('#btn-open-profile')!.addEventListener('click', () => {
    const p = engine.profile;
    if (!grid.childElementCount) {
      for (const portrait of portraits) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.avatar = portrait.id;
        button.title = portrait.name;
        const img = new Image();
        img.alt = portrait.name;
        img.src = portraitUrl(portrait.id);
        img.draggable = false;
        button.append(img);
        button.onclick = () => select(portrait.id);
        grid.append(button);
      }
    }
    name.value = p.playerName;
    select(p.settings.avatar);
    panel.querySelector('.profile-stats')!.innerHTML = [
      ['Partidas', p.matchesPlayed], ['Victorias', p.wins], ['Top 5', p.top5Finishes],
      ['Mejor racha', p.bestWinStreak],
    ].map(([label, count]) => `<div>${label}<strong>${Number(count).toLocaleString('es-ES')}</strong></div>`).join('');
    panel.querySelector('.profile-score')!.textContent = p.trophies.toLocaleString('es-ES');
    panel.showModal();
    grid.querySelector('[aria-pressed=true]')?.scrollIntoView({block: 'nearest'});
  });
  panel.querySelector('form')!.onsubmit = event => {
    event.preventDefault();
    engine.setPlayerName(name.value);
    engine.updateSettings({avatar: selected});
    panel.close();
  };
  panel.querySelector('.profile-close')!.addEventListener('click', () => panel.close());
}
