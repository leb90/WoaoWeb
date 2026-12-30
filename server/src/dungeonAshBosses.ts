// Los jefes de la Montaña de Ceniza (docs/mazmorras/04-ROCA_DE_LA_TORTUGA.md, secciones 5 y 6.1), escritos como guiones
// sobre el motor de storyArena.ts. En la plantilla se marcan con `historiaJefe`; los pone el plano (storyBosses.register).
//
// - La Cabeza de la Tortuga sale de la pared, sigue de costado al que tiene enfrente y estira el cuello para morder.
//   Al que se le pone al costado o detrás, lo cornea.
// - La Tortuga Espinosa da vueltas al anillo de lava; al final de la rodada se estrella y queda patas para arriba.
// - El Gigante Púgil se cubre de frente. Tira cinco golpes cortos y uno especial al azar: una embestida que marea, o un
//   gancho que manda a la entrada de la mazmorra (lo que se le sacó de vida, no lo recupera).
// - La Caldera Viva sale de la laguna por uno de ocho lugares y salta. En llamas no le entra nada: el Polvo de Fuego la
//   apaga en el aire y queda hecha carbón, rebotando. A mitad de vida se le rompe la coraza y ya no se apaga.
import type { Arena, Golpe, Guion, Jugador, Pelea, Pos } from "./storyArena";
import {
    avisar,
    avisoTexto,
    azar,
    cambiarCuerpo,
    caminar,
    centro,
    cercano,
    distancia,
    elegir,
    enPiso,
    fraccion,
    jugadores,
    lastimarJefe,
    lejos,
    libre,
    mezclar,
    mirar,
    mostrar,
    mover,
    npcDe,
    paquete,
    pegar,
    sonido,
    temblor,
    tirar,
} from "./storyArena";

export {};

const vars = require("./vars");

const getDungeons = () => require("./dungeons");
const getMotion = () => require("./dungeonMotion");

const SONIDO = { fuego: 222, romper: 224, explosion: 226, bloqueo: 230 } as const;
const CUERPO = {
    tortuga: 596,
    rueda: 628,
    aturdida: 629,
    cabeza: 801,
    cabezaTiembla: 802,
    cabezaEstira: 810,
    pugil: 805,
    pugilGuardia: 806,
    pugilEmbiste: 813,
    pugilGancho: 814,
    pugilGolpe: 815,
    caldera: 807,
    calderaApagada: 808,
    calderaSalta: 816,
} as const;

const LADOS: Pos[] = [{ x: 0, y: -1 }, { x: 0, y: 1 }, { x: 1, y: 0 }, { x: -1, y: 0 }];
const hacia = (desde: Pos, a: Pos): Pos => {
    const dx = a.x - desde.x;
    const dy = a.y - desde.y;
    return Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx) || 1, y: 0 } : { x: 0, y: Math.sign(dy) };
};
const sumar = (p: Pos, dir: Pos, n = 1): Pos => ({ x: p.x + dir.x * n, y: p.y + dir.y * n });
const deLaSala = (a: Arena, p: Pos) => getDungeons().roomAt(a.mapId, p.x, p.y) === a.sala && !vars.mapa[a.mapId]?.[p.y]?.[p.x]?.blocked;
const jugadorEn = (a: Arena, p: Pos) => jugadores(a).find((user) => user.pos.x === p.x && user.pos.y === p.y) ?? null;

// --- La Cabeza de la Tortuga ---

