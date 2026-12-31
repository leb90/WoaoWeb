// La Historia ("El Reverso", guion en storyContent.ts), adentro del mismo mundo: sus personajes están parados en las
// ciudades de siempre, y solo las peleas y las escenas pasan en una copia privada del lugar (corridas de dungeons.ts).
// Es optativa; el progreso queda en woaoProgress.json, en la clave "historia" del personaje.
//
// Cómo avanza: la historia es una lista de pasos. Cada paso tiene un objetivo y, al terminarlo, una cola de eventos
// (diálogos, cinemáticas, viajes, premios) que se cumplen en orden. Los diálogos, las cinemáticas y las tarjetas de acto
// esperan a que el cliente avise que los terminó (/historia listo <número>); lo demás se hace en el momento.
//
// Las reglas que cambian adentro: no se caen los objetos al morir y se revive solo en el punto de control; las criaturas
// van medidas al nivel del personaje; los premios de la historia se cobran una sola vez.
import type { EntityId, RuntimeCharacter, RuntimeClient } from "./types/runtime";
import type { NpcFactors } from "./dungeons";
import type { Destino } from "./missionGuide";
import type { Dialogo, Evento, Lugar, Paso, Personaje, Punto } from "./storyContent";
import { ACTOS, ANCLAS, LUGARES, NPC, PASOS, nombreDe } from "./storyContent";

export {};

const vars = require("./vars");
const balance = require("./balance");

const TALK_RANGE = 4;
const RESPAWN_MS = 3_200;
// La última mazmorra de la serie: ahí se pelea el final, en la copia de la Historia o entrando desde el mundo.
const FINAL = "h_fuente";
const ABRE_FINAL = "final:abierto";
const SALIDA_FINAL_MS = 12_000;

const DEFAULT_RETURN: Punto = { map: 1, x: 50, y: 50 };
// Criaturas del mundo que quedan en la copia de una ciudad: las que venden, el banquero y el sacerdote.
const HEALER_TYPE = 1;
const BANKER_TYPE = 4;
// El nivel para el que están pensadas las criaturas propias de la historia (ver factorsFor).
const STORY_NPC_LEVEL = 15;

type Usuario = RuntimeCharacter & {
    _id?: unknown;
    level?: number;
    idClase?: number;
    maxHp?: number;
    hp?: number;
    gold?: number;
    dead?: number | boolean;
    exp?: number;
    expNextLevel?: number;
    privileges?: number;
    connected?: boolean;
    idBody?: number;
    idHead?: number;
    idLastHead?: number;
    nameCharacter?: string;
};

export type EstadoHistoria = {
    // Está jugando la Historia (y no en el mundo): al volver a entrar sigue desde acá.
    activa: boolean;
    paso: string;
    // Avance del paso: criaturas vencidas, faroles, a quién ya se habló.
    cuenta: number;
    hechos: string[];
    anclas: string[];
    // Lo que ya se cobró (por paso), para que repetir la historia no dé premios otra vez.
    cobrados: string[];
    cinematicas: string[];
    terminada: boolean;
    // En qué forma del final está (0 a 3): morir no la pierde.
    fase: number;
    // Está en una copia propia, y dónde queda en el mundo al salir.
    adentro: boolean;
    regreso: Punto | null;
    // Muestra el objetivo en pantalla (sin definir: según el nivel).
    seguida?: boolean;
};

type Pendiente = { seq: number; evento: Extract<Evento, { tipo: "dialogo" | "cinematica" | "acto" }>; alResponder?: (opcion: string) => Evento[] };
type Sesion = {
    clave: string;
    sessionId: string;
    cola: Evento[];
    pendiente: Pendiente | null;
    lugar: string | null;
    // Personajes que están puestos en el lugar: clave -> id de la criatura.
    puestos: Map<string, string>;
    enemigos: Set<string>;
    respawn: ReturnType<typeof setTimeout> | null;
    avisoSalidaAt: number;
    // Cambió de paso y falta empezarlo (cuando se cierre lo que esté mostrando).
    avanza: boolean;
};

const sesiones = new Map<string, Sesion>();
let seqGlobal = 0;

const getGame = () => require("./game");
const getDungeons = () => require("./dungeons");
const getHandleProtocol = () => require("./handleProtocol");
const getProgressStore = () => require("./woaoProgress") as typeof import("./woaoProgress");

// --- Progreso guardado ---

const claveDe = (user: Usuario | undefined): string | null => (user?._id ? String(user._id) : null);
const usuario = (sessionId: EntityId) => vars.personajes?.[sessionId] as Usuario | undefined;

function estadoNuevo(): EstadoHistoria {
    return { activa: false, paso: PASOS[0].id, cuenta: 0, hechos: [], anclas: [], cobrados: [], cinematicas: [], terminada: false, fase: 0, adentro: false, regreso: null };
}

export function estadoDe(clave: string): EstadoHistoria {
    const progress = getProgressStore().getProgress({ _id: clave }) as { historia?: EstadoHistoria };
    progress.historia = { ...estadoNuevo(), ...(progress.historia ?? {}) };
    if (!PASOS.some((paso) => paso.id === progress.historia!.paso)) progress.historia.paso = PASOS[0].id;
    return progress.historia;
}

const guardar = (clave: string) => getProgressStore().saveProgress({ _id: clave });
const pasoDe = (estado: EstadoHistoria): Paso => PASOS.find((paso) => paso.id === estado.paso) ?? PASOS[0];
const indiceDe = (id: string) => PASOS.findIndex((paso) => paso.id === id);
const lugarDe = (id: string | null | undefined): Lugar | undefined => LUGARES.find((lugar) => lugar.id === id);
// Como en una ciudad de verdad: las charlas pasan en el mundo, con los demás jugadores; las peleas, en una copia propia.
const esDelMundo = (paso: Paso) => Boolean(lugarDe(paso.lugar)?.pueblo) && !paso.aparte;

function sesionDe(user: Usuario | undefined): Sesion | null {
    const clave = claveDe(user);
    return clave ? (sesiones.get(clave) ?? null) : null;
}

// La de este personaje, conectado; se crea la primera vez que hace falta.
function sesionPara(sessionId: EntityId): Sesion | null {
    const clave = claveDe(usuario(sessionId));
    if (!clave) return null;
    let sesion = sesiones.get(clave);
    if (!sesion) {
        sesion = { clave, sessionId: String(sessionId), cola: [], pendiente: null, lugar: null, puestos: new Map(), enemigos: new Set(), respawn: null, avisoSalidaAt: 0, avanza: false };
        sesiones.set(clave, sesion);
    }
    sesion.sessionId = String(sessionId);
    return sesion;
}

// --- Los personajes en las ciudades del mundo ---

// "lugar:clave" -> id de la criatura.
const delMundo = new Map<string, string>();

export function ponerPersonajesDelMundo() {
    for (const lugar of LUGARES) {
        if (!lugar.pueblo) continue;
        for (const personaje of lugar.personajes ?? []) {
            if (personaje.soloAparte) continue;
            const npc = getDungeons().spawnWorldNpc(personaje.en.map, personaje.npc, personaje.en, { historia: personaje.clave, historiaLugar: lugar.id });
            if (npc) delMundo.set(`${lugar.id}:${personaje.clave}`, String(npc.id));
            else console.error(`[Historia] No hay dónde poner a ${personaje.clave} en ${lugar.nombre}`);
        }
    }
}

// Si este jugador lo ve en el mundo: Dorian va cambiando de ciudad con la Historia de cada uno.
function seVe(personaje: Personaje, estado: EstadoHistoria): boolean {
    if (personaje.vecino) return true;
    const indice = indiceDe(estado.paso);
    return indice >= indiceDe(personaje.desde) && (!personaje.hasta || indice <= indiceDe(personaje.hasta));
}

const enElMundo = (lugarId: string, clave: string) => vars.npcs?.[delMundo.get(`${lugarId}:${clave}`) ?? ""];

const OFERTA = LUGARES.flatMap((lugar) => (lugar.personajes ?? []).filter((personaje) => personaje.lleva).map((personaje) => ({ map: personaje.en.map, donde: lugar.nombre, objetivo: `Hablá con ${nombreDe(personaje.clave)}` })))[0] ?? null;

