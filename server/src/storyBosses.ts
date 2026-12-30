// Los jefes de la Historia ("El Reverso", storyContent.ts) y los dos de la Gruta del Abisal, escritos como guiones sobre
// el motor de storyArena.ts. En la plantilla se marcan con `historiaJefe`. Los de la Montaña de Ceniza están en
// dungeonAshBosses.ts y se manejan desde acá.
// - La Tortuga Espinosa rueda en línea recta: hay que hacerla chocar; dada vuelta, se la golpea.
// - El Abisal ronda bajo el agua y muerde en la orilla: si falla queda varado un momento.
// - El Sepulturero Doble son dos con una sola vida: cuando se separan se curan, y golpear a cualquiera los corta.
// - La Duquesa de Vidrio se esconde en sus espejos; rotos los seis, se parte en esquirlas y solo una tiene sombra.
// - El Faraón de Arena Negra se entierra y levanta tormentas: hay que ponerse atrás de un pilar, y los pilares se gastan.
// - Nairod: rayos que se devuelven con el Campo de Protección, y tres transformaciones: tu reflejo, el Coloso de Xin y
//   el Dragón del Reverso. Morir vuelve al principio de la transformación (story.ts guarda la fase).
import type { EntityId, RuntimeCharacter } from "./types/runtime";
import type { Arena, Golpe, Guion, Jugador, Pelea, Pos } from "./storyArena";
import {
    aparecer,
    avisar,
    avisoTexto,
    azar,
    cambiarCuerpo,
    caminar,
    centro,
    cercano,
    cortar,
    distancia,
    elegir,
    enPiso,
    esperar,
    fraccion,
    gesto,
    hablar,
    jugadores,
    lanzar,
    lastimarJefe,
    latir,
    lejos,
    libre,
    libreCerca,
    ligar,
    limpiarPiso,
    mezclar,
    mirar,
    mostrar,
    mover,
    npcDe,
    onda,
    pantalla,
    papelDe,
    paquete,
    paso,
    pegar,
    poner,
    quitar,
    quitarTodo,
    sonido,
    temblor,
    tirar,
    vidaNueva,
} from "./storyArena";
import { PELEAS_DE_CENIZA } from "./dungeonAshBosses";
import { NPC } from "./storyContent";

export {};

const vars = require("./vars");

const getDungeons = () => require("./dungeons");
const getStory = () => require("./story");
const getGame = () => require("./game");
const getMotion = () => require("./dungeonMotion");
const getTools = () => require("./dungeonTools");

// Sonidos que ya usan las mazmorras (dungeonTools.ts).
const SONIDO = { fuego: 222, romper: 224, explosion: 226, flecha: 228, escudo: 229, bloqueo: 230 } as const;
// Objetos de DUNGEON_OBJECTS (scripts/buildDungeonMaps.ts).
const OBJETO = { pilar: 1953, pilarRajado: 1954, pilarRoto: 1955, espejoRoto: 1956, escombros: 1957 } as const;
const CUERPO = { tortuga: 596, rueda: 628, aturdida: 629, abisal: 598, muerde: 631, asoma: 632, varado: 633, faraon: 612, faraonEnterrado: 624, coloso: 614, colosoNucleo: 626, dragon: 615, dragonPosado: 627 } as const;

const arenas = new Map<string, Arena>();
const claveDe = (mapId: number, jefe: string) => `${mapId}:${jefe}`;

// Deja la vida sin bajar de una etapa hasta que el guion la pase.
function etapa(a: Arena, desde: number) {
    a.vida.piso = Math.max(1, Math.round(a.vida.max * desde));
}

const recta = (desde: Pos, hacia: Pos, largo: number) => {
    const d = distancia(desde, hacia) || 1;
    return { x: desde.x + ((hacia.x - desde.x) / d) * largo, y: desde.y + ((hacia.y - desde.y) / d) * largo };
};
const direccion = (desde: Pos, hacia: Pos): Pos => {
    const dx = hacia.x - desde.x;
    const dy = hacia.y - desde.y;
    return Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx) || 1, y: 0 } : { x: 0, y: Math.sign(dy) };
};
const limitar = (a: Arena, pos: Pos): Pos => ({ x: Math.max(a.caja.x1, Math.min(a.caja.x2, Math.round(pos.x))), y: Math.max(a.caja.y1, Math.min(a.caja.y2, Math.round(pos.y))) });

// Termina la pelea de un jefe de la Historia: se saca todo, se abre la sala y sigue el guion.
function* vencido(a: Arena): Guion {
    a.terminada = true;
    limpiarPiso(a);
    for (const nombre of [...a.hilos].map((hilo) => hilo.nombre)) if (nombre !== "principal") cortar(a, nombre);
    paquete(a, "jefe", { nombre: a.nombre, vida: 0, etapas: [], protegido: false });
    paquete(a, "muere", { ids: [...a.npcs.values()].map(Number), ms: 1_600 });
    sonido(a, npcDe(a, "jefe")?.pos ?? centro(a), SONIDO.explosion);
    temblor(a, 900, 6);
    yield 1_700;
    peleas[a.jefe].limpiar?.(a);
    quitarTodo(a);
    pantalla(a, "normal");
    paquete(a, "jefe", { fin: true });
    getDungeons().releaseRoomIfEmpty(a.mapId, a.sala);
    arenas.delete(a.clave);
    getStory().onBossDefeated(a.mapId, a.jefe);
}

// --- Tortuga Espinosa ---

function* guionTortuga(a: Arena): Guion {
    const npc = npcDe(a, "jefe");
    const CAPARAZON = "El caparazón aguanta todo: hacela chocar contra una pared.";
    a.vida.protegida = CAPARAZON;
    cambiarCuerpo(a, npc, CUERPO.tortuga);
    yield 900;
    for (;;) {
        yield* caminar(a, npc, () => cercano(a, npc.pos)?.pos ?? null, { cada: 380, parar: 3, ms: 2_400 });
        const blanco = cercano(a, npc.pos);
        if (!blanco) {
            yield 300;
            continue;
        }
        const furia = fraccion(a) < 0.5;
        const vueltas = furia ? 2 : 1;
        for (let i = 0; i < vueltas; i++) {
            const dir = direccion(npc.pos, cercano(a, npc.pos)?.pos ?? blanco.pos);
            let fin = { ...npc.pos };
            const pisable = (x: number, y: number) => {
                const ocupa = vars.mapData[a.mapId]?.[y]?.[x]?.id;
                return libre(a, x, y, npc.id) || Boolean(ocupa && vars.personajes?.[ocupa]);
            };
            while (pisable(fin.x + dir.x, fin.y + dir.y)) fin = { x: fin.x + dir.x, y: fin.y + dir.y };
            mirar(a, npc, fin);
            const aviso = furia ? 520 : 760;
            avisar(a, { tipo: "linea", x1: npc.pos.x, y1: npc.pos.y, x2: fin.x, y2: fin.y, ancho: 1 }, aviso, { dano: 0, texto: "", estilo: "rodada" });
            yield aviso;
            cambiarCuerpo(a, npc, CUERPO.rueda);
            const tocados = new Set<string>();
            while (npc.pos.x !== fin.x || npc.pos.y !== fin.y) {
                const sigue = { x: npc.pos.x + dir.x, y: npc.pos.y + dir.y };
                for (const user of jugadores(a)) {
                    if (tocados.has(String(user.id)) || user.pos.x !== sigue.x || user.pos.y !== sigue.y) continue;
                    tocados.add(String(user.id));
                    pegar(user, { dano: 0.14, texto: "La Tortuga te pasó por encima.", salta: true }, npc.pos);
                    // Lo corre para el costado: así no queda trabada contra él.
                    getMotion().push(user, dir.x ? { x: 0, y: user.pos.y > (a.caja.y1 + a.caja.y2) / 2 ? -1 : 1 } : { x: user.pos.x > (a.caja.x1 + a.caja.x2) / 2 ? -1 : 1, y: 0 }, 1);
                }
                mover(a, npc, sigue);
                yield 85;
            }
            temblor(a, 350, 5);
            sonido(a, npc.pos, SONIDO.explosion);
            if (i < vueltas - 1) yield 200;
        }
        cambiarCuerpo(a, npc, CUERPO.aturdida);
        a.vida.protegida = null;
        avisoTexto(a, "¡La Tortuga quedó patas para arriba!");
        yield furia ? 2_600 : 3_400;
        a.vida.protegida = CAPARAZON;
        cambiarCuerpo(a, npc, CUERPO.tortuga);
        yield 500;
    }
}

// --- El Abisal ---

const agua = (a: Arena, pos: Pos) => Boolean(getGame().hayAgua(a.mapId, pos));

// Las baldosas de tierra pegadas al agua, con la baldosa de agua desde la que muerde.
function orillas(a: Arena): Array<{ tierra: Pos; agua: Pos }> {
    if (a.datos.orillas) return a.datos.orillas;
    const lista: Array<{ tierra: Pos; agua: Pos }> = [];
    const dungeons = getDungeons();
    for (let y = a.caja.y1; y <= a.caja.y2; y++) {
        for (let x = a.caja.x1; x <= a.caja.x2; x++) {
            if (dungeons.roomAt(a.mapId, x, y) !== a.sala || agua(a, { x, y }) || vars.mapa[a.mapId]?.[y]?.[x]?.blocked) continue;
            for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) {
                const mojada = { x: x + dx, y: y + dy };
                if (dungeons.roomAt(a.mapId, mojada.x, mojada.y) === a.sala && agua(a, mojada)) {
                    lista.push({ tierra: { x, y }, agua: mojada });
                    break;
                }
            }
        }
    }
    a.datos.orillas = lista;
    return lista;
}

