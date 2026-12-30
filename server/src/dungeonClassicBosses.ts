// Los jefes de las primeras mazmorras que se pelean igual que en el original (docs/mazmorras/00-PATRON_LINKS_AWAKENING.md),
// escritos como guiones sobre el motor de storyArena.ts. En la plantilla se marcan con `historiaJefe`; los pone el plano
// (storyBosses.register).
//
// - La Tortuga Espinosa (Gruta del Abisal y Montaña de Ceniza) da vueltas alrededor de la sala sin parar y ocupa todo el
//   pasillo: se la salta. Solo le entra por atrás; con cada golpe gira en el lugar y sale para el otro lado.
// - El Abisal se pelea nadando. Sube y baja de costado y embiste contra la pared: caen piedras del techo. Lo único que le
//   duele es el farol que le cuelga adelante; el resto del cuerpo lastima al que lo toca.
// - El Ojo Vigía cuelga del techo y gotea mocos hasta que una Carrera contra la pared lo hace caer. En el piso cada golpe
//   lo estira; bien estirado, la Carrera por el medio lo parte en dos ojos que saltan y caen encima.
import type { Arena, Guion, Jugador, Pelea, Pos } from "./storyArena";
import {
    avisar,
    avisoTexto,
    azar,
    cambiarCuerpo,
    cercano,
    cortar,
    elegir,
    fraccion,
    jugadores,
    lanzar,
    libre,
    libreCerca,
    ligar,
    limpiarPiso,
    mirar,
    mover,
    npcDe,
    papelDe,
    paquete,
    paso,
    pegar,
    poner,
    quitar,
    sonido,
    temblor,
    tirar,
    vidaNueva,
} from "./storyArena";
import { saltar, volverACasa } from "./dungeonAshBosses";

export {};

const vars = require("./vars");

const getDungeons = () => require("./dungeons");
const getMotion = () => require("./dungeonMotion");
const getGame = () => require("./game");

const SONIDO = { romper: 224, explosion: 226, bloqueo: 230 } as const;
const CUERPO = {
    tortuga: 836,
    rueda: 837,
    abisal: 827,
    abisalAviso: 828,
    abisalEmbiste: 829,
    ojoColgado: 669,
    ojoCae: 671,
    ojoPiso: [821, 822, 823, 824, 825],
} as const;
const NPC = { ojo: 9732, ojito: 9733, moco: 9765 } as const;

const sumar = (p: Pos, dir: Pos, n = 1): Pos => ({ x: p.x + dir.x * n, y: p.y + dir.y * n });
const celda = (a: Arena, p: Pos) => vars.mapData[a.mapId]?.[p.y]?.[p.x] as { id?: number | string } | undefined;

// --- Las baldosas que tapa un cuerpo grande ---

// Además de la suya, una criatura grande ocupa las de al lado: no se pasa por ahí y se le puede pegar desde ahí.
function ocupar(a: Arena, npc: any, tiles: Pos[]) {
    const nuevas = tiles.filter((p) => {
        const lugar = celda(a, p);
        if (!lugar || vars.mapa[a.mapId]?.[p.y]?.[p.x]?.blocked || (lugar.id && String(lugar.id) !== String(npc.id))) return false;
        lugar.id = npc.id;
        return true;
    });
    for (const vieja of (a.datos.ocupa ?? []) as Pos[]) {
        if (nuevas.some((p) => p.x === vieja.x && p.y === vieja.y) || (vieja.x === npc.pos.x && vieja.y === npc.pos.y)) continue;
        const lugar = celda(a, vieja);
        if (lugar && String(lugar.id) === String(npc.id)) lugar.id = 0;
    }
    a.datos.ocupa = nuevas;
    a.datos.ocupaId = npc.id;
}

function desocupar(a: Arena) {
    for (const p of (a.datos.ocupa ?? []) as Pos[]) {
        const lugar = celda(a, p);
        if (lugar && String(lugar.id) === String(a.datos.ocupaId)) lugar.id = 0;
    }
    a.datos.ocupa = [];
}

// --- La Tortuga Espinosa ---

const TORTUGA = { pasoMs: 170, esquinaMs: 340, giroMs: 1_450, dano: 0.14 } as const;
const REBOTA = "El caparazón rebota todo: pegale por atrás.";

