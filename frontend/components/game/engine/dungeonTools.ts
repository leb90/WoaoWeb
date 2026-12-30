import { type Container, Graphics, Sprite } from "pixi.js";
import type { DungeonMotionPayload } from "../../../lib/aowProtocol";
import { syncDisplayObjectToEntityFXRow } from "../rendering/rowLayerContainers";
import { art, artFrame, artSprite, playArt, rowToward, scatterArt, showFrame } from "./dungeonArt";
import type { DungeonArtKey } from "./dungeonArtSheets";
import { GENIE_BOTTLE_OBJ, genieBottleTexture } from "./dungeonGrotto";
import { IRON_BALL_OBJ, ironBallTexture } from "./dungeonShrineBosses";
import type { Engine } from "./Engine";

// Mazmorras: el Polvo de Fuego, el Gancho y la Pulsera (server/src/dungeonTools.ts). Llegan en el mismo paquete que
// la Carrera y el salto, y acá se animan:
// - fuego: una llamarada que vuela y estalla al llegar;
// - gancho: la cadena sale hasta el blanco; si engancha, arrastra al personaje hasta ahí; si no, vuelve;
// - levanta / tira / suelta: lo que se lleva sobre la cabeza, el vuelo en arco al tirarlo y los pedazos al romperse;
// - bomba: la bomba con la mecha encendida, que titila cada vez más rápido, y la explosión de 3 × 3 baldosas;
// - escudo: el Campo de Protección levantado delante del personaje (un arco de energía que late), mientras dura;
// - rebote: el destello del Campo cuando rebota algo (un rayo, una bola de fuego, una pluma);
// - polvo: una nube de chispas doradas y violetas sobre la baldosa de adelante.
// Los dibujos son de engine/dungeonArt.ts. La flecha del Arco usa el proyectil de los arqueros (paquete createProjectile).

const TILE = 32;
const CARRY_Y = -30;
const THROW_ARC = 20;
const CHAIN_LINK_PX = 6;

const TOOL_TYPES = new Set(["fuego", "gancho", "levanta", "tira", "suelta", "bomba", "escudo", "rebote", "polvo"]);

const BOMB_THROW_MS = 450;
// En qué pedazos se rompe cada cosa que se tira (server/src/dungeons.ts, OBJ).
const STONE_OBJS = new Set([1853, 1860, 1870, 1871, 1872]);

export function isDungeonToolMotion(payload: DungeonMotionPayload): boolean {
    return TOOL_TYPES.has(payload.tipo);
}

function containerOf(engine: Engine, id: number): Container | null {
    if (engine.user?.id === id) return engine.playerContainer ?? null;
    return engine.remoteEntities.get(id) ?? null;
}

// Centro de una baldosa del mapa del personaje, en coordenadas del mundo.
function tileCenter(engine: Engine, id: number, tile: { x: number; y: number }) {
    const map = engine.personajes[id]?.map ?? engine.mapNumber;
    return { x: engine.tileToWorldX(tile.x, map) + TILE / 2, y: engine.tileToWorldY(tile.y, map) + TILE / 2 };
}

// Centro del personaje tal como se ve (con el paso a medio camino).
function characterCenter(engine: Engine, id: number) {
    const container = containerOf(engine, id);
    if (container) return { x: container.x + TILE / 2, y: container.y + TILE / 2 };
    const entity = engine.personajes[id];
    return entity ? tileCenter(engine, id, entity.pos) : null;
}

// Chispas o pedazos que salen de un punto y se desvanecen.
function burst(engine: Engine, at: { x: number; y: number }, colors: number[], count: number, speed: number) {
    for (let i = 0; i < count; i++) {
        const piece = new Graphics();
        const size = 1.5 + Math.random() * 2.5;
        piece.rect(-size / 2, -size / 2, size, size).fill({ color: colors[i % colors.length], alpha: 0.95 });
        piece.x = at.x;
        piece.y = at.y;
        syncDisplayObjectToEntityFXRow(engine, at.y, piece);
        const angle = Math.random() * Math.PI * 2;
        const velocity = speed * (0.5 + Math.random());
        engine.dungeonParticles.push({
            node: piece,
            born: engine.timestamp(),
            life: 280 + Math.random() * 220,
            vx: Math.cos(angle) * velocity,
            vy: Math.sin(angle) * velocity - 0.03,
            grow: 0,
            x0: piece.x,
            y0: piece.y,
            alpha0: 1,
        });
    }
}

