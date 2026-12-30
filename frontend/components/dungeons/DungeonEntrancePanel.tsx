"use client";

import React from "react";
import { Check, Lock, User, Users, X } from "lucide-react";
import type { DungeonStonePanel } from "../../lib/aowProtocol";
import DungeonFacade from "./DungeonFacade";

// Lo que se abre al llegar a la puerta de una mazmorra de la serie: entrar solo o con el grupo. Es la misma mazmorra y cuenta
// igual para la Historia; cambia la dificultad (server/src/dungeonSerie.ts y dungeonGroup.ts).
type Props = { panel: DungeonStonePanel & { serie: NonNullable<DungeonStonePanel["serie"]> }; onEnter: (mode: "solo" | "grupo") => void; onOpenParty?: () => void; onClose: () => void };

function rewardOf({ serie }: Props["panel"]): string {
    if (serie.estado !== "completada" && serie.nivel < serie.sube) return `La primera vez subís hasta nivel ${serie.sube}. Además, oro y una pieza de equipo.`;
    if (serie.nivel >= serie.nivelTope) return `Oro y una pieza de equipo. Desde nivel ${serie.nivelTope} las mazmorras ya no dan experiencia.`;
    return "Experiencia, oro y una pieza de equipo.";
}

export default function DungeonEntrancePanel({ panel, onEnter, onOpenParty, onClose }: Props) {
    const { serie } = panel;
    const closed = serie.estado === "cerrada";
    React.useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onClose]);

    return (
        <div className="fixed inset-0 z-[88] flex items-center justify-center bg-black/55 p-3" onClick={onClose}>
            <div
                role="dialog"
                aria-label={panel.nombre}
                data-testid="dungeon-entrance"
                className="max-h-[calc(100dvh-24px)] w-full max-w-[640px] overflow-y-auto rounded border border-[#6a4f39] bg-[#17100b] text-stone-100 shadow-[0_32px_120px_rgba(0,0,0,0.6)]"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="relative flex items-end gap-4 border-b border-[#6a4f39] bg-[radial-gradient(120%_140%_at_18%_100%,#4a3a22_0%,#241a10_48%,#17100b_100%)] px-5 pt-4 [@media(max-height:500px)]:pt-2.5">
                    <DungeonFacade id={panel.dungeonId} open={!closed} height={150} className="[@media(max-height:500px)]:hidden" />
                    <div className="min-w-0 pb-4 pr-8 [@media(max-height:500px)]:pb-2.5">
                        <h2 className="text-2xl font-semibold leading-tight text-[#f6e9cf]">{panel.nombre}</h2>
                        <p className="mt-1.5 text-sm leading-6 text-stone-300 [@media(max-height:500px)]:mt-0.5 [@media(max-height:500px)]:text-[13px] [@media(max-height:500px)]:leading-5">{panel.descripcion}</p>
                    </div>
                    <button type="button" onClick={onClose} aria-label="Cerrar" className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded text-stone-400 transition-colors hover:bg-white/10 hover:text-white">
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {closed ? (
                    <div className="flex items-start gap-3 px-5 py-5">
                        <Lock aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
                        <div>
                            <p className="text-base font-semibold text-stone-50">La puerta está cerrada</p>
                            <p className="mt-1 text-sm leading-6 text-stone-300">{panel.motivo}</p>
                        </div>
                    </div>
                ) : (
                    <>
                        <div className="grid sm:grid-cols-2">
                            <Choice
                                icon={<User aria-hidden="true" className="h-4 w-4" />}
                                title="Solo"
                                text={`Las criaturas se miden con tu nivel (${serie.nivel}).`}
                                denied={panel.puedeSolo ? null : panel.motivo}
                                action="Entrar solo"
                                onClick={() => onEnter("solo")}
                            />
                            <Choice
                                className="border-t border-[#6a4f39]/60 sm:border-l sm:border-t-0"
                                icon={<Users aria-hidden="true" className="h-4 w-4" />}
                                title={`En grupo, hasta ${panel.maxJugadores}`}
                                text="Bastante más difícil: criaturas de élite y jefes con sellos que se rompen pegando entre varios. El botín es mejor."
                                denied={panel.puedeGrupo ? null : serie.motivoGrupo}
                                action={serie.sumarse ? "Sumarme a mi grupo" : "Entrar con mi grupo"}
                                onClick={() => onEnter("grupo")}
                            >
                                {serie.miembros.length ? (
                                    <ul className="mt-3 space-y-1.5 [@media(max-height:500px)]:mt-1.5 [@media(max-height:500px)]:space-y-0.5">
                                        {serie.miembros.map((member) => (
                                            <li key={member.nombre} className="flex items-start gap-2 text-sm">
                                                {member.listo ? <Check aria-label="Listo" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" /> : <Lock aria-label="No puede entrar" className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />}
                                                <span className="min-w-0">
                                                    <span className="text-stone-100">{member.vos ? `${member.nombre} (vos)` : member.nombre}</span>
                                                    <span className="text-stone-400">{`, nivel ${member.nivel}`}</span>
                                                    {member.motivo ? <span className={`block text-xs leading-5 ${member.listo ? "text-emerald-200" : "text-rose-200"}`}>{member.motivo}</span> : null}
                                                </span>
                                            </li>
                                        ))}
                                    </ul>
                                ) : onOpenParty ? (
                                    <button type="button" onClick={onOpenParty} className="mt-3 self-start text-sm font-semibold [@media(max-height:500px)]:mt-1 text-amber-200 underline decoration-amber-200/40 underline-offset-4 transition-colors hover:text-white">
                                        Armar un grupo
                                    </button>
                                ) : null}
                            </Choice>
                        </div>
                        <p className="border-t border-[#6a4f39]/60 bg-black/25 px-5 py-3 text-sm leading-6 text-stone-300">
                            {rewardOf(panel)} Solo o en grupo, {serie.final ? "el final de la Historia" : "la misión"} se cumple igual.
                        </p>
                    </>
                )}
            </div>
        </div>
    );
}

function Choice({ icon, title, text, denied, action, onClick, className = "", children }: { icon: React.ReactNode; title: string; text: string; denied: string | null; action: string; onClick: () => void; className?: string; children?: React.ReactNode }) {
    return (
        <section className={`flex flex-col px-5 py-4 [@media(max-height:500px)]:py-2.5 ${className}`}>
            <h3 className="flex items-center gap-2 text-base font-semibold text-amber-100">
                {icon}
                {title}
            </h3>
            <p className="mt-1.5 text-sm leading-6 text-stone-300 [@media(max-height:500px)]:mt-0.5 [@media(max-height:500px)]:text-[13px] [@media(max-height:500px)]:leading-5">{text}</p>
            {children}
            <div className="mt-auto pt-4 [@media(max-height:500px)]:pt-2">
                {denied ? <p className="mb-2 text-xs leading-5 text-rose-200">{denied}</p> : null}
                <button
                    type="button"
                    disabled={Boolean(denied)}
                    onClick={onClick}
                    className="min-h-[44px] w-full rounded border border-amber-300/60 bg-[#8a3a1a] px-4 text-sm font-semibold text-amber-50 transition-[background-color,transform] duration-150 hover:bg-[#a34620] active:scale-[0.98] disabled:cursor-not-allowed disabled:border-stone-700 disabled:bg-stone-900 disabled:text-stone-500"
                >
                    {action}
                </button>
            </div>
        </section>
    );
}
