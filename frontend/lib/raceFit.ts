// Ropa y cascos a medida de cada raza. Las prendas están dibujadas para el cuerpo humano, con sus manos y todo:
//   piel   = la que se ve dentro de la ropa (manos, brazos, cuello) se pinta con la piel de la raza. Qué píxeles son
//            piel sale de public/init/ajuste-razas.json, revisado ropa por ropa.
//   talle  = para las razas anchas o bajas se repiten o se sacan columnas y filas enteras, donde menos dibujo hay. Así
//            la prenda conserva su forma: no se estira ni se infla.
//   cascos = el pelo que quedaría afuera del casco se esconde, y los cuernos y el hocico salen por delante.
// Solo cuentas sobre píxeles, sin Pixi ni DOM: lo usan el juego (components/game/rendering/raceOutfit.ts) y los menús.

export type Pixels = { data: Uint8ClampedArray; width: number; height: number };

/**
 * public/init/ajuste-razas.json. `prendas`: los cuerpos que son ropa (una que no figure se dibuja tal cual) y
 * `monturas`: los que llevan un jinete dibujado, al que solo se le pinta la piel.
 * `ropa[gráfico de la animación][cuadro]`: dónde se ve piel, y `caras[gráfico]`: pelo, cuernos y hocico, en tiras (ver
 * readRuns).
 */
export type RaceFitData = { monturas: number[]; prendas: number[]; ropa: Record<string, string[]>; caras: Record<string, string> };

export type Shape = {
    /** Piel de la raza, de la sombra a la luz. Sin esto la ropa conserva las manos humanas. */
    skin?: readonly string[];
    /** Enano, gnomo y goblin: la ropa de altos se acorta. */
    small?: boolean;
    /** Columnas de más (o de menos) de frente y de costado, para ropa de altos y para ropa de bajos. */
    tall: readonly [front: number, side: number];
    short: readonly [front: number, side: number];
    /** Corrimiento del casco sobre la cara: de frente, y de costado hacia donde mira. */
    helmet?: { up?: number; forward?: number };
    /** Cuánto más abajo tiene las manos: ahí van el arma y el escudo. */
    hands?: number;
    /** Las orejas humanas quedan adentro del casco; las largas salen. */
    hideEars?: boolean;
};

const SKIN = {
    humano: ["#a35a2a", "#d98a42", "#ffb051", "#ffcb8c", "#ffd8aa", "#ffe9cd"],
    elfo: ["#9a5f38", "#cf9058", "#eeb67c", "#ffd3a0", "#ffe2bd", "#fff2de"],
    enano: ["#8f4a22", "#c47838", "#e79a52", "#fdbb7c", "#ffcf9d", "#ffe2c0"],
    gnomo: ["#a05a34", "#d98b55", "#f7b07c", "#ffcaa0", "#ffdcbd", "#ffeedd"],
    tauros: ["#38261a", "#543b28", "#75553b", "#93704f", "#b18a60", "#cba77a"],
    abisario: ["#123a8c", "#1f57c4", "#3a78ee", "#5d94ff", "#86b2ff", "#b8d2ff"],
    abisaria: ["#14609a", "#2386c8", "#3fa6ee", "#62bcff", "#90d2ff", "#c4e8ff"],
    elfoDrow: ["#1f1c2b", "#322d43", "#494460", "#625b78", "#7e7693", "#9f97b0"],
    orco: ["#12400f", "#1d5f18", "#2f8023", "#479f33", "#6aba4c", "#92d270"],
    vampiro: ["#6a6480", "#9790a8", "#bbb4c6", "#d8d2dd", "#ebe6ee", "#faf7fb"],
    goblin: ["#2a3a0c", "#445a14", "#627d1f", "#83a02e", "#a5bf4a", "#c6d873"],
    licantropo: ["#17171c", "#2a2a31", "#3f4048", "#585a63", "#767983", "#9a9da6"],
    licantropa: ["#241812", "#38281e", "#50392c", "#6b4f3e", "#896a54", "#a98a70"],
    nomuerto: ["#20402b", "#335c3d", "#4b7a52", "#6b986d", "#8fb68d", "#b6d3b0"],
    nomuerta: ["#3c5f4c", "#5a826a", "#7da488", "#9fc1a5", "#bfd9c1", "#dcebda"],
} as const;

