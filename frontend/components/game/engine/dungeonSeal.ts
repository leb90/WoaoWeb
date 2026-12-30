import { Container, Graphics, Text } from "pixi.js";
import type { DungeonBossPayload } from "../../../lib/aowProtocol";
import { syncDisplayObjectToEntityFXRow } from "../rendering/rowLayerContainers";
import type { Engine } from "./Engine";

// El sello de los jefes en grupo (server/src/dungeonGroup.ts): un anillo que se cierra alrededor del jefe, con una marca por
// cada jugador que le tiene que pegar. Las marcas se encienden con cada golpe y, al romperse, el anillo estalla.

const TILE = 32;
const RADIUS = 46;
const BREAK_MS = 420;
const HIT_MS = 260;

type Seal = { van: number; total: number; since: number; hitAt: number; brokenAt: number; node: Container; ring: Graphics; label: Text };
const seals = new Map<number, Seal>();

export function handleDungeonSeal(engine: Engine, payload: DungeonBossPayload) {
    const now = engine.timestamp();
    const current = seals.get(payload.id);
    if (payload.fin) {
        if (current && !current.brokenAt) current.brokenAt = now;
        return;
    }
    const van = Number(payload.van ?? 0);
    const total = Math.max(1, Number(payload.total ?? 2));
    if (current && !current.node.destroyed && !current.brokenAt) {
        if (van > current.van) current.hitAt = now;
        current.van = van;
        current.total = total;
        return;
    }
    if (current && !current.node.destroyed) current.node.destroy({ children: true });
    const node = new Container();
    node.eventMode = "none";
    const ring = new Graphics();
    const label = new Text({ text: "", style: { fontFamily: "Georgia, serif", fontSize: 14, fontWeight: "bold", fill: 0xffe9a8, stroke: { color: 0x1d0f33, width: 4, join: "round" } } });
    label.anchor.set(0.5, 1);
    label.y = -RADIUS - 6;
    node.addChild(ring, label);
    seals.set(payload.id, { van, total, since: now, hitAt: 0, brokenAt: 0, node, ring, label });
}

export function updateDungeonSeal(engine: Engine, now: number) {
    for (const [id, seal] of seals) {
        const boss = engine.remoteEntities.get(id);
        const broken = seal.brokenAt ? (now - seal.brokenAt) / BREAK_MS : 0;
        if (!boss || seal.node.destroyed || broken >= 1) {
            if (!seal.node.destroyed) seal.node.destroy({ children: true });
            seals.delete(id);
            continue;
        }
        seal.node.x = boss.x + TILE / 2;
        seal.node.y = boss.y - 4;
        syncDisplayObjectToEntityFXRow(engine, boss.y + TILE * 2, seal.node);
        const enter = Math.min(1, (now - seal.since) / 260);
        const hit = seal.hitAt ? Math.max(0, 1 - (now - seal.hitAt) / HIT_MS) : 0;
        const radius = RADIUS * (1.35 - 0.35 * enter) + hit * 4 + broken * 40;
        const { ring } = seal;
        seal.node.alpha = enter * (1 - broken);
        ring.clear();
        ring.circle(0, 0, radius).fill({ color: 0x8e5cff, alpha: 0.13 + hit * 0.2 });
        ring.circle(0, 0, radius).stroke({ color: 0x1d0f33, width: 7, alpha: 0.7 });
        ring.circle(0, 0, radius).stroke({ color: hit ? 0xffffff : 0xffd24a, width: 3 });
        const turn = now / 1_600;
        for (let i = 0; i < 6; i++) {
            const angle = turn + (i / 6) * Math.PI * 2;
            ring.poly([Math.cos(angle) * (radius - 7), Math.sin(angle) * (radius - 7), Math.cos(angle + 0.13) * radius, Math.sin(angle + 0.13) * radius, Math.cos(angle) * (radius + 7), Math.sin(angle) * (radius + 7), Math.cos(angle - 0.13) * radius, Math.sin(angle - 0.13) * radius]).fill({ color: 0xffd24a });
        }
        // Una marca por jugador que falta, abajo del anillo.
        for (let i = 0; i < seal.total; i++) {
            const x = (i - (seal.total - 1) / 2) * 20;
            ring.circle(x, radius + 14, 7).fill({ color: i < seal.van ? 0xffd24a : 0x2a1a44 }).stroke({ color: 0xffe9a8, width: 2 });
        }
        seal.label.text = seal.brokenAt ? "" : `Sello: ${seal.van} de ${seal.total}`;
    }
}
