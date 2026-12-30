// La guía de las misiones (missionGuide.ts): a cuántos mapas queda algo y por qué salida se va.
//   npx tsx --test src/missionGuide.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import type { Destino } from "./missionGuide";

const vars = require("./vars");
const guide = require("./missionGuide") as typeof import("./missionGuide");

const AGUA = 1505;
type Tile = { blocked?: number; graphics?: Record<number, number>; tileExit?: { map: number; x: number; y: number } };

// Un mundo de prueba: mapas vacíos de 100x100 con lo que se les ponga.
function mundo(mapas: Record<number, (x: number, y: number) => Tile>, datos: Record<number, object> = {}) {
    guide._resetForTests();
    vars.npcs = {};
    for (const [map, tileDe] of Object.entries(mapas)) {
        vars.mapa[map] = [];
        vars.mapData[map] = { name: `Lugar ${map}`, ...datos[Number(map)] };
        for (let y = 1; y <= 100; y++) {
            vars.mapa[map][y] = [];
            for (let x = 1; x <= 100; x++) vars.mapa[map][y][x] = tileDe(x, y);
        }
    }
}
const alEste = (map: number) => (x: number) => (x === 100 ? { tileExit: { map, x: 2, y: 50 } } : {});
const punto = (map: number, x: number, y: number): Destino => ({ map, x, y, que: "Lobo" });
const parado = (map: number, x: number, y: number, extra = {}) => ({ map, pos: { x, y }, level: 10, ...extra });

test("en el mismo mapa marca el más cercano; en otro, la salida más cercana y cuántos mapas faltan", () => {
    mundo({ 901: alEste(902), 902: alEste(903), 903: () => ({}) });
    const aca = guide.guiaHacia(parado(901, 10, 10), [punto(901, 60, 60), punto(901, 15, 10), punto(902, 3, 3)])!;
    assert.deepEqual([aca.mapas, aca.x, aca.y], [0, 15, 10]);
    const lejos = guide.guiaHacia(parado(901, 10, 33), [punto(903, 50, 50)])!;
    assert.deepEqual([lejos.mapas, lejos.x, lejos.y, lejos.map, lejos.desde, lejos.lugar], [2, 100, 33, 903, 901, "Lugar 903"]);
});

test("si un río corta el paso, el camino va en barco", () => {
    mundo({ 904: (x) => (x === 40 ? { graphics: { 1: AGUA } } : alEste(905)(x)), 905: () => ({}) });
    const cruzando = guide.guiaHacia(parado(904, 10, 10), [punto(905, 50, 50)])!;
    assert.deepEqual([cruzando.mapas, cruzando.barco], [1, true]);
    const delOtroLado = guide.guiaHacia(parado(904, 60, 10), [punto(905, 50, 50)])!;
    assert.deepEqual([delOtroLado.mapas, delOtroLado.barco], [1, undefined]);
});

test("no manda por un mapa que no deja entrar a su nivel, y avisa si no hay camino", () => {
    mundo({ 906: alEste(907), 907: alEste(908), 908: () => ({}) }, { 907: { minLevel: 30 } });
    assert.equal(guide.guiaHacia(parado(906, 10, 10), [punto(908, 5, 5)])!.mapas, null);
    assert.equal(guide.guiaHacia(parado(906, 10, 10, { level: 30 }), [punto(908, 5, 5)])!.mapas, 2);
});

test("en una copia no hay guía, y la flecha no salta entre dos criaturas casi a la misma distancia", () => {
    mundo({ 909: () => ({}) });
    assert.equal(guide.guiaHacia(parado(30_050, 10, 10), [punto(909, 5, 5)]), null);
    const uno = { ...punto(909, 20, 10), npc: "a" };
    const otro = { ...punto(909, 10, 23), npc: "b" };
    const primera = guide.guiaHacia(parado(909, 10, 10), [uno, otro])!;
    assert.equal(primera.npc, "a");
    assert.equal(guide.guiaHacia(parado(909, 9, 12), [uno, otro], primera)!.npc, "a");
    assert.equal(guide.guiaHacia(parado(909, 10, 20), [uno, otro], primera)!.npc, "b");
});

test("una misión lleva a las criaturas que faltan y, cumplida, a quien la recibe", () => {
    const quests = require("./quests") as typeof import("./quests");
    const jsonQuests = require("../jsons/quests.json");
    const givers = require("../jsons/questGivers.json") as Record<string, number>;
    quests.initialize();
    mundo({ 910: () => ({}) });
    const mision = jsonQuests["1"];
    const [primera, ...resto] = mision.requiredNpcs as Array<{ index: number; amount: number }>;
    const giver = Number(Object.keys(givers).find((index) => givers[index] === 1 || givers[index] === -1));
    const criatura = (id: number, plantilla: number, extra = {}) => ({ id, map: 910, pos: { x: 10 * id, y: 5 }, hp: 5, maxHp: 5, templateNpcIndex: plantilla, name: `N${plantilla}`, ...extra });
    vars.npcs = { 1: criatura(1, primera.index), 2: criatura(2, resto[0].index), 3: criatura(3, giver), 4: criatura(4, primera.index, { hp: 0 }), 5: criatura(5, primera.index, { summonedByUserId: 7 }) };
    const user = { _id: "prueba-guia", inv: {}, map: 910, pos: { x: 1, y: 1 }, level: 1 };
    const entry: { questIndex: number; npcsKilled: number[] } = { questIndex: 1, npcsKilled: mision.requiredNpcs.map(() => 0) };
    (require("./woaoProgress") as typeof import("./woaoProgress")).getProgress(user).quests = [entry];
    const ids = () => quests.questTargets(user)[0].destinos.map((destino) => destino.npc);
    assert.deepEqual(ids().sort(), ["1", "2"], "ni la muerta ni la invocada");
    entry.npcsKilled[0] = primera.amount;
    assert.deepEqual(ids(), ["2"], "la que ya está cumplida no");
    entry.npcsKilled = mision.requiredNpcs.map((req: { amount: number }) => req.amount);
    assert.deepEqual(ids(), ["3"], "a entregarla");
});

test("un jefe que todavía no apareció: lleva a su lugar y dice cuándo o cómo aparece", () => {
    mundo({ 175: () => ({}) });
    const [gollum] = guide.criaturasDe([594]);
    assert.equal(gollum.map, 175);
    assert.match(String(gollum.nota), /^Aparece /);
    assert.match(String(guide.guiaHacia(parado(175, 10, 10), [gollum])?.nota), /^Aparece /);
    assert.match(String(guide.criaturasDe([585])[0].nota), /invoca/);
    // Si está vivo, va hacia él, sin nota.
    vars.npcs = { g: { id: "g", map: 175, pos: { x: 20, y: 20 }, templateNpcIndex: 594, hp: 10, maxHp: 10, name: "Gollum" } };
    assert.deepEqual(guide.criaturasDe([594], Date.now() + 10_000), [{ map: 175, x: 20, y: 20, npc: "g", que: "Gollum" }]);
    // Una criatura que no existe no lleva a ningún lado.
    assert.deepEqual(guide.criaturasDe([99_999]), []);
});
