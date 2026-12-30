import { Graphics, type Sprite, type Texture } from "pixi.js";
import type { DungeonBossPayload } from "../../../lib/aowProtocol";
import { syncDisplayObjectToEntityFXRow } from "../rendering/rowLayerContainers";
import { art, artFrame, artProgress, artSprite, isPosing, playArt, pose, POSE, putOnFloor, showFrame } from "./dungeonArt";
import type { Engine } from "./Engine";

// Los jefes del Santuario de las Máscaras (server/src/dungeonShrineBosses.ts):
// - la bola de hierro del Machacador: en el piso con su sombra, arriba de la cabeza del Machacador o volando en arco
//   (en las manos de un jugador la dibuja dungeonTools.ts);
// - las Serpientes Glotonas se tragan la bomba, se inflan cuando les explota adentro y eructan humo;
// - el Rostro de Piedra es una cara en el piso (la criatura de AO no se dibuja): aparece de a poco, a veces abre la
//   boca, se enoja con cada bomba y se esconde un rato;
// - sus pozos: el piso se raja, se abre un agujero que gira y se vuelve a cerrar.

const TILE = 32;
const HELD_Y = -58;
const BALL_ARC = 22;
const STALE_MS = 3_000;
const FACE_FADE_MS = 800;
const FACE_ANGRY_MS = 500;
const FACE_DEATH_MS = 2_500;
const MOUTH_EVERY_MS = 1_070;
const MOUTH_MS = 500;

// El objeto de la bola cuando la lleva un jugador (dungeonTools.ts); no está en objs.json.
export const IRON_BALL_OBJ = 1881;

type Tile = { x: number; y: number };
type BallView = {
    id: number;
    map: number;
    tile: Tile;
    estado: string;
    flight: { from: Tile; to: Tile; start: number; ms: number; high: boolean } | null;
    lastSeenAt: number;
    sprite: Sprite;
    shadow: Graphics;
};
type FaceView = {
    id: number;
    map: number;
    tile: Tile;
    estado: string;
    since: number;
    ms: number;
    lastSeenAt: number;
    sprite: Sprite | null;
};
type SnakeFx = { kind: string; start: number };
type Effect = (now: number) => boolean;

const balls = new Map<number, BallView>();
const faces = new Map<number, FaceView>();
const snakeFx = new Map<number, SnakeFx>();
const effects: Effect[] = [];

// La bola, para dibujarla en las manos del que la levanta (dungeonTools.ts).
export function ironBallTexture(): Texture | null {
    return art("BOLA_hierro")?.[0][0] ?? null;
}

const groundOf = (engine: Engine, map: number, tile: Tile) => ({ x: engine.tileToWorldX(tile.x, map) + TILE / 2, y: engine.tileToWorldY(tile.y, map) + TILE - 2 });
const centerOf = (engine: Engine, map: number, tile: Tile) => ({ x: engine.tileToWorldX(tile.x, map) + TILE / 2, y: engine.tileToWorldY(tile.y, map) + TILE / 2 });

export function handleShrineBoss(engine: Engine, payload: DungeonBossPayload) {
    if (payload.tipo === "bola") return ballPacket(engine, payload);
    if (payload.tipo === "rostro") return facePacket(engine, payload);
    if (payload.tipo === "pozo") return pit(engine, payload);
    if (payload.tipo === "glotona") return snakePacket(engine, payload);
}

// --- La bola del Machacador ---

const ballShadow = () => new Graphics().ellipse(0, 0, 12, 4).fill({ color: 0x000000, alpha: 0.35 });

function destroyBall(view: BallView) {
    view.sprite.destroy();
    view.shadow.destroy();
    balls.delete(view.id);
}

