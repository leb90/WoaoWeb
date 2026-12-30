import { Assets, type Container, Rectangle, Sprite, Texture } from "pixi.js";
import type { DungeonBossPayload } from "../../../lib/aowProtocol";
import { syncDisplayObjectToEntityFXRow } from "../rendering/rowLayerContainers";
import { DUNGEON_ART_SHEETS, type DungeonArtKey } from "./dungeonArtSheets";
import { handleLavaEffect } from "./dungeonAsh";
import type { Character, Engine } from "./Engine";

// Los dibujos de los jefes y los efectos de las mazmorras que no son ni mapa ni criatura (public/sprites/mazmorras). Lo usan
// los módulos dungeon*.ts:
// - art / artFrame: los cuadros de una hoja, por fila (con cuatro filas: arriba, abajo, derecha, izquierda);
// - playArt: un dibujo que se anima una vez en un lugar y se va (humo, golpes, pedazos);
// - pose: una criatura pasa un rato a otro cuerpo (se ríe, carga, se desarma) y después vuelve al suyo.
// Todo es arte propio (docs/CREDITOS_GRAFICOS.md).

const DIR = "/sprites/mazmorras";
const TILE = 32;
const DEFAULT_FRAME_MS = 90;

const sheets = new Map<DungeonArtKey, Texture[][] | "cargando">();

export function art(key: DungeonArtKey): Texture[][] | null {
    const sheet = sheets.get(key);
    if (sheet) return sheet === "cargando" ? null : sheet;
    sheets.set(key, "cargando");
    const [width, height, columns, rows] = DUNGEON_ART_SHEETS[key];
    Assets.load(`${DIR}/${key}.png`)
        .then((base: Texture) => {
            base.source.scaleMode = "nearest";
            sheets.set(
                key,
                Array.from({ length: rows }, (_, row) =>
                    Array.from({ length: columns }, (_, column) => new Texture({ source: base.source, frame: new Rectangle(column * width, row * height, width, height) })),
                ),
            );
        })
        .catch(() => sheets.delete(key));
    return null;
}

const frameMsOf = (key: DungeonArtKey) => DUNGEON_ART_SHEETS[key][4] || DEFAULT_FRAME_MS;

// El cuadro que toca a los `elapsed` ms, en ronda.
export function artFrame(key: DungeonArtKey, elapsed: number, row = 0): Texture | null {
    const frames = art(key)?.[row];
    return frames ? frames[Math.floor(Math.max(0, elapsed) / frameMsOf(key)) % frames.length] : null;
}

// El cuadro que toca según cuánto va (de 0 a 1), sin repetir.
export function artProgress(key: DungeonArtKey, progress: number, row = 0): Texture | null {
    const frames = art(key)?.[row];
    return frames ? frames[Math.min(frames.length - 1, Math.max(0, Math.floor(progress * frames.length)))] : null;
}

// Un sprite para ir cambiándole el cuadro; mientras la hoja no cargó, no se ve.
export function artSprite(key: DungeonArtKey, anchorX = 0.5, anchorY = 0.5): Sprite {
    const sprite = new Sprite(art(key)?.[0][0] ?? Texture.EMPTY);
    sprite.anchor.set(anchorX, anchorY);
    return sprite;
}

export function showFrame(sprite: Sprite, texture: Texture | null) {
    if (texture && sprite.texture !== texture) sprite.texture = texture;
}

// La fila de una hoja de cuatro direcciones, según hacia dónde va, y cuánto falta girar para que apunte justo ahí.
const ROW_ANGLE = [-Math.PI / 2, Math.PI / 2, 0, Math.PI];
export function rowToward(angle: number): { row: number; rest: number } {
    const x = Math.cos(angle);
    const y = Math.sin(angle);
    const row = Math.abs(x) >= Math.abs(y) ? (x >= 0 ? 2 : 3) : y < 0 ? 0 : 1;
    const rest = Math.atan2(Math.sin(angle - ROW_ANGLE[row]), Math.cos(angle - ROW_ANGLE[row]));
    return { row, rest };
}

// --- Dibujos sueltos ---

type Loose = (now: number) => boolean;
const loose: Loose[] = [];