function* guionCabeza(a: Arena): Guion {
    const npc = npcDe(a, "jefe");
    const casa = a.datos.casa as Pos;
    // Por dónde se corre: la fila de la pared de la que sale.
    let desde = casa.x;
    let hasta = casa.x;
    while (deLaSala(a, { x: desde - 1, y: casa.y })) desde--;
    while (deLaSala(a, { x: hasta + 1, y: casa.y })) hasta++;
    if (hasta - desde >= 4) {
        desde++;
        hasta--;
    }
    mostrar(a, npc, false, 0);
    yield 700;
    temblor(a, 900, 5);
    sonido(a, casa, SONIDO.romper);
    avisoTexto(a, "La pared se mueve. No es una pared.");
    yield 800;
    mostrar(a, npc, true, 420);
    yield 700;
    for (;;) {
        const furia = fraccion(a) < 0.5;
        // Sigue de costado al que está más cerca.
        const fin = Date.now() + (furia ? 1_300 : 2_000);
        while (Date.now() < fin) {
            const blanco = cercano(a, npc.pos);
            if (!blanco) break;
            const x = Math.max(desde, Math.min(hasta, blanco.pos.x));
            if (x === npc.pos.x) {
                yield 180;
                if (Math.random() < 0.35) break;
                continue;
            }
            mover(a, npc, { x: npc.pos.x + Math.sign(x - npc.pos.x), y: casa.y });
            mirar(a, npc, { x: npc.pos.x, y: npc.pos.y + 3 });
            yield furia ? 190 : 260;
        }
        const blanco = cercano(a, npc.pos);
        if (!blanco) {
            yield 300;
            continue;
        }
        const ataque = Math.random();
        // Al costado o detrás de la cabeza no llega la mordida: ahí tira cornadas.
        if (jugadores(a).some((user) => user.pos.y <= casa.y && distancia(user.pos, npc.pos) <= 2.3) && ataque < 0.75) yield* cornada(a, npc, furia);
        else if (ataque < 0.3) yield* escupida(a, npc, blanco, furia);
        else if (furia && ataque < 0.5) yield* derrumbe(a);
        else yield* mordida(a, npc, blanco, casa, furia);
        yield furia ? 260 : 520;
    }
}

// Estira el cuello hasta donde está el blanco; al terminar queda afuera un momento, y ahí se le pega cómodo.
function* mordida(a: Arena, npc: any, blanco: Jugador, casa: Pos, furia: boolean): Guion {
    const x = npc.pos.x;
    let largo = 0;
    const tope = Math.min(6, Math.max(3, blanco.pos.y - casa.y));
    while (largo < tope && deLaSala(a, { x, y: casa.y + largo + 1 })) largo++;
    if (largo < 1) return;
    const aviso = furia ? 560 : 780;
    avisar(a, { tipo: "rect", x1: x - 1, y1: casa.y + 1, x2: x + 1, y2: casa.y + largo + 1 }, aviso, { dano: 0.16, texto: "La Cabeza de la Tortuga te mordió.", empuja: 2, hacia: { x: 0, y: 1 } });
    cambiarCuerpo(a, npc, CUERPO.cabezaTiembla);
    yield aviso - 160;
    cambiarCuerpo(a, npc, CUERPO.cabezaEstira);
    paquete(a, "cuello", { id: Number(npc.id), x, y: casa.y, ms: 0 });
    for (let i = 1; i <= largo; i++) {
        const tile = { x, y: casa.y + i };
        if (vars.mapData[a.mapId]?.[tile.y]?.[tile.x]?.id) break;
        mover(a, npc, tile);
        yield 55;
    }
    sonido(a, npc.pos, SONIDO.romper);
    temblor(a, 260, 4);
    yield furia ? 900 : 1_300;
    cambiarCuerpo(a, npc, CUERPO.cabeza);
    while (npc.pos.y > casa.y) {
        mover(a, npc, { x, y: npc.pos.y - 1 });
        yield 110;
    }
    mirar(a, npc, { x, y: casa.y + 3 });
    paquete(a, "cuello", { id: Number(npc.id), fin: true });
}

function* cornada(a: Arena, npc: any, furia: boolean): Guion {
    const aviso = furia ? 460 : 640;
    avisar(a, { tipo: "circulo", x: npc.pos.x, y: npc.pos.y, r: 1.9 }, aviso, { dano: 0.13, texto: "La Cabeza de la Tortuga te corneó.", empuja: 2 });
    cambiarCuerpo(a, npc, CUERPO.cabezaTiembla);
    yield aviso;
    cambiarCuerpo(a, npc, CUERPO.cabeza);
    sonido(a, npc.pos, SONIDO.romper);
    temblor(a, 220, 4);
}

function* escupida(a: Arena, npc: any, blanco: Jugador, furia: boolean): Guion {
    cambiarCuerpo(a, npc, CUERPO.cabezaTiembla);
    paquete(a, "carga", { id: Number(npc.id), ms: 620, estilo: "lava" });
    yield 640;
    cambiarCuerpo(a, npc, CUERPO.cabezaEstira);
    const boca = { x: npc.pos.x, y: npc.pos.y + 1 };
    const rumbo = Math.atan2(blanco.pos.y - boca.y, blanco.pos.x - boca.x);
    const abanico = furia ? [-0.5, -0.25, 0, 0.25, 0.5] : [-0.35, 0, 0.35];
    for (const giro of abanico) {
        const punto = { x: boca.x + Math.cos(rumbo + giro) * 8, y: boca.y + Math.sin(rumbo + giro) * 8 };
        tirar(a, boca, punto, { msPorBaldosa: 130, alcance: 9, estilo: "lava", golpe: { dano: 0.09, texto: "Te quemó el escupitajo de la Tortuga.", frena: hacia(boca, punto), estilo: "lava" } });
    }
    sonido(a, npc.pos, SONIDO.fuego);
    yield 420;
    cambiarCuerpo(a, npc, CUERPO.cabeza);
}

