import { type Container, Graphics, type Sprite, type Texture } from "pixi.js";
import type { DungeonBossPayload } from "../../../lib/aowProtocol";
import { syncDisplayObjectToEntityFXRow } from "../rendering/rowLayerContainers";
import { art, artFrame, artSprite, playArt, pose, POSE, scatterArt, showFrame } from "./dungeonArt";
import type { DungeonArtKey } from "./dungeonArtSheets";
import type { Engine } from "./Engine";

// El Genio Cautivo de la Gruta del Genio (server/src/dungeonGrotto.ts), como el Genie de Link's Awakening:
// - la botella salta de baldosa en baldosa en arco, con su sombra en el piso;
// - el Genio sale y vuelve a meterse en una nube de humo; adentro no se lo ve, afuera flota;
// - aturdida, la botella queda torcida y al final tiembla; levantada, la lleva el personaje (dungeonTools.ts);
// - al romperse quedan los pedazos un momento;
// - las bolas de fuego vuelan en arco desde las manos del Genio.

const TILE = 32;
const HOP_HEIGHT = 26;
const STALE_MS = 3_000;
const BROKEN_MS = 2_500;
// Los cuadros de la botella: entera, torcida y rota.
const WHOLE = 0;
const TILTED = 1;
const BROKEN = 2;
const FLOAT_PX = 6;

type Tile = { x: number; y: number };
type BottleView = {
    id: number;
    map: number;
    tile: Tile;
    hop: { from: Tile; to: Tile; start: number; ms: number } | null;
    inside: boolean;
    stunned: boolean;
    shaking: boolean;
    carried: boolean;
    brokenAt: number | null;
    lastSeenAt: number;
    sprite: Sprite | null;
    shadow: Graphics;
};
type Effect = (now: number) => boolean;

// El objeto de mazmorra de la botella (lo que se lleva sobre la cabeza y vuela al tirarla, dungeonTools.ts).
export const GENIE_BOTTLE_OBJ = 1869;

const bottles = new Map<number, BottleView>();
// Los Genios que flotan (afuera de la botella o ya sin ella), para mecerlos.
const floating = new Map<number, number>();
const effects: Effect[] = [];

// La botella entera, para dibujarla en las manos del que la levanta aunque el gráfico del objeto no esté en el caché.
export function genieBottleTexture(): Texture | null {
    return art("GB-21_botella")?.[0][WHOLE] ?? null;
}

// Abajo al centro de una baldosa (con decimales), en coordenadas del mundo.
function groundOf(engine: Engine, map: number, tile: Tile) {
    return { x: engine.tileToWorldX(tile.x, map) + TILE / 2, y: engine.tileToWorldY(tile.y, map) + TILE - 3 };
}

function genieContainer(engine: Engine, id: number): Container | null {
    return engine.remoteEntities.get(id) ?? null;
}

function destroyBottle(engine: Engine, view: BottleView) {
    view.sprite?.destroy();
    view.shadow.destroy();
    bottles.delete(view.id);
    const genie = genieContainer(engine, view.id);
    if (genie && !floating.has(view.id)) genie.visible = true;
}

