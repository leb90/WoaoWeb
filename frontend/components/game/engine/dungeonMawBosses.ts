import { Graphics, type Sprite } from "pixi.js";
import type { DungeonBossPayload } from "../../../lib/aowProtocol";
import { syncDisplayObjectToEntityFXRow } from "../rendering/rowLayerContainers";
import { art, artFrame, artSprite, endPose, playArt, pose, POSE, putOnFloor, rowToward, scatterArt, showFrame } from "./dungeonArt";
import type { Engine } from "./Engine";

// Los jefes de las Fosas de la Anguila (server/src/dungeonMawBosses.ts):
// - el Capitán Osario: el tajo que carga, el montón de huesos cuando se desarma (tiembla antes de rearmarse) y la
//   huida, volando;
// - las Arañas Tuertas: el ojo que se abre (es cuando se las lastima) y el temblor antes de arremeter;
// - la Anguila Voraz: los agujeros de las paredes, el pozo del medio, la cola que gira, la cabeza que asoma y, sacada
//   de la pared, el cuerpo con el corazón que titila. La criatura de AO no se ve.
// El Capitán y las Arañas cambian de pose; la Anguila se arma con sus partes (engine/dungeonArt.ts).

const TILE = 32;
const TAIL_RADII = [1.5, 2.3, 3.1, 3.9, 4.7];
const WIGGLE_MS = 2_130;
const STALE_MS = 3_000;

type Tile = { x: number; y: number };
type Effect = (now: number) => boolean;
type EelHead = {
    estado: string;
    x: number;
    y: number;
    dir: Tile;
    corazon: Tile;
    cuerpo: Tile[];
    agujero: Tile;
};
type EelView = {
    id: number;
    map: number;
    holes: Array<Tile & { dir: number }>;
    pit: Tile[];
    tail: { cx: number; cy: number; angle: number; vel: number; serverT: number; at: number } | null;
    head: EelHead | null;
    headSince: number;
    lastSeenAt: number;
    pitSprite: Sprite;
    holeSprites: Sprite[];
    tailSprites: Sprite[];
    headSprite: Sprite;
    bodySprites: Sprite[];
    heartSprite: Sprite;
};

const effects: Effect[] = [];
const trembling = new Map<number, number>();
const fleeing = new Map<number, { start: number; ms: number }>();
const eels = new Map<number, EelView>();

const centerOf = (engine: Engine, map: number, tile: Tile) => ({
    x: engine.tileToWorldX(tile.x, map) + TILE / 2,
    y: engine.tileToWorldY(tile.y, map) + TILE / 2,
});

export function handleMawBoss(engine: Engine, payload: DungeonBossPayload) {
    if (payload.tipo === "osario") return osario(engine, payload);
    if (payload.tipo === "arana") return arana(engine, payload);
    if (payload.tipo === "anguila") return eel(engine, payload);
}

// --- El Capitán Osario ---

function osario(engine: Engine, payload: DungeonBossPayload) {
    const id = payload.id;
    const estado = payload.estado ?? "";
    if (estado === "desarmado") {
        // Se desarma y queda el montón de huesos hasta que se rearma.
        pose(engine, id, POSE.osarioHuesos);
        const entity = engine.personajes[id];
        if (entity) scatterArt(engine, "FB-28", centerOf(engine, engine.mapNumber, entity.pos), 6, 0.06);
        return;
    }
    if (estado === "rearma") {
        trembling.set(id, engine.timestamp() + Math.max(1, payload.ms ?? 1_000));
        return;
    }
    if (estado === "armado") return endPose(engine, id);
    if (estado === "huye") {
        const ms = Math.max(1, payload.ms ?? 1_000);
        fleeing.set(id, { start: engine.timestamp(), ms });
        pose(engine, id, POSE.osarioHuye, ms + 500);
        return;
    }
    if (estado === "tajo") {
        // Levanta la espada mientras carga y después la baja.
        const ms = Math.max(1, payload.ms ?? 450);
        pose(engine, id, POSE.osarioCarga, ms + 50);
        window.setTimeout(() => pose(engine, id, POSE.osarioTajo, 340), ms);
        return;
    }
    if (estado === "aparece") {
        const at = centerOf(engine, engine.mapNumber, { x: payload.x ?? 0, y: payload.y ?? 0 });
        playArt(engine, "CO-33", { x: at.x, y: at.y - 12 }, { depth: at.y + TILE, scale: 1.4 });
        pose(engine, id, POSE.osarioEscudo, 900);
    }
}

// --- Las Arañas Tuertas ---

function arana(engine: Engine, payload: DungeonBossPayload) {
    const estado = payload.estado ?? "";
    if (estado === "ojo") return pose(engine, payload.id, POSE.aranaOjo, Math.max(1, payload.ms ?? 1_200));
    if (estado === "cierra") return endPose(engine, payload.id);
    if (estado === "tiembla") {
        const ms = Math.max(1, payload.ms ?? 800);
        trembling.set(payload.id, engine.timestamp() + ms);
        pose(engine, payload.id, POSE.aranaTiembla, ms);
    }
}

// --- La Anguila Voraz ---