// Sacude la montaña y caen piedras del techo.
function* derrumbe(a: Arena): Guion {
    temblor(a, 1_200, 6);
    for (let tanda = 0; tanda < 2; tanda++) {
        for (const user of jugadores(a)) {
            for (const [dx, dy] of [[0, 0], [azar(-3, 3), azar(-2, 2)], [azar(-3, 3), azar(-2, 2)]]) {
                const punto = { x: Math.round(user.pos.x + dx), y: Math.round(user.pos.y + dy) };
                if (deLaSala(a, punto)) avisar(a, { tipo: "circulo", x: punto.x, y: punto.y, r: 1 }, 950, { dano: 0.1, texto: "Te cayó una piedra encima.", estilo: "piedra", alCaer: () => sonido(a, punto, SONIDO.romper) });
            }
        }
        yield 700;
    }
}

// --- La Tortuga Espinosa del anillo de lava ---

// Hasta dónde rueda en línea recta: pasa por encima de una baldosa de lava si del otro lado hay piso.
function rodada(a: Arena, npc: any, desde: Pos, dir: Pos): Pos {
    const dungeons = getDungeons();
    const piso = (p: Pos) => deLaSala(a, p) && !dungeons.isHazard(a.mapId, p.x, p.y);
    const deOtra = (p: Pos) => {
        const id = vars.mapData[a.mapId]?.[p.y]?.[p.x]?.id;
        return Boolean(id && String(id) !== String(npc.id) && vars.npcs?.[id]);
    };
    let fin = { ...desde };
    for (let i = 0; i < 14; i++) {
        const sigue = sumar(fin, dir);
        if (piso(sigue) && !deOtra(sigue)) {
            fin = sigue;
            continue;
        }
        const otra = sumar(fin, dir, 2);
        if (deLaSala(a, sigue) && dungeons.isHazard(a.mapId, sigue.x, sigue.y) && piso(otra) && !deOtra(otra)) fin = otra;
        else break;
    }
    return fin;
}

function* guionAnillo(a: Arena): Guion {
    const npc = npcDe(a, "jefe");
    const CAPARAZON = "El caparazón aguanta todo: esperá a que se estrelle.";
    a.vida.protegida = CAPARAZON;
    cambiarCuerpo(a, npc, CUERPO.tortuga);
    yield 1_000;
    avisoTexto(a, "La Tortuga da vueltas al anillo. Saltala, y pegale cuando quede patas para arriba.");
    for (;;) {
        const furia = fraccion(a) < 0.5;
        const tramos = furia ? 5 : 3;
        let ultima: Pos | null = null;
        for (let i = 0; i < tramos; i++) {
            const blanco = cercano(a, npc.pos);
            if (!blanco) {
                yield 400;
                break;
            }
            // De los lados para los que puede rodar, el que la deja más cerca del jugador (sin desandar lo andado).
            const opciones = LADOS.map((dir) => ({ dir, fin: rodada(a, npc, npc.pos, dir) }))
                .filter((opcion) => lejos(opcion.fin, npc.pos) >= 2)
                .map((opcion) => {
                    const alineado = opcion.dir.x ? blanco.pos.y === npc.pos.y && Math.sign(blanco.pos.x - npc.pos.x) === opcion.dir.x : blanco.pos.x === npc.pos.x && Math.sign(blanco.pos.y - npc.pos.y) === opcion.dir.y;
                    const vuelve = ultima && opcion.dir.x === -ultima.x && opcion.dir.y === -ultima.y;
                    return { ...opcion, puntos: distancia(opcion.fin, blanco.pos) - (alineado ? 30 : 0) + (vuelve ? 9 : 0) + azar(0, 2) };
                })
                .sort((p, q) => p.puntos - q.puntos);
            const plan = opciones[0];
            if (!plan) {
                yield 300;
                break;
            }
            ultima = plan.dir;
            mirar(a, npc, plan.fin);
            const aviso = i === 0 ? (furia ? 620 : 820) : furia ? 300 : 430;
            avisar(a, { tipo: "linea", x1: npc.pos.x, y1: npc.pos.y, x2: plan.fin.x, y2: plan.fin.y, ancho: 1.4 }, aviso, { dano: 0, texto: "", estilo: "rodada" });
            yield aviso;
            if (npc.idBody !== CUERPO.rueda) cambiarCuerpo(a, npc, CUERPO.rueda);
            const tocados = new Set<string>();
            while (npc.pos.x !== plan.fin.x || npc.pos.y !== plan.fin.y) {
                const sigue = sumar(npc.pos, plan.dir);
                const pisado = jugadorEn(a, sigue);
                if (pisado && !tocados.has(String(pisado.id))) {
                    tocados.add(String(pisado.id));
                    pegar(pisado, { dano: 0.15, texto: "La Tortuga te pasó por encima.", salta: true }, npc.pos);
                    // Lo corre a un costado, si ahí hay piso.
                    const costado = (plan.dir.x ? [{ x: 0, y: 1 }, { x: 0, y: -1 }] : [{ x: 1, y: 0 }, { x: -1, y: 0 }]).find((lado) => libre(a, sigue.x + lado.x, sigue.y + lado.y));
                    if (costado) getMotion().push(pisado, costado, 1);
                }
                mover(a, npc, sigue);
                yield furia ? 72 : 88;
            }
            temblor(a, 220, 4);
            sonido(a, npc.pos, SONIDO.explosion);
        }
        cambiarCuerpo(a, npc, CUERPO.aturdida);
        a.vida.protegida = null;
        avisoTexto(a, "¡La Tortuga quedó patas para arriba!");
        paquete(a, "mareo", { ids: [Number(npc.id)], ms: furia ? 3_200 : 4_000 });
        yield furia ? 3_200 : 4_000;
        a.vida.protegida = CAPARAZON;
        cambiarCuerpo(a, npc, CUERPO.tortuga);
        yield 450;
    }
}