// La vuelta que da: el medio del pasillo, en orden. Los umbrales de las puertas son de la sala pero no del pasillo.
export function pistaDe(a: Pick<Arena, "mapId" | "sala" | "caja">): Pos[] {
    const deLaSala = (x: number, y: number) => getDungeons().roomAt(a.mapId, x, y) === a.sala;
    const columna = (x: number) => Array.from({ length: a.caja.y2 - a.caja.y1 + 1 }, (_, i) => deLaSala(x, a.caja.y1 + i)).filter(Boolean).length > 3;
    const fila = (y: number) => Array.from({ length: a.caja.x2 - a.caja.x1 + 1 }, (_, i) => deLaSala(a.caja.x1 + i, y)).filter(Boolean).length > 3;
    let { x1, y1, x2, y2 } = a.caja;
    while (x1 < x2 && !columna(x1)) x1++;
    while (x2 > x1 && !columna(x2)) x2--;
    while (y1 < y2 && !fila(y1)) y1++;
    while (y2 > y1 && !fila(y2)) y2--;
    x1++;
    y1++;
    x2--;
    y2--;
    const pista: Pos[] = [];
    for (let x = x1; x < x2; x++) pista.push({ x, y: y1 });
    for (let y = y1; y < y2; y++) pista.push({ x: x2, y });
    for (let x = x2; x > x1; x--) pista.push({ x, y: y2 });
    for (let y = y2; y > y1; y--) pista.push({ x: x1, y });
    return pista;
}

// Qué tan adelante (o atrás, en negativo) y qué tan al costado está alguien, según hacia dónde va la Tortuga.
export function lugarRespecto(desde: Pos, dir: Pos, quien: Pos): { adelante: number; costado: number } {
    const dx = quien.x - desde.x;
    const dy = quien.y - desde.y;
    return { adelante: dx * dir.x + dy * dir.y, costado: Math.abs(dx * dir.y) + Math.abs(dy * dir.x) };
}

// Es tan ancha como el pasillo: se lleva por delante a los que tiene enfrente y a los costados. Atrás no.
function atropellar(a: Arena, npc: any, dir: Pos) {
    for (const user of jugadores(a)) {
        const { adelante, costado } = lugarRespecto(npc.pos, dir, user.pos);
        if (costado > 1 || adelante < 0 || adelante > 1) continue;
        pegar(user, { dano: TORTUGA.dano, texto: "La Tortuga te pasó por encima.", salta: true, empuja: 2, hacia: dir }, npc.pos);
    }
}

function* guionTortuga(a: Arena): Guion {
    const npc = npcDe(a, "jefe");
    const pista = pistaDe(a);
    const n = pista.length;
    let i = pista.reduce((mejor, p, k) => (Math.hypot(p.x - npc.pos.x, p.y - npc.pos.y) < Math.hypot(pista[mejor].x - npc.pos.x, pista[mejor].y - npc.pos.y) ? k : mejor), 0);
    let sentido = Math.random() < 0.5 ? 1 : -1;
    // Después de un golpe, a veces en la primera esquina se arrepiente y vuelve sobre sus pasos.
    let vuelve = false;
    a.vida.protegida = null;
    a.datos.girando = false;
    a.datos.golpeada = false;
    a.datos.dir = { x: 0, y: 1 };
    cambiarCuerpo(a, npc, CUERPO.tortuga);
    yield 900;
    while (npc.pos.x !== pista[i].x || npc.pos.y !== pista[i].y) {
        const dir = npc.pos.x !== pista[i].x ? { x: Math.sign(pista[i].x - npc.pos.x), y: 0 } : { x: 0, y: Math.sign(pista[i].y - npc.pos.y) };
        a.datos.dir = dir;
        atropellar(a, npc, dir);
        mover(a, npc, sumar(npc.pos, dir));
        yield 140;
    }
    avisoTexto(a, "Da vueltas sin parar y ocupa todo el pasillo. Saltala, y pegale por atrás.");
    for (;;) {
        const sigue = pista[(i + sentido + n) % n];
        const dir = { x: sigue.x - npc.pos.x, y: sigue.y - npc.pos.y };
        const anterior = a.datos.dir as Pos;
        if (dir.x !== anterior.x || dir.y !== anterior.y) {
            // Derrapa en la esquina.
            if (vuelve) {
                vuelve = false;
                sentido = -sentido;
                yield TORTUGA.esquinaMs * 2;
                continue;
            }
            a.datos.dir = dir;
            mirar(a, npc, sigue);
            const fin = Date.now() + TORTUGA.esquinaMs;
            yield () => a.datos.golpeada || Date.now() >= fin;
        }
        if (!a.datos.golpeada) {
            atropellar(a, npc, dir);
            const cola = { ...npc.pos };
            mover(a, npc, sigue);
            // La cola: la baldosa que acaba de dejar también es ella.
            ocupar(a, npc, [cola]);
            i = (i + sentido + n) % n;
            const fin = Date.now() + TORTUGA.pasoMs;
            yield () => a.datos.golpeada || Date.now() >= fin;
        }
        if (!a.datos.golpeada) continue;
        // El golpe la hace girar como un trompo; después sale para el otro lado.
        a.datos.golpeada = false;
        a.datos.girando = true;
        cambiarCuerpo(a, npc, CUERPO.rueda);
        sonido(a, npc.pos, SONIDO.romper);
        yield TORTUGA.giroMs;
        a.datos.girando = false;
        a.datos.golpeada = false;
        sentido = -sentido;
        vuelve = Math.random() < 0.5;
        const otro = pista[(i + sentido + n) % n];
        a.datos.dir = { x: otro.x - npc.pos.x, y: otro.y - npc.pos.y };
        cambiarCuerpo(a, npc, CUERPO.tortuga);
        mirar(a, npc, otro);
    }
}

