// Lo que hace que una mazmorra en grupo se gane entre varios:
// - criaturas de élite: en cada sala con varias, una aguanta y pega más;
// - sellos: al llegar a ciertos puntos de la vida, el jefe se cubre con un sello que solo se rompe si le pegan varios
//   jugadores distintos casi a la vez.
// La cantidad de jugadores y las medidas de vida y daño están en dungeonSerie.ts.
import type { EntityId, RuntimeCharacter, RuntimeClient } from "./types/runtime";

export {};

const vars = require("./vars");
const getDungeons = () => require("./dungeons");
const getHandleProtocol = () => require("./handleProtocol");

const COLOR_ELITE = "#b084ee";
const ELITE = { vida: 1.8, dano: 1.25, exp: 2 };

// --- Élites ---

// Las que no se vencen a golpes comunes (se empujan, reviven de a pares, copian el paso) quedan como están.
const ESPECIALES = ["jefe", "minijefe", "retrocede", "orejudo", "fantasma", "pareja", "divide", "orden", "marca", "flota", "historiaJefe", "rodillo", "imitador", "chispa", "cuchilla"];

export function puedeSerElite(npc: any): boolean {
    const plantilla = vars.datNpc?.[Number(npc?.templateNpcIndex ?? 0)] ?? {};
    return Boolean(npc && Number(npc.attackable ?? 1) !== 0 && !npc.customMotion && !npc.dormant && !npc.elite && Number(npc.maxHp ?? 0) > 1 && !ESPECIALES.some((clave) => plantilla[clave]));
}

export function hacerElite(npc: any): void {
    npc.elite = true;
    npc.nameCharacter = `${npc.nameCharacter} de élite`;
    npc.color = COLOR_ELITE;
    // Siempre a la vista, para saber a cuál ir juntos.
    npc.etiqueta = "Élite";
    npc.maxHp = Math.round(Number(npc.maxHp ?? 1) * ELITE.vida);
    npc.hp = npc.maxHp;
    npc.minHit = Math.round(Number(npc.minHit ?? 0) * ELITE.dano);
    npc.maxHit = Math.round(Number(npc.maxHit ?? 0) * ELITE.dano);
    npc.exp = Math.round(Number(npc.exp ?? 0) * ELITE.exp);
    npc.gold = Math.round(Number(npc.gold ?? 0) * ELITE.exp);
}

// Una por sala, la de más vida.
export function elegirElites(porSala: Map<number, any[]>): any[] {
    const elegidas: any[] = [];
    for (const criaturas of porSala.values()) {
        const candidatas = criaturas.filter(puedeSerElite);
        if (criaturas.length < 2 || !candidatas.length) continue;
        elegidas.push(candidatas.reduce((mejor, npc) => (Number(npc.maxHp) > Number(mejor.maxHp) ? npc : mejor)));
    }
    return elegidas;
}

// --- Sellos ---

// Cada cuánto tienen que caer los golpes de los distintos jugadores para contar juntos.
const JUNTOS_MS = 5_000;
// Un sello que nadie puede romper (alguien que se quedó sin maná, uno lejos) afloja con el tiempo, hasta pedir dos.
const AFLOJA_MS = 14_000;
const AVISO_MS = 1_500;

type Sello = { umbrales: number[]; todos: number[]; mapId: number; npcId: () => string | null; activo: { desde: number; golpes: Map<string, number>; avisoEn: number } | null };
const sellos = new WeakMap<object, Sello>();

const UMBRALES_JEFE = [0.75, 0.5, 0.25];
const UMBRALES_MINIJEFE = [0.5];
// El Ojo Vigía se parte en dos a la mitad; los Ojos Menores, las Serpientes Glotonas y el Flautista tienen su propia manera
// de caer en grupo.
const PROPIOS: Record<number, number[]> = { 9732: [0.75], 9733: [], 9785: [], 9833: [], 9906: [] };

const vivosEn = (mapId: number): RuntimeCharacter[] =>
    (Object.values(vars.personajes ?? {}) as Array<(RuntimeCharacter & { dead?: unknown; connected?: boolean }) | undefined>).filter((user): user is RuntimeCharacter => Boolean(user && Number(user.map) === mapId && !user.dead && user.connected !== false));

// Cuántos jugadores distintos hacen falta: hasta tres, nunca más que los que están de pie.
export function pide(vivos: number, desde: number, now: number): number {
    const alivio = Math.floor(Math.max(0, now - desde) / AFLOJA_MS);
    return Math.max(1, Math.min(vivos, Math.max(2, 3 - alivio)));
}

function sellar(dueno: object, mapId: number, umbrales: number[], npcId: () => string | null) {
    if (umbrales.length) sellos.set(dueno, { umbrales: [...umbrales], todos: umbrales, mapId, npcId, activo: null });
    else sellos.delete(dueno);
}