// --- El Gigante Púgil ---

const CUBIERTO = "El Púgil se cubre: pegale de costado o por la espalda.";

function* guionPugil(a: Arena): Guion {
    const npc = npcDe(a, "jefe");
    a.datos.guardia = true;
    cambiarCuerpo(a, npc, CUERPO.pugilGuardia);
    yield 900;
    avisoTexto(a, "¡Al ring! De frente bloquea todo.");
    yield 500;
    for (;;) {
        const furia = fraccion(a) < 0.5;
        for (let i = 0; i < 5; i++) {
            yield* acercarse(a, npc, furia ? 190 : 250, 2_200);
            if (!cercano(a, npc.pos)) break;
            yield* golpeCorto(a, npc, furia);
        }
        const blanco = cercano(a, npc.pos);
        if (!blanco) {
            yield 400;
            continue;
        }
        if (Math.random() < 0.5) yield* embestida(a, npc, furia);
        else {
            yield* acercarse(a, npc, furia ? 190 : 250, 2_600);
            yield* gancho(a, npc, furia);
        }
        // Después del especial queda sin aire, con los brazos bajos.
        a.datos.guardia = false;
        cambiarCuerpo(a, npc, CUERPO.pugil);
        paquete(a, "mareo", { ids: [Number(npc.id)], ms: furia ? 1_500 : 2_100 });
        yield furia ? 1_500 : 2_100;
        a.datos.guardia = true;
        cambiarCuerpo(a, npc, CUERPO.pugilGuardia);
    }
}

// Avanza a saltitos, siempre de frente al que tiene más cerca.
function* acercarse(a: Arena, npc: any, cada: number, ms: number): Guion {
    if (npc.idBody !== CUERPO.pugilGuardia) cambiarCuerpo(a, npc, CUERPO.pugilGuardia);
    a.datos.guardia = true;
    yield* caminar(a, npc, () => cercano(a, npc.pos)?.pos ?? null, { cada, parar: 1, ms });
    const blanco = cercano(a, npc.pos);
    if (blanco) mirar(a, npc, blanco.pos);
}

function* golpeCorto(a: Arena, npc: any, furia: boolean): Guion {
    const blanco = cercano(a, npc.pos);
    if (!blanco || lejos(npc.pos, blanco.pos) > 2) return;
    const dir = hacia(npc.pos, blanco.pos);
    const punto = sumar(npc.pos, dir);
    const aviso = furia ? 320 : 430;
    avisar(a, { tipo: "circulo", x: punto.x, y: punto.y, r: 0.7 }, aviso, { dano: 0.07, texto: "El Púgil te metió un golpe corto.", empuja: 1, hacia: dir, frena: dir });
    yield aviso - 130;
    // Al pegar baja la guardia: es un momento, pero alcanza.
    a.datos.guardia = false;
    cambiarCuerpo(a, npc, CUERPO.pugilGolpe);
    yield furia ? 380 : 560;
    a.datos.guardia = true;
    cambiarCuerpo(a, npc, CUERPO.pugilGuardia);
    yield furia ? 90 : 180;
}