type PlayOptions = {
    row?: number;
    // Cuánto dura en total (si no, lo que duran sus cuadros).
    ms?: number;
    delay?: number;
    // Qué cuadro queda fijo (para los pedazos, que son un cuadro cada uno).
    frame?: number;
    anchorX?: number;
    anchorY?: number;
    // Hasta qué fila del mapa se dibuja adelante (en píxeles del mundo).
    depth?: number;
    scale?: number;
    flip?: boolean;
    rotation?: number;
    spin?: number;
    alpha?: number;
    fade?: boolean;
    // Píxeles por ms, y cuánto tira para abajo.
    vx?: number;
    vy?: number;
    gravity?: number;
    onFloor?: boolean;
};

export function playArt(engine: Engine, key: DungeonArtKey, at: { x: number; y: number }, options: PlayOptions = {}) {
    const map = engine.mapNumber;
    const start = engine.timestamp() + (options.delay ?? 0);
    const total = options.ms ?? DUNGEON_ART_SHEETS[key][2] * frameMsOf(key);
    const sprite = artSprite(key, options.anchorX, options.anchorY);
    const scale = options.scale ?? 1;
    sprite.scale.set(options.flip ? -scale : scale, scale);
    sprite.visible = false;
    loose.push((now) => {
        const elapsed = now - start;
        if (elapsed >= total || engine.mapNumber !== map || sprite.destroyed) {
            if (!sprite.destroyed) sprite.destroy();
            return false;
        }
        if (elapsed < 0) return true;
        const t = elapsed / total;
        sprite.visible = true;
        showFrame(sprite, options.frame === undefined ? artProgress(key, t, options.row) : (art(key)?.[options.row ?? 0][options.frame] ?? null));
        sprite.x = at.x + (options.vx ?? 0) * elapsed;
        sprite.y = at.y + (options.vy ?? 0) * elapsed + (options.gravity ?? 0) * elapsed * elapsed;
        sprite.rotation = (options.rotation ?? 0) + (options.spin ?? 0) * elapsed;
        sprite.alpha = (options.alpha ?? 1) * (options.fade ? 1 - t * t : 1);
        if (options.onFloor) putOnFloor(engine, sprite);
        else syncDisplayObjectToEntityFXRow(engine, options.depth ?? at.y + TILE / 2, sprite);
        return true;
    });
}

// Los pedazos de algo que se rompe: cada cuadro de la hoja es un pedazo, que salta y cae.
export function scatterArt(engine: Engine, key: DungeonArtKey, at: { x: number; y: number }, count: number, speed = 0.07, depth = at.y + TILE) {
    const kinds = DUNGEON_ART_SHEETS[key][2];
    for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2 + Math.random() * 0.6;
        const force = speed * (0.6 + Math.random() * 0.8);
        playArt(engine, key, at, {
            frame: i % kinds,
            ms: 420 + Math.random() * 220,
            vx: Math.cos(angle) * force,
            vy: Math.sin(angle) * force * 0.6 - 0.11,
            gravity: 0.0004,
            spin: (Math.random() - 0.5) * 0.02,
            fade: true,
            depth,
        });
    }
}

// Lo que va pegado al piso: arriba de las baldosas y debajo de los objetos y los personajes.
export function putOnFloor(engine: Engine, node: Container) {
    const floor = engine.belowLayerContainer ?? engine.mapContainer;
    if (!floor) return;
    if (node.parent !== floor || floor.children[floor.children.length - 1] !== node) floor.addChild(node);
}

// --- Poses ---

type Pose = { body: number; base: number; since: number; until: number };
type PosingCharacter = Character & { creatureAttack?: unknown };
const poses = new Map<number, Pose>();

function changeBody(engine: Engine, entity: Character, body: number, since = engine.timestamp()) {
    entity.idBody = body;
    entity.bodyAnimationStartedAt = since;
    engine.requestCharacterRerender?.(Number(entity.id));
}

