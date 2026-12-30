import type { Sprite } from "pixi.js";
import type { DungeonBossPayload } from "../../../lib/aowProtocol";
import { syncDisplayObjectToEntityFXRow } from "../rendering/rowLayerContainers";
import { artFrame, artSprite, playArt, scatterArt, showFrame } from "./dungeonArt";
import type { Engine } from "./Engine";

// Lo que se ve de la Montaña de Ceniza (server/src/dungeonAsh.ts): la roca que rueda mientras alguien la guía con las
// flechas, y las burbujas de lava que avisan y saltan en los pasadizos. Los jefes los dibuja storyBosses.ts.

const TILE = 32;
// Si el server deja de nombrarla (se salió de la sala), se borra sola.
const STALE_MS = 2_500;

type Tile = { x: number; y: number };
type RockView = { map: number; tile: Tile; from: Tile; start: number; ms: number; row: number; rolling: number; lastSeenAt: number; sprite: Sprite };

const rocks = new Map<number, RockView>();

const centerOf = (engine: Engine, map: number, tile: Tile) => ({ x: engine.tileToWorldX(tile.x, map) + TILE / 2, y: engine.tileToWorldY(tile.y, map) + TILE / 2 });
const newSprite = () => artSprite("RT-26", 0.5, 0.72);
// Las filas de la hoja: arriba, abajo, derecha, izquierda.
const rowOf = (dx: number, dy: number) => (dy < 0 ? 0 : dy > 0 ? 1 : dx > 0 ? 2 : 3);

export function handleRollingRock(engine: Engine, payload: DungeonBossPayload) {
    const now = engine.timestamp();
    const map = engine.mapNumber;
    const tile = { x: payload.x ?? 0, y: payload.y ?? 0 };
    let view = rocks.get(payload.id);
    if (payload.estado === "fin") {
        view?.sprite.destroy();
        rocks.delete(payload.id);
        if (payload.callada) return;
        const at = centerOf(engine, map, tile);
        scatterArt(engine, "RT-09_pedazos", at, 12, 0.09);
        playArt(engine, "TA-30_polvo", { x: at.x, y: at.y + 10 }, { anchorY: 0.9, depth: at.y + TILE });
        return;
    }
    if (!view) {
        view = { map, tile, from: tile, start: now, ms: 0, row: 1, rolling: 0, lastSeenAt: now, sprite: newSprite() };
        rocks.set(payload.id, view);
    }
    view.lastSeenAt = now;
    if (payload.estado === "rueda" && payload.desde) {
        view.from = payload.desde;
        view.tile = tile;
        view.start = now;
        view.ms = Math.max(1, payload.ms ?? 170);
        view.row = rowOf(tile.x - payload.desde.x, tile.y - payload.desde.y);
        view.rolling = now + view.ms + 60;
        const at = centerOf(engine, map, payload.desde);
        playArt(engine, "CO-31_polvo", { x: at.x, y: at.y + 12 }, { anchorY: 0.9, depth: at.y + 8, scale: 0.8 });
    } else if (now >= view.rolling) {
        view.tile = tile;
        view.from = tile;
    }
}

export function handleLavaEffect(engine: Engine, payload: DungeonBossPayload) {
    const map = engine.mapNumber;
    const at = centerOf(engine, map, { x: payload.x ?? 0, y: payload.y ?? 0 });
    if (payload.estado === "lavaBurbuja") playArt(engine, "RT-25_burbuja", at, { ms: 850, depth: at.y + 4 });
    else playArt(engine, "RT-25_erupcion", { x: at.x, y: at.y + 14 }, { anchorY: 0.95, ms: 380, depth: at.y + TILE });
}

export function updateDungeonAsh(engine: Engine, now: number) {
    for (const [id, view] of rocks) {
        if (view.map !== engine.mapNumber || now - view.lastSeenAt > STALE_MS) {
            view.sprite.destroy();
            rocks.delete(id);
            continue;
        }
        if (view.sprite.destroyed) view.sprite = newSprite();
        const t = view.ms ? Math.min(1, (now - view.start) / view.ms) : 1;
        const a = centerOf(engine, view.map, view.from);
        const b = centerOf(engine, view.map, view.tile);
        view.sprite.x = a.x + (b.x - a.x) * t;
        view.sprite.y = a.y + (b.y - a.y) * t;
        showFrame(view.sprite, artFrame("RT-26", now < view.rolling ? now : 0, view.row));
        syncDisplayObjectToEntityFXRow(engine, view.sprite.y + TILE / 2 - 1, view.sprite);
    }
}