function textureOfObject(engine: Engine, objIndex: number) {
    const grh = engine.objectsDB?.[String(objIndex)]?.grhIndex;
    return grh ? (engine.textureCache.get(String(grh)) ?? null) : null;
}

// Lo que se lleva: la textura del objeto o, si todavía no está cargada, una vasija dibujada.
function carriedNode(engine: Engine, objIndex: number): Container {
    const texture =
        textureOfObject(engine, objIndex) ??
        (objIndex === GENIE_BOTTLE_OBJ ? genieBottleTexture() : objIndex === IRON_BALL_OBJ ? ironBallTexture() : null);
    if (texture) {
        const sprite = new Sprite(texture);
        sprite.anchor.set(0.5, 1);
        sprite.label = String(objIndex);
        return sprite;
    }
    const fallback = new Graphics();
    fallback.label = String(objIndex);
    fallback.ellipse(0, -11, 11, 11).fill({ color: 0x9a5b2e }).stroke({ color: 0x4a2a12, width: 1.5 });
    return fallback;
}

function breakInto(engine: Engine, objIndex: number, at: { x: number; y: number }) {
    const key: DungeonArtKey = STONE_OBJS.has(objIndex) ? "GB-22_piedra" : objIndex === GENIE_BOTTLE_OBJ ? "GB-22_botella" : "CO-11_pedazos";
    scatterArt(engine, key, at, 10);
}

function dropCarried(engine: Engine, id: number, breakAt: { x: number; y: number } | null) {
    const node = engine.dungeonCarried.get(id);
    if (!node) return;
    engine.dungeonCarried.delete(id);
    const objIndex = Number(node.label);
    node.destroy({ children: true });
    if (breakAt) breakInto(engine, objIndex, breakAt);
}

function playFire(engine: Engine, payload: DungeonMotionPayload) {
    const from = characterCenter(engine, payload.id);
    if (!from || !payload.to) return;
    const to = tileCenter(engine, payload.id, payload.to);
    const distance = Math.max(1, Math.round(Math.hypot(to.x - from.x, to.y - from.y) / TILE));
    const durationMs = distance * payload.ms;
    const startedAt = engine.timestamp();
    // La llamarada y dos copias atrás, más chicas y transparentes.
    const flames = [
        { lag: 90, scale: 0.55, alpha: 0.35 },
        { lag: 45, scale: 0.8, alpha: 0.6 },
        { lag: 0, scale: 1.1, alpha: 1 },
    ].map((part) => ({ ...part, node: artSprite("CO-28_llamarada") }));
    engine.dungeonToolEffects.push((now) => {
        const elapsed = now - startedAt;
        if (elapsed >= durationMs || flames[0].node.destroyed) {
            for (const flame of flames) if (!flame.node.destroyed) flame.node.destroy();
            playArt(engine, "CO-28_estallido", to, { depth: to.y + TILE, scale: 1.2 });
            return false;
        }
        for (const { node, lag, scale, alpha } of flames) {
            const t = Math.max(0, elapsed - lag) / durationMs;
            showFrame(node, artFrame("CO-28_llamarada", elapsed));
            node.x = from.x + (to.x - from.x) * t;
            node.y = from.y + (to.y - from.y) * t - 4;
            node.scale.set(scale);
            node.alpha = alpha;
            syncDisplayObjectToEntityFXRow(engine, node.y + TILE / 2, node);
        }
        return true;
    });
}

// Un paso del arrastre del Gancho: se desliza hacia la baldosa sin girar.
function stepPull(engine: Engine, id: number, tile: { x: number; y: number }, ms: number) {
    const entity = engine.personajes[id];
    if (!entity) return;
    const dx = tile.x - entity.pos.x;
    const dy = tile.y - entity.pos.y;
    entity.pos.x = tile.x;
    entity.pos.y = tile.y;
    entity.pixelX = tile.x;
    entity.pixelY = tile.y;
    if (Math.abs(dx) + Math.abs(dy) === 1) engine.startCharacterMovement(entity, dx, dy, { durationMs: ms });
    else engine.snapCharacter(id, tile.x, tile.y);
    if (engine.user?.id === id) engine.onPlayerPositionChange?.({ x: tile.x, y: tile.y });
}