export function handleGrottoBoss(engine: Engine, payload: DungeonBossPayload) {
    const now = engine.timestamp();
    if (payload.tipo === "humo") return smoke(engine, payload);
    if (payload.tipo === "fuego") return fireball(engine, payload);
    if (payload.tipo !== "botella") return;
    let view = bottles.get(payload.id);
    if (payload.fin) {
        if (view) destroyBottle(engine, view);
        floating.delete(payload.id);
        return;
    }
    const tile = { x: payload.x ?? 0, y: payload.y ?? 0 };
    if (!view) {
        const shadow = new Graphics().ellipse(0, 0, 15, 5).fill({ color: 0x000000, alpha: 0.35 });
        view = {
            id: payload.id,
            map: engine.mapNumber,
            tile,
            hop: null,
            inside: true,
            stunned: false,
            shaking: false,
            carried: false,
            brokenAt: null,
            lastSeenAt: now,
            sprite: null,
            shadow,
        };
        bottles.set(payload.id, view);
    }
    view.lastSeenAt = now;
    if (payload.rota) {
        view.brokenAt = now;
        view.hop = null;
        view.tile = tile;
        view.carried = false;
        view.inside = false;
        floating.set(payload.id, now);
        scatterArt(engine, "GB-22_botella", groundOf(engine, view.map, tile), 10);
        return;
    }
    if (payload.salto) {
        view.hop = { from: payload.salto.desde, to: payload.salto.hasta, start: now, ms: payload.salto.ms };
    } else if (!view.hop) {
        view.tile = tile;
    }
    view.inside = payload.dentro !== false;
    view.stunned = payload.estado === "aturdida";
    view.shaking = Boolean(payload.tiembla);
    view.carried = Boolean(payload.cargada) || payload.estado === "cargada" || payload.estado === "vuela";
    if (view.inside) floating.delete(payload.id);
    else floating.set(payload.id, now);
}

// El humo: el del Genio sale de la botella en una columna; el de los hechiceros y los ojos que se rompen es una nube.
function smoke(engine: Engine, payload: DungeonBossPayload) {
    const at = groundOf(engine, engine.mapNumber, { x: payload.x ?? 0, y: payload.y ?? 0 });
    if (bottles.has(payload.id)) playArt(engine, "GB-21_humo", { x: at.x, y: at.y + 4 }, { anchorY: 0.94, depth: at.y + 2 });
    else playArt(engine, "GB-21_nube", { x: at.x, y: at.y - 16 }, { depth: at.y + 2 });
}

const SPIDERS = new Set<number>([686, POSE.aranaOjo, POSE.aranaTiembla]);
const GENIE = 660;

// Una bola de fuego en arco, con una estela; al llegar, revienta.
function fireball(engine: Engine, payload: DungeonBossPayload) {
    if (!payload.desde || !payload.hasta) return;
    const map = engine.mapNumber;
    const from = { x: engine.tileToWorldX(payload.desde.x, map) + TILE / 2, y: engine.tileToWorldY(payload.desde.y, map) + TILE / 2 };
    const to = { x: engine.tileToWorldX(payload.hasta.x, map) + TILE / 2, y: engine.tileToWorldY(payload.hasta.y, map) + TILE / 2 };
    const ms = Math.max(1, payload.ms ?? 400);
    const start = engine.timestamp();
    const thrower = engine.personajes[payload.id]?.idBody ?? 0;
    if (thrower === GENIE) pose(engine, payload.id, POSE.genioFuego, 360);
    // Las del Genio van en arco; las de los lanzallamas y los hechiceros, derecho. Las de los hechiceros son de magia.
    const arc = payload.recto ? 0 : 18;
    const magic = payload.color === "magia";
    const key: DungeonArtKey = magic ? "SR-25_magia" : SPIDERS.has(thrower) ? "FB-26_bola" : payload.recto ? "SR-25_fuego" : "GB-21_bola";
    const pointAt = (t: number) => ({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t - Math.sin(Math.PI * t) * arc });
    // La bola y, atrás, dos más chicas y más transparentes.
    const balls = [
        { lag: 0.1, scale: 0.5, alpha: 0.25 },
        { lag: 0.05, scale: 0.75, alpha: 0.5 },
        { lag: 0, scale: 1.15, alpha: 1 },
    ].map((part) => ({ ...part, node: artSprite(key) }));
    effects.push((now) => {
        const t = (now - start) / ms;
        const lost = engine.mapNumber !== map || balls[0].node.destroyed;
        if (t >= 1 || lost) {
            for (const ball of balls) ball.node.destroy();
            if (lost) return false;
            if (magic || SPIDERS.has(thrower)) playArt(engine, "GB-21_nube", to, { scale: 0.6, ms: 320, depth: to.y + TILE });
            else playArt(engine, "CO-28_estallido", to, { depth: to.y + TILE });
            return false;
        }
        for (const { node, lag, scale, alpha } of balls) {
            const at = pointAt(Math.max(0, t - lag));
            showFrame(node, artFrame(key, now - start));
            node.x = at.x;
            node.y = at.y;
            node.scale.set(scale);
            node.alpha = alpha;
            syncDisplayObjectToEntityFXRow(engine, at.y + TILE, node);
        }
        return true;
    });
}