function ballPacket(engine: Engine, payload: DungeonBossPayload) {
    const now = engine.timestamp();
    let view = balls.get(payload.id);
    if (payload.fin) {
        if (view) destroyBall(view);
        return;
    }
    const tile = { x: payload.x ?? 0, y: payload.y ?? 0 };
    if (!view) {
        view = {
            id: payload.id,
            map: engine.mapNumber,
            tile,
            estado: payload.estado ?? "piso",
            flight: null,
            lastSeenAt: now,
            sprite: artSprite("BOLA_hierro", 0.5, 0.96),
            shadow: ballShadow(),
        };
        balls.set(payload.id, view);
    }
    view.lastSeenAt = now;
    view.estado = payload.estado ?? view.estado;
    if (payload.estado === "vuela" && payload.desde && payload.hasta) {
        view.flight = { from: payload.desde, to: payload.hasta, start: now, ms: Math.max(1, payload.ms ?? 400), high: Boolean(payload.alto) };
        view.tile = payload.hasta;
    } else if (payload.estado !== "vuela") {
        view.flight = null;
        view.tile = tile;
    }
}

function updateBalls(engine: Engine, now: number) {
    for (const view of [...balls.values()]) {
        if (view.map !== engine.mapNumber || now - view.lastSeenAt > STALE_MS) {
            destroyBall(view);
            continue;
        }
        // En la mano del jefe cuelga de su dibujo: si él salió de la vista, se fue con él.
        if (view.sprite.destroyed) view.sprite = artSprite("BOLA_hierro", 0.5, 0.96);
        if (view.shadow.destroyed) view.shadow = ballShadow();
        const { sprite, shadow } = view;
        if (view.estado === "jugador") {
            sprite.visible = false;
            shadow.visible = false;
            continue;
        }
        // Volando gira; quieta, un solo cuadro. Mientras la levanta, la bola ya está en el dibujo del Machacador.
        showFrame(sprite, artFrame("BOLA_hierro", view.flight ? now : 0));
        sprite.visible = view.estado !== "jefe" || !isPosing(view.id);
        if (view.estado === "jefe") {
            // Arriba de la cabeza del Machacador.
            shadow.visible = false;
            const boss = engine.remoteEntities.get(view.id);
            if (!boss) continue;
            if (sprite.parent !== boss) boss.addChild(sprite);
            sprite.x = TILE / 2;
            sprite.rotation = 0;
            sprite.y = HELD_Y + Math.sin(now / 140) * 1.5;
            continue;
        }
        let ground = groundOf(engine, view.map, view.tile);
        let lift = 0;
        if (view.flight) {
            const t = Math.min(1, (now - view.flight.start) / view.flight.ms);
            const a = groundOf(engine, view.map, view.flight.from);
            const b = groundOf(engine, view.map, view.flight.to);
            ground = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
            // La que tira el Machacador sale de arriba de su cabeza; después cae en arco.
            const start = view.flight.high ? -HELD_Y - 6 : 0;
            lift = start * (1 - t) + Math.sin(Math.PI * t) * BALL_ARC;
            if (t >= 1) view.flight = null;
        }
        shadow.visible = true;
        sprite.x = ground.x;
        sprite.y = ground.y - lift;
        shadow.x = ground.x;
        shadow.y = ground.y - 1;
        shadow.scale.set(1 - Math.min(0.5, lift / 80));
        syncDisplayObjectToEntityFXRow(engine, ground.y - 2, shadow);
        syncDisplayObjectToEntityFXRow(engine, ground.y, sprite);
    }
}

// --- El Rostro de Piedra ---

function facePacket(engine: Engine, payload: DungeonBossPayload) {
    const now = engine.timestamp();
    let view = faces.get(payload.id);
    if (!view) {
        view = { id: payload.id, map: engine.mapNumber, tile: { x: payload.x ?? 0, y: payload.y ?? 0 }, estado: "oculta", since: now, ms: 0, lastSeenAt: now, sprite: null };
        faces.set(payload.id, view);
    }
    view.lastSeenAt = now;
    const estado = payload.estado ?? "pelea";
    // La sincronización de cada segundo no corta lo que se está animando (el golpe, la aparición, la muerte).
    if (payload.sync) {
        const busy = (view.estado === "golpe" || view.estado === "aparece") && now - view.since < view.ms;
        if (busy || view.estado === "muere" || estado === view.estado) return;
        if (estado === "cerrada") {
            view.estado = "golpe";
            view.ms = FACE_ANGRY_MS + FACE_FADE_MS + Math.max(FACE_FADE_MS, payload.ms ?? 0);
            view.since = now - FACE_ANGRY_MS - FACE_FADE_MS;
            return;
        }
    }
    view.estado = estado;
    view.since = now;
    view.ms = payload.ms ?? 0;
}