const tortuga: Pelea & { etapas?: number[] } = {
    nombre: "Tortuga Espinosa",
    golpes: 8,
    armar: (a) => {
        volverACasa(a);
        const npc = npcDe(a, "jefe");
        if (npc) cambiarCuerpo(a, npc, CUERPO.tortuga);
    },
    guion: guionTortuga,
    limpiar: desocupar,
    alMorir: desocupar,
    alLastimar: (a) => {
        a.datos.golpeada = true;
    },
    protegido: (a, npc, fuente, quien) => {
        if (a.datos.girando) return "Gira como un trompo: esperá a que arranque.";
        if (quien && fuente !== "bomba") {
            const { adelante, costado } = lugarRespecto(npc.pos, a.datos.dir as Pos, quien.pos);
            if (adelante < 0 && costado <= 2) return null;
        }
        const now = Date.now();
        if (now >= Number(a.datos.rebotaEn ?? 0)) {
            a.datos.rebotaEn = now + 300;
            sonido(a, npc.pos, SONIDO.bloqueo);
        }
        return REBOTA;
    },
};

// --- El Abisal ---

const ABISAL = { subeMs: 240, embisteMs: 85, vuelveMs: 230, avisoMs: 750, piedraMs: 230 } as const;

// Lo que tapa el dibujo, desde el farol: cuatro baldosas para atrás y tres para abajo.
export const tocaAlAbisal = (farol: Pos, p: Pos): boolean => {
    const dx = p.x - farol.x;
    const dy = p.y - farol.y;
    return dx >= 0 && dx <= 4 && dy >= 0 && dy <= 3 && !(dx === 0 && dy === 0);
};

function pileta(a: Arena): { x1: number; y1: number; x2: number; y2: number } {
    if (a.datos.pileta) return a.datos.pileta;
    const borde = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
    for (let y = a.caja.y1; y <= a.caja.y2; y++) {
        for (let x = a.caja.x1; x <= a.caja.x2; x++) {
            if (getDungeons().roomAt(a.mapId, x, y) !== a.sala || !getGame().hayAgua(a.mapId, { x, y })) continue;
            borde.x1 = Math.min(borde.x1, x);
            borde.y1 = Math.min(borde.y1, y);
            borde.x2 = Math.max(borde.x2, x);
            borde.y2 = Math.max(borde.y2, y);
        }
    }
    a.datos.pileta = Number.isFinite(borde.x1) ? borde : a.caja;
    return a.datos.pileta;
}

// Al que queda en el lugar del farol lo corre para adelante, así la luz siempre queda sola y se le puede pegar.
function nadar(a: Arena, npc: any, hasta: Pos) {
    for (const user of jugadores(a)) {
        if (user.pos.x !== hasta.x || user.pos.y !== hasta.y) continue;
        pegar(user, { dano: 0.1, texto: "Te llevó por delante El Abisal.", empuja: 1, hacia: a.datos.embiste ? { x: 0, y: -1 } : { x: -1, y: 0 } }, npc.pos);
    }
    mover(a, npc, hasta);
}