function* guionAbisal(a: Arena): Guion {
    const npc = npcDe(a, "jefe");
    const HONDO = "Está en lo hondo: esperá a que salte a morder y quede en la orilla.";
    a.vida.protegida = HONDO;
    cambiarCuerpo(a, npc, CUERPO.abisal);
    yield 1_000;
    avisoTexto(a, "Algo enorme da vueltas alrededor de la isla. No te quedes en la orilla.");
    for (;;) {
        const parte = fraccion(a);
        const mordidas = parte < 0.3 ? 3 : parte < 0.6 ? 2 : 1;
        for (let i = 0; i < mordidas; i++) {
            const blanco = cercano(a, npc.pos);
            if (!blanco) {
                yield 400;
                continue;
            }
            const cerca = [...orillas(a)].sort((p, q) => distancia(p.tierra, blanco.pos) - distancia(q.tierra, blanco.pos));
            const punto = i < mordidas - 1 ? cerca[Math.min(cerca.length - 1, Math.floor(azar(0, 4)))] : cerca[0];
            // Se hunde y va por abajo del agua.
            mostrar(a, npc, false, 220);
            const viaje = Math.min(1_100, 260 + distancia(npc.pos, punto.agua) * 55);
            paquete(a, "bajoAgua", { desde: { ...npc.pos }, hasta: punto.agua, ms: viaje });
            yield viaje;
            mover(a, npc, punto.agua);
            cambiarCuerpo(a, npc, CUERPO.asoma);
            mostrar(a, npc, true, 120);
            const ms = parte < 0.3 ? 620 : 850;
            avisar(a, { tipo: "circulo", x: punto.tierra.x, y: punto.tierra.y, r: 1.6 }, ms, { dano: 0.18, texto: "El Abisal te mordió.", empuja: 2, hacia: { x: Math.sign(punto.tierra.x - punto.agua.x), y: Math.sign(punto.tierra.y - punto.agua.y) }, estilo: "agua" });
            yield ms - 220;
            cambiarCuerpo(a, npc, CUERPO.muerde);
            yield 380;
            sonido(a, npc.pos, SONIDO.romper);
            if (i < mordidas - 1) yield 260;
            else {
                // Falló: queda varado sobre la tierra.
                const varada = libre(a, punto.tierra.x, punto.tierra.y, npc.id) ? punto.tierra : libreCerca(a, punto.tierra, npc.id, 2);
                mover(a, npc, varada);
                cambiarCuerpo(a, npc, CUERPO.varado);
                a.vida.protegida = null;
                avisoTexto(a, "¡Quedó varado! Pegale ahora.");
                yield 2_800;
                a.vida.protegida = HONDO;
                mover(a, npc, punto.agua);
                cambiarCuerpo(a, npc, CUERPO.abisal);
                temblor(a, 250, 3);
                yield 700;
            }
        }
        if (fraccion(a) < 0.6) yield* oleada(a, npc);
    }
}

// Se mete en lo hondo y manda olas que cruzan la isla: se pasa por el hueco.
function* oleada(a: Arena, npc: any): Guion {
    mostrar(a, npc, false, 200);
    avisoTexto(a, "¡Olas! Buscá el hueco.");
    const horizontal = Math.random() < 0.5;
    const desde = horizontal ? a.caja.x1 : a.caja.y1;
    const hasta = horizontal ? a.caja.x2 : a.caja.y2;
    const ancho = 3;
    const franjas: number[] = [];
    for (let v = desde; v <= hasta; v += ancho) franjas.push(v);
    for (let tanda = 0; tanda < 2; tanda++) {
        for (const [i, v] of franjas.entries()) {
            if (i % 2 !== tanda) continue;
            const golpe: Golpe = { dano: 0.12, texto: "Te tapó una ola.", estilo: "agua", empuja: 1 };
            if (horizontal) avisar(a, { tipo: "rect", x1: v, y1: a.caja.y1, x2: v + ancho - 1, y2: a.caja.y2 }, 1_150, golpe);
            else avisar(a, { tipo: "rect", x1: a.caja.x1, y1: v, x2: a.caja.x2, y2: v + ancho - 1 }, 1_150, golpe);
        }
        yield 1_350;
    }
}

// --- El Sepulturero Doble ---

const SEPULTUREROS = ["jefe", "otro"] as const;

function* guionSepulturero(a: Arena): Guion {
    const uno = npcDe(a, "jefe");
    const otro = npcDe(a, "otro");
    etapa(a, 0.66);
    yield 700;
    hablar(a, uno, "Cavé una fosa para vos.");
    yield 900;
    hablar(a, otro, "Cavé una fosa para vos.");
    yield 700;
    let vuelta = 0;
    for (;;) {
        if (enPiso(a)) {
            const parte = fraccion(a);
            if (parte < 0.05) break;
            hablar(a, uno, parte > 0.5 ? "Uno cava…" : "Los dos caben.");
            hablar(a, otro, parte > 0.5 ? "…y el otro tapa." : "Los dos caben.");
            etapa(a, parte > 0.5 ? 0.33 : 0);
            yield* cruces(a, 3);
        }
        vuelta++;
        const parte = fraccion(a);
        if (vuelta % 4 === 0) yield* separados(a);
        else {
            // Persiguen los dos a la vez y pegan un palazo cada uno.
            a.datos.libres = 0;
            for (const papel of SEPULTUREROS) lanzar(a, `palazos:${papel}`, palazos(a, papel, parte < 0.33 ? 3 : 2));
            yield* esperar(() => a.datos.libres >= 2 || enPiso(a), 9_000);
            for (const papel of SEPULTUREROS) cortar(a, `palazos:${papel}`);
            if (parte < 0.7) yield* cruces(a, parte < 0.33 ? 3 : 2);
        }
        yield 350;
    }
    hablar(a, uno, "Ahora sí… uno solo.");
    yield* vencido(a);
}

function* palazos(a: Arena, papel: string, veces: number): Guion {
    const npc = npcDe(a, papel);
    if (papel === "otro") yield 650;
    for (let i = 0; i < veces; i++) {
        yield* caminar(a, npc, () => cercano(a, npc.pos)?.pos ?? null, { cada: 300, parar: 1, ms: 3_000 });
        const blanco = cercano(a, npc.pos);
        if (!blanco) break;
        mirar(a, npc, blanco.pos);
        avisar(a, { tipo: "circulo", x: blanco.pos.x, y: blanco.pos.y, r: 1.5 }, 720, { dano: 0.15, texto: "El Sepulturero te dio un palazo.", empuja: 2 });
        yield 480;
        gesto(a, npc);
        yield 700;
    }
    a.datos.libres = Number(a.datos.libres ?? 0) + 1;
}

// Las fosas: filas y columnas que se abren por donde está el jugador.
function* cruces(a: Arena, veces: number): Guion {
    for (let i = 0; i < veces; i++) {
        const blanco = elegir(jugadores(a));
        if (!blanco) return;
        const { x, y } = blanco.pos;
        const golpe: Golpe = { dano: 0.13, texto: "La tierra se abrió abajo tuyo.", estilo: "tierra" };
        avisar(a, { tipo: "rect", x1: a.caja.x1, y1: y, x2: a.caja.x2, y2: y }, 900, golpe);
        avisar(a, { tipo: "rect", x1: x, y1: a.caja.y1, x2: x, y2: a.caja.y2 }, 900, golpe);
        yield 620;
    }
    yield 500;
}

// Se van cada uno a una punta y se curan uno al otro hasta que alguien les corta la soga.
function* separados(a: Arena): Guion {
    const uno = npcDe(a, "jefe");
    const otro = npcDe(a, "otro");
    const medio = centro(a);
    const lados = mezclar([-9, 9]);
    a.datos.cortes = 0;
    yield* aparecer(a, uno, { x: medio.x + lados[0], y: medio.y - 6 }, 240);
    yield* aparecer(a, otro, { x: medio.x + lados[1], y: medio.y + 5 }, 240);
    a.datos.curando = true;
    paquete(a, "lazo", { a: Number(uno.id), b: Number(otro.id), activo: true, estilo: "cura" });
    avisoTexto(a, "¡Se están curando! Golpeá a cualquiera de los dos.");
    const fin = Date.now() + 7_000;
    while (Date.now() < fin && a.datos.cortes < 3) {
        a.vida.actual = Math.min(a.vida.max * (a.vida.piso > a.vida.max * 0.5 ? 1 : a.vida.piso > a.vida.max * 0.2 ? 0.66 : 0.33), a.vida.actual + a.vida.max * 0.004);
        getDungeons().broadcastNpcVitals(uno);
        yield 300;
    }
    a.datos.curando = false;
    paquete(a, "lazo", { a: Number(uno.id), b: Number(otro.id), activo: false });
    if (a.datos.cortes >= 3) {
        avisoTexto(a, "¡Se cortó la soga! Están mareados.");
        paquete(a, "mareo", { ids: [Number(uno.id), Number(otro.id)], ms: 2_600 });
        yield 2_600;
    } else yield 300;
}

// --- La Duquesa de Vidrio ---

const ESPEJOS: Pos[] = [{ x: 42, y: 31 }, { x: 58, y: 31 }, { x: 37, y: 39 }, { x: 63, y: 39 }, { x: 42, y: 47 }, { x: 58, y: 47 }];
const espejosVivos = (a: Arena) => ESPEJOS.map((_, i) => npcDe(a, `espejo${i}`)).filter(Boolean);

