// El motor de las peleas de la Historia (storyBosses.ts): una arena por jefe. Todo lo que hace un jefe se escribe como un
// guion (una función generadora que espera con `yield ms` o `yield () => condición`) y todo lo que lastima se avisa antes
// en el piso, para que se pueda esquivar. El server decide y manda los avisos en el paquete dungeonBoss con tipo
// "historia"; los dibuja frontend/components/game/engine/storyBosses.ts.
import type { EntityId, RuntimeCharacter, RuntimeClient } from "./types/runtime";

export {};

const vars = require("./vars");

export type Pos = { x: number; y: number };
export type Espera = number | (() => boolean);
export type Guion = Generator<Espera, void, void>;
export type Jugador = RuntimeCharacter & { dead?: boolean | number; heading?: number; idBody?: number; idHead?: number; idWeapon?: number; idShield?: number; idHelmet?: number; respiroHasta?: number };
export type Caja = { x1: number; y1: number; x2: number; y2: number };
export type Forma = { tipo: "circulo"; x: number; y: number; r: number } | { tipo: "rect"; x1: number; y1: number; x2: number; y2: number } | { tipo: "linea"; x1: number; y1: number; x2: number; y2: number; ancho: number };

export type Golpe = {
    // Parte de la vida total que saca.
    dano: number;
    texto: string;
    estilo?: string;
    // Se esquiva saltando con la Pluma de Viento.
    salta?: boolean;
    // Baldosas que empuja, desde el centro de la forma o hacia `hacia`.
    empuja?: number;
    hacia?: Pos;
    // El Campo de Protección lo frena si llega de frente en esta dirección.
    frena?: Pos;
    // Baldosas donde no llega (atrás de una columna).
    refugio?: (pos: Pos) => boolean;
    // Cuánto queda lastimando después de caer (el fuego): vuelve a pegar cada 600 ms.
    queda?: number;
    alCaer?: () => void;
};
type Zona = { id: number; forma: Forma; golpe: Golpe; en: number; hasta: number; proximo: number; cayo: boolean };
type Onda = { x: number; y: number; desde: number; msPorBaldosa: number; hasta: number; golpe: Golpe; tocados: Set<string> };
type Tiro = { x: number; y: number; dx: number; dy: number; desde: number; msPorBaldosa: number; hasta: number; golpe: Golpe; estilo: string; alRebotar?: (user: Jugador) => void; tocados: Set<string> };
type Hilo = { guion: Guion; espera: Espera; nombre: string };

export type Vida = { actual: number; max: number; piso: number; tope: number; protegida: string | null };

export type Arena = {
    clave: string;
    mapId: number;
    jefe: string;
    nombre: string;
    sala: number;
    caja: Caja;
    fase: number;
    // Las criaturas de la pelea por su papel.
    npcs: Map<string, string>;
    vida: Vida;
    etapas: number[];
    hilos: Set<Hilo>;
    zonas: Zona[];
    ondas: Onda[];
    tiros: Tiro[];
    corriendo: boolean;
    terminada: boolean;
    datos: Record<string, any>;
    barra: string;
    barraEn: number;
    vacioDesde: number;
    esperaEn: number;
};