export function updateDungeonGrotto(engine: Engine, now: number) {
    for (let i = effects.length - 1; i >= 0; i--) if (!effects[i](now)) effects.splice(i, 1);
    // El Genio afuera flota: se mece arriba del piso.
    for (const [id] of floating) {
        const genie = genieContainer(engine, id);
        if (!genie) {
            if (!engine.personajes[id]) floating.delete(id);
            continue;
        }
        genie.visible = true;
        genie.pivot.y = FLOAT_PX + Math.sin(now / 260 + id) * 3;
    }
    if (!bottles.size) return;
    for (const view of [...bottles.values()]) {
        if (view.map !== engine.mapNumber || (view.brokenAt === null && now - view.lastSeenAt > STALE_MS)) {
            destroyBottle(engine, view);
            continue;
        }
        const genie = genieContainer(engine, view.id);
        // Adentro de la botella no se lo ve.
        if (genie && view.inside && view.brokenAt === null) {
            genie.visible = false;
            genie.pivot.y = 0;
        }
        if (!view.sprite || view.sprite.destroyed) {
            view.sprite = artSprite("GB-21_botella", 0.5, 0.96);
        }
        const sprite = view.sprite;
        if (view.brokenAt !== null) {
            const t = (now - view.brokenAt) / BROKEN_MS;
            if (t >= 1) {
                destroyBottle(engine, view);
                continue;
            }
            showFrame(sprite, art("GB-21_botella")?.[0][BROKEN] ?? null);
            sprite.rotation = 0;
            const at = groundOf(engine, view.map, view.tile);
            sprite.x = at.x;
            sprite.y = at.y + 4;
            sprite.alpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
            view.shadow.visible = false;
            syncDisplayObjectToEntityFXRow(engine, at.y, sprite);
            continue;
        }
        sprite.visible = !view.carried;
        view.shadow.visible = !view.carried;
        if (view.carried) continue;
        let ground = groundOf(engine, view.map, view.tile);
        let lift = 0;
        if (view.hop) {
            const t = Math.min(1, (now - view.hop.start) / view.hop.ms);
            const a = groundOf(engine, view.map, view.hop.from);
            const b = groundOf(engine, view.map, view.hop.to);
            ground = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
            lift = Math.sin(Math.PI * t) * HOP_HEIGHT;
            if (t >= 1) {
                view.tile = view.hop.to;
                view.hop = null;
            }
        }
        const shake = view.shaking ? Math.sin(now / 22) * 2.5 : 0;
        showFrame(sprite, art("GB-21_botella")?.[0][view.stunned ? TILTED : WHOLE] ?? null);
        sprite.x = ground.x + shake;
        sprite.y = ground.y - lift;
        // Al saltar se estira un poco al subir y se aplasta al caer.
        sprite.rotation = 0;
        const squash = view.hop ? 1 + Math.cos(Math.PI * Math.min(1, (now - view.hop.start) / view.hop.ms)) * -0.06 : 1;
        sprite.scale.set(1 / squash, squash);
        sprite.alpha = 1;
        const shadowScale = 1 - (lift / HOP_HEIGHT) * 0.35;
        view.shadow.x = ground.x;
        view.shadow.y = ground.y - 1;
        view.shadow.scale.set(shadowScale);
        view.shadow.alpha = 0.6 + 0.4 * shadowScale;
        syncDisplayObjectToEntityFXRow(engine, ground.y - 2, view.shadow);
        syncDisplayObjectToEntityFXRow(engine, ground.y, sprite);
    }
}
