// Lo propio de la Montaña de Ceniza (docs/mazmorras/04-ROCA_DE_LA_TORTUGA.md, sección 6):
//
// - la roca que rueda: se empuja con un clic y después se la guía con las teclas de caminar, sin moverse del lugar. Por donde pasa,
//   los pozos y la lava quedan tapados. La de camino puede volver sobre lo tapado y se gasta sola; la de premio no repite
//   baldosa, y si queda trabada sin tapar todo, vuelve a su lugar y se destapa lo que había tapado;
// - la lava honda: no se camina. El que cae se quema y vuelve a la última baldosa firme (dungeons.ts la llama en vez de
//   quemar de a poco);
// - las burbujas de los pasadizos: avisan y saltan, y queman alrededor a los que no están en el aire;
// - los corazones: curan al pisarlos, una vez por corrida;
// - la estatua del ojo: solo la cierra una flecha, y resuelve la sala;
// - los cuervos, que vuelan (no les llega nada) y cada tanto se posan; los diablillos, que escupen fuego en línea recta; y
//   las momias, que con el Polvo de Fuego quedan en los huesos.
//
// Los datos salen de `ceniza` en specials.json (scripts/buildDungeonMaps.ts). La roca, las burbujas y la erupción las
// dibuja el cliente (engine/dungeonAsh.ts).
import type { EntityId, RuntimeCharacter, RuntimeClient } from "./types/runtime";

export {};

const vars = require("./vars");

// Roca
const ROLL_STEP_MS = 170;
const ROCK_IDLE_START_MS = 5_000;
const ROCK_IDLE_PATH_MS = 2_500;
const ROCK_IDLE_PRIZE_MS = 12_000;
const ROCK_STUCK_MS = 1_400;
const ROCK_REPEAT_MS = 700;
// El que guía queda quieto este tiempo como mucho; cada orden lo renueva.
const STEER_MS = 20_000;

// Lava
const LAVA_FALL_DAMAGE = 0.1;
const LAVA_FALL_COOLDOWN_MS = 1_000;
const BUBBLE_CYCLE_MS = 3_200;
const BUBBLE_WARN_MS = 850;
const BUBBLE_BURST_MS = 380;
const BUBBLE_DAMAGE = 0.1;

const HEART_HEAL = 0.4;

// Criaturas
const CROW_FLY_MS = 3_500;
const CROW_REST_MS = 2_400;
const SPIT_EVERY_MS = 3_000;
const SPIT_RANGE = 6;
const SPIT_TILE_MS = 130;
const SPIT_DAMAGE = 0.09;

type Pos = { x: number; y: number };
type Player = RuntimeCharacter & { dead?: boolean; hp?: number; maxHp?: number; dungeonMotion?: { tipo: string; until: number } | null };
export type AshData = {
    lavaHonda: boolean;
    rocas: Array<{ x: number; y: number; premio: boolean; sala: number }>;
    ojos: Array<{ x: number; y: number; sala: number }>;
    corazones: string[];
    burbujas: Array<{ x: number; y: number; sala: number }>;
    bloquesEste: string[];
    salasBoton: number[];
};
type Rock = {
    id: number;
    mapId: number;
    sala: number;
    premio: boolean;
    home: Pos;
    pos: Pos;
    // Lo que tiene que tapar (los pozos y la lava que se tocan con ella) y lo que ya tapó.
    tiles: Set<string>;
    covered: Set<string>;
    estado: "casa" | "rueda" | "gastada";
    quien: EntityId | null;
    desde: Pos;
    order: Pos | null;
    orderAt: number;
    moved: boolean;
    readyAt: number;
    stuckAt: number;
    repeatAt: number;
};
type MapState = {
    mapId: number;
    data: AshData;
    rocks: Rock[];
    closedEyes: Set<string>;
    hearts: Set<string>;
    bubbles: Array<{ x: number; y: number; phase: number; stage: number }>;
};
type Flyer = { id: string; mapId: number; flying: boolean; until: number; shown: boolean | null; shownAt: number };

const maps = new Map<number, MapState>();
const flyers = new Map<string, Flyer>();
const spitters = new Map<string, { id: string; mapId: number; nextAt: number }>();
// La última baldosa firme de cada personaje: ahí vuelve el que cae a la lava.
const firm = new Map<string, { mapId: number; x: number; y: number }>();
const burnedAt = new Map<string, number>();
let rockSeq = 0;

