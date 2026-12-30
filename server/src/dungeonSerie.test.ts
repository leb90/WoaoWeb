// La serie de mazmorras (dungeonSerie.ts), sus entradas en el mundo (dungeonEntrances.ts), lo que cambia en grupo
// (dungeonGroup.ts), el botín (dungeonLoot.ts) y los jefes de mundo (worldBosses.ts).
//   npx tsx --test src/dungeonSerie.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const vars = require("./vars");
const serie = require("./dungeonSerie") as typeof import("./dungeonSerie");
const entradas = require("./dungeonEntrances") as typeof import("./dungeonEntrances");
const grupo = require("./dungeonGroup") as typeof import("./dungeonGroup");
const botin = require("./dungeonLoot") as typeof import("./dungeonLoot");
const jefesDeMundo = require("./worldBosses") as typeof import("./worldBosses");
const root = path.resolve(__dirname, "../..");
const readJson = (relativePath: string) => JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
const npcs = readJson("server/jsons/npcs.json") as Record<string, any>;
const objs = readJson("server/jsons/objs.json") as Record<string, any>;

const mapas = new Map<number, any>();
function sePisa(map: number, x: number, y: number): boolean {
    if (!mapas.has(map)) mapas.set(map, readJson(`server/mapas_source/mapa_${map}/terrain.json`));
    const { palette, rows } = mapas.get(map);
    const fila = rows[y - 1] ?? rows[String(y)];
    const clave = Array.isArray(fila) ? fila[x - 1] : String(fila).split(",")[x - 1];
    return Boolean(palette[String(clave)]) && !palette[String(clave)].blocked;
}

const ganadas = (cuantas: number) => ({ trofeos: serie.serie().slice(0, cuantas).map((def) => def.trofeo!.id) });

