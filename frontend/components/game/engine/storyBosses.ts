import { Container, Graphics, type Sprite } from "pixi.js";
import { syncDisplayObjectToEntityFXRow } from "../rendering/rowLayerContainers";
import { artFrame, artSprite, playArt, scatterArt, showFrame } from "./dungeonArt";
import type { Character, Engine } from "./Engine";

// Lo que se ve de las peleas de la Historia y de los jefes de mazmorra que usan el mismo motor (server/src/storyArena.ts): las
// zonas que avisan en el piso antes de lastimar, las ondas, los tiros, el viento, los jefes que vuelan o se esconden y el
// mundo dado vuelta. La barra de vida y los carteles los dibuja components/story/StoryBossHud.tsx (evento "woao:jefe").

type Punto = { x: number; y: number };
type Forma = ({ tipo: "circulo"; r: number } & Punto) | { tipo: "rect"; x1: number; y1: number; x2: number; y2: number } | { tipo: "linea"; x1: number; y1: number; x2: number; y2: number; ancho: number };

export type StoryBossPayload = {
    tipo: "historia";
    que: string;
    id?: number;
    ids?: number[];
    ms?: number;
    x?: number;
    y?: number;
    estilo?: string;
    forma?: Forma;
    zona?: number;
    queda?: number;
    msPorBaldosa?: number;
    hasta?: number | Punto;
    desde?: Punto;
    a?: number;
    b?: number;
    activo?: boolean;
    dir?: number;
    espera?: number;
    amplitud?: number;
    efecto?: string;
    cuerpo?: number;
    oculto?: boolean;
    alto?: number;
    rumbo?: number;
    grande?: boolean;
    quedan?: number;
    [key: string]: unknown;
};

const TILE = 32;
const COLOR: Record<string, number> = {
    golpe: 0xff4433,
    agua: 0x3cc3ff,
    tierra: 0xc78a4a,
    arena: 0xe7b84c,
    vidrio: 0xbfe6ff,
    reverso: 0xb14cff,
    piedra: 0xff8b46,
    fuego: 0x9a4dff,
    refugio: 0x5fe08f,
    rodada: 0xffb733,
    viento: 0xf2f6ff,
    luz: 0xfff3c2,
    rebote: 0x9feaff,
    pluma: 0x6f4a8f,
    cura: 0x7dff9a,
    lava: 0xff7a1c,
};
const colorDe = (estilo: string | undefined) => COLOR[estilo ?? "golpe"] ?? COLOR.golpe;

type Efecto = { paso: (now: number) => boolean; nodo?: Container; peligro?: boolean };
const efectos = new Set<Efecto>();
const ocultos = new Map<number, { desde: number; hasta: number; inicio: number; ms: number }>();
type Vuelo = { alto: number; lift: number; sombra: Graphics; arco?: { inicio: number; ms: number; alto: number }; caida?: { inicio: number; ms: number; alto: number } };
const vuelos = new Map<number, Vuelo>();
// La Caldera sin coraza es más chica.
const escalas = new Map<number, number>();
// El cuello de la Cabeza de la Tortuga: va de la pared (su baldosa) a la cabeza.
const cuellos = new Map<number, { x: number; y: number; anillos: Sprite[] }>();
const lazos = new Map<string, { a: number; b: number; estilo: string; nodo: Graphics }>();
let sombra: { id: number; nodo: Graphics } | null = null;
let piso: Container | null = null;
let mapaActual = 0;
let vueltaHasta = 0;

const anunciar = (detail: Record<string, unknown>) => window.dispatchEvent(new CustomEvent("woao:jefe", { detail }));

const centroDe = (engine: Engine, p: Punto) => ({ x: engine.tileToWorldX(p.x) + TILE / 2, y: engine.tileToWorldY(p.y) + TILE / 2 });

function centroDelNpc(engine: Engine, id: number): Punto | null {
    const container = engine.remoteEntities.get(id);
    if (container) return { x: container.x + TILE / 2, y: container.y + TILE / 2 };
    const entity = engine.personajes[id];
    return entity ? centroDe(engine, entity.pos) : null;
}

// La capa de los avisos: arriba del piso y abajo de todo lo que está parado.
function capaDelPiso(engine: Engine): Container | null {
    if (!engine.mapContainer) return null;
    if (!piso || piso.destroyed || piso.parent !== engine.mapContainer) {
        piso = new Container();
        piso.eventMode = "none";
        piso.zIndex = Number.MIN_SAFE_INTEGER + 1;
        engine.mapContainer.sortableChildren = true;
        engine.mapContainer.addChild(piso);
    }
    return piso;
}

function agregar(paso: Efecto["paso"], nodo?: Container, peligro = false) {
    efectos.add({ paso, nodo, peligro });
}