function ocultosPara(estado: EstadoHistoria): string[] {
    return LUGARES.flatMap((lugar) => (lugar.pueblo ? (lugar.personajes ?? []).filter((personaje) => !personaje.soloAparte && !seVe(personaje, estado)).map((personaje) => delMundo.get(`${lugar.id}:${personaje.clave}`) ?? "") : [])).filter(Boolean);
}

// --- Consultas que usa el resto del server ---

// Está adentro de un lugar o de una mazmorra de la Historia.
export function enHistoria(user: RuntimeCharacter | undefined): boolean {
    return Boolean(user && getDungeons().runInfoOf(user)?.historia && getDungeons().isDungeonInstanceMap(user.map));
}

// Empezó la Historia y no la terminó.
export function siguiendo(user: RuntimeCharacter | undefined): boolean {
    const clave = claveDe(user as Usuario);
    return Boolean(clave && estadoDe(clave).activa);
}

// Qué comerciantes y sanadores de la ciudad quedan en su copia.
export function keepsWorldNpc(npcIndex: number): boolean {
    const template = vars.datNpc?.[npcIndex];
    if (!template || Number(template.hostile ?? 0) === 1 || template.dungeonId) return false;
    return Number(template.comercia ?? 0) === 1 || [HEALER_TYPE, BANKER_TYPE].includes(Number(template.npcType ?? 0));
}

// Dónde queda en el mundo si se corta la conexión y su copia ya no existe.
export function worldReturnOf(clave: string): Punto | null {
    const progress = getProgressStore().getProgress({ _id: clave }) as { historia?: EstadoHistoria };
    return progress.historia?.adentro ? (progress.historia.regreso ?? DEFAULT_RETURN) : null;
}

// Vida y daño de las criaturas para el nivel del personaje, contra el nivel para el que se hizo el lugar: la vida según
// lo que pega y el daño según la vida que tiene. Es la misma cuenta que al entrar solo a una mazmorra.
export function factorsFor(user: Pick<Usuario, "level" | "idClase" | "maxHp">, nivelDelLugar: number): NpcFactors {
    return require("./dungeonSerie").factoresSolo(user, nivelDelLugar);
}

// Por qué no se le abre la puerta del final (null: puede entrar). Se abre al llegar a la fuente de Xin y queda abierta.
export function motivoFinal(user: RuntimeCharacter): string | null {
    const clave = claveDe(user as Usuario);
    const estado = clave ? estadoDe(clave) : null;
    if (estado && (estado.terminada || estado.hechos.includes(ABRE_FINAL))) return null;
    if (estado?.activa && PASOS.find((paso) => paso.id === estado.paso)?.acto === 3) return "Primero llegá a la fuente de Xin, del otro lado: seguí la Historia.";
    return "La fuente está cerrada: se abre en el Acto III de la Historia.";
}

export function peleaFinal(dungeonId: string): { jefe: string; arena: Punto } | null {
    const paso = PASOS.find((entry) => entry.tipo === "jefe" && entry.lugar === dungeonId);
    return paso?.tipo === "jefe" ? { jefe: paso.jefe, arena: paso.arena } : null;
}

// --- Mensajes ---

function cliente(sessionId: EntityId): RuntimeClient | undefined {
    return vars.clients?.[sessionId] as RuntimeClient | undefined;
}

function decir(sessionId: EntityId, texto: string, color = "#E69500") {
    const client = cliente(sessionId);
    if (client) getHandleProtocol().console(texto, color, 1, 0, client);
}

// Cómo se ve cada personaje en los diálogos: su cuerpo y su cabeza; "vos" y el Caminante usan los del jugador.
function retrato(clave: string, user: Usuario): { cuerpo: number; cabeza: number } {
    if (clave === "vos") return { cuerpo: Number(user.idBody ?? 0), cabeza: Number(user.dead ? user.idLastHead : user.idHead) || 0 };
    const template = vars.datNpc?.[Number((NPC as Record<string, number>)[clave] ?? 0)];
    return { cuerpo: Number(template?.idBody ?? 0), cabeza: Number(template?.idHead ?? 0) };
}

function dialogoParaCliente(dialogo: Dialogo, user: Usuario) {
    return {
        lineas: dialogo.lineas.map((linea) => ({
            quien: linea.quien === "vos" ? String(user.nameCharacter ?? "Vos") : nombreDe(linea.quien),
            vos: linea.quien === "vos",
            retrato: retrato(linea.quien, user),
            texto: linea.texto,
        })),
        opciones: dialogo.opciones ?? [],
    };
}

function totalDe(paso: Paso): number {
    if (paso.tipo === "matar") return paso.cantidad;
    if (paso.tipo === "faroles") return paso.cantidad;
    if (paso.tipo === "descubrir") return paso.falsos.length;
    if (paso.tipo === "rescatar") return Object.keys(paso.quienes).length;
    return 0;
}

// Dónde está lo que hay que hacer, en el mapa real: para el signo de arriba y la flecha del objetivo. Con "npc", el
// cliente lo sigue si se mueve.
type Marca = Punto & { tipo: "hablar" | "ir" | "pelear"; npc?: string };
const marcaDeNpc = (npc: any, tipo: Marca["tipo"]): Marca | null => (npc ? { map: Number(npc.map), x: npc.pos.x, y: npc.pos.y, tipo, npc: String(npc.id) } : null);
const hay = (marca: Marca | null): marca is Marca => Boolean(marca);

// En qué momento está un paso de mazmorra: hablar con quien la cuenta, ir a hacerla, o llevarle el Ancla.
type Momento = "hablar" | "ir" | "entregar";
function momentoDe(clave: string, estado: EstadoHistoria, paso: Extract<Paso, { tipo: "mazmorra" }>): Momento {
    if (yaGanada(clave, paso.mazmorra)) return "entregar";
    return estado.hechos.includes(`viaje:${paso.id}`) ? "ir" : "hablar";
}

const puertaDe = (id: string) => getDungeons().getDefinition(id)?.puerta as (Punto & { donde: string }) | undefined;
const marcaDePuerta = (id: string): Marca | null => {
    const puerta = puertaDe(id);
    return puerta ? { map: puerta.map, x: puerta.x, y: puerta.y, tipo: "ir" } : null;
};

function objetivoDe(clave: string, estado: EstadoHistoria, paso: Paso, user: Usuario): string {
    if (paso.tipo === "jefe" && paso.lugar === FINAL && !enHistoria(user) && getDungeons().runInfoOf(user)?.dungeonId !== FINAL) return `${paso.objetivo}: entrá por la Fuente Seca, en ${puertaDe(FINAL)?.donde ?? "Nix"}, solo o con tu grupo`;
    if (paso.tipo !== "mazmorra") return paso.objetivo;
    const def = getDungeons().getDefinition(paso.mazmorra);
    const momento = momentoDe(clave, estado, paso);
    if (momento === "entregar") return `Llevale el ${ANCLAS[paso.ancla]} a ${nombreDe(paso.con)}`;
    if (getDungeons().runInfoOf(user)?.dungeonId === paso.mazmorra) return paso.adentro;
    return momento === "ir" && def ? `Entrá ${require("./dungeonSerie").enFrase(def.nombre, "a")}, en ${def.puerta?.donde ?? "el mundo"}` : paso.objetivo;
}

function marcasDelMundo(estado: EstadoHistoria, paso: Paso, clave: string): Marca[] {
    if (estado.terminada && !estado.activa) return [];
    const marcas: Array<Marca | null> = [];
    if (paso.tipo === "mazmorra" && momentoDe(clave, estado, paso) === "ir") marcas.push(marcaDePuerta(paso.mazmorra));
    else if (esDelMundo(paso) && (paso.tipo === "hablar" || paso.tipo === "mazmorra")) marcas.push(marcaDeNpc(enElMundo(paso.lugar, paso.con), "hablar"));
    else if (paso.lugar === FINAL && estado.hechos.includes(ABRE_FINAL)) marcas.push(marcaDePuerta(FINAL));
    // El que todavía no empezó tiene quién lo lleve.
    if (!estado.activa) for (const lugar of LUGARES) for (const personaje of lugar.personajes ?? []) if (personaje.lleva) marcas.push(marcaDeNpc(enElMundo(lugar.id, personaje.clave), "hablar"));
    return marcas.filter(hay);
}

