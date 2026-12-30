import { Howl } from "howler";

// Música de las mazmorras (server/jsons/dungeons.json, "musica"): los temas de recorrerla, uno detrás del otro; el de las
// salas con criaturas; y el de los jefes. Al terminar una pelea, lo que sonaba antes sigue desde donde iba.
// Tiene su propio volumen en Configuración, que se puede bajar pero no silenciar (lib/soundVolumes.ts). Archivos en
// public/music/mazmorras y public/music/combate (ver docs/CREDITOS_SONIDOS.md).

const FADE_MS = 1_200;
const FIGHT_FADE_MS = 500;

export type DungeonMusicSpec = { pistas: string[]; pelea?: string; combate?: string } | null | undefined;
export type DungeonMusicMode = "recorrer" | "pelea" | "jefe";

/** Un tema que se puede dejar en pausa y retomar, siempre con fundido. */
export class MusicTrack {
    private readonly howl: Howl;
    private active = false;
    private timer = 0;
    private volume = 0;
    private fadeMs = FADE_MS;

    constructor(src: string, loop: boolean, onEnd?: () => void) {
        // HTML5 (streaming): los temas son largos y no hace falta que empalmen sin hueco.
        this.howl = new Howl({ src: [src], html5: true, loop, volume: 0 });
        this.howl.on("play", () => {
            if (this.active) this.howl.fade(this.howl.volume(), this.volume, this.fadeMs);
            else this.howl.pause();
        });
        if (onEnd) this.howl.on("end", () => this.active && onEnd());
        // El navegador todavía no deja sonar audio (no hubo un clic): se toca apenas lo permite.
        this.howl.on("playerror", () => this.howl.once("unlock", () => this.active && this.howl.play()));
    }

    start(volume: number, fadeMs = FADE_MS) {
        window.clearTimeout(this.timer);
        this.volume = volume;
        this.fadeMs = fadeMs;
        if (this.active) return;
        this.active = true;
        if (this.howl.playing()) this.howl.fade(this.howl.volume(), volume, fadeMs);
        else this.howl.play();
    }

    rest(fadeMs = FADE_MS) {
        if (!this.active) return;
        this.active = false;
        this.howl.fade(this.howl.volume(), 0, fadeMs);
        window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => this.howl.pause(), fadeMs + 60);
    }

    setVolume(volume: number) {
        this.volume = volume;
        if (this.active) this.howl.volume(volume);
    }

    destroy() {
        this.active = false;
        window.clearTimeout(this.timer);
        this.howl.off();
        this.howl.fade(this.howl.volume(), 0, FADE_MS);
        window.setTimeout(() => this.howl.unload(), FADE_MS + 100);
    }
}

export class DungeonMusic {
    private pistas: string[] = [];
    private index = 0;
    private walk: MusicTrack | null = null;
    private readonly fights = new Map<string, MusicTrack>();
    private playing = "";
    private volume = 0;

    /** Se llama cada vez que cambia el estado de la mazmorra (y con la música nula, al salir). */
    update(musica: DungeonMusicSpec, mode: DungeonMusicMode, bossTrack?: string | null) {
        const pistas = musica?.pistas ?? [];
        if (!pistas.length) return this.stop();
        if (pistas.join("|") !== this.pistas.join("|")) {
            // Otra mazmorra: arranca desde el primer tema.
            this.stop();
            this.pistas = pistas;
            this.index = 0;
        }
        const fight = mode === "jefe" ? (bossTrack ?? musica?.combate) : mode === "pelea" ? musica?.pelea : null;
        const next = fight ?? "recorrer";
        if (next === this.playing) return;
        this.playing = next;
        for (const [src, track] of this.fights) if (src !== fight) track.rest(FADE_MS);
        if (!fight) return this.playWalk();
        this.walk?.rest(FIGHT_FADE_MS);
        const track = this.fights.get(fight) ?? new MusicTrack(fight, true);
        this.fights.set(fight, track);
        track.start(this.volume, FIGHT_FADE_MS);
    }

    setVolume(volume: number) {
        this.volume = Math.max(0, Math.min(1, Number(volume) || 0));
        this.walk?.setVolume(this.volume);
        for (const track of this.fights.values()) track.setVolume(this.volume);
    }

    stop() {
        this.walk?.destroy();
        for (const track of this.fights.values()) track.destroy();
        this.walk = null;
        this.fights.clear();
        this.pistas = [];
        this.playing = "";
    }

    private playWalk() {
        this.walk ??= new MusicTrack(this.pistas[this.index], false, () => {
            this.walk?.destroy();
            this.walk = null;
            this.index = (this.index + 1) % this.pistas.length;
            this.playWalk();
        });
        this.walk.start(this.volume);
    }
}