function trazar(g: Graphics, engine: Engine, forma: Forma, escala = 1) {
    if (forma.tipo === "circulo") {
        const c = centroDe(engine, forma);
        return g.circle(c.x, c.y, (forma.r + 0.35) * TILE * escala);
    }
    if (forma.tipo === "rect") {
        const x = engine.tileToWorldX(forma.x1);
        const y = engine.tileToWorldY(forma.y1);
        const w = (forma.x2 - forma.x1 + 1) * TILE;
        const h = (forma.y2 - forma.y1 + 1) * TILE;
        return g.rect(x + (w * (1 - escala)) / 2, y + (h * (1 - escala)) / 2, w * escala, h * escala);
    }
    const a = centroDe(engine, { x: forma.x1, y: forma.y1 });
    const b = centroDe(engine, { x: forma.x2, y: forma.y2 });
    const largo = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const medio = ((forma.ancho / 2 + 0.2) * TILE * escala) / largo;
    const nx = -(b.y - a.y) * medio;
    const ny = (b.x - a.x) * medio;
    return g.poly([a.x + nx, a.y + ny, b.x + nx, b.y + ny, b.x - nx, b.y - ny, a.x - nx, a.y - ny]);
}

// Puntos al azar adentro de una forma (las llamas, las astillas).
function puntosEn(engine: Engine, forma: Forma, cantidad: number): Punto[] {
    const lista: Punto[] = [];
    for (let i = 0; i < cantidad; i++) {
        if (forma.tipo === "circulo") {
            const c = centroDe(engine, forma);
            const angulo = Math.random() * Math.PI * 2;
            const r = Math.sqrt(Math.random()) * (forma.r + 0.2) * TILE;
            lista.push({ x: c.x + Math.cos(angulo) * r, y: c.y + Math.sin(angulo) * r });
        } else if (forma.tipo === "rect") {
            lista.push({ x: engine.tileToWorldX(forma.x1) + Math.random() * (forma.x2 - forma.x1 + 1) * TILE, y: engine.tileToWorldY(forma.y1) + Math.random() * (forma.y2 - forma.y1 + 1) * TILE });
        } else {
            const a = centroDe(engine, { x: forma.x1, y: forma.y1 });
            const b = centroDe(engine, { x: forma.x2, y: forma.y2 });
            const t = Math.random();
            lista.push({ x: a.x + (b.x - a.x) * t + (Math.random() - 0.5) * forma.ancho * TILE, y: a.y + (b.y - a.y) * t + (Math.random() - 0.5) * forma.ancho * TILE });
        }
    }
    return lista;
}

const areaDe = (forma: Forma) => (forma.tipo === "circulo" ? Math.PI * forma.r * forma.r : forma.tipo === "rect" ? (forma.x2 - forma.x1 + 1) * (forma.y2 - forma.y1 + 1) : Math.hypot(forma.x2 - forma.x1, forma.y2 - forma.y1) * forma.ancho);

// --- Avisos en el piso ---

function aviso(engine: Engine, payload: StoryBossPayload) {
    const forma = payload.forma;
    const capa = capaDelPiso(engine);
    if (!forma || !capa) return;
    const inicio = engine.timestamp();
    const ms = Math.max(1, payload.ms ?? 800);
    const queda = payload.queda ?? 0;
    const estilo = payload.estilo ?? "golpe";
    const color = colorDe(estilo);
    const refugio = estilo === "refugio";
    const g = new Graphics();
    capa.addChild(g);
    let cayo = false;
    agregar(
        (now) => {
            const t = (now - inicio) / ms;
            const despues = now - inicio - ms;
            if (despues > queda + 220) return false;
            g.clear();
            if (refugio) {
                const pulso = 0.5 + 0.5 * Math.sin(now / 160);
                trazar(g, engine, forma).fill({ color, alpha: 0.14 + pulso * 0.1 });
                trazar(g, engine, forma).stroke({ color, width: 2, alpha: 0.6 + pulso * 0.35 });
                return true;
            }
            if (t < 1) {
                // El borde marca hasta dónde llega; el relleno crece y, cuando lo llena, cae.
                trazar(g, engine, forma).fill({ color, alpha: 0.13 });
                trazar(g, engine, forma, Math.max(0.02, t)).fill({ color, alpha: 0.2 + t * 0.16 });
                trazar(g, engine, forma).stroke({ color, width: 2, alpha: 0.55 + 0.4 * t });
                return true;
            }
            if (!cayo) {
                cayo = true;
                caida(engine, forma, estilo, queda);
            }
            trazar(g, engine, forma).fill({ color: queda ? color : 0xffffff, alpha: queda ? 0.24 * (1 - Math.max(0, despues - queda) / 220) : 0.45 * (1 - despues / 220) });
            return true;
        },
        g,
        true,
    );
}

// Lo que se ve cuando la zona cae: fuego que queda, piedras, astillas o arena que saltan.
function caida(engine: Engine, forma: Forma, estilo: string, queda: number) {
    if (estilo === "rodada") return;
    const area = areaDe(forma);
    if (estilo === "fuego") return llamas(engine, forma, Math.min(90, Math.max(8, Math.round(area * 0.9))), queda || 420);
    if (estilo === "lava") return llamas(engine, forma, Math.min(40, Math.max(5, Math.round(area))), queda || 420, 0xe04a08, 0xffd070);
    const color = colorDe(estilo);
    for (const p of puntosEn(engine, forma, Math.min(26, Math.max(6, Math.round(area * 1.1))))) chispa(engine, p, color, estilo);
}