export type Pelea = {
    nombre: string;
    // Pone al jefe (y lo que haga falta) para la forma en la que está la arena.
    armar: (a: Arena) => void;
    guion: (a: Arena) => Guion;
    // Saca lo que quedó suelto cuando la pelea se corta (murió el jugador o se fue).
    limpiar?: (a: Arena) => void;
    // Un golpe cuerpo a cuerpo a una criatura de la pelea; true si ya quedó resuelto.
    alGolpear?: (a: Arena, npc: any, quien: Jugador) => boolean;
    // Por qué no le entra (además de vida.protegida).
    protegido?: (a: Arena, npc: any, fuente?: string, quien?: Jugador) => string | null;
    alPrenderAntorcha?: (a: Arena, en: Pos) => void;
    // Con alguien en el mapa y la pelea sin empezar, una vez por segundo: cómo se lo ve mientras espera.
    enEspera?: (a: Arena) => void;
    // Cuántos golpes aguanta como mínimo, por fuerte que sea el que pega (los jefes que pone el plano).
    golpes?: number;
    // Le entró un golpe (y sigue en pie).
    alLastimar?: (a: Arena, npc: any) => void;
    // Se murió una criatura de la pelea; true si con esa termina.
    alMorir?: (a: Arena, papel: string) => boolean | void;
    // La Carrera (dungeonMotion.ts): alguien se estrelló contra una pared de la sala; chocó contra una criatura de la
    // pelea (devuelve por qué rebota, o null si es un choque como cualquiera); si se la puede cruzar corriendo, y cuando la cruza.
    alChocar?: (a: Arena, quien: Jugador, en: Pos) => void;
    alEmbestir?: (a: Arena, npc: any, quien: Jugador) => string | null;
    dejaPasar?: (a: Arena, npc: any, en: Pos, dir: Pos) => boolean;
    alCruzar?: (a: Arena, quien: Jugador) => void;
};

const getDungeons = () => require("./dungeons");
const getGame = () => require("./game");
const getHandleProtocol = () => require("./handleProtocol");
const getGroup = () => require("./dungeonGroup") as typeof import("./dungeonGroup");
const getSerie = () => require("./dungeonSerie") as typeof import("./dungeonSerie");
const getSocket = () => require("./socket");
const getMotion = () => require("./dungeonMotion");
const getTools = () => require("./dungeonTools");

const RESPIRO_MS = 550;
const AREA_RANGE_X = Number(vars.areaVisionRangeX);
const AREA_RANGE_Y = Number(vars.areaVisionRangeY);

let zonaSeq = 0;

export const azar = (min: number, max: number) => min + Math.random() * (max - min);
export const elegir = <T>(lista: T[]): T => lista[Math.floor(Math.random() * lista.length)];
export const mezclar = <T>(lista: T[]): T[] => [...lista].map((valor) => ({ valor, k: Math.random() })).sort((p, q) => p.k - q.k).map((entry) => entry.valor);
export const distancia = (p: Pos, q: Pos) => Math.hypot(p.x - q.x, p.y - q.y);
export const lejos = (p: Pos, q: Pos) => Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y));
export const centro = (a: Arena): Pos => ({ x: Math.round((a.caja.x1 + a.caja.x2) / 2), y: Math.round((a.caja.y1 + a.caja.y2) / 2) });
export const fraccion = (a: Arena) => a.vida.actual / Math.max(1, a.vida.max);
export const enPiso = (a: Arena) => a.vida.actual <= a.vida.piso;

// --- Quién está ---

// Los que se desconectaron siguen un rato en la lista (`cerrado`): no cuentan.
export function jugadores(a: Arena): Jugador[] {
    const dungeons = getDungeons();
    return (Object.values(vars.personajes ?? {}) as Jugador[]).filter((user) => user && !user.dead && !(user as { cerrado?: unknown }).cerrado && Number(user.map) === a.mapId && dungeons.roomAt(a.mapId, user.pos.x, user.pos.y) === a.sala);
}

export function cercano(a: Arena, desde: Pos): Jugador | null {
    return jugadores(a).sort((p, q) => distancia(p.pos, desde) - distancia(q.pos, desde))[0] ?? null;
}

export const npcDe = (a: Arena, papel: string): any | null => vars.npcs?.[a.npcs.get(papel) ?? ""] ?? null;

export function papelDe(a: Arena, npc: { id?: EntityId } | undefined): string | null {
    const id = String(npc?.id ?? "");
    for (const [papel, npcId] of a.npcs) if (npcId === id) return papel;
    return null;
}

// --- Avisos al cliente ---

function clientesCerca(a: Arena, pos: Pos, mandar: (client: RuntimeClient) => void) {
    getGame().loopAreaPos(a.mapId, { x: Math.round(pos.x), y: Math.round(pos.y) }, (target: { id: EntityId }) => {
        const client = vars.clients?.[target.id] as RuntimeClient | undefined;
        if (client) mandar(client);
    });
}