function* cuerpoQueLastima(a: Arena, npc: any): Guion {
    for (;;) {
        for (const user of jugadores(a)) {
            if (!tocaAlAbisal(npc.pos, user.pos)) continue;
            const dx = user.pos.x - npc.pos.x;
            const dy = user.pos.y - npc.pos.y;
            const hacia = !a.datos.embiste && dx <= 1 ? { x: -1, y: 0 } : { x: 0, y: dy <= 1 ? -1 : 1 };
            pegar(user, { dano: a.datos.embiste ? 0.16 : 0.1, texto: a.datos.embiste ? "El Abisal te embistió." : "Tocaste al Abisal: solo el farol es blando.", empuja: 2, hacia }, npc.pos);
        }
        yield 90;
    }
}

function* burbujas(a: Arena, npc: any): Guion {
    for (;;) {
        yield 2_100;
        paquete(a, "burbujas", { x: npc.pos.x, y: npc.pos.y + 2 });
    }
}

// Con poca vida, cardúmenes que cruzan de lado a lado.
function* pececitos(a: Arena): Guion {
    const { x1, y1, x2, y2 } = pileta(a);
    for (;;) {
        yield 4_200;
        if (fraccion(a) >= 0.6) continue;
        const izquierda = Math.random() < 0.5;
        const y = Math.round(azar(y1 + 1, y2 - 1));
        const dir = { x: izquierda ? 1 : -1, y: 0 };
        tirar(a, { x: izquierda ? x1 - 1 : x2 + 1, y }, { x: izquierda ? x2 : x1, y }, { msPorBaldosa: 190, alcance: x2 - x1 + 2, estilo: "pez", golpe: { dano: 0.07, texto: "Te mordió un pez.", frena: dir } });
    }
}

// La embestida sacude la guarida y se cae el techo: una columna que avanza y otra cerca de alguien.
function* techo(a: Arena): Guion {
    const { x1, y1, x2, y2 } = pileta(a);
    let x = Math.round(azar(x1, x1 + 4));
    for (let i = 0; i < 8; i++) {
        const alguien = elegir(jugadores(a));
        const columnas = new Set([x, alguien ? Math.round(alguien.pos.x + azar(-1.4, 1.4)) : x]);
        for (const columna of columnas) {
            if (columna < x1 || columna > x2) continue;
            avisar(a, { tipo: "rect", x1: columna, y1, x2: columna, y2: y1 + 1 }, 380, { dano: 0, texto: "", estilo: "piedra" });
            lanzar(a, `piedra:${columna}`, piedra(a, columna, y1, y2));
        }
        x += 2 + Math.floor(azar(0, 3));
        if (x > x2) x = x1 + (x - x2);
        yield 530;
    }
}

function* piedra(a: Arena, x: number, y1: number, y2: number): Guion {
    yield 380;
    tirar(a, { x, y: y1 - 1 }, { x, y: y2 }, { msPorBaldosa: ABISAL.piedraMs, alcance: y2 - y1 + 1.4, estilo: "roca", golpe: { dano: 0.1, texto: "Te cayó una piedra encima." } });
}

function* guionAbisal(a: Arena): Guion {
    const npc = npcDe(a, "jefe");
    const { x1, y1, x2, y2 } = pileta(a);
    a.vida.protegida = null;
    a.datos.embiste = false;
    cambiarCuerpo(a, npc, CUERPO.abisal);
    yield 900;
    avisoTexto(a, "El Abisal. Todo él es dientes y escamas, menos el farol: nadá hasta ahí y pegale.");
    lanzar(a, "cuerpo", cuerpoQueLastima(a, npc));
    lanzar(a, "burbujas", burbujas(a, npc));
    lanzar(a, "pececitos", pececitos(a));
    let dir = Math.random() < 0.5 ? 1 : -1;
    for (;;) {
        // Sube y baja, mirando para la izquierda.
        const hasta = Date.now() + azar(2_000, 4_500);
        while (Date.now() < hasta) {
            const y = npc.pos.y + dir;
            if (y < y1 + 1 || y > y2 - 4) dir = -dir;
            else nadar(a, npc, { x: npc.pos.x, y });
            if (Math.random() < 0.1) dir = -dir;
            yield ABISAL.subeMs;
        }
        // Se sacude, y se tira de cabeza contra la otra pared.
        cambiarCuerpo(a, npc, CUERPO.abisalAviso);
        sonido(a, npc.pos, SONIDO.bloqueo);
        yield ABISAL.avisoMs;
        cambiarCuerpo(a, npc, CUERPO.abisalEmbiste);
        a.datos.embiste = true;
        while (npc.pos.x > x1) {
            nadar(a, npc, { x: npc.pos.x - 1, y: npc.pos.y });
            yield ABISAL.embisteMs;
        }
        a.datos.embiste = false;
        temblor(a, 900, 8);
        sonido(a, npc.pos, SONIDO.explosion);
        lanzar(a, "techo", techo(a));
        yield 420;
        cambiarCuerpo(a, npc, CUERPO.abisal);
        // Vuelve despacio, de espaldas.
        const vuelta = Math.round(azar(x2 - 8, x2 - 4));
        while (npc.pos.x < vuelta) {
            nadar(a, npc, { x: npc.pos.x + 1, y: npc.pos.y });
            yield ABISAL.vuelveMs;
        }
    }
}

