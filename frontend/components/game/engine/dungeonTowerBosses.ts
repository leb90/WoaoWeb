import type { Sprite } from "pixi.js";
import type { DungeonBossPayload } from "../../../lib/aowProtocol";
import { syncDisplayObjectToEntityFXRow } from "../rendering/rowLayerContainers";
import { artFrame, artProgress, artSprite, endPose, playArt, pose, POSE, putOnFloor, showFrame } from "./dungeonArt";
import type { DungeonArtKey } from "./dungeonArtSheets";
import type { Engine } from "./Engine";

// Los jefes de la Torre de la Tormenta (server/src/dungeonTowerBosses.ts):
// - el Flautista: las notas de la flauta cuando toca y la huida (sube y se desvanece);
// - el Águila de la Tormenta: vuela alto (el dibujo se levanta y deja una sombra en el piso) o bajo; la pasada deja una estela;
//   el viento son rachas que cruzan la terraza; las plumas vuelan rectas (y rebotadas vuelven); la picada es una sombra
//   que crece debajo del blanco; al morir se desploma y suelta plumas. Mientras vuela, el Flautista va montado encima
//   (está en su dibujo: el cuerpo 728; posada, el 732).

const TILE = 32;
const HIGH_PX = 46;
const LOW_PX = 10;
// Posada: baja hasta apoyar las patas en su baldosa.
const PERCHED_PX = -12;

type Effect = (now: number) => boolean;
type EagleView = { id: number; map: number; high: boolean; perched: boolean; lift: number; shadow: Sprite; diveAt: { x: number; y: number } | null; diveUntil: number };

const effects: Effect[] = [];
const eagles = new Map<number, EagleView>();
const fleeing = new Map<number, { start: number; ms: number }>();

const centerOf = (engine: Engine, map: number, tile: { x: number; y: number }) => ({
    x: engine.tileToWorldX(tile.x, map) + TILE / 2,
    y: engine.tileToWorldY(tile.y, map) + TILE / 2,
});

function entityCenter(engine: Engine, id: number) {
    const container = engine.remoteEntities.get(id);
    if (container) return { x: container.x + TILE / 2, y: container.y + TILE / 2 };
    const entity = engine.personajes[id];
    return entity ? centerOf(engine, engine.mapNumber, entity.pos) : null;
}

// --- El Flautista ---

// Notas que suben desde el Flautista, de a una, mientras toca.
function notes(engine: Engine, id: number, ms: number) {
    const map = engine.mapNumber;
    const start = engine.timestamp();
    let nextAt = start;
    effects.push((now) => {
        if (now - start >= ms || engine.mapNumber !== map) return false;
        if (now < nextAt) return true;
        nextAt = now + 220;
        const at = entityCenter(engine, id);
        if (!at) return true;
        const node = artSprite("TA-27_notas");
        showFrame(node, artFrame("TA-27_notas", Math.random() * 1_000));
        const side = Math.random() < 0.5 ? -1 : 1;
        const born = now;
        effects.push((t) => {
            const k = (t - born) / 900;
            if (k >= 1 || engine.mapNumber !== map || node.destroyed) {
                node.destroy();
                return false;
            }
            node.x = at.x + side * (6 + k * 14) + Math.sin(k * 9) * 3;
            node.y = at.y - 24 - k * 30;
            node.alpha = 1 - k;
            syncDisplayObjectToEntityFXRow(engine, at.y + TILE, node);
            return true;
        });
        return true;
    });
}

function piper(engine: Engine, payload: DungeonBossPayload) {
    const estado = payload.estado ?? "";
    if (estado === "toca") {
        const ms = Math.max(1, payload.ms ?? 1_500);
        pose(engine, payload.id, POSE.flautistaToca, ms);
        return notes(engine, payload.id, ms);
    }
    if (estado === "huye") {
        const ms = Math.max(1, payload.ms ?? 1_000);
        fleeing.set(payload.id, { start: engine.timestamp(), ms });
        pose(engine, payload.id, POSE.flautistaHuye, ms + 500);
    }
}

// --- El Águila de la Tormenta ---

function viewOf(engine: Engine, id: number): EagleView {
    let view = eagles.get(id);
    if (!view) {
        view = { id, map: engine.mapNumber, high: true, perched: false, lift: HIGH_PX, shadow: artSprite("TA-28_sombra"), diveAt: null, diveUntil: 0 };
        eagles.set(id, view);
    }
    return view;
}