const getDungeons = () => require("./dungeons");
const getMotion = () => require("./dungeonMotion");
const getProtocol = () => require("./protocol");
const getHandleProtocol = () => require("./handleProtocol");

const keyOf = (x: number, y: number) => `${x},${y}`;
const DIRS: Pos[] = [{ x: 0, y: -1 }, { x: 0, y: 1 }, { x: 1, y: 0 }, { x: -1, y: 0 }];

function parse(key: string): Pos {
    const [x, y] = key.split(",").map(Number);
    return { x, y };
}

const clientOf = (id: EntityId) => vars.clients?.[id] as RuntimeClient | undefined;

function tell(id: EntityId, message: string) {
    const client = clientOf(id);
    if (client) getHandleProtocol().console(message, "white", 0, 0, client);
}

function playersOn(mapId: number): Player[] {
    return (Object.values(vars.personajes ?? {}) as Player[]).filter((user) => user && !user.dead && !(user as { cerrado?: unknown }).cerrado && Number(user.map) === mapId);
}

function stateOf(mapId: number): MapState | null {
    const known = maps.get(mapId);
    if (known) return known;
    const data = getDungeons().ashDataOf(mapId) as AshData | null;
    if (!data) return null;
    const state: MapState = {
        mapId,
        data,
        rocks: data.rocas.map((rock) => {
            const home = { x: rock.x, y: rock.y };
            return {
                id: ++rockSeq,
                mapId,
                sala: rock.sala,
                premio: rock.premio,
                home,
                pos: { ...home },
                tiles: hazardsAround(mapId, home),
                covered: new Set<string>(),
                estado: "casa" as const,
                quien: null,
                desde: { ...home },
                order: null,
                orderAt: 0,
                moved: false,
                readyAt: 0,
                stuckAt: 0,
                repeatAt: 0,
            };
        }),
        closedEyes: new Set(),
        hearts: new Set(data.corazones),
        bubbles: data.burbujas.map((bubble, index) => ({ x: bubble.x, y: bubble.y, phase: (index * 1_130) % BUBBLE_CYCLE_MS, stage: 0 })),
    };
    maps.set(mapId, state);
    return state;
}

// Los pozos y la lava que se tocan con la roca: es lo que puede tapar.
function hazardsAround(mapId: number, home: Pos): Set<string> {
    const dungeons = getDungeons();
    const found = new Set<string>();
    const queue = [home];
    while (queue.length) {
        const tile = queue.pop()!;
        for (const dir of DIRS) {
            const next = { x: tile.x + dir.x, y: tile.y + dir.y };
            const key = keyOf(next.x, next.y);
            if (found.has(key) || !dungeons.isHazard(mapId, next.x, next.y)) continue;
            found.add(key);
            queue.push(next);
        }
    }
    return found;
}

// --- La roca que rueda ---

export function rockAt(mapId: number, x: number, y: number): boolean {
    return Boolean(stateOf(mapId)?.rocks.some((rock) => rock.estado !== "gastada" && rock.pos.x === x && rock.pos.y === y));
}

const rockOf = (userId: EntityId): Rock | null => {
    for (const state of maps.values()) {
        for (const rock of state.rocks) if (rock.estado === "rueda" && rock.quien !== null && String(rock.quien) === String(userId)) return rock;
    }
    return null;
};

function rockPacket(rock: Rock, estado: "rueda" | "quieta" | "fin", extra: Record<string, unknown> = {}) {
    const handleProtocol = getHandleProtocol();
    for (const user of playersOn(rock.mapId)) {
        const client = clientOf(user.id);
        if (client) handleProtocol.dungeonBoss({ id: rock.id, tipo: "roca", estado, x: rock.pos.x, y: rock.pos.y, ...extra }, client);
    }
}

function motionPacket(rock: Rock, user: Player, tipo: "roca" | "rocaFin") {
    const handleProtocol = getHandleProtocol();
    const client = clientOf(user.id);
    if (client) handleProtocol.dungeonMotion({ id: Number(user.id), tipo, heading: Number((user as { heading?: number }).heading ?? 2), ms: STEER_MS, to: rock.pos }, client);
}

