import { Graphics } from "pixi.js";
import type { StoryStatePayload } from "../../../lib/aowProtocol";
import type { Engine } from "./Engine";

// Modo Historia (server/src/story.ts): lo que se ve en el mapa. La marca dorada sobre lo que hay que hacer, la luz de
// cada lugar (la aplica rendering/weatherFx.ts) y la ceniza que sube en Xin, donde todo pasa al revés.

const TILE = 32;
const ASH_COUNT = 90;
// La ceniza vive en una caja alrededor del jugador y da la vuelta al salir.
const ASH_WIDTH = 1_500;
const ASH_HEIGHT = 1_000;

type Ash = { x: number; y: number; speed: number; sway: number; size: number; phase: number };
type StoryView = { marks: Graphics; ash: Graphics; pieces: Ash[]; lastAt: number; hidden: Set<string> };
const views = new WeakMap<Engine, StoryView>();

export function storyTint(story: StoryStatePayload | null): { color: number; alpha: number } | null {
    switch (story?.lugar?.ambiente) {
        case "noche":
            return { color: 0x10204a, alpha: 0.34 };
        case "grieta":
            return { color: 0x3a0d2a, alpha: 0.34 };
        case "reverso":
            return { color: 0x1a0716, alpha: 0.3 };
        case "arena":
            return { color: 0xd99a3c, alpha: 0.16 };
        default:
            return null;
    }
}

function viewOf(engine: Engine): StoryView | null {
    const overlay = engine.entityFXOverlayContainer;
    if (!overlay) return null;
    const current = views.get(engine);
    if (current && !current.marks.destroyed && !current.ash.destroyed) return current;
    const ash = new Graphics();
    const marks = new Graphics();
    for (const layer of [ash, marks]) layer.eventMode = "none";
    overlay.sortableChildren = true;
    ash.zIndex = 999_990;
    marks.zIndex = 1_000_010;
    overlay.addChild(ash, marks);
    const view = { marks, ash, pieces: [] as Ash[], lastAt: engine.timestamp(), hidden: current?.hidden ?? new Set<string>() };
    views.set(engine, view);
    return view;
}

// Dorian va cambiando de ciudad con la Historia de cada uno: el que no toca, no se ve.
function hideCharacters(engine: Engine, view: StoryView, ids: string[]) {
    for (const id of view.hidden) {
        if (ids.includes(id)) continue;
        view.hidden.delete(id);
        const container = engine.remoteEntities.get(Number(id));
        if (container) container.visible = true;
    }
    for (const id of ids) {
        const container = engine.remoteEntities.get(Number(id));
        if (!container) continue;
        container.visible = false;
        view.hidden.add(id);
    }
}

// El rombo violeta es solo de la Historia: las misiones comunes llevan un signo amarillo suelto (characterRenderer.ts).
const MARK_FILL = 0x7a48e6;
const MARK_EDGE = 0xf0e6ff;
const MARK_SHADE = 0x180a30;

// Con quién hablar: un rombo con un signo de admiración. A quién frenar: una flecha roja. Adónde ir: un rombo solo.
function drawMarks(engine: Engine, layer: Graphics, story: StoryStatePayload, now: number) {
    layer.clear();
    if (story.dialogo || story.cinematica) return;
    const bounce = Math.sin(now / 260) * 4;
    for (const mark of story.marcas) {
        if (mark.map !== engine.mapNumber) continue;
        const walker = mark.npc ? engine.remoteEntities.get(Number(mark.npc)) : undefined;
        const left = walker?.x ?? engine.tileToWorldX(mark.x);
        const top = walker?.y ?? engine.tileToWorldY(mark.y);
        const x = left + TILE / 2;
        const y = top - 44 + bounce;
        if (mark.tipo === "hablar") {
            const middle = y - 9;
            drawDiamond(layer, x, middle, 14, 18);
            layer.poly([x - 2.8, middle - 10, x + 2.8, middle - 10, x + 1.6, middle + 2.5, x - 1.6, middle + 2.5]).fill({ color: 0xffffff });
            layer.circle(x, middle + 7, 2.3).fill({ color: 0xffffff });
            continue;
        }
        if (mark.tipo === "pelear") {
            layer.poly([x - 8, y - 6, x, y - 1, x + 8, y - 6, x, y + 8]).fill({ color: 0xd8402c }).stroke({ color: 0x2a0705, width: 2, alignment: 0 });
            continue;
        }
        drawDiamond(layer, x, y, 9, 12);
        layer.ellipse(x, top + TILE - 4, 13 - bounce * 0.6, 5).stroke({ color: 0xc9b0ff, width: 2, alpha: 0.8 });
    }
}

function drawDiamond(layer: Graphics, x: number, y: number, halfWidth: number, halfHeight: number) {
    const points = [x, y - halfHeight, x + halfWidth, y, x, y + halfHeight, x - halfWidth, y];
    layer.poly(points).stroke({ color: MARK_SHADE, width: 6 });
    layer.poly(points).fill({ color: MARK_FILL }).stroke({ color: MARK_EDGE, width: 2 });
}

function drawAsh(engine: Engine, view: StoryView, now: number) {
    const ambience = engine.story?.lugar?.ambiente;
    view.ash.clear();
    if (ambience !== "reverso" && ambience !== "grieta" && ambience !== "arena") {
        view.pieces = [];
        return;
    }
    const player = engine.playerContainer;
    if (!player) return;
    const amount = ambience === "reverso" ? ASH_COUNT : ASH_COUNT / 2;
    while (view.pieces.length < amount) {
        view.pieces.push({ x: Math.random() * ASH_WIDTH, y: Math.random() * ASH_HEIGHT, speed: 14 + Math.random() * 34, sway: 6 + Math.random() * 14, size: 1 + Math.random() * 1.8, phase: Math.random() * 6 });
    }
    const dt = Math.min(0.1, (now - view.lastAt) / 1000);
    const colors = ambience === "arena" ? [0xe8c07a, 0xc9964a] : [0xcfc4cc, 0xff6a4a];
    view.pieces.forEach((piece, index) => {
        piece.y -= piece.speed * dt;
        // Se queda en su lugar del mundo: la caja se mueve con el jugador y la ceniza da la vuelta.
        const wrap = (value: number, size: number) => ((value % size) + size) % size;
        const x = wrap(piece.x - player.x, ASH_WIDTH) - ASH_WIDTH / 2 + player.x + Math.sin(now / 900 + piece.phase) * piece.sway;
        const y = wrap(piece.y - player.y, ASH_HEIGHT) - ASH_HEIGHT / 2 + player.y;
        view.ash.circle(x, y, piece.size).fill({ color: colors[index % 5 === 0 ? 1 : 0], alpha: 0.35 + 0.35 * Math.abs(Math.sin(now / 700 + piece.phase)) });
    });
}

export function updateStory(engine: Engine, now: number) {
    const story = engine.story;
    if (!story && !views.has(engine)) return;
    const view = viewOf(engine);
    if (!view) return;
    hideCharacters(engine, view, story?.ocultos ?? []);
    if (story) drawMarks(engine, view.marks, story, now);
    else view.marks.clear();
    drawAsh(engine, view, now);
    view.lastAt = now;
}
