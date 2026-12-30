// Ropa y cascos a medida de cada raza (las cuentas están en lib/raceFit.ts). Acá se leen los dibujos, se arma cada
// combinación una sola vez y se guarda: la ropa por prenda, raza y dirección; la cara con casco, por cara y casco.
import { CanvasSource, Rectangle, Texture } from "pixi.js";
import type { BodyData, BodiesDB, HelmetData } from "../../../types/game";
import {
    fitClothes,
    paintRider,
    shapeOfNakedBody,
    wearHelmet,
    type FittedClothes,
    type Pixels,
    type RaceFitData,
    type Shape,
} from "../../../lib/raceFit";
import { resolveNakedBodyIdFromHeadId } from "../assets/scenePreload";
import { getMountEquipmentLift } from "./characterLayout";

const RACE_FIT_URL = "/init/ajuste-razas.json?v=1";
const NO_FIT: RaceFitData = { monturas: [], prendas: [], ropa: {}, caras: {} };
const MAX_CACHED = 600;

type Direction = "1" | "2" | "3" | "4";
type Race = { bodyId: number; shape: Shape };

let raceFit: RaceFitData | null = null;
let raceFitRequest: Promise<RaceFitData> | null = null;
let garments = new Set<number>();
let mounts = new Set<number>();

/** Los datos de piel y pelo, pedidos una sola vez. Si fallan, la ropa se dibuja tal cual y se reintenta más tarde. */
export async function loadRaceFit(): Promise<RaceFitData> {
    if (raceFit) return raceFit;
    raceFitRequest ??= fetch(RACE_FIT_URL)
        .then((response) => {
            if (!response.ok) throw new Error(`ajuste-razas.json: ${response.status}`);
            return response.json() as Promise<RaceFitData>;
        })
        .then((data) => {
            raceFit = data;
            garments = new Set(data.prendas);
            mounts = new Set(data.monturas);
            return data;
        })
        .catch((error) => {
            console.warn("No se pudo cargar el ajuste de la ropa por raza:", error);
            window.setTimeout(() => {
                raceFitRequest = null;
            }, 10_000);
            return NO_FIT;
        });
    return raceFitRequest;
}

function raceOfHead(headId: number): Race | null {
    const bodyId = resolveNakedBodyIdFromHeadId(headId);
    const shape = bodyId ? shapeOfNakedBody(bodyId) : null;
    return bodyId && shape ? { bodyId, shape } : null;
}

/** Los píxeles de un recorte, o null si el navegador no deja leer la imagen. */
export function readImagePixels(
    image: CanvasImageSource,
    x: number,
    y: number,
    width: number,
    height: number,
): Pixels | null {
    if (width <= 0 || height <= 0) return null;
    try {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) return null;
        context.imageSmoothingEnabled = false;
        context.drawImage(image, x, y, width, height, 0, 0, width, height);
        return { data: context.getImageData(0, 0, width, height).data, width, height };
    } catch {
        return null;
    }
}

const texturePixels = new WeakMap<Texture, Pixels | null>();

function readTexturePixels(texture: Texture): Pixels | null {
    const known = texturePixels.get(texture);
    if (known !== undefined) return known;
    const image = texture.source?.resource as CanvasImageSource | undefined;
    const { x, y, width, height } = texture.frame;
    const pixels = image ? readImagePixels(image, x, y, width, height) : null;
    texturePixels.set(texture, pixels);
    return pixels;
}

/** Varios dibujos, uno al lado del otro, en un solo lienzo. */
export function drawPixels(frames: Pixels[]): HTMLCanvasElement | null {
    const canvas = document.createElement("canvas");
    canvas.width = frames.reduce((width, frame) => width + frame.width, 0);
    canvas.height = Math.max(...frames.map((frame) => frame.height));
    const context = canvas.getContext("2d");
    if (!context) return null;
    let x = 0;
    for (const frame of frames) {
        const image = context.createImageData(frame.width, frame.height);
        image.data.set(frame.data);
        context.putImageData(image, x, 0);
        x += frame.width;
    }
    return canvas;
}

function toTextures(frames: Pixels[]): Texture[] | null {
    const canvas = drawPixels(frames);
    if (!canvas) return null;
    const source = new CanvasSource({ resource: canvas, scaleMode: "nearest" });
    let x = 0;
    return frames.map((frame) => {
        const texture = new Texture({ source, frame: new Rectangle(x, 0, frame.width, frame.height) });
        x += frame.width;
        return texture;
    });
}

function remember<T>(cache: Map<string, T>, key: string, value: T): T {
    // Sin destroy al vaciar: alguna textura puede seguir en pantalla; las libera el GC de texturas de Pixi.
    if (cache.size >= MAX_CACHED) cache.clear();
    cache.set(key, value);
    return value;
}

/**
 * Los cuadros de una prenda a medida de la raza de esa cara, o de una montura con el jinete de su color; null si no es
 * ninguna de las dos o la cara no es de un personaje.
 */
