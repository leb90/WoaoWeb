import { CanvasSource, Sprite, Texture } from "pixi.js";
import type { DungeonDarkRoom } from "../../../lib/aowProtocol";
import { artFrame, artSprite, showFrame } from "./dungeonArt";
import type { Engine } from "./Engine";

// Mazmorras: las salas a oscuras (las que tienen alguna antorcha apagada, server/src/dungeons.ts). Un velo negro sobre
// la sala, más claro cuantas más antorchas estén encendidas, con un círculo de luz alrededor de cada personaje y de cada
// antorcha encendida. Va arriba de todo lo del mapa (también tapa a las criaturas), como en Zelda.

const TILE = 32;
const MAX_ALPHA = 0.9;
const PLAYER_LIGHT = 64;
const TORCH_LIGHT = 80;
const VEIL_Z = 1_000_000;
// El velo se pinta en un lienzo chico (cada píxel son `SCALE` del mundo) alrededor del jugador, hasta `REACH` baldosas.
const SCALE = 4;
const REACH_X = 24;
const REACH_Y = 18;
// La luz se apaga por escalones, de adentro hacia afuera: [parte del radio, cuánta sombra queda].
const LIGHT_STEPS: Array<[number, number]> = [
    [1, 0.85],
    [0.9, 0.62],
    [0.8, 0.4],
    [0.7, 0.2],
    [0.6, 0],
];

type Light = { x: number; y: number; r: number };
type Veil = { sprite: Sprite; canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; texture: Texture; painted: string };
let current: Veil | null = null;

function veil(engine: Engine): Veil | null {
    const overlay = engine.entityFXOverlayContainer;
    if (!overlay) return null;
    if (!current || current.sprite.destroyed) {
        const canvas = document.createElement("canvas");
        canvas.width = ((REACH_X * 2 + 1) * TILE) / SCALE;
        canvas.height = ((REACH_Y * 2 + 1) * TILE) / SCALE;
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;
        const texture = new Texture({ source: new CanvasSource({ resource: canvas, scaleMode: "linear" }) });
        const sprite = new Sprite(texture);
        sprite.eventMode = "none";
        sprite.scale.set(SCALE);
        sprite.zIndex = VEIL_Z;
        current = { sprite, canvas, ctx, texture, painted: "" };
    }
    if (current.sprite.parent !== overlay) {
        overlay.sortableChildren = true;
        overlay.addChild(current.sprite);
    }
    return current;
}

// Dónde se ve cada personaje (con el paso a medio camino), en coordenadas del mundo.
function lightsOfPlayers(engine: Engine) {
    const lights: Array<{ x: number; y: number }> = [];
    const add = (x: number | undefined, y: number | undefined) => {
        if (typeof x === "number" && typeof y === "number") lights.push({ x: x + TILE / 2, y: y + TILE / 2 });
    };
    add(engine.playerContainer?.x, engine.playerContainer?.y);
    for (const [id, container] of engine.remoteEntities) {
        const character = engine.personajes[id];
        if (character && !character.isNpc) add(container.x, container.y);
    }
    return lights;
}