const NORMAL = { tall: [0, 0], short: [0, 0] } as const;
const BROAD = { tall: [4, 2], short: [4, 2] } as const;

// Hombre y mujer de cada raza, numeradas como en el server (lib/raceLooks.ts).
const SHAPES: Record<number, readonly [Shape, Shape]> = {
    1: [{ ...NORMAL, skin: SKIN.humano, hideEars: true }, { ...NORMAL, skin: SKIN.humano, hideEars: true }],
    2: [{ ...NORMAL, skin: SKIN.elfo }, { ...NORMAL, skin: SKIN.elfo }],
    3: [{ ...NORMAL, skin: SKIN.elfoDrow }, { ...NORMAL, skin: SKIN.elfoDrow }],
    4: [
        { small: true, hands: 4, tall: [2, 1], short: [0, 0], skin: SKIN.enano, hideEars: true },
        { small: true, hands: 4, tall: [2, 0], short: [0, 0], skin: SKIN.enano, hideEars: true },
    ],
    5: [
        { small: true, hands: 4, tall: [-2, 0], short: [-2, 0], skin: SKIN.gnomo },
        { small: true, hands: 4, tall: [-2, 0], short: [-2, 0], skin: SKIN.gnomo },
    ],
    6: [{ ...BROAD, skin: SKIN.orco }, { ...BROAD, skin: SKIN.orco }],
    7: [{ ...NORMAL, skin: SKIN.vampiro }, { ...NORMAL, skin: SKIN.vampiro }],
    8: [{ ...NORMAL, skin: SKIN.abisario }, { ...NORMAL, skin: SKIN.abisaria }],
    9: [
        { small: true, hands: 5, tall: [-2, 0], short: [-2, 0], skin: SKIN.goblin },
        { small: true, hands: 5, tall: [-2, 0], short: [-2, 0], skin: SKIN.goblin },
    ],
    10: [{ ...BROAD, skin: SKIN.tauros }, { ...BROAD, skin: SKIN.tauros }],
    11: [{ ...BROAD, skin: SKIN.licantropo }, { ...BROAD, skin: SKIN.licantropa }],
    12: [{ ...NORMAL, skin: SKIN.nomuerto, hideEars: true }, { ...NORMAL, skin: SKIN.nomuerta, hideEars: true }],
};