const abisal: Pelea & { etapas?: number[] } = {
    nombre: "El Abisal",
    etapas: [0.6],
    golpes: 14,
    armar: (a) => {
        volverACasa(a);
        const npc = npcDe(a, "jefe");
        if (npc) cambiarCuerpo(a, npc, CUERPO.abisal);
    },
    guion: guionAbisal,
    // Se retuerce, y al que lo tenía encima lo tira para atrás.
    alLastimar: (a, npc) => {
        if (!a.datos.embiste) getDungeons().posePacket(npc, "abisalDuele", 220);
        const cerca = jugadores(a).find((user) => Math.abs(user.pos.x - npc.pos.x) + Math.abs(user.pos.y - npc.pos.y) === 1);
        if (cerca) getMotion().push(cerca, { x: cerca.pos.x - npc.pos.x, y: cerca.pos.y - npc.pos.y }, 1);
    },
};

// --- El Ojo Vigía ---

const OJO = { alto: 84, caeMs: 420, mareoMs: 900, golpesPorOjito: 5, pasoMs: 950, quietoMs: 1_700 } as const;
// Hasta dónde llega a cada costado según cuánto está estirado, en baldosas.
const ANCHO = [1, 1, 2, 2, 3] as const;
const OCHO: Pos[] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([x, y]) => ({ x, y }));

const costados = (npc: any, ancho: number): Pos[] => Array.from({ length: ancho * 2 + 1 }, (_, i) => ({ x: npc.pos.x - ancho + i, y: npc.pos.y })).filter((p) => p.x !== npc.pos.x);

// El temblor marea a todos los que están parados; el que salta justo, no lo siente.
function aturdir(a: Arena, ms: number) {
    const now = Date.now();
    for (const user of jugadores(a) as Array<Jugador & { firmeHasta?: number }>) {
        if (getMotion().isAirborne(user) || now < Number(user.firmeHasta ?? 0)) continue;
        user.firmeHasta = now + ms + 1_800;
        getMotion().daze(user, ms);
    }
}

const colgar = (a: Arena, npc: any) => paquete(a, "vuela", { id: Number(npc.id), alto: OJO.alto, ya: true });

const mocosDe = (a: Arena) => [...a.npcs.keys()].filter((papel) => papel.startsWith("moco"));

function* goteo(a: Arena): Guion {
    let n = 0;
    for (;;) {
        yield 1_300;
        const alguien = elegir(jugadores(a));
        if (!alguien || mocosDe(a).length >= 2) continue;
        const en = libreCerca(a, { x: alguien.pos.x + azar(-3, 3), y: alguien.pos.y + azar(-3, 3) });
        avisar(a, { tipo: "circulo", x: en.x, y: en.y, r: 0.5 }, 620, { dano: 0.06, texto: "Te cayó un moco encima.", salta: true });
        yield 640;
        const papel = `moco${n++}`;
        const moco = poner(a, papel, NPC.moco, libreCerca(a, en), { exp: 0, gold: 0 });
        if (!moco) continue;
        moco.customMotion = false;
        getDungeons().posePacket(moco, "mocoAparece", 400);
    }
}

function estirar(a: Arena, npc: any, nivel: number) {
    a.datos.nivel = nivel;
    a.datos.golpesNivel = 0;
    a.datos.aflojaEn = Date.now() + (nivel >= 4 ? 4_200 : 3_200);
    cambiarCuerpo(a, npc, CUERPO.ojoPiso[nivel]);
    ocupar(a, npc, costados(npc, ANCHO[nivel]));
}

