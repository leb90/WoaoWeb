import React from "react";

// Los temas de pelea que no son de una mazmorra en particular (public/music/combate, ver docs/CREDITOS_SONIDOS.md).
const DIR = "/music/combate";

export const WORLD_FIGHT_TRACKS = [`${DIR}/mundo-1.mp3`, `${DIR}/mundo-2.mp3`];
export const WORLD_BOSS_TRACK = `${DIR}/jefe-de-mundo.mp3`;

// Los jefes de la Historia, por el nombre de su barra de vida (server/src/storyBosses.ts). Los de la Gruta y la Montaña de
// Ceniza (null) usan el tema de jefe de su mazmorra.
const STORY_BOSS_TRACKS: Record<string, string | null> = {
    Nairod: `${DIR}/nairod.mp3`,
    "Tu reflejo": `${DIR}/nairod.mp3`,
    "El Coloso de Xin": `${DIR}/coloso.mp3`,
    "El Dragón del Reverso": `${DIR}/dragon.mp3`,
    "Tortuga Espinosa": null,
    "El Abisal": null,
    "Ojo Vigía": null,
    "Cabeza de la Tortuga": null,
    "Gigante Púgil": null,
    "Caldera Viva": null,
};
export const storyBossTrack = (name: string): string | null => (name in STORY_BOSS_TRACKS ? STORY_BOSS_TRACKS[name] : `${DIR}/historia.mp3`);

/** El jefe de la Historia con el que está peleando (el evento "woao:jefe" de engine/storyBosses.ts). */
export function useStoryBoss(): string | null {
    const [boss, setBoss] = React.useState<string | null>(null);
    React.useEffect(() => {
        const onBoss = (event: Event) => {
            const detail = (event as CustomEvent<{ que: string; fin?: boolean; nombre?: string }>).detail;
            if (detail.que === "jefe") setBoss(detail.fin ? null : (detail.nombre ?? ""));
        };
        window.addEventListener("woao:jefe", onBoss);
        return () => window.removeEventListener("woao:jefe", onBoss);
    }, []);
    return boss;
}

/** Si está peleando hace un rato. Entra y sale con demora: una rata suelta no cambia la música. */
export function useFighting(targeted: boolean, enterMs: number, leaveMs: number): boolean {
    const [fighting, setFighting] = React.useState(false);
    React.useEffect(() => {
        if (targeted === fighting) return;
        const timer = window.setTimeout(() => setFighting(targeted), targeted ? enterMs : leaveMs);
        return () => window.clearTimeout(timer);
    }, [targeted, fighting, enterMs, leaveMs]);
    return fighting;
}
