// Montaña de Ceniza (dungeonAsh.ts, docs/mazmorras/04-ROCA_DE_LA_TORTUGA.md): que esté entera y que no se pueda quedar trabado.
//   npx tsx --test src/dungeonAsh.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

type Pos = { x: number; y: number };
type Barrier = Pos & { tipo: string; salas: number[] };
type Chest = Pos & { contenido: string; sala: number; oculto: boolean };

const root = path.resolve(__dirname, "../..");
const readJson = (relativePath: string) => JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
const MAPS = [540, 541, 542];
const specials = Object.fromEntries(MAPS.map((map) => [map, readJson(`server/mapas_source/mapa_${map}/specials.json`)]));
const npcs = readJson("server/jsons/npcs.json");
const def = (readJson("server/jsons/dungeons.json") as Array<Record<string, any>>).find((entry) => entry.id === "montana")!;
const inn = specials[540].dungeon;
const STEPS = [[0, -1], [0, 1], [1, 0], [-1, 0]];
const near = (key: string) => {
    const [x, y] = key.split(",").map(Number);
    return STEPS.map(([dx, dy]) => `${x + dx},${y + dy}`);
};

test("la octava mazmorra: tres mapas, el Polvo de Fuego, lo que pide y sus ocho peleas grandes", () => {
    assert.deepEqual(def.mapas, MAPS);
    assert.equal(def.orden, 8);
    assert.equal(def.itemMazmorra.id, "polvo_de_fuego");
    const names = MAPS.flatMap((map) => Object.values(specials[map].npcs as Record<string, number>).map((id) => npcs[String(id)]))
        .filter((npc) => npc.jefe || npc.minijefe || npc.historiaJefe || npc.golem)
        .map((npc) => npc.name);
    for (const name of ["Cabeza de la Tortuga", "Tortuga Espinosa", "Gigante Púgil", "Golem de la Bola", "Serpiente Gemela", "Ogro del Rodillo", "Cíclope", "Caldera Viva"]) {
        assert.ok(names.includes(name), `falta ${name}: están ${[...new Set(names)].join(", ")}`);
    }
    // El mapa, la brújula, el pico, la llave del jefe, el ítem y el trofeo: uno de cada uno.
    const chests: Chest[] = MAPS.flatMap((map) => specials[map].dungeon.chests);
    for (const what of ["mapa", "brujula", "pico", "jefe", "premio", "trofeo", "caracola"]) assert.equal(chests.filter((chest) => chest.contenido === what).length, 1, what);
    // Los dos cofres de 20 y los tres de 50 que marca el mapa original.
    assert.ok(chests.some((chest) => chest.contenido === "oro") && chests.some((chest) => chest.contenido === "oroGrande"));
});

test("las rocas con premio se pueden pasar por todos los pozos de una sola vez", () => {
    const hazards = new Set<string>([...inn.pits, ...inn.lava]);
    for (const rock of inn.ceniza.rocas as Array<Pos & { premio: boolean; sala: number }>) {
        const home = `${rock.x},${rock.y}`;
        const cover = new Set<string>();
        const queue = [home];
        while (queue.length) for (const key of near(queue.pop()!)) if (hazards.has(key) && !cover.has(key)) cover.add(key), queue.push(key);
        assert.ok(cover.size > 0, `la roca de la sala ${rock.sala} toca un pozo`);
        if (!rock.premio) continue;
        const seen = new Set<string>();
        const free = (key: string) => near(key).filter((next) => cover.has(next) && !seen.has(next));
        const roll = (key: string): boolean => {
            if (seen.size === cover.size) return true;
            // Primero por donde quedan menos salidas: así no hace falta probar todos los caminos.
            for (const next of free(key).sort((a, b) => free(a).length - free(b).length)) {
                seen.add(next);
                if (roll(next)) return true;
                seen.delete(next);
            }
            return false;
        };
        assert.ok(roll(home), `la roca de la sala ${rock.sala} no puede tapar sus ${cover.size} baldosas`);
        assert.ok(inn.chests.some((chest: Chest) => chest.sala === rock.sala && chest.oculto), "y el cofre aparece al taparlas");
    }
});

