// El botín de completar una mazmorra de la serie: una pieza de equipo que el personaje puede usar, acorde a su nivel. Sale de
// lo que ya existe en el mundo (lo que venden los comerciantes y lo que sueltan las criaturas): no inventa ítems nuevos ni
// reparte los de facción, sets, eventos o apariencias. En grupo salen mejores rarezas.
export {};

const vars = require("./vars");
const rarity = require("./itemRarity") as typeof import("./itemRarity");
const tierSets = require("./tierSets") as typeof import("./tierSets");

type Personaje = { idClase?: number; idRaza?: number; idGenero?: number; level?: number };
export type Botin = { idItem: number; rarity: number; nombre: string };

// Normal, Mejorado, Épico y Legendario, de a cien.
export const RAREZA_SOLO = [52, 39, 8, 1];
export const RAREZA_GRUPO = [22, 52, 22, 4];
const DE_FACCION = /armada|alianza|horda|caos|caótic|imperial|real\b/i;
const DE_EMPEZAR = /newbie/i;
const NIVEL_DE_LO_MEJOR = 48;
const MARGEN = 0.15;

let origen: unknown = null;
let piezas: number[] = [];

const poder = (obj: Record<string, any>) => Number(obj.maxHit ?? 0) + Number(obj.maxDef ?? 0) + Number(obj.magicDamageBonus ?? 0) * 1.5 + Number(obj.resistenciaMagica ?? 0) * 2;

// Todo el equipo común del mundo.
export function piezasDelMundo(): number[] {
    if (origen === vars.datNpc && piezas.length) return piezas;
    origen = vars.datNpc;
    const ids = new Set<number>();
    for (const [index, npc] of Object.entries(vars.datNpc ?? {}) as Array<[string, any]>) {
        if (Number(index) >= 9000 || !npc) continue;
        const lista = Number(npc.comercia) === 1 ? npc.objs : Number(npc.hostile) === 1 ? npc.drop : null;
        for (const entrada of Array.isArray(lista) ? lista : []) ids.add(Number(entrada?.item ?? 0));
    }
    piezas = [...ids].filter((id) => {
        const obj = vars.datObj?.[id];
        return obj && rarity.isRarityEligible(id) && !tierSets.isTierSetItem(id) && !obj.noSeCae && !obj.nonTradeable && Number(obj.valor ?? 0) > 1 && poder(obj) > 0 && !DE_FACCION.test(String(obj.name)) && !DE_EMPEZAR.test(String(obj.name));
    });
    return piezas;
}

function puedeUsar(user: Personaje, id: number): boolean {
    const obj = vars.datObj[id];
    if (Array.isArray(obj.clasesNoPermitidas) && obj.clasesNoPermitidas.includes(user.idClase)) return false;
    // El corte de la ropa solo está en el nombre: "(Altos)", "(Bajas)", "Vestido…"; "(Alto/as)" es para cualquiera.
    const mujer = user.idGenero === vars.genero?.mujer;
    if (Number(obj.objType) === 3 && (mujer ? /(Altos|Bajos)\)/ : /(Altas|Bajas)\)|mujer|vestido/i).test(String(obj.name))) return false;
    const { gnomo, enano, goblin } = vars.razas ?? {};
    const bajo = [gnomo, enano, goblin].includes(user.idRaza);
    return !require("./itemKinds").isRaceSizedBodyArmor(obj, id) || Boolean(obj.razaEnana) === bajo;
}

const grupoDe = (obj: Record<string, any>) => (Number(obj.objType) === 3 ? `3:${Number(obj.subtipo ?? 0)}` : String(obj.objType));

function sortearRareza(tabla: number[], random: () => number): number {
    let tiro = random() * tabla.reduce((suma, valor) => suma + valor, 0);
    for (let i = 0; i < tabla.length; i++) if ((tiro -= tabla[i]) < 0) return i;
    return 0;
}

export function botinPara(user: Personaje, enGrupo: boolean, random: () => number = Math.random): Botin | null {
    const porGrupo = new Map<string, number[]>();
    for (const id of piezasDelMundo()) {
        if (!puedeUsar(user, id)) continue;
        const grupo = grupoDe(vars.datObj[id]);
        porGrupo.set(grupo, [...(porGrupo.get(grupo) ?? []), id]);
    }
    const grupos = [...porGrupo.values()].filter((ids) => ids.length > 0);
    if (!grupos.length) return null;
    const ids = grupos[Math.floor(random() * grupos.length)];
    // Lo que le toca por nivel, medido contra lo mejor que puede usar de ese tipo (hay mucha más ropa de pueblo que armaduras):
    // cualquiera de las que andan cerca, o la más cercana.
    const mejor = Math.max(...ids.map((id) => poder(vars.datObj[id])));
    const leToca = mejor * Math.min(1, Number(user.level ?? 1) / NIVEL_DE_LO_MEJOR);
    const lejos = (id: number) => Math.abs(poder(vars.datObj[id]) - leToca);
    const cerca = ids.filter((id) => lejos(id) <= Math.max(1, mejor * MARGEN));
    const idItem = cerca.length ? cerca[Math.floor(random() * cerca.length)] : ids.reduce((una, otra) => (lejos(otra) < lejos(una) ? otra : una));
    return { idItem, rarity: sortearRareza(enGrupo ? RAREZA_GRUPO : RAREZA_SOLO, random), nombre: String(vars.datObj[idItem].name ?? "una pieza de equipo") };
}

module.exports = { botinPara, piezasDelMundo, RAREZA_SOLO, RAREZA_GRUPO };