type EelSprites = Pick<EelView, "pitSprite" | "holeSprites" | "tailSprites" | "headSprite" | "bodySprites" | "heartSprite">;

function newEelSprites(): EelSprites {
    return {
        pitSprite: artSprite("FB-27_pozo"),
        holeSprites: [],
        tailSprites: TAIL_RADII.map((_, i) => artSprite(i === TAIL_RADII.length - 1 ? "FB-27_cola" : "FB-27_segmento", 0.5, 0.6)),
        headSprite: artSprite("FB-27_cabeza", 0.5, 0.62),
        bodySprites: [],
        heartSprite: artSprite("FB-27_corazon", 0.5, 0.6),
    };
}

const eelSpritesOf = (view: EelView) => [view.pitSprite, view.headSprite, view.heartSprite, ...view.holeSprites, ...view.tailSprites, ...view.bodySprites];

function destroyEel(view: EelView) {
    for (const sprite of eelSpritesOf(view)) sprite.destroy();
    eels.delete(view.id);
}

function burst(engine: Engine, tile: Tile) {
    const at = centerOf(engine, engine.mapNumber, tile);
    playArt(engine, "CO-25", at, { depth: at.y + TILE });
}

function eel(engine: Engine, payload: DungeonBossPayload) {
    const now = engine.timestamp();
    let view = eels.get(payload.id);
    if (payload.fin) {
        if (view) {
            destroyEel(view);
            burst(engine, view.head ? { x: view.head.x, y: view.head.y } : { x: view.tail?.cx ?? 0, y: view.tail?.cy ?? 0 });
        }
        return;
    }
    if (!view) {
        view = { id: payload.id, map: engine.mapNumber, holes: [], pit: [], tail: null, head: null, headSince: now, lastSeenAt: now, ...newEelSprites() };
        eels.set(payload.id, view);
    }
    view.lastSeenAt = now;
    if (payload.agujeros) view.holes = payload.agujeros;
    if (payload.pozo) view.pit = payload.pozo;
    if (payload.cola) {
        view.tail = { cx: payload.cola.cx, cy: payload.cola.cy, angle: payload.cola.angulo, vel: payload.cola.vel, serverT: payload.t ?? 0, at: now };
    }
    if (payload.cabeza !== undefined) {
        if (!payload.cabeza || payload.cabeza.estado !== view.head?.estado) view.headSince = now;
        view.head = payload.cabeza;
    }
    if (payload.rompe) shakeFloor(engine, view, payload.rompe);
    if (payload.explota) burst(engine, payload.explota);
}

// El piso se rompe: unas rajaduras que crecen desde el medio antes de que se abra el pozo.
function shakeFloor(engine: Engine, view: EelView, ms: number) {
    const map = engine.mapNumber;
    const start = engine.timestamp();
    const node = new Graphics();
    effects.push((now) => {
        const t = (now - start) / ms;
        if (t >= 1 || engine.mapNumber !== map || node.destroyed) {
            node.destroy();
            return false;
        }
        if (!view.tail) return true;
        const at = { x: engine.tileToWorldX(view.tail.cx, map), y: engine.tileToWorldY(view.tail.cy, map) };
        node.clear();
        for (let i = 0; i < 7; i++) {
            const angle = (i / 7) * Math.PI * 2 + 0.3;
            const length = 10 + 60 * t;
            node.moveTo(at.x, at.y).lineTo(at.x + Math.cos(angle) * length, at.y + Math.sin(angle) * length * 0.7).stroke({ color: 0x1a1612, width: 2, alpha: 0.8 });
        }
        putOnFloor(engine, node);
        return true;
    });
}