function llamas(engine: Engine, forma: Forma, cantidad: number, ms: number, afuera = 0x6a1fd0, adentro = 0xe9a6ff) {
    const inicio = engine.timestamp();
    // Una hoja por fila, para que las llamas queden atrás o adelante de los personajes como corresponde.
    const filas = new Map<number, Array<Punto & { fase: number; alto: number }>>();
    for (const p of puntosEn(engine, forma, cantidad)) {
        const fila = Math.floor(p.y / TILE);
        filas.set(fila, [...(filas.get(fila) ?? []), { ...p, fase: Math.random() * 6, alto: 16 + Math.random() * 18 }]);
    }
    for (const [fila, lista] of filas) {
        const g = new Graphics();
        g.blendMode = "add";
        agregar(
            (now) => {
                const t = (now - inicio) / ms;
                if (t >= 1) return false;
                const fuerza = Math.min(1, t * 8) * Math.min(1, (1 - t) * 5);
                g.clear();
                for (const p of lista) {
                    const alto = p.alto * fuerza * (0.75 + 0.25 * Math.sin(now / 60 + p.fase));
                    const mece = Math.sin(now / 90 + p.fase) * 3;
                    g.moveTo(p.x - 7, p.y).quadraticCurveTo(p.x - 6, p.y - alto * 0.6, p.x + mece, p.y - alto).quadraticCurveTo(p.x + 6, p.y - alto * 0.6, p.x + 7, p.y).closePath().fill({ color: afuera, alpha: 0.55 });
                    g.moveTo(p.x - 4, p.y).quadraticCurveTo(p.x - 3, p.y - alto * 0.4, p.x + mece * 0.6, p.y - alto * 0.65).quadraticCurveTo(p.x + 3, p.y - alto * 0.4, p.x + 4, p.y).closePath().fill({ color: adentro, alpha: 0.7 });
                }
                syncDisplayObjectToEntityFXRow(engine, (fila + 1) * TILE - 1, g);
                return true;
            },
            g,
            true,
        );
    }
}

function chispa(engine: Engine, p: Punto, color: number, estilo: string, fuerza = 1) {
    const inicio = engine.timestamp() + Math.random() * 90;
    const g = new Graphics();
    const talla = (estilo === "piedra" || estilo === "tierra" ? 2.5 : 1.6) + Math.random() * 2.4;
    if (estilo === "vidrio") g.poly([0, -talla * 2, talla, 0, 0, talla * 1.4, -talla * 0.8, 0]).fill({ color, alpha: 0.95 });
    else if (estilo === "piedra") g.poly([-talla, -talla, talla * 0.8, -talla * 1.2, talla * 1.2, talla * 0.6, -talla * 0.6, talla]).fill({ color: Math.random() < 0.5 ? 0x8a7768 : 0x5b4d45 });
    else g.circle(0, 0, talla).fill({ color, alpha: 0.9 });
    const vx = (Math.random() - 0.5) * 70 * fuerza;
    const vy = (60 + Math.random() * 90) * fuerza;
    const vida = 380 + Math.random() * 260;
    agregar((now) => {
        const t = (now - inicio) / vida;
        if (t >= 1) return false;
        const s = Math.max(0, now - inicio) / 1000;
        g.position.set(p.x + vx * s, p.y - Math.max(0, vy * s - 260 * s * s));
        g.rotation = s * 9;
        g.alpha = 1 - Math.max(0, t) ** 2;
        syncDisplayObjectToEntityFXRow(engine, p.y + TILE, g);
        return true;
    }, g);
}

function brillo(engine: Engine, payload: StoryBossPayload) {
    if (payload.x === undefined || payload.y === undefined) return;
    const c = centroDe(engine, { x: payload.x, y: payload.y });
    const estilo = payload.estilo ?? "luz";
    const grande = Boolean(payload.grande);
    for (let i = 0; i < (grande ? 26 : 7); i++) chispa(engine, { x: c.x + (Math.random() - 0.5) * (grande ? 60 : 20), y: c.y + (Math.random() - 0.5) * 14 }, colorDe(estilo), estilo, grande ? 1.8 : 1);
    if (!grande) return;
    const g = new Graphics();
    g.blendMode = "add";
    const inicio = engine.timestamp();
    agregar((now) => {
        const t = (now - inicio) / 1_500;
        if (t >= 1) return false;
        g.clear();
        for (let i = 0; i < 3; i++) g.ellipse(c.x, c.y + 6, (30 + i * 22) * (0.4 + t), (14 + i * 9) * (0.4 + t)).stroke({ color: colorDe(estilo), width: 4 - i, alpha: (1 - t) * 0.8 });
        g.rect(c.x - 12 * (1 - t), c.y - 170, 24 * (1 - t), 176).fill({ color: colorDe(estilo), alpha: 0.35 * (1 - t) });
        syncDisplayObjectToEntityFXRow(engine, c.y + TILE, g);
        return true;
    }, g);
}

