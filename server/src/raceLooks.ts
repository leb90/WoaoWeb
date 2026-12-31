// El aspecto de cada raza: seis caras y dos cuerpos por género, el que se ve sin ropa y el que se ve con la ropa de
// principiante. Todo sale del número de cara, así el cliente, la API y el server llegan a lo mismo sin guardar nada más:
//   puesto = (raza - 1) * 2 + (mujer ? 1 : 0)
//   caras  = 1000 + puesto * 10 (seis seguidas) ; cuerpos = 750 + puesto * 2 (sin ropa) y el siguiente (principiante)
// La misma cuenta está en api/src/lib/characterCreation.ts y frontend/lib/raceLooks.ts.
// Los personajes de antes pasan a la cara nueva más parecida (updatedHead) y con ella a los cuerpos nuevos.
//   npx tsx --test src/raceLooks.test.ts
export const RACE_FACES = 6;
const RACES = 12;
const FIRST_FACE = 1000;
const FIRST_BODY = 750;
const FACE_STEP = 10;

// Las caras de antes de las nuevas y la que le toca a cada una: la más parecida de su raza en pelo, piel y barba. Por puesto
// (hombre y mujer de cada raza): la primera cara vieja y, de ahí en adelante, qué cara nueva (0 a 5) va en su lugar.
const OLD_FACES: Array<[number, string]> = [
    [3, "010010500404332001405433303001043103104100040121013"], [70, "0330210321013"], // humano
    [101, "0441055151025100442"], [170, "50101441012"], // elfo
    [201, "4404444004404451"], [270, "10040040"], // elfo oscuro
    [301, "411111011110115"], [370, "2020"], // enano
    [401, "15444440051"], [470, "2153254"], // gnomo
    [601, "221212"], [607, "542"], // orco
    [505, "43533204"], [501, "254"], // vampiro
    [801, "0222"], [851, "032"], // abisario
    [705, "00424033"], [701, "3333"], // goblin
    [920, "3552"], [910, "5150"], // tauros
    [900, "5005"], [890, "2422"], // licántropo
    [860, "0441"], [880, "0315"], // no muerto
];
// Todas las que se pudieron elegir alguna vez al crear un personaje.
const OLD_FACE_RANGES = [
    [1, 82], [101, 122], [170, 180], [201, 221], [270, 279], [301, 319], [370, 379], [401, 418], [470, 479], [501, 512],
    [601, 609], [701, 712], [801, 804], [851, 853], [860, 863], [880, 883], [890, 893], [900, 903], [910, 913], [920, 923],
];
// Los cuerpos sin ropa de antes. El 210, 222, 259 y 260 venían del AO original y acá son otros gráficos.
const OLD_NAKED_BODIES = new Set([21, 32, 39, 40, 53, 60, 178, 210, 212, 215, 217, 222, 259, 260, 486, 488, 526, 527, 528, 529, 530, 531]);

type Looks = { idHead?: number | string; idLastHead?: number | string };
type Clothes = { anim?: number | string; newbie?: number | boolean | string };

function placeOfHead(headId: number): number {
    const place = Math.floor((headId - FIRST_FACE) / FACE_STEP);
    return headId >= FIRST_FACE && place < RACES * 2 ? place : -1;
}

/** Primera y última cara de una raza y un género. */
export function raceFaces(idRaza: number, female = false): [number, number] {
    const first = FIRST_FACE + ((idRaza - 1) * 2 + (female ? 1 : 0)) * FACE_STEP;
    return [first, first + RACE_FACES - 1];
}

/** La cara nueva que va en lugar de una de antes, de la raza y el género del personaje. Cualquier otra queda igual. */
export function updatedHead(headId: number, idRaza: number, female = false): number {
    if (!(idRaza >= 1 && idRaza <= RACES) || !OLD_FACE_RANGES.some(([from, to]) => headId >= from && headId <= to)) return headId;
    const [first, faces] = OLD_FACES[(idRaza - 1) * 2 + (female ? 1 : 0)];
    return raceFaces(idRaza, female)[0] + Number(faces[headId - first] ?? headId % RACE_FACES);
}

/** Si es un cuerpo sin ropa de los de antes. */
export function isOldNakedBody(bodyId: number): boolean {
    return OLD_NAKED_BODIES.has(bodyId);
}

/** Cuerpo sin ropa de una raza y un género. */
export function nakedBodyOfRace(idRaza: number, female = false): number {
    return nakedBodyOfHead(raceFaces(idRaza, female)[0]) ?? 0;
}

/** Cuerpo sin ropa que va con una cara nueva; null si la cara no es de un personaje. */
export function nakedBodyOfHead(headId: number): number | null {
    const place = placeOfHead(headId);
    return place < 0 ? null : FIRST_BODY + place * 2;
}

/** La cara del personaje aunque esté muerto (500) o navegando (0). */
export function ownHead(user: Looks): number {
    const head = Number(user.idHead ?? 0);
    return head > 0 && head !== 500 ? head : Number(user.idLastHead ?? 0);
}

/** Cuerpo que se dibuja con una ropa puesta: la de principiante se ve distinta en cada raza. */
export function clothedBody(user: Looks, clothes: Clothes): number {
    const naked = Number(clothes.newbie) ? nakedBodyOfHead(ownHead(user)) : null;
    return naked === null ? Number(clothes.anim ?? 0) : naked + 1;
}
