import { Graphics, Sprite } from "pixi.js";
import type { DungeonBossPayload } from "../../../lib/aowProtocol";
import { syncDisplayObjectToEntityFXRow } from "../rendering/rowLayerContainers";
import { artFrame, artProgress, artSprite, playArt, pose, POSE, scatterArt, showFrame } from "./dungeonArt";
import type { DungeonArtKey } from "./dungeonArtSheets";
import type { Engine } from "./Engine";

// Lo que se ve aparte en el Santuario de las Máscaras (server/src/dungeonShrine.ts):
// - las criaturas escondidas (los hechiceros entre apariciones, los mocos hasta que alguien se acerca) no se dibujan;
// - las baldosas voladoras (y las vasijas que tira el Rostro de Piedra) suben de su lugar, flotan temblando y salen
//   derecho hacia donde estaba el jugador;
// - el rayo del ojo de piedra: primero un aviso fino y después el rayo.
// Las bolas de fuego de los lanzallamas y de los hechiceros son las del Genio (engine/dungeonGrotto.ts).

const TILE = 32;
const RISE_PX = 18;

type Effect = (now: number) => boolean;

// Las criaturas escondidas: el server avisa cuándo se esconden y cuándo aparecen.
const hidden = new Set<number>();
const effects: Effect[] = [];
const HIDDEN_SLIME = 680;

const centerOf = (engine: Engine, map: number, tile: { x: number; y: number }) => ({
    x: engine.tileToWorldX(tile.x, map) + TILE / 2,
    y: engine.tileToWorldY(tile.y, map) + TILE / 2,
});

export function handleShrineEffect(engine: Engine, payload: DungeonBossPayload) {
    if (payload.tipo === "oculto") {
        if (payload.oculto) hidden.add(payload.id);
        else {
            hidden.delete(payload.id);
            const entity = engine.remoteEntities.get(payload.id);
            if (entity) entity.visible = true;
            // El moco sale del piso.
            if (engine.personajes[payload.id]?.idBody === HIDDEN_SLIME) pose(engine, payload.id, POSE.mocoAparece, 440);
        }
        return;
    }
    if (payload.tipo === "baldosa") return flyingTile(engine, payload);
    if (payload.tipo === "rayo") return beam(engine, payload);
}

// La baldosa, o lo que vuela en su lugar (las vasijas del Rostro de Piedra: el gráfico de su objeto).
function tileNode(engine: Engine, obj?: number): { node: Sprite; tile: boolean } {
    const grh = obj ? engine.objectsDB?.[String(obj)]?.grhIndex : undefined;
    const texture = grh ? engine.textureCache.get(String(grh)) : undefined;
    if (!texture) return { node: artSprite("CO-18", 0.5, 0.7), tile: true };
    const node = new Sprite(texture);
    node.anchor.set(0.5);
    return { node, tile: false };
}

// La baldosa: sube y tiembla en su lugar ("sube") o vuela hasta donde estaba el jugador ("vuela").
function flyingTile(engine: Engine, payload: DungeonBossPayload) {
    const map = engine.mapNumber;
    const start = engine.timestamp();
    const ms = Math.max(1, payload.ms ?? 500);
    const { node, tile } = tileNode(engine, payload.obj);
    const shadow = new Graphics().ellipse(0, 0, 13, 4).fill({ color: 0x000000, alpha: 0.35 });
    if (payload.fase === "sube") {
        const at = centerOf(engine, map, { x: payload.x ?? 0, y: payload.y ?? 0 });
        effects.push((now) => {
            const t = (now - start) / ms;
            if (t >= 1 || engine.mapNumber !== map || node.destroyed) {
                node.destroy();
                shadow.destroy();
                return false;
            }
            const lift = Math.min(1, t * 1.6) * RISE_PX;
            if (tile) showFrame(node, artProgress("CO-18", Math.min(0.55, t)));
            node.x = at.x + (t > 0.6 ? Math.sin(now / 25) * 2 : 0);
            node.y = at.y - lift;
            shadow.x = at.x;
            shadow.y = at.y + 8;
            syncDisplayObjectToEntityFXRow(engine, at.y + TILE / 2 - 1, shadow);
            syncDisplayObjectToEntityFXRow(engine, at.y + TILE / 2, node);
            return true;
        });
        return;
    }
    if (!payload.desde || !payload.hasta) return;
    const from = centerOf(engine, map, payload.desde);
    const to = centerOf(engine, map, payload.hasta);
    effects.push((now) => {
        const t = (now - start) / ms;
        if (t >= 1 || engine.mapNumber !== map || node.destroyed) {
            node.destroy();
            shadow.destroy();
            if (t >= 1) scatterArt(engine, tile ? "SR-22" : "CO-11_pedazos", { x: to.x, y: to.y - 6 }, 8, 0.06);
            return false;
        }
        const ground = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
        node.x = ground.x;
        node.y = ground.y - RISE_PX;
        // Va girando de canto.
        if (tile) showFrame(node, artFrame("CO-18", now - start));
        else node.rotation = t * 6;
        shadow.x = ground.x;
        shadow.y = ground.y + 8;
        syncDisplayObjectToEntityFXRow(engine, ground.y + TILE / 2 - 1, shadow);
        syncDisplayObjectToEntityFXRow(engine, ground.y + TILE / 2, node);
        return true;
    });
}

// El rayo del ojo: primero un aviso a rayas y después el rayo, en pedazos de una baldosa que se repiten hasta el blanco.
function beam(engine: Engine, payload: DungeonBossPayload) {
    if (!payload.desde || !payload.hasta) return;
    const map = engine.mapNumber;
    const start = engine.timestamp();
    const ms = Math.max(1, payload.ms ?? 250);
    const from = centerOf(engine, map, payload.desde);
    const to = centerOf(engine, map, payload.hasta);
    const flat = Math.abs(to.x - from.x) >= Math.abs(to.y - from.y);
    const key: DungeonArtKey = payload.aviso ? (flat ? "SR-21_aviso_horizontal" : "SR-21_aviso_vertical") : flat ? "SR-21_rayo_horizontal" : "SR-21_rayo_vertical";
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    const count = Math.max(1, Math.ceil(length / TILE));
    const pieces = Array.from({ length: count }, (_, i) => {
        const node = artSprite(key);
        const at = Math.min(length - TILE / 2, i * TILE + TILE / 2);
        node.x = from.x + Math.cos(angle) * at;
        node.y = from.y + Math.sin(angle) * at;
        // Cada pieza ya viene acostada o parada: se gira solo lo que falta.
        node.rotation = flat ? angle : angle - Math.PI / 2;
        return node;
    });
    if (!payload.aviso) playArt(engine, "SR-21_impacto", to, { depth: Math.max(from.y, to.y) + TILE });
    effects.push((now) => {
        const t = (now - start) / ms;
        if (t >= 1 || engine.mapNumber !== map || pieces[0].destroyed) {
            for (const node of pieces) node.destroy();
            return false;
        }
        for (const node of pieces) {
            showFrame(node, artFrame(key, now - start));
            node.alpha = payload.aviso ? 0.85 : 1 - t * t;
            syncDisplayObjectToEntityFXRow(engine, Math.max(from.y, to.y) + TILE, node);
        }
        return true;
    });
}

export function updateDungeonShrine(engine: Engine, now: number) {
    for (let i = effects.length - 1; i >= 0; i--) if (!effects[i](now)) effects.splice(i, 1);
    for (const id of hidden) {
        const entity = engine.remoteEntities.get(id);
        if (entity) entity.visible = false;
        else if (!engine.personajes[id]) hidden.delete(id);
    }
}