// --- Ondas y tiros ---

function onda(engine: Engine, payload: StoryBossPayload) {
    const capa = capaDelPiso(engine);
    if (!capa || payload.x === undefined || payload.y === undefined) return;
    const c = centroDe(engine, { x: payload.x, y: payload.y });
    const inicio = engine.timestamp();
    const cada = Math.max(1, payload.msPorBaldosa ?? 100);
    const hasta = Number(payload.hasta ?? 12);
    const color = colorDe(payload.estilo);
    const g = new Graphics();
    capa.addChild(g);
    agregar(
        (now) => {
            const radio = (now - inicio) / cada;
            if (radio > hasta) return false;
            const alpha = Math.min(1, (hasta - radio) / 3);
            g.clear();
            g.circle(c.x, c.y, radio * TILE).stroke({ color, width: 18, alpha: 0.35 * alpha });
            g.circle(c.x, c.y, radio * TILE).stroke({ color: 0xfff0dc, width: 4, alpha: 0.9 * alpha });
            return true;
        },
        g,
        true,
    );
}

function tiro(engine: Engine, payload: StoryBossPayload) {
    const hasta = payload.hasta as Punto | undefined;
    if (!payload.desde || !hasta) return;
    const de = centroDe(engine, payload.desde);
    const a = centroDe(engine, hasta);
    const ms = Math.max(1, payload.ms ?? 400);
    const inicio = engine.timestamp();
    const color = colorDe(payload.estilo);
    // Las gotas de lava tienen su dibujo.
    if (payload.estilo === "lava") {
        const gota = artSprite("RT-23_bola");
        let brasa = inicio;
        agregar(
            (now) => {
                const t = (now - inicio) / ms;
                if (t >= 1) return false;
                showFrame(gota, artFrame("RT-23_bola", now - inicio));
                gota.position.set(de.x + (a.x - de.x) * t, de.y + (a.y - de.y) * t - 10);
                if (now > brasa) {
                    brasa = now + 60;
                    chispa(engine, { x: gota.x, y: gota.y + 4 }, color, "luz", 0.3);
                }
                syncDisplayObjectToEntityFXRow(engine, gota.y + TILE + 10, gota);
                return true;
            },
            gota,
            true,
        );
        return;
    }
    // Las piedras que se sueltan del techo de la guarida del Abisal y los peces que la cruzan.
    if (payload.estilo === "roca" || payload.estilo === "pez") {
        const roca = payload.estilo === "roca";
        const hoja = roca ? "GA-15_roca" : "GA-15_pececito";
        const fila = roca || a.x > de.x ? 0 : 1;
        const cosa = artSprite(hoja);
        const fase = Math.random() * 6;
        let burbuja = inicio;
        agregar(
            (now) => {
                const t = (now - inicio) / ms;
                if (t >= 1) return false;
                const mece = Math.sin(now / 170 + fase) * 4;
                showFrame(cosa, artFrame(hoja, now - inicio, fila));
                cosa.position.set(de.x + (a.x - de.x) * t + (roca ? mece : 0), de.y + (a.y - de.y) * t + (roca ? 0 : mece));
                if (roca && now > burbuja) {
                    burbuja = now + 220;
                    playArt(engine, "GA-16_burbujas", { x: cosa.x, y: cosa.y - 14 }, { vy: -0.02, alpha: 0.7, depth: cosa.y + TILE });
                }
                syncDisplayObjectToEntityFXRow(engine, cosa.y + TILE, cosa);
                return true;
            },
            cosa,
            true,
        );
        return;
    }
    const g = new Graphics();
    if (payload.estilo === "pluma") {
        g.poly([-12, 0, 4, -4, 12, 0, 4, 4]).fill({ color: 0x3b2450 }).poly([-8, 0, 4, -2, 10, 0]).fill({ color: 0xb48ad8 });
        g.rotation = Math.atan2(a.y - de.y, a.x - de.x);
    } else {
        g.blendMode = "add";
        g.circle(0, 0, 15).fill({ color, alpha: 0.28 }).circle(0, 0, 9).fill({ color, alpha: 0.6 }).circle(0, 0, 4.5).fill({ color: 0xffffff, alpha: 0.95 });
    }
    let estela = inicio;
    agregar(
        (now) => {
            const t = (now - inicio) / ms;
            if (t >= 1) return false;
            g.position.set(de.x + (a.x - de.x) * t, de.y + (a.y - de.y) * t - 12);
            if (payload.estilo !== "pluma") g.scale.set(1 + 0.12 * Math.sin(now / 45));
            if (now > estela && payload.estilo !== "pluma") {
                estela = now + 45;
                chispa(engine, { x: g.x, y: g.y }, color, "luz", 0.25);
            }
            syncDisplayObjectToEntityFXRow(engine, g.y + TILE + 12, g);
            return true;
        },
        g,
        true,
    );
}