// Le pone los sellos a un jefe o minijefe de una corrida en grupo. La vida pasa por acá para que ningún golpe se los saltee.
export function sellarNpc(npc: any): void {
    const plantilla = vars.datNpc?.[Number(npc?.templateNpcIndex ?? 0)] ?? {};
    if (!npc || (!plantilla.jefe && !plantilla.minijefe) || plantilla.historiaJefe) return;
    const umbrales = PROPIOS[Number(npc.templateNpcIndex)] ?? (plantilla.jefe ? UMBRALES_JEFE : UMBRALES_MINIJEFE);
    if (!umbrales.length) return;
    let vida = Number(npc.hp ?? npc.maxHp ?? 1);
    sellar(npc, Number(npc.map), umbrales, () => String(npc.id));
    Object.defineProperty(npc, "hp", {
        configurable: true,
        enumerable: true,
        get: () => vida,
        set: (valor: number) => {
            vida = limitar(npc, vida, Number(valor), Number(npc.maxHp ?? 1));
        },
    });
}

// Los jefes de la Historia comparten la vida entre varias criaturas (storyArena.ts): el sello va en la pelea.
export function sellarPelea(pelea: { mapId: number; npcs: Map<string, string> }): void {
    if (getDungeons().groupSizeOf(pelea.mapId) > 1) sellar(pelea, pelea.mapId, [0.66, 0.33], () => pelea.npcs.get("jefe") ?? null);
    else sellos.delete(pelea);
}

// Hasta dónde puede bajar la vida con este golpe. Al cruzar un umbral queda ahí y se cierra el sello.
export function limitar(dueno: object, antes: number, nuevo: number, max: number): number {
    const sello = sellos.get(dueno);
    if (!sello) return nuevo;
    if (nuevo >= antes) {
        if (nuevo >= max) {
            sello.umbrales = [...sello.todos];
            if (sello.activo) abrir(sello);
        }
        return nuevo;
    }
    if (sello.activo) return antes;
    // Los que ya pasó con uno solo de pie no vuelven.
    while (sello.umbrales.length && sello.umbrales[0] * max >= antes) sello.umbrales.shift();
    const umbral = sello.umbrales[0];
    if (umbral === undefined || nuevo > umbral * max || vivosEn(sello.mapId).length < 2) return nuevo;
    sello.umbrales.shift();
    const now = Date.now();
    sello.activo = { desde: now, golpes: new Map(), avisoEn: 0 };
    avisar(sello, 0, pide(vivosEn(sello.mapId).length, now, now));
    decir(sello.mapId, "¡Se cubrió con un sello! Péguenle entre varios casi al mismo tiempo para romperlo.");
    return Math.max(1, Math.min(antes, Math.ceil(umbral * max)));
}

// Un golpe contra un jefe sellado. Devuelve por qué no entró, o null si no hay sello o si con este se rompió.
export function golpe(dueno: object, attacker: { id?: EntityId } | undefined | null, now = Date.now()): string | null {
    const sello = sellos.get(dueno);
    if (!sello?.activo) return null;
    const { activo } = sello;
    if (attacker?.id !== undefined) activo.golpes.set(String(attacker.id), now);
    for (const [id, cuando] of activo.golpes) if (now - cuando > JUNTOS_MS) activo.golpes.delete(id);
    const hacenFalta = pide(vivosEn(sello.mapId).length, activo.desde, now);
    if (activo.golpes.size >= hacenFalta) {
        abrir(sello);
        decir(sello.mapId, "¡El sello se rompió!");
        return null;
    }
    avisar(sello, activo.golpes.size, hacenFalta);
    return `El sello aguanta: ${activo.golpes.size} de ${hacenFalta}. Tienen que pegarle casi juntos.`;
}

// Lo que lo lastima por la mecánica de la pelea (devolverle un rayo, hacerlo chocar) también rompe el sello.
export function romper(dueno: object): void {
    const sello = sellos.get(dueno);
    if (sello?.activo) abrir(sello);
}

export const sellado = (dueno: object): boolean => Boolean(sellos.get(dueno)?.activo);

function abrir(sello: Sello) {
    sello.activo = null;
    mandar(sello, { fin: true });
}

function avisar(sello: Sello, van: number, faltan: number) {
    mandar(sello, { van, total: faltan });
}

function mandar(sello: Sello, datos: Record<string, unknown>) {
    const id = sello.npcId();
    if (!id) return;
    const handleProtocol = getHandleProtocol();
    for (const user of vivosEn(sello.mapId)) {
        const client = vars.clients?.[user.id] as RuntimeClient | undefined;
        if (client) handleProtocol.dungeonBoss({ id: Number(id), tipo: "sello", ...datos }, client);
    }
}

const ultimoAviso = new Map<string, number>();
function decir(mapId: number, texto: string) {
    const clave = `${mapId}:${texto}`;
    const now = Date.now();
    if (now - (ultimoAviso.get(clave) ?? 0) < AVISO_MS) return;
    if (ultimoAviso.size > 200) ultimoAviso.clear();
    ultimoAviso.set(clave, now);
    const handleProtocol = getHandleProtocol();
    for (const user of vivosEn(mapId)) {
        const client = vars.clients?.[user.id] as RuntimeClient | undefined;
        if (client) handleProtocol.console(texto, "#FFD24A", 1, 0, client);
    }
}

module.exports = { puedeSerElite, hacerElite, elegirElites, pide, sellarNpc, sellarPelea, limitar, golpe, romper, sellado };
