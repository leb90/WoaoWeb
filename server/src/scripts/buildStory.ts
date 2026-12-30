// Las criaturas y los personajes del modo Historia (story.ts) en npcs.json (server y api) y en las copias del cliente. Los
// mapas de la historia se arman como los de las mazmorras (buildDungeonMaps.ts, planos en server/mazmorras/h_*).
//   pnpm --dir server exec tsx src/scripts/buildStory.ts
import fs from "node:fs";
import path from "node:path";
import { NPC, nombreDe } from "../storyContent";

const ROOT = path.resolve(__dirname, "../../..");

type Template = Record<string, unknown>;
const BASE: Template = {
    npcType: 0,
    idHead: 0,
    idBody: 1,
    movement: 0,
    aguaValida: 0,
    exp: 0,
    gold: 0,
    hp: 1,
    maxHp: 1,
    minHit: 0,
    maxHit: 0,
    def: 0,
    poderAtaque: 0,
    poderEvasion: 0,
    magicResistance: 0,
    magicDef: 0,
    defM: 0,
    snd1: 0,
    snd2: 0,
    soundClose: 0,
    objs: [],
    drop: [],
    desc: "",
    spells: [],
    hostile: 0,
    comercia: 0,
    attackable: 0,
    tierraInvalida: 0,
};

// Los que hablan: no se atacan y no se mueven.
const gente = (clave: keyof typeof NPC, idBody: number, idHead = 0): [number, Template] => [NPC[clave], { ...BASE, name: nombreDe(clave), etiqueta: nombreDe(clave), idBody, idHead }];
// Los que pelean: pensados para nivel 15 (story.ts los ajusta al personaje).
const criatura = (clave: keyof typeof NPC, name: string, changes: Template): [number, Template] => [
    NPC[clave],
    { ...BASE, name, movement: 3, hostile: 1, attackable: 1, hp: 260, maxHp: 260, minHit: 12, maxHit: 20, exp: 220, gold: 8, def: 4, poderAtaque: 55, poderEvasion: 30, ...changes },
];
// Los jefes: "historiaJefe" dice qué pelea tiene (storyBosses.ts).
const jefe = (clave: keyof typeof NPC, name: string, idBody: number, changes: Template = {}): [number, Template] => [
    NPC[clave],
    { ...BASE, name, idBody, movement: 1, hostile: 1, attackable: 1, hp: 1000, maxHp: 1000, minHit: 1, maxHit: 1, historiaJefe: clave, jefe: true, ...changes },
];

const templates = new Map<number, Template>([
    gente("ramona", 19),
    gente("lila", 60, 471),
    gente("dorian", 49, 16),
    gente("caminante", 251),
    gente("ines", 80, 72),
    gente("aurelio", 5, 6),
    gente("beatriz", 80, 73),
    gente("rendo", 35, 22),
    gente("ulises", 33),
    gente("zahir", 22, 11),
    gente("ben", 3, 4),
    gente("inigo", 3, 3),
    gente("ninera", 34),
    gente("tadeo", 3, 9),
    criatura("apagado", "Apagado", { idBody: 603, desc: "Tiene la cara de alguien del pueblo, pero no hay nadie adentro." }),
    criatura("reflejoRoto", "Reflejo roto", { idBody: 604, hp: 620, maxHp: 620, minHit: 16, maxHit: 26, exp: 700, desc: "Lo que salió del vidrio. Pega con la mano equivocada." }),
    criatura("momiaNegra", "Guardia de arena negra", { idBody: 605, hp: 340, maxHp: 340, minHit: 16, maxHit: 24, exp: 420, desc: "Arena con forma de soldado." }),
    criatura("eco", "Eco", { idBody: 606, hp: 320, maxHp: 320, minHit: 16, maxHit: 26, exp: 420, poderEvasion: 40, desc: "El reflejo de un vecino que nadie se asomó a buscar." }),
    criatura("ecoArquero", "Eco vigía", { idBody: 607, hp: 260, maxHp: 260, minHit: 14, maxHit: 22, exp: 420, poderEvasion: 45, desc: "Mira desde las ventanas encendidas." }),
    jefe("sepulturero", "Sepulturero Doble", 608, { hp: 2600, maxHp: 2600, desc: "Teodoro, el sepulturero. Uno de los dos." }),
    jefe("sepultureroReflejo", "Sepulturero Doble", 609, { hp: 2600, maxHp: 2600, desc: "Teodoro, el sepulturero. El otro." }),
    jefe("duquesa", "Duquesa de Vidrio", 610, { hp: 3000, maxHp: 3000, desc: "Se ríe con un ruido de copas." }),
    jefe("esquirla", "Esquirla de la Duquesa", 611, { hp: 3000, maxHp: 3000, desc: "Un pedazo de la Duquesa. No tiene sombra." }),
    jefe("faraon", "Faraón de Arena Negra", 612, { hp: 4200, maxHp: 4200, desc: "Hace tres mil años que no duerme." }),
    jefe("nairod", "Nairod", 613, { hp: 2000, maxHp: 2000, desc: "Dorian, leído al revés." }),
    jefe("reflejo", "Tu reflejo", 21, { hp: 2600, maxHp: 2600, desc: "Sos vos." }),
    jefe("coloso", "Coloso de Xin", 614, { hp: 4200, maxHp: 4200, desc: "Una ciudad con brazos." }),
    jefe("dragon", "Nairod, el Dragón del Reverso", 615, { hp: 4500, maxHp: 4500, desc: "Lo que queda de alguien que nunca se vio." }),
    jefe("abisal", "Abisal", 827, { hp: 2800, maxHp: 2800, aguaValida: 1, tierraInvalida: 1, exp: 15000, gold: 550, desc: "El dueño del fondo. Es todo dientes, menos el farol." }),
    criatura("espejo", "Espejo de pie", { idBody: 634, movement: 1, hp: 240, maxHp: 240, exp: 0, gold: 0, poderEvasion: 0, def: 0, historiaJefe: "espejo", desc: "Te mira alguien que no sos vos." }),
]);

for (const file of ["server/jsons/npcs.json", "api/src/jsons/npcs.json"]) {
    const fullPath = path.join(ROOT, file);
    const raw = fs.readFileSync(fullPath, "utf8");
    const npcs = JSON.parse(raw);
    for (const [id, template] of templates) npcs[String(id)] = template;
    fs.writeFileSync(fullPath, `${JSON.stringify(npcs)}${raw.endsWith("\n") ? "\n" : ""}`, "utf8");
}
const CLIENT_FIELDS = ["name", "idHead", "idBody", "exp", "gold", "hp", "maxHp", "minHit", "maxHit", "def", "poderAtaque", "poderEvasion", "desc"];
for (const file of ["frontend/public/init/npcs.json", "frontend/public/init/npcs_optimized.json"]) {
    const fullPath = path.join(ROOT, file);
    const raw = fs.readFileSync(fullPath, "utf8");
    const npcs = JSON.parse(raw);
    for (const [id, template] of templates) npcs[String(id)] = Object.fromEntries(CLIENT_FIELDS.map((field) => [field, template[field]]));
    fs.writeFileSync(fullPath, `${JSON.stringify(npcs)}${raw.endsWith("\n") ? "\n" : ""}`, "utf8");
}
console.log(`historia: ${templates.size} criaturas y personajes (${Math.min(...templates.keys())} a ${Math.max(...templates.keys())})`);