function playHook(engine: Engine, payload: DungeonMotionPayload) {
    const start = characterCenter(engine, payload.id);
    if (!start || !payload.to) return;
    const isSelf = engine.user?.id === payload.id;
    const target = tileCenter(engine, payload.id, payload.to);
    const reach = Math.max(1, Math.round(Math.hypot(target.x - start.x, target.y - start.y) / TILE));
    const extendMs = reach * payload.ms;
    const path = payload.path ?? [];
    const pullMs = payload.pullMs ?? payload.ms;
    const hooked = payload.golpe === "engancha" && path.length > 0;
    const backMs = hooked ? path.length * pullMs : extendMs;
    const startedAt = engine.timestamp();
    if (isSelf) engine.dungeonMotionUntil = startedAt + extendMs + backMs + 120;
    // La cadena: los eslabones que hagan falta (uno de frente y uno de costado) y la garra en la punta.
    const links = Array.from({ length: Math.ceil((reach * TILE) / CHAIN_LINK_PX) + 2 }, () => artSprite("CO-27_eslabon"));
    const claw = artSprite("CO-27_punta");
    if (hooked) {
        path.forEach((tile, index) => window.setTimeout(() => stepPull(engine, payload.id, tile, pullMs), extendMs + index * pullMs));
    }
    if (payload.golpe === "criatura" || payload.golpe === "engancha") {
        window.setTimeout(() => playArt(engine, "CO-31_choque", target, { depth: target.y + TILE }), extendMs);
    }
    if (isSelf) window.setTimeout(() => engine.resumeMovementInput(), extendMs + backMs + 140);
    const { row: clawRow } = rowToward(Math.atan2(target.y - start.y, target.x - start.x));
    engine.dungeonToolEffects.push((now) => {
        const elapsed = now - startedAt;
        const from = characterCenter(engine, payload.id);
        if (!from || elapsed >= extendMs + backMs || claw.destroyed) {
            for (const node of [...links, claw]) if (!node.destroyed) node.destroy();
            return false;
        }
        // La punta: va hasta el blanco; después queda ahí (si engancha) o vuelve a la mano.
        let tip = target;
        if (elapsed < extendMs) {
            const t = elapsed / extendMs;
            tip = { x: start.x + (target.x - start.x) * t, y: start.y + (target.y - start.y) * t };
        } else if (!hooked) {
            const t = (elapsed - extendMs) / backMs;
            tip = { x: target.x + (from.x - target.x) * t, y: target.y + (from.y - target.y) * t };
        }
        const length = Math.hypot(tip.x - from.x, tip.y - from.y);
        const depth = Math.max(from.y, tip.y);
        const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
        links.forEach((node, i) => {
            const d = (i + 1) * CHAIN_LINK_PX;
            node.visible = d < length - 4;
            if (!node.visible) return;
            showFrame(node, art("CO-27_eslabon")?.[0][i % 2] ?? null);
            node.x = from.x + (tip.x - from.x) * (d / length);
            node.y = from.y + (tip.y - from.y) * (d / length);
            node.rotation = angle;
            syncDisplayObjectToEntityFXRow(engine, depth, node);
        });
        showFrame(claw, art("CO-27_punta")?.[clawRow][0] ?? null);
        claw.x = tip.x;
        claw.y = tip.y;
        syncDisplayObjectToEntityFXRow(engine, depth, claw);
        return true;
    });
}

function playLift(engine: Engine, payload: DungeonMotionPayload) {
    if (!payload.obj) return;
    dropCarried(engine, payload.id, null);
    const node = carriedNode(engine, payload.obj);
    engine.dungeonCarried.set(payload.id, node);
    syncCarried(engine);
}

function playThrow(engine: Engine, payload: DungeonMotionPayload) {
    const from = characterCenter(engine, payload.id);
    dropCarried(engine, payload.id, null);
    if (!from || !payload.to || !payload.obj) return;
    const to = tileCenter(engine, payload.id, payload.to);
    const distance = Math.max(1, Math.round(Math.hypot(to.x - from.x, to.y - from.y) / TILE));
    const durationMs = distance * payload.ms;
    const flying = carriedNode(engine, payload.obj);
    const startY = from.y + CARRY_Y;
    const startedAt = engine.timestamp();
    syncDisplayObjectToEntityFXRow(engine, from.y, flying);
    engine.dungeonToolEffects.push((now) => {
        const t = Math.min(1, (now - startedAt) / durationMs);
        if (flying.destroyed) return false;
        flying.x = from.x + (to.x - from.x) * t;
        // Arco: sale de arriba de la cabeza y cae en la baldosa.
        flying.y = startY + (to.y + TILE / 2 - startY) * t - Math.sin(Math.PI * t) * THROW_ARC;
        flying.rotation = t * 0.6 * (to.x >= from.x ? 1 : -1);
        syncDisplayObjectToEntityFXRow(engine, flying.y, flying);
        if (t < 1) return true;
        flying.destroy({ children: true });
        // La botella del Genio cae entera si no le pegó a una pared (el server la vuelve a mostrar en el piso).
        if (!payload.entera) breakInto(engine, payload.obj ?? 0, to);
        return false;
    });
}