export async function fitClothesPixels(
    headId: number,
    clothesBodyId: number,
    direction: Direction,
    bodiesDB: BodiesDB,
    readFrames: () => Array<Pixels | null>,
): Promise<FittedClothes | null> {
    const data = await loadRaceFit();
    const mounted = mounts.has(clothesBodyId);
    const race = mounted || garments.has(clothesBodyId) ? raceOfHead(headId) : null;
    const clothes = bodiesDB[String(clothesBodyId)];
    const raceBody = race ? bodiesDB[String(race.bodyId)] : undefined;
    if (!race || !clothes || !raceBody) return null;
    const frames = readFrames();
    if (!frames.length || frames.some((frame) => !frame)) return null;
    const skinRuns = data.ropa[String(clothes[direction])];
    if (mounted) {
        return {
            frames: paintRider(frames as Pixels[], race.shape, skinRuns),
            headOffsetX: Number(clothes.headOffsetX ?? 0),
            headOffsetY: Number(clothes.headOffsetY ?? 0),
        };
    }
    return fitClothes(
        frames as Pixels[],
        Number(direction),
        race.shape,
        skinRuns,
        clothes,
        raceBody,
    );
}

/** La cara con el casco puesto, en una sola imagen; null si esa cara no es de un personaje. */
export async function wearHelmetPixels(
    headId: number,
    headGraphicId: number,
    helmetId: number,
    helmetData: HelmetData,
    direction: Direction,
    readHead: () => Pixels | null,
    readHelmet: () => Pixels | null,
): Promise<Pixels | null> {
    const data = await loadRaceFit();
    const race = raceOfHead(headId);
    if (!race) return null;
    const head = readHead();
    const helmet = readHelmet();
    if (!head || !helmet) return null;
    return wearHelmet(
        head,
        data.caras[String(headGraphicId)],
        helmet,
        helmetId,
        Number(direction),
        race.shape,
        helmetData,
    );
}

export type RaceOutfit = { textures: Texture[]; bodyData: BodyData };
const outfits = new Map<string, RaceOutfit>();
const helmetedHeads = new Map<string, Texture>();

/** La ropa a medida lista para dibujar, con el cuerpo que manda en la ubicación de la cabeza. */
export async function resolveRaceOutfit(
    headId: number,
    clothesBodyId: number,
    direction: string,
    clothesTextures: Texture[],
    bodiesDB: BodiesDB,
): Promise<RaceOutfit | null> {
    const key = `${clothesBodyId}:${direction}>${resolveNakedBodyIdFromHeadId(headId)}`;
    const known = outfits.get(key);
    if (known) return known;
    const fitted = await fitClothesPixels(headId, clothesBodyId, direction as Direction, bodiesDB, () =>
        clothesTextures.map(readTexturePixels),
    );
    const textures = fitted ? toTextures(fitted.frames) : null;
    // Mientras los datos no cargaron no se guarda nada: el próximo dibujo prueba de nuevo.
    if (!fitted || !textures) return null;
    const bodyData = {
        ...bodiesDB[String(clothesBodyId)],
        headOffsetX: fitted.headOffsetX,
        headOffsetY: fitted.headOffsetY,
    };
    return remember(outfits, key, { textures, bodyData });
}

export async function resolveHelmetedHead(
    headId: number,
    headGraphicId: number,
    headTexture: Texture,
    helmetId: number,
    helmetTexture: Texture,
    helmetData: HelmetData,
    direction: string,
): Promise<Texture | null> {
    const key = `${headGraphicId}+${helmetId}:${direction}`;
    const known = helmetedHeads.get(key);
    if (known) return known;
    const pixels = await wearHelmetPixels(
        headId,
        headGraphicId,
        helmetId,
        helmetData,
        direction as Direction,
        () => readTexturePixels(headTexture),
        () => readTexturePixels(helmetTexture),
    );
    const texture = pixels ? toTextures([pixels])?.[0] : undefined;
    if (!texture) return null;
    return raceFit ? remember(helmetedHeads, key, texture) : texture;
}

/** Cuánto bajan el arma y el escudo en las razas bajas, que tienen las manos más cerca del piso. A pie nada más. */
export function getRaceEquipmentDrop(headId: number, bodyHeadOffsetY = 0): number {
    if (getMountEquipmentLift(bodyHeadOffsetY) !== 0) return 0;
    return raceOfHead(headId)?.shape.hands ?? 0;
}

type LayoutHolder = { layoutBody?: { bodyId: number; data: BodyData } };

/** Guarda en el contenedor con qué cuerpo se ubicaron la cabeza y el casco (el de la ropa a medida, si hubo). */
export function setLayoutBodyData(container: object, bodyId: number, data: BodyData) {
    (container as LayoutHolder).layoutBody = { bodyId, data };
}

/** Cuerpo para ubicar la cabeza y animar: el de la ropa a medida, si el último dibujo la usó. */
export function getLayoutBodyData(
    container: object | null | undefined,
    bodyId: number,
    bodiesDB: BodiesDB,
): BodyData | undefined {
    const layout = (container as LayoutHolder | null | undefined)?.layoutBody;
    if (layout && layout.bodyId === bodyId) return layout.data;
    return bodiesDB[bodyId.toString()];
}
