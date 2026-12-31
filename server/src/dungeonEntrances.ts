// Las entradas de las mazmorras de la serie en el mundo (jsons/dungeons.json, "puerta"): cada una tiene su fachada en un mapa
// distinto y se ve cerrada, abierta o completada según lo que ganó cada jugador. La dibuja el cliente
// (engine/dungeonEntrances.ts). La fachada traba el paso; la baldosa del medio, abajo, es la puerta: pisarla o hacer clic en
// la fachada abre el panel para entrar solo o con el grupo.
import type { DungeonDef } from "./dungeons";
import type { EntityId, RuntimeCharacter, RuntimeClient } from "./types/runtime";

export {};

const vars = require("./vars");
const dungeonSerie = require("./dungeonSerie") as typeof import("./dungeonSerie");
const getDungeons = () => require("./dungeons");
const getProgressStore = () => require("./woaoProgress") as typeof import("./woaoProgress");

type Pos = { x: number; y: number };
export type Puerta = Pos & { map: number; medio?: number; donde: string };

// Cuántas filas ocupa la fachada (la de la puerta y las de atrás) y desde cuán lejos se puede usar.
const FONDO = 4;
const MEDIO = 3;
const ALCANCE = 4;

export function huella(puerta: Puerta): { x1: number; y1: number; x2: number; y2: number } {
    const medio = puerta.medio ?? MEDIO;
    return { x1: puerta.x - medio, x2: puerta.x + medio, y1: puerta.y - FONDO + 1, y2: puerta.y };
}

const conPuerta = (): Array<DungeonDef & { puerta: Puerta }> => dungeonSerie.serie().filter((def): def is DungeonDef & { puerta: Puerta } => Boolean(def.puerta));

// Al levantar el server: la fachada se vuelve pared en el mapa del mundo, menos la baldosa de la puerta.
export function ponerEntradas(): void {
    for (const { puerta, nombre } of conPuerta()) {
        const mapa = vars.mapa[puerta.map];
        if (!mapa) {
            console.error(`[Mazmorras] No está el mapa ${puerta.map}: ${nombre} se queda sin entrada.`);
            continue;
        }
        const { x1, y1, x2, y2 } = huella(puerta);
        for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) if (mapa[y]?.[x]) mapa[y][x].blocked = x === puerta.x && y === puerta.y ? 0 : 1;
    }
}

// Dónde nace una criatura del mundo: si su lugar quedó tapado por una fachada, en la baldosa libre más cercana.
export function lugarParaNacer(map: number, pos: Pos, libre: (pos: Pos) => boolean): Pos {
    const tapada = conPuerta().find(({ puerta }) => {
        const { x1, x2, y1, y2 } = huella(puerta);
        return puerta.map === Number(map) && pos.x >= x1 && pos.x <= x2 && pos.y >= y1 && pos.y <= y2;
    });
    if (!tapada) return pos;
    const { x1, x2, y1, y2 } = huella(tapada.puerta);
    const afuera = (x: number, y: number) => x < x1 || x > x2 || y < y1 || y > y2;
    for (let radio = 1; radio <= 20; radio++) {
        for (let y = pos.y - radio; y <= pos.y + radio; y++) {
            for (let x = pos.x - radio; x <= pos.x + radio; x++) {
                if (Math.max(Math.abs(x - pos.x), Math.abs(y - pos.y)) === radio && afuera(x, y) && libre({ x, y })) return { x, y };
            }
        }
    }
    return pos;
}

const claveDe = (user: RuntimeCharacter | undefined): string | null => {
    const id = (user as { _id?: unknown } | undefined)?._id;
    return id ? String(id) : null;
};
const progresoDe = (clave: string) => getProgressStore().getProgress({ _id: clave }) as { trofeos?: string[] };