function carga(engine: Engine, payload: StoryBossPayload) {
    const id = Number(payload.id);
    const ms = Math.max(1, payload.ms ?? 500);
    const inicio = engine.timestamp();
    const color = colorDe(payload.estilo);
    const g = new Graphics();
    g.blendMode = "add";
    agregar((now) => {
        const t = (now - inicio) / ms;
        const c = centroDelNpc(engine, id);
        if (t >= 1 || !c) return false;
        const lift = vuelos.get(id)?.lift ?? 0;
        g.clear();
        g.circle(c.x, c.y - 26 - lift, 4 + t * 11).fill({ color, alpha: 0.3 + t * 0.4 }).circle(c.x, c.y - 26 - lift, 2 + t * 5).fill({ color: 0xffffff, alpha: 0.9 });
        g.circle(c.x, c.y - 26 - lift, 34 * (1 - t) + 6).stroke({ color, width: 2, alpha: t });
        syncDisplayObjectToEntityFXRow(engine, c.y + TILE * 2, g);
        return true;
    }, g);
}

// --- Estados de las criaturas ---

// Estrellitas girando: es el momento de pegarle.
export function dizzy(engine: Engine, id: number, ms: number) {
    mareo(engine, id, ms);
}

function mareo(engine: Engine, id: number, ms: number) {
    const inicio = engine.timestamp();
    const g = new Graphics();
    agregar((now) => {
        const c = centroDelNpc(engine, id);
        if (now - inicio >= ms || !c) return false;
        const alto = Math.min(120, Math.max(46, (engine.remoteEntities.get(id)?.getLocalBounds?.().height ?? 60) - 4));
        g.clear();
        for (let i = 0; i < 4; i++) {
            const angulo = now / 260 + (i * Math.PI) / 2;
            g.star(c.x + Math.cos(angulo) * 18, c.y + TILE / 2 - alto + Math.sin(angulo) * 6, 5, 4.5, 2).fill({ color: 0xffe36b, alpha: Math.sin(angulo) > 0 ? 1 : 0.55 });
        }
        syncDisplayObjectToEntityFXRow(engine, c.y + TILE * 2, g);
        return true;
    }, g);
}

function cambiarCuerpo(engine: Engine, id: number, cuerpo: number) {
    const entity = engine.personajes[id] as (Character & { creatureAttack?: unknown }) | undefined;
    if (!entity || !cuerpo) return;
    entity.creatureAttack = undefined;
    entity.idBody = cuerpo;
    entity.bodyAnimationStartedAt = engine.timestamp();
    engine.requestCharacterRerender?.(id);
}

function muere(engine: Engine, ids: number[], ms: number) {
    const inicio = engine.timestamp();
    let proxima = 0;
    agregar((now) => {
        const t = (now - inicio) / ms;
        if (t >= 1) return false;
        for (const id of ids) {
            const container = engine.remoteEntities.get(id);
            if (!container) continue;
            container.alpha = 1 - t * t;
            container.tint = 0xffffff;
            container.x += (Math.random() - 0.5) * 3 * (1 - t);
        }
        if (now > proxima) {
            proxima = now + 70;
            for (const id of ids) {
                const c = centroDelNpc(engine, id);
                if (c) chispa(engine, { x: c.x + (Math.random() - 0.5) * 60, y: c.y - Math.random() * 50 }, 0xffffff, "luz", 1.2);
            }
        }
        return true;
    });
}

function viento(engine: Engine, payload: StoryBossPayload) {
    const inicio = engine.timestamp();
    const ms = Math.max(1, payload.ms ?? 4_000);
    const espera = payload.espera ?? 0;
    const dir = payload.dir ?? 1;
    const arena = payload.estilo === "arena";
    const color = arena ? 0xd9b064 : 0xffffff;
    // Un velo de arena que cubre todo cuando la tormenta está encima.
    if (arena) {
        const velo = new Graphics();
        velo.eventMode = "none";
        agregar((now) => {
            const t = now - inicio;
            const overlay = engine.entityFXOverlayContainer;
            const me = engine.playerContainer;
            if (t >= ms || !overlay || !me) return false;
            const fuerza = t < espera ? (t / espera) * 0.16 : Math.min(0.42, 0.16 + (t - espera) / 900) * Math.min(1, (ms - t) / 500);
            velo.clear();
            velo.rect(me.x - 1_200, me.y - 900, 2_400, 1_800).fill({ color: 0xc89443, alpha: fuerza });
            if (velo.parent !== overlay) overlay.addChild(velo);
            return true;
        }, velo);
    }
    let proxima = inicio;
    agregar((now) => {
        const t = now - inicio;
        if (t >= ms) return false;
        const fuerte = t >= espera;
        if (now < proxima) return true;
        proxima = now + (fuerte ? 26 : 90);
        const me = engine.playerContainer;
        if (!me) return true;
        const de = { x: me.x - dir * (380 + Math.random() * 120), y: me.y + (Math.random() - 0.5) * 760 };
        const g = new Graphics();
        const largo = 26 + Math.random() * 46;
        g.moveTo(0, 0).lineTo(largo * dir, 0).stroke({ color, width: arena ? 2.5 : 1.5, alpha: 0.6 });
        const nacio = now;
        const velocidad = fuerte ? 1.15 : 0.55;
        agregar((ahora) => {
            const k = (ahora - nacio) / (820 / velocidad);
            if (k >= 1) return false;
            g.position.set(de.x + dir * 900 * k, de.y + Math.sin(k * 7) * 6);
            g.alpha = Math.sin(Math.PI * k);
            const overlay = engine.entityFXOverlayContainer;
            if (overlay && g.parent !== overlay) overlay.addChild(g);
            return true;
        }, g);
        return true;
    });
}

