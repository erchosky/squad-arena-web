import './online.css';
import type { MatchEngine } from '../game/MatchEngine';
import { AssetLibrary } from '../world/AssetLibrary';
import { OnlineSession, type OnlineStatus } from './OnlineSession';

/**
 * Everything the player sees of the online mode: the ONLINE button under JUGAR, the
 * matchmaking window, the "waiting for the others" banner and in-battle notices.
 * It builds its own DOM so the rest of the interface needs no changes.
 */
export class OnlineUI {
  readonly session: OnlineSession;
  private readonly overlay: HTMLDivElement;
  private readonly card: HTMLDivElement;
  private readonly banner: HTMLDivElement;
  private readonly ping: HTMLDivElement;
  private progressTimer = 0;
  private playAgainLabel: string | null = null;
  private cardKey = '';

  constructor(private readonly engine: MatchEngine) {
    this.session = new OnlineSession(engine);

    this.overlay = document.createElement('div');
    this.overlay.className = 'online-overlay';
    this.overlay.hidden = true;
    this.overlay.setAttribute('role', 'dialog');
    this.overlay.setAttribute('aria-modal', 'true');
    this.overlay.setAttribute('aria-labelledby', 'online-title');
    this.card = document.createElement('div');
    this.card.className = 'online-card';
    this.overlay.appendChild(this.card);

    this.banner = document.createElement('div');
    this.banner.className = 'online-banner';
    this.banner.hidden = true;
    this.banner.setAttribute('role', 'status');

    this.ping = document.createElement('div');
    this.ping.className = 'online-ping';
    this.ping.hidden = true;

    document.body.append(this.overlay, this.banner, this.ping);
    this.mountButton();
    this.bindResults();

    this.overlay.addEventListener('click', (e) => {
      const action = (e.target as HTMLElement).closest<HTMLElement>('[data-online]')?.dataset.online;
      if (action === 'cancel') this.cancel();
      else if (action === 'retry') void this.session.findMatch();
      else if (action === 'close') this.overlay.hidden = true;
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.overlay.hidden) {
        e.stopPropagation();
        this.cancel();
      }
    }, true);