function marcasDe(paso: Paso, sesion: Sesion): Marca[] {
    const lugar = lugarDe(sesion.lugar);
    const user = usuario(sesion.sessionId);
    if (!lugar) return [];
    const base = (npcId: string | undefined) => marcaDeNpc(npcId ? vars.npcs?.[npcId] : undefined, "hablar");
    const aca = (punto: { x: number; y: number }): Marca => ({ map: Number(user?.map ?? 0), x: punto.x, y: punto.y, tipo: "ir" });
    // Los que faltan frenar.
    const peleas = paso.tipo === "matar" || paso.tipo === "descubrir" ? [...sesion.enemigos].map((id) => marcaDeNpc(vars.npcs?.[id], "pelear")).filter(hay) : [];
    if (peleas.length) return peleas;
    const claves = paso.tipo === "descubrir" ? Object.keys(paso.sospechosos) : paso.tipo === "rescatar" ? Object.keys(paso.quienes) : [];
    if (claves.length) {
        const estado = estadoDe(sesion.clave);
        return claves.filter((clave) => !estado.hechos.includes(`${paso.id}:${clave}`)).map((clave) => base(sesion.puestos.get(clave))).filter(hay);
    }
    if (paso.marca && "personaje" in paso.marca) {
        const punto = base(sesion.puestos.get(paso.marca.personaje));
        return punto ? [punto] : [];
    }
    if (paso.marca && "punto" in paso.marca) return [aca(paso.marca.punto)];
    if (paso.tipo === "faroles") return getDungeons().antorchasApagadas(Number(user?.map ?? 0)).map(aca);
    return [];
}

// Adónde hay que ir en el mundo, para la guía de las misiones (missionGuide.ts). En una copia alcanza con las marcas.
export function destinosDe(user: Usuario): Destino[] {
    const clave = claveDe(user);
    if (!clave || getDungeons().runInfoOf(user)) return [];
    const estado = estadoDe(clave);
    return marcasDelMundo(estado, pasoDe(estado), clave).map(({ map, x, y, npc }) => ({ map, x, y, npc, que: String(npc ? (vars.npcs?.[npc]?.name ?? "") : "") }));
}

export function enviarEstado(sessionId: EntityId) {
    const user = usuario(sessionId);
    const client = cliente(sessionId);
    const clave = claveDe(user);
    if (!user || !client || !clave) return;
    const estado = estadoDe(clave);
    const sesion = sesiones.get(clave);
    const paso = pasoDe(estado);
    const lugar = lugarDe(sesion?.lugar);
    const adentro = Boolean(sesion && enHistoria(user));
    const mazmorra = getDungeons().runInfoOf(user);
    const enMazmorra = Boolean(mazmorra) && !lugar;
    const marcas = adentro && sesion ? marcasDe(paso, sesion) : mazmorra ? [] : marcasDelMundo(estado, paso, clave);
    const total = totalDe(paso);
    const pendiente = sesion?.pendiente;
    const delPaso = lugarDe(paso.lugar);
    const empezada = estado.activa || estado.cobrados.length > 0 || indiceDe(estado.paso) > 0;
    getHandleProtocol().storyState(
        {
            // Se muestra en pantalla: lo elige cada uno en sus Misiones.
            activa: !estado.terminada || estado.activa ? (estado.seguida ?? (empezada || Number(user.level ?? 1) <= NIVEL_DE_NUEVO)) : false,
            adentro,
            empezada,
            terminada: estado.terminada,
            acto: paso.acto,
            actoNombre: ACTOS[paso.acto].nombre,
            objetivo: objetivoDe(clave, estado, paso, user),
            avance: total ? { hechos: Math.min(total, estado.cuenta), total } : null,
            anclas: Object.keys(ANCLAS).map((id) => ({ id, nombre: ANCLAS[id], tiene: estado.anclas.includes(id) })),
            anclasEntregadas: indiceDe(estado.paso) > indiceDe("ii_entrega"),
            lugar: lugar ? { id: lugar.id, nombre: lugar.nombre, ambiente: lugar.ambiente ?? null, pueblo: Boolean(lugar.pueblo) } : null,
            donde: enMazmorra ? (getDungeons().getDefinition(mazmorra?.dungeonId)?.nombre ?? "Mazmorra") : (lugar ?? delPaso)?.nombre,
            // Desde el mundo: en qué mapa sigue (0 si es en una copia, que se entra con el botón).
            sigue: adentro || mazmorra ? null : { map: marcas[0]?.map ?? (esDelMundo(paso) ? Number(delPaso?.entrada.map ?? 0) : 0) },
            // Al que todavía no empezó, en el mapa del cochero le conviene hablar con él.
            oferta: estado.activa || estado.terminada ? null : OFERTA,
            marcas,
            ocultos: ocultosPara(estado),
            cinematicasVistas: estado.cinematicas,
            dialogo: pendiente?.evento.tipo === "dialogo" ? { seq: pendiente.seq, ...dialogoParaCliente(pendiente.evento.dialogo, user) } : null,
            cinematica: pendiente?.evento.tipo === "cinematica" ? { seq: pendiente.seq, id: pendiente.evento.id } : null,
            tarjeta: pendiente?.evento.tipo === "acto" ? { seq: pendiente.seq, ...ACTOS[pendiente.evento.acto], acto: pendiente.evento.acto } : null,
        },
        client,
    );
}

// --- La cola de eventos ---

function encolar(sesion: Sesion, eventos: Evento[]) {
    sesion.cola.push(...eventos);
    seguir(sesion);
}

function mostrar(sesion: Sesion, evento: Pendiente["evento"], alResponder?: Pendiente["alResponder"]) {
    sesion.pendiente = { seq: ++seqGlobal, evento, alResponder };
    enviarEstado(sesion.sessionId);
}

function seguir(sesion: Sesion) {
    while (!sesion.pendiente && sesion.cola.length) {
        const evento = sesion.cola.shift()!;
        switch (evento.tipo) {
            case "dialogo":
            case "acto":
                return mostrar(sesion, evento);
            case "cinematica": {
                const estado = estadoDe(sesion.clave);
                if (!estado.cinematicas.includes(evento.id)) estado.cinematicas.push(evento.id);
                guardar(sesion.clave);
                return mostrar(sesion, evento);
            }
            case "viajar":
                if (!viajar(sesion, evento.lugar, evento.en)) return;
                break;
            case "premio":
                premiar(sesion, evento.nivelHasta ?? 0, evento.oro ?? 0);
                break;
            case "aviso":
                decir(sesion.sessionId, evento.texto, "#FFD24A");
                break;
            case "final": {
                const estado = estadoDe(sesion.clave);
                if (!estado.hechos.includes(ABRE_FINAL)) estado.hechos.push(ABRE_FINAL);
                guardar(sesion.clave);
                return mostrar(sesion, { tipo: "dialogo", dialogo: evento.dialogo }, (opcion) => {
                    if (opcion !== "grupo") return [{ tipo: "viajar", lugar: evento.lugar }];
                    const puerta = puertaDe(evento.lugar);
                    sesion.avanza = false;
                    volverAlMundo(sesion, undefined, puerta ? { map: puerta.map, x: puerta.x, y: puerta.y + 2 } : undefined);
                    getDungeons().sendEntrances(sesion.sessionId);
                    return [{ tipo: "aviso", texto: "La Fuente Seca quedó abierta para vos: es esta puerta, en el sudeste de Nix, atrás de los portales. Armá una party de 2 a 5 con otros que hayan llegado hasta acá y entren juntos." }];
                });
            }
            case "fin":
                terminar(sesion);
                return;
        }
    }
    // Una charla suelta en el mundo no lleva a ningún lado: solo cuando cambió de paso, o adentro de su copia.
    if (!sesion.pendiente && (sesion.avanza || enHistoria(usuario(sesion.sessionId)))) empezarPasoSiHaceFalta(sesion);
    enviarEstado(sesion.sessionId);
}