// Pinta el velo de todas las salas oscuras y le recorta las luces.
function paint(engine: Engine, layer: Veil, rooms: DungeonDarkRoom[], lights: Light[]) {
    const center = engine.user?.pos;
    if (!center) return;
    const { ctx, canvas } = layer;
    const left = engine.tileToWorldX(center.x - REACH_X);
    const top = engine.tileToWorldY(center.y - REACH_Y);
    const near = lights.filter((l) => l.x + l.r > left && l.y + l.r > top && l.x - l.r < left + canvas.width * SCALE && l.y - l.r < top + canvas.height * SCALE);
    const painted = JSON.stringify([left, top, rooms, near.map((l) => [Math.round(l.x), Math.round(l.y), l.r])]);
    layer.sprite.position.set(left, top);
    if (painted === layer.painted) return;
    layer.painted = painted;
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // Donde dos salas se pisan (la pared del medio) queda la más oscura, no la suma.
    for (const room of [...rooms].sort((a, b) => b.luz - a.luz)) {
        // Con un borde de una baldosa, para tapar también las paredes de la sala.
        const x = (engine.tileToWorldX(room.x1 - 1) - left) / SCALE;
        const y = (engine.tileToWorldY(room.y1 - 1) - top) / SCALE;
        const width = ((room.x2 - room.x1 + 3) * TILE) / SCALE;
        const height = ((room.y2 - room.y1 + 3) * TILE) / SCALE;
        ctx.clearRect(x, y, width, height);
        ctx.fillStyle = `rgba(0, 0, 0, ${MAX_ALPHA * (1 - room.luz)})`;
        ctx.fillRect(x, y, width, height);
    }
    ctx.globalCompositeOperation = "destination-out";
    for (const light of near) {
        let shade = 1;
        for (const [part, shadow] of LIGHT_STEPS) {
            // Cada escalón saca lo que falta para llegar de la sombra anterior a la suya.
            ctx.fillStyle = `rgba(0, 0, 0, ${1 - shadow / shade})`;
            ctx.beginPath();
            ctx.arc((light.x - left) / SCALE, (light.y - top) / SCALE, (light.r * part) / SCALE, 0, Math.PI * 2);
            ctx.fill();
            shade = shadow;
        }
    }
    layer.texture.source.update();
}

// En lo oscuro, de los fantasmas se ven solo los ojos.
const GHOST_BODY = 652;
const GHOST_FROM = 0.35;
const eyes = new Map<number, Sprite>();

function updateGhostEyes(engine: Engine, rooms: DungeonDarkRoom[]) {
    const now = engine.timestamp();
    const seen = new Set<number>();
    const overlay = engine.entityFXOverlayContainer;
    for (const [id, container] of engine.remoteEntities) {
        const entity = engine.personajes[id];
        if (!overlay || entity?.idBody !== GHOST_BODY) continue;
        const room = rooms.find((r) => entity.pos.x >= r.x1 && entity.pos.x <= r.x2 && entity.pos.y >= r.y1 && entity.pos.y <= r.y2);
        if (!room || room.luz > 1 - GHOST_FROM) continue;
        seen.add(id);
        let sprite = eyes.get(id);
        if (!sprite || sprite.destroyed) {
            sprite = artSprite("GB-25");
            sprite.zIndex = VEIL_Z + 1;
            eyes.set(id, sprite);
        }
        if (sprite.parent !== overlay) overlay.addChild(sprite);
        showFrame(sprite, artFrame("GB-25", now + id * 97));
        sprite.x = container.x + TILE / 2;
        sprite.y = container.y - 4 + Math.sin(now / 300 + id) * 2;
        sprite.alpha = 1 - room.luz;
    }
    for (const [id, sprite] of eyes) {
        if (seen.has(id)) continue;
        if (!sprite.destroyed) sprite.destroy();
        eyes.delete(id);
    }
}

export function updateDungeonDarkness(engine: Engine) {
    const rooms = engine.inDungeon ? engine.dungeonDarkRooms : [];
    updateGhostEyes(engine, rooms);
    if (!rooms.length) {
        if (current && !current.sprite.destroyed) current.sprite.visible = false;
        return;
    }
    const layer = veil(engine);
    if (!layer) return;
    layer.sprite.visible = true;
    const lights: Light[] = lightsOfPlayers(engine).map((p) => ({ ...p, r: PLAYER_LIGHT }));
    for (const room of rooms) {
        for (const t of room.antorchas) {
            lights.push({ x: engine.tileToWorldX(t.x) + TILE / 2, y: engine.tileToWorldY(t.y) + TILE / 2, r: TORCH_LIGHT });
        }
    }
    paint(engine, layer, rooms, lights);
}