function* guionDuquesa(a: Arena): Guion {
    const npc = npcDe(a, "jefe");
    etapa(a, 0.6);
    a.vida.protegida = "El golpe rebota: los espejos la cuidan. Rompelos primero.";
    yield 700;
    hablar(a, npc, "¡Un invitado! ¿Y de qué lado viene?");
    yield 1_300;
    // Primera etapa: salta de espejo en espejo y los usa para tirar luz.
    while (espejosVivos(a).length) {
        const destino = elegir(espejosVivos(a));
        yield* aparecer(a, npc, { x: destino.pos.x, y: destino.pos.y + 2 }, 240);
        const blanco = cercano(a, npc.pos);
        if (blanco) {
            mirar(a, npc, blanco.pos);
            gesto(a, npc);
            // Cada espejo tira un rayo; con menos espejos, tira más veces.
            const tandas = espejosVivos(a).length <= 3 ? 2 : 1;
            for (let i = 0; i < tandas; i++) {
                const apunta = cercano(a, npc.pos)?.pos ?? blanco.pos;
                for (const espejo of mezclar(espejosVivos(a)).slice(0, 4)) {
                    const fin = recta(espejo.pos, apunta, 34);
                    avisar(a, { tipo: "linea", x1: espejo.pos.x, y1: espejo.pos.y, x2: fin.x, y2: fin.y, ancho: 0.7 }, 950, { dano: 0.11, texto: "Te cortó la luz de un espejo.", estilo: "vidrio" });
                }
                yield 1_150;
            }
        }
        yield* esperar(() => !vars.npcs?.[destino.id], 900);
    }
    a.vida.protegida = null;
    hablar(a, npc, "¡Mis espejos! ¡Así no me puedo ver!");
    avisoTexto(a, "¡Sin espejos no tiene quién la cuide!");
    paquete(a, "mareo", { ids: [Number(npc.id)], ms: 3_500 });
    yield* esperar(() => enPiso(a), 3_500);
    // El vals: gira hacia el jugador dejando cortes en cruz.
    while (!enPiso(a)) {
        yield* caminar(a, npc, () => cercano(a, npc.pos)?.pos ?? null, { cada: 210, parar: 2, ms: 1_800 });
        const en = { ...npc.pos };
        gesto(a, npc);
        avisar(a, { tipo: "circulo", ...en, r: 2.6 }, 700, { dano: 0.15, texto: "La Duquesa te cortó bailando.", empuja: 2, estilo: "vidrio" });
        for (const [dx, dy] of [[1, 1], [1, -1]]) avisar(a, { tipo: "linea", x1: en.x - dx * 8, y1: en.y - dy * 8, x2: en.x + dx * 8, y2: en.y + dy * 8, ancho: 1 }, 1_000, { dano: 0.1, texto: "Te alcanzó una astilla.", estilo: "vidrio" });
        yield* esperar(() => enPiso(a), 1_900);
    }
    // Segunda etapa: se rompe en esquirlas. Solo la de verdad tiene sombra.
    hablar(a, npc, "¿Cuál soy? Yo tampoco sé.");
    yield 900;
    etapa(a, 0);
    avisoTexto(a, "Se partió en pedazos. Fijate cuál hace sombra en el piso.");
    a.datos.umbral = fraccion(a);
    let tanda = 0;
    while (!enPiso(a)) {
        repartirEsquirlas(a);
        a.datos.umbral = fraccion(a) - 0.12;
        const inicio = Date.now();
        while (!enPiso(a) && fraccion(a) > a.datos.umbral && Date.now() - inicio < 9_000) {
            const apurada = fraccion(a) < 0.3;
            // Lluvia de vidrio, siempre con una abajo del jugador.
            const blanco = cercano(a, npc.pos);
            // Una tanda de cada dos: en la otra hay lugar para pegar.
            const puntos = blanco && tanda++ % 2 === 0 ? [{ ...blanco.pos }] : [];
            while (puntos.length < (apurada ? 7 : 5)) puntos.push({ x: Math.round(azar(a.caja.x1, a.caja.x2)), y: Math.round(azar(a.caja.y1, a.caja.y2)) });
            for (const punto of puntos) avisar(a, { tipo: "circulo", ...punto, r: 1.4 }, 950, { dano: 0.12, texto: "Te cayó un vidrio encima.", estilo: "vidrio" });
            for (const papel of a.datos.esquirlas as string[]) {
                const esquirla = npcDe(a, papel);
                const user = esquirla ? cercano(a, esquirla.pos) : null;
                if (esquirla && user) paso(a, esquirla, user.pos);
            }
            yield* esperar(() => enPiso(a) || fraccion(a) <= a.datos.umbral, apurada ? 850 : 1_150);
        }
    }
    yield* vencido(a);
}

function repartirEsquirlas(a: Arena) {
    const npc = npcDe(a, "jefe");
    const medio = centro(a);
    const puntos = mezclar([{ x: -8, y: -5 }, { x: 8, y: -5 }, { x: -8, y: 5 }, { x: 8, y: 5 }, { x: 0, y: -7 }, { x: 0, y: 7 }]).slice(0, 4);
    a.datos.esquirlas = ["jefe", "falsa0", "falsa1", "falsa2"];
    cambiarCuerpo(a, npc, vars.datNpc?.[NPC.esquirla]?.idBody ?? npc.idBody);
    puntos.forEach((punto, i) => {
        const en = libreCerca(a, { x: medio.x + punto.x, y: medio.y + punto.y });
        if (i === 0) {
            paquete(a, "brillo", { ...npc.pos, estilo: "vidrio" });
            mover(a, npc, en);
        } else {
            // Mismo nombre y misma vida que la de verdad: solo la sombra la delata.
            const falsa = poner(a, `falsa${i - 1}`, NPC.esquirla, en, { nameCharacter: npc.nameCharacter, name: npc.name, hp: a.vida.actual, maxHp: a.vida.max });
            if (falsa) ligarFalsa(a, falsa);
        }
        paquete(a, "brillo", { ...en, estilo: "vidrio" });
    });
    paquete(a, "sombra", { id: Number(npc.id) });
}

// Una copia tiene la vida del jefe a la vista, pero no se la puede bajar.
function ligarFalsa(a: Arena, npc: any) {
    npc.maxHp = a.vida.max;
    npc.falsa = true;
    Object.defineProperty(npc, "hp", { configurable: true, enumerable: true, get: () => Math.max(1, a.vida.actual), set: () => {} });
}

// Le pegó a una copia: estalla.
function estallar(a: Arena, papel: string, texto: string) {
    const falsa = npcDe(a, papel);
    if (!falsa || falsa.estalla) return;
    falsa.estalla = true;
    avisar(a, { tipo: "circulo", x: falsa.pos.x, y: falsa.pos.y, r: 1.9 }, 480, {
        dano: 0.13,
        texto,
        estilo: "vidrio",
        alCaer: () => {
            sonido(a, falsa.pos, SONIDO.romper);
            quitar(a, papel);
        },
    });
}

// --- El Faraón de Arena Negra ---

const PILARES: Pos[] = [{ x: 41, y: 33 }, { x: 59, y: 33 }, { x: 41, y: 45 }, { x: 59, y: 45 }, { x: 50, y: 48 }];

// Los pilares: 2 = entero, 1 = rajado, 0 = roto.
function levantarPilares(a: Arena) {
    a.datos.pilares = PILARES.map(() => 2);
    PILARES.forEach((punto, i) => {
        // Si hay alguien justo ahí, espera al próximo levantamiento.
        if (!libre(a, punto.x, punto.y)) a.datos.pilares[i] = 0;
        else getDungeons().setShrineObject(a.mapId, punto.x, punto.y, OBJETO.pilar, true);
    });
}

function gastarPilar(a: Arena, i: number) {
    if (!a.datos.pilares[i]) return;
    a.datos.pilares[i]--;
    const punto = PILARES[i];
    const roto = !a.datos.pilares[i];
    getDungeons().setShrineObject(a.mapId, punto.x, punto.y, roto ? OBJETO.pilarRoto : OBJETO.pilarRajado, !roto);
    sonido(a, punto, SONIDO.romper);
}

function* guionFaraon(a: Arena): Guion {
    const npc = npcDe(a, "jefe");
    etapa(a, 0.7);
    yield 800;
    hablar(a, npc, "Tres mil años sin que nadie golpee la puerta.");
    yield 1_400;
    let vuelta = 0;
    for (;;) {
        if (enPiso(a)) {
            const parte = fraccion(a);
            if (parte < 0.05) break;
            hablar(a, npc, parte > 0.5 ? "La arena se acuerda de vos." : "¡No me saques de acá! ¡No sabés lo que hay abajo!");
            for (let i = 0; i < 2; i++) {
                const guardia = poner(a, `guardia${i}`, NPC.momiaNegra, { x: npc.pos.x + (i ? 4 : -4), y: npc.pos.y + 2 });
                if (guardia) guardia.customMotion = false;
            }
            etapa(a, parte > 0.5 ? 0.35 : 0);
            temblor(a, 600, 5);
            yield 700;
        }
        vuelta++;
        const parte = fraccion(a);
        if (parte <= 0.7 && vuelta % 3 === 0) {
            yield* tormenta(a, npc, parte < 0.35);
            continue;
        }
        if (vuelta % 2 === 0) {
            yield* enterrarse(a, npc, parte < 0.35 ? 3 : parte < 0.7 ? 2 : 1);
            continue;
        }
        yield* caminar(a, npc, () => cercano(a, npc.pos)?.pos ?? null, { cada: 360, parar: 2, ms: 2_800 });
        const blanco = cercano(a, npc.pos);
        if (!blanco) {
            yield 300;
            continue;
        }
        mirar(a, npc, blanco.pos);
        gesto(a, npc);
        avisar(a, { tipo: "circulo", x: npc.pos.x, y: npc.pos.y, r: 2.8 }, 800, { dano: 0.17, texto: "El Faraón te aplastó con un puño de arena.", empuja: 3, estilo: "arena" });
        yield 950;
        if (parte < 0.7) {
            // Tres surcos de arena que salen de él.
            const base = Math.atan2(blanco.pos.y - npc.pos.y, blanco.pos.x - npc.pos.x);
            for (const giro of [-0.45, 0, 0.45]) {
                avisar(a, { tipo: "linea", x1: npc.pos.x, y1: npc.pos.y, x2: npc.pos.x + Math.cos(base + giro) * 16, y2: npc.pos.y + Math.sin(base + giro) * 16, ancho: 1.3 }, 850, { dano: 0.12, texto: "Te agarró un surco de arena.", estilo: "arena" });
            }
        }
        yield* esperar(() => enPiso(a), 1_600);
    }
    yield* vencido(a);
}