function responder(sesion: Sesion, seq: number, opcion?: string) {
    const pendiente = sesion.pendiente;
    if (!pendiente || pendiente.seq !== seq) return;
    const opciones = pendiente.evento.tipo === "dialogo" ? (pendiente.evento.dialogo.opciones ?? []) : [];
    if (opciones.length && !opciones.some((entry) => entry.id === opcion)) return;
    sesion.pendiente = null;
    const extra = pendiente.alResponder?.(opcion ?? "") ?? [];
    sesion.cola.unshift(...extra);
    seguir(sesion);
}

// Los premios se cobran por paso: al repetir la historia no se vuelven a dar.
function premiar(sesion: Sesion, nivelHasta: number, oro: number) {
    const user = usuario(sesion.sessionId);
    if (!user) return;
    const estado = estadoDe(sesion.clave);
    const marca = `${nivelHasta}:${oro}`;
    if (estado.cobrados.includes(marca)) return;
    estado.cobrados.push(marca);
    guardar(sesion.clave);
    const game = getGame();
    subirHasta(sesion.sessionId, user, nivelHasta);
    if (oro) {
        user.gold = Number(user.gold ?? 0) + oro;
        const client = cliente(sesion.sessionId);
        if (client) getHandleProtocol().actGold(user.gold, client);
        decir(sesion.sessionId, `Ganaste ${oro} monedas de oro.`, "#FFD24A");
    }
    void Promise.resolve(game.persistCharacterSnapshot?.(user)).catch((error: unknown) => console.error("[Historia] No se pudo guardar el personaje", error));
}

function subirHasta(sessionId: EntityId, user: Usuario, nivel: number) {
    while (Number(user.level ?? 1) < Math.min(nivel, balance.MAX_EXP_LEVEL)) {
        const antes = Number(user.level ?? 1);
        user.exp = Math.max(Number(user.exp ?? 0), Number(user.expNextLevel ?? 0));
        getGame().checkUserLevel(sessionId);
        if (Number(user.level ?? 1) === antes) break;
    }
}

function terminar(sesion: Sesion) {
    const estado = estadoDe(sesion.clave);
    estado.terminada = true;
    estado.activa = false;
    estado.fase = 0;
    guardar(sesion.clave);
    decir(sesion.sessionId, "Terminaste la Historia. Ganaste el título «Sin Reflejo».", "#FFD24A");
    aplicarTitulo(usuario(sesion.sessionId));
    // El que lo terminó entrando por Nix sale por la misma puerta.
    if (!enHistoria(usuario(sesion.sessionId)) && getDungeons().runInfoOf(usuario(sesion.sessionId))?.dungeonId === FINAL) {
        getDungeons().leaveRun(sesion.sessionId, "Volviste a Nix. Podés repetir la Historia o ver las cinemáticas desde el menú.");
        return enviarEstado(sesion.sessionId);
    }
    salir(sesion.sessionId, "Volviste al mundo. Podés repetir la Historia o ver las cinemáticas desde el menú.");
}

// --- Pasos ---

function empezarPasoSiHaceFalta(sesion: Sesion) {
    const estado = estadoDe(sesion.clave);
    const paso = pasoDe(estado);
    const user = usuario(sesion.sessionId);
    sesion.avanza = false;
    // Lo que sigue es en la ciudad: sale de la copia en el mismo lugar donde está parado. En el mundo no se lo mueve.
    if (esDelMundo(paso)) {
        if (user && enHistoria(user)) volverAlMundo(sesion, lugarDe(paso.lugar));
    } else if (sesion.lugar !== paso.lugar && !irALugar(sesion, paso.lugar)) return;
    const marca = `inicio:${paso.id}`;
    if (!estado.hechos.includes(marca)) {
        estado.hechos.push(marca);
        guardar(sesion.clave);
        if (paso.al_empezar?.length) {
            sesion.avanza = true;
            sesion.cola.push(...paso.al_empezar);
            seguir(sesion);
            return;
        }
    }
    if (esDelMundo(paso)) return;
    acomodarPersonajes(sesion);
    prepararPaso(sesion, paso);
}

function completarPaso(sesion: Sesion) {
    const estado = estadoDe(sesion.clave);
    const paso = pasoDe(estado);
    const siguiente = PASOS[indiceDe(paso.id) + 1];
    estado.cuenta = 0;
    if (siguiente) estado.paso = siguiente.id;
    guardar(sesion.clave);
    sesion.avanza = true;
    quitarEnemigos(sesion);
    encolar(sesion, paso.al_terminar ?? []);
}

// Lo que el paso necesita en el lugar: las criaturas que hay que frenar, los que cuidan a los vecinos.
function prepararPaso(sesion: Sesion, paso: Paso) {
    if (sesion.enemigos.size) return;
    const mapaDe = (punto: Punto) => getDungeons().runInfoOf(usuario(sesion.sessionId))?.maps[punto.map];
    if (paso.tipo === "matar") {
        const faltan = Math.max(0, paso.cantidad - estadoDe(sesion.clave).cuenta);
        paso.en.slice(0, faltan).forEach((punto) => ponerEnemigo(sesion, mapaDe(punto), paso.npc, punto));
    }
    if (paso.tipo === "jefe") {
        const mapId = mapaDe(paso.arena);
        if (mapId) require("./storyBosses").preparar(mapId, paso.jefe, estadoDe(sesion.clave).fase, paso.arena);
    }
    if (paso.tipo === "faroles") {
        // Los que ya se prendieron siguen prendidos al volver.
        const mapId = mapaDe({ map: getDungeons().getDefinition(paso.lugar)?.entrada.map ?? 0, x: 0, y: 0 });
        const prendidos = estadoDe(sesion.clave).hechos.filter((hecho) => hecho.startsWith("farol:")).map((hecho) => hecho.slice(6).split(",").map(Number));
        if (mapId) for (const [x, y] of prendidos) getDungeons().lightTorch(mapId, x, y);
    }
    if (paso.tipo === "llegar" && paso.abre) {
        const mapId = mapaDe({ map: paso.zona.map, x: 0, y: 0 });
        if (mapId) getDungeons().solveRoomPuzzle(mapId, paso.abre, "");
    }
    if (paso.tipo === "rescatar") {
        const lugar = lugarDe(paso.lugar);
        const estado = estadoDe(sesion.clave);
        for (const clave of Object.keys(paso.quienes)) {
            const personaje = lugar?.personajes?.find((entry) => entry.clave === clave);
            if (!personaje || estado.hechos.includes(`${paso.id}:${clave}`)) continue;
            for (let i = 0; i < paso.porVecino; i++) ponerEnemigo(sesion, mapaDe(personaje.en), paso.guardias, { ...personaje.en, x: personaje.en.x + (i % 2 ? 3 : -3), y: personaje.en.y + 2 });
        }
    }
}

function ponerEnemigo(sesion: Sesion, mapId: number | undefined, npcIndex: number, en: Punto) {
    if (!mapId) return;
    const npc = getDungeons().spawnStoryNpc(mapId, npcIndex, en, { mide: true });
    if (npc) sesion.enemigos.add(String(npc.id));
}

function quitarEnemigos(sesion: Sesion) {
    for (const id of sesion.enemigos) if (vars.npcs?.[id]) getDungeons().despawnRunNpc(vars.npcs[id]);
    sesion.enemigos.clear();
}

// Pone y saca a los personajes del lugar según el paso en el que está la historia.
function acomodarPersonajes(sesion: Sesion) {
    const lugar = lugarDe(sesion.lugar);
    const info = getDungeons().runInfoOf(usuario(sesion.sessionId));
    if (!lugar || !info) return;
    const estado = estadoDe(sesion.clave);
    const indice = indiceDe(estado.paso);
    for (const personaje of lugar.personajes ?? []) {
        const paso = pasoDe(estado);
        const resuelto = estado.hechos.includes(`${paso.id}:${personaje.clave}`) && (paso.tipo === "rescatar" || (paso.tipo === "descubrir" && paso.falsos.includes(personaje.clave)));
        const presente = !resuelto && indice >= indiceDe(personaje.desde) && (!personaje.hasta || indice <= indiceDe(personaje.hasta));
        const puesto = sesion.puestos.get(personaje.clave);
        if (presente && !(puesto && vars.npcs?.[puesto])) {
            const npc = getDungeons().spawnStoryNpc(info.maps[personaje.en.map], personaje.npc, personaje.en, {
                extra: { historia: personaje.clave, ...(personaje.clave === "caminante" ? disfrazDe(usuario(sesion.sessionId)) : {}) },
            });
            if (npc) sesion.puestos.set(personaje.clave, String(npc.id));
        } else if (!presente && puesto) {
            if (vars.npcs?.[puesto]) getDungeons().despawnRunNpc(vars.npcs[puesto]);
            sesion.puestos.delete(personaje.clave);
        }
    }
}