function* embestida(a: Arena, npc: any, furia: boolean): Guion {
    const blanco = cercano(a, npc.pos);
    if (!blanco) return;
    const dir = hacia(npc.pos, blanco.pos);
    let fin = { ...npc.pos };
    for (let i = 0; i < 7 && deLaSala(a, sumar(fin, dir)); i++) fin = sumar(fin, dir);
    if (lejos(fin, npc.pos) < 2) return;
    const aviso = furia ? 560 : 760;
    mirar(a, npc, fin);
    cambiarCuerpo(a, npc, CUERPO.pugilEmbiste);
    avisar(a, { tipo: "linea", x1: npc.pos.x, y1: npc.pos.y, x2: fin.x, y2: fin.y, ancho: 1.4 }, aviso, { dano: 0, texto: "", estilo: "rodada" });
    yield aviso;
    a.datos.guardia = false;
    while (npc.pos.x !== fin.x || npc.pos.y !== fin.y) {
        const sigue = sumar(npc.pos, dir);
        const user = jugadorEn(a, sigue);
        if (user) {
            if (pegar(user, { dano: 0.13, texto: "La embestida del Púgil te dejó mareado.", frena: dir }, npc.pos) && !user.dead) getMotion().daze(user, 2_500);
            break;
        }
        if (vars.mapData[a.mapId]?.[sigue.y]?.[sigue.x]?.id) break;
        mover(a, npc, sigue);
        yield 70;
    }
    temblor(a, 260, 4);
    sonido(a, npc.pos, SONIDO.explosion);
}

function* gancho(a: Arena, npc: any, furia: boolean): Guion {
    const blanco = cercano(a, npc.pos);
    if (!blanco || lejos(npc.pos, blanco.pos) > 2) return;
    const dir = hacia(npc.pos, blanco.pos);
    const punto = sumar(npc.pos, dir);
    const aviso = furia ? 800 : 1_050;
    mirar(a, npc, punto);
    avisoTexto(a, "¡Se agacha para el gancho! ¡Salí de adelante!", "#FF6B3D");
    const golpe: Golpe = { dano: 0.12, texto: "El gancho del Púgil te mandó volando.", frena: dir };
    avisar(a, { tipo: "circulo", x: punto.x, y: punto.y, r: 1 }, aviso, { dano: 0, texto: "", estilo: "golpe" });
    yield aviso - 260;
    cambiarCuerpo(a, npc, CUERPO.pugilGancho);
    a.datos.guardia = false;
    yield 260;
    for (const user of jugadores(a)) {
        if (distancia(user.pos, punto) > 1.25 || getMotion().isAirborne(user) || !pegar(user, golpe, npc.pos) || user.dead) continue;
        sonido(a, user.pos, SONIDO.explosion);
        // Solo, la pelea se corta: lo que ya se le había sacado queda sacado.
        a.datos.conservaVida = true;
        getDungeons().sendToEntrance(user.id, "El gancho te mandó volando a la entrada. El Púgil te espera arriba, y no se curó.");
    }
    temblor(a, 200, 3);
    yield 260;
}

// --- La Caldera Viva ---

const EN_LLAMAS = "Está en llamas: apagala en el aire con el Polvo de Fuego.";
const EN_LO_HONDO = "Está bajo la lava: esperá a que salte.";
const EN_LA_LAVA = "Sobre la lava no la alcanzás: esperá a que caiga en tierra, o quemala con el Polvo.";