// Se mete en la arena, persigue por abajo y sale con todo.
function* enterrarse(a: Arena, npc: any, veces: number): Guion {
    cambiarCuerpo(a, npc, CUERPO.faraonEnterrado);
    yield 420;
    mostrar(a, npc, false, 200);
    for (let i = 0; i < veces; i++) {
        const fin = Date.now() + (i ? 900 : 1_600);
        while (Date.now() < fin) {
            const blanco = cercano(a, npc.pos);
            if (blanco) paso(a, npc, blanco.pos);
            paquete(a, "brillo", { ...npc.pos, estilo: "arena" });
            yield 150;
        }
        const en = { ...(cercano(a, npc.pos)?.pos ?? npc.pos) };
        avisar(a, { tipo: "circulo", ...en, r: 2.4 }, 750, { dano: 0.18, texto: "El Faraón salió de la arena abajo tuyo.", empuja: 2, estilo: "arena" });
        yield 750;
        mover(a, npc, libreCerca(a, en, npc.id));
        temblor(a, 300, 4);
        if (i < veces - 1) continue;
        cambiarCuerpo(a, npc, CUERPO.faraon);
        mostrar(a, npc, true, 150);
        paquete(a, "mareo", { ids: [Number(npc.id)], ms: 1_800 });
        yield* esperar(() => enPiso(a), 1_800);
    }
}

function* tormenta(a: Arena, npc: any, dobles: boolean): Guion {
    const cx = centro(a);
    yield* aparecer(a, npc, { x: cx.x, y: a.caja.y1 + 3 }, 240);
    a.vida.protegida = "La tormenta lo tapa: esperá a que pase.";
    const lados = dobles ? mezclar([1, -1]) : [elegir([1, -1])];
    for (const dir of lados) {
        // Sin pilares no habría dónde cubrirse: los levanta antes de cada tormenta.
        if ((a.datos.pilares as number[]).filter(Boolean).length < 2) {
            hablar(a, npc, "Levántense.");
            PILARES.forEach((punto) => getDungeons().setShrineObject(a.mapId, punto.x, punto.y, 0, false));
            levantarPilares(a);
            temblor(a, 500, 4);
            yield 900;
        }
        // El reparo: hasta tres baldosas detrás del pilar, del lado contrario al viento.
        const enteros = PILARES.filter((_, i) => a.datos.pilares[i] > 0);
        const cubre = (pos: Pos) => enteros.some((p) => Math.abs(pos.y - p.y) <= 1 && (pos.x - p.x) * dir >= 1 && (pos.x - p.x) * dir <= 3);
        avisoTexto(a, `¡Tormenta de arena desde el ${dir > 0 ? "oeste" : "este"}! Ponete detrás de un pilar.`);
        for (const p of enteros) {
            avisar(a, { tipo: "rect", x1: Math.min(p.x + dir, p.x + dir * 3), y1: p.y - 1, x2: Math.max(p.x + dir, p.x + dir * 3), y2: p.y + 1 }, 2_600, { dano: 0, texto: "", estilo: "refugio", queda: 3_000 });
        }
        gesto(a, npc);
        paquete(a, "viento", { dir, ms: 5_600, estilo: "arena", espera: 2_600 });
        yield 2_600;
        for (let i = 0; i < 5; i++) {
            for (const user of jugadores(a)) pegar(user, { dano: 0.1, texto: "La arena te lastima: buscá reparo.", refugio: cubre }, { x: user.pos.x - dir, y: user.pos.y });
            yield 600;
        }
        PILARES.forEach((_, i) => gastarPilar(a, i));
        yield 500;
    }
    a.vida.protegida = null;
    paquete(a, "mareo", { ids: [Number(npc.id)], ms: 2_800 });
    yield* esperar(() => enPiso(a), 2_800);
}

// --- Nairod ---

const FORMAS = [
    { nombre: "Nairod", npc: "nairod" as const, etapas: [0.5] },
    { nombre: "Tu reflejo", npc: "reflejo" as const, etapas: [0.6, 0.25] },
    { nombre: "El Coloso de Xin", npc: "coloso" as const, etapas: [0.66, 0.33] },
    { nombre: "El Dragón del Reverso", npc: "dragon" as const, etapas: [0.66, 0.33] },
];
// Las antorchas de la plaza de la fuente (server/mazmorras/h_fuente).
const ANTORCHAS: Pos[] = [{ x: 37, y: 43 }, { x: 63, y: 43 }, { x: 37, y: 59 }, { x: 63, y: 59 }];

function armarNairod(a: Arena) {
    const forma = FORMAS[a.fase] ?? FORMAS[0];
    a.nombre = forma.nombre;
    a.etapas = forma.etapas;
    const medio = centro(a);
    const user = jugadores(a)[0] ?? jugadoresDelMapa(a)[0];
    // El reflejo sale con el cuerpo, la cara y las cosas del jugador.
    const aspecto = a.fase === 1 && user ? { idBody: user.idBody, idHead: user.idHead, idWeapon: user.idWeapon ?? 0, idShield: user.idShield ?? 0, idHelmet: user.idHelmet ?? 0, nameCharacter: String(user.nameCharacter ?? "Vos").split("").reverse().join("").toLowerCase().replace(/^./, (letra) => letra.toUpperCase()) } : {};
    const npc = poner(a, "jefe", NPC[forma.npc], { x: medio.x, y: medio.y - 6 }, aspecto);
    if (!npc) return;
    vidaNueva(a, Number(npc.maxHp));
    ligar(a, npc);
}

const jugadoresDelMapa = (a: Arena): Jugador[] => (Object.values(vars.personajes ?? {}) as Jugador[]).filter((user) => user && Number(user.map) === a.mapId);

function* guionNairod(a: Arena): Guion {
    for (;;) {
        // Se armó mientras el jugador estaba muerto: el reflejo quedó con cara de fantasma.
        const user = jugadores(a)[0];
        if (a.fase === 1 && user && Number(npcDe(a, "jefe")?.idBody) !== Number(user.idBody)) armarNairod(a);
        const npc = npcDe(a, "jefe");
        yield 600;
        if (a.fase === 0) yield* nairodHumano(a, npc);
        else if (a.fase === 1) yield* nairodReflejo(a, npc);
        else if (a.fase === 2) yield* nairodColoso(a, npc);
        else {
            yield* nairodDragon(a, npc);
            yield* vencido(a);
            return;
        }
        yield* transformarse(a);
    }
}

function* transformarse(a: Arena): Guion {
    const npc = npcDe(a, "jefe");
    limpiarPiso(a);
    pantalla(a, "normal");
    for (const hilo of [...a.hilos]) if (hilo.nombre !== "principal") cortar(a, hilo.nombre);
    a.vida.protegida = "Se está transformando.";
    const frases = ["Si nadie tiene mi cara… me quedo con la tuya.", "Una cara no alcanza. Voy a usar la ciudad entera.", "¡Entonces que no quede ninguno de los dos lados!"];
    hablar(a, npc, frases[a.fase] ?? "");
    temblor(a, 1_800, 6);
    paquete(a, "brillo", { ...npc.pos, estilo: "reverso", grande: true });
    yield 1_800;
    pantalla(a, "destello", 700);
    yield 200;
    peleas.nairod.limpiar?.(a);
    quitarTodo(a);
    a.fase++;
    a.datos = {};
    for (const user of jugadoresDelMapa(a)) getStory().guardarFase(user, a.fase);
    armarNairod(a);
    yield 900;
}