test("son ocho mazmorras y la Fuente Seca, en orden, cada una con su puerta en un mapa distinto y todas con trofeo", () => {
    const todas = serie.serie();
    assert.deepEqual(todas.map((def) => def.orden), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.ok(todas.every((def) => def.trofeo && def.puerta));
    assert.equal(new Set(todas.map((def) => def.puerta!.map)).size, todas.length);
    assert.equal(new Set(todas.map((def) => def.trofeo!.id)).size, todas.length);
});

test("la puerta y la baldosa de abajo se pisan, y la fachada no tapa una salida del mapa", () => {
    for (const { nombre, puerta } of serie.serie()) {
        const { map, x, y } = puerta!;
        assert.ok(sePisa(map, x, y) && sePisa(map, x, y + 1), `${nombre}: no se llega a la puerta`);
        const { x1, x2, y1, y2 } = entradas.huella(puerta!);
        const salidas = Object.keys(readJson(`server/mapas_source/mapa_${map}/specials.json`).exits ?? {}).map((clave) => clave.split(",").map(Number));
        assert.ok(!salidas.some(([sx, sy]) => sx >= x1 && sx <= x2 && sy >= y1 && sy <= y2), `${nombre}: tapa una salida`);
    }
});

test("a todas las entradas se llega desde Ullathorpe cruzando mapas", () => {
    const vistos = new Set([1]);
    for (const mapa of vistos) {
        for (const salida of Object.values(readJson(`server/mapas_source/mapa_${mapa}/specials.json`).exits ?? {}) as Array<{ map: number }>) {
            if (fs.existsSync(path.join(root, `server/mapas_source/mapa_${salida.map}/specials.json`))) vistos.add(salida.map);
        }
    }
    for (const { nombre, puerta } of serie.serie()) assert.ok(vistos.has(puerta!.map), `${nombre}: no hay camino hasta el mapa ${puerta!.map}`);
});

test("sin completar la anterior no se abre la siguiente, y lo ganado queda abierto", () => {
    const todas = serie.serie();
    todas.forEach((def, i) => {
        assert.equal(serie.estadoDe(def, ganadas(i), 50), "abierta");
        assert.equal(serie.estadoDe(def, ganadas(i + 1), 1), "completada");
        assert.equal(serie.motivoCerrada(def, ganadas(i + 1), 1), null);
        if (i) assert.match(serie.motivoCerrada(def, ganadas(i - 1), 50)!, new RegExp(serie.enFrase(todas[i - 1].nombre)));
        if (serie.nivelDeEntrada(def) > 1) assert.match(serie.motivoCerrada(def, ganadas(i), serie.nivelDeEntrada(def) - 1)!, /nivel/);
    });
});

test("completarlas lleva de a poco hasta 10 niveles menos que el máximo, y ni un nivel más", () => {
    assert.equal(serie.NIVEL_TOPE, 40);
    let nivel = 1;
    for (const def of serie.serie()) {
        assert.ok(def.orden === 1 || serie.nivelDeEntrada(def) <= nivel, `${def.nombre}: la anterior no alcanza para entrar`);
        const sube = serie.recompensaDe(def, { level: Math.max(nivel, serie.nivelDeEntrada(def)), expNextLevel: 1000 }, true, false).subeHasta;
        assert.ok(sube > nivel);
        nivel = sube;
    }
    assert.equal(nivel, serie.NIVEL_TOPE);
    for (const def of serie.serie()) for (const primera of [true, false]) assert.deepEqual(serie.recompensaDe(def, { level: 40, expNextLevel: 1000 }, primera, true), { subeHasta: 0, exp: 0 });
    assert.ok(serie.recompensaDe(serie.serie()[0], { level: 30, expNextLevel: 1000 }, false, true).exp > serie.recompensaDe(serie.serie()[0], { level: 30, expNextLevel: 1000 }, false, false).exp);
});

test("los nombres van con su artículo adentro de una frase", () => {
    assert.equal(serie.enFrase("Santuario de las Máscaras", "a"), "al Santuario de las Máscaras");
    assert.equal(serie.enFrase("Fosas de la Anguila", "de"), "de las Fosas de la Anguila");
    assert.equal(serie.enFrase("La Fuente Seca", "a"), "a la Fuente Seca");
    for (const def of serie.serie()) assert.notEqual(serie.enFrase(def.nombre), def.nombre, `${def.nombre}: falta el artículo`);
});

const comun = (level: number) => ({ level, maxHp: 20 + level * 9 });

test("solo: la dificultad es la del nivel del que entra, también al repetir", () => {
    const justo = serie.factoresSolo(comun(20), 20);
    assert.deepEqual([justo.vida, justo.dano], [1, 1]);
    assert.ok(serie.factoresSolo(comun(45), 20).vida > 1.5 && serie.factoresSolo(comun(45), 20).dano > 1.5);
    assert.ok(serie.factoresSolo(comun(10), 20).vida < 1);
});

test("en grupo a cada uno le toca más que solo, y crece con cada jugador", () => {
    const solo = serie.factoresSolo(comun(20), 20);
    let antes = solo;
    for (let n = 2; n <= 5; n++) {
        const varios = serie.factoresGrupo(Array.from({ length: n }, () => comun(20)), 20);
        assert.ok(varios.vida / n > solo.vida * 1.2, `${n}: ${varios.vida}`);
        assert.ok(varios.vida > antes.vida && varios.dano > antes.dano);
        antes = varios;
    }
    assert.equal(serie.golpesDeMas(1), 1);
    assert.ok(serie.golpesDeMas(5) > serie.golpesDeMas(2));
});

function conJugadores(map: number, ids: string[], prueba: () => void) {
    const antes = [vars.personajes, vars.datNpc, vars.clients];
    vars.personajes = Object.fromEntries(ids.map((id) => [id, { id, map }]));
    vars.datNpc = { 9001: { jefe: 1 }, 9002: { minijefe: 1 }, 9003: {} };
    vars.clients = {};
    try {
        prueba();
    } finally {
        [vars.personajes, vars.datNpc, vars.clients] = antes;
    }
}

test("el sello frena la vida del jefe y se rompe solo si le pegan varios casi juntos", () => {
    conJugadores(50_000, ["1", "2", "3"], () => {
        const jefe: any = { id: "9", map: 50_000, templateNpcIndex: 9001, hp: 1000, maxHp: 1000 };
        grupo.sellarNpc(jefe);
        jefe.hp = 100;
        assert.equal(jefe.hp, 750, "un golpe enorme queda en el primer sello");
        assert.ok(grupo.sellado(jefe));
        jefe.hp = 0;
        assert.equal(jefe.hp, 750);
        const now = Date.now();
        assert.match(grupo.golpe(jefe, { id: "1" }, now)!, /1 de 3/);
        assert.match(grupo.golpe(jefe, { id: "1" }, now + 100)!, /1 de 3/, "el mismo no cuenta dos veces");
        assert.match(grupo.golpe(jefe, { id: "2" }, now + 9_000)!, /1 de 3/, "el primero ya fue hace mucho");
        assert.match(grupo.golpe(jefe, { id: "1" }, now + 9_500)!, /2 de 3/);
        assert.equal(grupo.golpe(jefe, { id: "3" }, now + 9_900), null);
        assert.ok(!grupo.sellado(jefe));
        jefe.hp = 0;
        assert.equal(jefe.hp, 500, "todavía le quedan dos sellos");
        assert.ok(grupo.sellado(jefe));
        grupo.romper(jefe);
        jefe.hp = 0;
        assert.equal(jefe.hp, 250);
        grupo.romper(jefe);
        jefe.hp = 0;
        assert.equal(jefe.hp, 0);
    });
});

test("un sello nunca pide más jugadores que los que siguen de pie", () => {
    const now = 1_000_000;
    assert.equal(grupo.pide(5, now, now), 3);
    assert.equal(grupo.pide(2, now, now), 2);
    assert.equal(grupo.pide(1, now, now), 1);
    assert.equal(grupo.pide(5, now - 60_000, now), 2);
    conJugadores(50_001, ["1"], () => {
        const jefe: any = { id: "9", map: 50_001, templateNpcIndex: 9001, hp: 1000, maxHp: 1000 };
        grupo.sellarNpc(jefe);
        jefe.hp = 10;
        assert.equal(jefe.hp, 10, "el último de pie no queda trabado contra un sello");
    });
});

test("en cada sala con varias criaturas hay una sola de élite, y no es un jefe", () => {
    conJugadores(50_002, ["1"], () => {
        const criatura = (templateNpcIndex: number, maxHp: number) => ({ templateNpcIndex, maxHp, hp: maxHp, nameCharacter: "Bicho", minHit: 10, maxHit: 20, exp: 5, gold: 5 }) as any;
        const fuerte = criatura(9003, 80);
        const elegidas = grupo.elegirElites(new Map([[1, [criatura(9003, 50), fuerte, criatura(9001, 900)]], [2, [criatura(9003, 50)]]]));
        assert.deepEqual(elegidas, [fuerte]);
        grupo.hacerElite(fuerte);
        assert.ok(fuerte.maxHp > 80 && fuerte.hp === fuerte.maxHp && /élite/.test(fuerte.nameCharacter));
        assert.ok(!grupo.puedeSerElite(fuerte));
    });
});

test("el botín es una pieza que el personaje puede usar, mejor cuanto más nivel, y en grupo más rara", () => {
    const antes = [vars.datNpc, vars.datObj];
    vars.datNpc = npcs;
    vars.datObj = objs;
    try {
        assert.ok(botin.piezasDelMundo().length > 60, `${botin.piezasDelMundo().length}`);
        const poder = (id: number) => Number(objs[id].maxHit ?? 0) + Number(objs[id].maxDef ?? 0);
        const promedio = (level: number) => {
            let suma = 0;
            for (let i = 0; i < 300; i++) {
                const pieza = botin.botinPara({ idClase: 1, idRaza: 1, level }, false)!;
                assert.ok(!(objs[pieza.idItem].clasesNoPermitidas ?? []).includes(1), pieza.nombre);
                suma += poder(pieza.idItem);
            }
            return suma / 300;
        };
        assert.ok(promedio(40) > promedio(5) * 1.5);
        const raras = (tabla: number[]) => (tabla[2] + tabla[3]) / tabla.reduce((a, b) => a + b);
        assert.ok(raras(botin.RAREZA_GRUPO) > raras(botin.RAREZA_SOLO) * 2);
    } finally {
        [vars.datNpc, vars.datObj] = antes;
    }
});

test("cada jefe de mundo existe, vive en su dungeon viejo y no en una mazmorra de la serie", () => {
    const { dungeons, jefes } = readJson("server/jsons/worldBosses.json");
    const listados = dungeons.flatMap((dungeon: any) => dungeon.jefes);
    assert.deepEqual([...listados].sort(), Object.keys(jefes).sort());
    const deLaSerie = new Set(serie.serie().flatMap((def) => require("./dungeons").getDungeonBaseMaps(def)));
    for (const dungeon of dungeons) {
        for (const map of dungeon.mapas) {
            assert.ok(fs.existsSync(path.join(root, `server/mapas_source/mapa_${map}`)), `${dungeon.nombre}: no está el mapa ${map}`);
            assert.ok(!deLaSerie.has(map));
        }
        for (const clave of dungeon.jefes) {
            const jefe = jefes[clave];
            assert.ok(dungeon.mapas.includes(jefe.mapa) && npcs[jefe.npc], `${clave}`);
            if (!jefe.fijo) continue;
            const ahi = Object.values(readJson(`server/mapas_source/mapa_${jefe.mapa}/specials.json`).npcs ?? {}).map(Number);
            assert.ok(ahi.includes(jefe.npc), `${clave}: no está en el mapa ${jefe.mapa}`);
        }
    }
    assert.equal(jefesDeMundo.dungeonDe(34), undefined);
});
