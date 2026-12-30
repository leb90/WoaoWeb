import type { EntityId, RuntimeClient } from "./types/runtime";

export {};

const vars = require("./vars");

// La guía de las misiones que se siguen en pantalla: a cuántos mapas queda lo que hay que hacer y por qué salida se va,
// o dónde está si es en este mapa. El camino se busca por donde de verdad se puede caminar: cada mapa se parte en zonas
// (lo que queda del otro lado de un río o de una pared es otra) y las salidas unen zonas de mapas distintos.
const getGame = () => require("./game");
const getHandleProtocol = () => require("./handleProtocol");

type Pos = { x: number; y: number };
type Punto = Pos & { map: number };
// Con "npc", el cliente lo sigue si lo tiene a la vista.
// La "nota" acompaña a lo que todavía no está ahí (un jefe que aparece cada tantas horas).
export type Destino = Punto & { que: string; npc?: string; nota?: string };
export type Guia = {
    // Cuántos mapas hay que cruzar (0: es acá; null: no se llega caminando ni navegando).
    mapas: number | null;
    barco?: true;
    lugar: string;
    map: number;
    // El mapa donde está el jugador, y a qué baldosa de ese mapa ir: el lugar o la salida más cercana hacia el próximo.
    desde: number;
    x: number;
    y: number;
    npc?: string;
    que: string;
    nota?: string;
};

type Persona = { map?: number; pos?: Pos; level?: number; navegando?: number };
type Capa = "aPie" | "enBarco";
type Tramo = { nodo: number; salidas: Pos[] };

const LADO = 100;
// Las copias de los mapas (mazmorras, peleas de la Historia) empiezan acá: no son parte del mundo.
const PRIMERA_COPIA = 30_000;
const nodoDe = (map: number, zona: number) => map * 4_096 + zona;
const mapaDe = (nodo: number) => Math.floor(nodo / 4_096);
const pasos = (a: Pos, b: Pos) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

const zonas: Record<Capa, Map<number, Uint16Array>> = { aPie: new Map(), enBarco: new Map() };
const tramos: Record<Capa, Map<number, Tramo[]>> = { aPie: new Map(), enBarco: new Map() };
const rutas = new Map<string, Map<number, { mapas: number; salidas: Pos[] }>>();

function sePuedePisar(map: number, x: number, y: number, capa: Capa): boolean {
    const tile = vars.mapa[map]?.[y]?.[x];
    if (!tile) return false;
    // Las puertas cerradas traban la baldosa, pero se abren.
    if (tile.blocked && vars.datObj?.[tile.objInfo?.objIndex]?.objType !== vars.objType?.puerta) return false;
    return capa === "enBarco" || !getGame().hayAgua(map, { x, y });
}

function zonasDe(map: number, capa: Capa): Uint16Array {
    const hechas = zonas[capa].get(map);
    if (hechas) return hechas;
    const marcas = new Uint16Array((LADO + 1) * (LADO + 1));
    const libres = new Uint8Array((LADO + 1) * (LADO + 1));
    for (let y = 1; y <= LADO; y++) for (let x = 1; x <= LADO; x++) libres[y * (LADO + 1) + x] = sePuedePisar(map, x, y, capa) ? 1 : 0;
    let zona = 0;
    const cola: number[] = [];
    for (let inicio = 0; inicio < libres.length; inicio++) {
        if (!libres[inicio] || marcas[inicio]) continue;
        marcas[inicio] = ++zona;
        cola.push(inicio);
        while (cola.length) {
            const aca = cola.pop()!;
            for (const otra of [aca - 1, aca + 1, aca - LADO - 1, aca + LADO + 1]) {
                if (!libres[otra] || marcas[otra]) continue;
                marcas[otra] = zona;
                cola.push(otra);
            }
        }
    }
    zonas[capa].set(map, marcas);
    return marcas;
}

// La zona de una baldosa; si no se pisa (un personaje detrás de un mostrador), la de alguna de al lado.
function nodoEn({ map, x, y }: Punto, capa: Capa): number | null {
    if (!vars.mapa[map]) return null;
    const marcas = zonasDe(map, capa);
    for (let radio = 0; radio <= 3; radio++) {
        for (let dy = -radio; dy <= radio; dy++) {
            for (let dx = -radio; dx <= radio; dx++) {
                if (Math.max(Math.abs(dx), Math.abs(dy)) !== radio) continue;
                const [px, py] = [x + dx, y + dy];
                const zona = px >= 1 && px <= LADO && py >= 1 && py <= LADO ? marcas[py * (LADO + 1) + px] : 0;
                if (zona) return nodoDe(map, zona);
            }
        }
    }
    return null;
}