// --- La pantalla ---

function darVuelta(engine: Engine, ms: number) {
    const canvas = engine.app?.canvas as HTMLCanvasElement | undefined;
    if (!canvas) return;
    const quieto = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    canvas.style.transition = quieto ? "none" : "transform 600ms cubic-bezier(0.77, 0, 0.175, 1)";
    canvas.style.transform = ms > 0 ? "scaleY(-1)" : "";
    vueltaHasta = ms > 0 ? engine.timestamp() + ms : 0;
}

function limpiar() {
    for (const efecto of efectos) {
        if (!efecto.peligro) continue;
        efecto.nodo?.destroy();
        efectos.delete(efecto);
    }
}

function olvidar(engine: Engine) {
    for (const efecto of efectos) efecto.nodo?.destroy();
    efectos.clear();
    for (const vuelo of vuelos.values()) vuelo.sombra.destroy();
    vuelos.clear();
    for (const lazo of lazos.values()) lazo.nodo.destroy();
    lazos.clear();
    for (const id of cuellos.keys()) sacarCuello(id);
    escalas.clear();
    ocultos.clear();
    sombra?.nodo.destroy();
    sombra = null;
    darVuelta(engine, 0);
    anunciar({ que: "jefe", fin: true });
}

// --- La Montaña de Ceniza ---

function sacarCuello(id: number) {
    for (const anillo of cuellos.get(id)?.anillos ?? []) anillo.destroy();
    cuellos.delete(id);
}

const PASO_DEL_CUELLO = 13;
function dibujarCuello(engine: Engine, id: number, cuello: { x: number; y: number; anillos: Sprite[] }) {
    const cabeza = engine.remoteEntities.get(id);
    if (!cabeza) return;
    const pared = engine.tileToWorldY(cuello.y) - 14;
    const largo = Math.max(0, cabeza.y - pared);
    const cuantos = Math.floor(largo / PASO_DEL_CUELLO);
    while (cuello.anillos.length > cuantos) cuello.anillos.pop()?.destroy();
    while (cuello.anillos.length < cuantos) cuello.anillos.push(artSprite("RT-20_cuello"));
    cuello.anillos.forEach((anillo, i) => {
        if (anillo.destroyed) anillo = cuello.anillos[i] = artSprite("RT-20_cuello");
        showFrame(anillo, artFrame("RT-20_cuello", 0));
        anillo.position.set(cabeza.x + TILE / 2, pared + i * PASO_DEL_CUELLO);
        syncDisplayObjectToEntityFXRow(engine, Math.min(anillo.y + TILE / 2, cabeza.y - 1), anillo);
    });
}

function salpicon(engine: Engine, payload: StoryBossPayload) {
    if (payload.x === undefined || payload.y === undefined) return;
    const c = centroDe(engine, { x: payload.x, y: payload.y });
    playArt(engine, "RT-23_salpicon", { x: c.x, y: c.y + 12 }, { anchorY: 0.85, scale: 1.3, depth: c.y + TILE });
    for (let i = 0; i < 8; i++) chispa(engine, { x: c.x + (Math.random() - 0.5) * 36, y: c.y }, COLOR.lava, "luz", 1);
}

// Solo en desarrollo: las pruebas automáticas escuchan los avisos para esquivarlos.
type Escucha = { __woaoJefe?: (payload: StoryBossPayload) => void };