// Clic en la roca: el que está al lado la empuja y se queda guiándola.
export function pushRock(user: Player, x: number, y: number) {
    const mapId = Number(user.map);
    const rock = stateOf(mapId)?.rocks.find((entry) => entry.pos.x === x && entry.pos.y === y && entry.estado !== "gastada");
    if (!rock) return;
    if (rock.estado === "rueda") return tell(user.id, "Ya la está guiando alguien.");
    const dir = { x: x - user.pos.x, y: y - user.pos.y };
    if (Math.abs(dir.x) + Math.abs(dir.y) !== 1) return tell(user.id, "Ponete al lado de la roca para empujarla.");
    if (getMotion().isMoving(user)) return;
    const now = Date.now();
    rock.estado = "rueda";
    rock.quien = user.id;
    rock.desde = { x: user.pos.x, y: user.pos.y };
    rock.moved = false;
    rock.stuckAt = 0;
    rock.order = canRoll(rock, dir) ? dir : null;
    rock.orderAt = now;
    rock.readyAt = now;
    rock.repeatAt = now + ROCK_REPEAT_MS;
    getDungeons().setDungeonObject(mapId, x, y, 0);
    user.dungeonMotion = { tipo: "roca", until: now + STEER_MS };
    motionPacket(rock, user, "roca");
    rockPacket(rock, "quieta");
    tell(user.id, rock.premio ? "Guiala como si caminaras: tapa los pozos por donde pasa, pero no vuelve sobre lo tapado." : "Guiala como si caminaras: tapa los pozos y la lava por donde pasa.");
}

// Una flecha del que guía. Devuelve true si estaba guiando una roca.
export function steer(user: RuntimeCharacter, heading: number): boolean {
    const rock = rockOf(user.id);
    if (!rock) return false;
    const now = Date.now();
    rock.order = getMotion().headingOffset(heading);
    rock.orderAt = now;
    (user as Player).dungeonMotion = { tipo: "roca", until: now + STEER_MS };
    return true;
}

function canRoll(rock: Rock, dir: Pos): boolean {
    const to = { x: rock.pos.x + dir.x, y: rock.pos.y + dir.y };
    const key = keyOf(to.x, to.y);
    const isHome = to.x === rock.home.x && to.y === rock.home.y;
    if (rock.premio ? !rock.tiles.has(key) || rock.covered.has(key) : !rock.tiles.has(key) && !isHome) return false;
    return !vars.mapa[rock.mapId]?.[to.y]?.[to.x]?.blocked && !vars.mapData[rock.mapId]?.[to.y]?.[to.x]?.id;
}

function stepRock(rock: Rock, dir: Pos, now: number) {
    const dungeons = getDungeons();
    const from = { ...rock.pos };
    const to = { x: from.x + dir.x, y: from.y + dir.y };
    const key = keyOf(to.x, to.y);
    rock.pos = to;
    rock.moved = true;
    rock.readyAt = now + ROLL_STEP_MS;
    rock.repeatAt = now + ROCK_REPEAT_MS;
    dungeons.setRollingBlocked(rock.mapId, from.x, from.y, false);
    dungeons.setRollingBlocked(rock.mapId, to.x, to.y, true);
    if (rock.tiles.has(key) && !rock.covered.has(key)) {
        rock.covered.add(key);
        dungeons.coverPit(rock.mapId, to.x, to.y);
    }
    rockPacket(rock, "rueda", { desde: from, ms: ROLL_STEP_MS });
    if (rock.covered.size >= rock.tiles.size) {
        if (rock.premio) dungeons.solveRoomPuzzle(rock.mapId, rock.sala, "¡La roca tapó todo el pozo!");
        spend(rock);
    } else if (rock.premio && !DIRS.some((next) => canRoll(rock, next))) {
        rock.stuckAt = now;
    }
}

// El que guiaba vuelve a caminar.
function letGo(rock: Rock) {
    const user = rock.quien === null ? undefined : (vars.personajes?.[rock.quien] as Player | undefined);
    rock.quien = null;
    rock.order = null;
    if (!user || user.dungeonMotion?.tipo !== "roca") return;
    user.dungeonMotion = null;
    motionPacket(rock, user, "rocaFin");
    const client = clientOf(user.id);
    if (client) getProtocol().syncOwnPosition(client);
}

// Se deshace: la baldosa donde quedó se pisa.
function spend(rock: Rock) {
    rock.estado = "gastada";
    rock.stuckAt = 0;
    getDungeons().setRollingBlocked(rock.mapId, rock.pos.x, rock.pos.y, false);
    rockPacket(rock, "fin");
    getDungeons().playDungeonSound(rock.mapId, rock.pos, "derrumbe");
    letGo(rock);
}