function* guionOjo(a: Arena): Guion {
    const npc = npcDe(a, "jefe");
    a.datos.estado = "colgado";
    a.vida.protegida = "Cuelga del techo: así no llegás.";
    cambiarCuerpo(a, npc, CUERPO.ojoColgado);
    // Mientras cuelga se puede pasar por abajo.
    const lugar = celda(a, npc.pos);
    if (lugar && String(lugar.id) === String(npc.id)) lugar.id = 0;
    colgar(a, npc);
    yield 900;
    avisoTexto(a, "Un ojo enorme cuelga del techo. Si la sala temblara, se vendría abajo.");
    lanzar(a, "mocos", goteo(a));
    while (!a.datos.sacudido) {
        // Se repite: el que entra tarde también lo ve colgado.
        colgar(a, npc);
        const fin = Date.now() + 1_400;
        yield () => a.datos.sacudido || Date.now() >= fin;
    }
    cortar(a, "mocos");
    temblor(a, 350, 6);
    yield 160;
    a.datos.estado = "cae";
    a.vida.protegida = "Todavía está cayendo.";
    cambiarCuerpo(a, npc, CUERPO.ojoCae);
    paquete(a, "cae", { id: Number(npc.id), ms: OJO.caeMs, alto: OJO.alto });
    yield OJO.caeMs;
    for (const user of jugadores(a)) {
        const dx = user.pos.x - npc.pos.x;
        if (user.pos.y !== npc.pos.y || Math.abs(dx) > 1) continue;
        pegar(user, { dano: 0.12, texto: "El Ojo Vigía te cayó encima.", empuja: 2, hacia: dx ? { x: Math.sign(dx), y: 0 } : { x: 0, y: 1 } }, npc.pos);
    }
    temblor(a, 800, 9);
    sonido(a, npc.pos, SONIDO.explosion);
    aturdir(a, OJO.mareoMs);
    yield 450;
    if (lugar && !lugar.id) lugar.id = npc.id;
    a.vida.protegida = null;
    a.datos.estado = "piso";
    estirar(a, npc, 0);
    avisoTexto(a, "¡Cayó! Los golpes no lo lastiman: lo estiran.");
    let pasoEn = Date.now() + 600;
    for (;;) {
        yield 110;
        // Lo parten desde afuera de este guion (onDashThrough).
        if (a.datos.estado !== "piso") return;
        const now = Date.now();
        // Si lo dejan tranquilo se vuelve a juntar, de a poco.
        if (a.datos.nivel > 0 && now >= a.datos.aflojaEn) {
            estirar(a, npc, a.datos.nivel - 1);
            a.datos.aflojaEn = now + 1_600;
        }
        // Cada golpe y cada empujón lo dejan quieto un rato: ahí se le pega.
        if (now < pasoEn || now < Number(a.datos.quietoHasta ?? 0) || a.datos.nivel >= 3) continue;
        pasoEn = now + OJO.pasoMs;
        const alguien = cercano(a, npc.pos);
        if (!alguien) continue;
        arrastrarse(a, npc, alguien.pos);
    }
}

// Se arrastra despacio hacia el más cercano; al que tiene adelante lo empuja.
function arrastrarse(a: Arena, npc: any, hacia: Pos) {
    const dx = hacia.x - npc.pos.x;
    const dy = hacia.y - npc.pos.y;
    const dir = Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx), y: 0 } : { x: 0, y: Math.sign(dy) };
    const ancho = ANCHO[a.datos.nivel as number];
    const pisa = [npc.pos, ...costados(npc, ancho)].map((p) => sumar(p, dir));
    for (const user of jugadores(a)) {
        if (pisa.some((p) => p.x === user.pos.x && p.y === user.pos.y)) {
            pegar(user, { dano: 0.08, texto: "El Ojo Vigía te empujó.", empuja: 2, hacia: dir }, npc.pos);
            a.datos.quietoHasta = Date.now() + OJO.quietoMs;
        }
    }
    // Si algo le tapa el paso (una pared, alguien arrinconado), se queda.
    if (!pisa.every((p) => libre(a, p.x, p.y, npc.id))) return;
    paso(a, npc, sumar(npc.pos, dir));
    ocupar(a, npc, costados(npc, ancho));
}

