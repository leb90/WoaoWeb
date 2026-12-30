import type { DungeonBossPayload } from "../../../lib/aowProtocol";
import { syncDisplayObjectToEntityFXRow } from "../rendering/rowLayerContainers";
import { art, artFrame, artSprite, playArt, pose, POSE, showFrame } from "./dungeonArt";
import type { Engine } from "./Engine";

// Lo que se ve aparte en las Fosas de la Anguila (server/src/dungeonMaw.ts):
// - los esqueletos saltan en arco (el server ya los movió: acá solo se levanta el dibujo);
// - el hueso que tiran vuela girando;
// - el pez sale del agua, da un salto y vuelve a meterse;
// - la máscara que el Gancho le arranca a la Máscara de Hierro sale volando y cae (el cuerpo sin máscara lo manda el
//   server).

const TILE = 32;
const LEAP_HEIGHT = 20;
const FISH_HEIGHT = 34;
const MASK_MS = 900;

type Effect = (now: number) => boolean;

const effects: Effect[] = [];
// Las criaturas que están saltando: hasta cuándo y cómo.
const leaps = new Map<number, { start: number; ms: number }>();
// Cada esqueleto con su dibujo del salto, y el moco que sale del piso.
const LEAP_POSES: Record<number, number> = { 674: POSE.saltarinSalta, 675: POSE.esquivoSalta };

const centerOf = (engine: Engine, map: number, tile: { x: number; y: number }) => ({
    x: engine.tileToWorldX(tile.x, map) + TILE / 2,
    y: engine.tileToWorldY(tile.y, map) + TILE / 2,
});

export function handleMawEffect(engine: Engine, payload: DungeonBossPayload) {
    const now = engine.timestamp();
    if (payload.tipo === "salto") {
        const ms = Math.max(1, payload.ms ?? 400);
        leaps.set(payload.id, { start: now, ms });
        const leaping = LEAP_POSES[engine.personajes[payload.id]?.idBody ?? 0];
        if (leaping) pose(engine, payload.id, leaping, ms);
        return;
    }
    if (payload.tipo === "hueso") return bone(engine, payload);
    if (payload.tipo === "pez") return fish(engine, payload);
    if (payload.tipo === "mascara" && payload.puesta === false) mask(engine, payload);
}

// La máscara arrancada: sale para arriba girando y cae al lado.
function mask(engine: Engine, payload: DungeonBossPayload) {
    const map = engine.mapNumber;
    const at = centerOf(engine, map, { x: payload.x ?? 0, y: payload.y ?? 0 });
    const start = engine.timestamp();
    const node = artSprite("FB-30");
    const side = Math.random() < 0.5 ? -1 : 1;
    effects.push((now) => {
        const t = (now - start) / MASK_MS;
        if (t >= 1 || engine.mapNumber !== map || node.destroyed) {
            node.destroy();
            return false;
        }
        node.x = at.x + side * 22 * t;
        node.y = at.y - 18 - Math.sin(Math.PI * t) * 26 + t * 18;
        showFrame(node, artFrame("FB-30", now - start));
        node.alpha = t > 0.8 ? (1 - t) / 0.2 : 1;
        syncDisplayObjectToEntityFXRow(engine, at.y + TILE, node);
        return true;
    });
}

// Un hueso que gira mientras vuela en línea recta.
function bone(engine: Engine, payload: DungeonBossPayload) {
    if (!payload.desde || !payload.hasta) return;
    const map = engine.mapNumber;
    const from = centerOf(engine, map, payload.desde);
    const to = centerOf(engine, map, payload.hasta);
    const ms = Math.max(1, payload.ms ?? 300);
    const start = engine.timestamp();
    const node = artSprite("FB-28");
    effects.push((now) => {
        const t = (now - start) / ms;
        if (t >= 1 || engine.mapNumber !== map || node.destroyed) {
            node.destroy();
            return false;
        }
        node.x = from.x + (to.x - from.x) * t;
        node.y = from.y + (to.y - from.y) * t - 10;
        showFrame(node, artFrame("FB-28", now - start));
        syncDisplayObjectToEntityFXRow(engine, node.y + TILE, node);
        return true;
    });
}

// El pez: sale del agua, sube, gira en lo alto y vuelve a caer en el mismo hueco, con unas gotas.
function fish(engine: Engine, payload: DungeonBossPayload) {
    const map = engine.mapNumber;
    const at = centerOf(engine, map, { x: payload.x ?? 0, y: payload.y ?? 0 });
    const ms = Math.max(1, payload.ms ?? 800);
    const start = engine.timestamp();
    const node = artSprite("FB-29", 0.5, 0.7);
    // Mira a la derecha: la mitad de las veces salta para el otro lado.
    if (Math.random() < 0.5) node.scale.x = -1;
    const water = { x: at.x, y: at.y + TILE / 2 };
    playArt(engine, "FB-29_salpicon", water, { anchorY: 0.95, depth: at.y + TILE / 2 });
    playArt(engine, "FB-29_salpicon", water, { anchorY: 0.95, depth: at.y + TILE / 2, delay: ms * 0.85 });
    effects.push((now) => {
        const t = (now - start) / ms;
        if (t >= 1 || engine.mapNumber !== map || node.destroyed) {
            node.destroy();
            return false;
        }
        node.x = at.x;
        node.y = at.y + 6 - Math.sin(Math.PI * t) * FISH_HEIGHT;
        // Sube, en lo alto y baja: los cuadros ya traen la inclinación.
        showFrame(node, art("FB-29")?.[0][t < 0.35 ? 0 : t < 0.65 ? 1 : 2] ?? null);
        syncDisplayObjectToEntityFXRow(engine, at.y + TILE / 2, node);
        return true;
    });
}

export function updateDungeonMaw(engine: Engine, now: number) {
    for (let i = effects.length - 1; i >= 0; i--) if (!effects[i](now)) effects.splice(i, 1);
    for (const [id, leap] of leaps) {
        const entity = engine.remoteEntities.get(id);
        const t = (now - leap.start) / leap.ms;
        if (!entity || t >= 1) {
            if (entity) entity.pivot.y = 0;
            leaps.delete(id);
            continue;
        }
        entity.pivot.y = Math.sin(Math.PI * t) * LEAP_HEIGHT;
    }
}