function goHome(rock: Rock) {
    rock.estado = "casa";
    rock.pos = { ...rock.home };
    getDungeons().setRollingBlocked(rock.mapId, rock.home.x, rock.home.y, true);
    getDungeons().setDungeonObject(rock.mapId, rock.home.x, rock.home.y, getDungeons().DUNGEON_OBJ.roca);
}

// La de premio quedó trabada: se destapa lo que tapó (el que está parado encima, cae) y vuelve a su lugar.
function resetPrize(rock: Rock) {
    const dungeons = getDungeons();
    const { quien } = rock;
    spend(rock);
    for (const key of rock.covered) dungeons.uncoverPit(rock.mapId, parse(key).x, parse(key).y);
    const uncovered = new Set(rock.covered);
    rock.covered.clear();
    if (quien !== null) tell(quien, "La roca se deshizo y los pozos volvieron a abrirse. Está otra vez en su lugar.");
    for (const user of playersOn(rock.mapId)) {
        const client = clientOf(user.id);
        if (client && uncovered.has(keyOf(user.pos.x, user.pos.y))) dungeons.fallIfHazard(client, user);
    }
    if (!vars.mapData[rock.mapId]?.[rock.home.y]?.[rock.home.x]?.id) goHome(rock);
}

function tickRock(rock: Rock, now: number) {
    if (rock.estado === "casa") return;
    if (rock.estado === "gastada") {
        if (rock.covered.size >= rock.tiles.size) return;
        // La de camino vuelve cuando no queda nadie en la sala: así nunca le corta el paso al que ya cruzó.
        const roomAt = getDungeons().roomAt;
        const someone = playersOn(rock.mapId).some((user) => (rock.premio ? user.pos.x === rock.home.x && user.pos.y === rock.home.y : roomAt(rock.mapId, user.pos.x, user.pos.y) === rock.sala));
        if (!someone && !vars.mapData[rock.mapId]?.[rock.home.y]?.[rock.home.x]?.id) goHome(rock);
        return;
    }
    const user = rock.quien === null ? undefined : (vars.personajes?.[rock.quien] as Player | undefined);
    const gone = !user || user.dead || !clientOf(user.id) || Number(user.map) !== rock.mapId || user.pos.x !== rock.desde.x || user.pos.y !== rock.desde.y;
    const idleLimit = !rock.moved ? ROCK_IDLE_START_MS : rock.premio ? ROCK_IDLE_PRIZE_MS : ROCK_IDLE_PATH_MS;
    if (gone || (rock.stuckAt ? now - rock.stuckAt >= ROCK_STUCK_MS : now - rock.orderAt >= idleLimit)) {
        // Sin moverla no se gasta: queda donde estaba.
        if (!rock.moved) {
            rockPacket(rock, "fin", { callada: true });
            letGo(rock);
            return goHome(rock);
        }
        return rock.premio ? resetPrize(rock) : spend(rock);
    }
    if (!rock.stuckAt && rock.order && now >= rock.readyAt) {
        const dir = rock.order;
        rock.order = null;
        if (canRoll(rock, dir)) return stepRock(rock, dir, now);
    }
    if (now >= rock.repeatAt) {
        rock.repeatAt = now + ROCK_REPEAT_MS;
        rockPacket(rock, "quieta");
    }
}

// --- La lava honda ---

// La última baldosa firme que pisó (la llama dungeons.ts después de cada paso).
export function onStep(user: Player) {
    const mapId = Number(user.map);
    const state = stateOf(mapId);
    if (!state) return;
    const { x, y } = user.pos;
    if (!getDungeons().isHazard(mapId, x, y)) firm.set(String(user.id), { mapId, x, y });
    const key = keyOf(x, y);
    if (!state.hearts.has(key)) return;
    const max = Number(user.maxHp ?? 0);
    if (user.dead || Number(user.hp ?? 0) >= max) return;
    state.hearts.delete(key);
    const heal = Math.max(1, Math.round(max * HEART_HEAL));
    user.hp = Math.min(max, Number(user.hp ?? 0) + heal);
    getDungeons().setDungeonObject(mapId, x, y, 0);
    getDungeons().playDungeonSound(mapId, user.pos, "oro");
    const client = clientOf(user.id);
    if (!client) return;
    getHandleProtocol().updateHP(user.hp, client);
    getHandleProtocol().dialog(user.id, `+${heal}`, "", "#7dff9a", 0, client);
}

