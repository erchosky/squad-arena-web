import { sticksPerKey } from '../game/Pinata';
import { evolutionModel } from '../data/evolutions';
import { book, milestone } from '../data/monsterBook';
import './monsterBook.css';
import { outfitsFor, outfitPortrait } from '../data/outfits';
import { bindProfile } from './Profile';
import { portraitUrl } from '../data/avatars';
import { FOODS, foodIcon } from '../game/Feast';
import './battleMenus.css';
import './comeback.css';
import { tips } from '../game/Garden';
import { battleLineup, rarities } from '../game/BattleLineup';
import { GOALS, HUNT_GOALS, HUNT_REWARD, WORLD_BOSS_META } from '../data/bosses';
import { attacks } from '../game/BossAttack';
import {
  CONTINUE_STREAK_COST,
  countHeroesReadyToEvolve,
  EXTRA_TAP_COST,
  getReadyMergeTier,
  JOURNEY_MILESTONES,
  MODIFIER_BY_ID,
  countdownStep,
  MIN_LINEUP,
  MODIFIERS,
  PASS_TIERS,
  PLAZA_UPGRADES,
  ROUTE_REWARD,
  routeId,
  SPELL_BY_ID,
  STAR_CHEST_COST,
  STAR_CHEST_PITY_COUNT,
  type BotDifficulty,
  type GameModeId,
  type ModifierId,
} from '../data/gameConfig';
import {
  BABIES_PER_MERGE,
  EVOLUTION_TIERS,
  getHeroPortraitUrl,
  HERO_BY_ID,
  HERO_ROSTER,
  RARITY_META,
  type HeroDefinition,
  type HeroRarity,
} from '../data/heroes';
import type { MatchEngine } from '../game/MatchEngine';
import type { EngineSnapshot, StarChestReveal } from '../game/MatchTypes';
import { AssetLibrary } from '../world/AssetLibrary';
import { availableLayouts, layoutName, paintArenaPreview, WORLD_THEME_BY_ID, WORLD_THEMES, type ArenaLayout, type WorldThemeId } from '../world/SceneMapLoader';

type PlazaTab = 'home' | 'squad' | 'shop' | 'pass' | 'quests' | 'starchest' | 'plazabuild' | 'journey' | 'creator' | 'modes';

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

const EMPTY_INVENTORY = { babies: 0, classics: 1, supers: 0, ultras: 0, ultimates: 0 };

/** The game's gold coin: the emoji is grey on Apple devices and missing on older systems. */
const COIN = '<img class="ui-ico coin" src="/local-converted/ui/icon_coin.png" alt="monedas" draggable="false" />';

function iconMarkup(icon: string): string {
  return icon === '🪙' ? COIN : icon;
}

export class GameUI {
  // Declared first: field initialisers below already call req().
  private readonly elCache = new Map<string, HTMLElement>();
  private readonly htmlCache = new WeakMap<HTMLElement, string>();

  private activeTab: PlazaTab = 'home';
  private bookTab = 'book-quests';
  private huntWorld: WorldThemeId | null = null;
  private previewLevel?: number;
  private selectedHeroId = 'barbarian';
  private squadDetailOpen = false;
  private collectionOpen = false;
  private lastOfferKey = '';
  private lastScreen = '';
  private stickPointerId: number | null = null;
  private splashDismissed = false;
  private chestResult: EngineSnapshot['result'] = null;
  private chestTapsLeft = 4;
  private chestRarity: HeroRarity = 'common';
  private chestSizeStage: 0 | 1 | 2 = 0; // 0 Normal, 1 Grande, 2 Súper Grande
  private chestBaseBabies = 2;
  private chestOpened = false;
  private chestWonHeroId = 'barbarian';
  private chestWonBabies = 0;
  private streakSavedThisResult = false;
  private lastStarReveal: StarChestReveal | null = null;
  private lastEvolveNotice = '';

  private readonly elSplash = this.req('#screen-splash');
  private readonly elPlaza = this.req('#screen-plaza');
  private readonly elPrematch = this.req('#screen-prematch');
  private readonly elHud = this.req('#screen-hud');
  private readonly elResults = this.req('#screen-results');
  private readonly dialogPause = this.req<HTMLDialogElement>('#dialog-pause');
  private readonly dialogBalance = this.req<HTMLDialogElement>('#dialog-balance');
  private readonly dialogSettings = this.req<HTMLDialogElement>('#dialog-settings');

  constructor(private readonly engine: MatchEngine) {
    this.bindSplash();
    this.bindPlazaControls();
    this.bindCustomHeroCreator();
    this.bindHudControls();
    this.bindPostMatchChest();
    this.bindDialogs();
    this.bindStarChest();
    this.bindHeroInspector();
    this.bindVirtualStick();
    this.installClosedByFallback();

    this.engine.setOnStateChange((snap) => this.render(snap));
    void this.engine.plazaReady.then(() => this.prebuildPanels()).catch(() => undefined);
  }

  /** Builds the hidden lobby panels one by one while the player looks at the plaza, so opening them is instant. */
  private prebuildPanels(): void {
    const panels = ['renderHeroGrid', 'renderShopPanel', 'renderModesPanel', 'renderPlazaBuilderPanel',
      'renderPassPanel', 'renderQuestsPanel', 'renderJourneyPanel', 'renderStarChestPanel'] as const;
    const idle = (run: () => void) =>
      'requestIdleCallback' in window ? requestIdleCallback(run, { timeout: 1500 }) : setTimeout(run, 60);
    const next = (i: number) => {
      if (i >= panels.length) {
        for (const img of this.elPlaza.querySelectorAll('img')) void img.decode().catch(() => undefined);
        // The first opening of a dialog set up its form controls and fonts: 30 ms of layout. Do it now, unseen.
        const dialogs = [...document.querySelectorAll('dialog')];
        const warm = (k: number) => {
          const dialog = dialogs[k];
          if (!dialog) return;
          if (!dialog.open && this.engine.currentScreen === 'plaza' && !document.querySelector('dialog[open]')) {
            dialog.style.visibility = 'hidden';
            dialog.show();
            dialog.getBoundingClientRect();
            dialog.close();
            dialog.style.visibility = '';
          }
          idle(() => warm(k + 1));
        };
        idle(() => warm(0));
        return;
      }
      if (this.engine.currentScreen === 'plaza') this[panels[i]](this.engine.getSnapshot());
      idle(() => next(i + 1));
    };
    idle(() => next(0));
  }

  private bindSplash(): void {
    const status = this.req('#splash-load-status');
    const ready = this.engine.plazaReady.then(() => {
      status.textContent = '✓ Plaza lista';
    }).catch(() => {
      status.textContent = 'No se pudo cargar la plaza completa';
    });
    const enter = async () => {
      if (this.splashDismissed) return;
      this.splashDismissed = true;
      this.engine.enterFromSplash();
      status.textContent = 'Entrando en la plaza…';
      await ready;
      this.elSplash.hidden = true;
    };
    this.req('#btn-enter-plaza').addEventListener('click', enter);
    window.addEventListener('keydown', (e) => {
      if (!this.splashDismissed && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        enter();
      }
    });
  }

  private bindPostMatchChest(): void {
    const btn = this.req<HTMLButtonElement>('#btn-tap-chest');
    btn.addEventListener('click', () => {
      if (this.chestOpened) return;
      const snap = this.engine.getSnapshot();
      const res = snap.result;
      if (!res) return;

      btn.classList.remove('pop');
      void btn.offsetWidth;
      btn.classList.add('pop');

      this.chestTapsLeft = Math.max(0, this.chestTapsLeft - 1);

      if (this.chestTapsLeft > 0) {
        this.engine.sound.click();
        const roll = Math.random();
        if (roll < 0.22 && this.chestRarity === 'common') {
          this.chestRarity = 'rare';
          this.engine.sound.modifierReveal();
        } else if (roll < 0.14 && this.chestRarity === 'rare') {
          this.chestRarity = 'epic';
          this.engine.sound.fusion();
        } else if (roll < 0.55 && this.chestSizeStage < 2) {
          this.chestSizeStage = (this.chestSizeStage + 1) as 1 | 2;
          this.chestBaseBabies += 2;
        } else {
          this.chestBaseBabies += 1;
        }
      } else {
        this.chestOpened = true;
        const pool = HERO_ROSTER.filter((h) => h.rarity === this.chestRarity);
        const picked = pool[Math.floor(Math.random() * pool.length)] ?? HERO_ROSTER[0];
        this.chestWonHeroId = picked.id;
        this.chestWonBabies = this.chestBaseBabies * res.chestMultiplierUsed;
        this.engine.claimPostMatchBabyChest(this.chestWonHeroId, this.chestWonBabies);
      }
      this.syncPostMatchChestView();
    });

    this.req('#btn-buy-extra-tap').addEventListener('click', () => {
      if (this.chestOpened) return;
      if (this.engine.buyExtraChestTap()) {
        this.chestTapsLeft += 1;
        this.syncPostMatchChestView();
      }
    });

    this.req('#btn-save-streak').addEventListener('click', () => {
      const res = this.engine.getSnapshot().result;
      if (!res || this.streakSavedThisResult || res.brokenStreakBeforeLoss <= 0) return;
      if (this.engine.saveWinStreak(res.brokenStreakBeforeLoss)) {
        this.streakSavedThisResult = true;
        this.syncPostMatchChestView();
      }
    });
  }

  private syncPostMatchChestView(): void {
    const snap = this.engine.getSnapshot();
    const res = snap.result;
    const btn = this.req<HTMLButtonElement>('#btn-tap-chest');
    btn.classList.remove('rar-common', 'rar-rare', 'rar-epic', 'opened');
    btn.classList.add(this.chestOpened ? 'opened' : `rar-${this.chestRarity}`);
    btn.disabled = this.chestOpened;

    const rarityLabel =
      this.chestRarity === 'epic'
        ? '🟣 COFRE ÉPICO'
        : this.chestRarity === 'rare'
          ? '🟠 COFRE RARO'
          : '🔵 COFRE COMÚN';
    const sizeLabel = this.chestSizeStage === 2 ? '¡SÚPER GRANDE!' : this.chestSizeStage === 1 ? 'GRANDE' : 'NORMAL';

    if (res) {
      this.req('#res-chest-breakdown').textContent = res.isTop5
        ? `🏆 Puesto #${res.rank}: ${res.placementTaps} toques · 🔥 Racha ${res.winStreakAfter}: +${res.streakExtraTaps} toques`
        : `Puesto #${res.rank}: ${res.placementTaps} toques${
            this.streakSavedThisResult ? ` · 🔥 ¡Racha ${res.brokenStreakBeforeLoss} salvada!` : ''
          }`;
      const multChip = this.req('#res-chest-mult-chip');
      multChip.hidden = res.chestMultiplierUsed <= 1;
      multChip.textContent = `✨ MULTIPLICADOR x${res.chestMultiplierUsed}`;

      const extraTapBtn = this.req<HTMLButtonElement>('#btn-buy-extra-tap');
      extraTapBtn.hidden = this.chestOpened;
      extraTapBtn.disabled = snap.profile.coins < EXTRA_TAP_COST;

      const saveStreakBtn = this.req<HTMLButtonElement>('#btn-save-streak');
      const showSave = !res.isTop5 && res.brokenStreakBeforeLoss >= 2 && !this.streakSavedThisResult;
      saveStreakBtn.hidden = !showSave;
      saveStreakBtn.disabled = snap.profile.coins < CONTINUE_STREAK_COST;
      if (showSave) {
        this.setHtml(saveStreakBtn, `🔥 Salvar Racha x${res.brokenStreakBeforeLoss} (${COIN} ${CONTINUE_STREAK_COST})`);
      }
    }

    this.req('#res-chest-rarity').textContent = `${rarityLabel} · ${sizeLabel}`;
    this.req('#res-chest-taps').textContent = this.chestOpened
      ? '✅ ABIERTO'
      : `👆 TOQUES: ${this.chestTapsLeft}`;

    const iconWrap = this.req('#res-chest-icon');
    if (this.chestOpened) {
      const wonHero = HERO_BY_ID[this.chestWonHeroId];
      iconWrap.innerHTML = wonHero
        ? `<div class="hero-portrait-wrap" style="width:58px;height:58px;background:${RARITY_META[wonHero.rarity].bg}">${this.heroPortraitMarkup(wonHero.id, 1, 'hero-portrait')}</div>`
        : '🎉';
      const multNote = res && res.chestMultiplierUsed > 1 ? ` (incluye x${res.chestMultiplierUsed})` : '';
      this.req('#res-chest-title').textContent = `¡+${this.chestWonBabies} ${wonHero?.name.toUpperCase() ?? 'HÉROE'} BEBÉ!${multNote}`;
      this.req('#res-chest-hint').textContent = 'Añadidos a tu Escuadrón — reúne 10 para evolucionar';
    } else {
      iconWrap.innerHTML = `<img src="/local-converted/ui/icon_chest_${this.chestRarity}.png" alt="Cofre" style="width:58px;height:52px;object-fit:contain;filter:drop-shadow(0 4px 0 rgba(26,17,38,0.85))" draggable="false" />`;
      this.req('#res-chest-title').textContent = `¡TOCA PARA ABRIR! (${this.chestBaseBabies} Bebés acumulados)`;
      this.req('#res-chest-hint').textContent = 'Cada toque puede subir la rareza o el tamaño y añadir más Bebés';
    }
  }