// Los dos ojos chicos: cada uno con su vida, y la barra muestra la suma.
function ligarOjito(a: Arena, npc: any, papel: string, max: number, actual: number) {
    const cuantos = getDungeons().groupSizeOf(a.mapId);
    const tope = Math.max(1, Math.ceil(max / (OJO.golpesPorOjito * (cuantos > 1 ? cuantos * 1.3 : 1))));
    let vida = actual;
    a.datos.ojitos[papel] = vida;
    npc.maxHp = max;
    Object.defineProperty(npc, "hp", {
        configurable: true,
        enumerable: true,
        get: () => vida,
        set: (valor: number) => {
            const nuevo = Number(valor);
            if (nuevo >= vida) vida = Math.min(max, nuevo);
            else if (a.corriendo) {
                vida = Math.max(0, Math.round(vida - Math.min(vida - nuevo, tope)));
                a.datos.golpes[papel] = Number(a.datos.golpes[papel] ?? 0) + 1;
                // Golpe por medio, pega el salto grande.
                if (a.datos.golpes[papel] % 2 === 0) a.datos.alto[papel] = true;
            }
            a.datos.ojitos[papel] = vida;
            a.vida.actual = Math.max(1, Object.values(a.datos.ojitos as Record<string, number>).reduce((suma, v) => suma + v, 0));
        },
    });
}

function partir(a: Arena) {
    const npc = npcDe(a, "jefe");
    if (!npc || a.datos.estado !== "piso") return;
    const en = { ...npc.pos };
    a.datos.estado = "partido";
    desocupar(a);
    getDungeons().posePacket(npc, "ojoParte", 0);
    quitar(a, "jefe");
    sonido(a, en, SONIDO.explosion);
    temblor(a, 450, 6);
    avisoTexto(a, "¡Lo partiste al medio! Ahora son dos.");
    a.datos.ojitos = {};
    a.datos.golpes = {};
    a.datos.alto = {};
    const puestos = [-2, 2].map((dx, i) => ({ papel: `ojo${i}`, npc: poner(a, `ojo${i}`, NPC.ojito, libreCerca(a, { x: en.x + dx, y: en.y })) })).filter((puesto) => puesto.npc);
    a.vida.max = Math.max(1, puestos.reduce((suma, puesto) => suma + Number(puesto.npc.maxHp), 0));
    a.vida.actual = a.vida.max;
    a.vida.protegida = null;
    puestos.forEach(({ papel, npc: ojito }, i) => {
        ligarOjito(a, ojito, papel, Number(ojito.maxHp), Number(ojito.maxHp));
        lanzar(a, papel, guionOjito(a, papel, i));
    });
}

function* guionOjito(a: Arena, papel: string, i: number): Guion {
    yield 650 + i * 300;
    for (;;) {
        const npc = npcDe(a, papel);
        if (!npc) return;
        const alguien = cercano(a, npc.pos);
        if (!alguien) {
            yield 300;
            continue;
        }
        if (a.datos.alto[papel]) {
            a.datos.alto[papel] = false;
            yield* saltoAlto(a, npc);
            continue;
        }
        // Salta para cualquier lado; uno de cada cuatro, hacia el jugador.
        const dir = Math.random() < 0.25 ? { x: Math.sign(alguien.pos.x - npc.pos.x), y: Math.sign(alguien.pos.y - npc.pos.y) } : elegir(OCHO);
        let fin: Pos = npc.pos;
        for (let n = 0; n < 3; n++) {
            const sigue = sumar(fin, dir);
            if (!libre(a, sigue.x, sigue.y, npc.id)) break;
            fin = sigue;
        }
        if (fin === npc.pos) {
            yield 110;
            continue;
        }
        getDungeons().posePacket(npc, "ojitoSalta", 430);
        yield* saltar(a, npc, { ...fin }, 430, 24);
        for (const user of jugadores(a)) {
            if (Math.abs(user.pos.x - npc.pos.x) + Math.abs(user.pos.y - npc.pos.y) <= 1) pegar(user, { dano: 0.07, texto: "Te saltó encima un Ojo Menor.", salta: true, empuja: 1 }, npc.pos);
        }
        yield azar(480, 850);
    }
}