// Primera forma: rayos que se le devuelven con el Campo de Protección.
function* nairodHumano(a: Arena, npc: any): Guion {
    const FLOTA = "La sombra lo envuelve: devolvele un rayo con el Campo de Protección, o esperá a que baje.";
    etapa(a, 0.5);
    a.vida.protegida = FLOTA;
    paquete(a, "vuela", { id: Number(npc.id), alto: 14 });
    hablar(a, npc, "Vení. Asomate. A ver si a vos te contesta.");
    yield 1_200;
    let tandas = 0;
    a.datos.derribado = false;
    while (fraccion(a) > 0.02) {
        if (enPiso(a) && a.vida.piso > 1) {
            hablar(a, npc, "¿Sabés cuántas veces dije mi nombre al revés?");
            etapa(a, 0);
            yield 600;
        }
        tandas++;
        const furia = fraccion(a) < 0.5;
        const medio = centro(a);
        yield* aparecer(a, npc, elegir([{ x: medio.x - 9, y: medio.y - 6 }, { x: medio.x + 9, y: medio.y - 6 }, { x: medio.x, y: medio.y - 8 }, { x: medio.x - 9, y: medio.y + 4 }, { x: medio.x + 9, y: medio.y + 4 }]), 220);
        if (tandas % 2 === 0) {
            // Manos de sombra que salen del piso, una atrás de la otra.
            for (let i = 0; i < (furia ? 6 : 4); i++) {
                const blanco = cercano(a, npc.pos);
                if (blanco) avisar(a, { tipo: "circulo", ...blanco.pos, r: 1.5 }, 700, { dano: 0.13, texto: "Una mano de sombra te agarró.", estilo: "reverso" });
                yield 420;
            }
            yield 500;
        } else {
            const rayos = furia ? 4 : 3;
            for (let i = 0; i < rayos && !a.datos.derribado; i++) {
                const blanco = cercano(a, npc.pos);
                if (!blanco) break;
                mirar(a, npc, blanco.pos);
                gesto(a, npc);
                paquete(a, "carga", { id: Number(npc.id), ms: 520, estilo: "reverso" });
                yield 520;
                const apunta = cercano(a, npc.pos)?.pos ?? blanco.pos;
                tirar(a, { ...npc.pos }, { ...apunta }, {
                    msPorBaldosa: furia ? 80 : 100,
                    alcance: 26,
                    estilo: "reverso",
                    golpe: { dano: 0.15, texto: "Te pegó un rayo de Nairod." },
                    alRebotar: () => {
                        lanzar(a, "devuelto", rayoDevuelto(a, npc));
                    },
                });
                yield* esperar(() => a.datos.derribado, 800);
            }
            yield* esperar(() => a.datos.derribado, 900);
        }
        if (a.datos.derribado || tandas % 3 === 0) {
            // En el piso: le entra todo.
            a.vida.protegida = null;
            paquete(a, "vuela", { id: Number(npc.id), alto: 0 });
            if (!a.datos.derribado) avisoTexto(a, "Nairod bajó a tomar aire. ¡Ahora!");
            const ms = a.datos.derribado ? 4_000 : 3_000;
            paquete(a, "mareo", { ids: [Number(npc.id)], ms });
            yield* esperar(() => enPiso(a), ms);
            a.datos.derribado = false;
            a.vida.protegida = FLOTA;
            paquete(a, "vuela", { id: Number(npc.id), alto: 14 });
        }
    }
}

function* rayoDevuelto(a: Arena, npc: any): Guion {
    yield 420;
    if (!npcDe(a, "jefe")) return;
    lastimarJefe(a, npc, 0.12);
    sonido(a, npc.pos, SONIDO.explosion);
    a.datos.derribado = true;
    avisoTexto(a, "¡Le devolviste el rayo!");
}

// Primera transformación: tu reflejo. Se mueve como vos, pero dado vuelta.
const espejado = (a: Arena, pos: Pos, modo: "real" | "alto" | "cruz"): Pos => {
    const medio = centro(a);
    return limitar(a, { x: modo === "alto" ? pos.x : 2 * medio.x - pos.x, y: modo === "real" ? pos.y : 2 * medio.y - pos.y });
};

function* imitar(a: Arena, papel: string, modo: "real" | "alto" | "cruz"): Guion {
    for (;;) {
        const npc = npcDe(a, papel);
        const user = npc ? cercano(a, npc.pos) : null;
        if (npc && user && !a.datos.quieto) {
            const destino = espejado(a, user.pos, modo);
            if (npc.pos.x !== destino.x || npc.pos.y !== destino.y) paso(a, npc, destino);
            else mirar(a, npc, user.pos);
        }
        yield 175;
    }
}

function estocada(a: Arena, npc: any, ms: number) {
    const user = cercano(a, npc.pos);
    if (!user) return;
    const fin = recta(npc.pos, user.pos, distancia(npc.pos, user.pos) + 6);
    avisar(a, { tipo: "linea", x1: npc.pos.x, y1: npc.pos.y, x2: fin.x, y2: fin.y, ancho: 1.1 }, ms, { dano: 0.14, texto: "Tu reflejo te pegó con tu propia mano.", estilo: "vidrio" });
    gesto(a, npc);
}

function* nairodReflejo(a: Arena, npc: any): Guion {
    etapa(a, 0.6);
    hablar(a, npc, "¿Así se siente que te esperen?");
    lanzar(a, "imita", imitar(a, "jefe", "real"));
    yield 1_200;
    let golpes = 0;
    while (!enPiso(a)) {
        golpes++;
        estocada(a, npc, 850);
        yield* esperar(() => enPiso(a), 1_500);
        if (golpes % 3) continue;
        // Cruza el espejo y cae al lado.
        const user = cercano(a, npc.pos);
        if (!user) continue;
        a.datos.quieto = true;
        const en = { ...user.pos };
        avisar(a, { tipo: "circulo", ...en, r: 2 }, 800, { dano: 0.16, texto: "Tu reflejo salió del piso.", empuja: 2, estilo: "vidrio" });
        yield* aparecer(a, npc, en, 380);
        yield* esperar(() => enPiso(a), 1_400);
        a.datos.quieto = false;
    }
    // Se divide: el de verdad es el que se mueve como en un espejo; los otros copian mal.
    hablar(a, npc, "¿Y ahora? ¿Cuál de todos sos?");
    avisoTexto(a, "Hay tres. El de verdad se mueve como en un espejo: vos a la izquierda, él a la derecha.");
    etapa(a, 0.25);
    yield 700;
    const copias = [["copia0", "alto"], ["copia1", "cruz"]] as const;
    a.datos.copias = {} as Record<string, number>;
    while (!enPiso(a)) {
        for (const [papel, modo] of copias) {
            if (npcDe(a, papel) || Date.now() < Number(a.datos.copias[papel] ?? 0)) continue;
            const copia = poner(a, papel, NPC.reflejo, espejado(a, cercano(a, npc.pos)?.pos ?? centro(a), modo), { idBody: npc.idBody, idHead: npc.idHead, idWeapon: npc.idWeapon, idShield: npc.idShield, idHelmet: npc.idHelmet, nameCharacter: npc.nameCharacter });
            if (!copia) continue;
            ligarFalsa(a, copia);
            lanzar(a, `imita:${papel}`, imitar(a, papel, modo));
        }
        for (const papel of mezclar(["jefe", "copia0", "copia1"])) {
            const quien = npcDe(a, papel);
            if (quien) estocada(a, quien, 900);
            yield* esperar(() => enPiso(a), 420);
        }
        yield* esperar(() => enPiso(a), 1_100);
    }
    for (const [papel] of copias) {
        cortar(a, `imita:${papel}`);
        quitar(a, papel);
    }
    // Apaga las luces: sin luz no tiene cuerpo.
    const OSCURO = "En la oscuridad no hay reflejo: prendé una antorcha con el Polvo mágico.";
    hablar(a, npc, "Sin luz no hay reflejo. Ni el tuyo.");
    etapa(a, 0);
    while (!enPiso(a)) {
        a.datos.luz = false;
        for (const punto of ANTORCHAS) getDungeons().apagarAntorcha(a.mapId, punto.x, punto.y);
        pantalla(a, "oscuro");
        a.vida.protegida = OSCURO;
        avisoTexto(a, "Se apagó todo. Prendé una antorcha con el Polvo mágico.");
        const inicio = Date.now();
        while (!a.datos.luz && Date.now() - inicio < 40_000) {
            estocada(a, npc, 950);
            yield* esperar(() => a.datos.luz, 1_500);
        }
        pantalla(a, "normal");
        // Con una que se prenda se prenden todas: mientras dura el golpe se ve la sala entera.
        for (const punto of ANTORCHAS) getDungeons().lightTorch(a.mapId, punto.x, punto.y);
        a.datos.quieto = true;
        // Donde hay luz hay reflejo: aparece al lado de quien la prendió, del lado del medio, y se le puede pegar enseguida.
        const cerca = cercano(a, npc.pos)?.pos;
        if (cerca) yield* aparecer(a, npc, limitar(a, { x: cerca.x + (cerca.x < centro(a).x ? 2 : -2), y: cerca.y + 1 }), 260);
        a.vida.protegida = null;
        avisoTexto(a, "¡La luz lo trajo y lo dejó quieto!");
        paquete(a, "mareo", { ids: [Number(npc.id)], ms: 6_000 });
        yield* esperar(() => enPiso(a), 6_000);
        a.datos.quieto = false;
    }
    for (const punto of ANTORCHAS) getDungeons().lightTorch(a.mapId, punto.x, punto.y);
}

// Segunda transformación: el Coloso, hecho de casas.
const PLACAS = 3;
const CUBIERTO = "Las casas lo cubren: arrancale las placas con el Gancho o con una bomba.";