  private req<T extends HTMLElement = HTMLElement>(sel: string): T {
    const cached = this.elCache.get(sel);
    if (cached && cached.isConnected) return cached as T;
    const el = document.querySelector<T>(sel);
    if (!el) throw new Error(`Missing UI element: ${sel}`);
    this.elCache.set(sel, el);
    return el;
  }

  /** Writing the same text still makes the browser lay the node out again, so skip it. */
  private text(sel: string, value: string): void {
    const el = this.req(sel);
    if (el.textContent !== value) el.textContent = value;
  }

  private readonly cardActions = new WeakMap<HTMLElement, (key: string) => void>();

  /**
   * Keeps a list of cards in step with the data: existing cards stay in the page and only the ones whose
   * markup changed are touched. `onPick` runs for the card itself (button cards) or for its inner button.
   */
  private syncCards(
    container: HTMLElement,
    tag: 'button' | 'div',
    cards: { key: string; className: string; html: string }[],
    onPick: (key: string) => void,
  ): void {
    if (!this.cardActions.has(container)) {
      container.textContent = '';
      container.addEventListener('click', (e) => {
        const button = (e.target as Element).closest('button');
        const card = (e.target as Element).closest<HTMLElement>('[data-card]');
        if (button && card && container.contains(card)) this.cardActions.get(container)!(card.dataset.card!);
      });
    }
    this.cardActions.set(container, onPick);
    cards.forEach((data, i) => {
      let card = container.children[i] as HTMLElement | undefined;
      if (!card) {
        card = document.createElement(tag);
        if (tag === 'button') (card as HTMLButtonElement).type = 'button';
        container.appendChild(card);
      }
      if (card.dataset.card !== data.key) card.dataset.card = data.key;
      if (card.className !== data.className) card.className = data.className;
      if (this.htmlCache.get(card) !== data.html) {
        const hadFocus = card !== document.activeElement && card.contains(document.activeElement);
        this.setHtml(card, data.html);
        if (hadFocus) card.querySelector('button')?.focus();
      }
    });
    while (container.children.length > cards.length) container.lastElementChild!.remove();
  }

  /** Only touch the DOM when the markup actually changed (the HUD re-renders 10x per second). */
  private setHtml(el: HTMLElement, html: string): void {
    if (this.htmlCache.get(el) === html) return;
    this.htmlCache.set(el, html);
    el.innerHTML = html;
  }

  private async launchMatch(): Promise<void> {
    const busy = this.req('#match-loading');
    if (!busy.hidden) return;
    const label = busy.querySelector('span')!;
    const showProgress = () => {
      const done = AssetLibrary.progress;
      label.textContent = done < 1 ? `Preparando la arena… ${Math.floor(done * 100)} %` : 'Preparando la arena…';
    };
    showProgress();
    busy.hidden = false;
    const timer = setInterval(showProgress, 200);
    try {
      await this.engine.startMatch();
    } finally {
      clearInterval(timer);
      busy.hidden = true;
    }
  }