// Lo de la pelea lo ven todos los que están en el mapa: las arenas son grandes y hay que ver los avisos completos.
export function paquete(a: Arena, que: string, datos: Record<string, unknown> = {}) {
    const handleProtocol = getHandleProtocol();
    for (const user of Object.values(vars.personajes ?? {}) as Jugador[]) {
        if (!user || Number(user.map) !== a.mapId) continue;
        const client = vars.clients?.[user.id] as RuntimeClient | undefined;
        if (client) handleProtocol.dungeonBoss({ tipo: "historia", que, ...datos }, client);
    }
}

export function sonido(a: Arena, pos: Pos, id: number) {
    const handleProtocol = getHandleProtocol();
    clientesCerca(a, pos, (client) => handleProtocol.playSound(0, id, client));
}

export function avisoTexto(a: Arena, texto: string, color = "#FFD24A") {
    const handleProtocol = getHandleProtocol();
    for (const user of jugadores(a)) {
        const client = vars.clients?.[user.id] as RuntimeClient | undefined;
        if (client) handleProtocol.console(texto, color, 1, 0, client);
    }
    paquete(a, "cartel", { texto });
}

export function hablar(a: Arena, npc: any, texto: string) {
    if (!npc) return;
    const handleProtocol = getHandleProtocol();
    clientesCerca(a, npc.pos, (client) => handleProtocol.dialog(npc.id, texto, "", "#E8E0C8", 0, client));
}

export const temblor = (a: Arena, ms = 400, amplitud = 5) => paquete(a, "temblor", { ms, amplitud });
export const pantalla = (a: Arena, efecto: "vuelta" | "oscuro" | "destello" | "normal", ms = 0) => paquete(a, "pantalla", { efecto, ms });

function mandarBarra(a: Arena, now: number) {
    const datos = { nombre: a.nombre, vida: Math.round(fraccion(a) * 1000) / 1000, etapas: a.etapas, protegido: Boolean(a.vida.protegida) };
    const texto = JSON.stringify(datos);
    // Aunque no cambie, se repite cada tanto: el que entra con la pelea empezada también la ve.
    if (now < a.barraEn || (texto === a.barra && now < a.barraEn + 1_400)) return;
    a.barra = texto;
    a.barraEn = now + 120;
    paquete(a, "jefe", datos);
}

// --- La vida de los jefes ---

// Un golpe nunca saca más que `tope`, así un personaje muy fuerte igual ve las etapas; y la vida no baja del piso de la
// etapa, así ninguna se saltea. Las criaturas ligadas a la arena comparten la misma vida.
export function ligar(a: Arena, npc: any, alLastimar?: () => void) {
    npc.maxHp = a.vida.max;
    Object.defineProperty(npc, "hp", {
        configurable: true,
        enumerable: true,
        get: () => a.vida.actual,
        set: (valor: number) => {
            const nuevo = Number(valor);
            if (nuevo >= a.vida.actual) {
                a.vida.actual = Math.min(a.vida.max, nuevo);
                return;
            }
            if (a.vida.protegida || !a.corriendo) return;
            const bajada = Math.max(a.vida.piso, Math.round(a.vida.actual - Math.min(a.vida.actual - nuevo, a.vida.tope)));
            a.vida.actual = getGroup().limitar(a, a.vida.actual, bajada, a.vida.max);
            if (a.vida.actual > 0) alLastimar?.();
        },
    });
}

export function vidaNueva(a: Arena, max: number, piso = 1, golpesMinimos = 14) {
    // Contra un grupo pegan varios a la vez: hacen falta más golpes, y además tiene sellos.
    const cuantos = getDungeons().groupSizeOf(a.mapId);
    const golpes = golpesMinimos * (cuantos > 1 ? cuantos * 1.3 : 1);
    a.vida = { actual: max, max, piso: Math.max(piso, 0), tope: Math.max(1, Math.ceil(max / golpes)), protegida: null };
    getGroup().sellarPelea(a);
}