function* nairodColoso(a: Arena, npc: any): Guion {
    etapa(a, 0.66);
    a.vida.protegida = CUBIERTO;
    a.datos.placas = PLACAS;
    hablar(a, npc, "TODAS LAS VENTANAS SON MÍAS.");
    temblor(a, 900, 8);
    yield 1_200;
    avisoTexto(a, "Las casas lo cubren. El Gancho arranca placas, y las ondas del pisotón se saltan con la Pluma.");
    let vuelta = 0;
    while (fraccion(a) > 0.02) {
        if (a.datos.placas <= 0) {
            // El núcleo a la vista.
            limpiarPiso(a);
            cambiarCuerpo(a, npc, CUERPO.colosoNucleo);
            a.vida.protegida = null;
            temblor(a, 700, 7);
            avisoTexto(a, "¡Se le ve el corazón! ¡Pegale!");
            yield* esperar(() => enPiso(a), 7_500);
            if (enPiso(a) && a.vida.piso <= 1) return;
            if (enPiso(a)) etapa(a, fraccion(a) > 0.5 ? 0.33 : 0);
            cambiarCuerpo(a, npc, CUERPO.coloso);
            a.vida.protegida = CUBIERTO;
            a.datos.placas = PLACAS;
            hablar(a, npc, "HAY MÁS CASAS. SIEMPRE HAY MÁS CASAS.");
            temblor(a, 500, 6);
            yield 900;
        }
        vuelta++;
        const furia = fraccion(a) <= 0.67;
        const final = fraccion(a) <= 0.34;
        const roto = () => a.datos.placas <= 0;
        const ataque = vuelta % 4;
        if (ataque === 1 || ataque === 3) {
            yield* caminar(a, npc, () => cercano(a, npc.pos)?.pos ?? null, { cada: 520, parar: 4, ms: 2_600 });
            // Pisotón: una onda que se salta (dos o tres más adelante).
            gesto(a, npc);
            const ondas = final ? 3 : furia ? 2 : 1;
            avisar(a, { tipo: "circulo", x: npc.pos.x, y: npc.pos.y, r: 2.6 }, 900, { dano: 0.2, texto: "El Coloso te pisó.", empuja: 2, estilo: "piedra" });
            yield 900;
            for (let i = 0; i < ondas; i++) {
                temblor(a, 350, 7);
                sonido(a, npc.pos, SONIDO.explosion);
                onda(a, { ...npc.pos }, 105, 20, { dano: 0.13, texto: "Te alcanzó la onda: saltala con la Pluma.", salta: true, estilo: "piedra" });
                yield* esperar(roto, 850);
            }
            yield* esperar(roto, 900);
        } else if (ataque === 2) {
            // Llueven casas.
            hablar(a, npc, "NADIE VIVE ACÁ.");
            for (let i = 0; i < (final ? 4 : 3); i++) {
                const blanco = cercano(a, npc.pos);
                const puntos = [blanco ? { ...blanco.pos } : centro(a)];
                while (puntos.length < 5) puntos.push({ x: Math.round(azar(a.caja.x1 + 1, a.caja.x2 - 1)), y: Math.round(azar(a.caja.y1 + 1, a.caja.y2 - 1)) });
                for (const punto of puntos) avisar(a, { tipo: "circulo", ...punto, r: 1.7 }, 1_100, { dano: 0.15, texto: "Te cayó una casa encima.", estilo: "piedra", empuja: 1 });
                yield* esperar(roto, 780);
            }
            temblor(a, 500, 5);
            yield* esperar(roto, 700);
        } else {
            // Barrido: medio terreno, y enseguida el otro medio.
            const medio = centro(a);
            const primero = (cercano(a, npc.pos)?.pos.x ?? medio.x) <= medio.x ? -1 : 1;
            for (const lado of final ? [primero, -primero] : [primero]) {
                gesto(a, npc);
                avisoTexto(a, `¡Barre el lado ${lado < 0 ? "izquierdo" : "derecho"}!`);
                avisar(a, { tipo: "rect", x1: lado < 0 ? a.caja.x1 : medio.x, y1: a.caja.y1, x2: lado < 0 ? medio.x : a.caja.x2, y2: a.caja.y2 }, 1_700, { dano: 0.24, texto: "El Coloso te barrió con el brazo.", estilo: "piedra" });
                yield 1_750;
                temblor(a, 400, 8);
                yield 250;
            }
            yield* esperar(roto, 700);
        }
    }
}

// Tercera transformación: el Dragón del Reverso.
const VUELA = "Vuela fuera de tu alcance: esquivá hasta que baje, o bajalo con tres flechas.";

function* nairodDragon(a: Arena, npc: any): Guion {
    etapa(a, 0.66);
    a.datos.flechas = 0;
    hablar(a, npc, "¡MIREN! ¡AHORA SÍ ME VEN TODOS!");
    const medio = centro(a);
    let vuelta = 0;
    const despegar = () => {
        a.vida.protegida = VUELA;
        a.datos.flechas = 0;
        cambiarCuerpo(a, npc, CUERPO.dragon);
        paquete(a, "vuela", { id: Number(npc.id), alto: 46 });
    };
    despegar();
    yield 1_500;
    const bajado = () => a.datos.flechas >= 3;
    while (!enPiso(a) || a.vida.piso > 1) {
        if (enPiso(a)) {
            const parte = fraccion(a);
            etapa(a, parte > 0.5 ? 0.33 : 0);
            hablar(a, npc, parte > 0.5 ? "¡ARRIBA ES ABAJO!" : "¡NO HAY OTRO LADO!");
        }
        const parte = fraccion(a);
        const ataques: Array<(a: Arena, npc: any, parte: number, bajado: () => boolean) => Guion> = [aliento, pasada, alas, reverso];
        const cantidad = parte > 0.66 ? 2 : 3;
        for (let i = 0; i < cantidad && !bajado(); i++) {
            const ataque = parte > 0.66 ? ataques[(vuelta + i) % 3] : ataques[(vuelta + i) % 4];
            yield* ataque(a, npc, parte, bajado);
        }
        vuelta++;
        // Baja a la plaza.
        limpiarPiso(a);
        pantalla(a, "normal");
        const cerca = bajado() ? npc.pos : { x: medio.x + elegir([-6, 6]), y: medio.y + elegir([-4, 5]) };
        yield* aparecer(a, npc, cerca, 200);
        cambiarCuerpo(a, npc, CUERPO.dragonPosado);
        paquete(a, "vuela", { id: Number(npc.id), alto: 0 });
        temblor(a, 600, 8);
        a.vida.protegida = null;
        avisoTexto(a, bajado() ? "¡Las flechas lo bajaron!" : "¡Bajó a la plaza!");
        const fin = Date.now() + (bajado() ? 6_500 : 5_000);
        while (Date.now() < fin && !enPiso(a)) {
            // Posado también muerde de cerca.
            const blanco = cercano(a, npc.pos);
            if (blanco && lejos(blanco.pos, npc.pos) <= 3) {
                mirar(a, npc, blanco.pos);
                avisar(a, { tipo: "circulo", x: blanco.pos.x, y: blanco.pos.y, r: 1.5 }, 900, { dano: 0.14, texto: "El Dragón te mordió.", empuja: 1, estilo: "reverso" });
            }
            yield* esperar(() => enPiso(a), 1_900);
        }
        if (enPiso(a) && a.vida.piso <= 1) break;
        onda(a, { ...npc.pos }, 90, 12, { dano: 0.08, texto: "Te tiró el aletazo.", salta: true, empuja: 2, estilo: "viento" });
        despegar();
        yield 1_200;
    }
    yield* remate(a, npc);
}

// Franjas de fuego: siempre quedan dos sin quemar.
function* aliento(a: Arena, npc: any, parte: number, bajado: () => boolean): Guion {
    const medio = centro(a);
    yield* aparecer(a, npc, { x: medio.x, y: a.caja.y1 + 2 }, 220);
    const franjas = 5;
    const ancho = Math.ceil((a.caja.x2 - a.caja.x1 + 1) / franjas);
    for (let i = 0; i < (parte < 0.34 ? 4 : 3) && !bajado(); i++) {
        gesto(a, npc);
        const quemadas = mezclar([0, 1, 2, 3, 4]).slice(0, 3);
        for (const franja of quemadas) {
            const x1 = a.caja.x1 + franja * ancho;
            avisar(a, { tipo: "rect", x1, y1: a.caja.y1, x2: Math.min(a.caja.x2, x1 + ancho - 1), y2: a.caja.y2 }, parte < 0.34 ? 1_050 : 1_300, { dano: 0.13, texto: "Te quemó el aliento del Dragón.", estilo: "fuego", queda: 900, alCaer: () => sonido(a, npc.pos, SONIDO.fuego) });
        }
        yield* esperar(bajado, parte < 0.34 ? 2_050 : 2_400);
    }
}

// Cruza la plaza de lado a lado.
function* pasada(a: Arena, npc: any, parte: number, bajado: () => boolean): Guion {
    for (let i = 0; i < (parte < 0.34 ? 3 : 2) && !bajado(); i++) {
        const y = Math.round(cercano(a, npc.pos)?.pos.y ?? centro(a).y);
        const dir = elegir([1, -1]);
        yield* aparecer(a, npc, { x: dir > 0 ? a.caja.x1 : a.caja.x2, y }, 200);
        avisar(a, { tipo: "rect", x1: a.caja.x1, y1: y - 1, x2: a.caja.x2, y2: y + 1 }, 1_000, { dano: 0, texto: "", estilo: "reverso" });
        yield 1_000;
        paquete(a, "vuela", { id: Number(npc.id), alto: 16 });
        const tocados = new Set<string>();
        for (let x = npc.pos.x; dir > 0 ? x <= a.caja.x2 : x >= a.caja.x1; x += dir) {
            mover(a, npc, { x, y });
            for (const user of jugadores(a)) {
                if (tocados.has(String(user.id)) || Math.abs(user.pos.x - x) > 1 || Math.abs(user.pos.y - y) > 1) continue;
                tocados.add(String(user.id));
                pegar(user, { dano: 0.17, texto: "El Dragón te llevó por delante.", empuja: 2, hacia: { x: 0, y: user.pos.y >= y ? 1 : -1 } }, npc.pos);
            }
            yield 60;
        }
        paquete(a, "vuela", { id: Number(npc.id), alto: 46 });
        yield 350;
    }
}

