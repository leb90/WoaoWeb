// Cómo se pasan los personajes de antes a las caras y los cuerpos nuevos de su raza. La numeración está explicada en
// server/src/raceLooks.ts, que tiene la misma tabla (raceLooks.test.ts controla que sean iguales).
const RACE_FACES = 6;
const RACES = 12;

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

// Las ropas de principiante: con ellas puestas se ve el segundo cuerpo de la raza.
export const STARTER_CLOTHES = [45, 463, 464, 465, 466, 736, 737];
// Los cuerpos sin ropa: los de antes y los de las caras nuevas (750 a 797).
export const NAKED_BODIES = [
    0, 21, 32, 39, 40, 53, 60, 178, 210, 212, 215, 217, 222, 259, 260, 486, 488, 526, 527, 528, 529, 530, 531,
    ...Array.from({ length: 48 }, (_, index) => 750 + index),
];

/** La cara nueva que va en lugar de una de antes, de la raza y el género del personaje. Cualquier otra queda igual. */
export function updatedHead(headId: number, raceId: number, female = false): number {
    if (!(raceId >= 1 && raceId <= RACES) || !OLD_FACE_RANGES.some(([from, to]) => headId >= from && headId <= to)) return headId;
    const place = (raceId - 1) * 2 + (female ? 1 : 0);
    const [first, faces] = OLD_FACES[place];
    return 1000 + place * 10 + Number(faces[headId - first] ?? headId % RACE_FACES);
}

/** Todas las caras de antes. */
export function oldHeads(): number[] {
    return OLD_FACE_RANGES.flatMap(([from, to]) => Array.from({ length: to - from + 1 }, (_, index) => from + index));
}