// Qué dibujo toca (y en qué cuadro), cuánto se ve y cuánto tiembla.
type FaceLook = { texture: Texture | null; alpha: number; shake: number };
const HIDE_MS = 480;

function faceLook(view: FaceView, now: number): FaceLook {
    const t = now - view.since;
    const calm = artFrame("SR-20", 0);
    // Se hunde en el piso (y al revés, sale) con sus cuatro cuadros.
    const sinking = (k: number): FaceLook => ({ texture: artProgress("SR-20_esconde", k), alpha: 1, shake: 1 });
    const gone: FaceLook = { texture: calm, alpha: 0, shake: 0 };
    if (view.estado === "oculta") return gone;
    if (view.estado === "aparece") return t < HIDE_MS ? sinking(1 - t / HIDE_MS) : { texture: calm, alpha: 1, shake: 0 };
    if (view.estado === "golpe" && t < view.ms) {
        if (t < FACE_ANGRY_MS) return { texture: artFrame("SR-20_enojada", t), alpha: 1, shake: 2.5 };
        if (t < FACE_ANGRY_MS + HIDE_MS) return sinking((t - FACE_ANGRY_MS) / HIDE_MS);
        if (t > view.ms - HIDE_MS) return sinking((view.ms - t) / HIDE_MS);
        return gone;
    }
    if (view.estado === "muere") return { texture: artFrame("SR-20_enojada", t), alpha: Math.max(0, 1 - t / FACE_DEATH_MS), shake: 3 * (1 - t / FACE_DEATH_MS) };
    // Peleando: cada tanto abre la boca, como el original que parpadea.
    const bucket = Math.floor(now / MOUTH_EVERY_MS);
    const inMouth = now % MOUTH_EVERY_MS;
    const open = (bucket * 7919) % 11 < 5 && inMouth < MOUTH_MS;
    return { texture: open ? artProgress("SR-20_boca", inMouth / MOUTH_MS) : calm, alpha: 1, shake: 0 };
}

function updateFaces(engine: Engine, now: number) {
    for (const view of [...faces.values()]) {
        const entity = engine.remoteEntities.get(view.id);
        // La criatura de AO no se ve: lo que se ve es la cara.
        if (entity) entity.visible = false;
        const gone = view.estado === "muere" ? now - view.since > FACE_DEATH_MS : now - view.lastSeenAt > STALE_MS;
        if (view.map !== engine.mapNumber || gone) {
            view.sprite?.destroy();
            faces.delete(view.id);
            continue;
        }
        if (!view.sprite || view.sprite.destroyed) view.sprite = artSprite("SR-20");
        const look = faceLook(view, now);
        const at = centerOf(engine, view.map, view.tile);
        showFrame(view.sprite, look.texture);
        view.sprite.alpha = look.alpha;
        view.sprite.visible = look.alpha > 0.01;
        view.sprite.x = at.x + (look.shake ? Math.sin(now / 18) * look.shake : 0);
        view.sprite.y = at.y;
        putOnFloor(engine, view.sprite);
    }
}

// --- Los pozos del Rostro ---

