// El aspecto de cada raza: seis caras y dos cuerpos por género, el que se ve sin ropa y el que se ve con la ropa de
// principiante. Todo sale del número de cara, así el cliente, la API y el server llegan a lo mismo sin guardar nada más:
//   puesto = (raza - 1) * 2 + (mujer ? 1 : 0)
//   caras  = 1000 + puesto * 10 (seis seguidas) ; cuerpos = 750 + puesto * 2 (sin ropa) y el siguiente (principiante)
// La misma cuenta está en api/src/lib/characterCreation.ts y frontend/lib/raceLooks.ts.
// Las caras de antes (números menores que 1000) siguen andando, con sus cuerpos de siempre.
//   npx tsx --test src/raceLooks.test.ts
export const RACE_FACES = 6;
const RACES = 12;
const FIRST_FACE = 1000;
const FIRST_BODY = 750;
const FACE_STEP = 10;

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

/** Cuerpo sin ropa que va con una cara nueva; null si la cara es de las de antes. */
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