// A dónde se sale de cada zona de un mapa.
function tramosDe(nodo: number, capa: Capa): Tramo[] {
    const hechos = tramos[capa].get(nodo);
    if (hechos) return hechos;
    const map = mapaDe(nodo);
    const marcas = zonasDe(map, capa);
    const porZona = new Map<number, Map<number, Pos[]>>();
    for (let y = 1; y <= LADO; y++) {
        for (let x = 1; x <= LADO; x++) {
            const salida = vars.mapa[map]?.[y]?.[x]?.tileExit;
            const zona = salida ? marcas[y * (LADO + 1) + x] : 0;
            if (!zona) continue;
            for (const destino of salida.destinations ?? [salida]) {
                const llegada = nodoEn({ map: Number(destino.map), x: Number(destino.x), y: Number(destino.y) }, capa);
                if (llegada === null || llegada === nodoDe(map, zona)) continue;
                const deZona = porZona.get(zona) ?? porZona.set(zona, new Map()).get(zona)!;
                (deZona.get(llegada) ?? deZona.set(llegada, []).get(llegada)!).push({ x, y });
            }
        }
    }
    for (const [zona, deZona] of porZona) tramos[capa].set(nodoDe(map, zona), [...deZona].map(([llegada, salidas]) => ({ nodo: llegada, salidas })));
    if (!tramos[capa].has(nodo)) tramos[capa].set(nodo, []);
    return tramos[capa].get(nodo)!;
}

// Los mapas que no dejan entrar a alguien de este nivel.
const vedado = (map: number, nivel: number) => {
    const { minLevel = 0, maxLevel = 0 } = vars.mapData?.[map] ?? {};
    return (Number(minLevel) > 0 && nivel < Number(minLevel)) || (Number(maxLevel) > 0 && nivel > Number(maxLevel));
};

// Hasta dónde se llega desde una zona, a cuántos mapas y por qué salida se empieza.
function rutasDesde(inicio: number, capa: Capa, nivel: number) {
    const clave = `${capa}:${inicio}:${nivel}`;
    const hechas = rutas.get(clave);
    if (hechas) return hechas;
    const llegadas = new Map<number, { mapas: number; salidas: Pos[] }>([[inicio, { mapas: 0, salidas: [] }]]);
    const cola = [inicio];
    for (let i = 0; i < cola.length; i++) {
        const actual = llegadas.get(cola[i])!;
        for (const tramo of tramosDe(cola[i], capa)) {
            if (llegadas.has(tramo.nodo) || vedado(mapaDe(tramo.nodo), nivel)) continue;
            llegadas.set(tramo.nodo, { mapas: actual.mapas + 1, salidas: actual.mapas ? actual.salidas : tramo.salidas });
            cola.push(tramo.nodo);
        }
    }
    if (rutas.size > 400) rutas.clear();
    rutas.set(clave, llegadas);
    return llegadas;
}

export const nombreDelMapa = (map: number) => String(vars.mapData?.[map]?.name ?? "").trim() || `Mapa ${map}`;

// Cómo se llega al más cercano de estos lugares. "anterior" evita que la flecha salte entre dos que están casi iguales.
export function guiaHacia(user: Persona, destinos: Destino[], anterior?: Guia | null): Guia | null {
    const map = Number(user.map ?? 0);
    if (!user.pos || !destinos.length || map >= PRIMERA_COPIA) return null;
    const aca = { map, x: Number(user.pos.x), y: Number(user.pos.y) };
    for (const capa of user.navegando ? (["enBarco"] as const) : (["aPie", "enBarco"] as const)) {
        const inicio = nodoEn(aca, capa);
        if (inicio === null) continue;
        const llegadas = rutasDesde(inicio, capa, Number(user.level ?? 1));
        let mejor: { destino: Destino; mapas: number; salidas: Pos[]; pasos: number } | null = null;
        for (const destino of destinos) {
            const nodo = nodoEn(destino, capa);
            const llegada = nodo === null ? undefined : llegadas.get(nodo);
            if (!llegada) continue;
            const distancia = llegada.mapas ? 0 : pasos(aca, destino) - (destino.npc && destino.npc === anterior?.npc ? 5 : 0);
            if (!mejor || llegada.mapas < mejor.mapas || (llegada.mapas === mejor.mapas && distancia < mejor.pasos)) mejor = { destino, ...llegada, pasos: distancia };
        }
        if (!mejor) continue;
        const { destino, mapas, salidas } = mejor;
        const punto = mapas ? salidas.reduce((a, b) => (pasos(aca, b) < pasos(aca, a) ? b : a)) : destino;
        return {
            mapas,
            ...(capa === "enBarco" && !user.navegando ? { barco: true as const } : {}),
            lugar: nombreDelMapa(destino.map),
            map: destino.map,
            desde: map,
            x: punto.x,
            y: punto.y,
            ...(mapas === 0 && destino.npc ? { npc: destino.npc } : {}),
            que: destino.que,
            ...(destino.nota ? { nota: destino.nota } : {}),
        };
    }
    const [destino] = destinos;
    return { mapas: null, lugar: nombreDelMapa(destino.map), map: destino.map, desde: map, x: destino.x, y: destino.y, que: destino.que, ...(destino.nota ? { nota: destino.nota } : {}) };
}