export function handleStoryBoss(engine: Engine, payload: StoryBossPayload) {
    if (process.env.NODE_ENV !== "production") (window as unknown as Escucha).__woaoJefe?.(payload);
    const id = Number(payload.id ?? 0);
    switch (payload.que) {
        case "aviso":
            return aviso(engine, payload);
        case "onda":
            return onda(engine, payload);
        case "tiro":
            return tiro(engine, payload);
        case "limpia":
            return limpiar();
        case "brillo":
            return brillo(engine, payload);
        case "carga":
            return carga(engine, payload);
        case "viento":
            return viento(engine, payload);
        case "mareo":
            for (const entry of payload.ids ?? []) mareo(engine, entry, payload.ms ?? 2_000);
            return;
        case "muere":
            sombra?.nodo.destroy();
            sombra = null;
            return muere(engine, payload.ids ?? [], Math.max(1, payload.ms ?? 1_500));
        case "cuerpo":
            return cambiarCuerpo(engine, id, Number(payload.cuerpo ?? 0));
        case "mira": {
            const entity = engine.personajes[id];
            if (!entity || !payload.rumbo || entity.heading === payload.rumbo) return;
            entity.heading = payload.rumbo;
            engine.requestCharacterRerender?.(id);
            return;
        }
        case "oculto": {
            const actual = ocultos.get(id)?.hasta ?? 1;
            ocultos.set(id, { desde: actual, hasta: payload.oculto ? 0 : 1, inicio: engine.timestamp(), ms: Math.max(1, payload.ms ?? 200) });
            return;
        }
        case "vuela": {
            const vuelo = vuelos.get(id) ?? { alto: 0, lift: 0, sombra: new Graphics() };
            vuelo.alto = Number(payload.alto ?? 0);
            // Ya estaba arriba cuando lo vimos.
            if (payload.ya && !vuelos.has(id)) vuelo.lift = vuelo.alto;
            vuelos.set(id, vuelo);
            return;
        }
        // Un salto: sube y baja justo en ese tiempo.
        case "arco": {
            const vuelo: Vuelo = vuelos.get(id) ?? { alto: 0, lift: 0, sombra: new Graphics() };
            vuelo.alto = 0;
            vuelo.arco = { inicio: engine.timestamp(), ms: Math.max(1, payload.ms ?? 600), alto: Number(payload.alto ?? 30) };
            vuelos.set(id, vuelo);
            return;
        }
        // Se viene abajo desde donde estaba, cada vez más rápido.
        case "cae": {
            const vuelo: Vuelo = vuelos.get(id) ?? { alto: 0, lift: 0, sombra: new Graphics() };
            vuelo.alto = 0;
            vuelo.arco = undefined;
            vuelo.caida = { inicio: engine.timestamp(), ms: Math.max(1, payload.ms ?? 400), alto: Number(payload.alto ?? vuelo.lift) };
            vuelos.set(id, vuelo);
            return;
        }
        case "burbujas": {
            const c = centroDe(engine, { x: Number(payload.x), y: Number(payload.y) });
            for (let i = 0; i < 7; i++) playArt(engine, "GA-16_burbujas", { x: c.x + (Math.random() - 0.4) * 46, y: c.y + (Math.random() - 0.5) * 30 }, { delay: i * 110, ms: 1_100, vy: -0.055, fade: true, depth: c.y + TILE * 4 });
            return;
        }
        case "escala":
            escalas.set(id, Number(payload.escala ?? 1));
            return;
        case "cuello":
            sacarCuello(id);
            if (!payload.fin) cuellos.set(id, { x: Number(payload.x), y: Number(payload.y), anillos: [] });
            return;
        case "salpicon":
            return salpicon(engine, payload);
        case "pedazos":
            if (payload.x !== undefined && payload.y !== undefined) {
                const c = centroDe(engine, { x: payload.x, y: payload.y });
                scatterArt(engine, "RT-09_pedazos", { x: c.x, y: c.y - 24 }, 22, 0.16, c.y + TILE * 2);
            }
            return;
        case "lazo": {
            const clave = `${payload.a}:${payload.b}`;
            lazos.get(clave)?.nodo.destroy();
            lazos.delete(clave);
            if (payload.activo) lazos.set(clave, { a: Number(payload.a), b: Number(payload.b), estilo: payload.estilo ?? "cura", nodo: new Graphics() });
            return;
        }
        case "sombra":
            sombra?.nodo.destroy();
            sombra = { id, nodo: new Graphics() };
            return;
        case "placa": {
            const c = centroDelNpc(engine, id);
            if (c) for (let i = 0; i < 18; i++) chispa(engine, { x: c.x + (Math.random() - 0.5) * 70, y: c.y - 20 - Math.random() * 50 }, COLOR.piedra, "piedra", 1.5);
            return;
        }
        case "temblor":
            engine.cameraShake = { until: engine.timestamp() + (payload.ms ?? 400), amplitude: payload.amplitud ?? 5 };
            return;
        case "pantalla":
            if (payload.efecto === "vuelta") return darVuelta(engine, payload.ms ?? 5_000);
            if (payload.efecto === "normal") return darVuelta(engine, 0);
            return anunciar({ que: "pantalla", efecto: payload.efecto, ms: payload.ms ?? 0 });
        case "jefe":
            if (payload.fin) {
                sombra?.nodo.destroy();
                sombra = null;
            }
            return anunciar(payload);
        case "cartel":
            return anunciar(payload);
    }
}