// Las baldosas de la laguna y los ocho lugares por donde sale.
function laguna(a: Arena): { tiles: Pos[]; bocas: Pos[] } {
    if (a.datos.laguna) return a.datos.laguna;
    const dungeons = getDungeons();
    const bordes = dungeons.roomBounds(a.mapId, a.sala);
    const tiles: Pos[] = [];
    for (let y = bordes.y1; y <= bordes.y2; y++) for (let x = bordes.x1; x <= bordes.x2; x++) if (deLaSala(a, { x, y }) && dungeons.isHazard(a.mapId, x, y)) tiles.push({ x, y });
    const x1 = Math.min(...tiles.map((p) => p.x));
    const x2 = Math.max(...tiles.map((p) => p.x));
    const y1 = Math.min(...tiles.map((p) => p.y));
    const y2 = Math.max(...tiles.map((p) => p.y));
    const medio = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
    const bocas = Array.from({ length: 8 }, (_, i) => ({ x: Math.round(medio.x + Math.cos((i * Math.PI) / 4) * (x2 - x1) * 0.33), y: Math.round(medio.y + Math.sin((i * Math.PI) / 4) * (y2 - y1) * 0.33) }));
    return (a.datos.laguna = { tiles, bocas });
}

const enLaguna = (a: Arena, p: Pos) => laguna(a).tiles.some((tile) => tile.x === p.x && tile.y === p.y);

// Salta en arco de donde está a otra baldosa: la criatura va pasando por el camino, así se le puede apuntar en el aire.
function* saltar(a: Arena, npc: any, hasta: Pos, ms: number, alto: number, cortar: () => boolean = () => false): Guion {
    const desde = { ...npc.pos };
    const pasos = Math.max(1, Math.abs(hasta.x - desde.x), Math.abs(hasta.y - desde.y));
    paquete(a, "arco", { id: Number(npc.id), ms, alto });
    for (let i = 1; i <= pasos; i++) {
        yield ms / pasos;
        mover(a, npc, { x: Math.round(desde.x + ((hasta.x - desde.x) * i) / pasos), y: Math.round(desde.y + ((hasta.y - desde.y) * i) / pasos) });
        if (cortar()) return;
    }
}

// Las gotas que saltan cuando cae.
function gotas(a: Arena, en: Pos, cuantas: number, alcance: number) {
    const giro = cuantas > 4 ? 0 : Math.PI / 4;
    for (let i = 0; i < cuantas; i++) {
        const angulo = giro + (i * Math.PI * 2) / cuantas;
        const punto = { x: en.x + Math.cos(angulo) * alcance, y: en.y + Math.sin(angulo) * alcance };
        tirar(a, en, punto, { msPorBaldosa: 150, alcance, estilo: "lava", golpe: { dano: 0.09, texto: "Te salpicó la Caldera.", frena: hacia(en, punto), estilo: "lava" } });
    }
    paquete(a, "salpicon", { x: en.x, y: en.y });
    sonido(a, en, SONIDO.fuego);
}

function* guionCaldera(a: Arena): Guion {
    const npc = npcDe(a, "jefe");
    const { bocas } = laguna(a);
    a.vida.piso = Math.max(1, Math.round(a.vida.max * 0.5));
    a.vida.protegida = EN_LO_HONDO;
    mostrar(a, npc, false, 0);
    yield 900;
    temblor(a, 1_000, 5);
    avisoTexto(a, "La laguna respira.");
    yield 900;
    let ultima = -1;
    // Entera: solo se la lastima apagada.
    while (!enPiso(a)) {
        const boca = elegirBoca(a, bocas, ultima);
        ultima = bocas.indexOf(boca);
        yield* asomar(a, npc, boca, 1_000);
        const blanco = cercano(a, npc.pos);
        a.datos.apagada = false;
        a.vida.protegida = EN_LLAMAS;
        const destino = saltoHacia(a, npc.pos, blanco?.pos ?? centro(a), 3);
        yield* saltar(a, npc, destino, 800, 44, () => Boolean(a.datos.apagada));
        // Al caer queda un instante sobre la lava: todavía se la puede apagar.
        if (!a.datos.apagada) {
            gotas(a, npc.pos, 4, 3);
            yield 380;
        }
        if (a.datos.apagada) yield* carbon(a, npc);
        yield* hundirse(a, npc);
        yield azar(350, 800);
    }
    // Se le rompe la coraza: más chica, más rápida, y ya no se apaga.
    a.vida.piso = 0;
    a.datos.rota = true;
    a.vida.protegida = EN_LO_HONDO;
    temblor(a, 1_200, 8);
    paquete(a, "pedazos", { x: npc.pos.x, y: npc.pos.y });
    paquete(a, "escala", { id: Number(npc.id), escala: 0.78 });
    sonido(a, npc.pos, SONIDO.explosion);
    avisoTexto(a, "¡Se le rompió la coraza! Ya no se apaga: el Polvo la quema por dentro.");
    yield 1_200;
    for (;;) {
        const boca = elegirBoca(a, bocas, ultima);
        ultima = bocas.indexOf(boca);
        yield* asomar(a, npc, boca, 700);
        a.vida.protegida = EN_LA_LAVA;
        const saltos = fraccion(a) < 0.22 ? 4 : 3;
        for (let i = 0; i < saltos; i++) {
            const blanco = elegir(jugadores(a));
            if (!blanco) break;
            // Los saltos van a tierra, al lado del jugador; cae avisando.
            const caida = tierraCerca(a, blanco.pos, npc);
            avisar(a, { tipo: "circulo", x: caida.x, y: caida.y, r: 1.4 }, 640, { dano: 0.15, texto: "La Caldera te cayó encima.", empuja: 1, estilo: "lava", salta: true });
            a.vida.protegida = EN_LA_LAVA;
            yield* saltar(a, npc, caida, 640, 40);
            a.vida.protegida = null;
            gotas(a, npc.pos, i === saltos - 1 ? 8 : 4, 4);
            yield i === saltos - 1 ? 1_500 : 750;
        }
        a.vida.protegida = EN_LA_LAVA;
        const vuelta = [...bocas].sort((p, q) => distancia(p, npc.pos) - distancia(q, npc.pos))[0];
        yield* saltar(a, npc, vuelta, 600, 36);
        gotas(a, npc.pos, 4, 3);
        yield* hundirse(a, npc);
        yield azar(250, 500);
    }
}