export function lastimarJefe(a: Arena, npc: any, parte: number) {
    getGroup().romper(a);
    const protegida = a.vida.protegida;
    a.vida.protegida = null;
    const tope = a.vida.tope;
    a.vida.tope = a.vida.max;
    const dano = Math.max(1, Math.round((a.vida.max * parte) / getSerie().golpesDeMas(getDungeons().groupSizeOf(a.mapId))));
    npc.hp = a.vida.actual - dano;
    a.vida.tope = tope;
    a.vida.protegida = protegida;
    const handleProtocol = getHandleProtocol();
    clientesCerca(a, npc.pos, (client) => handleProtocol.dialog(npc.id, `${dano}`, "", "red", 0, client));
    getDungeons().broadcastNpcVitals(npc);
}

// --- Criaturas de la pelea ---

export function poner(a: Arena, papel: string, plantilla: number, en: Pos, extra: Record<string, unknown> = {}): any | null {
    quitar(a, papel);
    const npc = getDungeons().spawnStoryNpc(a.mapId, plantilla, en, { mide: true, extra: { customMotion: true, ...extra } });
    if (!npc) return null;
    npc.customMotion = true;
    a.npcs.set(papel, String(npc.id));
    return npc;
}

export function quitar(a: Arena, papel: string) {
    const npc = npcDe(a, papel);
    a.npcs.delete(papel);
    if (npc) getDungeons().despawnRunNpc(npc);
}

export function quitarTodo(a: Arena) {
    for (const papel of [...a.npcs.keys()]) quitar(a, papel);
}

export function cambiarCuerpo(a: Arena, npc: any, idBody: number) {
    npc.idBody = idBody;
    paquete(a, "cuerpo", { id: Number(npc.id), cuerpo: idBody });
}

export function mostrar(a: Arena, npc: any, visible: boolean, ms = 250) {
    npc.attackable = visible ? 1 : 0;
    npc.oculto = !visible;
    paquete(a, "oculto", { id: Number(npc.id), oculto: !visible, ms });
}

export function gesto(a: Arena, npc: any) {
    clientesCerca(a, npc.pos, (client) => getHandleProtocol().characterSwing(npc.id, 4, client));
}

function rumbo(desde: Pos, hasta: Pos): number {
    const d = vars.direcciones;
    const dx = hasta.x - desde.x;
    const dy = hasta.y - desde.y;
    return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? d.right : d.left) : dy > 0 ? d.down : d.up;
}

export function mover(a: Arena, npc: any, hasta: Pos) {
    const antes = { x: npc.pos.x, y: npc.pos.y };
    const celda = vars.mapData[a.mapId]?.[npc.pos.y]?.[npc.pos.x];
    if (celda && String(celda.id) === String(npc.id)) celda.id = 0;
    require("./targetAssist").recordTileLeft(npc, a.mapId, npc.pos.x, npc.pos.y);
    if (hasta.x !== npc.pos.x || hasta.y !== npc.pos.y) npc.heading = rumbo(npc.pos, hasta);
    npc.pos.x = hasta.x;
    npc.pos.y = hasta.y;
    const destino = vars.mapData[a.mapId]?.[hasta.y]?.[hasta.x];
    if (destino && !destino.id) destino.id = npc.id;
    if (Math.abs(hasta.x - antes.x) + Math.abs(hasta.y - antes.y) <= 1) {
        require("./npcs").npcToArea(npc.id, npc.heading);
        return;
    }
    avisarSalto(a, npc, antes);
}