// La pluma, que vuela recta con la punta para adelante (rebotada, celeste).
function feather(engine: Engine, payload: DungeonBossPayload) {
    if (!payload.desde || !payload.hasta) return;
    const map = engine.mapNumber;
    const from = centerOf(engine, map, payload.desde);
    const to = centerOf(engine, map, payload.hasta);
    const ms = Math.max(1, payload.ms ?? 300);
    const start = engine.timestamp();
    const node = artSprite("TA-28_pluma");
    if (payload.rebote) node.tint = 0x9feaff;
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    node.rotation = angle + Math.PI / 2;
    effects.push((now) => {
        const t = (now - start) / ms;
        if (t >= 1 || engine.mapNumber !== map || node.destroyed) {
            node.destroy();
            return false;
        }
        showFrame(node, artFrame("TA-28_pluma", now - start));
        node.x = from.x + (to.x - from.x) * t;
        node.y = from.y + (to.y - from.y) * t - 12 + Math.sin(t * 20) * 1.5;
        syncDisplayObjectToEntityFXRow(engine, node.y + TILE, node);
        return true;
    });
}

const WIND_KEYS: DungeonArtKey[] = ["TA-34_1", "TA-34_2", "TA-34_3"];

// El viento: rachas blancas que cruzan la terraza hacia `dir` mientras dura.
function wind(engine: Engine, payload: DungeonBossPayload) {
    const map = engine.mapNumber;
    const start = engine.timestamp();
    const ms = Math.max(1, payload.ms ?? 4_000);
    const dir = payload.dir ?? 1;
    let nextAt = start;
    effects.push((now) => {
        if (now - start >= ms || engine.mapNumber !== map) return false;
        if (now < nextAt) return true;
        nextAt = now + 90;
        const me = engine.user?.pos;
        if (!me) return true;
        const tile = { x: me.x - dir * (6 + Math.random() * 6), y: me.y + Math.round((Math.random() - 0.5) * 12) };
        const at = centerOf(engine, map, tile);
        const node = artSprite(WIND_KEYS[Math.floor(Math.random() * WIND_KEYS.length)]);
        node.scale.set((0.8 + Math.random() * 0.7) * dir, 1);
        const born = now;
        const speed = 0.55 + Math.random() * 0.3;
        effects.push((t) => {
            const k = (t - born) / 700;
            if (k >= 1 || engine.mapNumber !== map || node.destroyed) {
                node.destroy();
                return false;
            }
            node.x = at.x + dir * (t - born) * speed;
            node.y = at.y - 8 + Math.sin(k * 6) * 2;
            node.alpha = Math.sin(Math.PI * k) * 0.8;
            syncDisplayObjectToEntityFXRow(engine, at.y + TILE, node);
            return true;
        });
        return true;
    });
}

// Plumas sueltas que caen girando (al morir y al caer a la terraza).
function looseFeathers(engine: Engine, at: { x: number; y: number }, count: number) {
    const map = engine.mapNumber;
    const start = engine.timestamp();
    for (let i = 0; i < count; i++) {
        const node = artSprite("TA-28_pluma");
        node.scale.set(0.6);
        const vx = (Math.random() - 0.5) * 1.2;
        const phase = Math.random() * 6;
        const life = 900 + Math.random() * 700;
        effects.push((now) => {
            const t = (now - start) / life;
            if (t >= 1 || engine.mapNumber !== map || node.destroyed) {
                node.destroy();
                return false;
            }
            node.x = at.x + vx * (now - start) * 0.06 + Math.sin(t * 8 + phase) * 8;
            node.y = at.y - 30 + t * 60;
            node.rotation = Math.PI / 2 + Math.sin(t * 8 + phase) * 0.8;
            node.alpha = 1 - t * t;
            syncDisplayObjectToEntityFXRow(engine, at.y + TILE, node);
            return true;
        });
    }
}

// La caída: el server saca a la criatura en el momento en que muere, así que se dibuja aparte, desde donde volaba hasta el piso.
function fallDown(engine: Engine, at: { x: number; y: number }, lift: number, ms: number) {
    const map = engine.mapNumber;
    const start = engine.timestamp();
    const node = artSprite("TA-28_derrota", 0.5, 0.7);
    let landed = false;
    effects.push((now) => {
        const t = (now - start) / ms;
        if (t >= 1 || engine.mapNumber !== map || node.destroyed) {
            if (!node.destroyed) node.destroy();
            return false;
        }
        const fall = Math.min(1, t / 0.45);
        showFrame(node, artProgress("TA-28_derrota", fall * 0.99));
        node.x = at.x;
        node.y = at.y + 8 - lift * (1 - fall * fall);
        node.alpha = t < 0.75 ? 1 : (1 - t) / 0.25;
        syncDisplayObjectToEntityFXRow(engine, at.y + TILE, node);
        if (fall >= 1 && !landed) {
            landed = true;
            dust(engine, at);
        }
        return true;
    });
}

