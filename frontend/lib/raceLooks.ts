// El aspecto de cada raza: seis caras y dos cuerpos por género, el que se ve sin ropa y el que se ve con la ropa de
// principiante. Todo sale del número de cara (la misma cuenta que server/src/raceLooks.ts y la API):
//   puesto = (raza - 1) * 2 + (mujer ? 1 : 0)
//   caras  = 1000 + puesto * 10 (seis seguidas) ; cuerpos = 750 + puesto * 2 (sin ropa) y el siguiente (principiante)
export type RaceLook = {
    /** Cuerpo sin ropa. */
    bodyId: number;
    /** Cuerpo con la ropa de principiante: así se empieza. */
    clothedBodyId: number;
    startHeadId: number;
    endHeadId: number;
};

const RACE_COUNT = 12;
const RACE_FACES = 6;
const FIRST_FACE = 1000;
const FIRST_BODY = 750;
const FACE_STEP = 10;

// Razas numeradas como en el server. Enano y gnomo son bajos; orco, abisario, goblin, tauros, licántropo y no muerto
// tienen otra silueta, así que la ropa se les adapta (components/game/rendering/armorWarp.ts).
const SMALL_RACES = [4, 5];
const RESHAPED_RACES = [6, 8, 9, 10, 11, 12];

function lookOf(raceId: number, female: boolean): RaceLook {
    const place = (raceId - 1) * 2 + (female ? 1 : 0);
    const bodyId = FIRST_BODY + place * 2;
    const startHeadId = FIRST_FACE + place * FACE_STEP;
    return { bodyId, clothedBodyId: bodyId + 1, startHeadId, endHeadId: startHeadId + RACE_FACES - 1 };
}

export function raceLooks(raceId: number): Record<"male" | "female", RaceLook> {
    return { male: lookOf(raceId, false), female: lookOf(raceId, true) };
}

/** Las caras de una raza, en orden. */
export function facesOf(look: RaceLook): number[] {
    return Array.from({ length: look.endHeadId - look.startHeadId + 1 }, (_, index) => look.startHeadId + index);
}

/** Cuerpo sin ropa que va con una cara nueva; null si la cara es de las de antes. */
export function newNakedBodyOfHead(headId: number): number | null {
    const place = Math.floor((headId - FIRST_FACE) / FACE_STEP);
    return headId >= FIRST_FACE && place < RACE_COUNT * 2 ? FIRST_BODY + place * 2 : null;
}

const nakedBodiesOf = (races: number[]) =>
    races.flatMap((race) => [lookOf(race, false).bodyId, lookOf(race, true).bodyId]);

export const NEW_NAKED_BODY_IDS = nakedBodiesOf(Array.from({ length: RACE_COUNT }, (_, index) => index + 1));
export const NEW_SMALL_BODY_IDS = nakedBodiesOf(SMALL_RACES);
export const NEW_RESHAPED_BODY_IDS = nakedBodiesOf(RESHAPED_RACES);