// --- Dónde están las criaturas ---

const VIGENCIA_MS = 3_000;
let criaturas: { at: number; porPlantilla: Map<number, Destino[]> } | null = null;

// Las que están vivas en el mundo, por plantilla (sin las invocadas ni las de las copias).
export function criaturasDe(plantillas: number[], now = Date.now()): Destino[] {
    if (!criaturas || now - criaturas.at > VIGENCIA_MS) {
        const porPlantilla = new Map<number, Destino[]>();
        for (const npc of Object.values(vars.npcs ?? {}) as any[]) {
            if (!npc?.pos || npc.summonedByUserId || Number(npc.map) >= PRIMERA_COPIA || (Number(npc.maxHp ?? 0) > 0 && Number(npc.hp ?? 0) <= 0)) continue;
            const plantilla = Number(npc.templateNpcIndex ?? 0);
            const lista = porPlantilla.get(plantilla) ?? porPlantilla.set(plantilla, []).get(plantilla)!;
            lista.push({ map: Number(npc.map), x: Number(npc.pos.x), y: Number(npc.pos.y), npc: String(npc.id), que: String(npc.name ?? "").trim() || String(vars.datNpc?.[plantilla]?.name ?? "") });
        }
        criaturas = { at: now, porPlantilla };
    }
    return plantillas.flatMap((plantilla) => criaturas!.porPlantilla.get(plantilla) ?? ausente(plantilla, now));
}

// No está viva en ningún lado: si es un jefe de los que aparecen cada tantas horas o el que se invoca, dónde va a estar.
function ausente(plantilla: number, now: number): Destino[] {
    const lugar = require("./bossEvents").lugarDe(plantilla, now) ?? require("./summonRoom").lugarDe(plantilla);
    return lugar ? [{ ...lugar, que: String(vars.datNpc?.[plantilla]?.name ?? "") }] : [];
}

// --- Lo que se le manda a cada jugador ---

export type GuiaDeMisiones = { historia: Guia | null; mazmorra: Guia | null; misiones: Record<string, Guia> };
const ultimas = new Map<string, { guia: GuiaDeMisiones; texto: string }>();

// La misma guía si solo se corrió un poco la criatura: el cliente la sigue solo mientras la ve.
const estable = (nueva: Guia, anterior: Guia | undefined | null): Guia =>
    anterior && nueva.npc && nueva.npc === anterior.npc && nueva.map === anterior.map && pasos(nueva, anterior) < 5 ? anterior : nueva;

export function enviarGuia(idUser: EntityId, forzar = false) {
    const id = String(idUser);
    const user = vars.personajes?.[id] as Persona | undefined;
    const client = vars.clients?.[id] as RuntimeClient | undefined;
    if (!user?.pos || !client) return;
    const anterior = ultimas.get(id);
    const guia: GuiaDeMisiones = { historia: null, mazmorra: null, misiones: {} };
    const mazmorra = guiaHacia(user, require("./dungeonEntrances").destinosDe(user));
    if (mazmorra) guia.mazmorra = mazmorra;
    const historia = guiaHacia(user, require("./story").destinosDe(user), anterior?.guia.historia);
    if (historia) guia.historia = estable(historia, anterior?.guia.historia);
    for (const { id: mision, destinos } of require("./quests").questTargets(user) as Array<{ id: number; destinos: Destino[] }>) {
        const antes = anterior?.guia.misiones[mision];
        const camino = guiaHacia(user, destinos, antes);
        if (camino) guia.misiones[mision] = estable(camino, antes);
    }
    const texto = JSON.stringify(guia);
    if (!forzar && texto === (anterior?.texto ?? '{"historia":null,"mazmorra":null,"misiones":{}}')) return;
    ultimas.set(id, { guia, texto });
    getHandleProtocol().missionGuide(guia, client);
}

const CADA_MS = 1_000;
let reloj: ReturnType<typeof setInterval> | null = null;

export function iniciar() {
    if (reloj) return;
    reloj = setInterval(() => {
        for (const id of ultimas.keys()) if (!vars.clients?.[id]) ultimas.delete(id);
        for (const id of Object.keys(vars.clients ?? {})) {
            try {
                enviarGuia(id);
            } catch (error) {
                console.error("[Misiones] No se pudo armar la guía", error);
            }
        }
    }, CADA_MS);
    reloj.unref?.();
}

export function _resetForTests() {
    for (const capa of ["aPie", "enBarco"] as const) {
        zonas[capa].clear();
        tramos[capa].clear();
    }
    rutas.clear();
    ultimas.clear();
    criaturas = null;
}