// npcToArea solo sirve para pasos de una baldosa. En un salto, quien deja de verlo tiene que olvidarlo y quien empieza a verlo, recibirlo entero.
function avisarSalto(a: Arena, npc: any, antes: Pos) {
    const handleProtocol = getHandleProtocol();
    const seVe = (user: Jugador, en: Pos) => Math.abs(user.pos.x - en.x) <= AREA_RANGE_X && Math.abs(user.pos.y - en.y) <= AREA_RANGE_Y;
    const area: EntityId[] = (vars.areaNpc[npc.id] ??= []);
    for (const user of Object.values(vars.personajes ?? {}) as Jugador[]) {
        if (!user || Number(user.map) !== a.mapId) continue;
        const client = vars.clients?.[user.id] as RuntimeClient | undefined;
        if (!client) continue;
        const veia = seVe(user, antes);
        const ve = seVe(user, npc.pos);
        const indice = area.indexOf(user.id);
        if (ve && indice < 0) area.push(user.id);
        if (!ve && indice >= 0) area.splice(indice, 1);
        if (ve && veia) handleProtocol.actPosition(npc.id, npc.map, npc.pos, client);
        else if (ve) {
            handleProtocol.sendNpc(npc);
            getSocket().send(client);
        } else if (veia) handleProtocol.deleteCharacter(npc.id, client);
    }
}

export function mirar(a: Arena, npc: any, hacia: Pos) {
    const heading = rumbo(npc.pos, hacia);
    if (npc.heading === heading) return;
    npc.heading = heading;
    paquete(a, "mira", { id: Number(npc.id), rumbo: heading });
}

export function libre(a: Arena, x: number, y: number, propio?: EntityId): boolean {
    const baldosa = vars.mapa[a.mapId]?.[y]?.[x];
    if (!baldosa || baldosa.blocked) return false;
    const dungeons = getDungeons();
    if (dungeons.roomAt(a.mapId, x, y) !== a.sala || dungeons.isHazard(a.mapId, x, y) || getGame().hayAgua(a.mapId, { x, y })) return false;
    const ocupa = vars.mapData[a.mapId]?.[y]?.[x]?.id;
    return !ocupa || String(ocupa) === String(propio ?? "");
}

export function libreCerca(a: Arena, en: Pos, propio?: EntityId, radio = 4): Pos {
    const base = { x: Math.round(en.x), y: Math.round(en.y) };
    for (let r = 0; r <= radio; r++) {
        for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
                if (Math.max(Math.abs(dx), Math.abs(dy)) === r && libre(a, base.x + dx, base.y + dy, propio)) return { x: base.x + dx, y: base.y + dy };
            }
        }
    }
    return base;
}

// Un paso hacia un punto; si está trabado prueba de costado.
export function paso(a: Arena, npc: any, hacia: Pos): boolean {
    const dx = Math.sign(hacia.x - npc.pos.x);
    const dy = Math.sign(hacia.y - npc.pos.y);
    const horizontal = Math.abs(hacia.x - npc.pos.x) >= Math.abs(hacia.y - npc.pos.y);
    const opciones = horizontal ? [[dx, 0], [0, dy || 1], [0, -(dy || 1)]] : [[0, dy], [dx || 1, 0], [-(dx || 1), 0]];
    for (const [ox, oy] of opciones) {
        if (!ox && !oy) continue;
        const to = { x: npc.pos.x + ox, y: npc.pos.y + oy };
        if (!libre(a, to.x, to.y, npc.id)) continue;
        mover(a, npc, to);
        return true;
    }
    return false;
}

// Camina hasta quedar a `parar` baldosas de un punto que puede moverse, o hasta que se acaba el tiempo.
export function* caminar(a: Arena, npc: any, hacia: () => Pos | null, opciones: { cada: number; parar?: number; ms: number }): Guion {
    const fin = Date.now() + opciones.ms;
    while (Date.now() < fin && vars.npcs?.[npc.id]) {
        const punto = hacia();
        if (!punto || lejos(npc.pos, punto) <= (opciones.parar ?? 1)) return;
        paso(a, npc, punto);
        yield opciones.cada;
    }
}

// Se esfuma y aparece en otro lado.
export function* aparecer(a: Arena, npc: any, en: Pos, ms = 280): Guion {
    mostrar(a, npc, false, ms);
    yield ms;
    mover(a, npc, libreCerca(a, en, npc.id));
    yield 60;
    mostrar(a, npc, true, ms);
    yield ms;
}

// --- Lo que lastima ---