// El Caminante es el reflejo del jugador, pero hasta el último acto anda con la capucha puesta.
function disfrazDe(user: Usuario | undefined): Record<string, unknown> {
    const clave = claveDe(user);
    if (!user || !clave || indiceDe(estadoDe(clave).paso) < indiceDe("iii_grieta")) return {};
    return { idBody: Number(user.idBody ?? 0), idHead: Number(user.dead ? user.idLastHead : user.idHead) || 0 };
}

// --- Viajes ---

const NIVEL_DE_NUEVO = 12;

// Los eventos "viajar" del guion: a una ciudad se vuelve por el mundo; a los demás lugares, a una copia nueva.
function viajar(sesion: Sesion, id: string, en?: Punto): boolean {
    const lugar = lugarDe(id);
    if (!lugar) return false;
    if (!lugar.pueblo) return irALugar(sesion, id, en);
    const user = usuario(sesion.sessionId);
    // Ya está en esa ciudad, entre los demás: se queda donde está.
    if (!en && user && !enHistoria(user) && Number(user.map) === lugar.entrada.map) return true;
    volverAlMundo(sesion, lugar, en);
    return true;
}

// De una copia al mundo: en el mismo lugar si es la misma ciudad, al lado de quien lo mandó si salió de ahí, o a la entrada.
function volverAlMundo(sesion: Sesion, lugar?: Lugar, en?: Punto) {
    const user = usuario(sesion.sessionId);
    if (!user) return;
    const estado = estadoDe(sesion.clave);
    const base = enHistoria(user) ? getDungeons().baseMapOf(Number(user.map)) : null;
    const ciudad = lugar?.entrada;
    const regreso = estado.regreso;
    const destino = en ?? (ciudad && base === ciudad.map ? { map: base, x: user.pos.x, y: user.pos.y } : !ciudad || regreso?.map === ciudad.map ? (regreso ?? DEFAULT_RETURN) : ciudad);
    aUnPuntoDelMundo(sesion, destino);
}

function aUnPuntoDelMundo(sesion: Sesion, destino: Punto) {
    const user = usuario(sesion.sessionId);
    const client = cliente(sesion.sessionId);
    if (!user || !client) return;
    const estado = estadoDe(sesion.clave);
    if (sesion.respawn) clearTimeout(sesion.respawn);
    sesion.respawn = null;
    sesion.lugar = null;
    sesion.puestos.clear();
    sesion.enemigos.clear();
    if (enHistoria(user)) {
        if (user.dead) getGame().revivirUsuario(sesion.sessionId, { full: true });
        getDungeons().endStoryRun(sesion.sessionId, destino);
    } else {
        const game = getGame();
        const libre = game.getFreeSpace(client, destino.map, destino.x, destino.y, "historia.viaje") ?? destino;
        game.forceDismount(sesion.sessionId);
        game.telep(client, destino.map, libre.x, libre.y, "historia.viaje");
    }
    estado.adentro = false;
    guardar(sesion.clave);
}

// Antes de entrar a una copia: dónde queda en el mundo.
function anotarRegreso(sesion: Sesion, user: Usuario) {
    if (enHistoria(user)) return;
    const estado = estadoDe(sesion.clave);
    estado.regreso = { map: Number(user.map), x: user.pos.x, y: user.pos.y };
    estado.adentro = true;
    guardar(sesion.clave);
}

function irALugar(sesion: Sesion, id: string, en?: Punto): boolean {
    const user = usuario(sesion.sessionId);
    const lugar = lugarDe(id);
    if (!user || !lugar) return false;
    if (sesion.lugar === id && getDungeons().runInfoOf(user)?.dungeonId === id) {
        acomodarPersonajes(sesion);
        return true;
    }
    if (user.dead) getGame().revivirUsuario(sesion.sessionId, { full: true });
    sesion.puestos.clear();
    sesion.enemigos.clear();
    // La copia de la ciudad donde ya está: sin moverse del lugar.
    const mismaCiudad = !enHistoria(user) && lugar.pueblo && Number(user.map) === lugar.entrada.map;
    anotarRegreso(sesion, user);
    if (!getDungeons().startStoryRun(sesion.sessionId, id, factorsFor(user, STORY_NPC_LEVEL), en ?? (mismaCiudad ? { map: lugar.entrada.map, x: user.pos.x, y: user.pos.y } : undefined))) {
        decir(sesion.sessionId, "Ahora mismo hay demasiada gente en este momento de la Historia. Probá en unos minutos.", "white");
        sesion.cola = [];
        if (enHistoria(user)) volverAlMundo(sesion);
        estadoDe(sesion.clave).adentro = false;
        guardar(sesion.clave);
        return false;
    }
    sesion.lugar = id;
    acomodarPersonajes(sesion);
    return true;
}

// Hasta la entrada de la mazmorra del paso, en el mundo. Adentro se entra desde ahí, solo o con el grupo.
function irALaPuerta(sesion: Sesion, paso: Extract<Paso, { tipo: "mazmorra" }>) {
    const puerta = puertaDe(paso.mazmorra);
    if (!puerta) return;
    aUnPuntoDelMundo(sesion, { map: puerta.map, x: puerta.x, y: puerta.y + 2 });
    decir(sesion.sessionId, "Llegaste a la entrada. Pisá la puerta para entrar, solo o con tu grupo.", "#FFD24A");
    enviarEstado(sesion.sessionId);
}

// Salió de una mazmorra o de un lugar por la puerta: vuelve al lugar del paso.
export function onRunLeft(sessionId: EntityId): boolean {
    const sesion = sesionDe(usuario(sessionId));
    if (!sesion) return getDungeons().endStoryRun(sessionId, DEFAULT_RETURN);
    const estado = estadoDe(sesion.clave);
    const paso = pasoDe(estado);
    // Del final se sale a Nix: la puerta ya le quedó abierta.
    if (paso.tipo === "jefe" && paso.lugar === FINAL && estado.hechos.includes(ABRE_FINAL)) {
        const puerta = puertaDe(FINAL);
        volverAlMundo(sesion, undefined, puerta ? { map: puerta.map, x: puerta.x, y: puerta.y + 2 } : undefined);
        enviarEstado(sessionId);
        return true;
    }
    // De la arena de un jefe se vuelve al paso de antes: desde ahí se puede entrar otra vez.
    if (paso.tipo === "jefe") volverAntesDe(sesion, paso);
    const ahora = pasoDe(estadoDe(sesion.clave));
    if (esDelMundo(ahora) || lugarDe(ahora.lugar)?.pueblo) volverAlMundo(sesion);
    else {
        sesion.lugar = null;
        empezarPasoSiHaceFalta(sesion);
    }
    enviarEstado(sessionId);
    return true;
}

// Al irse de la arena de un jefe, la historia retrocede al paso que lleva a ella.
function volverAntesDe(sesion: Sesion, paso: Paso) {
    const previo = PASOS[indiceDe(paso.id) - 1];
    if (!previo || previo.lugar === paso.lugar) return;
    const estado = estadoDe(sesion.clave);
    estado.paso = previo.id;
    estado.cuenta = 0;
    guardar(sesion.clave);
}

let ultimoAvisoSalida = 0;
export function onBlockedExit(sessionId: EntityId, aviso = "Más allá hay niebla. Primero hay que terminar lo que pasa acá.") {
    const sesion = sesionDe(usuario(sessionId));
    const now = Date.now();
    if (now - (sesion?.avisoSalidaAt ?? ultimoAvisoSalida) < 2_500) return;
    if (sesion) sesion.avisoSalidaAt = now;
    ultimoAvisoSalida = now;
    decir(sessionId, aviso, "white");
}

// --- Lo que pasa jugando ---