// Los cuerpos de antes (caras menores que 1000), con la piel de aquellos dibujos.
const OLD_SKIN = {
    drow: ["#25252c", "#393942", "#3e3e48", "#484855", "#565666", "#6a6a7c"],
    drowFem: ["#112228", "#18313a", "#1e3d49", "#244855", "#2f5d6d", "#3f7688"],
    orco: ["#003200", "#005300", "#006e00", "#008000", "#009f00", "#1fb91f"],
    goblin: ["#001800", "#002500", "#003d00", "#004400", "#006500", "#0f7f0f"],
    abisario: ["#0052c4", "#0675ff", "#2680ff", "#418aff", "#5d94ff", "#8db4ff"],
    abisaria: ["#0083ff", "#07a5ff", "#2eaeff", "#4eb6ff", "#70beff", "#9fd3ff"],
    nomuerto: ["#26422c", "#385b3b", "#3d6540", "#406a46", "#4b7a52", "#5c8f63"],
    nomuerta: ["#5f8f64", "#81b285", "#8ab98f", "#95bf9b", "#a6ccab", "#bcdcc0"],
    tauros: ["#6a4f38", "#846650", "#8e6c4e", "#9f7957", "#b3895d", "#c9a273"],
    licantropo: ["#191919", "#232323", "#353535", "#474747", "#505050", "#6c6c6c"],
    licantropa: ["#1f1808", "#321c17", "#433023", "#5c4534", "#6a594a", "#735d4a"],
};
const human = { ...NORMAL, skin: SKIN.humano };
const OLD_SHAPES: Record<number, Shape> = {
    21: human,
    39: human,
    32: { ...NORMAL, skin: OLD_SKIN.drow },
    40: { ...NORMAL, skin: OLD_SKIN.drowFem },
    53: { ...SHAPES[4][0], skin: SKIN.humano },
    60: { ...SHAPES[4][1], skin: SKIN.humano },
    215: { ...BROAD, skin: OLD_SKIN.orco },
    217: { ...BROAD, skin: OLD_SKIN.orco },
    178: { ...SHAPES[9][0], skin: OLD_SKIN.goblin },
    212: { ...SHAPES[9][1], skin: OLD_SKIN.goblin },
    488: { ...NORMAL, skin: OLD_SKIN.abisario },
    486: { ...NORMAL, skin: OLD_SKIN.abisaria },
    527: { ...NORMAL, skin: OLD_SKIN.nomuerto },
    526: { ...NORMAL, skin: OLD_SKIN.nomuerta },
    529: { ...BROAD, skin: OLD_SKIN.tauros },
    528: { ...BROAD, skin: OLD_SKIN.tauros },
    531: { ...BROAD, skin: OLD_SKIN.licantropo },
    530: { ...BROAD, skin: OLD_SKIN.licantropa },
};

/** Medidas y piel de la raza a partir de su cuerpo sin ropa; null si ese cuerpo no es de un personaje. */
export function shapeOfNakedBody(bodyId: number): Shape | null {
    if (bodyId < 750) return OLD_SHAPES[bodyId] ?? null;
    const place = Math.floor((bodyId - 750) / 2);
    return SHAPES[Math.floor(place / 2) + 1]?.[place % 2] ?? null;
}

// ---- tiras: dos letras por tira, la distancia desde la anterior y (largo - 1) * 8 + valor
const LETTERS = Array.from({ length: 92 }, (_, index) => String.fromCharCode(35 + index))
    .filter((letter) => letter !== "\\")
    .join("");
const FAR = LETTERS.length - 1;
const CODES = new Map(Array.from(LETTERS, (letter, index) => [letter, index]));
const MAX_RUN = Math.floor(LETTERS.length / 8);

/** Lista de [posición, largo, valor] a texto (valor de 0 a 7). La usa el taller que arma los datos. */
export function writeRuns(runs: Array<[number, number, number]>): string {
    let text = "";
    let cursor = 0;
    for (const [start, length, value] of runs) {
        for (let done = 0; done < length; done += MAX_RUN) {
            let gap = start + done - cursor;
            for (; gap >= FAR; gap -= FAR) text += LETTERS[FAR];
            const size = Math.min(MAX_RUN, length - done);
            text += LETTERS[gap] + LETTERS[(size - 1) * 8 + value];
            cursor = start + done + size;
        }
    }
    return text;
}

/** Recorre las tiras y llama por cada píxel con su posición y su valor. */
export function readRuns(text: string | undefined, visit: (index: number, value: number) => void) {
    let cursor = 0;
    for (let at = 0; at < (text?.length ?? 0); at++) {
        const gap = CODES.get(text![at]) ?? 0;
        cursor += gap;
        if (gap === FAR) continue;
        const code = CODES.get(text![++at]) ?? 0;
        for (let left = Math.floor(code / 8); left >= 0; left--) visit(cursor++, code % 8);
    }
}