// Lo que necesita el cliente para dibujarlas y para la pestaña Mazmorras.
export function entradasPara(user: RuntimeCharacter) {
    const clave = claveDe(user);
    if (!clave) return [];
    const progreso = progresoDe(clave);
    return conPuerta().map((def) => {
        // Además del orden y el nivel: el ítem que hace falta y, la última, que la Historia haya llegado hasta ahí.
        const completada = dungeonSerie.completada(def, progreso);
        const motivo = completada ? null : (getDungeons().lockedReason(user, def) as string | null);
        return {
        id: def.id,
        orden: def.orden!,
        nombre: def.nombre,
        descripcion: def.descripcion ?? "",
        donde: def.puerta.donde,
        map: def.puerta.map,
        x: def.puerta.x,
        y: def.puerta.y,
        huella: huella(def.puerta),
        nivel: dungeonSerie.nivelDeEntrada(def),
        sube: Number(def.sube ?? 0),
        premio: def.itemMazmorra?.nombre ?? null,
        estado: completada ? "completada" : motivo ? "cerrada" : "abierta",
        motivo,
        seguida: seguidas.get(clave) === def.id,
        };
    });
}

export function entradaCerca(user: { map?: number; pos: Pos }): DungeonDef | null {
    return conPuerta().find(({ puerta }) => puerta.map === Number(user.map) && Math.abs(puerta.x - user.pos.x) <= ALCANCE && Math.abs(puerta.y - user.pos.y) <= ALCANCE) ?? null;
}

// Llegó a la baldosa de la puerta.
export function alPisar(ws: RuntimeClient, user: RuntimeCharacter): void {
    const def = conPuerta().find(({ puerta }) => puerta.map === Number(user.map) && puerta.x === user.pos.x && puerta.y === user.pos.y);
    if (def) getDungeons().openEntrancePanel(ws.id!, def);
}

// Clic en la fachada (se ve más alta que su huella). Devuelve true si el clic era para ella.
export function alClic(ws: RuntimeClient, user: RuntimeCharacter, x: number, y: number): boolean {
    const def = conPuerta().find(({ puerta }) => {
        const { x1, x2, y1, y2 } = huella(puerta);
        return puerta.map === Number(user.map) && x >= x1 && x <= x2 && y >= y1 - 2 && y <= y2;
    });
    if (!def) return false;
    if (entradaCerca(user) !== def) getDungeons().tellPlayer(ws.id!, `Acercate a la puerta ${dungeonSerie.enFrase(def.nombre, "de")} para entrar.`);
    else getDungeons().openEntrancePanel(ws.id!, def);
    return true;
}

// Algo cambió (completó una, subió de nivel): el cliente las vuelve a dibujar.
export function avisar(sessionId: EntityId): void {
    getDungeons().sendEntrances(sessionId);
}

// --- Seguir una entrada en pantalla ---

const seguidas = new Map<string, string>();

export function seguir(sessionId: EntityId, id: string): void {
    const user = vars.personajes?.[sessionId] as RuntimeCharacter | undefined;
    const clave = claveDe(user);
    if (!clave) return;
    if (seguidas.get(clave) === id || !conPuerta().some((def) => def.id === id)) seguidas.delete(clave);
    else seguidas.set(clave, id);
    avisar(sessionId);
    require("./missionGuide").enviarGuia(sessionId, true);
}

// Para la guía (missionGuide.ts): la que sigue, y si no eligió ninguna, nada.
export function destinosDe(user: RuntimeCharacter): Array<{ map: number; x: number; y: number; que: string }> {
    const clave = claveDe(user);
    const def = clave ? conPuerta().find((otra) => otra.id === seguidas.get(clave)) : undefined;
    return def ? [{ map: def.puerta.map, x: def.puerta.x, y: def.puerta.y, que: `Entrada: ${def.nombre}` }] : [];
}

module.exports = { huella, ponerEntradas, lugarParaNacer, entradasPara, entradaCerca, alPisar, alClic, avisar, seguir, destinosDe };