export function onNpcClick(ws: RuntimeClient, npc: { id: EntityId; historia?: string; historiaLugar?: string; pos: { x: number; y: number } }): boolean {
    const user = usuario(ws.id!);
    const sesion = sesionPara(ws.id!);
    const clave = String(npc.historia ?? "");
    if (!user || !sesion || sesion.pendiente) return true;
    const enCopia = enHistoria(user);
    const lugarId = enCopia ? sesion.lugar : (npc.historiaLugar ?? null);
    const personaje = lugarDe(lugarId)?.personajes?.find((entry) => entry.clave === clave);
    if (!personaje || (!enCopia && !seVe(personaje, estadoDe(sesion.clave)))) return true;
    if (Math.max(Math.abs(npc.pos.x - user.pos.x), Math.abs(npc.pos.y - user.pos.y)) > TALK_RANGE) {
        decir(ws.id!, `Acercate para hablar con ${nombreDe(clave)}.`, "white");
        return true;
    }
    if (user.dead) return true;
    const estado = estadoDe(sesion.clave);
    const paso = pasoDe(estado);
    if (personaje.lleva) {
        mostrar(sesion, { tipo: "dialogo", dialogo: personaje.lleva }, (opcion) => {
            if (opcion === "vamos") entrar(sesion.sessionId);
            return [];
        });
        return true;
    }
    const esSuPaso = paso.lugar === lugarId && enCopia !== esDelMundo(paso);
    if (esSuPaso && paso.tipo === "hablar" && paso.con === clave) {
        mostrar(sesion, { tipo: "dialogo", dialogo: paso.dialogo }, () => {
            const ahora = estadoDe(sesion.clave);
            ahora.activa = true;
            ahora.seguida ??= true;
            completarPaso(sesion);
            return [];
        });
        return true;
    }
    if (esSuPaso && paso.tipo === "mazmorra" && paso.con === clave) {
        // Trae el Ancla. Da igual cuándo la ganó, y si fue solo o en grupo.
        const ganada = yaGanada(sesion.clave, paso.mazmorra);
        const visto = estado.hechos.includes(`viaje:${paso.id}`);
        const charla = ganada ? (visto ? (paso.entrega ?? { lineas: [] }) : { lineas: [...paso.dialogo.lineas, ...(paso.entrega?.lineas ?? [])] }) : visto ? paso.otraVez : paso.dialogo;
        const alResponder = (opcion: string): Evento[] => {
            // Se busca de nuevo: si se reconectó con la charla abierta, el estado de antes ya no es el que se guarda.
            const ahora = estadoDe(sesion.clave);
            if (!visto) ahora.hechos.push(`viaje:${paso.id}`);
            ahora.activa = true;
            guardar(sesion.clave);
            if (ganada) entregarAncla(sesion, paso);
            else if (opcion === "llevame") irALaPuerta(sesion, paso);
            return [];
        };
        if (!charla.lineas.length) alResponder("");
        else mostrar(sesion, { tipo: "dialogo", dialogo: ganada ? charla : { ...charla, opciones: [{ id: "llevame", texto: "Llevame hasta la entrada" }, { id: "camino", texto: "Voy por mi cuenta" }] } }, alResponder);
        return true;
    }
    if (paso.tipo === "descubrir" && paso.sospechosos[clave] && !estado.hechos.includes(`${paso.id}:${clave}`)) {
        const sospechoso = paso.sospechosos[clave];
        const falso = paso.falsos.includes(clave);
        const lugarDelNpc = { ...npc.pos };
        mostrar(sesion, { tipo: "dialogo", dialogo: sospechoso.dialogo }, (opcion) => {
            if (opcion !== "acusar") return [{ tipo: "dialogo", dialogo: sospechoso.perdonado }];
            estadoDe(sesion.clave).hechos.push(`${paso.id}:${clave}`);
            guardar(sesion.clave);
            if (falso) alCerrarDialogo(sesion, () => desenmascarar(sesion, paso, lugarDelNpc));
            return [{ tipo: "dialogo", dialogo: sospechoso.acusado }];
        });
        return true;
    }
    if (paso.tipo === "rescatar" && paso.quienes[clave] && !estado.hechos.includes(`${paso.id}:${clave}`)) {
        if (enemigosCerca(sesion, npc.pos)) {
            decir(ws.id!, `${nombreDe(clave)} no se mueve mientras haya Ecos cerca.`, "white");
            return true;
        }
        mostrar(sesion, { tipo: "dialogo", dialogo: paso.quienes[clave] }, () => {
            estadoDe(sesion.clave).hechos.push(`${paso.id}:${clave}`);
            sumar(sesion);
            return [];
        });
        return true;
    }
    const antes = indiceDe(estado.paso) < indiceDe(personaje.desde);
    const charla = (estado.terminada ? personaje.despues : antes ? personaje.antes : undefined) ?? personaje.charla;
    if (charla?.length) {
        const texto = charla[Math.floor(Math.random() * charla.length)];
        mostrar(sesion, { tipo: "dialogo", dialogo: { lineas: [{ quien: clave, texto }] } });
    }
    return true;
}

const alCerrar = new Map<string, () => void>();
function alCerrarDialogo(sesion: Sesion, accion: () => void) {
    alCerrar.set(sesion.clave, accion);
}

function desenmascarar(sesion: Sesion, paso: Extract<Paso, { tipo: "descubrir" }>, en: { x: number; y: number }) {
    acomodarPersonajes(sesion);
    const info = getDungeons().runInfoOf(usuario(sesion.sessionId));
    const base = lugarDe(paso.lugar)?.entrada.map ?? 0;
    ponerEnemigo(sesion, info?.maps[base], paso.enemigo, { map: base, ...en });
}

function enemigosCerca(sesion: Sesion, pos: { x: number; y: number }): boolean {
    return [...sesion.enemigos].some((id) => {
        const enemigo = vars.npcs?.[id];
        return enemigo && Math.max(Math.abs(enemigo.pos.x - pos.x), Math.abs(enemigo.pos.y - pos.y)) <= 9;
    });
}

function yaGanada(clave: string, mazmorra: string): boolean {
    const trofeo = getDungeons().getDefinition(mazmorra)?.trofeo?.id;
    const progress = getProgressStore().getProgress({ _id: clave }) as { trofeos?: string[] };
    return Boolean(trofeo && progress.trofeos?.includes(trofeo));
}

function sumar(sesion: Sesion) {
    const estado = estadoDe(sesion.clave);
    const paso = pasoDe(estado);
    estado.cuenta++;
    guardar(sesion.clave);
    if (estado.cuenta >= totalDe(paso)) return completarPaso(sesion);
    acomodarPersonajes(sesion);
    enviarEstado(sesion.sessionId);
}

function entregarAncla(sesion: Sesion, paso: Extract<Paso, { tipo: "mazmorra" }>) {
    const estado = estadoDe(sesion.clave);
    if (!estado.anclas.includes(paso.ancla)) estado.anclas.push(paso.ancla);
    decir(sesion.sessionId, `Entregaste el ${ANCLAS[paso.ancla]}.`, "#FFD24A");
    completarPaso(sesion);
}

// Completó una mazmorra de la serie, solo o en grupo (dungeons.completeDungeon).
export function onDungeonCompleted(sessionId: EntityId, dungeonId: string) {
    const user = usuario(sessionId);
    const sesion = sesionPara(sessionId);
    if (!user || !sesion) return;
    const estado = estadoDe(sesion.clave);
    if (dungeonId === FINAL) {
        const falta = !estado.terminada || estado.activa;
        if (falta && estado.hechos.includes(ABRE_FINAL)) {
            estado.paso = PASOS.find((paso) => paso.tipo === "jefe" && paso.lugar === FINAL)!.id;
            completarPaso(sesion);
        } else salirDelFinal(sesion);
        return;
    }
    const paso = pasoDe(estado);
    if (paso.tipo === "mazmorra" && paso.mazmorra === dungeonId) decir(sessionId, `Tenés el ${ANCLAS[paso.ancla]}: llevaselo a ${nombreDe(paso.con)}.`, "#FFD24A");
    enviarEstado(sessionId);
}