function dust(engine: Engine, at: { x: number; y: number }) {
    playArt(engine, "TA-30_polvo", { x: at.x, y: at.y + 12 }, { anchorY: 0.9, scale: 1.8, depth: at.y + TILE });
}

function eagle(engine: Engine, payload: DungeonBossPayload) {
    const now = engine.timestamp();
    const view = viewOf(engine, payload.id);
    const estado = payload.estado ?? "";
    if (estado !== "pluma") view.perched = estado === "posada";
    if (estado === "pluma") return feather(engine, payload);
    if (estado === "viento") {
        view.high = true;
        return wind(engine, payload);
    }
    if (estado === "picada") {
        view.high = true;
        pose(engine, payload.id, POSE.aguilaPicada);
        view.diveAt = { x: payload.x ?? 0, y: payload.y ?? 0 };
        view.diveUntil = now + Math.max(1, payload.ms ?? 800);
        return;
    }
    if (estado === "cae") {
        view.high = false;
        view.diveAt = null;
        endPose(engine, payload.id);
        const at = entityCenter(engine, payload.id);
        if (at) dust(engine, at);
        return;
    }
    if (estado === "pasada") {
        view.high = false;
        return;
    }
    if (estado === "posada") {
        view.high = false;
        const at = entityCenter(engine, payload.id);
        if (at) {
            dust(engine, at);
            looseFeathers(engine, at, 6);
        }
        return;
    }
    if (estado === "muere") {
        const at = centerOf(engine, engine.mapNumber, { x: payload.x ?? 0, y: payload.y ?? 0 });
        fallDown(engine, at, Math.max(0, view.lift), Math.max(1, payload.ms ?? 1_600));
        looseFeathers(engine, at, 14);
        view.shadow.visible = false;
        return;
    }
    // ronda y presenta: alto.
    endPose(engine, payload.id);
    view.high = Boolean(payload.alto ?? true);
}

export function handleTowerBoss(engine: Engine, payload: DungeonBossPayload) {
    if (payload.tipo === "flautista") return piper(engine, payload);
    if (payload.tipo === "aguila") return eagle(engine, payload);
}

export function updateDungeonTowerBosses(engine: Engine, now: number) {
    for (let i = effects.length - 1; i >= 0; i--) if (!effects[i](now)) effects.splice(i, 1);
    for (const [id, flee] of fleeing) {
        const entity = engine.remoteEntities.get(id);
        const t = (now - flee.start) / flee.ms;
        if (!entity || t >= 1) {
            if (entity) {
                entity.pivot.y = 0;
                entity.alpha = 1;
            }
            fleeing.delete(id);
            continue;
        }
        entity.pivot.y = t * 70;
        entity.alpha = 1 - t;
    }
    for (const [id, view] of eagles) {
        const entity = engine.remoteEntities.get(id);
        if (!entity || engine.mapNumber !== view.map) {
            if (!engine.personajes[id] || engine.mapNumber !== view.map) {
                view.shadow.destroy();
                eagles.delete(id);
            }
            continue;
        }
        if (view.shadow.destroyed) view.shadow = artSprite("TA-28_sombra");
        // Sube o baja de a poco; el aleteo mece el dibujo.
        const target = view.perched ? PERCHED_PX : view.high ? HIGH_PX : LOW_PX;
        view.lift += (target - view.lift) * 0.12;
        entity.pivot.y = view.lift + (view.perched ? 0 : Math.sin(now / 160) * (view.high ? 3 : 1.5));
        // Posada, la sombra ya está en su dibujo.
        view.shadow.visible = !view.perched;
        // La sombra en el piso: más chica y tenue cuanto más alto vuela; en la picada, crece sobre el blanco.
        const center = { x: entity.x + TILE / 2, y: entity.y + TILE / 2 };
        const shadowAt = view.diveAt && now < view.diveUntil ? centerOf(engine, view.map, view.diveAt) : center;
        const k = view.diveAt && now < view.diveUntil ? 1 - (view.diveUntil - now) / 800 : 0;
        const scale = view.high ? 0.55 + k * 0.6 : 1;
        showFrame(view.shadow, artFrame("TA-28_sombra", 0));
        view.shadow.x = shadowAt.x;
        view.shadow.y = shadowAt.y + 6;
        view.shadow.scale.set(0.6 * scale);
        view.shadow.alpha = Math.min(1, (view.high ? 0.5 : 0.8) + k * 0.5);
        putOnFloor(engine, view.shadow);
    }
}
