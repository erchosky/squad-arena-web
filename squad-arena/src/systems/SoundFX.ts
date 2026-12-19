import type { SpellId } from '../data/gameConfig';
import type { Food } from '../game/Feast';
import type { WorldThemeId } from '../world/SceneMapLoader';

const AUDIO_BASE = '/local-converted/audio';

const spellClips: Record<SpellId, string> = {
  fuego: 'fire_hit', hielo: 'freeze', curacion: 'heal', furia: 'rage',
  bomba: 'bomb', rayo: 'lightning', encoger: 'shrink', tronco: 'log',
  barril: 'barrel', canon: 'cannon', horno: 'furnace',
};

export class SoundFX {
  private chopIndex = 0;
  private lastPickup = new Map<string, number>();
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastHitTime = 0;
  private lastCoinTime = 0;
  private lastGemTime = 0;

  private musicEl: HTMLAudioElement | null = null;
  private currentMusicKey = '';
  private sfxPool = new Map<string, HTMLAudioElement[]>();

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.musicEl) {
      this.musicEl.muted = muted;
      if (!muted && this.musicEl.paused && this.currentMusicKey) {
        void this.musicEl.play().catch(() => {});
      }
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    if (this.ensureContext()) this.preload();
    if (this.musicEl && !this.muted && this.musicEl.paused && this.currentMusicKey) {
      void this.musicEl.play().catch(() => {});
    }
  }

  // ===== REAL MUSIC ENGINE (Plaza, 6 Worlds, Final Minute, Results) =====

  playPlazaMusic(): void {
    this.playMusic('music_plaza', 0.34, true);
  }

  playBattleMusic(world: WorldThemeId, finale: boolean): void {
    const key = finale ? `music_${world}_finale` : `music_${world}`;
    this.playMusic(key, finale ? 0.42 : 0.34, true);
  }

  playResultsMusic(): void {
    this.playMusic('music_results', 0.38, false);
  }

  stopMusic(): void {
    if (this.musicEl) {
      this.musicEl.pause();
      this.musicEl.currentTime = 0;
    }
    this.currentMusicKey = '';
  }

  private playMusic(key: string, volume: number, loop: boolean): void {
    if (this.currentMusicKey === key && this.musicEl) {
      if (!this.muted && this.musicEl.paused) {
        void this.musicEl.play().catch(() => {});
      }
      return;
    }
    if (this.musicEl) {
      this.musicEl.pause();
    }
    this.currentMusicKey = key;
    const el = new Audio(`${AUDIO_BASE}/${key}.mp3`);
    el.loop = loop;
    el.volume = volume;
    el.muted = this.muted;
    this.musicEl = el;
    if (!this.muted) {
      void el.play().catch(() => {});
    }
  }

  private readonly buffers = new Map<string, AudioBuffer | 'loading' | 'failed'>();
  private readonly voices = new Map<string, AudioBufferSourceNode[]>();

  /** Fetches and decodes a clip once. Decoded clips start without delay and cost almost nothing to repeat. */
  private load(key: string): AudioBuffer | null {
    const known = this.buffers.get(key);
    if (known) return typeof known === 'string' ? null : known;
    const ctx = this.ctx;
    if (!ctx) return null;
    this.buffers.set(key, 'loading');
    void fetch(`${AUDIO_BASE}/${key}.mp3`)
      .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(String(res.status)))))
      .then((data) => ctx.decodeAudioData(data))
      .then((buffer) => this.buffers.set(key, buffer))
      .catch(() => this.buffers.set(key, 'failed'));
    return null;
  }

  /** Clips of the first seconds in the lobby and in a match. */
  private preload(): void {
    for (const key of ['sfx_boot', 'sfx_spell_pickup', 'sfx_crate_break', 'sfx_click', 'sfx_play_go', 'sfx_modifier', 'sfx_coin', 'sfx_gem', 'sfx_chest', 'sfx_key',
      'sfx_reroll', 'sfx_horns', 'vo_cd3', 'vo_cd2', 'vo_cd1', 'sfx_ui_purchase', 'sfx_ui_evolve', 'vo_fusion']) this.load(key);
  }

  private playRealSfx(key: string, volume = 0.65): boolean {
    if (this.muted) return true;
    const ctx = this.ensureContext();
    const buffer = this.load(key);
    if (ctx && buffer && ctx.state === 'running') {
      const playing = this.voices.get(key) ?? [];
      this.voices.set(key, playing);
      if (playing.length >= 2) playing.shift()!.stop();
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buffer;
      gain.gain.value = volume;
      source.connect(gain).connect(ctx.destination);
      source.onended = () => {
        gain.disconnect();
        const i = playing.indexOf(source);
        if (i !== -1) playing.splice(i, 1);
      };
      playing.push(source);
      source.start();
      return true;
    }
    try {
      let pool = this.sfxPool.get(key);
      if (!pool) {
        pool = [new Audio(`${AUDIO_BASE}/${key}.mp3`), new Audio(`${AUDIO_BASE}/${key}.mp3`)];
        this.sfxPool.set(key, pool);
      }
      const el = pool.find((a) => a.paused || a.ended) ?? pool[0];
      el.currentTime = 0;
      el.volume = volume;
      void el.play().catch(() => {});
      return true;
    } catch {
      return false;
    }
  }

  // ===== REAL SFX + ANNOUNCER VOICES (with crisp Web Audio fallback for combat impacts) =====

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.012, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  click(): void {
    this.playRealSfx('sfx_click', 0.55);
  }

  playGo(): void {
    this.playRealSfx('sfx_play_go', 0.72);
  }

  modifierReveal(): void {
    this.playRealSfx('sfx_modifier', 0.7);
  }

  reroll(): void {
    this.playRealSfx('sfx_reroll', 0.7);
  }

  keyPickup(): void {
    this.playRealSfx('sfx_key', 0.75);
  }

  coin(): void {
    const now = performance.now();
    if (now - this.lastCoinTime < 60) return;
    this.lastCoinTime = now;
    this.playRealSfx('sfx_coin', 0.5);
  }

  gem(): void {
    const now = performance.now();
    if (now - this.lastGemTime < 65) return;
    this.lastGemTime = now;
    this.playRealSfx('sfx_gem', 0.55);
  }

  pickup(item: Food | 'carrot' | 'boot' | 'heart' | 'spell_pickup'): void {
    const now = performance.now();
    if (now - (this.lastPickup.get(item) ?? -Infinity) < 100) return;
    this.lastPickup.set(item, now);
    this.playRealSfx('sfx_' + item, 0.52);
  }

  crateBreak(): void {
    this.playRealSfx('sfx_crate_break', 0.46);
  }

  heal(): void {
    this.playTone(520, 780, 0.14, 'sine', 0.07);
    this.playTone(660, 990, 0.16, 'sine', 0.06, 0.06);
  }

  hit(isRanged = false): void {
    const now = performance.now();
    if (now - this.lastHitTime < 45) return;
    this.lastHitTime = now;
    if (isRanged) {
      this.playTone(620, 260, 0.055, 'triangle', 0.045);
    } else {
      this.playTone(230, 95, 0.06, 'sawtooth', 0.055);
    }
  }

  chop(crystal: boolean, fell: boolean): void {
    if (fell) this.playRealSfx(crystal ? 'sfx_crystal_fall' : 'sfx_tree_fall', 0.58);
    else this.playRealSfx(crystal ? 'sfx_crystal_chop' : 'sfx_chop_' + (1 + this.chopIndex++ % 3), 0.48);
  }

  chestOpen(): void {
    this.playRealSfx('sfx_chest', 0.72);
  }

  fusion(): void {
    this.playRealSfx('vo_fusion', 0.85);
    this.playTone(523.25, 1046.5, 0.25, 'triangle', 0.08);
  }

  gemMineOpen(): void {
    this.playRealSfx('vo_gem_mine', 0.88);
  }

  finalStretch(): void {
    this.playRealSfx('vo_final_stretch', 0.88);
  }

  spell(kind: 'damage' | 'buff', spellId?: SpellId): void {
    if (spellId) {
      this.playRealSfx('sfx_spell_' + spellClips[spellId], 0.65);
      return;
    }
    this.playRealSfx('sfx_spell', 0.65);
    if (kind === 'damage') {
      this.playTone(300, 72, 0.22, 'sawtooth', 0.06);
    }
  }

  heroAbility(heroId: string): void {
    const map: Record<string, string> = {
      barbarian: 'sfx_hero_barbarian',
      colt: 'sfx_hero_colt',
      shelly: 'sfx_hero_shelly',
      primo: 'sfx_hero_primo',
      witch: 'sfx_hero_witch',
      icewizard: 'sfx_hero_icewizard',
      archerqueen: 'sfx_hero_archerqueen',
      barbarianking: 'sfx_hero_barbarianking',
      hogrider: 'sfx_hero_hogrider',
      bea: 'sfx_hero_bea',
      max: 'sfx_hero_max',
      ruffs: 'sfx_hero_ruffs',
      bo: 'sfx_hero_bo',
      heavy: 'sfx_hero_heavy',
      poco: 'sfx_hero_poco',
      nita: 'sfx_hero_nita',
      jessie: 'sfx_hero_jessie',
      penny: 'sfx_hero_penny',
      tank: 'sfx_hero_tank',
      mortis: 'sfx_hero_mortis',
      miner: 'sfx_hero_miner',
      pam: 'sfx_hero_pam',
      frank: 'sfx_hero_frank',
      royaleking: 'sfx_hero_royaleking',
      drt: 'sfx_hero_drt',
      optimus: 'sfx_hero_optimus',
      elita: 'sfx_hero_elita',
    };
    const file = map[heroId];
    if (file) {
      this.playRealSfx(file, 0.58);
    } else {
      this.playRealSfx('sfx_spell', 0.52);
    }
  }

  bossRoar(): void {
    this.playRealSfx('sfx_boss_roar', 0.72);
  }

  golemHit(): void {
    this.playRealSfx('sfx_golem_hit', 0.55);
  }

  evolve(): void {
    this.playRealSfx('sfx_ui_evolve', 0.78);
    this.playTone(523.25, 1046.5, 0.22, 'triangle', 0.06);
  }

  purchase(): void {
    this.playRealSfx('sfx_ui_purchase', 0.72);
  }

  starChestOpen(): void {
    this.playRealSfx('sfx_ui_starchest', 0.85);
  }

  busted(): void {
    this.playTone(280, 58, 0.38, 'sawtooth', 0.13);
    this.playTone(210, 52, 0.42, 'triangle', 0.11, 0.07);
  }

  /** Announcer: 3, 2, 1 and the horns at 0. */
  countdown(step: number): void {
    if (step === 0) this.playRealSfx('sfx_horns', 0.78);
    else this.playRealSfx(`vo_cd${step}`, 0.75);
  }

  battleEnd(): void {
    this.playRealSfx('sfx_battle_end', 0.75);
    this.playResultsMusic();
  }

  /** A reward claimed in the lobby: the plaza music keeps playing. */
  reward(): void {
    this.playRealSfx('sfx_ui_purchase', 0.75);
    this.playRealSfx('sfx_key', 0.6);
  }

  /** Silences the music while the tab is in the background. */
  setHidden(hidden: boolean): void {
    if (!this.musicEl) return;
    if (hidden) this.musicEl.pause();
    else if (!this.muted && !this.musicEl.ended) void this.musicEl.play().catch(() => {});
  }

  dispose(): void {
    this.stopMusic();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