// El que ya había terminado la Historia y volvió por gusto: un rato para juntar lo que cayó, y afuera.
function salirDelFinal(sesion: Sesion) {
    decir(sesion.sessionId, "La fuente quedó en calma. En unos segundos volvés a Nix.", "white");
    const corrida = getDungeons().runInfoOf(usuario(sesion.sessionId))?.id;
    const timer = setTimeout(() => {
        const user = usuario(sesion.sessionId);
        const info = getDungeons().runInfoOf(user);
        if (info?.id !== corrida || info?.dungeonId !== FINAL) return;
        if (enHistoria(user)) salir(sesion.sessionId);
        else getDungeons().leaveRun(sesion.sessionId, "Volviste a Nix.");
    }, SALIDA_FINAL_MS);
    timer.unref?.();
}

// Salió de una mazmorra común: si trae el Ancla que falta, puede volver directo a entregarla.
export function onDungeonLeft(sessionId: EntityId, dungeonId: string) {
    const user = usuario(sessionId);
    const sesion = sesionPara(sessionId);
    if (!user || !sesion) return;
    const estado = estadoDe(sesion.clave);
    const paso = pasoDe(estado);
    const lugar = lugarDe(paso.lugar);
    if (sesion.pendiente || !estado.activa || paso.tipo !== "mazmorra" || paso.mazmorra !== dungeonId || !lugar || !yaGanada(sesion.clave, dungeonId)) return enviarEstado(sessionId);
    const quien = nombreDe(paso.con);
    mostrar(
        sesion,
        { tipo: "dialogo", dialogo: { lineas: [{ quien: "vos", texto: `Tengo el ${ANCLAS[paso.ancla]}. ${quien} me espera en ${lugar.nombre}.` }], opciones: [{ id: "volver", texto: `Volver con ${quien} ahora` }, { id: "quedo", texto: "Me quedo por acá" }] } },
        (opcion) => {
            if (opcion === "volver") aUnPuntoDelMundo(sesion, alLadoDe(paso.lugar, paso.con) ?? lugar.entrada);
            return [];
        },
    );
}

function alLadoDe(lugarId: string, clave: string): Punto | null {
    const npc = enElMundo(lugarId, clave);
    return npc ? { map: Number(npc.map), x: npc.pos.x, y: npc.pos.y + 1 } : null;
}

export function onNpcDied(npc: { id?: EntityId; templateNpcIndex?: number }) {
    const id = String(npc.id ?? "");
    for (const sesion of sesiones.values()) {
        if (!sesion.enemigos.delete(id)) continue;
        const paso = pasoDe(estadoDe(sesion.clave));
        if (paso.tipo === "matar" || paso.tipo === "descubrir") sumar(sesion);
        return;
    }
}

// Lo llama storyBosses.ts cuando cae el jefe del lugar.
export function onBossDefeated(mapId: number, jefe: string) {
    const final = peleaFinal(FINAL);
    if (final?.jefe === jefe) return getDungeons().completeFor(mapId);
    for (const sesion of sesiones.values()) {
        const user = usuario(sesion.sessionId);
        if (!user || Number(user.map) !== mapId) continue;
        const paso = pasoDe(estadoDe(sesion.clave));
        if (paso.tipo === "jefe" && paso.jefe === jefe) completarPaso(sesion);
    }
}

export function onTorchLit(mapId: number, at: { x: number; y: number }) {
    for (const sesion of sesiones.values()) {
        const user = usuario(sesion.sessionId);
        const estado = estadoDe(sesion.clave);
        const paso = pasoDe(estado);
        if (!user || Number(user.map) !== mapId || paso.tipo !== "faroles") continue;
        const marca = `farol:${at.x},${at.y}`;
        if (estado.hechos.includes(marca)) return;
        estado.hechos.push(marca);
        const ultimo = estado.cuenta + 1 >= paso.cantidad;
        if (ultimo) getDungeons().solveRoomPuzzle(mapId, paso.sala, "La sombra que cerraba la plaza se deshace.");
        else decir(sesion.sessionId, "El farol prende y algo se afloja a lo lejos.", "#FFD24A");
        sumar(sesion);
    }
}

// Cada paso que da el jugador adentro de la Historia.
export function onStep(user: RuntimeCharacter) {
    const sesion = sesionDe(user as Usuario);
    if (!sesion || sesion.pendiente) return;
    const paso = pasoDe(estadoDe(sesion.clave));
    if (paso.tipo !== "llegar") return;
    const base = getDungeons().baseMapOf(Number(user.map));
    const { zona } = paso;
    if (base === zona.map && user.pos.x >= zona.x1 && user.pos.x <= zona.x2 && user.pos.y >= zona.y1 && user.pos.y <= zona.y2) completarPaso(sesion);
}

// Murió adentro: revive solo en el punto de control, sin perder nada. Devuelve true si la Historia se ocupa.
export function onPlayerDied(sessionId: EntityId): boolean {
    const user = usuario(sessionId);
    const sesion = sesionDe(user);
    if (!user || !sesion || !enHistoria(user)) return false;
    if (sesion.respawn) return true;
    decir(sessionId, "Caíste. El Caminante te levanta…", "white");
    sesion.respawn = setTimeout(() => {
        sesion.respawn = null;
        const vivo = usuario(sesion.sessionId);
        if (!vivo?.dead || sesiones.get(sesion.clave) !== sesion || !enHistoria(vivo)) return;
        getGame().revivirUsuario(sesion.sessionId, { full: true });
        const control = require("./storyBosses").checkpointOf(Number(vivo.map)) as Punto | null;
        getDungeons().respawnInRun(sesion.sessionId, control ?? undefined);
        enviarEstado(sesion.sessionId);
    }, RESPAWN_MS);
    return true;
}

export function faseDe(user: RuntimeCharacter | undefined): number {
    const clave = claveDe(user as Usuario);
    return clave ? estadoDe(clave).fase : 0;
}

export function guardarFase(user: RuntimeCharacter | undefined, fase: number) {
    const clave = claveDe(user as Usuario);
    // Entrando desde el mundo se pelea de corrido: solo la copia de la Historia guarda por dónde iba.
    if (!clave || !enHistoria(user)) return;
    estadoDe(clave).fase = fase;
    guardar(clave);
}

// --- Entrar y salir ---

function motivoNoEntra(user: Usuario): string | null {
    const en = user as Usuario & { huntersGame?: unknown; pvpChar?: unknown; bloodCastle?: boolean; hungerGames?: boolean; automaticTournament?: boolean; rankedMatchId?: unknown; jailMinutes?: number; navegando?: boolean };
    if (user.dead) return "Así no: primero tenés que revivir.";
    if (Number(en.jailMinutes ?? 0) > 0) return "Desde la cárcel no se va a ningún lado.";
    if (getDungeons().runInfoOf(user)) return "Salí primero de la mazmorra.";
    if (Number(user.map) >= 1000 || en.huntersGame || en.pvpChar || en.bloodCastle || en.hungerGames || en.automaticTournament || en.rankedMatchId) return "Desde acá no se puede seguir la Historia.";
    if (en.navegando) return "Bajate del barco para seguir la Historia.";
    if (!require("./safeZone").isSafeZonePosition(user.map, user.pos)) return "Andá a una zona segura (una ciudad) para seguir la Historia.";
    return null;
}

// Va a donde sigue la Historia: viaja a la ciudad del paso o entra a su copia.
export function entrar(sessionId: EntityId) {
    const user = usuario(sessionId);
    const sesion = sesionPara(sessionId);
    if (!user || !sesion) return;
    if (enHistoria(user)) return enviarEstado(sessionId);
    const motivo = motivoNoEntra(user);
    if (motivo) return decir(sessionId, motivo, "white");
    const estado = estadoDe(sesion.clave);
    if (estado.terminada && !estado.activa) return decir(sessionId, "Ya terminaste la Historia. Desde el menú podés empezarla de nuevo.", "white");
    const paso = pasoDe(estado);
    const lugar = lugarDe(paso.lugar);
    estado.seguida ??= true;
    guardar(sesion.clave);
    if (paso.tipo === "mazmorra" && momentoDe(sesion.clave, estado, paso) === "ir") return irALaPuerta(sesion, paso);
    if (esDelMundo(paso)) {
        if (lugar && Number(user.map) !== lugar.entrada.map) aUnPuntoDelMundo(sesion, lugar.entrada);
    } else sesion.avanza = true;
    seguir(sesion);
}