    this.session.onChange((s) => this.render(s));
    this.session.onNotice((n) => this.toast(n.text));
    // The engine screen changes on its own (pick made, battle over): keep the banner honest.
    window.setInterval(() => this.render(this.session.status), 500);
  }

  private mountButton(): void {
    const play = document.querySelector<HTMLButtonElement>('#btn-play');
    const wrap = play?.closest('.play-btn-wrap');
    if (!play || !wrap || wrap.querySelector('.online-play-btn')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'btn-play-online';
    btn.className = 'online-play-btn';
    btn.innerHTML = '<span>🌐 ONLINE <small>contra jugadores</small></span>';
    btn.title = 'Buscar una partida pública contra otros jugadores';
    wrap.classList.add('has-online');
    wrap.appendChild(btn);
    btn.addEventListener('click', () => {
      this.engine.sound.click();
      void this.session.findMatch();
    });
    // Starting an offline match means "play again" should not send you back to the queue.
    play.addEventListener('click', () => {
      this.session.lastBattleOnline = false;
    });
  }

  /** After an online battle, "Jugar otra vez" searches a new online match. */
  private bindResults(): void {
    const again = document.querySelector<HTMLButtonElement>('#btn-play-again');
    if (!again) return;
    again.addEventListener('click', (e) => {
      if (!this.session.lastBattleOnline) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      this.engine.returnToPlaza();
      void this.session.findMatch();
    }, true);
  }

  private cancel(): void {
    const phase = this.session.status.phase;
    if (phase === 'queued' || phase === 'connecting') this.session.cancel();
    this.overlay.hidden = true;
  }

  private render(s: OnlineStatus): void {
    const screen = this.engine.currentScreen;
    const showCard = s.phase === 'connecting' || s.phase === 'queued' || s.phase === 'error'
      || (s.phase === 'loading' && screen === 'plaza');
    if (s.phase === 'error' && this.overlay.hidden && this.card.dataset.phase === 'error') {
      // Closed by the player: keep it closed.
    } else {
      this.overlay.hidden = !showCard;
    }
    // Rebuild the card only when something on it changes (the radar animation restarts otherwise).
    const key = JSON.stringify([s.phase, s.players, s.max, s.startsIn, s.humans, s.message]);
    if (showCard && key !== this.cardKey) {
      this.cardKey = key;
      this.renderCard(s);
    }
    if (!showCard) this.cardKey = '';
    this.card.dataset.phase = s.phase;

    // Waiting for the other players to choose their first hero.
    let bannerText = '';
    if ((s.phase === 'loading' || s.phase === 'picking') && screen === 'prematch') {
      const picked = this.engine.onlineStarterPicked;
      const count = s.picksTotal ? ` (${s.picksReady ?? 0}/${s.picksTotal})` : '';
      const secs = s.pickTimeout ? ` · ${s.pickTimeout} s` : '';
      bannerText = picked
        ? `🌐 Esperando a los demás jugadores${count}${secs}`
        : `🌐 ONLINE · Elige tu primer personaje${secs}`;
    }
    this.banner.textContent = bannerText;
    this.banner.hidden = !bannerText;

    const inBattle = s.phase === 'playing' && (screen === 'playing' || screen === 'paused');
    this.ping.hidden = !inBattle || s.ping === undefined;
    if (!this.ping.hidden) {
      this.ping.textContent = `🌐 ${this.engine.onlineHumans} jugadores · ${s.ping} ms`;
      this.ping.classList.toggle('bad', (s.ping ?? 0) > 180);
    }

    // Restart and the balance editor make no sense in a shared battle.
    for (const id of ['#btn-pause-restart', '#btn-pause-editor']) {
      const el = document.querySelector<HTMLElement>(id);
      if (el) el.hidden = this.engine.isOnline;
    }
    const again = document.querySelector<HTMLButtonElement>('#btn-play-again');
    if (again) {
      if (this.session.lastBattleOnline && screen === 'results') {
        if (this.playAgainLabel === null) this.playAgainLabel = again.innerHTML;
        again.textContent = '🌐 BUSCAR OTRA';
      } else if (this.playAgainLabel !== null) {
        again.innerHTML = this.playAgainLabel;
        this.playAgainLabel = null;
      }
    }
  }

  private renderCard(s: OnlineStatus): void {
    clearInterval(this.progressTimer);
    this.card.classList.toggle('is-idle', s.phase === 'error');
    if (s.phase === 'error') {
      this.card.innerHTML = `
        <h2 id="online-title">ONLINE</h2>
        <div class="online-radar"><strong>⚠️</strong></div>
        <p class="online-error"></p>
        <div class="online-actions">
          <button type="button" data-online="close">CERRAR</button>
          <button type="button" class="primary" data-online="retry">REINTENTAR</button>
        </div>`;
      this.card.querySelector('.online-error')!.textContent = s.message ?? 'Algo salió mal.';
      return;
    }
    if (s.phase === 'loading') {
      this.card.innerHTML = `
        <h2 id="online-title">¡PARTIDA ENCONTRADA!</h2>
        <div class="online-radar"><strong>⚔️</strong></div>
        <p class="online-load">Preparando la arena…</p>
        <p class="online-note">${s.humans ?? 1} jugador${(s.humans ?? 1) === 1 ? '' : 'es'} y bots para completar la arena.</p>`;
      const label = this.card.querySelector('.online-load')!;
      const tick = () => {
        const done = AssetLibrary.progress;
        label.textContent = done < 1 ? `Preparando la arena… ${Math.floor(done * 100)} %` : 'Preparando la arena…';
      };
      tick();
      this.progressTimer = window.setInterval(tick, 250);
      return;
    }
    const max = s.max ?? 6;
    const players = s.players ?? (s.phase === 'connecting' ? 0 : 1);
    const dots = Array.from({ length: max }, (_, i) => `<i class="${i < players ? 'on' : ''}"></i>`).join('');
    let line = 'Conectando con el servidor…';
    if (s.phase === 'queued') {
      if (s.startsIn === null || s.startsIn === undefined) line = 'Esperando a más jugadores…';
      else if (players <= 1) line = `Si no aparece nadie, jugarás contra bots en ${s.startsIn} s`;
      else line = `La partida empieza en ${s.startsIn} s`;
    }
    this.card.innerHTML = `
      <h2 id="online-title">BUSCANDO PARTIDA</h2>
      <div class="online-radar"><strong>${s.phase === 'queued' ? players : '…'}</strong></div>
      <div class="online-dots" aria-hidden="true">${dots}</div>
      <p><strong>${players}/${max}</strong> jugadores encontrados</p>
      <p>${line}</p>
      <p class="online-note">Las partidas son públicas: te toca con quien esté buscando a la vez. No hay equipos.</p>
      <div class="online-actions"><button type="button" data-online="cancel">CANCELAR</button></div>`;
  }

  private toast(text: string): void {
    const el = document.createElement('div');
    el.className = 'online-toast';
    el.setAttribute('role', 'alert');
    el.textContent = text;
    document.body.appendChild(el);
    window.setTimeout(() => el.remove(), 5200);
  }
}