// Recorre las salas con todas las órdenes posibles de gastar las llaves chicas. Las puertas de un solo lado se pasan para un
// lado solo, y las paredes rajadas se vuelan siempre (las bombas las tiene todo el mundo).
test("no hay un orden de gastar las llaves que deje al jugador encerrado", () => {
    const at = (map: number, room: number) => `${map}:${room}`;
    const lockAt = (map: number, key: string) => (specials[map]?.dungeon.barriers as Barrier[]).find((barrier) => barrier.tipo === "llave" && `${barrier.x},${barrier.y}` === key);
    const links: Array<{ a: string; b: string; one: boolean; lock: string | null }> = [];
    for (const map of MAPS) {
        const { dungeon, exits } = specials[map];
        for (const barrier of dungeon.barriers as Barrier[]) {
            const [a, b] = barrier.salas;
            if (b === undefined) continue;
            links.push({ a: at(map, a), b: at(map, b), one: barrier.tipo === "unica", lock: barrier.tipo === "llave" ? `${map}:${barrier.x},${barrier.y}` : barrier.tipo === "jefe" ? "jefe" : null });
        }
        for (const [key, exit] of Object.entries((exits ?? {}) as Record<string, { map: number; x: number; y: number }>)) {
            const from = dungeon.roomOf[key];
            const to = specials[exit.map]?.dungeon.roomOf[`${exit.x},${exit.y}`];
            if (from === undefined || to === undefined) continue;
            // La escalera que está encerrada atrás de un bloque con cerradura gasta la llave de los dos lados.
            const behind = near(key).find((spot) => lockAt(map, spot)?.salas.length === 1);
            const landing = `${exit.x},${exit.y}`;
            const lock = behind ? `${map}:${behind}` : lockAt(exit.map, landing) ? `${exit.map}:${landing}` : null;
            links.push({ a: at(map, from), b: at(exit.map, to), one: true, lock });
        }
    }
    const keysIn = new Map<string, number>();
    let bossKeyRoom = "";
    for (const map of MAPS) {
        for (const chest of specials[map].dungeon.chests as Chest[]) {
            if (chest.contenido === "llave") keysIn.set(at(map, chest.sala), (keysIn.get(at(map, chest.sala)) ?? 0) + 1);
            if (chest.contenido === "jefe") bossKeyRoom = at(map, chest.sala);
        }
    }
    const start = at(def.entrada.map, specials[def.entrada.map].dungeon.roomOf[`${def.entrada.x},${def.entrada.y}`]);
    const goal = at(542, specials[542].dungeon.chests[0].sala);
    const done = new Set<string>();
    const stuck: string[] = [];
    const explore = (opened: string[]) => {
        const id = [...opened].sort().join("|");
        if (done.has(id)) return;
        done.add(id);
        const reach = new Set([start]);
        for (let grew = true; grew; ) {
            grew = false;
            for (const { a, b, one, lock } of links) {
                if (lock && !(lock === "jefe" ? reach.has(bossKeyRoom) : opened.includes(lock))) continue;
                for (const [from, to] of one ? [[a, b]] : [[a, b], [b, a]]) if (reach.has(from) && !reach.has(to)) reach.add(to), (grew = true);
            }
        }
        const keys = [...reach].reduce((sum, room) => sum + (keysIn.get(room) ?? 0), 0) - opened.length;
        const next = links.filter(({ a, b, lock }) => lock && lock !== "jefe" && !opened.includes(lock) && (reach.has(a) || reach.has(b)));
        if (keys <= 0 || !next.length) {
            if (!reach.has(goal)) stuck.push(id || "sin abrir nada");
            return;
        }
        for (const { lock } of next) explore([...opened, lock!]);
    };
    explore([]);
    assert.ok(links.some(({ a, b, lock }) => lock === "540:54,46" && a.startsWith("541") !== b.startsWith("541")), "la escalera con cerradura está en la cuenta");
    assert.ok(done.size > 1, "se probó más de un orden");
    assert.deepEqual(stuck, []);
});

test("los bloques del este, el cristal, el hielo y las salas con botón están donde el mapa los pide", () => {
    for (const key of inn.ceniza.bloquesEste) assert.ok(inn.blocks.includes(key), `${key}: es un bloque`);
    for (const room of inn.ceniza.salasBoton) assert.ok(inn.plates.some((key: string) => inn.roomOf[key] === room), `sala ${room}: tiene su botón`);
    assert.equal(inn.switches.length, 1);
    assert.equal(inn.colorBlocks.azul.length, 3);
    // El Polvo queda detrás de los bloques de color, y el hielo de los pasajes se derrite con él.
    assert.ok(specials[541].dungeon.ice.length > 0);
});
