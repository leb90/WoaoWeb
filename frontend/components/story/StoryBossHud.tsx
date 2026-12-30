"use client";

import React from "react";

// La barra del jefe, los carteles y el destello de las peleas de la Historia. Los manda el server en cada golpe
// (server/src/storyArena.ts) y llegan por el evento "woao:jefe" de engine/storyBosses.ts.
type Barra = { nombre: string; vida: number; etapas: number[]; protegido: boolean };
type Detalle = Partial<Barra> & { que: string; fin?: boolean; texto?: string; efecto?: string; ms?: number };

const CARTEL_MS = 3_200;

// Arriba del tablero, centrado: sin tapar la consola ni el cartel de la mazmorra.
function useMapTop(activo: boolean) {
    const [box, setBox] = React.useState({ left: 0, top: 0, width: 0 });
    React.useEffect(() => {
        if (!activo) return;
        const medir = () => {
            const rect = document.querySelector("[data-game-viewport]")?.getBoundingClientRect();
            const next = rect?.width ? { left: Math.round(rect.left), top: Math.round(rect.top), width: Math.round(rect.width) } : { left: 0, top: 0, width: window.innerWidth };
            setBox((actual) => (actual.left === next.left && actual.top === next.top && actual.width === next.width ? actual : next));
        };
        medir();
        const timer = window.setInterval(medir, 600);
        return () => window.clearInterval(timer);
    }, [activo]);
    return box;
}

export default function StoryBossHud() {
    const [barra, setBarra] = React.useState<Barra | null>(null);
    const [cartel, setCartel] = React.useState<{ texto: string; n: number } | null>(null);
    const [destello, setDestello] = React.useState(0);
    const lugar = useMapTop(Boolean(barra || cartel));

    React.useEffect(() => {
        let n = 0;
        let timer = 0;
        const onJefe = (event: Event) => {
            const detalle = (event as CustomEvent<Detalle>).detail;
            if (detalle.que === "jefe") {
                if (detalle.fin) return setBarra(null);
                return setBarra({ nombre: detalle.nombre ?? "", vida: detalle.vida ?? 0, etapas: detalle.etapas ?? [], protegido: Boolean(detalle.protegido) });
            }
            if (detalle.que === "cartel" && detalle.texto) {
                setCartel({ texto: detalle.texto, n: ++n });
                window.clearTimeout(timer);
                timer = window.setTimeout(() => setCartel(null), CARTEL_MS);
                return;
            }
            if (detalle.que === "pantalla" && detalle.efecto === "destello") setDestello(++n);
        };
        window.addEventListener("woao:jefe", onJefe);
        return () => {
            window.removeEventListener("woao:jefe", onJefe);
            window.clearTimeout(timer);
        };
    }, []);

    return (
        <>
            {barra ? (
                <div data-testid="story-boss-bar" style={{ left: lugar.left, width: lugar.width, top: lugar.top + 10 }} className="pointer-events-none fixed z-[57] flex justify-center px-4">
                    <div className="w-[min(420px,44%)] text-center">
                        <p className="text-lg text-stone-50 [text-shadow:0_2px_8px_rgba(0,0,0,0.95)]" style={{ fontFamily: "var(--font-cinzel, Cinzel), serif" }}>
                            {barra.nombre}
                        </p>
                        <div className="relative mt-1.5 h-3.5 overflow-hidden rounded-sm border border-amber-200/40 bg-black/80 shadow-[0_4px_24px_rgba(0,0,0,0.7)]">
                            {/* La parte clara queda un momento atrás: muestra cuánto sacó el golpe. */}
                            <div className="absolute inset-y-0 left-0 w-full origin-left bg-amber-100/70 transition-transform delay-200 duration-500" style={{ transform: `scaleX(${barra.vida})` }} />
                            <div
                                className={`absolute inset-y-0 left-0 w-full origin-left transition-transform duration-150 ${barra.protegido ? "bg-[linear-gradient(180deg,#8d8a92,#4f4c55)]" : "bg-[linear-gradient(180deg,#d8402f,#7d130c)]"}`}
                                style={{ transform: `scaleX(${barra.vida})` }}
                            />
                            {barra.etapas.map((etapa) => (
                                <span key={etapa} className="absolute inset-y-0 w-0.5 bg-black/70" style={{ left: `${etapa * 100}%` }} />
                            ))}
                        </div>
                        <span className="sr-only">{`Vida del jefe: ${Math.round(barra.vida * 100)} por ciento${barra.protegido ? ", ahora no se lo puede lastimar" : ""}`}</span>
                    </div>
                </div>
            ) : null}
            {cartel ? (
                <div key={cartel.n} role="status" style={{ left: lugar.left, width: lugar.width, top: lugar.top + (barra ? 74 : 14) }} className="story-fade pointer-events-none fixed z-[57] flex justify-center px-4">
                    <p className="max-w-[min(520px,70%)] rounded-md bg-black/70 px-4 py-2 text-center text-[15px] font-medium text-amber-100 shadow-[0_8px_30px_rgba(0,0,0,0.6)]">{cartel.texto}</p>
                </div>
            ) : null}
            {destello ? <div key={destello} aria-hidden="true" onAnimationEnd={() => setDestello(0)} className="story-flash pointer-events-none fixed inset-0 z-[88] bg-white" /> : null}
        </>
    );
}
