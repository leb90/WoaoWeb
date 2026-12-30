import type { DungeonBossPayload } from "../../../lib/aowProtocol";
import { syncDisplayObjectToEntityFXRow } from "../rendering/rowLayerContainers";
import { artSprite, playArt, scatterArt } from "./dungeonArt";
import type { Engine } from "./Engine";
import { handleTowerBoss, updateDungeonTowerBosses } from "./dungeonTowerBosses";

// Lo que se ve aparte en la Torre de la Tormenta (server/src/dungeonTower.ts):
// - un pilar que se rompe: polvo y pedazos de piedra;
// - el derrumbe: la cámara tiembla y caen escombros por toda la pantalla;
// - el Orbe que cae a un pozo (se achica y desaparece) y el que vuelve a aparecer (un destello);
// - el Tragón que se traga a alguien: el personaje se ve apenas (adentro del moco) hasta que lo escupe.
// Los jefes (el Flautista y el Águila de la Tormenta) están en dungeonTowerBosses.ts.

const TILE = 32;

type Effect = (now: number) => boolean;
const effects: Effect[] = [];
// Los personajes tragados: hasta cuándo.
const swallowed = new Map<number, number>();

const centerOf = (engine: Engine, map: number, tile: { x: number; y: number }) => ({
    x: engine.tileToWorldX(tile.x, map) + TILE / 2,
    y: engine.tileToWorldY(tile.y, map) + TILE / 2,
});

// Una nube de polvo a ras del piso.
function dust(engine: Engine, at: { x: number; y: number }, scale = 1, delay = 0) {
    playArt(engine, "TA-30_polvo", { x: at.x, y: at.y + 10 }, { anchorY: 0.9, scale, delay, depth: at.y + TILE });
}

// El derrumbe: tiembla la cámara y, durante un rato, caen escombros por toda la pantalla y el polvo se levanta.
function collapse(engine: Engine, ms: number) {
    engine.cameraShake = { until: engine.timestamp() + ms, amplitude: 6 };
    const map = engine.mapNumber;
    const start = engine.timestamp();
    let nextAt = start;
    effects.push((now) => {
        if (now - start >= ms || engine.mapNumber !== map) return false;
        if (now < nextAt) return true;
        nextAt = now + 70;
        const me = engine.user?.pos;
        if (!me) return true;
        const tile = { x: me.x + Math.round((Math.random() - 0.5) * 16), y: me.y + Math.round((Math.random() - 0.5) * 12) };
        const at = centerOf(engine, map, tile);
        // El cascote cae de arriba y, al tocar el piso, levanta polvo.
        const fall = 380 + Math.random() * 160;
        playArt(engine, "TA-30_escombros", { x: at.x, y: at.y - 150 }, { frame: Math.floor(Math.random() * 4), ms: fall, vy: 150 / fall, spin: 0.008, scale: 1 + Math.random() * 0.8, depth: at.y + TILE });
        dust(engine, at, 0.7, fall);
        return true;
    });
}

// El Orbe se achica y cae por el pozo; al volver, destella.
function orbFalls(engine: Engine, tile: { x: number; y: number }) {
    const map = engine.mapNumber;
    const at = centerOf(engine, map, tile);
    const start = engine.timestamp();
    const node = artSprite("TA-10", 0.5, 0.6);
    effects.push((now) => {
        const t = (now - start) / 600;
        if (t >= 1 || engine.mapNumber !== map || node.destroyed) {
            node.destroy();
            return false;
        }
        node.x = at.x;
        node.y = at.y + t * 10;
        node.scale.set(1 - t);
        node.rotation = t * 3;
        node.alpha = 1 - t * 0.6;
        syncDisplayObjectToEntityFXRow(engine, at.y + TILE, node);
        return true;
    });
}

export function handleTowerEffect(engine: Engine, payload: DungeonBossPayload) {
    if (payload.tipo === "flautista" || payload.tipo === "aguila") return handleTowerBoss(engine, payload);
    const now = engine.timestamp();
    const estado = payload.estado ?? "";
    const tile = { x: payload.x ?? 0, y: payload.y ?? 0 };
    if (estado === "pilar") {
        const at = centerOf(engine, engine.mapNumber, tile);
        scatterArt(engine, "TA-30_escombros", { x: at.x, y: at.y - 24 }, 14, 0.13);
        dust(engine, at, 1.6);
        dust(engine, at, 1.1, 140);
        engine.cameraShake = { until: now + 350, amplitude: 3 };
        return;
    }
    if (estado === "derrumbe") return collapse(engine, Math.max(1, payload.ms ?? 1_600));
    if (estado === "cae") return orbFalls(engine, tile);
    if (estado === "aparece") {
        const at = centerOf(engine, engine.mapNumber, tile);
        return playArt(engine, "CO-33", { x: at.x, y: at.y - 8 }, { depth: at.y + TILE });
    }
    if (estado === "traga") {
        swallowed.set(payload.id, now + Math.max(1, payload.ms ?? 1_400));
        dust(engine, centerOf(engine, engine.mapNumber, tile));
        return;
    }
    if (estado === "escupe") {
        swallowed.delete(payload.id);
        const container = engine.user?.id === payload.id ? engine.playerContainer : engine.remoteEntities.get(payload.id);
        if (container) container.alpha = 1;
    }
}

export function updateDungeonTower(engine: Engine, now: number) {
    for (let i = effects.length - 1; i >= 0; i--) if (!effects[i](now)) effects.splice(i, 1);
    for (const [id, until] of swallowed) {
        const container = engine.user?.id === id ? engine.playerContainer : engine.remoteEntities.get(id);
        if (!container || now >= until) {
            if (container) container.alpha = 1;
            swallowed.delete(id);
            continue;
        }
        // Adentro del Tragón se ve apenas, y late.
        container.alpha = 0.3 + 0.15 * Math.sin(now / 90);
    }
    updateDungeonTowerBosses(engine, now);
}