// Cayó a la lava: se quema y vuelve a tierra. `walking`: el paso todavía no se dio, alcanza con no darlo. Devuelve adónde
// vuelve, o null si se queda donde está.
export function fallIntoLava(user: Player, walking: boolean, burn: (fraction: number, message: string) => void): Pos | null {
    const id = String(user.id);
    const now = Date.now();
    const back = firm.get(id);
    if (now - (burnedAt.get(id) ?? 0) >= LAVA_FALL_COOLDOWN_MS) {
        burnedAt.set(id, now);
        burn(LAVA_FALL_DAMAGE, "Caíste a la lava:");
    }
    return walking || !back || back.mapId !== Number(user.map) ? null : { x: back.x, y: back.y };
}

function tickBubbles(state: MapState, now: number) {
    const dungeons = getDungeons();
    for (const bubble of state.bubbles) {
        const t = (now + bubble.phase) % BUBBLE_CYCLE_MS;
        const stage = t < BUBBLE_WARN_MS ? 1 : t < BUBBLE_WARN_MS + BUBBLE_BURST_MS ? 2 : 0;
        if (stage !== bubble.stage) {
            bubble.stage = stage;
            if (stage) dungeons.effectPacket(state.mapId, bubble, stage === 1 ? "lavaBurbuja" : "lavaErupcion");
        }
        if (stage !== 2) continue;
        for (const user of playersOn(state.mapId)) {
            if (Math.abs(user.pos.x - bubble.x) + Math.abs(user.pos.y - bubble.y) > 1 || getMotion().isAirborne(user)) continue;
            const id = String(user.id);
            if (now - (burnedAt.get(id) ?? 0) < LAVA_FALL_COOLDOWN_MS) continue;
            burnedAt.set(id, now);
            dungeons.burnPlayer(user, BUBBLE_DAMAGE, "Te salpicó la lava:");
        }
    }
}

// --- La estatua del ojo ---

export function eyeAt(mapId: number, x: number, y: number): boolean {
    const state = stateOf(mapId);
    return Boolean(state?.data.ojos.some((eye) => eye.x === x && eye.y === y) && !state.closedEyes.has(keyOf(x, y)));
}

export function closeEye(mapId: number, x: number, y: number) {
    const state = stateOf(mapId);
    if (!state || !eyeAt(mapId, x, y)) return;
    const eye = state.data.ojos.find((entry) => entry.x === x && entry.y === y)!;
    state.closedEyes.add(keyOf(x, y));
    getDungeons().setShrineObject(mapId, x, y, getDungeons().DUNGEON_OBJ.estatuaOjoCerrada, true);
    const open = state.data.ojos.some((entry) => entry.sala === eye.sala && !state.closedEyes.has(keyOf(entry.x, entry.y)));
    if (!open) getDungeons().solveRoomPuzzle(mapId, eye.sala, "¡La flecha le cerró el ojo a la estatua!");
}

// --- Criaturas ---

const templateOf = (npc: { templateNpcIndex?: number } | undefined): { vuela?: boolean; escupeFuego?: boolean; quemadaEn?: number } => vars.datNpc?.[Number(npc?.templateNpcIndex ?? 0)] ?? {};

export function register(npc: any): boolean {
    const template = templateOf(npc);
    const id = String(npc.id);
    const mapId = Number(npc.map);
    const now = Date.now();
    if (template.vuela) flyers.set(id, { id, mapId, flying: true, until: now + CROW_FLY_MS * (0.4 + Math.random() * 0.6), shown: null, shownAt: 0 });
    if (template.escupeFuego) spitters.set(id, { id, mapId, nextAt: now + 1_000 + Math.random() * SPIT_EVERY_MS });
    return false;
}

export function invulnerableReason(npc: { id?: EntityId } | undefined): string | null {
    return flyers.get(String(npc?.id ?? ""))?.flying ? "Está volando: esperá a que se pose." : null;
}