// Lo que se lleva va arriba de la cabeza: se vuelve a enganchar si el personaje se redibujó.
function syncCarried(engine: Engine) {
    for (const [id, node] of engine.dungeonCarried) {
        const container = containerOf(engine, id);
        if (!container || node.destroyed) {
            if (!engine.personajes[id]) engine.dungeonCarried.delete(id);
            continue;
        }
        if (node.parent !== container) container.addChild(node);
        node.x = TILE / 2;
        node.y = CARRY_Y + TILE / 2;
    }
}

// Las bombas en el piso, por baldosa: una Serpiente Glotona se la puede tragar antes de que explote.
const bombsOnFloor = new Map<string, { eaten: boolean }>();

function playBomb(engine: Engine, payload: DungeonMotionPayload) {
    if (!payload.to) return;
    const key = `${payload.to.x},${payload.to.y}`;
    if (payload.comida) {
        const eaten = bombsOnFloor.get(key);
        if (eaten) eaten.eaten = true;
        return;
    }
    const fuse = { eaten: false };
    bombsOnFloor.set(key, fuse);
    const startedAt = engine.timestamp();
    const at = tileCenter(engine, payload.id, payload.to);
    // La que tira el Cíclope vuela en arco desde él antes de quedar en el piso.
    const thrownFrom = payload.from ? tileCenter(engine, payload.id, payload.from) : null;
    const bomb = artSprite("CO-24", 0.5, 0.62);
    bomb.x = at.x;
    bomb.y = at.y + 4;
    syncDisplayObjectToEntityFXRow(engine, at.y, bomb);
    engine.dungeonToolEffects.push((now) => {
        const elapsed = now - startedAt;
        if (fuse.eaten) {
            bomb.destroy();
            if (bombsOnFloor.get(key) === fuse) bombsOnFloor.delete(key);
            return false;
        }
        if (elapsed < payload.ms) {
            if (bomb.destroyed) return false;
            if (thrownFrom) {
                const t = Math.min(1, elapsed / BOMB_THROW_MS);
                bomb.x = thrownFrom.x + (at.x - thrownFrom.x) * t;
                bomb.y = thrownFrom.y + (at.y + 4 - thrownFrom.y) * t - Math.sin(Math.PI * t) * 30;
                syncDisplayObjectToEntityFXRow(engine, Math.max(bomb.y, at.y), bomb);
            }
            showFrame(bomb, artFrame("CO-24", elapsed));
            // Titila cada vez más rápido y se infla un poco antes de explotar.
            const left = payload.ms - elapsed;
            const blink = left < 700 ? Math.floor(elapsed / (left < 300 ? 60 : 120)) % 2 === 0 : false;
            bomb.tint = blink ? 0xff5a3c : 0xffffff;
            bomb.scale.set(1 + Math.max(0, 1 - left / 700) * 0.25);
            return true;
        }
        if (!bomb.destroyed) {
            bomb.destroy();
            if (bombsOnFloor.get(key) === fuse) bombsOnFloor.delete(key);
            burst(engine, at, [0xffe08a, 0xff8c1a, 0x6b6b6b], 12, 0.14);
            playArt(engine, "CO-25", at, { depth: at.y + TILE });
        }
        return false;
    });
}

// El Campo de Protección: un arco de energía delante del personaje, según adonde mira (la hoja está centrada en el
// personaje). Mirando hacia arriba queda detrás del cuerpo. Orientaciones del juego: 1 arriba, 2 abajo, 3 derecha, 4 izquierda.
const FIELD_CENTER = { x: 16, y: 12 };
const FIELD_RADIUS = 18;
const FIELD_ANGLE: Record<number, number> = { 1: -Math.PI / 2, 2: Math.PI / 2, 3: 0, 4: Math.PI };
const HEADING_UP = 1;

