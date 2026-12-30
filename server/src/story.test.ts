// El modo Historia (story.ts, storyContent.ts, storyBosses.ts, storyArena.ts): que el guion no tenga agujeros.
//   npx tsx --test src/story.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import type { Evento, Paso, Punto } from "./storyContent";

const { LUGARES, PASOS, ACTOS, ANCLAS, NPC, nombreDe } = require("./storyContent") as typeof import("./storyContent");
const story = require("./story") as typeof import("./story");
const arena = require("./storyArena") as typeof import("./storyArena");
const root = path.resolve(__dirname, "../..");
const readJson = (relativePath: string) => JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
const npcs = readJson("server/jsons/npcs.json") as Record<string, any>;
const dungeons = readJson("server/jsons/dungeons.json") as Array<Record<string, any>>;
const indice = (id: string) => PASOS.findIndex((paso) => paso.id === id);
const eventosDe = (paso: Paso): Evento[] => [...(paso.al_empezar ?? []), ...(paso.al_terminar ?? [])];

const mapas = new Map<number, any>();
function sePisa({ map, x, y }: Punto): boolean {
    if (!mapas.has(map)) mapas.set(map, readJson(`server/mapas_source/mapa_${map}/terrain.json`));
    const { palette, rows } = mapas.get(map);
    const fila = rows[y - 1] ?? rows[String(y)];
    const clave = Array.isArray(fila) ? fila[x - 1] : String(fila).split(",")[x - 1];
    return Boolean(palette[String(clave)]) && !palette[String(clave)].blocked;
}

test("los pasos van en orden, en tres actos, y cada uno pasa en un lugar que existe", () => {
    assert.equal(new Set(PASOS.map((paso) => paso.id)).size, PASOS.length);
    let acto = 1;
    for (const paso of PASOS) {
        assert.ok(paso.acto >= acto, `${paso.id}: vuelve al acto ${paso.acto}`);
        acto = paso.acto;
        assert.ok(LUGARES.some((lugar) => lugar.id === paso.lugar), `${paso.id}: no existe ${paso.lugar}`);
        for (const evento of eventosDe(paso)) if (evento.tipo === "viajar") assert.ok(LUGARES.some((lugar) => lugar.id === evento.lugar), `${paso.id}: viaja a ${evento.lugar}`);
    }
    assert.deepEqual([...new Set(PASOS.map((paso) => paso.acto))], [1, 2, 3]);
    assert.deepEqual(Object.keys(ACTOS), ["1", "2", "3"]);
    const ultimo = PASOS.at(-1)!;
    assert.ok(eventosDe(ultimo).some((evento) => evento.tipo === "fin"));
});

test("cada cinemática tiene su video, su portada y su música", () => {
    // La del pozo la pasa la creación del personaje (StoryIntro.tsx); las otras, el guion.
    const ids = ["pozo", ...PASOS.flatMap(eventosDe).flatMap((evento) => (evento.tipo === "cinematica" ? [evento.id] : []))];
    assert.deepEqual(ids, ["pozo", "pared", "sinreflejo"]);
    for (const id of ids) for (const ext of ["webm", "webp", "mp3"]) assert.ok(fs.existsSync(path.join(root, `frontend/public/cinematicas/${id}.${ext}`)), `${id}.${ext}`);
});

test("todos los personajes existen, tienen nombre y se paran donde se puede pisar", () => {
    for (const [clave, npc] of Object.entries(NPC)) assert.ok(npcs[npc], `${clave}: no hay plantilla ${npc}`);
    for (const lugar of LUGARES) {
        const propios = [...lugar.mapas, ...((lugar as { mapasMundo?: number[] }).mapasMundo ?? [])];
        assert.ok(propios.includes(lugar.entrada.map), `${lugar.id}: la entrada está en otro mapa`);
        assert.ok(sePisa(lugar.entrada), `${lugar.id}: la entrada está tapada`);
        for (const personaje of lugar.personajes ?? []) {
            assert.ok(nombreDe(personaje.clave), `${personaje.clave}: sin nombre`);
            assert.ok(npcs[personaje.npc], `${personaje.clave}: no hay plantilla ${personaje.npc}`);
            assert.ok(propios.includes(personaje.en.map) && sePisa(personaje.en), `${lugar.id}: ${personaje.clave} no se puede parar en ${JSON.stringify(personaje.en)}`);
            assert.ok(indice(personaje.desde) >= 0, `${personaje.clave}: aparece en ${personaje.desde}`);
            if (personaje.hasta) assert.ok(indice(personaje.hasta) >= indice(personaje.desde), `${personaje.clave}: se va antes de llegar`);
        }
    }
});