// ---- piel
function paintSkin(frame: Pixels, runs: string | undefined, skin: readonly string[]): Pixels {
    if (!runs) return frame;
    const data = new Uint8ClampedArray(frame.data);
    const tones = skin.map((tone) => parseInt(tone.slice(1), 16));
    readRuns(runs, (index, value) => {
        const tone = tones[Math.min(value, tones.length - 1)];
        data[index * 4] = tone >> 16;
        data[index * 4 + 1] = (tone >> 8) & 255;
        data[index * 4 + 2] = tone & 255;
    });
    return { data, width: frame.width, height: frame.height };
}

// ---- talle
type Lines = { horizontal: boolean; count: number };

// Cuánto dibujo se pierde al repetir o sacar esa columna (o fila), sumando todos los cuadros: así el paso no tiembla.
function lineCost(frames: Pixels[], line: number, { horizontal, count }: Lines): number {
    if (line < 1 || line >= count - 1) return Number.POSITIVE_INFINITY;
    let cost = 0;
    for (const { data, width, height } of frames) {
        const steps = horizontal ? width : height;
        const jump = (horizontal ? width : 1) * 4;
        for (let step = 0; step < steps; step++) {
            const at = (horizontal ? line * width + step : step * width + line) * 4;
            for (let channel = 0; channel < 4; channel++) {
                const value = data[at + channel];
                cost += Math.abs(value - data[at - jump + channel]) + Math.abs(value - data[at + jump + channel]);
            }
        }
    }
    return cost;
}

const cheapest = (options: number[], cost: (option: number) => number) =>
    options.reduce((best, option) => (cost(option) < cost(best) ? option : best));

const span = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

// Columna del medio de la figura en el primer cuadro (parado).
function middleColumn({ data, width, height }: Pixels): number {
    let sum = 0;
    let rows = 0;
    for (let y = 0; y < height; y++) {
        let left = -1;
        let right = -1;
        for (let x = 0; x < width; x++) {
            if (data[(y * width + x) * 4 + 3] <= 16) continue;
            if (left < 0) left = x;
            right = x;
        }
        if (left < 0) continue;
        sum += (left + right) / 2;
        rows++;
    }
    return rows ? Math.round(sum / rows) : Math.floor(width / 2);
}

// Columnas a repetir o sacar. De frente van de a pares, a la misma distancia del medio: entre el pecho y el brazo.
function pickColumns(frames: Pixels[], amount: number, front: boolean): number[] {
    const kind = { horizontal: false, count: Math.min(...frames.map((frame) => frame.width)) };
    const middle = middleColumn(frames[0]);
    const cost = (column: number) => lineCost(frames, column, kind);
    const wanted = Math.abs(amount);
    if (front) {
        const zones = wanted >= 4 ? [span(2, 4), span(5, 7)] : [span(2, 6)];
        return zones
            .map((zone) => cheapest(zone, (away) => cost(middle - away) + cost(middle + away)))
            .flatMap((away) => [middle - away, middle + away]);
    }
    const zones = wanted >= 2 ? [span(middle - 3, middle - 1), span(middle, middle + 2)] : [span(middle - 2, middle + 2)];
    return wanted ? zones.map((zone) => cheapest(zone, cost)) : [];
}

// Filas a sacar, repartidas entre el cuello y los pies.
function pickRows(frames: Pixels[], amount: number): number[] {
    const kind = { horizontal: true, count: Math.min(...frames.map((frame) => frame.height)) };
    let top = kind.count;
    let bottom = 0;
    for (const { data, width } of frames.slice(0, 1)) {
        for (let at = 3; at < data.length; at += 4) {
            if (data[at] <= 16) continue;
            const row = Math.floor(at / 4 / width);
            top = Math.min(top, row);
            bottom = Math.max(bottom, row);
        }
    }
    const from = top + 3;
    const size = (bottom - 3 - from) / amount;
    if (size < 1) return [];
    return span(0, amount - 1).map((index) =>
        cheapest(span(Math.floor(from + index * size), Math.floor(from + (index + 1) * size) - 1), (row) =>
            lineCost(frames, row, kind),
        ),
    );
}