// El Campo de cada personaje: uno nuevo reemplaza al anterior (con ms 1, lo apaga: un Tragón se lo comió).
const activeFields = new Map<number, Sprite>();

function playField(engine: Engine, payload: DungeonMotionPayload) {
    const startedAt = engine.timestamp();
    activeFields.get(payload.id)?.destroy();
    const field = artSprite("CO-30");
    activeFields.set(payload.id, field);
    engine.dungeonToolEffects.push((now) => {
        const elapsed = now - startedAt;
        const container = containerOf(engine, payload.id);
        const entity = engine.personajes[payload.id];
        if (elapsed >= payload.ms || !container || !entity || field.destroyed) {
            if (activeFields.get(payload.id) === field) activeFields.delete(payload.id);
            field.destroy();
            return false;
        }
        const row = entity.heading >= 1 && entity.heading <= 4 ? entity.heading - 1 : 1;
        if (field.parent !== container) container.addChild(field);
        container.setChildIndex(field, entity.heading === HEADING_UP ? 0 : container.children.length - 1);
        showFrame(field, artFrame("CO-30", elapsed, row));
        field.x = FIELD_CENTER.x;
        field.y = FIELD_CENTER.y;
        field.alpha = elapsed > payload.ms - 300 ? (payload.ms - elapsed) / 300 : Math.min(1, elapsed / 120);
        return true;
    });
}

// El rebote: un destello en el borde del Campo.
function playBounce(engine: Engine, payload: DungeonMotionPayload) {
    const entity = engine.personajes[payload.id];
    const center = characterCenter(engine, payload.id);
    if (!entity || !center) return;
    const angle = FIELD_ANGLE[payload.heading ?? entity.heading] ?? Math.PI / 2;
    const at = { x: center.x + Math.cos(angle) * FIELD_RADIUS, y: center.y - 4 + Math.sin(angle) * FIELD_RADIUS };
    playArt(engine, "CO-30_rebote", at, { depth: center.y + TILE, ms: Math.max(150, payload.ms || 260) });
}

// El polvo mágico: sale de la mano y cae como una nube de chispas en la baldosa de adelante.
function playPowder(engine: Engine, payload: DungeonMotionPayload) {
    if (!payload.to) return;
    const from = characterCenter(engine, payload.id);
    const at = tileCenter(engine, payload.id, payload.to);
    if (from) burst(engine, { x: (from.x + at.x) / 2, y: (from.y + at.y) / 2 }, [0xfff3b0, 0xd7a6ff], 6, 0.04);
    playArt(engine, "CO-29", { x: at.x, y: at.y - 6 }, { depth: at.y + TILE });
}

export function playDungeonTool(engine: Engine, payload: DungeonMotionPayload) {
    if (payload.tipo === "fuego") return playFire(engine, payload);
    if (payload.tipo === "gancho") return playHook(engine, payload);
    if (payload.tipo === "levanta") return playLift(engine, payload);
    if (payload.tipo === "tira") return playThrow(engine, payload);
    if (payload.tipo === "bomba") return playBomb(engine, payload);
    if (payload.tipo === "escudo") return playField(engine, payload);
    if (payload.tipo === "rebote") return playBounce(engine, payload);
    if (payload.tipo === "polvo") return playPowder(engine, payload);
    if (payload.tipo === "suelta") {
        // La botella del Genio y la bola del Machacador caen enteras (el server las vuelve a mostrar en el piso).
        const obj = Number(engine.dungeonCarried.get(payload.id)?.label);
        const whole = obj === GENIE_BOTTLE_OBJ || obj === IRON_BALL_OBJ;
        dropCarried(engine, payload.id, whole ? null : characterCenter(engine, payload.id));
    }
}

export function updateDungeonTools(engine: Engine, now: number) {
    if (engine.dungeonToolEffects.length) engine.dungeonToolEffects = engine.dungeonToolEffects.filter((effect) => effect(now));
    if (engine.dungeonCarried.size) syncCarried(engine);
}

// Al cambiar de mapa o salir del juego: no queda nada colgando.
export function clearDungeonTools(engine: Engine) {
    for (const node of engine.dungeonCarried.values()) node.destroy({ children: true });
    engine.dungeonCarried.clear();
    engine.dungeonToolEffects = [];
}
