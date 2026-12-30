// @ts-nocheck
// Los jefes que se pelean como en el original y el orden de la serie: cada regla que hace caer a un jefe, y ninguna otra.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const dungeons = require("./dungeons");
const serie = require("./dungeonSerie");
const { PASOS } = require("./storyContent");
const { PELEAS_CLASICAS, lugarRespecto, pistaDe, tocaAlAbisal } = require("./dungeonClassicBosses");

const root = path.resolve(__dirname, "../..");
const readJson = (relativePath) => JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
const npcs = readJson("server/jsons/npcs.json");
const puestos = (map) => readJson(`server/mapas_source/mapa_${map}/npcs.json`).map((n) => ({ ...n, plantilla: npcs[n.npcIndex] }));

function sePisa(terreno, x, y) {
    const fila = terreno.rows[y - 1];
    const clave = Array.isArray(fila) ? fila[x - 1] : String(fila).split(",")[x - 1];
    const lugar = terreno.palette[String(clave)];
    return Boolean(lugar) && !lugar.blocked;
}

test("la serie va en el orden del original y la historia la sigue", () => {
    const orden = ["cueva", "botella", "caverna", "gruta", "fauces", "rostro", "torre", "montana"];
    assert.deepEqual(serie.serie().map((def) => def.id).slice(0, 8), orden);
    assert.deepEqual(PASOS.filter((paso) => paso.ancla).map((paso) => paso.ancla), orden);
});

test("cada jefe corregido está en su sala con la pelea del original", () => {
    const de = (map, marca) => puestos(map).filter((n) => n.plantilla?.historiaJefe === marca);
    assert.equal(de(510, "tortuga").length, 1);
    assert.equal(de(511, "abisal").length, 1);
    assert.equal(de(522, "ojo").length, 1);
    assert.equal(de(540, "tortugaAnillo").length, 1);
    for (const map of [520, 540]) assert.equal(puestos(map).filter((n) => n.plantilla?.glotona).length, 2, `mapa ${map}: las Gemelas`);
    for (const marca of ["tortuga", "tortugaAnillo", "abisal", "ojo"]) assert.ok(PELEAS_CLASICAS[marca], marca);
});

test("la Tortuga solo se lastima por atrás, y nunca mientras gira", () => {
    const npc = { id: 1, map: 1, pos: { x: 50, y: 50 } };
    // El sonido del rebote necesita un mapa con gente: con rebotaEn en el futuro no suena.
    const arena = (dir, girando = false) => ({ mapId: 1, datos: { dir, girando, rebotaEn: Date.now() + 60_000 } });
    const golpe = (a, x, y, fuente = "melee") => PELEAS_CLASICAS.tortuga.protegido(a, npc, fuente, { pos: { x, y } });
    for (const [dir, atras, adelante, costado] of [
        [{ x: 1, y: 0 }, [49, 50], [51, 50], [50, 51]],
        [{ x: -1, y: 0 }, [51, 50], [49, 50], [50, 49]],
        [{ x: 0, y: 1 }, [50, 49], [50, 51], [49, 50]],
        [{ x: 0, y: -1 }, [50, 51], [50, 49], [51, 50]],
    ]) {
        assert.equal(golpe(arena(dir), ...atras), null, "por atrás entra");
        assert.ok(golpe(arena(dir), ...adelante), "de frente rebota");
        assert.ok(golpe(arena(dir), ...costado), "de costado rebota");
        assert.ok(golpe(arena(dir), ...atras, "bomba"), "las bombas no le hacen nada");
        assert.ok(golpe(arena(dir, true), ...atras), "girando no se la toca");
    }
    assert.deepEqual(lugarRespecto({ x: 10, y: 10 }, { x: 0, y: -1 }, { x: 11, y: 12 }), { adelante: -2, costado: 1 });
});

test("la vuelta de la Tortuga es un anillo cerrado que se puede pisar, en las dos salas", () => {
    const original = dungeons.roomAt;
    try {
        for (const map of [510, 540]) {
            const { roomOf, rooms } = readJson(`server/mapas_source/mapa_${map}/specials.json`).dungeon;
            const terreno = readJson(`server/mapas_source/mapa_${map}/terrain.json`);
            const tortuga = puestos(map).find((n) => String(n.plantilla?.historiaJefe).startsWith("tortuga"));
            dungeons.roomAt = (_map, x, y) => roomOf[`${x},${y}`];
            const sala = roomOf[`${tortuga.x},${tortuga.y}`];
            const pista = pistaDe({ mapId: map, sala, caja: rooms.find((room) => room.id === sala) });
            assert.ok(pista.length >= 16, `mapa ${map}: pista de ${pista.length}`);
            assert.equal(new Set(pista.map((p) => `${p.x},${p.y}`)).size, pista.length, "no se pisa la cola");
            pista.forEach((p, i) => {
                const sigue = pista[(i + 1) % pista.length];
                assert.equal(Math.abs(p.x - sigue.x) + Math.abs(p.y - sigue.y), 1, "va de a una baldosa");
                assert.ok(sePisa(terreno, p.x, p.y), `mapa ${map}: ${p.x},${p.y} está tapada`);
            });
        }
    } finally {
        dungeons.roomAt = original;
    }
});

test("al Abisal se le llega al farol por adelante sin tocarle el cuerpo", () => {
    const farol = { x: 50, y: 40 };
    assert.equal(tocaAlAbisal(farol, farol), false);
    assert.equal(tocaAlAbisal(farol, { x: 49, y: 40 }), false, "adelante");
    assert.equal(tocaAlAbisal(farol, { x: 50, y: 39 }), false, "arriba");
    assert.equal(tocaAlAbisal(farol, { x: 51, y: 40 }), true, "el lomo");
    assert.equal(tocaAlAbisal(farol, { x: 52, y: 42 }), true, "la panza");
    // Cae por cantidad de golpes, igual para cualquier nivel.
    assert.ok(PELEAS_CLASICAS.abisal.golpes > 0 && !PELEAS_CLASICAS.abisal.protegido);
});

test("el Ojo Vigía solo se parte estirado del todo, por el medio y a lo largo", () => {
    const npc = { id: 7, pos: { x: 50, y: 50 } };
    const arena = (estado, nivel) => ({ mapId: 1, npcs: new Map([["jefe", "7"]]), datos: { estado, nivel } });
    const pasa = (a, x, dir) => PELEAS_CLASICAS.ojo.dejaPasar(a, npc, { x, y: 50 }, dir);
    const abajo = { x: 0, y: 1 };
    assert.equal(pasa(arena("piso", 4), 50, abajo), true);
    assert.equal(pasa(arena("piso", 4), 50, { x: 0, y: -1 }), true);
    assert.equal(pasa(arena("piso", 4), 48, abajo), false, "por la punta rebota");
    assert.equal(pasa(arena("piso", 4), 49, { x: 1, y: 0 }), false, "de costado rebota");
    for (const nivel of [0, 1, 2, 3]) assert.equal(pasa(arena("piso", nivel), 50, abajo), false, `estirado ${nivel}`);
    assert.equal(pasa(arena("colgado", 4), 50, abajo), false);
    // Colgado, lo único que lo mueve es el choque contra la pared.
    const colgado = arena("colgado", 0);
    PELEAS_CLASICAS.ojo.alChocar(colgado);
    assert.equal(colgado.datos.sacudido, true);
});
