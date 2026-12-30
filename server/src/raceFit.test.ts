// Ropa y cascos a medida de cada raza (frontend/lib/raceFit.ts y public/init/ajuste-razas.json).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

// Se carga al correr y no con import: el server se compila sin la carpeta del frontend.
const fit = require(path.join(__dirname, "../../frontend/lib/raceFit.ts"));
const { fitClothes, readRuns, shapeOfNakedBody, wearHelmet, writeRuns } = fit;
type Pixels = { data: Uint8ClampedArray; width: number; height: number };

const read = (file: string) => JSON.parse(readFileSync(path.join(__dirname, "../../frontend/public/init", file), "utf8"));
const data = read("ajuste-razas.json") as { prendas: number[] };
const bodies = read("bodies.json") as Record<string, Record<string, number>>;
const nakedBody = (race: number, female: 0 | 1) => 750 + ((race - 1) * 2 + female) * 2;

/** Una figura rectangular de un color, centrada, con dos píxeles de "mano" a los costados. */
function figure(width: number, height: number): Pixels {
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let y = 4; y < height; y++) {
        for (let x = 6; x < width - 6; x++) pixels.set([90 + x, 60 + (y % 7), 40, 255], (y * width + x) * 4);
    }
    return { data: pixels, width, height };
}
const rowsOf = ({ data: pixels, width, height }: Pixels) =>
    Array.from({ length: height }, (_, y) => y).filter((y) =>
        Array.from({ length: width }, (_, x) => pixels[(y * width + x) * 4 + 3]).some(Boolean),
    ).length;

test("toda la ropa del juego está en el ajuste por raza", () => {
    const objects = Object.values(read("objs.json") as Record<string, { objType?: number; subtipo?: number; anim?: number; name?: string }>);
    const missing = objects
        .filter((object) => Number(object?.objType) === 3 && !object.subtipo && Number(object.anim) > 0 && bodies[String(object.anim)])
        .filter((object) => !data.prendas.includes(Number(object.anim)))
        .map((object) => object.name);
    assert.deepEqual(missing, []);
});

test("las doce razas tienen medidas y piel, y un cuerpo cualquiera no", () => {
    for (let race = 1; race <= 12; race++) {
        for (const female of [0, 1] as const) assert.equal(shapeOfNakedBody(nakedBody(race, female))?.skin?.length, 6);
    }
    assert.equal(shapeOfNakedBody(202), null);
});

test("las tiras se leen igual que como se escriben", () => {
    const runs: Array<[number, number, number]> = [[3, 2, 1], [5, 40, 4], [900, 1, 0]];
    const seen = new Map<number, number>();
    readRuns(writeRuns(runs), (index: number, value: number) => seen.set(index, value));
    assert.equal(seen.size, 43);
    assert.equal(seen.get(44), 4);
    assert.equal(seen.get(900), 0);
});

test("la ropa toma la piel y el talle de la raza sin correr los pies", () => {
    const clothes = { headOffsetX: 0, headOffsetY: -4 };
    const skin = [writeRuns([[20 * 26 + 6, 2, 3]])];
    const wear = (race: number) => {
        const naked = nakedBody(race, 0);
        return fitClothes([figure(26, 46)], 2, shapeOfNakedBody(naked), skin, clothes, bodies[String(naked)]);
    };
    const human = wear(1);
    assert.deepEqual([human.frames[0].width, human.frames[0].height, human.headOffsetY], [26, 46, -4]);
    const orc = wear(6);
    assert.equal(orc.frames[0].width, 30);
    const hand = Array.from(orc.frames[0].data.subarray((20 * 30 + 6) * 4, (20 * 30 + 6) * 4 + 3));
    assert.deepEqual(hand, [0x47, 0x9f, 0x33]);
    const dwarf = wear(4);
    const removed = 46 - dwarf.frames[0].height;
    assert.ok(removed > 0);
    assert.equal(rowsOf(dwarf.frames[0]), 42 - removed);
    assert.equal(dwarf.headOffsetY, -4 + removed);
});

test("el casco esconde el pelo que sobresale y deja los cuernos adelante", () => {
    const head = figure(22, 59);
    const at = (x: number, y: number) => y * 22 + x;
    // Un mechón al costado del casco y la punta de un cuerno en el medio.
    head.data.set([200, 0, 0, 255], at(1, 12) * 4);
    head.data.set([1, 2, 3, 255], at(11, 12) * 4);
    const runs = writeRuns([[at(1, 12), 1, 1], [at(11, 12), 1, 2]]);
    const helmet: Pixels = { data: new Uint8ClampedArray(16 * 16 * 4).fill(255), width: 16, height: 16 };
    const worn = wearHelmet(head, runs, helmet, 3, 2, shapeOfNakedBody(nakedBody(8, 0)), {});
    const pixel = (x: number, y: number) => Array.from(worn.data.subarray(at(x, y) * 4, at(x, y) * 4 + 4));
    assert.deepEqual([worn.width, worn.height], [22, 59]);
    assert.equal(pixel(1, 12)[3], 0);
    assert.deepEqual(pixel(11, 12), [1, 2, 3, 255]);
    assert.deepEqual(pixel(9, 12), [255, 255, 255, 255]);
});