export function updateStoryBosses(engine: Engine, now: number) {
    if (engine.mapNumber !== mapaActual) {
        if (mapaActual) olvidar(engine);
        mapaActual = engine.mapNumber;
    }
    if (vueltaHasta && now > vueltaHasta) darVuelta(engine, 0);
    for (const efecto of efectos) {
        if (efecto.nodo?.destroyed) efectos.delete(efecto);
        else if (!efecto.paso(now)) {
            efecto.nodo?.destroy();
            efectos.delete(efecto);
        }
    }
    for (const [id, oculto] of ocultos) {
        const container = engine.remoteEntities.get(id);
        const t = Math.min(1, (now - oculto.inicio) / oculto.ms);
        if (container) {
            container.alpha = oculto.desde + (oculto.hasta - oculto.desde) * t;
            container.visible = container.alpha > 0.02;
        }
        if (!engine.personajes[id] || (t >= 1 && oculto.hasta === 1)) ocultos.delete(id);
    }
    for (const [id, vuelo] of vuelos) {
        const container = engine.remoteEntities.get(id);
        if (!container) {
            if (!engine.personajes[id]) {
                vuelo.sombra.destroy();
                vuelos.delete(id);
            }
            continue;
        }
        if (vuelo.caida) {
            const t = Math.min(1, (now - vuelo.caida.inicio) / vuelo.caida.ms);
            vuelo.lift = vuelo.caida.alto * (1 - t * t);
            if (t >= 1) vuelo.caida = undefined;
        } else if (vuelo.arco) {
            const t = (now - vuelo.arco.inicio) / vuelo.arco.ms;
            vuelo.lift = t >= 1 ? 0 : Math.sin(Math.PI * t) * vuelo.arco.alto;
            if (t >= 1) vuelo.arco = undefined;
        } else vuelo.lift += (vuelo.alto - vuelo.lift) * 0.12;
        container.pivot.y = vuelo.lift + (vuelo.alto ? Math.sin(now / 190) * Math.min(4, vuelo.alto / 6) : 0);
        const capa = capaDelPiso(engine);
        if (capa && vuelo.sombra.parent !== capa) capa.addChild(vuelo.sombra);
        const ancho = Math.min(64, Math.max(14, container.width / 3));
        const k = 1 - Math.min(0.45, vuelo.lift / 110);
        vuelo.sombra.clear();
        if (container.visible && vuelo.lift > 1) vuelo.sombra.ellipse(container.x + TILE / 2, container.y + TILE - 6, ancho * k, ancho * 0.36 * k).fill({ color: 0x000000, alpha: 0.38 * container.alpha });
    }
    for (const [id, escala] of escalas) {
        const container = engine.remoteEntities.get(id);
        if (!container) {
            if (!engine.personajes[id]) escalas.delete(id);
            continue;
        }
        // Se achica sobre sus pies.
        container.scale.set(escala);
        const lift = vuelos.get(id)?.lift ?? 0;
        container.pivot.set((TILE / 2) * (1 - 1 / escala), TILE * (1 - 1 / escala) + lift / escala);
        if (escala === 1) escalas.delete(id);
    }
    for (const [id, cuello] of cuellos) {
        if (engine.personajes[id]) dibujarCuello(engine, id, cuello);
        else sacarCuello(id);
    }
    for (const lazo of lazos.values()) {
        const a = centroDelNpc(engine, lazo.a);
        const b = centroDelNpc(engine, lazo.b);
        lazo.nodo.clear();
        if (!a || !b) continue;
        const color = colorDe(lazo.estilo);
        for (const [ancho, alpha] of [[9, 0.18], [3, 0.8]]) {
            lazo.nodo.moveTo(a.x, a.y - 18);
            for (let i = 1; i <= 24; i++) {
                const t = i / 24;
                lazo.nodo.lineTo(a.x + (b.x - a.x) * t, a.y - 18 + (b.y - a.y) * t + Math.sin(t * Math.PI) * 16 + Math.sin(t * 22 + now / 70) * 3);
            }
            lazo.nodo.stroke({ color, width: ancho, alpha });
        }
        const paso = (now / 700) % 1;
        for (const t of [paso, 1 - paso]) lazo.nodo.circle(a.x + (b.x - a.x) * t, a.y - 18 + (b.y - a.y) * t + Math.sin(t * Math.PI) * 16, 5).fill({ color: 0xffffff, alpha: 0.85 });
        syncDisplayObjectToEntityFXRow(engine, Math.max(a.y, b.y) + TILE, lazo.nodo);
    }
    if (sombra) {
        const c = centroDelNpc(engine, sombra.id);
        const capa = capaDelPiso(engine);
        sombra.nodo.clear();
        if (c && capa) {
            if (sombra.nodo.parent !== capa) capa.addChild(sombra.nodo);
            // Larga y hacia un costado, como si la luz viniera de atrás: tiene que verse al lado del vestido.
            sombra.nodo.alpha = 0.5;
            sombra.nodo.ellipse(c.x + 2, c.y + 10, 20, 8).fill({ color: 0x000000 });
            sombra.nodo.poly([c.x - 14, c.y + 13, c.x + 18, c.y + 3, c.x + 50, c.y + 24, c.x + 40, c.y + 32]).fill({ color: 0x000000 });
            sombra.nodo.ellipse(c.x + 56, c.y + 34, 10, 7).fill({ color: 0x000000 });
        }
    }
}