export function dentro(forma: Forma, pos: Pos): boolean {
    if (forma.tipo === "circulo") return distancia(forma, pos) <= forma.r + 0.25;
    if (forma.tipo === "rect") return pos.x >= forma.x1 && pos.x <= forma.x2 && pos.y >= forma.y1 && pos.y <= forma.y2;
    const lx = forma.x2 - forma.x1;
    const ly = forma.y2 - forma.y1;
    const largo2 = lx * lx + ly * ly || 1;
    const t = Math.max(0, Math.min(1, ((pos.x - forma.x1) * lx + (pos.y - forma.y1) * ly) / largo2));
    return Math.hypot(pos.x - (forma.x1 + t * lx), pos.y - (forma.y1 + t * ly)) <= forma.ancho / 2 + 0.2;
}

function medio(forma: Forma): Pos {
    return forma.tipo === "circulo" ? { x: forma.x, y: forma.y } : { x: (forma.x1 + forma.x2) / 2, y: (forma.y1 + forma.y2) / 2 };
}

const cardinal = (dx: number, dy: number): Pos => (Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx) || 1, y: 0 } : { x: 0, y: Math.sign(dy) });

// Devuelve true si le pegó (no saltaba, ni estaba a cubierto, ni lo frenó el Campo).
export function pegar(user: Jugador, golpe: Golpe, desde: Pos): boolean {
    if (user.dead) return false;
    if (golpe.salta && getMotion().isAirborne(user)) return false;
    if (golpe.refugio?.(user.pos)) return false;
    if (golpe.frena && getTools().mirrorBlocks(user, golpe.frena)) return false;
    // Después de un golpe hay un respiro: dos avisos que caen juntos no pegan dos veces.
    const now = Date.now();
    if (golpe.dano > 0 && now < Number(user.respiroHasta ?? 0)) return false;
    if (golpe.dano > 0) user.respiroHasta = now + RESPIRO_MS;
    if (golpe.dano > 0) getDungeons().hurtPlayer(user, golpe.dano, golpe.texto);
    if (golpe.empuja && !user.dead) {
        const hacia = golpe.hacia ?? cardinal(user.pos.x - desde.x, user.pos.y - desde.y);
        getMotion().push(user, hacia, golpe.empuja);
    }
    return true;
}

// Marca una zona en el piso; a los `ms` lastima a los que siguen adentro.
export function avisar(a: Arena, forma: Forma, ms: number, golpe: Golpe): number {
    const id = ++zonaSeq;
    const now = Date.now();
    a.zonas.push({ id, forma, golpe, en: now + ms, hasta: now + ms + (golpe.queda ?? 0), proximo: now + ms, cayo: false });
    paquete(a, "aviso", { zona: id, forma, ms, queda: golpe.queda ?? 0, estilo: golpe.estilo ?? "golpe" });
    return id;
}

// Un anillo que crece desde un punto: se salta, o se cruza cuando ya pasó.
export function onda(a: Arena, en: Pos, msPorBaldosa: number, hasta: number, golpe: Golpe) {
    a.ondas.push({ x: en.x, y: en.y, desde: Date.now(), msPorBaldosa, hasta, golpe, tocados: new Set() });
    paquete(a, "onda", { x: en.x, y: en.y, msPorBaldosa, hasta, estilo: golpe.estilo ?? "golpe" });
}

// Algo que vuela recto; con el Campo de Protección de frente, rebota.
export function tirar(a: Arena, desde: Pos, hacia: Pos, opciones: { msPorBaldosa: number; alcance: number; golpe: Golpe; estilo: string; alRebotar?: (user: Jugador) => void }) {
    const largo = distancia(desde, hacia) || 1;
    const dx = (hacia.x - desde.x) / largo;
    const dy = (hacia.y - desde.y) / largo;
    a.tiros.push({ x: desde.x, y: desde.y, dx, dy, desde: Date.now(), msPorBaldosa: opciones.msPorBaldosa, hasta: opciones.alcance, golpe: opciones.golpe, estilo: opciones.estilo, alRebotar: opciones.alRebotar, tocados: new Set() });
    paquete(a, "tiro", { desde, hasta: { x: desde.x + dx * opciones.alcance, y: desde.y + dy * opciones.alcance }, ms: opciones.msPorBaldosa * opciones.alcance, estilo: opciones.estilo });
}

