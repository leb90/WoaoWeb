"use client";

import React from "react";
import { createPortal } from "react-dom";
import { Anchor, Check, DoorOpen, Navigation, Play, RotateCcw } from "lucide-react";
import type { MissionWayPayload, StoryStatePayload } from "../../lib/aowProtocol";
import { STORY_CINEMATICS } from "../../lib/storyCinematics";
import { MissionWay, TrackSwitch, wayTo, type MissionPlayer } from "../missions/missionWay";
import CinematicPlayer, { cinematicVolume } from "./CinematicPlayer";
import { storyCover, storyPlace, storyTravel } from "./storyWay";

export const STORY_NAME = "El Reverso";
export const storyActLabel = (state: StoryStatePayload) =>
    state.terminada && !state.activa ? "Terminada" : state.empezada ? `Acto ${["", "I", "II", "III"][state.acto]}: ${state.actoNombre}` : "Sin empezar";

type Props = { state: StoryStatePayload; way?: MissionWayPayload | null; player: MissionPlayer | null; musicVolume?: number; send: (command: string) => void; onClose: () => void };

// La Historia dentro del menú de Misiones: dónde vas, cómo seguir, las Anclas y las cinemáticas para volver a verlas.
export default function StoryMissionDetail({ state, way, player, musicVolume = 0.6, send, onClose }: Props) {
    const [confirmRestart, setConfirmRestart] = React.useState(false);
    const [replay, setReplay] = React.useState<string | null>(null);
    const over = state.terminada && !state.activa;
    const travel = storyTravel(state, player?.map);
    const place = storyPlace(state, player?.map);
    const owned = state.anclas.filter((ancla) => ancla.tiene).length;
    const run = (command: string) => {
        send(command);
        onClose();
    };
    const button = "inline-flex items-center gap-2 rounded border px-4 py-2 text-sm font-semibold transition-colors";

    return (
        <div data-testid="story-detail" className="flex h-full flex-col overflow-y-auto p-4">
            <div className="relative -mx-4 -mt-4 flex min-h-[132px] [@media(max-height:500px)]:min-h-[84px] shrink-0 items-end justify-between gap-3 overflow-hidden px-4 pb-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={storyCover(state)} alt="" className="absolute inset-0 h-full w-full object-cover object-[50%_38%]" />
                <span aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(180deg,rgba(13,9,18,0.1)_0%,rgba(13,9,18,0.55)_55%,#0d0912_100%)]" />
                <div className="relative min-w-0">
                    <h3 className="font-serif text-3xl leading-tight text-white">{STORY_NAME}</h3>
                    <p className="mt-1 text-sm text-violet-100">{storyActLabel(state)}</p>
                </div>
                {over ? null : (
                    <span className="relative">
                        <TrackSwitch tone="historia" on={state.activa} name={STORY_NAME} label="En pantalla" onChange={(on) => send(`/historia mostrar ${on ? 1 : 0}`)} />
                    </span>
                )}
            </div>

            {over ? (
                <p className="mt-4 max-w-[60ch] text-sm leading-6 text-stone-300">Cerraste la grieta y te quedaste sin reflejo. Podés empezarla de nuevo cuando quieras: los premios se cobran una sola vez.</p>
            ) : (
                <div className="mt-4 space-y-2 rounded border border-violet-300/30 bg-violet-400/[0.07] p-3">
                    <p className="text-base leading-snug text-stone-50">
                        {place.objetivo}
                        {state.avance ? <span className="ml-2 text-sm tabular-nums text-stone-300">{`${state.avance.hechos} de ${state.avance.total}`}</span> : null}
                    </p>
                    <MissionWay tone="historia" way={wayTo(way, player, state.marcas)} />
                </div>
            )}
            {state.empezada || over ? null : (
                <p className="mt-4 max-w-[60ch] text-sm leading-6 text-stone-300">Tres actos, siete mazmorras y alguien que tiene tu cara. La seguís hablando con quien tenga el signo violeta arriba, en el mismo mundo que todos. Las peleas son aparte, solo para vos, y ahí no perdés los objetos al morir.</p>
            )}

            {state.empezada ? (
                <section className="mt-5">
                    <h4 className="flex items-center gap-2 text-sm font-semibold text-stone-200">
                        <Anchor aria-hidden="true" className="h-4 w-4 text-violet-300" />
                        {state.anclasEntregadas ? "Las siete Anclas las tiene Nairod" : `Anclas: ${owned} de ${state.anclas.length}`}
                    </h4>
                    <ul className="mt-2 grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-2">
                        {state.anclas.map((ancla) => (
                            <li key={ancla.id} className={`flex items-center gap-2 ${ancla.tiene ? "text-stone-100" : "text-stone-500"}`}>
                                {ancla.tiene ? <Check aria-hidden="true" className="h-3.5 w-3.5 text-violet-300" /> : <span className="h-3.5 w-3.5 rounded-full border border-stone-600" />}
                                {ancla.nombre}
                            </li>
                        ))}
                    </ul>
                </section>
            ) : null}

            <section className="mt-5">
                <h4 className="text-sm font-semibold text-stone-200">Cinemáticas</h4>
                <div className="-mx-2 mt-1 grid sm:grid-cols-3">
                    {Object.values(STORY_CINEMATICS).map((cinematic) => {
                        const seen = cinematic.id === "pozo" || state.cinematicasVistas.includes(cinematic.id);
                        return (
                            <button key={cinematic.id} type="button" disabled={!seen} onClick={() => setReplay(cinematic.id)} className="flex h-9 items-center gap-2.5 rounded px-2 text-left text-sm text-stone-200 transition-colors enabled:hover:bg-white/5 disabled:text-stone-600">
                                <Play aria-hidden="true" className="h-3.5 w-3.5" />
                                {seen ? cinematic.titulo : "Todavía no la viste"}
                            </button>
                        );
                    })}
                </div>
            </section>

            <div className="mt-auto flex flex-wrap justify-end gap-2 pt-5">
                {state.empezada || over ? (
                    <button type="button" onClick={() => (confirmRestart ? run("/historia reiniciar") : setConfirmRestart(true))} className={`${button} ${confirmRestart ? "border-red-300/70 bg-[linear-gradient(180deg,#b33a32,#6e1d1a)] text-white" : "border-stone-500/50 bg-black/30 text-stone-200 hover:border-stone-300/70"}`}>
                        <RotateCcw aria-hidden="true" className="h-4 w-4" />
                        {confirmRestart ? "Sí, desde el principio" : "Empezar de nuevo"}
                    </button>
                ) : null}
                {state.adentro ? (
                    <button type="button" onClick={() => run("/historia salir")} className={`${button} border-stone-500/50 bg-black/30 text-stone-200 hover:border-stone-300/70`}>
                        <DoorOpen aria-hidden="true" className="h-4 w-4" />
                        Volver al mundo
                    </button>
                ) : travel && !over ? (
                    <button type="button" data-testid="story-enter" onClick={() => run("/historia entrar")} className={`${button} border-violet-200/60 bg-violet-500/35 text-white hover:bg-violet-500/50`}>
                        <Navigation aria-hidden="true" className="h-4 w-4" />
                        {travel}
                    </button>
                ) : null}
            </div>
            {replay ? createPortal(<CinematicPlayer id={replay} volume={cinematicVolume(musicVolume)} onEnd={() => setReplay(null)} />, document.body) : null}
        </div>
    );
}