// Viento hacia el vacío. El Campo de Protección de frente lo aguanta.
function* alas(a: Arena, npc: any, _parte: number, bajado: () => boolean): Guion {
    const medio = centro(a);
    const dir = elegir([1, -1]);
    yield* aparecer(a, npc, { x: dir > 0 ? a.caja.x1 + 1 : a.caja.x2 - 1, y: medio.y }, 220);
    mirar(a, npc, medio);
    avisoTexto(a, "¡Aletea! Caminá contra el viento o cubrite de frente con el Campo de Protección.");
    paquete(a, "viento", { dir, ms: 4_800, estilo: "viento", espera: 700 });
    yield 700;
    const fin = Date.now() + 4_100;
    let rafaga = 0;
    while (Date.now() < fin && !bajado()) {
        for (const user of jugadores(a)) {
            if (getTools().mirrorBlocks(user, { x: dir, y: 0 })) continue;
            getMotion().push(user, { x: dir, y: 0 }, 1);
        }
        if (++rafaga % 3 === 0) {
            const blanco = cercano(a, npc.pos);
            if (blanco) tirar(a, { x: npc.pos.x, y: blanco.pos.y }, { x: blanco.pos.x, y: blanco.pos.y }, { msPorBaldosa: 70, alcance: 34, estilo: "pluma", golpe: { dano: 0.08, texto: "Te clavó una escama.", frena: { x: dir, y: 0 } } });
        }
        yield 430;
    }
    yield 300;
}

// Da vuelta el mundo mientras llueve fuego.
function* reverso(a: Arena, npc: any, parte: number, bajado: () => boolean): Guion {
    yield* aparecer(a, npc, { x: centro(a).x, y: a.caja.y1 + 2 }, 220);
    avisoTexto(a, "¡Dio vuelta el mundo!");
    pantalla(a, "vuelta", 6_500);
    yield 900;
    const fin = Date.now() + 5_400;
    while (Date.now() < fin && !bajado()) {
        const blanco = cercano(a, npc.pos);
        const puntos = [blanco ? { ...blanco.pos } : centro(a)];
        while (puntos.length < (parte < 0.34 ? 5 : 4)) puntos.push({ x: Math.round(azar(a.caja.x1, a.caja.x2)), y: Math.round(azar(a.caja.y1, a.caja.y2)) });
        for (const punto of puntos) avisar(a, { tipo: "circulo", ...punto, r: 1.6 }, 1_150, { dano: 0.12, texto: "Te cayó fuego del cielo de Xin.", estilo: "fuego" });
        yield 950;
    }
    pantalla(a, "normal");
}

// El último golpe lo dan los dos: vos y tu reflejo.
function* remate(a: Arena, npc: any): Guion {
    limpiarPiso(a);
    a.vida.protegida = "Ya no le queda nada.";
    cambiarCuerpo(a, npc, CUERPO.dragonPosado);
    paquete(a, "vuela", { id: Number(npc.id), alto: 0 });
    const user = cercano(a, npc.pos);
    if (user) {
        // Al lado, del lado del medio: del otro lado de la sala no se lo vería.
        const alLado = limitar(a, { x: user.pos.x + (user.pos.x < centro(a).x ? 2 : -2), y: user.pos.y });
        const caminante = poner(a, "caminante", NPC.reflejo, alLado, { idBody: user.idBody, idHead: user.idHead, idWeapon: user.idWeapon ?? 0, idShield: user.idShield ?? 0, idHelmet: user.idHelmet ?? 0, nameCharacter: "El Caminante", attackable: 0 });
        if (caminante) {
            paquete(a, "brillo", { ...caminante.pos, estilo: "luz", grande: true });
            yield 700;
            hablar(a, caminante, "Los dos juntos. Vos de tu lado, yo del mío.");
            yield 1_900;
            mirar(a, caminante, npc.pos);
            const desde = { ...caminante.pos };
            for (const origen of [desde, { ...(cercano(a, npc.pos)?.pos ?? user.pos) }]) paquete(a, "tiro", { desde: origen, hasta: { ...npc.pos }, ms: 420, estilo: "luz" });
            yield 420;
        }
    }
    pantalla(a, "destello", 900);
    sonido(a, npc.pos, SONIDO.explosion);
    hablar(a, npc, "¿Había… alguien?");
    yield 1_300;
}

// --- La tabla de peleas ---

const guardarPos = (a: Arena, npc: any) => (a.datos.casa = { ...npc.pos });

// Los dos de la Gruta ya están puestos por el plano; al cortarse la pelea vuelven a su lugar con toda la vida.
function volverACasa(a: Arena) {
    const npc = npcDe(a, "jefe");
    if (!npc) return;
    a.vida.actual = a.vida.max;
    mostrar(a, npc, true, 0);
    if (a.datos.casa) mover(a, npc, a.datos.casa);
    getDungeons().broadcastNpcVitals(npc);
}

const uno = (papelNpc: keyof typeof NPC, dy: number) => (a: Arena) => {
    const medio = centro(a);
    const npc = poner(a, "jefe", NPC[papelNpc], { x: medio.x, y: medio.y + dy });
    if (!npc) return;
    vidaNueva(a, Number(npc.maxHp));
    ligar(a, npc);
};

const peleas: Record<string, Pelea & { etapas?: number[] }> = {
    ...PELEAS_DE_CENIZA,
    tortuga: { nombre: "Tortuga Espinosa", armar: volverACasa, guion: guionTortuga },
    abisal: { nombre: "El Abisal", etapas: [0.6, 0.3], armar: volverACasa, guion: guionAbisal },
    sepulturero: {
        nombre: "El Sepulturero Doble",
        etapas: [0.66, 0.33],
        armar: (a) => {
            const medio = centro(a);
            const primero = poner(a, "jefe", NPC.sepulturero, { x: medio.x - 6, y: medio.y - 3 });
            const segundo = poner(a, "otro", NPC.sepultureroReflejo, { x: medio.x + 6, y: medio.y - 3 });
            if (!primero || !segundo) return;
            vidaNueva(a, Number(primero.maxHp));
            ligar(a, primero);
            ligar(a, segundo);
        },
        guion: guionSepulturero,
        // Cualquier golpe, hechizo o flecha mientras se curan cuenta para cortarles la soga.
        protegido: (a) => {
            const now = Date.now();
            if (!a.datos.curando || now < Number(a.datos.marcaEn ?? 0)) return null;
            a.datos.marcaEn = now + 300;
            a.datos.cortes = Number(a.datos.cortes ?? 0) + 1;
            return null;
        },
    },
    duquesa: {
        nombre: "La Duquesa de Vidrio",
        etapas: [0.6],
        armar: (a) => {
            uno("duquesa", -3)(a);
            ESPEJOS.forEach((punto, i) => {
                getDungeons().setShrineObject(a.mapId, punto.x, punto.y, 0, false);
                poner(a, `espejo${i}`, NPC.espejo, punto);
            });
        },
        guion: guionDuquesa,
        limpiar: () => {},
        alGolpear: (a, npc) => {
            const papel = papelDe(a, npc);
            if (!papel?.startsWith("falsa")) return false;
            estallar(a, papel, "Era vidrio solo: te explotó en la cara.");
            return true;
        },
    },
    faraon: {
        nombre: "El Faraón de Arena Negra",
        etapas: [0.7, 0.35],
        armar: (a) => {
            uno("faraon", -3)(a);
            PILARES.forEach((punto) => getDungeons().setShrineObject(a.mapId, punto.x, punto.y, 0, false));
            levantarPilares(a);
        },
        guion: guionFaraon,
        limpiar: (a) => PILARES.forEach((punto) => getDungeons().setShrineObject(a.mapId, punto.x, punto.y, 0, false)),
    },
    nairod: {
        nombre: "Nairod",
        armar: armarNairod,
        guion: guionNairod,
        limpiar: (a) => {
            pantalla(a, "normal");
            for (const punto of ANTORCHAS) getDungeons().lightTorch(a.mapId, punto.x, punto.y);
        },
        alGolpear: (a, npc) => {
            const papel = papelDe(a, npc);
            if (!papel?.startsWith("copia") || npc.estalla) return Boolean(papel?.startsWith("copia"));
            (a.datos.copias as Record<string, number>)[papel] = Date.now() + 5_000;
            cortar(a, `imita:${papel}`);
            estallar(a, papel, "Ese copiaba mal: no eras vos.");
            return true;
        },
        protegido: (a, _npc, fuente) => {
            const now = Date.now();
            if (now < Number(a.datos.marcaEn ?? 0)) return String(a.datos.marcaTexto ?? "") || null;
            const marcar = (texto: string) => {
                a.datos.marcaEn = now + 350;
                a.datos.marcaTexto = texto;
                return texto;
            };
            if (a.fase === 2 && a.vida.protegida === CUBIERTO && (fuente === "gancho" || fuente === "bomba") && a.datos.placas > 0) {
                a.datos.placas--;
                const npc = npcDe(a, "jefe");
                if (npc) paquete(a, "placa", { id: Number(npc.id), quedan: a.datos.placas });
                temblor(a, 250, 4);
                return marcar(a.datos.placas ? `¡Le arrancaste una placa! ${a.datos.placas === 1 ? "Queda una" : `Quedan ${a.datos.placas}`}.` : "¡Le arrancaste la última placa!");
            }
            if (a.fase === 3 && a.vida.protegida === VUELA && fuente === "flecha") {
                a.datos.flechas++;
                return marcar(a.datos.flechas >= 3 ? "¡Tres flechas! Se viene abajo." : `¡Le diste! ${3 - a.datos.flechas === 1 ? "Una flecha más" : "Dos flechas más"}.`);
            }
            return null;
        },
        alPrenderAntorcha: (a) => {
            a.datos.luz = true;
        },
    },
};

