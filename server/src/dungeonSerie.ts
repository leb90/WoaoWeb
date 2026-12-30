// La serie de mazmorras: en qué orden se destraban, dónde está la entrada de cada una en el mundo, hasta qué nivel suben y
// cuánto se endurecen. Solo o en grupo es la misma mazmorra y cuenta igual para la Historia; cambia la dificultad:
// - solo: las criaturas se miden al nivel del que entra, para arriba y para abajo (también al repetirla);
// - en grupo (2 a 5): bastante más duras de lo que suman los jugadores, con criaturas de élite y jefes con sellos que se
//   rompen entre varios (dungeonGroup.ts).
import type { DungeonDef, NpcFactors } from "./dungeons";

export {};

const balance = require("./balance") as { MAX_EXP_LEVEL: number };
const getDungeons = () => require("./dungeons");

export type Estado = "cerrada" | "abierta" | "completada";
export type Progreso = { trofeos?: string[] };
type Nivelado = { level?: number; maxHp?: number };

// Con las mazmorras se llega hasta 10 niveles menos que el máximo del juego; el resto se hace en el mundo.
export const NIVEL_TOPE = balance.MAX_EXP_LEVEL - 10;

export function serie(): DungeonDef[] {
    return (getDungeons().loadDefinitions() as DungeonDef[]).filter((def) => def.orden).sort((a, b) => a.orden! - b.orden!);
}

export const enSerie = (def: Pick<DungeonDef, "orden"> | undefined): boolean => Boolean(def?.orden);

export function anteriorDe(def: Pick<DungeonDef, "orden">): DungeonDef | null {
    return def.orden ? (serie().find((otra) => otra.orden === def.orden! - 1) ?? null) : null;
}

export const completada = (def: Pick<DungeonDef, "trofeo">, progreso: Progreso): boolean => Boolean(def.trofeo && progreso.trofeos?.includes(def.trofeo.id));

export const nivelDeEntrada = (def: Pick<DungeonDef, "nivelEntrada" | "nivelMinimo">): number => Number(def.nivelEntrada ?? def.nivelMinimo ?? 1);

// El nombre adentro de una frase: "completar la Gruta del Abisal", "entrar al Santuario de las Máscaras".
const ARTICULOS: Record<string, string> = { Gruta: "la", Madriguera: "la", Caverna: "la", Fosas: "las", Santuario: "el", Torre: "la", Montaña: "la" };
export function enFrase(nombre: string, preposicion = ""): string {
    const articulo = ARTICULOS[nombre.split(" ")[0]];
    const conArticulo = articulo ? `${articulo} ${nombre}` : nombre.replace(/^La /, "la ");
    return `${preposicion} ${conArticulo}`.trim().replace(/^(a|de) el /, "$1l ");
}

// Por qué la puerta está cerrada para este personaje (null: se abre). Lo que se ganó queda abierto para siempre.
export function motivoCerrada(def: DungeonDef, progreso: Progreso, nivel: number): string | null {
    if (completada(def, progreso)) return null;
    const anterior = anteriorDe(def);
    if (anterior && !completada(anterior, progreso)) return `Primero tenés que completar ${enFrase(anterior.nombre)}.`;
    if (nivel < nivelDeEntrada(def)) return `Necesitás nivel ${nivelDeEntrada(def)} para entrar ${enFrase(def.nombre, "a")}.`;
    return null;
}

export function estadoDe(def: DungeonDef, progreso: Progreso, nivel: number): Estado {
    if (completada(def, progreso)) return "completada";
    return motivoCerrada(def, progreso, nivel) ? "cerrada" : "abierta";
}

// --- Dificultad ---

const acotar = (valor: number, min: number, max: number) => Math.max(min, Math.min(max, valor));

// La vida de las criaturas según lo que pega alguien de ese nivel, y el daño según la vida que tiene. El 4 es lo que ya se
// pega al empezar; 20 + 9 por nivel, la vida de un personaje común.
export function factoresSolo(user: Nivelado, nivelDelLugar: number): NpcFactors {
    const nivel = acotar(Number(user.level ?? 1), 1, balance.MAX_EXP_LEVEL);
    const base = Math.max(1, nivelDelLugar);
    const vidaEsperada = 20 + base * 9;
    const vida = acotar((nivel + 4) / (base + 4), 0.12, 6);
    const dano = acotar(Number(user.maxHp ?? vidaEsperada) / vidaEsperada, 0.1, 6);
    return { vida, dano, exp: Math.min(vida, 2) };
}

const GRUPO_VIDA = 1.3;
const GRUPO_DANO = 1.35;
const GRUPO_DANO_EXTRA = 0.1;

// En grupo cada uno tiene que hacer más que solo: la vida crece un 30 % por encima de lo que suman y los golpes duelen más.
export function factoresGrupo(users: Nivelado[], nivelDelLugar: number, cantidad = users.length): NpcFactors {
    const solos = (users.length ? users : [{}]).map((user) => factoresSolo(user, nivelDelLugar));
    const promedio = (que: "vida" | "dano") => solos.reduce((suma, factores) => suma + factores[que], 0) / solos.length;
    const n = acotar(cantidad, 1, 5);
    const vida = promedio("vida") * GRUPO_VIDA * n;
    return { vida, dano: promedio("dano") * (GRUPO_DANO + GRUPO_DANO_EXTRA * (n - 1)), exp: Math.min(promedio("vida"), 2) * GRUPO_VIDA * n };
}

// Los jefes que caen a tantos golpes (no por la vida): cuántos golpes más aguantan contra un grupo.
export const golpesDeMas = (cantidad: number): number => (cantidad > 1 ? 1 + 0.4 * (cantidad - 1) : 1);

// --- Lo que deja completar una mazmorra ---

// Parte de un nivel entero que da repetirla. No depende del multiplicador de experiencia del server.
export const REPETIR_SOLO = 0.12;
export const REPETIR_GRUPO = 0.2;

export type Recompensa = { subeHasta: number; exp: number };

export function recompensaDe(def: Pick<DungeonDef, "sube">, user: { level?: number; expNextLevel?: number }, primera: boolean, enGrupo: boolean): Recompensa {
    const nivel = Number(user.level ?? 1);
    if (primera && nivel < Math.min(Number(def.sube ?? 0), NIVEL_TOPE)) return { subeHasta: Math.min(Number(def.sube), NIVEL_TOPE), exp: 0 };
    if (nivel >= NIVEL_TOPE) return { subeHasta: 0, exp: 0 };
    return { subeHasta: 0, exp: Math.round(Number(user.expNextLevel ?? 0) * (enGrupo ? REPETIR_GRUPO : REPETIR_SOLO)) };
}

module.exports = {
    NIVEL_TOPE,
    enFrase,
    serie,
    enSerie,
    anteriorDe,
    completada,
    nivelDeEntrada,
    motivoCerrada,
    estadoDe,
    factoresSolo,
    factoresGrupo,
    golpesDeMas,
    recompensaDe,
    REPETIR_SOLO,
    REPETIR_GRUPO,
};
