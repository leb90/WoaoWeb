"use client";

import React from "react";
import { ChevronRight } from "lucide-react";
import type { StoryStatePayload } from "../../lib/aowProtocol";
import CinematicPlayer, { cinematicVolume } from "./CinematicPlayer";
import StoryBossHud from "./StoryBossHud";
import StoryPortrait from "./StoryPortrait";

// Lo que la Historia muestra encima del juego (server/src/story.ts): los diálogos, las tarjetas de acto, las cinemáticas y
// la barra de los jefes. Todo le contesta al server con /historia. El objetivo y el menú están en components/missions.
type Props = {
    state?: StoryStatePayload;
    musicVolume?: number;
    onSendCommand?: (command: string) => void;
};

// Letras por segundo del texto que se escribe solo.
const TYPE_SPEED = 55;

export default function StoryOverlay({ state, musicVolume = 0.6, onSendCommand }: Props) {
    const send = React.useCallback((command: string) => onSendCommand?.(command), [onSendCommand]);
    return (
        <>
            <StoryBossHud />
            {state?.dialogo ? <StoryDialogue key={state.dialogo.seq} dialogo={state.dialogo} send={send} /> : null}
            {state?.tarjeta ? <ActCard key={state.tarjeta.seq} tarjeta={state.tarjeta} send={send} /> : null}
            {state?.cinematica ? (
                <CinematicPlayer key={state.cinematica.seq} id={state.cinematica.id} volume={cinematicVolume(musicVolume)} onEnd={() => send(`/historia listo ${state.cinematica!.seq}`)} />
            ) : null}
        </>
    );
}

function StoryDialogue({ dialogo, send }: { dialogo: NonNullable<StoryStatePayload["dialogo"]>; send: (command: string) => void }) {
    const [page, setPage] = React.useState(0);
    const [shown, setShown] = React.useState(0);
    const line = dialogo.lineas[page];
    const last = page >= dialogo.lineas.length - 1;
    const complete = shown >= line.texto.length;
    const answeredRef = React.useRef(false);

    React.useEffect(() => {
        const start = performance.now();
        const timer = window.setInterval(() => {
            const next = Math.floor(((performance.now() - start) / 1000) * TYPE_SPEED);
            setShown((value) => Math.max(value, next));
            if (next >= line.texto.length) window.clearInterval(timer);
        }, 30);
        return () => window.clearInterval(timer);
    }, [line.texto]);

    const answer = React.useCallback(
        (option?: string) => {
            if (answeredRef.current) return;
            answeredRef.current = true;
            send(option ? `/historia opcion ${dialogo.seq} ${option}` : `/historia listo ${dialogo.seq}`);
        },
        [dialogo.seq, send],
    );
    const advance = React.useCallback(() => {
        if (!complete) return setShown(line.texto.length);
        if (!last) {
            setShown(0);
            return setPage(page + 1);
        }
        if (!dialogo.opciones.length) answer();
    }, [answer, complete, dialogo.opciones.length, last, line.texto.length, page]);

    React.useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA") return;
            // Con un diálogo abierto las teclas son del diálogo: no se camina ni se pega.
            event.stopPropagation();
            if (["Enter", " ", "e", "E"].includes(event.key)) {
                event.preventDefault();
                if (!event.repeat) advance();
            }
            const option = complete && last ? dialogo.opciones[Number(event.key) - 1] : undefined;
            if (option) answer(option.id);
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [advance, answer, complete, dialogo.opciones, last]);

    return (
        <div data-testid="story-dialogue" role="dialog" aria-label={line.quien} className="fixed inset-x-0 bottom-0 z-[90] flex justify-center p-3 sm:p-6" onClick={advance}>
            <div className="flex w-full max-w-3xl gap-4 rounded-[22px] border border-amber-200/25 bg-[linear-gradient(180deg,rgba(35,24,17,0.97)_0%,rgba(16,11,8,0.98)_100%)] p-4 text-stone-100 shadow-[0_24px_90px_rgba(0,0,0,0.7)] sm:p-5">
                <StoryPortrait body={line.retrato.cuerpo} head={line.retrato.cabeza} flip={line.vos} />
                <div className="flex min-h-[108px] min-w-0 flex-1 flex-col">
                    <p className={`text-sm font-semibold ${line.vos ? "text-sky-200" : "text-amber-200"}`}>{line.quien}</p>
                    <p className="mt-1.5 text-[17px] leading-relaxed" aria-label={line.texto}>
                        <span aria-hidden="true">{line.texto.slice(0, shown)}</span>
                    </p>
                    {complete && last && dialogo.opciones.length ? (
                        <div className="mt-3 flex flex-col gap-2">
                            {dialogo.opciones.map((option, index) => (
                                <button
                                    key={option.id}
                                    type="button"
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        answer(option.id);
                                    }}
                                    className="flex items-center gap-3 rounded-xl border border-stone-600/70 bg-black/25 px-3 py-2.5 text-left text-[15px] transition hover:border-amber-200/60 hover:bg-amber-200/10"
                                >
                                    <span className="text-amber-200">{index + 1}</span>
                                    {option.texto}
                                </button>
                            ))}
                        </div>
                    ) : (
                        <span className="mt-auto flex items-center gap-1 self-end pt-2 text-xs text-stone-400">
                            {complete ? (last ? "Cerrar" : "Seguir") : "Mostrar todo"}
                            <ChevronRight className="h-3.5 w-3.5" />
                        </span>
                    )}
                </div>
            </div>
        </div>
    );
}

const CARD_MS = 4_200;
function ActCard({ tarjeta, send }: { tarjeta: NonNullable<StoryStatePayload["tarjeta"]>; send: (command: string) => void }) {
    React.useEffect(() => {
        const timer = window.setTimeout(() => send(`/historia listo ${tarjeta.seq}`), CARD_MS);
        return () => window.clearTimeout(timer);
    }, [send, tarjeta.seq]);
    return (
        <button
            type="button"
            data-testid="story-act"
            onClick={() => send(`/historia listo ${tarjeta.seq}`)}
            className="fixed inset-0 story-fade z-[95] flex flex-col items-center justify-center bg-black/88 text-center text-stone-100"
        >
            <span className="text-lg text-amber-200">{tarjeta.bajada}</span>
            <span className="mt-3 max-w-[16ch] font-serif text-5xl leading-tight sm:text-7xl">{tarjeta.nombre}</span>
        </button>
    );
}