function tickFlyer(flyer: Flyer, now: number) {
    const npc = vars.npcs?.[flyer.id];
    if (!npc) return void flyers.delete(flyer.id);
    if (flyer.flying ? now >= flyer.until : now >= flyer.until || !npc.paralizado) {
        flyer.flying = !flyer.flying;
        flyer.until = now + (flyer.flying ? CROW_FLY_MS : CROW_REST_MS);
        npc.paralizado = !flyer.flying;
        npc.cooldownParalizado = flyer.flying ? 0 : now;
    }
    // La altura se repite: el que recién llega también tiene que verlo en el aire.
    if (flyer.shown === flyer.flying && now - flyer.shownAt < 1_200) return;
    flyer.shown = flyer.flying;
    flyer.shownAt = now;
    const handleProtocol = getHandleProtocol();
    for (const user of playersOn(flyer.mapId)) {
        const client = clientOf(user.id);
        if (client && Math.abs(user.pos.x - npc.pos.x) <= 16 && Math.abs(user.pos.y - npc.pos.y) <= 16) handleProtocol.dungeonBoss({ tipo: "historia", que: "vuela", id: Number(npc.id), alto: flyer.flying ? 22 : 0 }, client);
    }
}

function tickSpitter(spitter: { id: string; mapId: number; nextAt: number }, now: number) {
    const npc = vars.npcs?.[spitter.id];
    if (!npc) return void spitters.delete(spitter.id);
    if (now < spitter.nextAt || npc.paralizado) return;
    const dungeons = getDungeons();
    const sala = dungeons.roomAt(spitter.mapId, npc.pos.x, npc.pos.y);
    for (const user of playersOn(spitter.mapId)) {
        const dx = user.pos.x - npc.pos.x;
        const dy = user.pos.y - npc.pos.y;
        const distance = Math.abs(dx) + Math.abs(dy);
        if ((dx && dy) || distance < 2 || distance > SPIT_RANGE || dungeons.roomAt(spitter.mapId, user.pos.x, user.pos.y) !== sala) continue;
        spitter.nextAt = now + SPIT_EVERY_MS;
        const dir = { x: Math.sign(dx), y: Math.sign(dy) };
        const headings = vars.direcciones;
        npc.heading = dir.x ? (dir.x > 0 ? headings.right : headings.left) : dir.y > 0 ? headings.down : headings.up;
        dungeons.turnNpc(npc);
        require("./dungeonShrine").fireLine(spitter.mapId, npc.pos, dir, SPIT_TILE_MS, SPIT_DAMAGE, "Te quemó la bola de fuego de un Diablillo:");
        return;
    }
}

// El Polvo de Fuego sobre una momia: queda el esqueleto. Devuelve true si ya quedó resuelto así.
export function burnWrapped(npc: any): boolean {
    const bones = templateOf(npc).quemadaEn;
    if (!bones) return false;
    const mapId = Number(npc.map);
    const pos = { x: npc.pos.x, y: npc.pos.y };
    const dungeons = getDungeons();
    const sala = dungeons.roomAt(mapId, pos.x, pos.y);
    if (sala === undefined) return false;
    dungeons.effectPacket(mapId, pos, "revive");
    dungeons.despawnRunNpc(npc);
    dungeons.spawnRunNpc(mapId, bones, pos, sala);
    return true;
}

export function onNpcDied(npc: { id?: EntityId }) {
    const id = String(npc.id ?? "");
    flyers.delete(id);
    spitters.delete(id);
}

export function forgetMap(mapId: number) {
    maps.delete(mapId);
    for (const [id, flyer] of flyers) if (flyer.mapId === mapId) flyers.delete(id);
    for (const [id, spitter] of spitters) if (spitter.mapId === mapId) spitters.delete(id);
    for (const [id, spot] of firm) if (spot.mapId === mapId) firm.delete(id);
}

// --- Cada 50 ms, por mapa de la corrida ---

export function tick(mapId: number, now: number) {
    const state = stateOf(mapId);
    if (state) {
        for (const rock of state.rocks) tickRock(rock, now);
        tickBubbles(state, now);
    }
    for (const flyer of flyers.values()) if (flyer.mapId === mapId) tickFlyer(flyer, now);
    for (const spitter of spitters.values()) if (spitter.mapId === mapId) tickSpitter(spitter, now);
}

// Para las pruebas.
export function _rocksOf(mapId: number): Rock[] {
    return stateOf(mapId)?.rocks ?? [];
}

module.exports = { register, onNpcDied, forgetMap, tick, invulnerableReason, burnWrapped, rockAt, pushRock, steer, eyeAt, closeEye, onStep, fallIntoLava, _rocksOf };
