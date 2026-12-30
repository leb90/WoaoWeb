// Los jefes de mundo: viven en los dungeons de siempre de Argentum, que son mapas abiertos donde están todos juntos (al revés
// de las mazmorras de la serie, que son una copia para cada uno o cada grupo). Qué dungeon tiene cuál y con qué medidas
// está en jsons/worldBosses.json. Los que aparecen cada tantas horas los maneja bossEvents.ts; los "fijos" son criaturas que
// ya vivían ahí. Al caer uno, todos los que le pegaron de verdad se llevan su premio, una vez por día por jefe.
import type { EntityId, RuntimeCharacter, RuntimeClient } from "./types/runtime";

export {};

const vars = require("./vars");
const datos = require("../jsons/worldBosses.json") as { dungeons: DungeonDelMundo[]; jefes: Record<string, JefeDeMundo> };

export type Medidas = Partial<Record<"maxHp" | "minHit" | "maxHit" | "poderAtaque" | "poderEvasion" | "exp" | "gold", number>>;
export type JefeDeMundo = { npc: number; nombre?: string; nivel: number; mapa: number; cadaHoras?: number; duraMinutos?: number; medidas?: Medidas; aviso?: string; fijo?: true };
export type DungeonDelMundo = { id: string; nombre: string; mapas: number[]; viaje?: string; jefes: string[] };

export const ETIQUETA = "Jefe de mundo";
// Cuánto del daño hay que haber hecho para llevarse el premio, y desde cuántos niveles menos que el suyo.
const PARTE_MINIMA = 0.02;
const NIVELES_MENOS = 12;
const ORO_POR_NIVEL = 60;

const getProgressStore = () => require("./woaoProgress") as typeof import("./woaoProgress");
const getHandleProtocol = () => require("./handleProtocol");

export const jefes = (): Record<string, JefeDeMundo> => datos.jefes;
export const dungeonDe = (map: number): DungeonDelMundo | undefined => datos.dungeons.find((dungeon) => dungeon.mapas.includes(map));
export const nombreDe = (clave: string): string => datos.jefes[clave]?.nombre ?? String(vars.datNpc?.[datos.jefes[clave]?.npc]?.name ?? clave).trim();

// Los que aparecen cada tantas horas y no estaban de antes en bossEvents.ts.
export function eventos() {
    return Object.entries(datos.jefes)
        .filter(([, jefe]) => jefe.cadaHoras)
        .map(([clave, jefe]) => ({
            key: clave,
            label: nombreDe(clave),
            npcIndex: jefe.npc,
            // El nombre de la plantilla es otro ("BURSOL "EL CANIVAL""): vale el número.
            expectedTemplateNames: [] as string[],
            intervalMs: jefe.cadaHoras! * 3_600_000,
            despawnMs: Number(jefe.duraMinutos ?? 0) * 60_000 || undefined,
            defaultSpawn: { map: jefe.mapa, x: 0, y: 0 },
            spawnMessage: `${jefe.aviso ?? `${nombreDe(clave)} apareció.`} Jefe de mundo, nivel ${jefe.nivel}.`,
            despawnMessage: `${nombreDe(clave)} se fue.`,
            displayName: nombreDe(clave),
        }));
}

function claveDe(npc: any): string | null {
    if (!npc) return null;
    if (npc.bossEventKey && datos.jefes[npc.bossEventKey]) return String(npc.bossEventKey);
    if (npc.summonedByUserId) return null;
    const map = Number(npc.spawnMapNum ?? npc.map);
    return Object.keys(datos.jefes).find((clave) => datos.jefes[clave].fijo && datos.jefes[clave].npc === Number(npc.templateNpcIndex) && datos.jefes[clave].mapa === map) ?? null;
}

// Se lo reconoce de lejos: su nombre y "Jefe de mundo" siempre a la vista.
export function marcar(npc: any): void {
    const clave = claveDe(npc);
    if (!clave) return;
    npc.jefeDeMundo = clave;
    npc.nameCharacter = nombreDe(clave);
    npc.etiqueta = `${nombreDe(clave)}\n${ETIQUETA}`;
    const medidas = datos.jefes[clave].medidas;
    if (!medidas) return;
    Object.assign(npc, medidas);
    npc.hp = npc.maxHp;
}

// Muchos de estos mapas se llaman "Bosque" o "Dungeon" en los datos originales.
export function nombrarMapas(): void {
    for (const dungeon of datos.dungeons) for (const map of dungeon.mapas) if (vars.mapData?.[map]) vars.mapData[map].name = dungeon.nombre;
}

// --- Quiénes le pegaron ---

const danos = new WeakMap<object, Map<string, number>>();

export function anotar(npc: any, idUser: EntityId, dano: number): void {
    if (!npc?.jefeDeMundo || !(dano > 0)) return;
    const id = String((vars.personajes?.[idUser] as { _id?: unknown } | undefined)?._id ?? "");
    if (!id) return;
    const lista = danos.get(npc) ?? danos.set(npc, new Map()).get(npc)!;
    lista.set(id, (lista.get(id) ?? 0) + dano);
}

const tieneNivel = (nivel: number, jefe: JefeDeMundo) => nivel >= jefe.nivel - NIVELES_MENOS;