// --- Enganches ---

function arenaNueva(mapId: number, jefe: string, en: Pos, fase: number): Arena | null {
    const dungeons = getDungeons();
    const sala = dungeons.roomAt(mapId, en.x, en.y);
    const bordes = sala === undefined ? null : dungeons.roomBounds(mapId, sala);
    if (sala === undefined || !bordes) return null;
    // La caja: las baldosas de la sala que se pisan (sin paredes ni vacío).
    const caja = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
    for (let y = bordes.y1; y <= bordes.y2; y++) {
        for (let x = bordes.x1; x <= bordes.x2; x++) {
            if (dungeons.roomAt(mapId, x, y) !== sala || vars.mapa[mapId]?.[y]?.[x]?.blocked || dungeons.isHazard(mapId, x, y)) continue;
            caja.x1 = Math.min(caja.x1, x);
            caja.y1 = Math.min(caja.y1, y);
            caja.x2 = Math.max(caja.x2, x);
            caja.y2 = Math.max(caja.y2, y);
        }
    }
    if (!Number.isFinite(caja.x1)) return null;
    const pelea = peleas[jefe];
    const arena: Arena = {
        clave: claveDe(mapId, jefe),
        mapId,
        jefe,
        nombre: pelea.nombre,
        sala,
        caja,
        fase,
        npcs: new Map(),
        vida: { actual: 1, max: 1, piso: 1, tope: 1, protegida: null },
        etapas: pelea.etapas ?? [],
        hilos: new Set(),
        zonas: [],
        ondas: [],
        tiros: [],
        corriendo: false,
        terminada: false,
        datos: {},
        barra: "",
        barraEn: 0,
        vacioDesde: 0,
    };
    arenas.set(arena.clave, arena);
    return arena;
}

// Los jefes que pone el plano de una mazmorra: quedan en su lugar cuando la pelea se corta. Los de la Historia se ponen
// con preparar().
const DEL_PLANO = new Set(["tortuga", "abisal", ...Object.keys(PELEAS_DE_CENIZA)]);


export function register(npc: any): boolean {
    const jefe = vars.datNpc?.[Number(npc.templateNpcIndex ?? 0)]?.historiaJefe as string | undefined;
    if (!jefe) return false;
    npc.customMotion = true;
    if (!DEL_PLANO.has(jefe)) return true;
    const arena = arenaNueva(Number(npc.map), jefe, npc.pos, 0);
    if (!arena) return true;
    arena.npcs.set("jefe", String(npc.id));
    guardarPos(arena, npc);
    vidaNueva(arena, Number(npc.maxHp ?? npc.hp ?? 1), 0, 10);
    ligar(arena, npc);
    return true;
}

// La Historia llegó al paso de un jefe: lo pone en su arena, en la forma guardada.
export function preparar(mapId: number, jefe: string, fase: number, en: Pos) {
    if (!peleas[jefe] || arenas.has(claveDe(mapId, jefe))) return;
    const arena = arenaNueva(mapId, jefe, en, jefe === "nairod" ? Math.max(0, Math.min(FORMAS.length - 1, fase)) : 0);
    if (!arena) return console.error(`[Historia] No hay sala para ${jefe} en ${mapId}:${en.x},${en.y}`);
    peleas[jefe].armar(arena);
}

function arenasDe(mapId: number): Arena[] {
    return [...arenas.values()].filter((arena) => arena.mapId === mapId);
}

function arenaDelNpc(npc: { id?: EntityId; map?: number } | undefined): Arena | null {
    return arenasDe(Number(npc?.map ?? 0)).find((arena) => papelDe(arena, npc) !== null) ?? null;
}

export function tick(mapId: number, now: number) {
    for (const arena of arenasDe(mapId)) {
        const hay = jugadores(arena).length > 0;
        // En grupo se espera a que terminen de llegar los invitados.
        if (hay && !arena.corriendo && !getDungeons().waitingGroup(mapId)) {
            arena.corriendo = true;
            arena.barra = "";
            lanzar(arena, "principal", peleas[arena.jefe].guion(arena));
        }
        if (hay) arena.vacioDesde = 0;
        else if (arena.corriendo && !arena.terminada) {
            // Un salto o una caída pueden dejar a todos afuera un instante.
            arena.vacioDesde ||= now;
            if (now - arena.vacioDesde > 900) {
                cortarPelea(arena);
                continue;
            }
        }
        if (arena.corriendo) latir(arena, now);
    }
}

// Murió el último o se fueron: la pelea vuelve al principio de la forma en la que estaba.
function cortarPelea(arena: Arena) {
    arena.corriendo = false;
    arena.vacioDesde = 0;
    arena.hilos.clear();
    limpiarPiso(arena);
    paquete(arena, "jefe", { fin: true });
    const { casa, orillas: costas, conservaVida } = arena.datos;
    peleas[arena.jefe].limpiar?.(arena);
    arena.datos = { casa, orillas: costas, conservaVida };
    arena.barra = "";
    if (!DEL_PLANO.has(arena.jefe)) quitarTodo(arena);
    peleas[arena.jefe].armar(arena);
}

export function onNpcDied(npc: { id?: EntityId; map?: number }) {
    const arena = arenaDelNpc(npc);
    if (!arena) return;
    const papel = papelDe(arena, npc)!;
    arena.npcs.delete(papel);
    if (papel.startsWith("espejo")) {
        const punto = ESPEJOS[Number(papel.slice(6))];
        sonido(arena, punto, SONIDO.romper);
        setTimeout(() => {
            if (arenas.get(arena.clave) === arena) getDungeons().setShrineObject(arena.mapId, punto.x, punto.y, OBJETO.espejoRoto, false);
        }, 50);
        const quedan = espejosVivos(arena).length;
        if (quedan) avisoTexto(arena, quedan === 1 ? "Queda un espejo." : `Quedan ${quedan} espejos.`);
        return;
    }
    if (papel !== "jefe") return;
    limpiarPiso(arena);
    paquete(arena, "jefe", { fin: true });
    arenas.delete(arena.clave);
}

export function forgetMap(mapId: number) {
    for (const arena of arenasDe(mapId)) arenas.delete(arena.clave);
}

export function onNpcStruck(npc: any, attacker: RuntimeCharacter): boolean {
    const arena = arenaDelNpc(npc);
    if (!arena || !arena.corriendo) return false;
    return peleas[arena.jefe].alGolpear?.(arena, npc, attacker as Jugador) ?? false;
}

export function invulnerableReason(npc: any, source?: string, attacker?: RuntimeCharacter): string | null {
    const arena = arenaDelNpc(npc);
    if (!arena) return null;
    const papel = papelDe(arena, npc);
    if (papel?.startsWith("espejo") || papel?.startsWith("guardia")) return null;
    if (npc.oculto) return "No está a tu alcance.";
    if (!arena.corriendo) return "Entrá a pelear de cerca.";
    // Un hechizo o una flecha a una copia también la revienta.
    if (npc.falsa) {
        peleas[arena.jefe].alGolpear?.(arena, npc, npc);
        return "Era una copia.";
    }
    return peleas[arena.jefe].protegido?.(arena, npc, source, attacker as Jugador | undefined) ?? arena.vida.protegida;
}

export function onTorchLit(mapId: number, at: Pos) {
    for (const arena of arenasDe(mapId)) if (arena.corriendo) peleas[arena.jefe].alPrenderAntorcha?.(arena, at);
}

// Dónde se levanta el que murió peleando: en la puerta de la arena, para volver enseguida.
const PUERTAS: Record<string, Pos> = { nairod: { x: 50, y: 60 } };
export function checkpointOf(mapId: number): { map: number; x: number; y: number } | null {
    const arena = arenasDe(mapId).find((entry) => PUERTAS[entry.jefe]);
    const base = getDungeons().baseMapOf(mapId);
    return arena && base ? { map: base, ...PUERTAS[arena.jefe] } : null;
}

// Cambió cuántos son: si la pelea no empezó, el jefe se arma de nuevo con las medidas justas.
export function remedir(mapId: number) {
    for (const arena of arenasDe(mapId)) if (!arena.corriendo) cortarPelea(arena);
}

// Las criaturas de una pelea comparten el sello: lo lleva la pelea.
export function duenoDelSello(npc: any): object {
    return arenaDelNpc(npc) ?? npc;
}

export function _arenaDe(mapId: number, jefe: string): Arena | undefined {
    return arenas.get(claveDe(mapId, jefe));
}

// Para probar una etapa sin jugar las anteriores.
export function ponerVida(mapId: number, parte: number) {
    for (const a of arenas.values()) {
        if (a.mapId !== mapId || !a.corriendo) continue;
        ESPEJOS.forEach((_, i) => quitar(a, `espejo${i}`));
        a.vida.actual = Math.max(a.vida.piso, Math.round(a.vida.max * parte));
        const npc = npcDe(a, "jefe");
        if (npc) getDungeons().broadcastNpcVitals(npc);
    }
}

export function _resetForTests() {
    arenas.clear();
}

module.exports = { register, preparar, onNpcDied, forgetMap, onNpcStruck, invulnerableReason, onTorchLit, tick, checkpointOf, remedir, duenoDelSello, ponerVida, _arenaDe, _resetForTests };
