import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { clothedBody, isOldNakedBody, nakedBodyOfHead, nakedBodyOfRace, ownHead, raceFaces, updatedHead } from "./raceLooks";

const init = path.join(__dirname, "../../frontend/public/init");
const read = (name: string) => JSON.parse(fs.readFileSync(path.join(init, name), "utf8"));

test("cada raza y género tiene sus seis caras y sus dos cuerpos dibujados", () => {
    const heads = read("heads.json");
    const bodies = read("bodies.json");
    const graphics = read("graficos.json");
    const seen = new Set<number>();
    const drawn = (id: number) => {
        const graphic = graphics[id];
        const frame = graphic?.numFile ? graphic : graphics[graphic?.frames?.["1"]];
        return Boolean(frame) && fs.existsSync(path.join(init, `../graphics/${frame.numFile}.png`));
    };
    for (let race = 1; race <= 12; race++) {
        for (const female of [false, true]) {
            const [first, last] = raceFaces(race, female);
            assert.equal(last - first, 5);
            for (let id = first; id <= last; id++) {
                assert.ok(!seen.has(id));
                seen.add(id);
                for (const heading of ["1", "2", "3", "4"]) assert.ok(drawn(heads[id]?.[heading]), `cara ${id}`);
            }
            const naked = nakedBodyOfHead(first)!;
            assert.equal(nakedBodyOfHead(last), naked);
            for (const id of [naked, naked + 1]) {
                for (const heading of ["1", "2", "3", "4"]) assert.ok(drawn(bodies[id]?.[heading]), `cuerpo ${id}`);
            }
        }
    }
    assert.equal(seen.size, 144);
});

test("cada cara de antes pasa a una nueva de la raza y el género del personaje, y la API llega a la misma", () => {
    // Sin import: el server se compila solo, sin la carpeta de la API.
    const api = require(path.join(__dirname, "../../api/src/lib/oldLooks.ts")) as { updatedHead: typeof updatedHead; oldHeads: () => number[] };
    const old = api.oldHeads();
    assert.ok(old.length > 180 && !old.includes(500) && old.every((head) => head > 0 && head < 1000));
    for (let race = 1; race <= 12; race++) {
        for (const female of [false, true]) {
            const [first, last] = raceFaces(race, female);
            for (const head of old) {
                const updated = updatedHead(head, race, female);
                assert.ok(updated >= first && updated <= last, `cara ${head} de la raza ${race}: ${updated}`);
                assert.equal(api.updatedHead(head, race, female), updated);
            }
            assert.equal(nakedBodyOfHead(updatedHead(3, race, female)), nakedBodyOfRace(race, female));
            assert.ok(!isOldNakedBody(nakedBodyOfRace(race, female)));
        }
    }
});

test("muerto, navegando o con una cara nueva o que no es de personaje, no cambia", () => {
    for (const head of [0, 500, 1000, 1235, 640]) assert.equal(updatedHead(head, 1, false), head);
    assert.equal(updatedHead(3, 0, false), 3);
    assert.equal(nakedBodyOfHead(3), null);
    assert.equal(nakedBodyOfHead(1240), null);
});

test("la ropa de principiante se ve distinta en cada raza y el resto no cambia", () => {
    assert.equal(clothedBody({ idHead: 1000 }, { anim: 1, newbie: 1 }), 751);
    assert.equal(clothedBody({ idHead: 1235 }, { anim: 1, newbie: 1 }), 797);
    assert.equal(clothedBody({ idHead: 1000 }, { anim: 190, newbie: 0 }), 190);
});

test("muerto o navegando se usa la cara guardada", () => {
    assert.equal(ownHead({ idHead: 500, idLastHead: 1012 }), 1012);
    assert.equal(ownHead({ idHead: 0, idLastHead: 1012 }), 1012);
    assert.equal(clothedBody({ idHead: 500, idLastHead: 1012 }, { anim: 1, newbie: 1 }), 753);
});
