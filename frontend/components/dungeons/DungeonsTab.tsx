"use client";

import React from "react";
import { Check, Lock, Skull } from "lucide-react";
import type { BossEventStatePayload, DungeonEntrance, MissionGuidePayload, WorldBossDungeon } from "../../lib/aowProtocol";
import { MissionWay, TrackSwitch, wayTo, type MissionPlayer } from "../missions/missionWay";
import DungeonFacade from "./DungeonFacade";

// La pestaña Mazmorras: las de la serie, en orden (cada una destraba la siguiente), y los dungeons de siempre de Argentum,
// que son mapas abiertos donde viven los jefes de mundo.
type Props = { entrances?: DungeonEntrance[]; bosses?: BossEventStatePayload | null; guide?: MissionGuidePayload; player: MissionPlayer | null; send: (command: string) => void };

const STATE_LABEL: Record<DungeonEntrance["estado"], string> = { cerrada: "Cerrada", abierta: "Abierta", completada: "Completada" };

export default function DungeonsTab({ entrances = [], bosses, guide, player, send }: Props) {
    const [section, setSection] = React.useState<"serie" | "mundo">("serie");
    const next = entrances.find((entry) => entry.estado === "abierta") ?? entrances.find((entry) => entry.estado === "cerrada") ?? entrances[0];
    const [chosen, setChosen] = React.useState<string | null>(null);
    const selected = entrances.find((entry) => entry.id === chosen) ?? next;
    const done = entrances.filter((entry) => entry.estado === "completada").length;

    return (
        <div className="flex h-full min-h-0 flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
                <SectionButton active={section === "serie"} onClick={() => setSection("serie")}>
                    Mazmorras
                </SectionButton>
                <SectionButton active={section === "mundo"} onClick={() => setSection("mundo")}>
                    <Skull aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
                    Jefes de mundo
                </SectionButton>
                <p className="ml-auto text-sm tabular-nums text-stone-300">{section === "serie" ? `${done} de ${entrances.length} completadas` : "En los dungeons de siempre, todos juntos"}</p>
            </div>

            {section === "serie" ? (
                <div className="grid min-h-0 flex-1 gap-3 md:grid-cols-[minmax(250px,0.8fr)_minmax(280px,1.2fr)] max-md:overflow-y-auto">
                    <ol data-testid="dungeon-list" className="min-h-0 space-y-1.5 overflow-y-auto rounded border border-amber-200/10 bg-black/32 p-2 max-md:max-h-[45vh]">
                        {entrances.map((entry) => (
                            <li key={entry.id}>
                                <button
                                    type="button"
                                    aria-pressed={selected?.id === entry.id}
                                    onClick={() => setChosen(entry.id)}
                                    className={`flex w-full items-center gap-3 rounded border p-2 text-left transition-colors ${selected?.id === entry.id ? "border-amber-300/50 bg-amber-300/10" : "border-transparent bg-white/[0.03] hover:border-stone-600/70 hover:bg-white/[0.06]"}`}
                                >
                                    <span className="flex h-14 w-16 shrink-0 items-end justify-center overflow-hidden">
                                        <DungeonFacade id={entry.id} open={entry.estado !== "cerrada"} height={54} className={entry.estado === "cerrada" ? "opacity-60" : ""} />
                                    </span>
                                    <span className="min-w-0 flex-1">
                                        <span className={`block truncate text-sm font-semibold ${entry.estado === "cerrada" ? "text-stone-300" : "text-stone-50"}`}>{`${entry.orden}. ${entry.nombre}`}</span>
                                        <span className={`mt-0.5 flex items-center gap-1.5 text-xs ${entry.estado === "completada" ? "text-emerald-300" : entry.estado === "abierta" ? "text-amber-200" : "text-stone-400"}`}>
                                            {entry.estado === "completada" ? <Check aria-hidden="true" className="h-3.5 w-3.5" /> : entry.estado === "cerrada" ? <Lock aria-hidden="true" className="h-3 w-3" /> : null}
                                            {`${STATE_LABEL[entry.estado]}, nivel ${entry.nivel}`}
                                        </span>
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ol>
                    <div className="min-h-0 overflow-y-auto rounded border border-amber-200/10 bg-black/28">{selected ? <Detail entry={selected} guide={guide} player={player} send={send} /> : null}</div>
                </div>
            ) : (
                <WorldBosses dungeons={bosses?.dungeons ?? []} send={send} />
            )}
        </div>
    );
}

function Detail({ entry, guide, player, send }: { entry: DungeonEntrance; guide?: MissionGuidePayload; player: MissionPlayer | null; send: (command: string) => void }) {
    const closed = entry.estado === "cerrada";
    return (
        <>
            <div className="flex justify-center border-b border-amber-200/10 bg-[radial-gradient(90%_120%_at_50%_100%,#4a3a22_0%,#241a10_50%,#120c08_100%)] pt-4 [@media(max-height:500px)]:hidden">
                <DungeonFacade id={entry.id} open={!closed} height={170} />
            </div>
            <div className="p-4">
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                        <h3 className="text-xl font-semibold leading-7 text-stone-50">{entry.nombre}</h3>
                        <p className="mt-1 max-w-[60ch] text-sm leading-6 text-stone-300">{entry.descripcion}</p>
                    </div>
                    <TrackSwitch on={entry.seguida} name={entry.nombre} label="En pantalla" onChange={() => send(`/mazmorra seguir ${entry.id}`)} />
                </div>
                {entry.motivo ? (
                    <p className="mt-3 flex items-center gap-2 text-sm text-amber-200">
                        <Lock aria-hidden="true" className="h-4 w-4 shrink-0" />
                        {entry.motivo}
                    </p>
                ) : null}
                <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
                    <dt className="text-stone-400">Entrada</dt>
                    <dd className="text-stone-100">
                        {`${entry.donde.charAt(0).toUpperCase()}${entry.donde.slice(1)} (mapa ${entry.map})`}
                        {entry.seguida ? <MissionWay way={wayTo(guide?.mazmorra, player)} /> : null}
                    </dd>
                    <dt className="text-stone-400">Para entrar</dt>
                    <dd className="text-stone-100">{`Nivel ${entry.nivel}`}</dd>
                    <dt className="text-stone-400">Al completarla</dt>
                    <dd className="text-stone-100">{`${entry.estado === "completada" ? "Ya la ganaste. La primera vez sube" : "Subís"} hasta nivel ${entry.sube}`}</dd>
                    {entry.premio ? (
                        <>
                            <dt className="text-stone-400">Adentro está</dt>
                            <dd className="text-stone-100">{entry.premio}</dd>
                        </>
                    ) : null}
                </dl>
                <p className="mt-4 max-w-[60ch] border-t border-white/10 pt-3 text-sm leading-6 text-stone-300">
                    Solo, se mide con tu nivel. En grupo de hasta 5 es bastante más difícil y deja mejor botín. De las dos formas cuenta igual para la Historia, y la podés repetir cuando quieras.
                </p>
            </div>
        </>
    );
}

function WorldBosses({ dungeons, send }: { dungeons: WorldBossDungeon[]; send: (command: string) => void }) {
    const [now, setNow] = React.useState(() => Date.now());
    React.useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 15_000);
        return () => window.clearInterval(timer);
    }, []);
    return (
        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            <p className="mb-3 max-w-[75ch] text-sm leading-6 text-stone-300">
                Son mapas abiertos: te vas a cruzar con otros jugadores. Se llevan premio todos los que le pegaron de verdad al jefe, una vez por día por jefe.
            </p>
            <ul data-testid="world-bosses" className="divide-y divide-white/10 rounded border border-amber-200/10 bg-black/28">
                {dungeons.map((dungeon) => (
                    <li key={dungeon.id} className="grid items-center gap-x-4 gap-y-2 px-4 py-3 sm:grid-cols-[minmax(160px,0.7fr)_minmax(0,1.3fr)_140px]">
                        <h4 className="text-sm font-semibold text-stone-50">{dungeon.nombre}</h4>
                        <ul className="space-y-1">
                            {dungeon.jefes.map((boss) => (
                                <li key={boss.clave} className="flex flex-wrap items-baseline gap-x-2 text-sm">
                                    <span className="text-amber-200">{boss.nombre}</span>
                                    <span className="text-xs text-stone-400">{`nivel ${boss.nivel}, mapa ${boss.mapa}`}</span>
                                    <span className={`text-xs tabular-nums ${boss.vivo ? "text-emerald-300" : "text-stone-300"}`}>{boss.vivo ? "Está ahora" : backIn(boss.vuelve, now)}</span>
                                </li>
                            ))}
                        </ul>
                        {dungeon.viaje ? (
                            <button type="button" onClick={() => send(`/dungeon ${dungeon.viaje}`)} className="min-h-[36px] justify-self-start rounded border border-amber-200/25 px-4 text-sm font-semibold text-amber-100 transition-colors hover:border-amber-300/60 hover:bg-amber-300/10 sm:justify-self-end">
                                Viajar
                            </button>
                        ) : (
                            <span className="text-xs text-stone-500 sm:justify-self-end">Se llega caminando</span>
                        )}
                    </li>
                ))}
            </ul>
        </div>
    );
}

function backIn(when: number | null, now: number): string {
    if (!when) return "Vuelve en un rato";
    const minutes = Math.max(1, Math.ceil((when - now) / 60_000));
    const hours = Math.floor(minutes / 60);
    return `Vuelve en ${hours ? `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ""}` : `${minutes} min`}`;
}

function SectionButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={active}
            className={`flex min-h-[42px] items-center gap-2 rounded border px-4 text-sm font-semibold transition-colors ${active ? "border-amber-400/80 bg-amber-500/15 text-amber-100" : "border-amber-200/12 bg-black/28 text-stone-300 hover:border-amber-300/40 hover:text-white"}`}
        >
            {children}
        </button>
    );
}