// Sin `ms`, la pose queda hasta que venga otra o endPose.
export function pose(engine: Engine, id: number, body: number, ms = Number.POSITIVE_INFINITY) {
    const entity = engine.personajes[id] as PosingCharacter | undefined;
    if (!entity || !engine.bodiesDB?.[String(body)]) return;
    const current = poses.get(id);
    const base = current && entity.idBody === current.body ? current.base : entity.idBody;
    entity.creatureAttack = undefined;
    const now = engine.timestamp();
    poses.set(id, { body, base, since: now, until: now + ms });
    changeBody(engine, entity, body);
}

export function endPose(engine: Engine, id: number) {
    const current = poses.get(id);
    if (!current) return;
    poses.delete(id);
    const entity = engine.personajes[id];
    if (entity && entity.idBody === current.body) changeBody(engine, entity, current.base);
}

export function isPosing(id: number): boolean {
    return poses.has(id);
}

// Los cuerpos de las poses (public/init/bodies.json).
export const POSE = {
    ogroEmpuja: 645,
    ogroSalta: 646,
    ciclopeAturdido: 658,
    ciclopeCarga: 659,
    ciclopeBomba: 662,
    genioFuego: 661,
    saltarinSalta: 693,
    esquivoSalta: 694,
    mocoAparece: 695,
    osarioCarga: 683,
    osarioEscudo: 684,
    osarioHuye: 685,
    osarioHuesos: 696,
    osarioTajo: 697,
    aranaOjo: 687,
    aranaTiembla: 688,
    hechiceroConjura: 699,
    machacadorTambalea: 704,
    machacadorLevanta: 709,
    machacadorTira: 710,
    glotonaInflada: 706,
    glotonaTraga: 711,
    ciclopeRojoAturdido: 724,
    ciclopeRojoCarga: 725,
    ciclopeRojoBomba: 733,
    flautistaHuye: 727,
    flautistaToca: 729,
    aguilaPicada: 734,
    tragonLleno: 738,
    tragonEscupe: 742,
    abisalDuele: 830,
    ojitoSalta: 826,
} as const;

// Los que hacen lo mismo que otro con sus dibujos: el Cíclope rojo (como el de la gruta), el Golem de la Bola de la
// Montaña de Ceniza (como el Machacador) y las Serpientes Gemelas (como la Glotona).
const OWN_POSES: Record<number, Record<string, number>> = {
    723: { ciclopeAturdido: POSE.ciclopeRojoAturdido, ciclopeCarga: POSE.ciclopeRojoCarga, ciclopeBomba: POSE.ciclopeRojoBomba },
    803: { machacadorTambalea: 804, machacadorLevanta: 811, machacadorTira: 812 },
    667: { glotonaTraga: 819, glotonaInflada: 820 },
    668: { glotonaTraga: 817, glotonaInflada: 818 },
};

// La pose de esta criatura, con sus propios dibujos si los tiene.
export function poseOf(engine: Engine, id: number, key: keyof typeof POSE, ms: number) {
    const base = poses.get(id)?.base ?? engine.personajes[id]?.idBody ?? 0;
    pose(engine, id, OWN_POSES[base]?.[key] ?? POSE[key], ms);
}

// Las marcas que flotan sobre algunas criaturas: el orden en que hay que vencerlas o el palo que comparten.
type Mark = { key: DungeonArtKey; until: number; sprite: Sprite | null };
const marks = new Map<number, Mark>();
const MARKS: Record<string, DungeonArtKey> = {
    I: "GB-26_I",
    II: "GB-26_II",
    III: "GB-26_III",
    corazon: "CC-17_marca_corazon",
    diamante: "CC-17_marca_diamante",
    pica: "CC-17_marca_pica",
    trebol: "CC-17_marca_trebol",
};

function updateMarks(engine: Engine, now: number) {
    for (const [id, mark] of marks) {
        const container = engine.remoteEntities.get(id);
        if (!container || now >= mark.until) {
            mark.sprite?.destroy();
            marks.delete(id);
            continue;
        }
        if (!mark.sprite || mark.sprite.destroyed) mark.sprite = artSprite(mark.key);
        const sprite = mark.sprite;
        showFrame(sprite, artFrame(mark.key, 0));
        sprite.x = container.x + TILE / 2;
        sprite.y = container.y - 26 + Math.sin(now / 260) * 2;
        syncDisplayObjectToEntityFXRow(engine, container.y + TILE, sprite);
    }
}