// Sale de su copia y vuelve al mundo. El paso queda como estaba.
export function salir(sessionId: EntityId, mensaje = "Volviste al mundo. Podés seguir la Historia cuando quieras.") {
    const sesion = sesionPara(sessionId);
    if (!sesion || !enHistoria(usuario(sessionId))) return;
    alCerrar.delete(sesion.clave);
    sesion.pendiente = null;
    sesion.cola = [];
    sesion.avanza = false;
    volverAlMundo(sesion);
    if (mensaje) decir(sessionId, mensaje);
    enviarEstado(sessionId);
}

// Volver a empezar desde el principio (los premios ya cobrados no se repiten).
function reiniciar(sessionId: EntityId) {
    const sesion = sesionPara(sessionId);
    if (!sesion) return;
    salir(sessionId, "");
    const estado = estadoDe(sesion.clave);
    Object.assign(estado, { ...estadoNuevo(), cobrados: estado.cobrados, cinematicas: estado.cinematicas, terminada: estado.terminada, activa: true, seguida: true });
    guardar(sesion.clave);
    decir(sessionId, "La Historia empieza de nuevo. Ramona te espera en Ullathorpe.", "#FFD24A");
    enviarEstado(sessionId);
}

// Al entrar al juego: si su copia sigue viva, sigue ahí; si no, está en el mundo y la retoma cuando quiera.
export function onLogin(sessionId: EntityId) {
    const user = usuario(sessionId);
    const sesion = sesionPara(sessionId);
    if (!user || !sesion) return;
    aplicarTitulo(user);
    const estado = estadoDe(sesion.clave);
    if (enHistoria(user)) {
        if (user.dead) onPlayerDied(sessionId);
        return enviarEstado(sessionId);
    }
    if (estado.adentro || sesion.lugar !== null) {
        estado.adentro = false;
        guardar(sesion.clave);
        Object.assign(sesion, { lugar: null, pendiente: null, cola: [], avanza: false });
        sesion.puestos.clear();
        sesion.enemigos.clear();
    }
    enviarEstado(sessionId);
}

export function onDisconnect(user: RuntimeCharacter | undefined) {
    const sesion = sesionDe(user as Usuario);
    if (!sesion) return;
    if (sesion.respawn) clearTimeout(sesion.respawn);
    sesion.respawn = null;
    // Adentro de una copia queda por si vuelve; en el mundo no hay nada que cuidar.
    if (!enHistoria(user) && !sesion.pendiente) sesiones.delete(sesion.clave);
}

// Lo que se manda como clan: el clan y, después de un salto de línea, el título. El cliente los separa.
export function clanConTitulo(character: { clan?: string; tituloHistoria?: string } | undefined): string {
    const clan = String(character?.clan ?? "");
    return character?.tituloHistoria ? `${clan}\n${character.tituloHistoria}` : clan;
}

// El título del final va debajo del nombre, como la etiqueta de los personajes.
function aplicarTitulo(user: Usuario | undefined) {
    const clave = claveDe(user);
    if (!user || !clave) return;
    (user as { tituloHistoria?: string }).tituloHistoria = estadoDe(clave).terminada ? "Sin Reflejo" : undefined;
}

// --- Comandos (los manda la pantalla de la Historia) ---

// Los que saltan pasos o bajan la vida del jefe: solo un GM o un server levantado para desarrollo.
const puedeProbar = (user: Usuario | undefined) => process.env.NODE_ENV === "development" || Number(user?.privileges ?? 0) === 1;

export function handleCommand(sessionId: EntityId, texto: string) {
    const [accion, ...resto] = texto.trim().split(/\s+/);
    const user = usuario(sessionId);
    const sesion = sesionDe(user);
    switch ((accion ?? "").toLowerCase()) {
        case "entrar":
            return entrar(sessionId);
        case "salir":
            return salir(sessionId);
        // Mostrar o esconder el objetivo.
        case "mostrar": {
            const propia = sesionPara(sessionId);
            if (!propia) return;
            estadoDe(propia.clave).seguida = resto[0] !== "0";
            guardar(propia.clave);
            return enviarEstado(sessionId);
        }
        case "listo":
        case "opcion": {
            if (!sesion) return;
            responder(sesion, Number(resto[0]), resto[1]);
            const accionPendiente = alCerrar.get(sesion.clave);
            // La acusación se resuelve cuando se cierra lo que contesta el acusado.
            if (accionPendiente && !sesion.pendiente) {
                alCerrar.delete(sesion.clave);
                accionPendiente();
                enviarEstado(sessionId);
            }
            return;
        }
        case "reiniciar":
            return reiniciar(sessionId);
        case "estado":
            return enviarEstado(sessionId);
        // Para probar: va a un punto de su copia (mapa base, x, y).
        case "ir": {
            if (!puedeProbar(user)) return;
            if (enHistoria(user)) getDungeons().respawnInRun(sessionId, { map: Number(resto[0]), x: Number(resto[1]), y: Number(resto[2]) });
            return;
        }
        // Para probar: deja al jefe con esa parte de la vida (0 a 1).
        case "vida": {
            if (!puedeProbar(user)) return;
            if (user && getDungeons().runInfoOf(user)) require("./storyBosses").ponerVida(Number(user.map), Number(resto[0]));
            return;
        }
        // Para probar: salta a un paso (solo en desarrollo o un GM).
        case "paso": {
            if (!puedeProbar(user)) return;
            const clave = claveDe(user);
            if (!user || !clave) return;
            if (!PASOS.some((paso) => paso.id === resto[0])) return decir(sessionId, `Pasos: ${PASOS.map((paso) => paso.id).join(", ")}`, "white");
            salir(sessionId, "");
            const estado = estadoDe(clave);
            Object.assign(estado, { terminada: false, activa: true, paso: resto[0], cuenta: 0, fase: Number(resto[1] ?? 0), hechos: [], anclas: Object.keys(ANCLAS).slice(0, PASOS.slice(0, indiceDe(resto[0])).filter((paso) => paso.tipo === "mazmorra").length) });
            if (indiceDe(resto[0]) > PASOS.findIndex((paso) => paso.lugar === FINAL) - 1) estado.hechos.push(ABRE_FINAL);
            // Con las mazmorras hechas y el nivel que ya tendría a esa altura.
            const anteriores = PASOS.slice(0, indiceDe(resto[0]));
            const hechas = anteriores.flatMap((paso) => (paso.tipo === "mazmorra" ? [getDungeons().getDefinition(paso.mazmorra)] : []));
            const progreso = getProgressStore().getProgress({ _id: clave }) as { trofeos?: string[]; dungeonItems?: string[] };
            progreso.trofeos = hechas.map((def) => String(def.trofeo?.id));
            progreso.dungeonItems = hechas.map((def) => String(def.itemMazmorra?.id));
            guardar(clave);
            const premios = anteriores.flatMap((paso) => paso.al_terminar ?? []);
            subirHasta(sessionId, user, Math.max(1, ...hechas.map((def) => Number(def.sube ?? 0)), ...premios.map((evento) => (evento.tipo === "premio" ? (evento.nivelHasta ?? 0) : 0))));
            entrar(sessionId);
            const propia = sesionPara(sessionId);
            if (propia && !enHistoria(user)) {
                propia.avanza = true;
                seguir(propia);
            }
            return;
        }
        default:
            decir(sessionId, "La Historia se maneja desde su botón.", "white");
    }
}

export function _resetForTests() {
    for (const sesion of sesiones.values()) if (sesion.respawn) clearTimeout(sesion.respawn);
    sesiones.clear();
    alCerrar.clear();
}

module.exports = {
    ponerPersonajesDelMundo,
    destinosDe,
    siguiendo,
    clanConTitulo,
    estadoDe,
    enHistoria,
    keepsWorldNpc,
    worldReturnOf,
    factorsFor,
    enviarEstado,
    onRunLeft,
    onDungeonLeft,
    motivoFinal,
    peleaFinal,
    onBlockedExit,
    onNpcClick,
    onDungeonCompleted,
    onNpcDied,
    onBossDefeated,
    onTorchLit,
    onStep,
    onPlayerDied,
    faseDe,
    guardarFase,
    entrar,
    salir,
    onLogin,
    onDisconnect,
    handleCommand,
    _resetForTests,
};
