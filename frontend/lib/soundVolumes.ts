// Los volúmenes del juego por tipo de sonido, cada uno de 0 a 1 (Configuración, en el juego):
// - musica: la del mundo, de lugares y de combate (lib/worldMusic.ts, lib/combatMusic.ts);
// - mazmorras: la de las mazmorras y sus peleas (lib/dungeonMusic.ts). Se puede bajar, pero no silenciar;
// - ambiente: el clima (lluvia, tormenta, nieve, niebla y truenos, lib/weatherAmbience.ts);
// - efectos: hechizos, golpes y todo lo demás que suena en el mapa (lib/sound.ts);
// - pisadas: los pasos de todos los personajes y criaturas.

export type SoundCategory = "musica" | "mazmorras" | "ambiente" | "efectos" | "pisadas";
export type SoundVolumes = Record<SoundCategory, number>;

export const DEFAULT_SOUND_VOLUMES: SoundVolumes = {
    musica: 0.1,
    mazmorras: 0.12,
    ambiente: 0.5,
    efectos: 1,
    pisadas: 1,
};

// Lo menos que se puede bajar cada una.
export const MIN_SOUND_VOLUMES: Partial<SoundVolumes> = { mazmorras: 0.04 };

export const SOUND_VOLUMES_STORAGE_KEY = "ao-play-sound-volumes";
// El volumen único de antes: si alguien lo había bajado (o silenciado), los nuevos arrancan en esa proporción.
const LEGACY_SOUND_VOLUME_STORAGE_KEY = "ao-play-sound-volume";

function clampVolume(value: unknown, fallback: number): number {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(1, Math.max(0, number)) : fallback;
}

export function loadSoundVolumes(): SoundVolumes {
    try {
        const stored = window.localStorage.getItem(SOUND_VOLUMES_STORAGE_KEY);
        if (stored) {
            const parsed = JSON.parse(stored) as Partial<SoundVolumes>;
            return {
                musica: clampVolume(parsed.musica, DEFAULT_SOUND_VOLUMES.musica),
                mazmorras: Math.max(MIN_SOUND_VOLUMES.mazmorras!, clampVolume(parsed.mazmorras, DEFAULT_SOUND_VOLUMES.mazmorras)),
                ambiente: clampVolume(parsed.ambiente, DEFAULT_SOUND_VOLUMES.ambiente),
                efectos: clampVolume(parsed.efectos, DEFAULT_SOUND_VOLUMES.efectos),
                pisadas: clampVolume(parsed.pisadas, DEFAULT_SOUND_VOLUMES.pisadas),
            };
        }

        const legacy = window.localStorage.getItem(LEGACY_SOUND_VOLUME_STORAGE_KEY);
        if (legacy != null) {
            const factor = clampVolume(Number.parseFloat(legacy), 1);
            return {
                musica: DEFAULT_SOUND_VOLUMES.musica * factor,
                mazmorras: DEFAULT_SOUND_VOLUMES.mazmorras,
                ambiente: DEFAULT_SOUND_VOLUMES.ambiente * factor,
                efectos: DEFAULT_SOUND_VOLUMES.efectos * factor,
                pisadas: DEFAULT_SOUND_VOLUMES.pisadas * factor,
            };
        }
    } catch {
        // Sin almacenamiento (modo privado, pruebas): los valores por defecto.
    }

    return { ...DEFAULT_SOUND_VOLUMES };
}

export function saveSoundVolumes(volumes: SoundVolumes): void {
    try {
        window.localStorage.setItem(SOUND_VOLUMES_STORAGE_KEY, JSON.stringify(volumes));
    } catch {
        // Ignore storage failures in restricted/browser test contexts.
    }
}