function elegirBoca(a: Arena, bocas: Pos[], ultima: number): Pos {
    const blanco = elegir(jugadores(a));
    const lista = mezclar(bocas.filter((_, i) => i !== ultima));
    // Una de las tres más cercanas a alguien: si saliera del otro lado, no habría a qué tirarle.
    return blanco ? lista.sort((p, q) => distancia(p, blanco.pos) - distancia(q, blanco.pos))[Math.floor(azar(0, 3))] : lista[0];
}

// La lava burbujea donde va a salir, y sale.
function* asomar(a: Arena, npc: any, boca: Pos, ms: number): Guion {
    a.vida.protegida = EN_LO_HONDO;
    mover(a, npc, boca);
    avisar(a, { tipo: "circulo", x: boca.x, y: boca.y, r: 1 }, ms, { dano: 0, texto: "", estilo: "lava" });
    getDungeons().effectPacket(a.mapId, boca, "lavaBurbuja");
    yield ms;
    cambiarCuerpo(a, npc, CUERPO.calderaSalta);
    mostrar(a, npc, true, 90);
    sonido(a, boca, SONIDO.fuego);
    paquete(a, "salpicon", { x: boca.x, y: boca.y });
    yield 260;
    cambiarCuerpo(a, npc, CUERPO.caldera);
}

function* hundirse(a: Arena, npc: any): Guion {
    a.vida.protegida = EN_LO_HONDO;
    paquete(a, "salpicon", { x: npc.pos.x, y: npc.pos.y });
    mostrar(a, npc, false, 220);
    yield 260;
}

// El punto a `n` baldosas hacia el jugador, sin salir de la laguna.
function saltoHacia(a: Arena, desde: Pos, blanco: Pos, n: number): Pos {
    const dir = hacia(desde, blanco);
    let fin = desde;
    for (let i = 0; i < n && enLaguna(a, sumar(fin, dir)); i++) fin = sumar(fin, dir);
    return fin;
}

function tierraCerca(a: Arena, en: Pos, npc: any): Pos {
    let mejor: Pos | null = null;
    for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
            const p = { x: en.x + dx, y: en.y + dy };
            if ((!dx && !dy) || !libre(a, p.x, p.y, npc.id)) continue;
            if (!mejor || distancia(p, en) + azar(0, 0.4) < distancia(mejor, en)) mejor = p;
        }
    }
    return mejor ?? en;
}

