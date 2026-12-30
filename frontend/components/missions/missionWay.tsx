"use client";

import React from "react";
import { Navigation } from "lucide-react";
import type { MissionWayPayload } from "../../lib/aowProtocol";

export type MissionPlayer = { map: number; x: number; y: number };
// La Historia va en violeta, el color del Reverso; las misiones comunes, en ámbar. El mismo par se usa en los signos del
// mundo (engine/story.ts y characterRenderer.ts).
export type MissionTone = "historia" | "comun";

type Way =
    | { kind: "aca"; steps: number; angle: number }
    | { kind: "mapas"; maps: number; place: string; boat: boolean; angle: number | null }
    | { kind: "sinCamino"; place: string };

// Se camina en cruz: los pasos son la suma de las dos distancias.
const stepsTo = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const angleTo = (from: { x: number; y: number }, to: { x: number; y: number }) => (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
// Hay muchos mapas que se llaman "Bosque": el número es el mismo que se lee abajo del mapa.
const placeName = (way: MissionWayPayload) => (/^Mapa \d/.test(way.lugar) ? way.lugar : `${way.lugar} (${way.map})`);

// Cuánto falta para una misión: en este mapa, en pasos; si no, en mapas y hacia qué salida. Las marcas de la Historia
// mandan cuando están en este mapa (en sus copias no hay otra guía).
export function wayTo(way: MissionWayPayload | null | undefined, player: MissionPlayer | null, marks: MissionPlayer[] = []): Way | null {
    if (!player) return null;
    const here = marks.filter((mark) => mark.map === player.map).sort((a, b) => stepsTo(a, player) - stepsTo(b, player))[0];
    if (here) return { kind: "aca", steps: stepsTo(here, player), angle: angleTo(player, here) };
    if (!way) return null;
    if (way.mapas === null) return { kind: "sinCamino", place: placeName(way) };
    // Recién cruzó de mapa: la salida que se sabía era del anterior.
    const fresh = way.desde === player.map;
    if (way.mapas === 0) return fresh ? { kind: "aca", steps: stepsTo(way, player), angle: angleTo(player, way) } : null;
    return { kind: "mapas", maps: way.mapas, place: placeName(way), boat: Boolean(way.barco), angle: fresh ? angleTo(player, way) : null };
}

// Un jefe que todavía no apareció: cuándo vuelve o cómo se lo invoca.
export function MissionNote({ way }: { way: MissionWayPayload | null | undefined }) {
    return way?.nota ? <span className="block text-xs text-stone-300">{way.nota}</span> : null;
}

export function MissionWay({ way, tone = "comun", short = false }: { way: Way | null; tone?: MissionTone; short?: boolean }) {
    if (!way) return null;
    const angle = way.kind === "sinCamino" ? null : way.angle;
    const near = way.kind === "aca" && way.steps <= 2;
    return (
        <span className="flex min-w-0 items-center gap-1.5 text-xs tabular-nums text-stone-300">
            {angle !== null && !near ? <Navigation aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${tone === "historia" ? "text-violet-300" : "text-amber-300"}`} style={{ transform: `rotate(${angle + 45}deg)` }} /> : null}
            <span className="truncate">
                {way.kind === "aca" ? (near ? "Es acá" : `A ${way.steps} pasos`) : null}
                {way.kind === "mapas" ? `A ${way.maps} ${way.maps === 1 ? "mapa" : "mapas"}${way.boat ? ", en barco" : ""}${short ? "" : `: ${way.place}`}` : null}
                {way.kind === "sinCamino" ? `En ${way.place}` : null}
            </span>
        </span>
    );
}

// El interruptor de "se ve en pantalla" de cada misión.
export function TrackSwitch({ on, name, onChange, label, tone = "comun" }: { on: boolean; name: string; onChange: (on: boolean) => void; label?: string; tone?: MissionTone }) {
    const lit = tone === "historia" ? "border-violet-200/80 bg-violet-400" : "border-amber-300/70 bg-amber-400/70";
    return (
        <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={`Seguir en pantalla: ${name}`}
            title={on ? "Se ve en pantalla" : "No se ve en pantalla"}
            onClick={() => onChange(!on)}
            className="group flex shrink-0 items-center gap-2.5 rounded-md p-1.5 text-xs text-stone-300 transition-colors hover:text-stone-50"
        >
            {label}
            <span className={`relative h-5 w-9 rounded-full border transition-colors duration-150 ${on ? lit : "border-stone-600 bg-black/50 group-hover:border-stone-400"}`}>
                <span className={`absolute left-0.5 top-1/2 h-3.5 w-3.5 rounded-full transition-transform duration-150 ease-out ${on ? "translate-x-4 bg-[#1c120b]" : "translate-x-0 bg-stone-400"} -translate-y-1/2`} />
            </span>
        </button>
    );
}
