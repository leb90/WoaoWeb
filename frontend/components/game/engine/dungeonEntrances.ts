import { Container, Graphics, type Sprite, Text } from "pixi.js";
import type { DungeonEntrance } from "../../../lib/aowProtocol";
import { getMapRowLayerContainer } from "../rendering/rowLayerContainers";
import { art, artSprite, showFrame } from "./dungeonArt";
import { DUNGEON_ART_SHEETS, type DungeonArtKey } from "./dungeonArtSheets";
import type { Engine } from "./Engine";

// Las entradas de las mazmorras en el mundo (server/src/dungeonEntrances.ts): la fachada de cada una, apagada si para este
// personaje está cerrada y encendida si puede entrar, con su nombre al acercarse. También se ven desde los mapas vecinos.

const TILE = 32;
// De la puerta al borde de abajo del dibujo hay 40 píxeles.
const FOOT = 40;
const NAME_RANGE = 9;
const COLOR = { cerrada: 0xb9b2a6, abierta: 0xffd76a, completada: 0x9fe8a8 };

type View = { sprite: Sprite; door: Graphics; sign: Container; title: Text; note: Text; estado: string };
const views = new WeakMap<Engine, Map<string, View>>();

const sheetOf = (entrance: DungeonEntrance): DungeonArtKey | null => {
    const key = `fachada_${entrance.id === "h_fuente" ? "fuente" : entrance.id}`;
    return key in DUNGEON_ART_SHEETS ? (key as DungeonArtKey) : null;
};

const isShown = (engine: Engine, map: number) => map === engine.mapNumber || Boolean(engine.worldLayout?.placements.has(map) && engine.mapData?.[map]);

// La fachada traba el paso en todo su ancho, menos en la puerta.
export function entranceBlocks(engine: Engine, tile: { map: number; x: number; y: number }): boolean {
    return engine.entradas.some(({ map, x, y, huella }) => map === tile.map && tile.x >= huella.x1 && tile.x <= huella.x2 && tile.y >= huella.y1 && tile.y <= huella.y2 && !(tile.x === x && tile.y === y));
}

function createView(engine: Engine, entrance: DungeonEntrance, key: DungeonArtKey): View | null {
    const overlay = engine.entityFXOverlayContainer;
    if (!overlay) return null;
    const text = (fontSize: number, weight: "bold" | "normal") => {
        const label = new Text({
            text: "",
            style: { fontFamily: "Georgia, serif", fontSize, fontWeight: weight, fill: 0xffffff, align: "center", wordWrap: true, wordWrapWidth: 260, stroke: { color: 0x140c06, width: 4, join: "round" } },
        });
        label.anchor.set(0.5, 1);
        return label;
    };
    const sign = new Container();
    const title = text(17, "bold");
    const note = text(13, "normal");
    title.text = entrance.nombre;
    sign.addChild(title, note);
    sign.eventMode = "none";
    sign.alpha = 0;
    overlay.sortableChildren = true;
    sign.zIndex = 1_000_000;
    overlay.addChild(sign);
    const door = new Graphics();
    door.eventMode = "none";
    const sprite = artSprite(key, 0.5, 1);
    sprite.eventMode = "none";
    return { sprite, door, sign, title, note, estado: "" };
}

function destroyView(view: View) {
    for (const node of [view.sprite, view.door, view.sign]) if (!node.destroyed) node.destroy({ children: true });
}

const noteOf = (entrance: DungeonEntrance) => (entrance.estado === "completada" ? "Completada: podés repetirla" : (entrance.motivo ?? `Desde nivel ${entrance.nivel}. Solo o en grupo de hasta 5`));

export function updateDungeonEntrances(engine: Engine, now: number) {
    const current = views.get(engine) ?? views.set(engine, new Map()).get(engine)!;
    for (const [id, view] of current) {
        const entrance = engine.entradas.find((entry) => entry.id === id);
        if (entrance && isShown(engine, entrance.map) && !view.sprite.destroyed && !view.sign.destroyed) continue;
        destroyView(view);
        current.delete(id);
    }
    const user = engine.user;
    for (const entrance of engine.entradas) {
        const key = sheetOf(entrance);
        if (!key || !isShown(engine, entrance.map)) continue;
        let view = current.get(entrance.id);
        if (!view) {
            const created = createView(engine, entrance, key);
            if (!created) return;
            current.set(entrance.id, (view = created));
        }
        // Entre los que pasan por atrás y el que está parado en la puerta.
        const row = getMapRowLayerContainer(engine, engine.getWorldRow(entrance.y - 1, entrance.map), "object");
        if (!row) return;
        if (view.sprite.parent !== row) row.addChild(view.sprite);
        if (engine.belowLayerContainer && view.door.parent !== engine.belowLayerContainer) engine.belowLayerContainer.addChild(view.door);
        showFrame(view.sprite, art(key)?.[0][entrance.estado === "cerrada" ? 0 : 1] ?? null);
        const x = engine.tileToWorldX(entrance.x, entrance.map) + TILE / 2;
        const y = engine.tileToWorldY(entrance.y, entrance.map);
        view.sprite.x = x;
        view.sprite.y = y + FOOT;

        const tile = user ? { x: user.pos.x + engine.worldOriginX, y: user.pos.y + engine.worldOriginY } : null;
        const at = { x: Math.round(x / TILE + 0.5), y: Math.round(y / TILE) + 1 };
        const [width, height] = DUNGEON_ART_SHEETS[key];
        // Atrás de la fachada el personaje se tiene que ver igual.
        const behind = Boolean(tile && Math.abs(tile.x - at.x) * TILE < width / 2 + TILE && tile.y < at.y - 1 && (at.y - tile.y) * TILE < height);
        view.sprite.alpha += ((behind ? 0.45 : 1) - view.sprite.alpha) * 0.15;

        const near = tile ? Math.max(Math.abs(tile.x - at.x), Math.abs(tile.y - at.y)) <= NAME_RANGE : false;
        view.sign.alpha += ((near ? 1 : 0) - view.sign.alpha) * 0.12;
        view.sign.visible = view.sign.alpha > 0.02;
        const estado = `${entrance.estado}:${entrance.motivo ?? ""}`;
        if (view.estado !== estado) {
            view.estado = estado;
            view.note.text = noteOf(entrance);
            view.title.style.fill = COLOR[entrance.estado];
        }
        view.title.y = -Math.ceil(view.note.height) - 1;
        // Arriba de la fachada; las más altas no entran en la pantalla al llegar a la puerta, y ahí el cartel baja.
        const overlay = view.sign.parent;
        const screenTop = overlay ? -overlay.y / (overlay.scale.y || 1) : Number.NEGATIVE_INFINITY;
        view.sign.x = Math.round(x);
        view.sign.y = Math.round(Math.max(y + FOOT - height + 22, screenTop + 14 + view.note.height + view.title.height));
        view.door.clear();
        if (entrance.estado !== "cerrada") view.door.ellipse(x, y + TILE - 8, 15, 6).stroke({ color: COLOR[entrance.estado], width: 2, alpha: 0.35 + 0.3 * Math.sin(now / 420) });
    }
}