  private bindPlazaControls(): void {
    document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = (btn.dataset.tab as PlazaTab) ?? 'home';
        this.setTab(tab);
      });
    });

    document.querySelectorAll<HTMLButtonElement>('[data-back-home]').forEach((btn) => {
      btn.addEventListener('click', () => this.setTab('home'));
    });

    for (const id of ['show-next', 'show-collection']) {
      this.req('#' + id).addEventListener('click', () => {
        this.collectionOpen = id === 'show-collection';
        this.engine.sound.click();
        this.req('#squad-grid-view').scrollTop = 0;
        this.renderSquadPanel(this.engine.getSnapshot());
      });
    }
    window.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.repeat || this.engine.currentScreen !== 'plaza'
        || document.querySelector('dialog[open]') || this.activeTab === 'home') return;
      if (this.squadDetailOpen) this.req('#btn-squad-back').click();
      else this.setTab('home');
    });
    this.req('#btn-squad-back').addEventListener('click', () => {
      if (this.squadDetailOpen) {
        this.squadDetailOpen = false;
        this.engine.setShowcaseHero(null);
        this.engine.sound.click();
        this.render(this.engine.getSnapshot());
      } else {
        this.setTab('home');
      }
    });

    this.req('#hero-3d-hitbox').addEventListener('click', () => {
      this.engine.triggerShowcaseAttack();
    });

    bindProfile(this.engine);

    this.req('#arena-play').addEventListener('click', () => {
      this.setTab('home');
      void this.launchMatch();
    });
    this.req('#btn-play').addEventListener('click', () => void this.launchMatch());
    this.req('#btn-top-starchest').addEventListener('click', () => this.setTab('starchest'));
    this.req('#btn-cycle-mult').addEventListener('click', () => this.engine.cycleArmedMultiplier());
    this.req('#btn-refresh-shop').addEventListener('click', () => this.engine.refreshDailyDeals());
    for (const id of ['book-quests', 'book-hunts', 'book-monsters']) {
      this.req('#' + id).addEventListener('click', () => {
        this.bookTab = id;
        this.engine.sound.click();
        this.renderQuestsPanel(this.engine.getSnapshot());
      });
    }
    this.req('#hunt-detail').addEventListener('click', (event) => {
      if (!(event.target as Element).closest('#hunt-play') || !this.req('#match-loading').hidden) return;
      this.engine.updateBalance({ selectedWorld: this.huntWorld ?? this.engine.balance.selectedWorld,
        selectedModifier: 'gigantes_centro' });
      this.setTab('home');
      void this.launchMatch();
    });
    this.req('#btn-reset-quests').addEventListener('click', () => this.engine.resetCompletedQuests());
    this.req('#btn-mute').addEventListener('click', () => this.engine.toggleMute());
    this.req('#btn-hud-mute').addEventListener('click', () => this.engine.toggleMute());
    this.req('#btn-preset-meta15').addEventListener('click', () => this.engine.setActiveLineupPreset('meta15'));
    this.req('#btn-preset-all').addEventListener('click', () => this.engine.setActiveLineupPreset('all'));
    this.req('#btn-settings').addEventListener('click', () => this.openSettingsDialog());
    this.req('#btn-open-editor-from-modes').addEventListener('click', () => this.openBalanceDialog());

    document.querySelectorAll<HTMLButtonElement>('#seg-gamemode button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode as GameModeId;
        this.engine.sound.click();
        this.engine.updateBalance({ gameMode: mode });
      });
    });

    document.querySelectorAll<HTMLButtonElement>('#seg-difficulty button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const diff = btn.dataset.diff as BotDifficulty;
        this.engine.updateBalance({ botDifficulty: diff });
      });
    });

    document.querySelectorAll<HTMLButtonElement>('#seg-duration button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dur = Number(btn.dataset.dur);
        this.engine.updateBalance({
          matchDurationSeconds: dur,
          finalMinuteSeconds: Math.min(60, Math.round(dur / 3)),
        });
      });
    });

    document.querySelectorAll<HTMLButtonElement>('#seg-bots button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bots = Number(btn.dataset.bots);
        this.engine.updateBalance({ botCount: bots });
      });
    });

    this.req('#btn-play-again').addEventListener('click', () => void this.launchMatch());
    this.req('#btn-back-plaza').addEventListener('click', () => {
      this.setTab('home');
      this.engine.returnToPlaza();
    });
  }

  private bindCustomHeroCreator(): void {
    const hpIn = this.req<HTMLInputElement>('#ch-hp');
    const dmgIn = this.req<HTMLInputElement>('#ch-dmg');
    const splashIn = this.req<HTMLInputElement>('#ch-splash');
    hpIn.addEventListener('input', () => (this.req('#ch-hp-val').textContent = hpIn.value));
    dmgIn.addEventListener('input', () => (this.req('#ch-dmg-val').textContent = dmgIn.value));
    splashIn.addEventListener('input', () => (this.req('#ch-splash-val').textContent = Number(splashIn.value).toFixed(1)));

    this.req<HTMLFormElement>('#custom-hero-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = this.req<HTMLInputElement>('#ch-name').value.trim() || 'ErChosky';
      const subtitle = this.req<HTMLInputElement>('#ch-sub').value.trim() || 'Héroe Custom';
      const rarity = this.req<HTMLSelectElement>('#ch-rarity').value as HeroRarity;
      const modelAlias = this.req<HTMLSelectElement>('#ch-model').value;
      const isRanged = this.req<HTMLSelectElement>('#ch-ranged').value === 'ranged';
      const hp = Number(hpIn.value);
      const damage = Number(dmgIn.value);
      const splash = Number(splashIn.value);
      const baseRef = HERO_BY_ID[modelAlias] ?? HERO_ROSTER[0];
      const slug = `custom_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;

      const hero: HeroDefinition = {
        id: slug,
        name,
        subtitle,
        modelAlias,
        portraitClassic: baseRef.portraitClassic,
        portraitBaby: baseRef.portraitBaby,
        rarity,
        heroClass: isRanged ? 'attacker' : 'all_rounder',
        classLabel: isRanged ? 'Atacante' : 'Todoterreno',
        formation: isRanged ? 'back' : 'front',
        isRanged,
        hp,
        damage,
        attackCooldown: isRanged ? 0.68 : 0.65,
        attackRange: isRanged ? 8.2 : 2.5,
        projectileSpeed: isRanged ? 26 : undefined,
        splashRadius: splash > 0 ? splash : undefined,
        passiveTitle: 'Poder de Creador',
        passiveDesc: 'Héroe personalizado creado en tu propia Plaza.',
        fusionDesc: 'Fusión gigante x3 con estadísticas multiplicadas.',
        visuals: { ...baseRef.visuals, scale: 1.15, iconEmoji: '👑' },
      };

      this.engine.createCustomHero(hero);
      this.selectedHeroId = hero.id;
      this.req('#ch-status').textContent = `✅ ¡${name} creado y añadido a tu Escuadrón y Cofres!`;
    });
  }

  private bindHudControls(): void {
    this.req('#btn-hud-pause').addEventListener('click', () => this.engine.setPaused(true));
    this.req('#btn-reroll-chest').addEventListener('click', () => this.engine.rerollCurrentOffer());
    this.req('#btn-hud-emote').addEventListener('click', () => this.engine.triggerPlayerEmote());

    const radarBtn = this.req<HTMLButtonElement>('#btn-hud-radar');
    const minimapWrap = this.req('#hud-minimap-wrap');
    const toggleRadar = () => {
      const nextVisible = Boolean(minimapWrap.hidden);
      minimapWrap.hidden = !nextVisible;
      this.engine.setMinimapVisible(nextVisible);
      radarBtn.setAttribute('aria-pressed', String(nextVisible));
      radarBtn.classList.toggle('active', nextVisible);
      this.engine.sound.click();
    };
    radarBtn.addEventListener('click', toggleRadar);
    minimapWrap.addEventListener('click', () => this.engine.setPaused(true));
    const atlas = this.req<HTMLCanvasElement>('#atlas-map');
    atlas.addEventListener('click', event => {
      const rect = atlas.getBoundingClientRect();
      this.engine.setWaypoint({ u: (event.clientX - rect.left) / rect.width, v: (event.clientY - rect.top) / rect.height });
      this.paintAtlas(this.engine.getSnapshot());
    });
    this.req('#atlas-clear').addEventListener('click', () => {
      this.engine.setWaypoint(null);
      this.paintAtlas(this.engine.getSnapshot());
    });
    window.addEventListener('keydown', (e) => {
      if (!e.repeat && !e.metaKey && !e.ctrlKey && (e.key === 'm' || e.key === 'M') && this.engine.currentScreen === 'playing') {
        toggleRadar();
      }
    });

    const turboBtn = this.req('#btn-turbo');
    const releaseTurbo = () => {
      this.engine.setTurboHeld(false);
      turboBtn.classList.remove('active');
    };
    turboBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      turboBtn.setPointerCapture(e.pointerId);
      this.engine.setTurboHeld(true);
      turboBtn.classList.add('active');
    });
    turboBtn.addEventListener('pointerup', releaseTurbo);
    turboBtn.addEventListener('pointercancel', releaseTurbo);
    turboBtn.addEventListener('lostpointercapture', releaseTurbo);
    window.addEventListener('blur', releaseTurbo);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) releaseTurbo();
    });
  }

  private bindDialogs(): void {
    // Pause
    this.req('#btn-resume').addEventListener('click', () => {
      this.dialogPause.close();
      this.engine.setPaused(false);
    });
    this.req('#btn-pause-restart').addEventListener('click', () => {
      this.dialogPause.close();
      void this.launchMatch();
    });
    this.req('#btn-pause-editor').addEventListener('click', () => {
      this.dialogPause.close();
      this.openBalanceDialog();
    });
    this.req('#btn-pause-quit').addEventListener('click', () => {
      this.dialogPause.close();
      this.engine.returnToPlaza();
    });
    // Every way of closing it (button, Escape, a second Escape the browser does not let us cancel) resumes,
    // unless the player left for another screen, the balance editor or a restart.
    this.dialogPause.addEventListener('close', () => {
      if (!this.dialogBalance.open && this.req('#match-loading').hidden) this.engine.setPaused(false);
    });

    // Settings
    this.req('#btn-close-settings').addEventListener('click', () => this.dialogSettings.close());
    this.req('#btn-settings-mute').addEventListener('click', () => {
      this.engine.toggleMute();
      this.syncSettingsDialogFields();
    });
    this.req('#btn-settings-open-balance').addEventListener('click', () => {
      this.dialogSettings.close();
      this.openBalanceDialog();
    });
    this.req('#btn-settings-save').addEventListener('click', () => {
      const name = this.req<HTMLInputElement>('#set-player-name').value;
      const highGfx = this.req<HTMLInputElement>('#set-high-gfx').checked;
      const showHp = this.req<HTMLInputElement>('#set-unit-hp').checked;
      this.engine.setPlayerName(name);
      this.engine.updateSettings({ highGraphics: highGfx, showUnitHpBars: showHp });
      this.dialogSettings.close();
    });

    // Balance
    this.req('#btn-close-balance').addEventListener('click', () => this.dialogBalance.close());
    this.req('#btn-save-balance').addEventListener('click', () => this.dialogBalance.close());
    this.req('#btn-reset-balance').addEventListener('click', () => {
      this.engine.resetBalance();
      this.renderBalanceEditorFields();
    });
    this.dialogBalance.addEventListener('close', () => {
      if (this.engine.currentScreen === 'paused') {
        this.engine.setPaused(false);
      }
    });
  }

  private openSettingsDialog(): void {
    this.syncSettingsDialogFields();
    if (!this.dialogSettings.open) this.dialogSettings.showModal();
  }

  private syncSettingsDialogFields(): void {
    const p = this.engine.profile;
    this.req<HTMLInputElement>('#set-player-name').value = p.playerName;
    this.req<HTMLInputElement>('#set-high-gfx').checked = p.settings.highGraphics;
    this.req<HTMLInputElement>('#set-unit-hp').checked = p.settings.showUnitHpBars;
    this.req('#btn-settings-mute').textContent = p.muted ? '🔇 Silenciado' : '🔊 Activado';
  }

  private installClosedByFallback(): void {
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e: PointerEvent, dialog: HTMLDialogElement) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[closedby="any"]')) {
        let pressedOutside = false;
        dialog.addEventListener('pointerdown', (e) => {
          pressedOutside = outside(e, dialog);
        });
        dialog.addEventListener('pointerup', (e) => {
          if (pressedOutside && outside(e, dialog)) dialog.close();
        });
      }
    }
  }

  private bindVirtualStick(): void {
    const stick = this.req('#virtual-stick');
    const knob = this.req('#virtual-knob');
    const canvas = this.req('#game-canvas');
    let maxRadius = 46;
    let originX = 0;
    let originY = 0;

    const updateFromDelta = (clientX: number, clientY: number) => {
      let dx = clientX - originX;
      let dy = clientY - originY;
      const dist = Math.hypot(dx, dy);
      if (dist > maxRadius) {
        dx = (dx / dist) * maxRadius;
        dy = (dy / dist) * maxRadius;
      }
      knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      this.engine.setStickVector(dx / maxRadius, dy / maxRadius);
    };

    const resetStick = () => {
      this.stickPointerId = null;
      stick.classList.remove('dragging');
      knob.style.transform = 'translate(-50%, -50%)';
      this.engine.setStickVector(0, 0);
    };

    const releasePointer = (e: PointerEvent) => {
      if (e.pointerId === this.stickPointerId) resetStick();
    };
    this.dialogPause.addEventListener('beforetoggle', resetStick);
    // Fixed joystick control
    stick.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.stickPointerId !== null) return;
      this.stickPointerId = e.pointerId;
      stick.classList.add('dragging');
      stick.setPointerCapture(e.pointerId);
      const rect = stick.getBoundingClientRect();
      maxRadius = Math.max(20, (rect.width - knob.offsetWidth) / 2);
      originX = rect.left + rect.width / 2;
      originY = rect.top + rect.height / 2;
      updateFromDelta(e.clientX, e.clientY);
    });
    stick.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stickPointerId) return;
      updateFromDelta(e.clientX, e.clientY);
    });
    stick.addEventListener('pointerup', releasePointer);
    stick.addEventListener('pointercancel', releasePointer);
    stick.addEventListener('lostpointercapture', releasePointer);

    // Floating click/touch-drag ANYWHERE on the game canvas (exact mobile Squad Busters feel!)
    canvas.addEventListener('pointerdown', (e) => {
      if (this.engine.currentScreen !== 'playing') return;
      if (this.stickPointerId !== null) return;
      this.stickPointerId = e.pointerId;
      stick.classList.add('dragging');
      canvas.setPointerCapture(e.pointerId);
      maxRadius = Math.max(20, (stick.offsetWidth - knob.offsetWidth) / 2);
      originX = e.clientX;
      originY = e.clientY;
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stickPointerId) return;
      updateFromDelta(e.clientX, e.clientY);
    });
    canvas.addEventListener('pointerup', releasePointer);
    canvas.addEventListener('pointercancel', releasePointer);
    canvas.addEventListener('lostpointercapture', releasePointer);
    window.addEventListener('blur', resetStick);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) resetStick();
    });
  }

  private setTab(tab: PlazaTab): void {
    if (tab === 'squad' && this.activeTab !== tab) {
      this.collectionOpen = false;
      this.req('#squad-grid-view').scrollTop = 0;
    }
    this.activeTab = tab;
    if (tab !== 'squad') {
      this.squadDetailOpen = false;
      this.engine.setShowcaseHero(null);
    }
    this.engine.sound.click();
    this.req('.plaza-topbar').hidden = tab !== 'home';
    this.req('#plaza-tab-home').hidden = tab !== 'home';
    this.req('#plaza-tab-squad').hidden = tab !== 'squad';
    this.req('#plaza-tab-shop').hidden = tab !== 'shop';
    this.req('#plaza-tab-pass').hidden = tab !== 'pass';
    this.req('#plaza-tab-quests').hidden = tab !== 'quests';
    this.req('#plaza-tab-starchest').hidden = tab !== 'starchest';
    this.req('#plaza-tab-plazabuild').hidden = tab !== 'plazabuild';
    this.req('#plaza-tab-journey').hidden = tab !== 'journey';
    this.req('#plaza-tab-creator').hidden = tab !== 'creator';
    this.req('#plaza-tab-modes').hidden = tab !== 'modes';
    this.render(this.engine.getSnapshot());
  }

  private openBalanceDialog(): void {
    this.renderBalanceEditorFields();
    if (!this.dialogBalance.open) {
      this.dialogBalance.showModal();
    }
  }

  private renderBalanceEditorFields(): void {
    const b = this.engine.balance;
    const container = this.req('#balance-controls');
    const fields: {
      key: keyof typeof b;
      label: string;
      min: number;
      max: number;
      step: number;
      unit: string;
    }[] = [
      { key: 'baseMoveSpeed', label: 'Velocidad base', min: 5, max: 13, step: 0.2, unit: '' },
      { key: 'turboSpeedMultiplier', label: 'Turbo velocidad (+75% real)', min: 1.2, max: 2.3, step: 0.05, unit: 'x' },
      { key: 'turboAttackSpeedMultiplier', label: 'Turbo vel. ataque (+120% real)', min: 1.2, max: 2.8, step: 0.05, unit: 'x' },
      { key: 'grassJineteSpeedBonus', label: 'Bonus Montapuercos hierba', min: 1.05, max: 1.8, step: 0.03, unit: 'x' },
      { key: 'bootRegenPerSecond', label: 'Recarga de botas / seg', min: 0.15, max: 1.0, step: 0.02, unit: '' },
      { key: 'bootDrainPerSecond', label: 'Consumo Turbo / seg', min: 0.25, max: 1.4, step: 0.05, unit: '' },
      { key: 'fusionHpMultiplier', label: 'Multiplicador HP Fusión', min: 2.0, max: 4.0, step: 0.1, unit: 'x' },
      { key: 'fusionDamageMultiplier', label: 'Multiplicador Daño Fusión', min: 1.5, max: 3.5, step: 0.1, unit: 'x' },
    ];

    container.innerHTML = '';
    for (const f of fields) {
      const val = Number(b[f.key]);
      const wrap = document.createElement('div');
      wrap.className = 'balance-field';
      wrap.innerHTML = `
        <label><span>${f.label}</span><strong class="num">${val.toFixed(2)}${f.unit}</strong></label>
        <input type="range" min="${f.min}" max="${f.max}" step="${f.step}" value="${val}" />
      `;
      const input = wrap.querySelector('input')!;
      const strong = wrap.querySelector('strong')!;
      input.addEventListener('input', () => {
        const next = Number(input.value);
        strong.textContent = `${next.toFixed(2)}${f.unit}`;
        this.engine.updateBalance({ [f.key]: next });
      });
      container.appendChild(wrap);
    }
  }

  private render(snap: EngineSnapshot): void {
    const muteIcon = snap.profile.muted ? '🔇' : '🔊';
    this.text('#btn-mute', muteIcon);
    this.text('#btn-hud-mute', muteIcon);

    this.elPlaza.hidden = snap.screen !== 'plaza';
    this.elPrematch.hidden = snap.screen !== 'prematch';
    this.elHud.hidden = snap.screen !== 'playing' && snap.screen !== 'paused';
    this.elResults.hidden = snap.screen !== 'results';

    if (snap.screen === 'paused' && !this.dialogPause.open && !this.dialogBalance.open && this.req('#match-loading').hidden) {
      this.paintAtlas(snap);
      this.dialogPause.showModal();
    } else if (snap.screen !== 'paused' && this.dialogPause.open) {
      this.dialogPause.close();
    }

    this.engine.setPlazaCovered(
      snap.screen === 'plaza' && this.activeTab !== 'home' && !(this.activeTab === 'squad' && this.squadDetailOpen),
    );
    if (snap.screen === 'plaza') this.renderPlaza(snap);
    else if (snap.screen === 'prematch') this.renderPrematch(snap);
    else if (snap.screen === 'playing' || snap.screen === 'paused') this.renderHud(snap);
    else if (snap.screen === 'results') this.renderResults(snap);

    this.lastScreen = snap.screen;
  }

  private renderPlaza(snap: EngineSnapshot): void {
    const p = snap.profile;
    const avatar = this.req<HTMLImageElement>('.sb-avatar-box img');
    const portraitSrc = portraitUrl(p.settings.avatar);
    if (avatar.getAttribute('src') !== portraitSrc) avatar.src = portraitSrc;
    this.text('#plaza-player-name', p.playerName);
    this.text('#plaza-trophies', String(p.trophies));
    this.text('#plaza-energy', String(p.portalEnergy));
    this.text('#plaza-wins', String(p.wins));
    this.text('#plaza-coins', p.coins.toLocaleString('es-ES'));
    this.text('#squad-coins-val', p.coins.toLocaleString('es-ES'));
    this.text('#shop-coins-val', p.coins.toLocaleString('es-ES'));
    this.text('#star-panel-coins', p.coins.toLocaleString('es-ES'));
    this.text('#plazabuild-coins-val', p.coins.toLocaleString('es-ES'));
    this.text('#pass-coins-val', p.coins.toLocaleString('es-ES'));
    this.text('#pass-trophies-val', String(p.trophies));
    this.text('#plaza-streak', String(p.winStreak));
    this.text('#plaza-star-tokens', `${p.starTokens}/${STAR_CHEST_COST}`);
    this.text('#squad-stars-val', `${p.starTokens}/${STAR_CHEST_COST}`);
    this.text('#star-panel-tokens', `${p.starTokens}/${STAR_CHEST_COST}`);
    this.text('#plazabuild-stars-val', `${p.starTokens}/${STAR_CHEST_COST}`);
    this.text('#plaza-tickets', `${p.chestTickets}/${p.maxChestTickets}`);
    this.text('#journey-energy-val', String(p.portalEnergy));

    // Top-Left Viaje de Squad progress bar
    const world = WORLD_THEME_BY_ID[snap.activeWorld] ?? WORLD_THEMES[0];
    this.text('#topbar-world-icon', world.icon);
    this.text('#topbar-journey-world', world.name.toUpperCase());
    const nextMs = JOURNEY_MILESTONES.find((m) => p.portalEnergy < m.energy) ?? JOURNEY_MILESTONES[JOURNEY_MILESTONES.length - 1];
    const barPct = Math.min(100, Math.round((p.portalEnergy / Math.max(1, nextMs.energy)) * 100));
    this.req('#topbar-energy-fill').style.width = `${barPct}%`;

    // Gem Pass tier badge
    const passTier = Math.max(1, PASS_TIERS.filter((t) => p.portalEnergy >= t.energy).length);
    this.text('#badge-pass-ready', `NV.${passTier}`);

    // Notification dots & badges (exact Pre-2.0 Plaza feel!)
    const hasFreeDeal = p.dailyDeals.some((d) => d.kind === 'free_gift' && !d.bought);
    this.req('#badge-shop-free').hidden = !hasFreeDeal;

    const readyQuests = p.quests.filter((q) => !q.claimed && q.current >= q.target).length;
    const qBadge = this.req('#badge-quests-ready');
    qBadge.hidden = readyQuests <= 0;
    qBadge.textContent = String(readyQuests);

    this.req('#badge-star-ready').hidden = p.starTokens < STAR_CHEST_COST;

    const readyEvolves = countHeroesReadyToEvolve(p);
    const evBadge = this.req('#badge-evolve-count');
    evBadge.hidden = readyEvolves <= 0;
    evBadge.textContent = String(readyEvolves);

    // Multiplier toggle next to JUGAR button
    const multBtn = this.req('#btn-cycle-mult');
    multBtn.classList.toggle('armed', p.armedMultiplier > 1);
    const totalMults = p.chestMultipliers.x2 + p.chestMultipliers.x3 + p.chestMultipliers.x4;
    this.text('#plaza-mult-label', p.armedMultiplier > 1 ? `x${p.armedMultiplier}` : totalMults > 0 ? `x1` : 'x1');

    // Exact WIN_STREAK_SHOW_ON_PLAY_BUTTON = 2 badge!
    const streakBadge = this.req('#play-streak-badge');
    streakBadge.hidden = p.winStreak < 2;
    streakBadge.textContent = `🔥 RACHA ${p.winStreak}`;



    // Bottom-Right Mode & World Selector Card
    const hand = battleLineup(p);
    this.setHtml(this.req('#plaza-hand'), rarities.map(r => hand.find(id => HERO_BY_ID[id].rarity === r))
      .filter((id): id is string => !!id).map(id => this.heroPortraitMarkup(id, p.heroLevels[id] ?? 1, 'hand-face')).join(''));
    const art = this.req<HTMLImageElement>('#mode-world-art');
    const src = '/local-converted/ui/world_' + world.id + '.png';
    if (art.getAttribute('src') !== src) art.src = src;
    this.text('#mode-card-world', `${world.icon} ${world.name} · ${layoutName(snap.balance.layout)}`);
    this.text('#mode-card-title', snap.balance.gameMode === 'showdown' ? '☠️ SUPERVIVENCIA' : '💎 CAZA DE GEMAS');

    const modLabel =
      snap.balance.selectedModifier === 'random'
        ? '🎲 Aleatorio'
        : `${MODIFIER_BY_ID[snap.balance.selectedModifier].icon} ${MODIFIER_BY_ID[snap.balance.selectedModifier].name}`;
    const diffNames: Record<BotDifficulty, string> = {
      normal: 'Normal',
      competitivo: 'Competitivo',
      top1: 'Top 1 ES',
    };
    const mins = Math.floor(snap.balance.matchDurationSeconds / 60);
    const secs = snap.balance.matchDurationSeconds % 60;
    this.text('#mode-card-meta', `${modLabel} · 🤖 ${diffNames[snap.balance.botDifficulty]} · ${mins}:${String(secs).padStart(2, '0')}`);

    if (this.activeTab === 'squad') this.renderSquadPanel(snap);
    else if (this.activeTab === 'shop') this.renderShopPanel(snap);
    else if (this.activeTab === 'pass') this.renderPassPanel(snap);
    else if (this.activeTab === 'quests') this.renderQuestsPanel(snap);
    else if (this.activeTab === 'starchest') this.renderStarChestPanel(snap);
    else if (this.activeTab === 'plazabuild') this.renderPlazaBuilderPanel(snap);
    else if (this.activeTab === 'journey') this.renderJourneyPanel(snap);
    else if (this.activeTab === 'modes') this.renderModesPanel(snap);
  }

  private heroPortraitMarkup(heroId: string, level: number, sizeClass: string, base = false): string {
    const h = HERO_BY_ID[heroId];
    if (!h) return '';
    const outfit = !base && this.engine.profile.outfits[heroId];
    const url = outfit ? outfitPortrait(outfit) :
      getHeroPortraitUrl(h, level) ??
      AssetLibrary.getRenderedPortrait(heroId) ??
      AssetLibrary.getRenderedPortrait(h.modelAlias);
    if (url) {
      return `<img class="${sizeClass}" src="${url}" alt="${escapeHtml(h.name)}" draggable="false" />`;
    }
    return `<span class="${sizeClass}-emoji">${h.visuals.iconEmoji}</span>`;
  }

  private renderShopPanel(snap: EngineSnapshot): void {
    const daily: { key: string; className: string; html: string }[] = [];
    const extras: typeof daily = [];

    for (const deal of snap.profile.dailyDeals) {
      const hero = deal.heroId ? HERO_BY_ID[deal.heroId] : null;
      const canBuy = !deal.bought && snap.profile.coins >= deal.cost;
      const isDaily = deal.kind === 'free_gift' || deal.kind === 'hero_babies';
      const themeClass =
        deal.kind === 'free_gift'
          ? 'theme-free'
          : hero
            ? `theme-${hero.rarity}`
            : deal.kind === 'chest_tickets'
              ? 'theme-gold'
              : deal.multiplierValue === 4
                ? 'theme-epic'
                : deal.multiplierValue === 3
                  ? 'theme-rare'
                  : 'theme-common';

      const art = hero
        ? this.heroPortraitMarkup(hero.id, 1, 'hero-portrait')
        : deal.kind === 'chest_tickets'
          ? '<img src="/local-converted/ui/icon_ticket.png" alt="Boletos" style="width:92px;height:92px;object-fit:contain" draggable="false" />'
          : `<span style="font-size:2.6rem;font-weight:950;color:#fef08a;text-shadow:var(--stroke-lg)">x${deal.multiplierValue ?? 2}</span>`;

      (isDaily ? daily : extras).push({
        key: deal.id,
        className: `sc-shop-card ${themeClass}${deal.kind === 'free_gift' ? ' free-deal' : ''}${deal.bought ? ' bought' : ''}`,
        html: `
        <span class="sc-shop-qty-tag num">×${deal.amount}</span>
        <div class="sc-card-art" style="width:118px;height:118px">${art}</div>
        <strong class="sc-shop-title">${hero ? `${escapeHtml(hero.name)} Bebé` : deal.title}</strong>
        <span class="sc-shop-sub">${deal.subtitle}</span>
        <button class="btn-play-primary compact" type="button" style="width:100%${canBuy ? '"' : ';opacity:0.55" disabled'}>
          ${deal.bought ? '✅ RECLAMADO' : deal.cost === 0 ? '🎁 ¡GRATIS!' : `<img class="ui-ico xs" src="/local-converted/ui/icon_coin.png" alt="" /> ${deal.cost.toLocaleString('es-ES')}`}
        </button>
      `,
      });
    }
    const buy = (id: string) => void this.engine.buyDailyDeal(id);
    this.syncCards(this.req('#shop-grid-daily'), 'div', daily, buy);
    this.syncCards(this.req('#shop-grid-extras'), 'div', extras, buy);
  }

  private renderPlazaBuilderPanel(snap: EngineSnapshot): void {
    const p = snap.profile;
    const container = this.req('#plazabuild-grid');
    if (!container.querySelector('#plazabuild-cards')) {
      container.innerHTML = `
        <div id="plazabuild-title" class="sc-section-ribbon gold"></div>
        <div id="plazabuild-cards" class="sc-shop-row"></div>
      `;
    }
    this.text('#plazabuild-title', `🏗️ CONSTRUYE EDIFICIOS 3D REALES EN TU PLAZA (${p.unlockedPlazaBuildings.length}/${PLAZA_UPGRADES.length})`);
    this.syncCards(this.req('#plazabuild-cards'), 'div', PLAZA_UPGRADES.map((b) => {
      const owned = p.unlockedPlazaBuildings.includes(b.id);
      const canBuy = !owned && p.coins >= b.cost;
      return {
        key: b.id,
        className: `sc-shop-card ${owned ? 'theme-free' : 'theme-common'}`,
        html: `
        <span class="sc-shop-qty-tag">+${b.starTokens} ⭐</span>
        <div class="sc-card-art" style="width:100px;height:100px;font-size:3rem">${iconMarkup(b.icon)}</div>
        <strong class="sc-shop-title">${b.name}</strong>
        <span class="sc-shop-sub">${b.desc}</span>
        <span class="sc-shop-sub" style="color:#fde047">+${b.portalEnergy} ⚡ Viaje · +${b.starTokens} ⭐ Estelar</span>
        <button class="btn-play-primary compact" type="button" style="width:100%${canBuy ? '"' : ';opacity:0.6" disabled'}>
          ${owned ? '✅ CONSTRUIDO EN TU PLAZA' : `${COIN} ${b.cost.toLocaleString('es-ES')}`}
        </button>
      `,
      };
    }), (id) => void this.engine.buyPlazaUpgrade(id));
  }

  private renderPassPanel(snap: EngineSnapshot): void {
    const p = snap.profile;
    this.syncCards(this.req('#pass-list'), 'div', PASS_TIERS.map((tier) => {
      const unlocked = p.portalEnergy >= tier.energy;
      const claimed = p.claimedMilestones.includes(tier.id);
      return {
        key: String(tier.id),
        className: `journey-row${unlocked && !claimed ? ' unlocked' : ''}`,
        html: `
        <div style="display:flex;align-items:center;gap:12px">
          <span style="font-size:2rem">${iconMarkup(tier.icon)}</span>
          <div>
            <strong>${tier.title}</strong>
            <div style="font-size:0.8rem;color:#bae6fd;font-weight:800">
              ⚡ ${Math.min(p.portalEnergy, tier.energy)} / ${tier.energy} Energía · ${COIN} ${tier.coins.toLocaleString('es-ES')} Monedas
            </div>
          </div>
        </div>
        <button class="${unlocked && !claimed ? 'btn-play-primary compact' : 'btn-secondary small-btn'}" type="button" ${
          unlocked && !claimed ? '' : 'disabled style="opacity:0.55"'
        }>
          ${claimed ? '✅ Reclamado' : unlocked ? '🎁 Reclamar' : '🔒 Bloqueado'}
        </button>
      `,
      };
    }), (id) => void this.engine.claimPassTier(Number(id)));
  }

  private renderHunts(snap: EngineSnapshot): void {
    const id = this.huntWorld ?? snap.activeWorld;
    const book = snap.profile.hunts;
    this.syncCards(this.req('#hunt-picker'), 'button', WORLD_THEMES.map(w => {
      const boss = WORLD_BOSS_META[w.id];
      const count = book[w.id]?.length ?? 0;
      return {
        key: w.id,
        className: 'hunt-pick' + (w.id === id ? ' selected' : ''),
        html: `<img src="/bosses/${boss.alias}.webp" alt="${boss.name}" draggable="false">
          <span aria-label="${count} de 3">${'★'.repeat(count)}<i>${'★'.repeat(3-count)}</i></span>`,
      };
    }), key => {
      this.huntWorld = key as WorldThemeId;
      this.engine.sound.click();
      this.renderHunts(this.engine.getSnapshot());
    });
    for (const button of this.req('#hunt-picker').querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.card === id));
    }
    const world = WORLD_THEME_BY_ID[id];
    const boss = WORLD_BOSS_META[id];
    const attack = attacks[id];
    const tip = attack.hole > 0 ? 'Métete en el centro del anillo o sal por el borde.'
      : attack.target === 'prey' ? 'Marca tu posición. Muévete en cuanto aparezca el círculo.'
      : 'Aléjate del jefe cuando veas el círculo rojo.';
    this.setHtml(this.req('#hunt-detail'), `
      <div class="hunt-art" style="--sky:${world.skyColor}; --land:${world.cliffColor}">
        <img class="hunt-land" src="/local-converted/ui/world_${id}.png" alt="">
        <img class="hunt-boss" src="/bosses/${boss.alias}.webp" alt="">
        <span>${world.name}</span>
      </div>
      <div class="hunt-copy">
        <h3>${boss.name.slice(boss.name.indexOf(' ') + 1)}</h3>
        <p><b>${attack.name}.</b> ${tip} Después del golpe recibe un 50 % más de daño.</p>
        <ul>${GOALS.map(goal => {
          const done = book[id]?.includes(goal);
          return `<li class="${done ? 'earned' : ''}"><span>${done ? '✓' : '☆'}</span>${HUNT_GOALS[goal]}
            <strong>${done ? 'Hecho' : '+' + HUNT_REWARD}<img src="/local-converted/ui/icon_star.png" alt=" fichas"></strong></li>`;
        }).join('')}</ul>
        <small>Cada objetivo da fichas estelares una vez por mundo, al terminar la partida.</small>
        <button id="hunt-play" type="button">JUGAR <span>Gigantes del Centro</span></button>
      </div>`);
  }

  private renderQuestsPanel(snap: EngineSnapshot): void {
    const monsters = this.bookTab === 'book-monsters';
    this.req('#quests-list').hidden = this.bookTab !== 'book-quests';
    this.req('#btn-reset-quests').hidden = this.bookTab !== 'book-quests';
    this.req('#hunt-book').hidden = this.bookTab !== 'book-hunts';
    this.req('#monster-book').hidden = !monsters;
    for (const id of ['book-quests', 'book-hunts', 'book-monsters']) {
      this.req('#' + id).setAttribute('aria-pressed', String(this.bookTab === id));
    }
    const total = WORLD_THEMES.reduce((n, w) => n + (snap.profile.hunts[w.id]?.length ?? 0), 0);
    this.text('#hunt-total', `${total}/${WORLD_THEMES.length * GOALS.length}`);
    if (monsters) {
      const records = snap.profile.monsters;
      this.text('#collection-count', book.filter(q => records[q.id]).length + '/' + book.length + ' descubiertos');
      this.syncCards(this.req('#monster-list'), 'button', book.map(q => {
        const count = records[q.id] ?? 0;
        const {level, target, reward} = milestone(q.id, count);
        const area = q.world ? WORLD_THEME_BY_ID[q.world].name : q.modifier ? MODIFIER_BY_ID[q.modifier].name
          : q.kind === 'slime' || q.kind === 'skeleton' ? 'Caminos exteriores' : 'Isla central';
        return {
          key: q.id, className: 'monster-entry' + (count ? ' discovered' : ''),
          html: `<span class="monster-portrait"><img src="/bosses/${q.alias}.webp" alt="" draggable="false">
              <small>Nv. ${level}</small></span>
            <span class="monster-info"><strong>${q.name}</strong><small>${area}</small>
              <span class="monster-track"><i style="width:${Math.min(100,count/target*100)}%"></i>
                <b>${reward ? count + ' / ' + target : count + ' · Máx.'}</b></span></span>
            <span class="monster-play">${reward ? `<span>+${reward}<img src="/local-converted/ui/icon_energy.png" alt=" energía"></span>` : ''}
              <b>Jugar</b></span>`,
        };
      }), id => {
        const q = book.find(entry => entry.id === id);
        if (!q || !this.req('#match-loading').hidden) return;
        this.engine.quarry = q;
        this.engine.updateBalance({selectedWorld: q.world ?? this.engine.balance.selectedWorld,
          selectedModifier: q.modifier ?? 'lluvia_gemas'});
        this.setTab('home');
        void this.launchMatch();
      });
      return;
    }
    if (this.bookTab === 'book-hunts') {
      this.renderHunts(snap);
      return;
    }
    this.syncCards(this.req('#quests-list'), 'div', snap.profile.quests.map((q) => {
      const done = q.current >= q.target;
      const pct = Math.min(100, Math.round((q.current / Math.max(1, q.target)) * 100));
      return {
        key: q.id,
        className: `journey-row${done && !q.claimed ? ' unlocked' : ''}`,
        html: `
        <div style="display:flex;align-items:center;gap:12px;flex:1">
          <span style="font-size:2rem">${iconMarkup(q.icon)}</span>
          <div style="flex:1">
            <strong>${q.title}</strong>
            <div style="font-size:0.8rem;color:#bae6fd;font-weight:800">
              Progreso: <span class="num">${q.current}/${q.target}</span> (${pct}%) · Recompensa: ${COIN} ${q.rewardCoins.toLocaleString('es-ES')} + ⚡ ${q.rewardPortalEnergy}
            </div>
          </div>
        </div>
        <button class="${done && !q.claimed ? 'btn-play-primary compact' : 'btn-secondary small-btn'}" type="button" ${
          done && !q.claimed ? '' : 'disabled style="opacity:0.55"'
        }>
          ${q.claimed ? '✅ Reclamada' : done ? '🎁 Reclamar' : `${pct}%`}
        </button>
      `,
      };
    }), (id) => void this.engine.claimQuest(id));
  }

  private renderStarChestPanel(snap: EngineSnapshot): void {
    const p = snap.profile;
    const pct = Math.min(100, Math.round((p.starTokens / STAR_CHEST_COST) * 100));
    const missing = Math.max(0, STAR_CHEST_COST - p.starTokens);
    const coinTopUp = missing * 100;
    const untilPity = STAR_CHEST_PITY_COUNT - (p.starChestsOpened % STAR_CHEST_PITY_COUNT);

    const body = this.req('#starchest-body');
    const rev = this.lastStarReveal;
    const revHero = rev ? HERO_BY_ID[rev.heroId] : null;

    this.setHtml(body, `
      ${
        rev && revHero
          ? `<div class="starchest-reveal">
              <div class="hero-portrait-wrap" style="width:76px;height:76px;background:${RARITY_META[revHero.rarity].bg}">
                ${this.heroPortraitMarkup(revHero.id, rev.tierLevel, 'hero-portrait')}
              </div>
              <div>
                <div style="font-size:0.78rem;font-weight:950;color:#7e22ce">${rev.wasPity ? '👑 ¡PITY GARANTIZADO (COFRE #10)!' : '⭐ ¡COFRE ESTELAR ABIERTO!'}</div>
                <strong style="font-size:1.3rem">${escapeHtml(revHero.name)} · ${EVOLUTION_TIERS[rev.tierLevel - 1].stars} ${rev.tierName.toUpperCase()}</strong>
                <div style="font-size:0.84rem;font-weight:800">¡Añadido directamente a tu Escuadrón!</div>
              </div>
            </div>`
          : ''
      }
      <div class="starchest-card">
        <img src="/local-converted/ui/icon_star_chest.png" alt="Cofre Estelar" style="width:116px;height:102px;object-fit:contain;filter:drop-shadow(0 6px 0 rgba(26,17,38,0.85))" draggable="false" />
        <strong style="font-size:1.45rem;color:#fef08a;text-shadow:var(--stroke-sm)">COFRE ESTELAR PRE-2.0</strong>
        <div class="star-progress-track">
          <div class="star-progress-fill" style="width:${pct}%"></div>
          <span class="star-progress-label num">⭐ ${p.starTokens} / ${STAR_CHEST_COST} FICHAS ESTELARES</span>
        </div>
        <div style="font-size:0.86rem;color:#e0f2fe;font-weight:800">
          ${
            untilPity === 1
              ? '👑 ¡EL PRÓXIMO COFRE GARANTIZA ULTRA (4★) O DEFINITIVO (5★)!'
              : `Cofres hasta Ultra/Definitivo garantizado: <strong class="num">${untilPity}</strong> · Abiertos: <strong class="num">${p.starChestsOpened}</strong>`
          }
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin-top:4px">
          ${
            missing === 0
              ? `<button id="btn-open-starchest" class="btn-play-primary compact" type="button">⭐ ABRIR COFRE ESTELAR (500 ⭐)</button>`
              : `<button id="btn-open-starchest-coins" class="btn-play-primary compact" type="button" ${
                  p.coins < coinTopUp ? 'disabled style="opacity:0.55"' : ''
                }>⭐ ABRIR COMPLETANDO CON ${COIN} ${coinTopUp.toLocaleString('es-ES')}</button>`
          }
          <button id="btn-goto-squad-from-star" class="btn-secondary small-btn" type="button">🛡️ Ir a Evolucionar Héroes</button>
        </div>
      </div>
    `);
  }

  private bindStarChest(): void {
    this.req('#starchest-body').addEventListener('click', (e) => {
      const id = (e.target as Element).closest('button')?.id;
      if (id === 'btn-goto-squad-from-star') this.setTab('squad');
      if (id !== 'btn-open-starchest' && id !== 'btn-open-starchest-coins') return;
      this.lastStarReveal = this.engine.openStarChest(id === 'btn-open-starchest-coins') ?? this.lastStarReveal;
      this.renderStarChestPanel(this.engine.getSnapshot());
    });
  }

  private renderJourneyPanel(snap: EngineSnapshot): void {
    const { portalEnergy, claimedMilestones } = snap.profile;
    this.syncCards(this.req('#journey-list'), 'div', JOURNEY_MILESTONES.map((ms) => {
      const unlocked = portalEnergy >= ms.energy;
      const claimed = claimedMilestones.includes(ms.id);
      return {
        key: String(ms.id),
        className: `journey-row${unlocked && !claimed ? ' unlocked' : ''}`,
        html: `
        <div style="display:flex;align-items:center;gap:12px">
          <span style="font-size:2rem">${iconMarkup(ms.icon)}</span>
          <div>
            <strong>${ms.title}</strong>
            <div style="font-size:0.8rem;color:#bae6fd;font-weight:700">
              ⚡ ${Math.min(portalEnergy, ms.energy)} / ${ms.energy} Energía · Recompensa: ${COIN} ${ms.rewardCoins}
            </div>
          </div>
        </div>
        <button class="${unlocked && !claimed ? 'btn-play-primary compact' : 'btn-secondary small-btn'}" type="button" ${
          unlocked && !claimed ? '' : 'disabled style="opacity:0.55"'
        }>
          ${claimed ? '✅ Reclamado' : unlocked ? `<span>🎁 Reclamar ${COIN}${ms.rewardCoins}</span>` : '🔒 Bloqueado'}
        </button>
      `,
      };
    }), (id) => void this.engine.claimMilestone(Number(id)));
  }

  private renderHeroGrid(snap: EngineSnapshot): void {
    const { heroLevels, heroProgress } = snap.profile;
    const lineup = new Set(snap.profile.activeLineup);
    const deck = battleLineup(snap.profile);
    const next = new Set(deck);
    this.req('#battle-roster').hidden = this.collectionOpen;
    this.req('#hero-grid').hidden = !this.collectionOpen;
    this.req('#show-next').setAttribute('aria-pressed', String(!this.collectionOpen));
    this.req('#show-collection').setAttribute('aria-pressed', String(this.collectionOpen));
    this.text('#lineup-info', deck.length < lineup.size
      ? 'Los cofres de la próxima partida saldrán de este grupo. Cambia al terminar la batalla.'
      : 'Estos son los personajes que pueden salir en tus cofres.');
    const cards = this.collectionOpen ? HERO_ROSTER : deck.map(id => HERO_BY_ID[id]);
    this.syncCards(this.req(this.collectionOpen ? '#hero-grid' : '#battle-cards'), 'button', cards.map((hero) => {
      const lvl = heroLevels[hero.id] ?? 1;
      const tier = EVOLUTION_TIERS[Math.min(EVOLUTION_TIERS.length - 1, lvl - 1)];
      const inv = heroProgress[hero.id] ?? EMPTY_INVENTORY;
      const barPct = Math.min(100, Math.round((inv.babies / BABIES_PER_MERGE) * 100));
      return {
        key: hero.id,
        className: `sc-hero-card rar-${hero.rarity}${lineup.has(hero.id) ? '' : ' inactive'}`,
        html: `
          ${this.collectionOpen && next.has(hero.id) ? '<span class="next-mark" title="Próxima batalla">✓</span>' : ''}
          ${this.collectionOpen && outfitsFor(hero.id).length ? '<span class="outfit-mark" title="Aspectos disponibles">👕</span>' : ''}
          <div class="sc-card-art">${this.heroPortraitMarkup(hero.id, lvl, 'hero-portrait')}</div>
          <span class="sc-card-stars">${tier.stars}</span>
          <span class="sc-card-name">${escapeHtml(hero.name)}</span>
          ${
            getReadyMergeTier(inv) !== null
              ? `<span class="sc-evolve-banner">⬆️ ¡EVOLUCIONAR!</span>`
              : `<div class="sc-card-bar">
                  <div class="sc-card-bar-fill" style="width:${barPct}%"></div>
                  <span class="sc-card-bar-text num">${inv.babies}/${BABIES_PER_MERGE}</span>
                </div>`
          }
        `,
      };
    }), (heroId) => {
      this.previewLevel = undefined;
      this.selectedHeroId = heroId;
      this.squadDetailOpen = true;
      this.lastEvolveNotice = '';
      this.engine.sound.click();
      this.engine.setShowcaseHero(heroId);
      this.render(this.engine.getSnapshot());
    });
  }

  private renderSquadPanel(snap: EngineSnapshot): void {
    this.text('#lineup-count', `${snap.profile.activeLineup.filter((id) => HERO_BY_ID[id]).length}/${HERO_ROSTER.length}`);
    const panel = this.req('#plaza-tab-squad');
    const gridView = this.req('#squad-grid-view');
    const detailView = this.req('#squad-detail-view');

    this.req('#squad-tabs').hidden = this.squadDetailOpen;
    panel.classList.toggle('sc-detail-open', this.squadDetailOpen);
    gridView.hidden = this.squadDetailOpen;
    detailView.hidden = !this.squadDetailOpen;
    this.text('#squad-header-title', this.squadDetailOpen
      ? `🛡️ ${(HERO_BY_ID[this.selectedHeroId]?.name ?? 'HÉROE').toUpperCase()}`
      : 'SQUAD');

    if (!this.squadDetailOpen) {
      this.renderHeroGrid(snap);
      return;
    }

    // Detail View: Live 3D rotating hero pedestal on the left + Supercell Evolution & Star Abilities on the right!
    const hero = HERO_BY_ID[this.selectedHeroId] ?? HERO_ROSTER[0];
    const lvl = snap.profile.heroLevels[hero.id] ?? 1;
    const tier = EVOLUTION_TIERS[Math.min(EVOLUTION_TIERS.length - 1, lvl - 1)];
    const rarity = RARITY_META[hero.rarity];
    const inLineup = snap.profile.activeLineup.includes(hero.id);
    const inv = snap.profile.heroProgress[hero.id] ?? EMPTY_INVENTORY;
    const readyTier = getReadyMergeTier(inv);
    const preview = this.previewLevel;
    const displayed = preview === undefined ? tier : EVOLUTION_TIERS[preview - 1];
    const variant = evolutionModel(hero.id, displayed.level);
    const modelTier = variant ? EVOLUTION_TIERS[Number(variant.slice(-1)) - 1] : EVOLUTION_TIERS[1];
    const hpNow = Math.round(hero.hp * displayed.hpMult);
    const dmgNow = Math.round((hero.dps ?? hero.damage) * displayed.dmgMult);

    this.setHtml(this.req('#hero-stage-banner'), `
      <h3>${escapeHtml(hero.name)}</h3>
      <div class="sc-stage-tags">
        <span class="sc-stage-tag" style="background:${rarity.color}">${rarity.label.toUpperCase()}</span>
        <span class="sc-stage-tag" style="background:#0284c7">${hero.classLabel.toUpperCase()}</span>
        <span class="sc-stage-tag" style="background:#ca8a04">${preview ? 'VISTA · ' : ''}${displayed.stars} ${displayed.name.toUpperCase()}</span>
      </div>
    `);

    const mergeButtonHtml =
      readyTier !== null
        ? (() => {
            const fromTier = EVOLUTION_TIERS[readyTier - 1];
            const toTier = EVOLUTION_TIERS[readyTier];
            return `<button id="btn-evolve-hero" class="btn-play-primary compact" style="width:100%" type="button">
              ⬆️ EVOLUCIONAR: 10 ${fromTier.name} → 1 ${toTier.name} (+${toTier.mergeStarTokens} ⭐)
            </button>`;
          })()
        : `<button class="btn-secondary" style="width:100%;opacity:0.7" type="button" disabled>
            Faltan ${Math.max(0, BABIES_PER_MERGE - inv.babies)} Bebés para Clásico
          </button>`;

    const starAbilities = hero.starAbilities ?? [
      hero.passiveDesc,
      'Mejora de ataque base y estadísticas de Clásico.',
      hero.fusionDesc,
      'Potenciación competitiva de nivel Ultra.',
      'Forma Definitiva al máximo poder.',
    ];

    const outfits = outfitsFor(hero.id);
    const selected = snap.profile.outfits[hero.id] || '';
    const options = [{ alias: '', name: 'Original' }, ...outfits];
    const current = options.find(item => item.alias === selected)!;
    this.setHtml(this.req('#hero-inspector'), `
      ${outfits.length ? `<section class="outfit-picker" aria-label="Aspectos">
        <div><span>ASPECTOS</span><strong>${escapeHtml(current.name)}</strong></div>
        <div class="outfit-list">${options.map(({alias, name}) => `
          <button type="button" data-outfit="${alias}" aria-pressed="${selected === alias}" aria-label="${escapeHtml(name)}" title="${escapeHtml(name)}">
            ${alias ? `<img alt="" src="${outfitPortrait(alias)}" draggable="false">` : this.heroPortraitMarkup(hero.id, lvl, 'base-face', true)}
          </button>`).join('')}</div>
      </section>` : ''}
      ${mergeButtonHtml}
      ${this.lastEvolveNotice ? `<div style="font-size:0.85rem;font-weight:950;color:#4ade80;text-align:center">${this.lastEvolveNotice}</div>` : ''}

      <div class="evo-caption">
        <span aria-live="polite">${preview ? 'Vista previa · ' + displayed.name : 'Toca una fase para verla en 3D'}${(preview || !selected) && modelTier !== displayed ? ' · Modelo ' + modelTier.name : ''}</span>
        ${preview ? '<button data-evo="0" type="button">Volver a mi héroe</button>' : ''}
      </div>
      <div class="sc-evo-staircase">
        ${EVOLUTION_TIERS.map(t => `
          <button type="button" class="sc-evo-step${t.level < 5 && inv[t.key] >= BABIES_PER_MERGE ? ' ready' : ''}"
            data-evo="${t.level}" aria-pressed="${displayed.level === t.level && (!!preview || !selected)}"
            aria-label="Ver ${t.name} en 3D · ${inv[t.key]} copias">
            <span>${t.stars}</span>${['Bebé','Clásico','Súper','Ultra','Def.'][t.level - 1]}<strong class="num">${inv[t.key]}</strong>
          </button>`).join('')}
      </div>

      <div class="sc-stat-row">
        <div class="sc-stat-pill"><span>❤️ VIDA</span><strong class="num">${hpNow}</strong></div>
        <div class="sc-stat-pill"><span>⚔️ DPS</span><strong class="num">${dmgNow}</strong></div>
        <div class="sc-stat-pill"><span>🎯 RANGO</span><strong>${hero.isRanged ? 'Distancia' : 'Melee'}</strong></div>
        <div class="sc-stat-pill"><span>📐 FILA</span><strong>${hero.formation === 'front' ? 'Frente' : hero.formation === 'back' ? 'Atrás' : 'Media'}</strong></div>
      </div>

      <div class="star-abilities-list">
        ${starAbilities
          .map((desc, idx) => {
            const unlocked = lvl >= idx + 1;
            const t = EVOLUTION_TIERS[idx];
            return `<div class="sc-star-ability ${unlocked ? 'unlocked' : 'locked'}">
              <strong>${unlocked ? '✅' : '🔒'} ${t.stars} ${t.name}:</strong> ${desc}
            </div>`;
          })
          .join('')}
      </div>

      <button id="btn-toggle-lineup" class="btn-secondary" style="width:100%" type="button">
        ${inLineup ? 'Quitar de la rotación' : 'Añadir a la rotación'}
      </button>
    `);
  }

  private bindHeroInspector(): void {
    this.req('#hero-inspector').addEventListener('click', (e) => {
      const id = (e.target as Element).closest('button')?.id;
      const heroId = this.selectedHeroId;
      const outfit = (e.target as Element).closest<HTMLElement>('[data-outfit]')?.dataset.outfit;
      const evo = (e.target as Element).closest<HTMLElement>('[data-evo]')?.dataset.evo;
      if (evo !== undefined) {
        this.engine.sound.click();
        this.previewLevel = Number(evo) || undefined;
        this.engine.setShowcaseHero(heroId, this.previewLevel);
      } else if (outfit !== undefined) {
        this.previewLevel = undefined;
        this.engine.sound.click();
        this.engine.equipOutfit(heroId, outfit);
      } else if (id === 'btn-evolve-hero') {
        this.previewLevel = undefined;
        const res = this.engine.evolveHero(heroId);
        if (!res) return;
        this.lastEvolveNotice = `✨ ¡Evolucionado a ${res.newTierName}! +${res.starTokens} ⭐ Fichas Estelares · +${res.portalEnergy} ⚡ Viaje`;
        this.engine.setShowcaseHero(heroId);
      } else if (id === 'btn-toggle-lineup') {
        this.lastEvolveNotice = this.engine.toggleLineupHero(heroId)
          ? ''
          : `⚠️ El mazo necesita al menos ${MIN_LINEUP} héroes`;
      } else return;
      this.renderSquadPanel(this.engine.getSnapshot());
    });
  }

  private renderModesPanel(snap: EngineSnapshot): void {
    this.syncCards(this.req('#world-cards'), 'button', WORLD_THEMES.map((w) => ({
      key: w.id,
      className: `world-card${snap.activeWorld === w.id ? ' active' : ''}`,
      html: `<img class="world-card-banner" src="/local-converted/ui/world_${w.id}.png" alt="${w.name}" draggable="false" /><span>${w.icon} ${w.name}</span>`,
    })), (id) => {
      this.engine.sound.click();
      this.engine.updateBalance({ selectedWorld: id as WorldThemeId });
    });

    const cards = this.req('#arena-cards');
    const world = snap.activeWorld;
    const hunting = snap.balance.selectedModifier === 'treasure';
    const records = snap.profile.routeRecords;
    this.req('#route-summary').hidden = !hunting;
    if (hunting) {
      const completed = Object.values(records).filter(best => best === 3).length;
      this.text('#route-summary', `Rutas ${completed}/27 · +${ROUTE_REWARD} fichas estelares al completar cada mapa por primera vez. Cada X en menos de 20 s da 4 gemas extra.`);
    }
    this.syncCards(cards, 'button', availableLayouts(world).map(layout => ({
      key: layout,
      className: 'arena-option' + (snap.balance.layout === layout ? ' active' : ''),
      html: `<canvas width="256" height="256" aria-hidden="true" data-world="${world}"></canvas>
        <span>${layoutName(layout)}</span>
        ${hunting ? `<small class="route-score">${records[routeId(world, layout)] ?? 0}/3</small>` : ''}`,
    })), id => {
      this.engine.sound.click();
      this.engine.updateBalance({ layout: id as ArenaLayout });
    });
    for (const button of cards.querySelectorAll('button')) {
      const layout = button.dataset.card as ArenaLayout;
      button.setAttribute('aria-pressed', String(layout === snap.balance.layout));
      const canvas = button.querySelector('canvas')!;
      if (!canvas.dataset.requested) {
        canvas.dataset.requested = '1';
        void paintArenaPreview(canvas, world, layout);
      }
    }

    const allOptions: { id: ModifierId | 'random'; name: string; desc: string; art: string }[] = [
      { id: 'random', name: 'Aleatorio', desc: 'Se revela un modificador al azar al entrar.', art: 'banner_gem_hunt' },
      ...MODIFIERS.map((m) => ({ id: m.id, name: m.name, desc: m.desc, art: `mod_${m.id}` })),
    ];
    this.syncCards(this.req('#modifier-cards'), 'button', allOptions.map((opt) => ({
      key: opt.id,
      className: `mod-card${snap.balance.selectedModifier === opt.id ? ' active' : ''}`,
      html: `
        <img class="mod-card-art" src="/local-converted/ui/${opt.art}.png" alt="${opt.name}" draggable="false" />
        <strong>${opt.name}</strong>
        <p>${opt.desc}</p>
      `,
    })), (id) => {
      this.engine.sound.click();
      this.engine.updateBalance({ selectedModifier: id as ModifierId | 'random' });
    });

    document.querySelectorAll<HTMLButtonElement>('#seg-gamemode button').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === snap.balance.gameMode);
    });
    document.querySelectorAll<HTMLButtonElement>('#seg-difficulty button').forEach((b) => {
      b.classList.toggle('active', b.dataset.diff === snap.balance.botDifficulty);
    });
    document.querySelectorAll<HTMLButtonElement>('#seg-duration button').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.dur) === snap.balance.matchDurationSeconds);
    });
    document.querySelectorAll<HTMLButtonElement>('#seg-bots button').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.bots) === snap.balance.botCount);
    });
  }

  private renderPrematch(snap: EngineSnapshot): void {
    const mod = MODIFIER_BY_ID[snap.activeModifier];


    const world = WORLD_THEME_BY_ID[snap.activeWorld] ?? WORLD_THEMES[0];
    const modeTag = snap.balance.gameMode === 'showdown' ? '☠️ SUPERVIVENCIA' : '💎 CAZA DE GEMAS';
    this.text('#prematch-world-kicker', `${world.icon} ${world.name.toUpperCase()} · ${layoutName(snap.balance.layout)} · ${modeTag}`);
    this.req<HTMLImageElement>('#prematch-mod-art').src = `/local-converted/ui/mod_${snap.activeModifier}.png`;
    this.text('#prematch-mod-name', mod.name);
    this.text('.prematch-prompt', mod.id === 'fusion_inicial' ? 'ELIGE TU FUSIÓN' : 'ELIGE TU PRIMER PERSONAJE');
    this.text('#prematch-mod-desc', mod.desc);

    const offer = snap.pendingOffer;
    if (!offer) return;
    const key = `pre|${offer.choices.map((c) => c.heroId).join(',')}`;
    if (key === this.lastOfferKey && this.lastScreen === 'prematch') return;
    this.lastOfferKey = key;

    this.renderChoiceCards(this.req('#prematch-choices'), offer.choices, snap);
  }

  private paintAtlas(snap: EngineSnapshot): void {
    const ctx = this.req<HTMLCanvasElement>('#atlas-map').getContext('2d')!;
    const label = this.engine.paintRadar(ctx, true);
    this.text('#atlas-title', WORLD_THEME_BY_ID[snap.activeWorld].name + ' · ' + layoutName(snap.balance.layout));
    this.req('#atlas-hazard').hidden = !this.engine.hazardHint;
    this.text('#atlas-hazard', this.engine.hazardHint);
    this.text('#atlas-hint', label || (snap.treasure?.active ? 'Sigue la X o toca para marcar otra ruta.' : 'Toca el mapa para marcar una ruta.'));
    this.req('#atlas-clear').hidden = !label;
  }

  private renderHud(snap: EngineSnapshot): void {
    const ps = snap.playerSquad;
    if (!ps) return;

    const totalSec = Math.max(0, Math.ceil(snap.remainingSeconds));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    const timerEl = this.req('#hud-timer');
    // Authentic Squad Busters 1.0 timer: "3:54" normally, giant bold seconds "40" under 1 minute!
    this.text('#hud-timer', totalSec < 60 ? String(totalSec) : `${m}:${String(s).padStart(2, '0')}`);
    timerEl.classList.toggle('urgent', snap.finalMinuteActive);

    const mod = MODIFIER_BY_ID[snap.activeModifier];
    const t = snap.treasure;
    const menu = this.req('#feast-menu');
    menu.hidden = mod.id !== 'feast';
    if (!menu.hidden) this.setHtml(menu, FOODS.map(food =>
      `<img class="${ps.menu.has(food) ? 'served' : ''}" src="${foodIcon(food)}" alt="">`).join(''));
    this.text('#hud-mod-pill', mod.id === 'deshielo' ? 'Deshielo · +' + snap.melted*3 + ' 💎' : mod.id === 'feast' ? `Menú ${ps.menu.size}/3` : t ? (t.active ? 'Tesoro ' + t.found + '/3' + (t.seconds ? ' · ' + t.seconds + 's' : '') : '¡Ruta 3/3!') : mod.id === 'gigantes_centro' ? `Caza ★ ${snap.huntCount}/3` : mod.name);
    if (mod.id === 'pinata_party') this.text('#hud-mod-pill', `Palos ${ps.sticks % sticksPerKey}/${sticksPerKey} · 🔑 ${Math.floor(ps.sticks / sticksPerKey)}`);
    if (mod.id === 'anillos') this.text('#hud-mod-pill', '×' + ps.rings + (snap.nextRing === null ? ' · Final' : ' · ' + snap.nextRing + 's'));
    const modArt = this.req<HTMLImageElement>('#hud-mod-art');
    const track = this.engine.huntProgress;
    const quarry = this.engine.quarry;
    if (track && quarry) {
      this.text('#hud-mod-pill', track.reward ? `${track.count}/${track.target} · Nv.${track.level}` : '¡Máximo!');
      modArt.alt = quarry.name;
    } else modArt.alt = '';
    const modSrc = quarry ? `/bosses/${quarry.alias}.webp` : `/local-converted/ui/mod_${snap.activeModifier}.png`;
    if (modArt.getAttribute('src') !== modSrc) modArt.src = modSrc;
    this.req('#hud-phase-alert').hidden = !snap.finalMinuteActive;
    if (snap.finalMinuteActive) {
      const closing = snap.balance.gameMode === 'showdown' || snap.activeModifier === 'angry_vines';
      this.text('#hud-phase-alert span', closing ? '¡ZONA FINAL!' : '¡MINA ACTIVA!');
      this.req('#hud-phase-alert img').hidden = closing;
    }

    const bossBar = this.req('#hud-boss-bar');
    if (snap.nearbyBoss) {
      bossBar.hidden = false;
      const boss = snap.nearbyBoss;
      bossBar.classList.toggle('danger', boss.danger);
      bossBar.classList.toggle('vulnerable', boss.vulnerable);
      const signal = boss.danger ? '¡ESQUIVA!' : boss.vulnerable ? '¡ATACA!' : boss.action ? 'A SALVO' : boss.name;
      this.text('#hud-boss-name', signal);
      this.text('#hud-boss-hp-text', boss.action || `${boss.hp} / ${boss.maxHp}`);
      const pct = Math.max(0, Math.min(100, (snap.nearbyBoss.hp / Math.max(1, snap.nearbyBoss.maxHp)) * 100));
      this.req('#hud-boss-fill').style.width = `${pct.toFixed(1)}%`;
    } else {
      bossBar.hidden = true;
    }

    const cdEl = this.req('#hud-countdown');
    if (snap.countdownSeconds > 0) {
      cdEl.hidden = false;
      this.text('#hud-countdown', String(countdownStep(snap.countdownSeconds) || '¡A LUCHAR!'));
    } else {
      cdEl.hidden = true;
    }

    // Top-Left: Alive count + Giant Ordinal Placement (1º..10º) + Compact Translucent Mini-Leaderboard
    this.text('#hud-alive-count', `${snap.aliveSquads}/${snap.leaderboard.length}`);
    const rankEl = this.req('#hud-rank');
    this.text('#hud-rank', `${snap.playerRank}º`);
    const rankClass = `sb-rank-ordinal num ${
      snap.playerRank === 1
        ? 'rank-1'
        : snap.playerRank === 2
          ? 'rank-2'
          : snap.playerRank === 3
            ? 'rank-3'
            : snap.playerRank <= 5
              ? 'rank-top5'
              : 'rank-low'
    }`;
    if (rankEl.className !== rankClass) rankEl.className = rankClass;

    const top5Pill = this.req('#hud-top5-pill');
    this.text('#hud-top5-pill', snap.playerRank <= 5 ? 'TOP 5 ✓' : 'FUERA TOP 5');
    top5Pill.classList.toggle('danger', snap.playerRank > 5);

    const lbList = this.req('#hud-leaderboard');
    const shown = snap.leaderboard.slice(0, 3);
    if (snap.playerRank > 3 && snap.leaderboard[snap.playerRank - 1]) {
      shown.push(snap.leaderboard[snap.playerRank - 1]);
    }
    this.setHtml(lbList, shown
      .map((entry) => {
        const idx = snap.leaderboard.findIndex((e) => e.id === entry.id) + 1;
        return `<li class="sb-lb-row${entry.isPlayer ? ' me' : ''}${entry.alive ? '' : ' dead'}">
          <span class="sb-lb-pos num">${idx}º</span>
          ${entry.isPlayer ? `<img class="rank-avatar" src="${portraitUrl(snap.profile.settings.avatar)}" alt="">` : ''}
          <span class="sb-lb-name">${escapeHtml(entry.name)}</span>
          <span class="sb-lb-gems">
            <img class="ui-ico xs" src="/local-converted/ui/icon_gem.png" alt="" />
            <strong class="num">${entry.gems}</strong>
          </span>
        </li>`;
      })
      .join(''));

    const kfEl = this.req('#hud-killfeed');
    this.setHtml(kfEl, snap.killFeed
      .map((ev) => `<div class="killfeed-item" style="border-left-color:${ev.accent}">${escapeHtml(ev.text)}</div>`)
      .join(''));

    // Top-Right: Gold Coins + "Precio del cofre" Badge + Compact Squad Strip
    this.text('#hud-coins', String(ps.coins));
    const fusion = ps.fusionKeys > 0;
    const keyArt = fusion ? '/local-converted/ui/icon_fusion_key.png' : '/local-converted/ui/icon_key.png';
    const hasFreeKey = fusion || ps.freeChestKeys > 0 || snap.nextChestCost === 0;
    const canAffordChest = hasFreeKey || ps.coins >= snap.nextChestCost;
    this.text('#hud-chest-cost', fusion ? 'FUSIÓN' : hasFreeKey ? 'GRATIS' : String(snap.nextChestCost));
    this.req('#hud-chest-cost-coin').hidden = hasFreeKey;
    const pricePill = this.req('#hud-chest-cost-pill');
    pricePill.classList.toggle('affordable', canAffordChest);
    pricePill.classList.toggle('free-key', hasFreeKey);
    const priceIco = this.req<HTMLImageElement>('#hud-chest-price-ico');
    const desiredPriceIco = hasFreeKey ? keyArt : `/local-converted/ui/icon_chest_${snap.nextChestRarity}.png`;
    if (priceIco.getAttribute('src') !== desiredPriceIco) priceIco.src = desiredPriceIco;

    this.text('#hud-gems', String(ps.gems));
    this.text('#hud-units', String(ps.units.length));
    this.text('#hud-fusions', String(ps.fusionsCount));

    const keyPill = this.req('#hud-key-pill');
    keyPill.hidden = !fusion && ps.freeChestKeys <= 0;
    const keyImg = this.req<HTMLImageElement>('#hud-key-pill img');
    if (keyImg.getAttribute('src') !== keyArt) {
      keyImg.src = keyArt;
      keyPill.title = fusion ? 'El siguiente cofre da un héroe fusionado gratis' : 'Llave de cofre gratis';
    }
    this.text('#hud-keys', String(fusion ? ps.fusionKeys : ps.freeChestKeys));

    const bootsRow = this.req('#hud-boots-row');
    if (bootsRow.childElementCount !== ps.maxBoots) {
      bootsRow.innerHTML = '<span class="boot-pip"><span class="boot-pip-fill" style="display:block;width:0%"></span></span>'.repeat(ps.maxBoots);
    }
    bootsRow.querySelectorAll<HTMLElement>('.boot-pip-fill').forEach((pip, i) => {
      const width = `${(Math.max(0, Math.min(1, ps.boots - i)) * 100).toFixed(0)}%`;
      if (pip.style.width !== width) pip.style.width = width;
    });
    this.req('#btn-turbo').classList.toggle('active', ps.turboActive);

    const spellBox = this.req('#hud-spells');
    const spellKey = ps.spells.join(',');
    if (spellBox.dataset.spellKey !== spellKey) {
      spellBox.dataset.spellKey = spellKey;
      spellBox.innerHTML = '';
      ps.spells.forEach((spId, idx) => {
        const sp = SPELL_BY_ID[spId];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'spell-btn';
        btn.title = sp.desc;
        btn.style.background = `radial-gradient(circle at 32% 24%, ${sp.color}, #1e1b4b)`;
        btn.innerHTML = `<span class="spell-key-tag">${idx === 0 ? 'E' : 'Q'}</span><img class="spell-btn-sprite" src="/local-converted/ui/spell_${spId}.png" alt="${sp.name}" draggable="false" /><small>${sp.name.split(' ')[0]}</small>`;
        btn.addEventListener('click', () => this.engine.castPlayerSpell(idx));
        spellBox.appendChild(btn);
      });
    }

    const picker = this.req('#hud-chest-picker');
    if (snap.pendingOffer && snap.pendingOffer.chestId !== null) {
      picker.hidden = false;
      picker.dataset.rarity = snap.pendingOffer.rarity;
      const rarLabel =
        snap.pendingOffer.rarity === 'epic'
          ? 'COFRE ÉPICO'
          : snap.pendingOffer.rarity === 'rare'
            ? 'COFRE RARO'
            : 'COFRE COMÚN';
      const lucky = !!snap.pendingOffer.lucky && !fusion;
      picker.classList.toggle('lucky', lucky);
      this.text('#hud-chest-rarity-label', lucky ? '¡GOLPE DE SUERTE!' : fusion ? 'FUSIÓN GRATIS'
        : snap.activeModifier === 'doble_problema' ? 'DOBLE ×2'
        : snap.activeModifier === 'doppelgangers' ? 'CLONES' : rarLabel);
      const chestIco = this.req<HTMLImageElement>('#hud-chest-picker-ico');
      const desiredChestIco = lucky ? '/local-converted/ui/icon_star.png' : fusion ? keyArt : `/local-converted/ui/icon_chest_${snap.pendingOffer.rarity}.png`;
      if (chestIco.getAttribute('src') !== desiredChestIco) chestIco.src = desiredChestIco;
      this.text('#hud-rerolls-left', String(ps.chestRerollsLeft));
      this.req<HTMLButtonElement>('#btn-reroll-chest').disabled = ps.chestRerollsLeft <= 0;

      const offerKey = `${snap.pendingOffer.chestId}|${ps.units.map(u => u.uid).join()}|${fusion}|${lucky}|${snap.pendingOffer.choices.map((c) => `${c.heroId}:${c.willFuse}`).join(',')}`;
      if (offerKey !== this.lastOfferKey) {
        this.lastOfferKey = offerKey;
        this.renderChoiceCards(this.req('#hud-chest-choices'), snap.pendingOffer.choices, snap);
      }
    } else {
      picker.hidden = true;
      this.lastOfferKey = '';
    }
  }

  private renderChoiceCards(
    container: HTMLElement,
    choices: { heroId: string; willFuse: boolean }[],
    snap: EngineSnapshot,
  ): void {
    const profile = this.engine.profile;
    container.innerHTML = '';
    choices.forEach((ch, idx) => {
      const h = HERO_BY_ID[ch.heroId];
      if (!h) return;
      const lvl = profile.heroLevels[h.id] ?? 1;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `choice-card rar-${h.rarity}${ch.willFuse ? ' fusion' : ''}`;
      card.style.animationDelay = `${idx * 35}ms`;
      const starter = snap.screen === 'prematch';
      const clones = snap.activeModifier === 'doppelgangers';
      const owned = snap.playerSquad?.units.filter(u => !u.fused && (clones || u.heroId === h.id)).length ?? 0;
      const copies = snap.activeModifier === 'doble_problema' ? 2 : 1;
      const progress = ch.willFuse ? 3 : Math.min(3, owned + copies);
      const dots = [1, 2, 3].map(n => `<i class="${n <= owned ? 'owned' : n <= progress ? 'added' : ''}"></i>`).join('');
      const direct = ch.willFuse && (starter || snap.pendingOffer?.lucky || snap.playerSquad?.fusionKeys);
      const info = direct ? 'Fusión directa' : starter ? h.classLabel : ch.willFuse ? 'Fusión' : `+${copies} · ${progress}/3`;
      card.setAttribute('aria-label', h.name + ' · ' + info);
      card.innerHTML = `
        <span class="choice-key">${idx + 1}</span>
        ${ch.willFuse ? '<span class="fusion-ribbon">¡FUSIÓN!</span>' : ''}
        <div class="choice-portrait-wrap">${this.heroPortraitMarkup(h.id, lvl, 'choice-portrait')}</div>
        <span class="choice-name">${escapeHtml(h.name)}</span>
        ${starter ? `<span class="choice-role">${h.classLabel}</span>
          <span class="starter-skill">${escapeHtml(tips[h.id] ?? h.passiveTitle)}</span>`
          : direct ? '<span class="copy-meter direct">Ya fusionado</span>'
          : `<span class="copy-meter">${dots}<b>${progress}/3</b></span>`}
      `;
      card.addEventListener('click', () => this.engine.selectOfferChoice(idx));
      container.appendChild(card);
    });
  }

  private renderResults(snap: EngineSnapshot): void {
    const r = snap.result;
    if (!r) return;
    if (r !== this.chestResult) {
      this.chestResult = r;
      this.elResults.querySelector('.results-card')?.scrollTo(0, 0);
      this.chestTapsLeft = r.placementTaps + r.streakExtraTaps;
      this.chestRarity = 'common';
      this.chestSizeStage = 0;
      this.chestBaseBabies = 2;
      this.chestOpened = false;
      this.chestWonBabies = 0;
      this.streakSavedThisResult = false;
      this.syncPostMatchChestView();
    }

    const world = WORLD_THEME_BY_ID[r.worldId] ?? WORLD_THEMES[0];
    this.text('#res-rank-badge', `#${r.rank}`);
    this.text('#res-title', r.isWin
      ? '🏆 ¡#1 CAMPEÓN DE LA ARENA!'
      : r.isTop5
        ? `🎉 ¡TOP ${r.rank} — VICTORIA!`
        : r.busted
          ? '💥 ¡ESCUADRÓN ELIMINADO!'
          : `PUESTO #${r.rank}`);
    this.text('#res-subtitle', `${world.icon} ${world.name} · Modificador: ${MODIFIER_BY_ID[r.modifier].name}`);
    this.req('#res-hunt').hidden = !r.newHunts.length && r.modifier !== 'treasure';
    const tokens = r.newHunts.length * HUNT_REWARD + r.routeReward;
    this.text('#res-hunt', r.modifier === 'treasure'
      ? `Tesoros ${r.treasures}/3 · +${r.fastDigs * 4} gemas por rapidez` + (tokens ? ` · +${tokens} fichas` : '')
      : `Caza de jefes · +${tokens} fichas estelares`);
    if (r.modifier === 'garden' && snap.playerSquad) {
      this.req('#res-hunt').hidden = false;
      this.text('#res-hunt', 'Zanahorias ' + snap.playerSquad.carrots + ' · Cofres ' + r.chestsOpened + (tokens ? ' · +' + tokens + ' fichas' : ''));
    }
    if (r.modifier === 'deshielo') {
      this.req('#res-hunt').hidden = false;
      this.text('#res-hunt', `Espíritus derretidos: ${r.melted} · +${3*r.melted} gemas`);
    }
    if (r.modifier === 'pinata_party' && snap.playerSquad) {
      const sticks = snap.playerSquad.sticks;
      this.req('#res-hunt').hidden = false;
      this.text('#res-hunt', `Palos arcoíris ${sticks} · Llaves ganadas ${Math.floor(sticks / sticksPerKey)}` + (tokens ? ` · +${tokens} fichas` : ''));
    }
    if (r.modifier === 'feast') {
      this.req('#res-hunt').hidden = false;
      this.text('#res-hunt', `Festines ${r.feasts} · +${12*r.feasts} gemas` + (tokens ? ` · +${tokens} fichas` : ''));
    }
    const {kills, levels, energy} = r.collection;
    this.req('#res-collection').hidden = kills === 0;
    this.text('#res-collection', `Libro · Bajas: ${kills}` + (levels ? ` · Niveles: +${levels} · +${energy} de energía` : ''));
    if (r.modifier === 'anillos' && snap.playerSquad) {
      this.req('#res-hunt').hidden = false;
      this.text('#res-hunt', 'Anillos conservados: ' + snap.playerSquad.rings + ' · ' + (snap.playerSquad.rings * 100) + ' gemas incluidas');
    }
    this.text('#res-gems', String(r.gems));
    this.text('#res-kills', String(r.kills));
    this.text('#res-fusions', String(r.fusions));
    this.text('#res-trophies', `${r.trophyDelta >= 0 ? '+' : ''}${r.trophyDelta}`);
    this.text('#res-coins', `+${r.coinsEarned}`);

    const list = this.req('#res-leaderboard');
    this.setHtml(list, r.leaderboard
      .map(
        (row, idx) => `<li class="res-lb-row${row.isPlayer ? ' me' : ''}">
          <strong>${idx + 1}º</strong>
          <span>${row.isPlayer ? `<img class="rank-avatar" src="${portraitUrl(snap.profile.settings.avatar)}" alt="">` : ''}${escapeHtml(row.name)}${row.alive ? '' : ' (Eliminado)'}</span>
          <span class="num">${row.units} uds</span>
          <strong class="num"><img class="ui-ico xs" src="/local-converted/ui/icon_gem.png" alt="" /> ${row.gems}</strong>
        </li>`,
      )
      .join(''));
  }
}