// Se raja el piso, se abre el agujero, queda abierto un rato y se vuelve a cerrar.
function pit(engine: Engine, payload: DungeonBossPayload) {
    const fases = payload.fases;
    if (!fases) return;
    const map = engine.mapNumber;
    const at = centerOf(engine, map, { x: payload.x ?? 0, y: payload.y ?? 0 });
    const start = engine.timestamp();
    const node = artSprite("SR-20_pozo");
    node.label = "pozo-rostro";
    const swirl = artSprite("CO-10");
    const opened = fases.aviso + fases.abre;
    const total = opened + fases.abierto + fases.cierra;
    effects.push((now) => {
        const t = now - start;
        if (t >= total || engine.mapNumber !== map || node.destroyed) {
            node.destroy();
            swirl.destroy();
            return false;
        }
        const open = t >= opened && t < opened + fases.abierto;
        const k = t < fases.aviso ? (t / fases.aviso) * 0.25 : t < opened ? 0.25 + ((t - fases.aviso) / fases.abre) * 0.74 : open ? 0.99 : 0.99 * (1 - (t - opened - fases.abierto) / fases.cierra);
        showFrame(node, artProgress("SR-20_pozo", k));
        node.x = at.x + (t < fases.aviso && t > fases.aviso * 0.6 ? Math.sin(now / 20) : 0);
        node.y = at.y;
        node.scale.set(1.15);
        putOnFloor(engine, node);
        // Abierto, chupa: un remolino que gira.
        swirl.visible = open;
        if (open) {
            showFrame(swirl, artFrame("CO-10", now));
            swirl.x = at.x;
            swirl.y = at.y;
            swirl.scale.set(0.62, 0.5);
            swirl.alpha = 0.7;
            putOnFloor(engine, swirl);
        }
        return true;
    });
}

// --- Las Serpientes Glotonas ---

function snakePacket(engine: Engine, payload: DungeonBossPayload) {
    const now = engine.timestamp();
    const estado = payload.estado ?? "";
    snakeFx.set(payload.id, { kind: estado, start: now });
    if (estado === "come") pose(engine, payload.id, POSE.glotonaTraga, 700);
    if (estado === "infla") pose(engine, payload.id, POSE.glotonaInflada, 800);
    if (estado === "revienta") pose(engine, payload.id, POSE.glotonaInflada, 1_200);
    if (estado === "eructa" || estado === "revienta") {
        const entity = engine.personajes[payload.id];
        const tile = entity ? { x: entity.pos.x, y: entity.pos.y } : { x: payload.x ?? 0, y: payload.y ?? 0 };
        const at = groundOf(engine, engine.mapNumber, tile);
        if (estado === "revienta") playArt(engine, "CO-25", { x: at.x, y: at.y - 14 }, { depth: at.y + 2, delay: 420 });
        else playArt(engine, "SR-19_eructo", { x: at.x, y: at.y - 26 }, { depth: at.y + 2, vy: -0.03 });
    }
}

// Cuánto se infla (1 = normal) y si titila, según lo que le está pasando.
function snakeLook(fx: SnakeFx, now: number): { scale: number; blink: boolean; done: boolean } {
    const t = now - fx.start;
    if (fx.kind === "infla") {
        if (t > 800) return { scale: 1, blink: false, done: true };
        const grow = t < 200 ? t / 200 : t > 600 ? 1 - (t - 600) / 200 : 1;
        return { scale: 1 + 0.12 * grow + Math.sin(t / 40) * 0.03 * grow, blink: false, done: false };
    }
    if (fx.kind === "revienta") return { scale: 1 + 0.5 * Math.min(1, t / 400), blink: Math.floor(t / 50) % 2 === 0, done: t > 1_200 };
    return { scale: 1, blink: false, done: true };
}

function updateSnakes(engine: Engine, now: number) {
    for (const [id, fx] of snakeFx) {
        const entity = engine.remoteEntities.get(id);
        const look = snakeLook(fx, now);
        if (!entity || look.done) {
            if (entity) {
                entity.scale.set(1);
                entity.pivot.set(0, 0);
                entity.alpha = 1;
            }
            snakeFx.delete(id);
            continue;
        }
        // Se infla desde el piso: el pie de la baldosa (16, 32) queda en su lugar.
        entity.scale.set(look.scale);
        entity.pivot.set(TILE / 2 - TILE / 2 / look.scale, TILE - TILE / look.scale);
        entity.alpha = look.blink ? 0.45 : 1;
    }
}

export function updateDungeonShrineBosses(engine: Engine, now: number) {
    for (let i = effects.length - 1; i >= 0; i--) if (!effects[i](now)) effects.splice(i, 1);
    if (balls.size) updateBalls(engine, now);
    if (faces.size) updateFaces(engine, now);
    if (snakeFx.size) updateSnakes(engine, now);
}