function drawEel(engine: Engine, view: EelView, now: number) {
    const map = view.map;
    // Si el mapa se volvió a armar, los dibujos se fueron con él.
    if (eelSpritesOf(view).some((sprite) => sprite.destroyed)) {
        for (const sprite of eelSpritesOf(view)) sprite.destroy();
        Object.assign(view, newEelSprites());
    }
    // El pozo del medio, estirado a las baldosas que ocupa.
    view.pitSprite.visible = view.pit.length > 0;
    if (view.pit.length) {
        const xs = view.pit.map((t) => t.x);
        const ys = view.pit.map((t) => t.y);
        const width = (Math.max(...xs) - Math.min(...xs) + 1) * TILE;
        const height = (Math.max(...ys) - Math.min(...ys) + 1) * TILE;
        showFrame(view.pitSprite, artFrame("FB-27_pozo", 0));
        view.pitSprite.x = engine.tileToWorldX(Math.min(...xs), map) + width / 2;
        view.pitSprite.y = engine.tileToWorldY(Math.min(...ys), map) + height / 2;
        view.pitSprite.scale.set((width + 14) / 80, (height + 14) / 72);
        putOnFloor(engine, view.pitSprite);
    }
    // Los agujeros de las paredes de arriba y de abajo (los de abajo, dados vuelta).
    while (view.holeSprites.length < view.holes.length) view.holeSprites.push(artSprite("FB-27_agujero_frente"));
    view.holeSprites.forEach((sprite, i) => {
        const hole = view.holes[i];
        sprite.visible = Boolean(hole);
        if (!hole) return;
        const at = centerOf(engine, map, hole);
        showFrame(sprite, artFrame("FB-27_agujero_frente", 0));
        sprite.x = at.x;
        sprite.y = at.y - 2 * hole.dir;
        sprite.scale.set(0.72, 0.72 * (hole.dir < 0 ? -1 : 1));
        syncDisplayObjectToEntityFXRow(engine, at.y, sprite);
    });
    // La cola: cinco segmentos que giran desde el pozo, meneándose; el último es la punta.
    const tail = view.tail;
    for (const sprite of view.tailSprites) sprite.visible = Boolean(tail);
    if (tail) {
        const angle = tail.angle + tail.vel * (now - tail.at);
        const serverNow = tail.serverT + (now - tail.at);
        const wiggle = Math.sin((serverNow / WIGGLE_MS) * 2 * Math.PI) * 0.785;
        const ox = engine.tileToWorldX(tail.cx, map);
        const oy = engine.tileToWorldY(tail.cy, map);
        TAIL_RADII.forEach((r, i) => {
            const a = angle + wiggle * (r / TAIL_RADII[TAIL_RADII.length - 1]);
            const sprite = view.tailSprites[i];
            const { row, rest } = rowToward(a);
            showFrame(sprite, art(i === TAIL_RADII.length - 1 ? "FB-27_cola" : "FB-27_segmento")?.[row][0] ?? null);
            sprite.x = ox + Math.cos(a) * r * TILE;
            sprite.y = oy + Math.sin(a) * r * TILE;
            sprite.rotation = rest;
            syncDisplayObjectToEntityFXRow(engine, sprite.y + TILE / 2, sprite);
        });
    }
    // La cabeza (y, afuera, el cuerpo con el corazón que titila).
    const head = view.head;
    view.headSprite.visible = Boolean(head);
    const body = head?.cuerpo ?? [];
    while (view.bodySprites.length < body.length) view.bodySprites.push(artSprite("FB-27_segmento", 0.5, 0.6));
    view.bodySprites.forEach((sprite, i) => {
        sprite.visible = i < body.length;
    });
    const pulled = head?.estado === "tirada" || head?.estado === "vuelve";
    view.heartSprite.visible = Boolean(pulled);
    if (!head) return;
    const t = now - view.headSince;
    const show = head.estado === "asoma" ? Math.min(1, t / 700) : head.estado === "esconde" ? Math.max(0, 1 - t / 500) : 1;
    const { row } = rowToward(Math.atan2(head.dir.y, head.dir.x));
    body.forEach((tile, i) => {
        const at = centerOf(engine, map, tile);
        const sprite = view.bodySprites[i];
        showFrame(sprite, art("FB-27_segmento")?.[row][0] ?? null);
        sprite.x = at.x;
        sprite.y = at.y + 4;
        syncDisplayObjectToEntityFXRow(engine, at.y + TILE / 2, sprite);
    });
    if (pulled) {
        const at = centerOf(engine, map, head.corazon);
        showFrame(view.heartSprite, artFrame("FB-27_corazon", now));
        view.heartSprite.x = at.x;
        view.heartSprite.y = at.y + 4;
        syncDisplayObjectToEntityFXRow(engine, at.y + TILE / 2, view.heartSprite);
    }
    // Asoma con la boca cerrada; sacada de la pared, tira tarascones.
    const at = centerOf(engine, map, { x: head.x, y: head.y });
    const sprite = view.headSprite;
    showFrame(sprite, head.estado === "asoma" ? (art("FB-27_cabeza")?.[row][0] ?? null) : artFrame("FB-27_cabeza", now, row));
    sprite.x = at.x - head.dir.x * (1 - show) * 20;
    sprite.y = at.y + 8 - head.dir.y * (1 - show) * 20;
    sprite.scale.set(0.7 + 0.3 * show);
    sprite.alpha = show;
    syncDisplayObjectToEntityFXRow(engine, at.y + TILE / 2 + 1, sprite);
}

export function updateDungeonMawBosses(engine: Engine, now: number) {
    for (let i = effects.length - 1; i >= 0; i--) if (!effects[i](now)) effects.splice(i, 1);
    // Huye volando: sube y se desvanece.
    for (const [id, flight] of fleeing) {
        const container = engine.remoteEntities.get(id);
        const t = (now - flight.start) / flight.ms;
        if (!container || t >= 1) {
            fleeing.delete(id);
            continue;
        }
        container.pivot.y = t * 90;
        container.alpha = 1 - t;
    }
    // El Capitán rearmándose y la Araña antes de arremeter tiemblan.
    for (const [id, until] of trembling) {
        const container = engine.remoteEntities.get(id);
        if (!container || now > until) {
            if (container) container.pivot.x = 0;
            trembling.delete(id);
            continue;
        }
        container.pivot.x = Math.sin(now / 18) * 2.5;
    }
    for (const view of [...eels.values()]) {
        if (view.map !== engine.mapNumber || now - view.lastSeenAt > STALE_MS) {
            destroyEel(view);
            continue;
        }
        drawEel(engine, view, now);
    }
}