// Salta hasta salirse de la pantalla y cae encima de alguien.
function* saltoAlto(a: Arena, npc: any): Guion {
    const id = Number(npc.id);
    npc.oculto = true;
    getDungeons().posePacket(npc, "ojitoSalta", 2_600);
    paquete(a, "vuela", { id, alto: 460 });
    yield 420;
    paquete(a, "oculto", { id, oculto: true, ms: 120 });
    yield 800;
    const alguien = cercano(a, npc.pos);
    const en = alguien ? { ...alguien.pos } : { ...npc.pos };
    avisar(a, { tipo: "circulo", x: en.x, y: en.y, r: 1.2 }, 700, { dano: 0.16, texto: "Te cayó encima un Ojo Menor.", empuja: 2 });
    yield 330;
    mover(a, npc, libreCerca(a, en, npc.id));
    paquete(a, "oculto", { id, oculto: false, ms: 60 });
    paquete(a, "cae", { id, ms: 370, alto: 460 });
    yield 380;
    npc.oculto = false;
    temblor(a, 500, 7);
    sonido(a, npc.pos, SONIDO.explosion);
    aturdir(a, 700);
    yield 700;
}

const ojo: Pelea & { etapas?: number[] } = {
    nombre: "Ojo Vigía",
    armar: (a) => {
        for (const papel of [...a.npcs.keys()]) if (papel !== "jefe") quitar(a, papel);
        if (!npcDe(a, "jefe") && a.datos.casa) {
            const npc = poner(a, "jefe", NPC.ojo, a.datos.casa);
            if (!npc) return;
            vidaNueva(a, Number(npc.maxHp), 0, 10);
            ligar(a, npc);
        }
        volverACasa(a);
        const npc = npcDe(a, "jefe");
        if (!npc) return;
        cambiarCuerpo(a, npc, CUERPO.ojoColgado);
        colgar(a, npc);
    },
    enEspera: (a) => {
        const npc = npcDe(a, "jefe");
        if (npc) colgar(a, npc);
    },
    guion: guionOjo,
    limpiar: desocupar,
    protegido: (a, npc) => {
        if (papelDe(a, npc) !== "jefe" || a.datos.estado !== "piso") return null;
        const now = Date.now();
        // Por cada golpe se puede preguntar más de una vez: cuenta uno solo.
        if (now >= Number(a.datos.marcaEn ?? 0)) {
            a.datos.marcaEn = now + 260;
            sonido(a, npc.pos, SONIDO.romper);
            const nivel = a.datos.nivel as number;
            const cuantos = getDungeons().groupSizeOf(a.mapId);
            a.datos.golpesNivel++;
            a.datos.quietoHasta = now + OJO.quietoMs;
            if (nivel >= 4 || a.datos.golpesNivel >= (cuantos > 1 ? cuantos : 1)) estirar(a, npc, Math.min(4, nivel + 1));
            if (nivel === 3 && a.datos.nivel === 4) avisoTexto(a, "¡Quedó finito en el medio! Pasale por ahí con la Carrera.");
        }
        return a.datos.nivel >= 4 ? "¡No da más! Pasale por el medio con la Carrera." : "Se estira.";
    },
    alChocar: (a) => {
        if (a.datos.estado !== "colgado" || a.datos.sacudido) return;
        a.datos.sacudido = true;
    },
    // De arriba para abajo (o al revés) y por el cuello: a los costados todavía es un ojo entero.
    dejaPasar: (a, npc, en, dir) => papelDe(a, npc) === "jefe" && a.datos.estado === "piso" && a.datos.nivel >= 4 && dir.y !== 0 && Math.abs(en.x - npc.pos.x) <= 1,
    alCruzar: (a) => partir(a),
    alEmbestir: (a, npc) => {
        if (papelDe(a, npc) !== "jefe" || a.datos.estado !== "piso") return null;
        sonido(a, npc.pos, SONIDO.bloqueo);
        return a.datos.nivel >= 4 ? "¡Por el medio! De costado rebotás." : "Rebotaste: todavía está muy entero.";
    },
    alMorir: (a, papel) => {
        if (!papel.startsWith("ojo")) return false;
        delete a.datos.alto?.[papel];
        cortar(a, papel);
        if ([...a.npcs.keys()].some((otro) => otro.startsWith("ojo"))) return false;
        // Cayeron los dos: los mocos se secan con ellos.
        for (const moco of mocosDe(a)) quitar(a, moco);
        limpiarPiso(a);
        return true;
    },
};

export const PELEAS_CLASICAS: Record<string, Pelea & { etapas?: number[] }> = {
    tortuga,
    tortugaAnillo: tortuga,
    abisal,
    ojo,
};