function resolver(a: Arena, now: number) {
    const gente = jugadores(a);
    for (const zona of [...a.zonas]) {
        if (now < zona.en) continue;
        if (!zona.cayo) {
            zona.cayo = true;
            zona.golpe.alCaer?.();
        }
        if (now >= zona.proximo) {
            zona.proximo = now + 600;
            for (const user of gente) if (dentro(zona.forma, user.pos)) pegar(user, zona.golpe, medio(zona.forma));
        }
        if (now >= zona.hasta) a.zonas.splice(a.zonas.indexOf(zona), 1);
    }
    for (const anillo of [...a.ondas]) {
        const radio = (now - anillo.desde) / anillo.msPorBaldosa;
        if (radio > anillo.hasta) {
            a.ondas.splice(a.ondas.indexOf(anillo), 1);
            continue;
        }
        for (const user of gente) {
            if (anillo.tocados.has(String(user.id)) || Math.abs(distancia(anillo, user.pos) - radio) > 0.6) continue;
            anillo.tocados.add(String(user.id));
            pegar(user, anillo.golpe, anillo);
        }
    }
    for (const tiro of [...a.tiros]) {
        const recorrido = (now - tiro.desde) / tiro.msPorBaldosa;
        const en = { x: tiro.x + tiro.dx * recorrido, y: tiro.y + tiro.dy * recorrido };
        const pared = recorrido > 1 && vars.mapa[a.mapId]?.[Math.round(en.y)]?.[Math.round(en.x)]?.blocked && tiro.estilo !== "vuela";
        if (recorrido > tiro.hasta || pared) {
            a.tiros.splice(a.tiros.indexOf(tiro), 1);
            continue;
        }
        for (const user of gente) {
            if (tiro.tocados.has(String(user.id)) || distancia(en, user.pos) > 0.75) continue;
            tiro.tocados.add(String(user.id));
            if (tiro.alRebotar && getTools().mirrorReflects(user, cardinal(tiro.dx, tiro.dy))) {
                a.tiros.splice(a.tiros.indexOf(tiro), 1);
                paquete(a, "tiro", { desde: { ...user.pos }, hasta: { x: tiro.x, y: tiro.y }, ms: recorrido * 45, estilo: "rebote" });
                tiro.alRebotar(user);
                break;
            }
            if (pegar(user, tiro.golpe, { x: en.x - tiro.dx, y: en.y - tiro.dy })) {
                a.tiros.splice(a.tiros.indexOf(tiro), 1);
                break;
            }
        }
    }
}

export function limpiarPiso(a: Arena) {
    a.zonas = [];
    a.ondas = [];
    a.tiros = [];
    paquete(a, "limpia");
}

// --- Hilos ---

export function lanzar(a: Arena, nombre: string, guion: Guion) {
    cortar(a, nombre);
    a.hilos.add({ guion, espera: 0, nombre });
}

export function cortar(a: Arena, nombre: string) {
    for (const hilo of a.hilos) if (hilo.nombre === nombre) a.hilos.delete(hilo);
}

export const sigue = (a: Arena, nombre: string) => [...a.hilos].some((hilo) => hilo.nombre === nombre);

export function* esperar(cond: () => boolean, ms: number): Guion {
    const fin = Date.now() + ms;
    yield () => cond() || Date.now() >= fin;
}

export function latir(a: Arena, now: number) {
    resolver(a, now);
    for (const hilo of [...a.hilos]) {
        for (let vueltas = 0; vueltas < 30 && a.hilos.has(hilo) && a.corriendo; vueltas++) {
            const listo = typeof hilo.espera === "function" ? hilo.espera() : now >= hilo.espera;
            if (!listo) break;
            const paso = hilo.guion.next();
            if (paso.done) {
                a.hilos.delete(hilo);
                break;
            }
            hilo.espera = typeof paso.value === "number" ? now + paso.value : paso.value;
        }
    }
    mandarBarra(a, now);
}
