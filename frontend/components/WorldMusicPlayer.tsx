"use client";

import React from "react";
import type { AggroStatePayload } from "../lib/aowProtocol";
import { useFighting, WORLD_BOSS_TRACK, WORLD_FIGHT_TRACKS } from "../lib/combatMusic";
import { MusicTrack } from "../lib/dungeonMusic";
import { useVideoSound } from "../lib/videoSound";
import { MusicPlaylist, WORLD_MUSIC } from "../lib/worldMusic";

const FIGHT_AFTER_MS = 3_500;
const CALM_AFTER_MS = 7_000;

/**
 * La música del lugar donde está el personaje (lib/worldMusic.ts) y, mientras pelea, la de combate. Con `musicKey` null
 * suena solo la de combate; con `off` (adentro de una mazmorra), nada.
 */
export default function WorldMusicPlayer({ musicKey, volume, aggro, off = false }: { musicKey: string | null | undefined; volume: number; aggro?: AggroStatePayload; off?: boolean }) {
    const playlistRef = React.useRef<MusicPlaylist | null>(null);
    const fightRef = React.useRef<{ src: string; track: MusicTrack } | null>(null);
    const fightCount = React.useRef(0);
    const silenced = useVideoSound();
    const level = silenced ? 0 : volume;
    const levelRef = React.useRef(level);
    const boss = !off && Boolean(aggro?.npcs.some((npc) => npc.jefeDeMundo));
    const fighting = useFighting(!off && Boolean(aggro?.npcs.length), FIGHT_AFTER_MS, CALM_AFTER_MS);
    // El jefe de mundo no espera.
    const mode = off ? null : boss ? "jefe" : fighting ? "pelea" : null;

    React.useEffect(() => {
        levelRef.current = level;
        playlistRef.current?.setVolume(level);
        fightRef.current?.track.setVolume(level);
    }, [level]);

    React.useEffect(() => {
        if (!playlistRef.current) {
            playlistRef.current = new MusicPlaylist();
            playlistRef.current.setVolume(levelRef.current);
        }
        const key = !off && musicKey && WORLD_MUSIC[musicKey] ? musicKey : null;
        playlistRef.current.play(key, key ? WORLD_MUSIC[key] : null);
    }, [musicKey, off]);

    React.useEffect(() => {
        const current = fightRef.current;
        if (!mode) {
            current?.track.destroy();
            fightRef.current = null;
        } else {
            // Si la pelea sigue sin el jefe de mundo, su tema no se corta.
            const src = mode === "jefe" ? WORLD_BOSS_TRACK : current ? current.src : WORLD_FIGHT_TRACKS[fightCount.current++ % WORLD_FIGHT_TRACKS.length];
            if (current?.src !== src) {
                current?.track.destroy();
                fightRef.current = { src, track: new MusicTrack(src, true) };
                fightRef.current.track.start(levelRef.current);
            }
        }
        playlistRef.current?.duck(Boolean(mode));
    }, [mode]);

    React.useEffect(
        () => () => {
            playlistRef.current?.stop();
            fightRef.current?.track.destroy();
            fightRef.current = null;
        },
        [],
    );

    return null;
}