function editLines(frame: Pixels, columns: number[], repeat: boolean, rows: number[]): Pixels {
    const xs = span(0, frame.width - 1).flatMap((x) => (columns.includes(x) ? (repeat ? [x, x] : []) : [x]));
    const ys = span(0, frame.height - 1).filter((y) => !rows.includes(y));
    const data = new Uint8ClampedArray(xs.length * ys.length * 4);
    ys.forEach((fromY, y) =>
        xs.forEach((fromX, x) => {
            const from = (fromY * frame.width + fromX) * 4;
            data.set(frame.data.subarray(from, from + 4), (y * xs.length + x) * 4);
        }),
    );
    return { data, width: xs.length, height: ys.length };
}

/** Los cuadros de una montura con el jinete del color de la raza. */
export function paintRider(frames: Pixels[], shape: Shape, skinRuns: string[] | undefined): Pixels[] {
    return shape.skin ? frames.map((frame, index) => paintSkin(frame, skinRuns?.[index], shape.skin!)) : frames;
}

// Dónde va la cabeza en la ropa de altos y en la de bajos: el corrimiento de la raza se cuenta desde ahí.
const TALL_HEAD = -4;
const SHORT_HEAD = 6;

export type FittedClothes = { frames: Pixels[]; headOffsetX: number; headOffsetY: number };

/** Los cuadros de una ropa a medida de la raza, y dónde queda la cabeza. `direction`: 1 norte, 2 sur, 3 este, 4 oeste. */
export function fitClothes(
    frames: Pixels[],
    direction: number,
    shape: Shape,
    skinRuns: string[] | undefined,
    clothes: { headOffsetX?: number; headOffsetY?: number },
    raceBody: { headOffsetX?: number; headOffsetY?: number },
): FittedClothes {
    const clothesHead = Number(clothes.headOffsetY ?? 0);
    const tall = clothesHead < 0;
    // Un alto no usa ropa de bajos, pero si la tuviera puesta la cabeza va donde la pide la prenda.
    const lower = Number(raceBody.headOffsetY ?? 0) - (shape.small && !tall ? SHORT_HEAD : TALL_HEAD);
    const front = direction < 3;
    const columns = (tall ? shape.tall : shape.short)[front ? 0 : 1];
    let fitted = paintRider(frames, shape, skinRuns);
    const pickedColumns = columns ? pickColumns(fitted, columns, front) : [];
    const pickedRows = shape.small && lower > 0 ? pickRows(fitted, lower) : [];
    if (pickedColumns.length || pickedRows.length) {
        fitted = fitted.map((frame) => editLines(frame, pickedColumns, columns > 0, pickedRows));
    }
    return {
        frames: fitted,
        headOffsetX: Number(clothes.headOffsetX ?? 0) + Number(raceBody.headOffsetX ?? 0),
        headOffsetY: clothesHead + lower,
    };
}

// ---- cascos
const HAIR = 1;
const HORN = 2;
const SNOUT = 3;
const EAR = 4;
/** Cascos que ya traen cuernos: los de la raza no se dibujan. */
const HORNED_HELMETS = new Set([19, 24]);
// Cascos con cuernos o alas a los costados: entre el ala y la cabeza no puede asomar pelo.
const WINGED_HELMETS = new Set([37, 39]);
// Diademas y coronas: el pelo se ve entero, también arriba.
const TIARAS = new Set([7, 20, 43]);
// Sombreros, gorros y tocados: tapan el pelo hasta el ala; de ahí para abajo cae suelto.
const HATS = new Set([11, 12, 13, 14, 21, 22, 23, 25, 34, 38, 44, 45, 48, 50]);
// El casco va 34 píxeles arriba del pie de la cara (characterLayout.ts, HELMET_HEAD_OFFSET_Y).
const HELMET_LIFT = 34;