export function onNpcDied(npc: any): void {
    const clave = npc?.jefeDeMundo as string | undefined;
    const jefe = clave ? datos.jefes[clave] : undefined;
    const lista = npc ? danos.get(npc) : undefined;
    if (!clave || !jefe) return;
    danos.delete(npc);
    const vida = Math.max(1, Number(npc.maxHp ?? 1));
    const hoy = new Date().toISOString().slice(0, 10);
    const nombres: string[] = [];
    for (const user of Object.values(vars.personajes ?? {}) as Array<(RuntimeCharacter & { _id?: unknown; gold?: number }) | undefined>) {
        const id = String(user?._id ?? "");
        const dano = lista?.get(id) ?? 0;
        if (!user || !id || dano < vida * PARTE_MINIMA) continue;
        nombres.push(String(user.nameCharacter));
        const client = vars.clients?.[user.id] as RuntimeClient | undefined;
        const decir = (texto: string) => client && getHandleProtocol().console(texto, "#FFD24A", 1, 0, client);
        if (!tieneNivel(Number(user.level ?? 1), jefe)) {
            decir(`Ayudaste a vencer a ${nombreDe(clave)}, pero su premio es desde nivel ${jefe.nivel - NIVELES_MENOS}.`);
            continue;
        }
        const progreso = getProgressStore().getProgress({ _id: id }) as { jefesDeMundo?: Record<string, string> };
        if (progreso.jefesDeMundo?.[clave] === hoy) {
            decir(`Ayudaste a vencer a ${nombreDe(clave)}. Su premio de hoy ya te lo habías llevado.`);
            continue;
        }
        progreso.jefesDeMundo = { ...(progreso.jefesDeMundo ?? {}), [clave]: hoy };
        getProgressStore().saveProgress({ _id: id });
        decir(`¡Venciste a ${nombreDe(clave)}, jefe de mundo!`);
        require("./dungeons").darPremio(user, jefe.nivel * ORO_POR_NIVEL, true);
    }
    if (nombres.length) getHandleProtocol().consoleToAll(`${nombreDe(clave)} cayó. Lo vencieron ${enumerar(nombres)}.`, "#E69500", 1, 0);
    require("./bossEvents").avisarATodos();
}

function enumerar(nombres: string[]): string {
    const vistos = nombres.slice(0, 5);
    const resto = nombres.length - vistos.length;
    if (resto) return `${vistos.join(", ")} y ${resto} más`;
    return vistos.length > 1 ? `${vistos.slice(0, -1).join(", ")} y ${vistos[vistos.length - 1]}` : vistos[0];
}

// --- Lo que ve el jugador ---

// Para el menú: cada dungeon viejo con sus jefes, y si están vivos o cuándo vuelven.
export function paraCliente(estadoDe: (clave: string) => { vivo: boolean; vuelve: number | null } | null) {
    const fijos = new Map<string, boolean>();
    for (const npc of Object.values(vars.npcs ?? {}) as any[]) if (npc?.jefeDeMundo && Number(npc.hp ?? 0) > 0) fijos.set(npc.jefeDeMundo, true);
    return datos.dungeons.map(({ id, nombre, viaje, jefes: claves }) => ({
        id,
        nombre,
        viaje: viaje ?? null,
        jefes: claves.map((clave) => {
            const evento = datos.jefes[clave].fijo ? null : estadoDe(clave);
            return { clave, nombre: nombreDe(clave), nivel: datos.jefes[clave].nivel, mapa: datos.jefes[clave].mapa, vivo: evento ? evento.vivo : fijos.has(clave), vuelve: evento?.vuelve ?? null };
        }),
    }));
}

const ultimoDungeon = new Map<string, string>();

// Entró a uno de los dungeons viejos: qué jefe hay y si está.
export function alCambiarDeMapa(user: RuntimeCharacter): void {
    const id = String(user.id);
    const dungeon = dungeonDe(Number(user.map));
    if (!dungeon) return void ultimoDungeon.delete(id);
    if (ultimoDungeon.get(id) === dungeon.id) return;
    ultimoDungeon.set(id, dungeon.id);
    const client = vars.clients?.[user.id] as RuntimeClient | undefined;
    if (!client) return;
    const estados = require("./bossEvents").dungeonsDelMundo() as ReturnType<typeof paraCliente>;
    const lista = estados.find((entry) => entry.id === dungeon.id)?.jefes ?? [];
    const texto = lista.map((jefe) => `${jefe.nombre} (nivel ${jefe.nivel}, ${jefe.vivo ? "está acá" : jefe.vuelve ? `vuelve en ${falta(jefe.vuelve - Date.now())}` : "vuelve en un rato"})`).join("; ");
    getHandleProtocol().console(`${dungeon.nombre}: territorio de ${lista.length > 1 ? "jefes" : "jefe"} de mundo. ${texto}. Acá están todos juntos: conviene venir en grupo.`, "#E69500", 1, 0, client);
}

function falta(ms: number): string {
    const minutos = Math.max(1, Math.ceil(ms / 60_000));
    return minutos >= 60 ? `${Math.floor(minutos / 60)} h${minutos % 60 ? ` ${minutos % 60} min` : ""}` : `${minutos} min`;
}

module.exports = { ETIQUETA, jefes, eventos, dungeonDe, nombreDe, marcar, nombrarMapas, anotar, onNpcDied, paraCliente, alCambiarDeMapa };