test("con quien hay que hablar está en el lugar durante ese paso, y a donde hay que llegar se llega", () => {
    for (const paso of PASOS) {
        const lugar = LUGARES.find((entry) => entry.id === paso.lugar)!;
        const esta = (clave: string) =>
            (lugar.personajes ?? []).some((personaje) => personaje.clave === clave && indice(personaje.desde) <= indice(paso.id) && (!personaje.hasta || indice(personaje.hasta) >= indice(paso.id)));
        if (paso.tipo === "hablar" || paso.tipo === "mazmorra") assert.ok(esta(paso.con), `${paso.id}: ${paso.con} no está`);
        if (paso.tipo === "descubrir") {
            for (const clave of Object.keys(paso.sospechosos)) assert.ok(esta(clave), `${paso.id}: ${clave} no está`);
            for (const clave of paso.falsos) assert.ok(paso.sospechosos[clave], `${paso.id}: ${clave} no es sospechoso`);
        }
        if (paso.tipo === "rescatar") for (const clave of Object.keys(paso.quienes)) assert.ok(esta(clave), `${paso.id}: ${clave} no está`);
        if (paso.tipo === "matar") {
            assert.ok(npcs[paso.npc]);
            for (const punto of paso.en) assert.ok(sePisa(punto), `${paso.id}: ${JSON.stringify(punto)} está tapado`);
        }
        if (paso.tipo === "jefe") assert.ok(sePisa(paso.arena), `${paso.id}: la arena está tapada`);
        if (paso.tipo === "llegar") {
            const { map, x1, y1, x2, y2 } = paso.zona;
            let libres = 0;
            for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) if (sePisa({ map, x, y })) libres++;
            assert.ok(libres > 0, `${paso.id}: la zona está toda tapada`);
        }
    }
});

test("las siete Anclas salen de siete mazmorras distintas", () => {
    const conAncla = PASOS.flatMap((paso) => (paso.tipo === "mazmorra" ? [paso] : []));
    assert.deepEqual(conAncla.map((paso) => paso.ancla).sort(), Object.keys(ANCLAS).sort());
    for (const paso of conAncla) assert.ok(dungeons.some((def) => def.id === paso.mazmorra), `${paso.id}: no existe la mazmorra ${paso.mazmorra}`);
});

test("los premios nunca bajan de nivel ni pasan 10 menos que el máximo", () => {
    let nivel = 1;
    for (const evento of PASOS.flatMap(eventosDe)) {
        if (evento.tipo !== "premio" || !evento.nivelHasta) continue;
        assert.ok(evento.nivelHasta >= nivel, `de ${nivel} a ${evento.nivelHasta}`);
        nivel = evento.nivelHasta;
    }
    assert.equal(nivel, require("./dungeonSerie").NIVEL_TOPE);
});

test("las criaturas se acomodan al nivel del personaje, para abajo y para arriba", () => {
    let antes = 0;
    for (const nivel of [1, 5, 10, 20, 30, 50]) {
        const { vida, dano } = story.factorsFor({ level: nivel, idClase: 1, maxHp: 20 + nivel * 9 } as never, 30);
        assert.ok(vida > antes && dano > 0);
        assert.ok(nivel < 30 ? vida < 1 && dano < 1 : nivel === 30 ? vida === 1 && dano === 1 : vida > 1 && dano > 1, `nivel ${nivel}: ${vida} y ${dano}`);
        antes = vida;
    }
});

test("el título viaja con el clan sin taparlo", () => {
    assert.equal(story.clanConTitulo(undefined), "");
    assert.equal(story.clanConTitulo({ clan: "Los de Nix" }), "Los de Nix");
    assert.equal(story.clanConTitulo({ clan: "Los de Nix", tituloHistoria: "Sin Reflejo" }), "Los de Nix\nSin Reflejo");
    assert.equal(story.clanConTitulo({ tituloHistoria: "Sin Reflejo" }), "\nSin Reflejo");
});

test("los avisos del piso lastiman adentro y no afuera", () => {
    const circulo = { tipo: "circulo", x: 50, y: 50, r: 2 } as const;
    assert.ok(arena.dentro(circulo, { x: 52, y: 50 }));
    assert.ok(!arena.dentro(circulo, { x: 53, y: 50 }));
    const franja = { tipo: "rect", x1: 40, y1: 45, x2: 60, y2: 47 } as const;
    assert.ok(arena.dentro(franja, { x: 40, y: 47 }));
    assert.ok(!arena.dentro(franja, { x: 50, y: 48 }));
    const rayo = { tipo: "linea", x1: 50, y1: 40, x2: 50, y2: 60, ancho: 1 } as const;
    assert.ok(arena.dentro(rayo, { x: 50, y: 55 }));
    assert.ok(!arena.dentro(rayo, { x: 51, y: 55 }));
    assert.ok(!arena.dentro(rayo, { x: 50, y: 62 }));
});