// Lo que se rompe en su baldosa, con sus pedazos.
const SCATTERED: Record<string, DungeonArtKey> = { cristalRoto: "CO-14_pedazos", cristalGolpe: "CO-23_pedazos" };

// El server avisa las poses que dependen de lo que decide la criatura (posePacket, server/src/dungeons.ts).
export function handleDungeonPose(engine: Engine, payload: DungeonBossPayload) {
    const key = payload.estado ?? "";
    if (key === "ojoParte") {
        const map = engine.mapNumber;
        const at = { x: engine.tileToWorldX(payload.x ?? 0, map) + TILE / 2, y: engine.tileToWorldY(payload.y ?? 0, map) + TILE };
        return playArt(engine, "CL-17_parte", at, { anchorY: 0.94, depth: at.y });
    }
    if (key === "lavaBurbuja" || key === "lavaErupcion") return handleLavaEffect(engine, payload);
    if (key.startsWith("marca:")) return void marks.set(payload.id, { key: MARKS[key.slice(6)] ?? "GB-26_I", until: engine.timestamp() + Math.max(1, payload.ms ?? 2_000), sprite: marks.get(payload.id)?.sprite ?? null });
    const scattered = SCATTERED[key];
    if (scattered || key === "aparece" || key === "revive") {
        const map = engine.mapNumber;
        const at = { x: engine.tileToWorldX(payload.x ?? 0, map) + TILE / 2, y: engine.tileToWorldY(payload.y ?? 0, map) + TILE / 2 };
        if (scattered) return scatterArt(engine, scattered, { x: at.x, y: at.y - 4 }, 10);
        return playArt(engine, key === "revive" ? "CL-16_humo" : "CO-33", { x: at.x, y: at.y - 6 }, { depth: at.y + TILE });
    }
    const entity = engine.personajes[payload.id];
    if (!entity) return;
    const base = poses.get(payload.id)?.base ?? entity.idBody;
    const body = OWN_POSES[base]?.[key] || POSE[key as keyof typeof POSE];
    if (body) pose(engine, payload.id, body, Math.max(1, payload.ms ?? 400));
}

// El murciélago que dormía en su estatua: al moverse sale volando y la estatua se desarma.
export function wakeSleepingBody(engine: Engine, entity: Character) {
    const awake = Number((engine.bodiesDB?.[String(entity.idBody)] as { alMover?: number } | undefined)?.alMover ?? 0);
    if (!awake) return;
    const from = { x: entity.pos.x - entity.addtoUserPos.x, y: entity.pos.y - entity.addtoUserPos.y };
    const at = { x: engine.tileToWorldX(from.x, entity.map) + TILE / 2, y: engine.tileToWorldY(from.y, entity.map) + TILE };
    playArt(engine, "FB-15_estatua", at, { frame: 0, anchorY: 0.94, ms: 900, fade: true, depth: at.y });
    scatterArt(engine, "GB-22_piedra", { x: at.x, y: at.y - 20 }, 6, 0.05);
    changeBody(engine, entity, awake);
}

let preloaded = false;

export function updateDungeonArt(engine: Engine, now: number) {
    // Al entrar a la primera mazmorra se cargan todas las hojas (pesan poco), así ninguna llega tarde a su golpe.
    if (engine.inDungeon && !preloaded) {
        preloaded = true;
        for (const key of Object.keys(DUNGEON_ART_SHEETS) as DungeonArtKey[]) art(key);
    }
    for (let i = loose.length - 1; i >= 0; i--) if (!loose[i](now)) loose.splice(i, 1);
    updateMarks(engine, now);
    for (const [id, current] of poses) {
        const entity = engine.personajes[id];
        if (now >= current.until || (!entity && current.until === Number.POSITIVE_INFINITY)) {
            if (entity) endPose(engine, id);
            else poses.delete(id);
        }
        // El server vuelve a mandar a la criatura (al terminar una Carrera, por ejemplo) con su cuerpo de siempre: sigue en su pose.
        else if (entity && entity.idBody === current.base && current.base !== current.body) changeBody(engine, entity, current.body, current.since);
        else if (entity) entity.bodyAnimationStartedAt = current.since;
    }
}