/** La cara con el casco puesto, en una sola imagen: mismo centro y mismo pie que la cara sola. */
export function wearHelmet(
    head: Pixels,
    headRuns: string | undefined,
    helmet: Pixels,
    helmetId: number,
    direction: number,
    shape: Shape,
    offset: { offsetX?: number; offsetY?: number },
): Pixels {
    const forward = direction === 3 ? 1 : direction === 4 ? -1 : 0;
    const left =
        Math.round(head.width / 2 - helmet.width / 2 + Number(offset.offsetX ?? 0)) + forward * (shape.helmet?.forward ?? 0);
    const top = Math.round(
        head.height - helmet.height - HELMET_LIFT + Number(offset.offsetY ?? 0) - (shape.helmet?.up ?? 0),
    );
    // Más lienzo a los costados (igual de los dos lados) y arriba: la cara no se corre.
    const side = Math.max(0, -left, left + helmet.width - head.width);
    const above = Math.max(0, -top);
    const width = head.width + side * 2;
    const height = head.height + above;
    const data = new Uint8ClampedArray(width * height * 4);
    const put = (source: Pixels, from: number, x: number, y: number) => {
        const alpha = source.data[from * 4 + 3];
        if (!alpha || x < 0 || y < 0 || x >= width || y >= height) return;
        const to = (y * width + x) * 4;
        const under = (data[to + 3] * (255 - alpha)) / 255;
        const total = alpha + under;
        for (let channel = 0; channel < 3; channel++) {
            data[to + channel] = (source.data[from * 4 + channel] * alpha + data[to + channel] * under) / total;
        }
        data[to + 3] = total;
    };

    const solid = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < helmet.width && y < helmet.height && helmet.data[(y * helmet.width + x) * 4 + 3] > 96;
    const rows = span(0, helmet.height - 1).map((y) => {
        const filled = span(0, helmet.width - 1).filter((x) => solid(x, y));
        return filled.length ? { left: filled[0], right: filled[filled.length - 1] } : null;
    });
    const roof = span(0, helmet.width - 1).map((x) => span(0, helmet.height - 1).find((y) => solid(x, y)) ?? Infinity);
    const widest = Math.max(...rows.map((row) => (row ? row.right - row.left : -1)));
    // Hasta qué fila del casco se esconde el pelo que sobresale.
    const edge = TIARAS.has(helmetId)
        ? -Infinity
        : HATS.has(helmetId)
          ? rows.findIndex((row) => row && row.right - row.left === widest)
          : rows.reduce((last, row, y) => (row ? y : last), -1);
    // Adentro: con casco a los dos lados y casco arriba.
    const inside = (x: number, y: number) => {
        const row = rows[y];
        if (WINGED_HELMETS.has(helmetId) && Math.abs(x - (helmet.width - 1) / 2) > 5) return false;
        return Boolean(row && x >= row.left && x <= row.right && roof[x] <= y);
    };

    const layer = new Uint8Array(head.width * head.height);
    readRuns(headRuns, (index, value) => {
        layer[index] = value;
    });
    const each = (visit: (index: number, x: number, y: number) => void) => {
        for (let y = 0; y < head.height; y++) {
            for (let x = 0; x < head.width; x++) visit(y * head.width + x, x, y);
        }
    };
    const horned = HORNED_HELMETS.has(helmetId);
    each((index, x, y) => {
        const kind = layer[index];
        const helmetX = x - left;
        const helmetY = y - top;
        if (kind === HORN && horned) return;
        if ((kind === HAIR || (kind === EAR && shape.hideEars)) && helmetY <= edge && !inside(helmetX, helmetY)) return;
        put(head, index, x + side, y + above);
    });
    for (let index = 0; index < helmet.width * helmet.height; index++) {
        put(helmet, index, (index % helmet.width) + left + side, Math.floor(index / helmet.width) + top + above);
    }
    each((index, x, y) => {
        const kind = layer[index];
        if ((kind === HORN && !horned) || kind === SNOUT) put(head, index, x + side, y + above);
    });
    return { data, width, height };
}