// Apagada: cae hecha carbón y rebota por la orilla unos 5 segundos. Le entra todo.
function* carbon(a: Arena, npc: any): Guion {
    a.vida.protegida = null;
    cambiarCuerpo(a, npc, CUERPO.calderaApagada);
    sonido(a, npc.pos, SONIDO.romper);
    avisoTexto(a, "¡Es puro carbón! ¡Pegale!");
    const fin = Date.now() + 5_200;
    const blanco = cercano(a, npc.pos);
    yield* saltar(a, npc, tierraCerca(a, blanco?.pos ?? centro(a), npc), 420, 26);
    temblor(a, 260, 4);
    while (Date.now() < fin && !enPiso(a)) {
        yield 620;
        const quien = cercano(a, npc.pos);
        const lados = LADOS.map((dir) => sumar(npc.pos, dir)).filter((p) => libre(a, p.x, p.y, npc.id));
        if (!quien || !lados.length) continue;
        // Rebota sin rumbo: a veces se acerca y a veces se escapa.
        yield* saltar(a, npc, elegir(lados), 260, 14);
    }
    a.vida.protegida = EN_LLAMAS;
    a.datos.apagada = false;
    cambiarCuerpo(a, npc, CUERPO.caldera);
    sonido(a, npc.pos, SONIDO.fuego);
    avisoTexto(a, enPiso(a) ? "¡La coraza se raja!" : "Volvió a prenderse.");
    const vuelta = [...laguna(a).tiles].sort((p, q) => distancia(p, npc.pos) - distancia(q, npc.pos))[0];
    if (vuelta) yield* saltar(a, npc, vuelta, 420, 30);
}

// --- La tabla (la suma storyBosses.ts a la suya) ---

function volverACasa(a: Arena) {
    const npc = npcDe(a, "jefe");
    if (!npc) return;
    if (!a.datos.conservaVida) a.vida.actual = a.vida.max;
    a.datos.conservaVida = false;
    mostrar(a, npc, true, 0);
    if (a.datos.casa) mover(a, npc, a.datos.casa);
    getDungeons().broadcastNpcVitals(npc);
}

const cuerpoDe = (cuerpo: number) => (a: Arena) => {
    volverACasa(a);
    const npc = npcDe(a, "jefe");
    if (!npc) return;
    cambiarCuerpo(a, npc, cuerpo);
    npc.heading = vars.direcciones.down;
};

export const PELEAS_DE_CENIZA: Record<string, Pelea & { etapas?: number[] }> = {
    cabeza: {
        nombre: "Cabeza de la Tortuga",
        armar: (a) => {
            cuerpoDe(CUERPO.cabeza)(a);
            const npc = npcDe(a, "jefe");
            if (npc) paquete(a, "cuello", { id: Number(npc.id), fin: true });
        },
        guion: guionCabeza,
    },
    tortugaAnillo: { nombre: "Tortuga Espinosa", armar: cuerpoDe(CUERPO.tortuga), guion: guionAnillo },
    pugil: {
        nombre: "Gigante Púgil",
        armar: cuerpoDe(CUERPO.pugilGuardia),
        guion: guionPugil,
        // De frente bloquea golpes, hechizos y flechas; las bombas no se bloquean con guantes.
        protegido: (a, npc, fuente, quien) => {
            if (!a.datos.guardia || !quien || fuente === "bomba") return null;
            const frente = getMotion().headingOffset(Number(npc.heading));
            const dx = quien.pos.x - npc.pos.x;
            const dy = quien.pos.y - npc.pos.y;
            return dx * frente.x + dy * frente.y > 0 && Math.abs(dx * frente.y) + Math.abs(dy * frente.x) <= Math.abs(dx * frente.x) + Math.abs(dy * frente.y) ? CUBIERTO : null;
        },
    },
    caldera: {
        nombre: "Caldera Viva",
        etapas: [0.5],
        armar: (a) => {
            cuerpoDe(CUERPO.caldera)(a);
            const npc = npcDe(a, "jefe");
            if (npc) paquete(a, "escala", { id: Number(npc.id), escala: 1 });
        },
        guion: guionCaldera,
        protegido: (a, npc, fuente, quien) => {
            if (fuente !== "fuego" || npc.oculto) return null;
            // Por cada llamarada se pregunta más de una vez: la segunda recibe la misma respuesta.
            const now = Date.now();
            if (now < Number(a.datos.marcaEn ?? 0)) return String(a.datos.marcaTexto);
            const marcar = (texto: string) => {
                a.datos.marcaEn = now + 350;
                return (a.datos.marcaTexto = texto);
            };
            if (a.datos.rota) {
                // Rota, el Polvo la quema por dentro esté donde esté.
                const texto = marcar("¡El Polvo la quema por dentro!");
                lastimarJefe(a, npc, 0.05);
                const ws = quien ? vars.clients?.[quien.id] : undefined;
                if (a.vida.actual <= 0 && ws) require("./respawn").muere(ws, npc.id);
                return texto;
            }
            if (a.vida.protegida !== EN_LLAMAS || a.datos.apagada) return null;
            a.datos.apagada = true;
            return marcar("¡La apagaste!");
        },
    },
};
