// El guion del modo Historia ("El Reverso"): los lugares, los personajes y los pasos de los tres actos. Es solo texto y
// datos; lo que pasa con ellos está en story.ts y los jefes en storyBosses.ts.
import type { DungeonDef } from "./dungeons";

export type Linea = { quien: string; texto: string };
export type Opcion = { id: string; texto: string };
export type Dialogo = { lineas: Linea[]; opciones?: Opcion[] };
export type Punto = { map: number; x: number; y: number };
export type Zona = { map: number; x1: number; y1: number; x2: number; y2: number };

export type Evento =
    | { tipo: "dialogo"; dialogo: Dialogo }
    | { tipo: "cinematica"; id: string }
    | { tipo: "acto"; acto: number }
    | { tipo: "viajar"; lugar: string; en?: Punto }
    // Sube hasta ese nivel (si tiene menos) y suma oro. Se cobra una sola vez por personaje.
    | { tipo: "premio"; nivelHasta?: number; oro?: number }
    | { tipo: "aviso"; texto: string }
    // La puerta del final: entrar ya, solo, o ir a buscar al grupo.
    | { tipo: "final"; dialogo: Dialogo; lugar: string }
    | { tipo: "fin" };

export type Personaje = {
    clave: string;
    npc: number;
    en: Punto;
    // Primer y último paso en los que está (sin "hasta", hasta el final).
    desde: string;
    hasta?: string;
    // Lo que dice cuando no es parte del objetivo; "antes" de que le toque y "despues" de terminar la Historia.
    charla?: string[];
    antes?: string[];
    despues?: string[];
    // En la ciudad del mundo: un vecino lo ven todos siempre; los demás, solo quien está entre "desde" y "hasta".
    vecino?: true;
    // Solo está en la copia de los pasos con "aparte".
    soloAparte?: true;
    // Ofrece llevar hasta el lugar donde sigue la Historia.
    lleva?: Dialogo;
};

export type Lugar = DungeonDef & {
    historia: true;
    // Un "pueblo" es una ciudad del mundo: sus personajes están ahí, entre los demás jugadores. Los otros lugares (y los
    // pasos con "aparte" de un pueblo) son una copia para uno solo.
    // Cómo se ve: de noche, con la grieta abierta o del otro lado (el cliente le pone luz y ceniza).
    ambiente?: "noche" | "grieta" | "reverso" | "arena";
    personajes?: Personaje[];
};

export type Paso = {
    id: string;
    acto: 1 | 2 | 3;
    lugar: string;
    objetivo: string;
    // Pasa en la ciudad, pero en una copia para uno solo (peleas y decisiones que cambian quién está).
    aparte?: true;
    // Con quién hay que hablar o adónde ir: el cliente lo marca.
    marca?: { personaje: string } | { punto: Punto };
    al_empezar?: Evento[];
    al_terminar?: Evento[];
} & (
    | { tipo: "hablar"; con: string; dialogo: Dialogo }
    // "abre": la sala que ya tiene que estar abierta al retomar desde acá.
    | { tipo: "llegar"; zona: Zona; abre?: number }
    | { tipo: "matar"; npc: number; cantidad: number; en: Punto[] }
    // Se habla con alguien, se va a la entrada de la mazmorra (está en el mundo: se entra solo o en grupo) y se termina al
    // llevarle el Ancla. "entrega": lo que dice al recibirla.
    | { tipo: "mazmorra"; mazmorra: string; ancla: string; con: string; dialogo: Dialogo; otraVez: Dialogo; entrega?: Dialogo; adentro: string }
    // "arena": una baldosa de la sala donde se pelea.
    | { tipo: "jefe"; jefe: string; arena: Punto }
    // Hablar con varios y decidir quién es un reflejo.
    | { tipo: "descubrir"; falsos: string[]; sospechosos: Record<string, { dialogo: Dialogo; acusado: Dialogo; perdonado: Dialogo }>; enemigo: number }
    // Hablar con todos, en cualquier orden (se van al salvarlos).
    | { tipo: "rescatar"; quienes: Record<string, Dialogo>; guardias: number; porVecino: number }
    | { tipo: "faroles"; cantidad: number; sala: number }
);

// Las criaturas y personajes de la historia (los crea scripts/buildStory.ts en npcs.json).
export const NPC = {
    ramona: 9850,
    lila: 9851,
    dorian: 9852,
    caminante: 9853,
    ines: 9854,
    aurelio: 9855,
    beatriz: 9856,
    rendo: 9857,
    ulises: 9858,
    zahir: 9859,
    ben: 9860,
    inigo: 9861,
    ninera: 9862,
    apagado: 9865,
    reflejoRoto: 9866,
    momiaNegra: 9867,
    eco: 9868,
    ecoArquero: 9869,
    sepulturero: 9870,
    sepultureroReflejo: 9871,
    duquesa: 9872,
    esquirla: 9873,
    faraon: 9874,
    nairod: 9875,
    reflejo: 9876,
    coloso: 9877,
    dragon: 9878,
    abisal: 9879,
    espejo: 9886,
    tadeo: 9887,
} as const;

const d = (quien: string, texto: string): Linea => ({ quien, texto });
const habla = (...lineas: Linea[]): Evento => ({ tipo: "dialogo", dialogo: { lineas } });
const viajar = (lugar: string, en?: Punto): Evento => ({ tipo: "viajar", lugar, ...(en ? { en } : {}) });
// En el Reverso se usan las herramientas de las mazmorras: a quien no tenga alguna, se la prestan mientras esté ahí.
const PRESTADOS = ["pluma", "botas_de_pegaso", "gancho", "pulsera", "campo_de_proteccion", "patas_de_rana"];
const premio = (nivelHasta: number, oro: number): Evento => ({ tipo: "premio", nivelHasta, oro });

export const ACTOS: Record<number, { nombre: string; bajada: string }> = {
    1: { nombre: "Los que no se reflejan", bajada: "Acto I · Ullathorpe" },
    2: { nombre: "La pared", bajada: "Acto II · Banderbill, el desierto y Nix" },
    3: { nombre: "Xin", bajada: "Acto III · El Reverso" },
};

export const ANCLAS: Record<string, string> = {
    gruta: "Ancla del Agua",
    cueva: "Ancla de la Tierra",
    botella: "Ancla del Humo",
    caverna: "Ancla del Hierro",
    fauces: "Ancla de la Marea",
    rostro: "Ancla del Rostro",
    torre: "Ancla de la Tormenta",
    montana: "Ancla del Fuego",
};

const NOMBRES: Record<string, string> = {
    ramona: "Ramona",
    lila: "Lila",
    dorian: "Dorian",
    caminante: "El Caminante",
    ines: "Inés",
    aurelio: "Conde Aurelio",
    beatriz: "Doña Beatriz",
    rendo: "Capitán Rendo",
    ulises: "Ulises",
    zahir: "Zahir",
    ben: "Ben",
    inigo: "Inigo",
    ninera: "La niñera",
    tadeo: "Tadeo, el cochero",
    sepulturero: "El Sepulturero",
    duquesa: "La Duquesa",
    faraon: "El Faraón",
    nairod: "Nairod",
    vos: "Vos",
};
export const nombreDe = (clave: string) => NOMBRES[clave] ?? "";

const musica = (carpeta: string, pelea: "agua" | "cueva" | "ruinas" | "torre") => ({
    pistas: [1, 2, 3].map((n) => `/music/mazmorras/${carpeta}/${n}.mp3`),
    pelea: `/music/combate/sala-${pelea}.mp3`,
    combate: `/music/mazmorras/${carpeta}/combate.mp3`,
});
const MUSICA_DE_XIN = { pistas: ["/music/combate/xin.mp3"], pelea: "/music/combate/sala-torre.mp3", combate: "/music/combate/nairod.mp3" };
const lugar = (id: string, nombre: string, extra: Partial<Lugar> & Pick<Lugar, "entrada">): Lugar => ({
    id,
    nombre,
    historia: true,
    maxJugadores: 1,
    mapas: [],
    salidas: [],
    regreso: { map: 1, x: 51, y: 51 },
    ...extra,
});

export const LUGARES: Lugar[] = [
    // Donde aparecen los personajes nuevos: el que cuenta que en Ullathorpe pasa algo.
    lugar("h_inicio", "Newbie Dungeon", {
        mapasMundo: [37],
        pueblo: true,
        entrada: { map: 37, x: 77, y: 88 },
        personajes: [
            {
                clave: "tadeo",
                npc: NPC.tadeo,
                en: { map: 37, x: 75, y: 86 },
                desde: "i_ramona",
                vecino: true,
                lleva: {
                    lineas: [
                        d("tadeo", "Voy y vengo de Ullathorpe con el carro. Últimamente vuelvo vacío: la gente no se quiere subir. Dicen que ya viajaron."),
                        d("tadeo", "Ramona, la de la posada, paga bien al que se anime a mirar qué pasa con el agua del pueblo. ¿Te llevo?"),
                    ],
                    opciones: [
                        { id: "vamos", texto: "Llevame a Ullathorpe" },
                        { id: "despues", texto: "Ahora no" },
                    ],
                },
            },
        ],
    }),
    lugar("h_ullathorpe", "Ullathorpe", {
        mapasMundo: [1],
        pueblo: true,
        ambiente: "noche",
        entrada: { map: 1, x: 52, y: 50 },
        personajes: [
            {
                clave: "ramona",
                npc: NPC.ramona,
                en: { map: 1, x: 53, y: 47 },
                desde: "i_ramona",
                vecino: true,
                despues: ["Anoche dormimos todos. Hasta Lila.", "Te guardé la pieza. La de la ventana que no da al agua."],
                charla: ["Si vas al agua, no te quedes mirando mucho.", "Tengo la posada llena y no duerme nadie."],
            },
            {
                clave: "lila",
                npc: NPC.lila,
                en: { map: 1, x: 44, y: 53 },
                desde: "i_ramona",
                vecino: true,
                despues: ["Ahora ella levanta la mano cuando la levanto yo. ¿Y el tuyo?", "Te busqué en la fuente. No estabas. Pero te saludaron."],
                charla: ["La del agua no soy yo. Yo parpadeo.", "¿Vos te viste hoy?"],
            },
            {
                clave: "dorian",
                npc: NPC.dorian,
                en: { map: 1, x: 57, y: 50 },
                desde: "i_dorian",
                hasta: "i_caminante",
                charla: ["Tomate tu tiempo. Las cosas viejas saben esperar.", "Siempre me dicen que sonrío antes de tiempo. Manías de bibliotecario."],
            },
        ],
    }),
    lugar("h_cripta", "Cripta de Ullathorpe", {
        mapas: [592],
        entrada: { map: 592, x: 50, y: 83 },
        musica: musica("botella", "cueva"),
        personajes: [{ clave: "caminante", npc: NPC.caminante, en: { map: 592, x: 50, y: 30 }, desde: "i_caminante", hasta: "i_caminante" }],
    }),
    lugar("h_banderbill", "Banderbill", {
        mapasMundo: [59],
        pueblo: true,
        entrada: { map: 59, x: 46, y: 50 },
        personajes: [
            {
                clave: "ines",
                npc: NPC.ines,
                en: { map: 59, x: 49, y: 48 },
                desde: "ii_ines",
                vecino: true,
                antes: ["Estoy ocupada. Alguien compró todos los trapos de la ciudad y nadie me dice para qué."],
                despues: ["Destaparon los vidrios. Lloraron un rato y después se peinaron."],
                charla: ["Un vidrio no miente. Por eso los taparon todos.", "Fijate en las manos. Siempre en las manos."],
            },
            { clave: "aurelio", npc: NPC.aurelio, en: { map: 59, x: 57, y: 50 }, desde: "ii_nobles", hasta: "ii_nobles", soloAparte: true },
            { clave: "beatriz", npc: NPC.beatriz, en: { map: 59, x: 45, y: 57 }, desde: "ii_nobles", vecino: true, antes: ["Mi hermano está cambiado. Será el calor."], charla: ["Mi hermano volvió zurdo. Y yo le serví la cena."] },
            { clave: "rendo", npc: NPC.rendo, en: { map: 59, x: 37, y: 49 }, desde: "ii_nobles", hasta: "ii_nobles", soloAparte: true },
            { clave: "ulises", npc: NPC.ulises, en: { map: 59, x: 47, y: 38 }, desde: "ii_nobles", vecino: true, antes: ["Vendo espejos. Vendía. ¿Vos sabés de alguien que quiera uno?"], charla: ["Vendo espejos a mitad de precio. No me los compra nadie."] },
            {
                clave: "dorian",
                npc: NPC.dorian,
                en: { map: 59, x: 54, y: 47 },
                desde: "ii_gruta",
                hasta: "ii_salon",
                charla: ["Vine apenas supe. Los libros pueden quedarse solos unos días."],
            },
        ],
    }),
    lugar("h_salon", "Salón de los Espejos", {
        mapas: [593],
        entrada: { map: 593, x: 50, y: 74 },
        musica: musica("rostro", "ruinas"),
    }),
    lugar("h_desierto", "Campamento del desierto", {
        mapasMundo: [20],
        pueblo: true,
        ambiente: "arena",
        entrada: { map: 20, x: 48, y: 66 },
        personajes: [
            {
                clave: "zahir",
                npc: NPC.zahir,
                en: { map: 20, x: 50, y: 68 },
                desde: "ii_zahir",
                vecino: true,
                antes: ["Si ves una sombra sin dueño, no la sigas."],
                despues: ["La arena volvió a caer para abajo. Mi abuelo estaría contento."],
                charla: ["La arena cae para arriba. Mi abuelo decía que eso era de mala educación.", "No duermas boca abajo."],
            },
            {
                clave: "dorian",
                npc: NPC.dorian,
                en: { map: 20, x: 54, y: 66 },
                desde: "ii_mascaras",
                hasta: "ii_faraon",
                charla: ["Qué calor. En Nix nunca sudé así."],
            },
        ],
    }),
    lugar("h_tumba", "Cámara del Faraón", {
        mapas: [594],
        entrada: { map: 594, x: 50, y: 76 },
        musica: musica("torre", "ruinas"),
        personajes: [{ clave: "faraon", npc: NPC.faraon, en: { map: 594, x: 50, y: 40 }, desde: "ii_grieta", hasta: "ii_grieta" }],
    }),
    lugar("h_nix", "Nix", {
        mapasMundo: [34],
        pueblo: true,
        entrada: { map: 34, x: 40, y: 51 },
        personajes: [{ clave: "dorian", npc: NPC.dorian, en: { map: 34, x: 30, y: 60 }, desde: "ii_entrega", hasta: "ii_entrega" }],
    }),
    lugar("h_partida", "Nix partida", {
        mapas: [596],
        ambiente: "grieta",
        entrada: { map: 596, x: 40, y: 51 },
        musica: musica("fauces", "agua"),
        personajes: [
            { clave: "ben", npc: NPC.ben, en: { map: 596, x: 52, y: 37 }, desde: "iii_vecinos", hasta: "iii_vecinos" },
            { clave: "inigo", npc: NPC.inigo, en: { map: 596, x: 36, y: 79 }, desde: "iii_vecinos", hasta: "iii_vecinos" },
            { clave: "ninera", npc: NPC.ninera, en: { map: 596, x: 72, y: 48 }, desde: "iii_vecinos", hasta: "iii_vecinos" },
            { clave: "caminante", npc: NPC.caminante, en: { map: 596, x: 30, y: 60 }, desde: "iii_grieta" },
        ],
    }),
    lugar("h_xin", "Xin", {
        mapas: [597],
        ambiente: "reverso",
        entrada: { map: 597, x: 71, y: 74 },
        prestamo: PRESTADOS,
        musica: MUSICA_DE_XIN,
        personajes: [{ clave: "caminante", npc: NPC.caminante, en: { map: 597, x: 73, y: 72 }, desde: "iii_faroles", charla: ["Prendé los faroles. Yo te cuido la espalda, como siempre.", "Allá abajo hay luces encendidas y nadie adentro. No golpees."] }],
    }),
    lugar("h_fuente", "La Fuente Seca", {
        mapas: [598],
        ambiente: "reverso",
        entrada: { map: 598, x: 50, y: 60 },
        prestamo: PRESTADOS,
        // Es también la última mazmorra de la serie: desde Nix se entra solo o en grupo.
        descripcion: "Al otro lado de la fuente no hay agua. Alguien espera ahí, y cambia de forma. Te prestan las herramientas que te falten.",
        orden: 9,
        nivelEntrada: 38,
        sube: 40,
        nivelMinimo: 15,
        maxJugadores: 5,
        oroJefe: 1500,
        trofeo: { id: "agua_de_la_fuente", nombre: "el Agua de la Fuente" },
        puerta: { map: 34, x: 75, y: 88, medio: 2, donde: "el rincón sudeste de Nix, atrás de los portales" },
        regreso: { map: 34, x: 75, y: 90 },
        musica: MUSICA_DE_XIN,
    }),
];

export const PASOS: Paso[] = [
    // --- Acto I ---
    {
        id: "i_ramona",
        acto: 1,
        lugar: "h_ullathorpe",
        tipo: "hablar",
        con: "ramona",
        objetivo: "Hablá con Ramona, la posadera",
        marca: { personaje: "ramona" },
        al_terminar: [{ tipo: "acto", acto: 1 }],
        dialogo: {
            lineas: [
                d("ramona", "¿Otra vez vos? Si ya pasaste anoche. Pagaste, te fuiste sin decir una palabra y me dejaste la puerta abierta."),
                d("vos", "Yo llegué recién."),
                d("ramona", "…"),
                d("ramona", "Entonces hay algo peor de lo que pensaba. Hace una semana que la gente del pueblo no se ve en el agua. Se asoman y no hay nadie."),
                d("ramona", "Los que pierden el reflejo se apagan. Caminan, pero no están. Los llamamos así: los Apagados."),
                d("ramona", "Lila dice que habló con la nena del agua. Está al lado de la fuente. A mí no me quiere contar más."),
            ],
        },
    },
    {
        id: "i_fuente",
        acto: 1,
        lugar: "h_ullathorpe",
        tipo: "hablar",
        con: "lila",
        objetivo: "Acercate a la fuente y hablá con Lila",
        marca: { personaje: "lila" },
        dialogo: {
            lineas: [
                d("lila", "Vení, asomate conmigo. ¿Ves? Ella tarda."),
                d("lila", "Yo levanto la mano y ella espera un ratito. Después la levanta. Y se ríe."),
                d("vos", "¿Y yo?"),
                d("lila", "Vos no estás. El tuyo salió anoche. Tenía una capucha y se fue caminando despacito, como si le doliera."),
                d("lila", "Uy. Ahí vienen los otros."),
            ],
        },
    },
    {
        id: "i_apagados",
        acto: 1,
        lugar: "h_ullathorpe",
        aparte: true,
        tipo: "matar",
        npc: NPC.apagado,
        cantidad: 6,
        en: [
            { map: 1, x: 36, y: 48 },
            { map: 1, x: 34, y: 54 },
            { map: 1, x: 48, y: 57 },
            { map: 1, x: 58, y: 56 },
            { map: 1, x: 62, y: 52 },
            { map: 1, x: 40, y: 58 },
        ],
        objetivo: "Frená a los Apagados que entran a la plaza",
        al_terminar: [premio(5, 100)],
    },
    {
        id: "i_dorian",
        acto: 1,
        lugar: "h_ullathorpe",
        tipo: "hablar",
        con: "dorian",
        objetivo: "Hablá con el hombre de los libros",
        marca: { personaje: "dorian" },
        dialogo: {
            lineas: [
                d("dorian", "Impresionante. Perdón, no me presenté: Dorian, bibliotecario de Nix. Vine siguiendo un libro y encontré una guerra."),
                d("dorian", "Detrás de cada espejo hay otra Argentum. Igual a esta, pero podrida. La llaman el Reverso. Y los que viven ahí quieren salir."),
                d("dorian", "Lo que separa los dos mundos son ocho Anclas, escondidas hace siglos en ocho mazmorras. Alguien las está buscando."),
                d("dorian", "En las paredes de Nix aparece un nombre escrito con la mano izquierda: Nairod. No sé quién es. Me da frío leerlo."),
                d("dorian", "Si encontrás las Anclas antes que él, yo sé cómo guardarlas. Hay una biblioteca que no tiene ni un solo espejo."),
                d("dorian", "La primera está cerca, bajo tierra. Cuando quieras, te abro el camino."),
            ],
        },
    },
    {
        id: "i_madriguera",
        acto: 1,
        lugar: "h_ullathorpe",
        tipo: "mazmorra",
        mazmorra: "cueva",
        ancla: "cueva",
        con: "dorian",
        objetivo: "Preguntale a Dorian por la Madriguera del Ciempiés",
        adentro: "Encontrá la Pluma de Viento, vencé al Ciempiés y sacá el Ancla de su cofre",
        marca: { personaje: "dorian" },
        dialogo: {
            lineas: [
                d("dorian", "La Madriguera del Ciempiés. Algo enorme da vueltas en la oscuridad y nunca se cansa."),
                d("dorian", "Pegale en la cola. Es el único lugar donde siente algo."),
            ],
        },
        otraVez: { lineas: [d("dorian", "La Madriguera te espera. Acordate: en la cola.")] },
        al_terminar: [
            premio(0, 300),
            viajar("h_ullathorpe"),
            habla(d("dorian", "El Ancla de la Tierra. Pesa más de lo que parece, ¿no? Dámela, que la envuelvo. A estas cosas no les gusta la luz.")),
        ],
    },
    {
        id: "i_genio",
        acto: 1,
        lugar: "h_ullathorpe",
        tipo: "mazmorra",
        mazmorra: "botella",
        ancla: "botella",
        con: "dorian",
        objetivo: "Preguntale a Dorian por la Gruta del Genio",
        adentro: "Encontrá el Brazalete del Titán, vencé al Genio Cautivo y sacá el Ancla de su cofre",
        marca: { personaje: "dorian" },
        dialogo: {
            lineas: [
                d("dorian", "Un genio encerrado en una botella cuida la segunda. Hace mil años que nadie le pide nada."),
                d("dorian", "Mientras esté adentro no lo vas a poder tocar. Rompele la casa."),
            ],
        },
        otraVez: { lineas: [d("dorian", "El Genio no se va a ir a ningún lado. Vamos de nuevo.")] },
        entrega: { lineas: [d("dorian", "El Ancla del Humo. ¿El genio te pidió algo? A mí me hubiera gustado que me pidiera algo.")] },
        al_terminar: [
            premio(0, 500),
            viajar("h_ullathorpe"),
            habla(
                d("dorian", "Dos. Vas rápido. Más rápido que los otros que mandé."),
                d("vos", "¿Qué otros?"),
                d("dorian", "¿Dije otros? Estoy cansado. Los libros dicen que hubo otros."),
            ),
        ],
    },
    {
        id: "i_cerrojos",
        acto: 1,
        lugar: "h_ullathorpe",
        tipo: "mazmorra",
        mazmorra: "caverna",
        ancla: "caverna",
        con: "dorian",
        objetivo: "Preguntale a Dorian por la Caverna de los Cerrojos",
        adentro: "Encontrá las Botas del Vendaval, vencé al Ojo Vigía y sacá el Ancla de su cofre",
        marca: { personaje: "dorian" },
        dialogo: {
            lineas: [
                d("dorian", "La tercera Ancla está detrás de mil cerraduras."),
                d("dorian", "El que la cuida es un ojo. No le gusta que tiemblen las paredes."),
            ],
        },
        otraVez: { lineas: [d("dorian", "Mil cerraduras y un ojo. Vamos otra vez.")] },
        entrega: { lineas: [d("dorian", "Tres. Dámela con cuidado. No, no la mires: no va a mirarte ella a vos.")] },
        al_terminar: [premio(0, 800), viajar("h_ullathorpe")],
    },
    {
        id: "i_ramona2",
        acto: 1,
        lugar: "h_ullathorpe",
        tipo: "hablar",
        con: "ramona",
        objetivo: "Ramona te está buscando",
        marca: { personaje: "ramona" },
        dialogo: {
            lineas: [
                d("ramona", "Menos mal. Es Teodoro, el sepulturero. Anoche enterró a su propio reflejo. Lo ahogó en un balde y lo enterró."),
                d("ramona", "Esta mañana golpearon la puerta de la cripta. Desde adentro. Teodoro bajó a mirar."),
                d("ramona", "Ahora se escuchan dos palas."),
                d("ramona", "Son dos y son el mismo. Si uno se queda solo, el otro lo cura. No dejes que se separen."),
            ],
        },
        al_terminar: [viajar("h_cripta")],
    },
    {
        id: "i_sepulturero",
        acto: 1,
        lugar: "h_cripta",
        tipo: "jefe",
        jefe: "sepulturero",
        arena: { map: 592, x: 50, y: 38 },
        objetivo: "Bajá por la cripta y terminá con el Sepulturero Doble",
        marca: { punto: { map: 592, x: 50, y: 32 } },
        al_terminar: [premio(21, 1000)],
    },
    {
        id: "i_caminante",
        acto: 1,
        lugar: "h_cripta",
        tipo: "hablar",
        con: "caminante",
        objetivo: "Hay alguien parado al fondo de la cripta",
        marca: { personaje: "caminante" },
        dialogo: {
            lineas: [
                d("caminante", "…"),
                d("vos", "Vos sos el que pasó antes que yo. En la posada. En la fuente."),
                d("caminante", "No se las des."),
                d("vos", "¿Qué cosa? ¿A quién?"),
                d("caminante", "No me alcanza la voz de este lado. No se las des."),
            ],
        },
        al_terminar: [
            viajar("h_ullathorpe"),
            habla(
                d("dorian", "¿Un encapuchado? Entonces ya nos encontró. Es él: Nairod. Quiere asustarte para que sueltes las Anclas."),
                d("dorian", "Nos vamos a Banderbill. Las cinco Anclas que faltan están de ese lado, y la ciudad entera tapó los espejos."),
            ),
        ],
    },
    // --- Acto II ---
    {
        id: "ii_ines",
        acto: 2,
        lugar: "h_banderbill",
        tipo: "hablar",
        con: "ines",
        objetivo: "Buscá a Inés, la vidriera",
        marca: { personaje: "ines" },
        al_empezar: [{ tipo: "acto", acto: 2 }],
        dialogo: {
            lineas: [
                d("ines", "¿Venís a comprar un espejo? Porque no vendo uno desde que la Duquesa los prohibió."),
                d("ines", "Yo sé por qué. Los nobles cambiaron de lugar. Los que cenan en palacio son los de adentro del vidrio."),
                d("ines", "Y nadie se da cuenta, porque hablan lindo y sonríen. Pero el Reverso hace todo al revés: cuentan para atrás, dicen las cosas del final al principio, saludan con la otra mano."),
                d("ines", "Hay cuatro que me dan mala espina. Hablales y decidí. Eso sí: si te equivocás con un noble de verdad, no te lo perdona nunca."),
            ],
        },
    },
    {
        id: "ii_nobles",
        acto: 2,
        lugar: "h_banderbill",
        aparte: true,
        tipo: "descubrir",
        objetivo: "Hablá con los cuatro nobles y desenmascará a los dos reflejos",
        falsos: ["aurelio", "rendo"],
        enemigo: NPC.reflejoRoto,
        sospechosos: {
            aurelio: {
                dialogo: {
                    lineas: [
                        d("aurelio", "Verte de gusto qué. Noble tan visita una esperaba no."),
                        d("aurelio", "Perdón. Digo: no esperaba una visita tan noble. Qué gusto verte. Es el calor."),
                    ],
                    opciones: [
                        { id: "acusar", texto: "Hablás del final al principio. Sos un reflejo." },
                        { id: "dejar", texto: "Sí, hace calor. Que descanses." },
                    ],
                },
                acusado: { lineas: [d("aurelio", "Mucho tardaste. Vos no como, afuera acá bien se respira."), d("aurelio", "¡Adentro me vuelvo no!")] },
                perdonado: { lineas: [d("aurelio", "Mañana hasta. Digo, hasta mañana.")] },
            },
            beatriz: {
                dialogo: {
                    lineas: [
                        d("beatriz", "No me mires así. Tengo las manos lastimadas porque rompí el espejo de mi cuarto. Con estas manos."),
                        d("beatriz", "Mi hermano se fue a dormir diestro y se levantó zurdo. Yo no digo nada. Tengo miedo."),
                    ],
                    opciones: [
                        { id: "acusar", texto: "Demasiados nervios. Sos un reflejo." },
                        { id: "dejar", texto: "Quedate cerca de la gente. Yo me ocupo." },
                    ],
                },
                acusado: { lineas: [d("beatriz", "¿Yo? ¡Sangro! ¿Ves? Los de ellos no sangran. Fijate en los que hablan tranquilos.")] },
                perdonado: { lineas: [d("beatriz", "Gracias. Sos la primera persona que me cree.")] },
            },
            rendo: {
                dialogo: {
                    lineas: [
                        d("rendo", "Cuatro, tres, dos, uno. La guardia está completa. Siempre la cuento así."),
                        d("rendo", "Esta cicatriz me la hicieron en el ojo derecho. Bah, en este. ¿Cuál es este?"),
                    ],
                    opciones: [
                        { id: "acusar", texto: "Contás para atrás y tenés la cicatriz del otro lado. Sos un reflejo." },
                        { id: "dejar", texto: "Todo en orden, Capitán." },
                    ],
                },
                acusado: { lineas: [d("rendo", "Lástima. La espada la aprendí a usar con las dos manos."), d("rendo", "Tres, dos, uno.")] },
                perdonado: { lineas: [d("rendo", "Descanse. Digo, descanso. Seguí, seguí.")] },
            },
            ulises: {
                dialogo: {
                    lineas: [
                        d("ulises", "Uno, dos, tres… Ocho espejos sin vender. Me voy a fundir."),
                        d("ulises", "¿Que si estoy raro? Estoy quebrado. No es lo mismo."),
                    ],
                    opciones: [
                        { id: "acusar", texto: "Te delata el negocio. Sos un reflejo." },
                        { id: "dejar", texto: "Suerte con las ventas." },
                    ],
                },
                acusado: { lineas: [d("ulises", "Un reflejo me vendría bárbaro: trabajaríamos los dos. No, soy yo. Desgraciadamente.")] },
                perdonado: { lineas: [d("ulises", "Si conocés a alguien que quiera un espejo de cuerpo entero…")] },
            },
        },
        al_terminar: [
            premio(22, 800),
            habla(
                d("ines", "Se hicieron vidrio. Los dos. Entonces los de verdad siguen del otro lado."),
                d("ines", "Y la que firmó la prohibición fue la Duquesa. Ya sabés lo que significa. Pero al palacio no se entra así nomás."),
            ),
        ],
    },
    {
        id: "ii_gruta",
        acto: 2,
        lugar: "h_banderbill",
        tipo: "mazmorra",
        mazmorra: "gruta",
        ancla: "gruta",
        con: "dorian",
        objetivo: "Preguntale a Dorian por la Gruta del Abisal",
        adentro: "Encontrá las Patas de rana, vencé al Abisal y sacá el Ancla de su cofre",
        marca: { personaje: "dorian" },
        dialogo: {
            lineas: [
                d("dorian", "Llegué lo más rápido que pude. La cuarta Ancla está bajo el agua, en la Gruta del Abisal. Adentro es honda y no perdona, pero alguien dejó unas Patas de rana para volver."),
                d("dorian", "Lo que vive en el fondo lleva su propio farol en la cabeza. Es lo único blando que tiene: pegale ahí."),
            ],
        },
        otraVez: { lineas: [d("dorian", "¿Otra vez a la Gruta? El agua sigue ahí. Agarrate.")] },
        al_terminar: [premio(0, 1200), viajar("h_banderbill"), habla(d("dorian", "El Ancla del Agua. Cuatro. Ya tenemos la mitad. No la mires tanto: a algunos el agua les devuelve la mirada."))],
    },
    {
        id: "ii_anguila",
        acto: 2,
        lugar: "h_banderbill",
        tipo: "mazmorra",
        mazmorra: "fauces",
        ancla: "fauces",
        con: "dorian",
        objetivo: "Preguntale a Dorian por las Fosas de la Anguila",
        adentro: "Encontrá el Gancho, vencé a la Anguila Voraz y sacá el Ancla de su cofre",
        marca: { personaje: "dorian" },
        dialogo: {
            lineas: [
                d("dorian", "La quinta está en el agua otra vez. En Lindos los barcos vuelven sin nadie arriba."),
                d("dorian", "La Anguila se esconde en agujeros. Con un Gancho la podrías sacar de un tirón."),
            ],
        },
        otraVez: { lineas: [d("dorian", "La marea no espera. ¿Vamos?")] },
        al_terminar: [
            premio(0, 1500),
            viajar("h_banderbill"),
            habla(
                d("dorian", "Cinco. Cinco de ocho."),
                d("ines", "Escuchame a mí, no al de los libros. La Duquesa salió de la catedral. Está sola en el Salón de los Espejos. Es ahora."),
            ),
        ],
    },
    {
        id: "ii_salon",
        acto: 2,
        lugar: "h_banderbill",
        tipo: "hablar",
        con: "ines",
        objetivo: "Pedile a Inés que te haga entrar al Salón de los Espejos",
        marca: { personaje: "ines" },
        dialogo: {
            lineas: [
                d("ines", "Yo puse los vidrios de ese salón. Conozco la puerta de servicio."),
                d("ines", "Cuando esté entera, lo que le tires se lo devuelve a los espejos. Quebrale los espejos y se va a partir."),
                d("ines", "Y cuando se parta, hay una sola que tiene sombra. Esa es."),
            ],
        },
        al_terminar: [viajar("h_salon")],
    },
    {
        id: "ii_duquesa",
        acto: 2,
        lugar: "h_salon",
        tipo: "jefe",
        jefe: "duquesa",
        arena: { map: 593, x: 50, y: 40 },
        objetivo: "Terminá con la Duquesa de Vidrio",
        marca: { punto: { map: 593, x: 50, y: 40 } },
        al_terminar: [
            premio(30, 2000),
            habla(
                d("duquesa", "Qué manera de gritar tienen ustedes… allá no se escucha nada…"),
                d("duquesa", "Preguntale al bibliotecario… por qué él nunca… se refleja…"),
            ),
        ],
    },
    {
        id: "ii_zahir",
        acto: 2,
        lugar: "h_desierto",
        tipo: "hablar",
        con: "zahir",
        objetivo: "Hablá con Zahir en el campamento del desierto",
        marca: { personaje: "zahir" },
        dialogo: {
            lineas: [
                d("zahir", "Pasaste ayer. Ibas para el otro lado y no quisiste agua. Hoy sí parece que tenés sed."),
                d("zahir", "Mirá la arena. Sube. Desde que alguien anda juntando Anclas, el desierto no sabe para dónde caer."),
                d("vos", "Las estamos juntando para protegerlas."),
                d("zahir", "Un clavo guardado en un cajón no sostiene nada."),
                d("zahir", "Pero no soy quién para decirte. De las tres que faltan, una está cruzando el mar, en las islas de Nueva Esperanza. Las otras dos están en este desierto, y bajo la arena hay un Faraón que hace siglos que no duerme. Tu amigo de los libros ya llegó."),
            ],
        },
    },
    {
        id: "ii_mascaras",
        acto: 2,
        lugar: "h_desierto",
        tipo: "mazmorra",
        mazmorra: "rostro",
        ancla: "rostro",
        con: "dorian",
        objetivo: "Preguntale a Dorian por el Santuario de las Máscaras",
        adentro: "Encontrá el Brazalete del Titán II, vencé al Rostro de Piedra y sacá el Ancla de su cofre",
        marca: { personaje: "dorian" },
        dialogo: {
            lineas: [
                d("dorian", "Un santuario entero para una cara, en una isla de Nueva Esperanza. La gente adora cualquier cosa que le devuelva la mirada."),
                d("dorian", "Vos seguí trayéndolas. Yo me ocupo de lo demás."),
            ],
        },
        otraVez: { lineas: [d("dorian", "La cara no se va a cansar de mirarte. De nuevo.")] },
        entrega: { lineas: [d("dorian", "Seis. Faltan dos. ¿Escuchaste? Dos.")] },
        al_terminar: [premio(0, 2000), viajar("h_desierto")],
    },
    {
        id: "ii_tormenta",
        acto: 2,
        lugar: "h_desierto",
        tipo: "mazmorra",
        mazmorra: "torre",
        ancla: "torre",
        con: "dorian",
        objetivo: "Preguntale a Dorian por la Torre de la Tormenta",
        adentro: "Encontrá el Campo de Protección, vencé al Águila y sacá el Ancla de su cofre",
        marca: { personaje: "dorian" },
        dialogo: {
            lineas: [
                d("dorian", "La séptima. La séptima. Perdón, me tiemblan las manos."),
                d("dorian", "En lo alto de la torre hay viento. Afirmate con el Campo de Protección o te barre."),
            ],
        },
        otraVez: { lineas: [d("dorian", "Faltan dos. Nada más que dos. Subí de nuevo.")] },
        entrega: { lineas: [d("dorian", "Siete. Queda una. No dormí, ¿sabés? Hace días que no duermo.")] },
        al_terminar: [premio(0, 2500), viajar("h_desierto")],
    },
    {
        id: "ii_ceniza",
        acto: 2,
        lugar: "h_desierto",
        tipo: "mazmorra",
        mazmorra: "montana",
        ancla: "montana",
        con: "dorian",
        objetivo: "Preguntale a Dorian por la Montaña de Ceniza",
        adentro: "Encontrá el Polvo de Fuego, vencé a la Caldera Viva y sacá el Ancla de su cofre",
        marca: { personaje: "dorian" },
        dialogo: {
            lineas: [
                d("dorian", "La última. Está donde la arena se vuelve ceniza. La montaña respira. No es una forma de decir."),
                d("dorian", "La que vive en la lava arde siempre. Pero adentro hay un polvo que prende y apaga lo que toca. Buscalo primero."),
            ],
        },
        otraVez: { lineas: [d("dorian", "Falta una sola. Una sola. Volvé a entrar.")] },
        al_terminar: [
            premio(0, 2800),
            viajar("h_desierto"),
            habla(
                d("dorian", "Ocho. Vamos a Nix. Ya."),
                d("zahir", "Antes de irse: la tumba del Faraón se abrió sola. Está saliendo arena negra. Si llega al pozo, acá se muere todo el mundo."),
                d("dorian", "No hay tiempo para…"),
                d("vos", "Hay tiempo."),
            ),
        ],
    },
    {
        id: "ii_tumba",
        acto: 2,
        lugar: "h_desierto",
        tipo: "hablar",
        con: "zahir",
        objetivo: "Pedile a Zahir que te baje a la tumba",
        marca: { personaje: "zahir" },
        dialogo: {
            lineas: [
                d("zahir", "Se mete en la arena y sale donde menos querés. No te quedes quieto."),
                d("zahir", "Cuando levante los brazos, buscá un pilar. Hasta la tormenta respeta la piedra."),
            ],
        },
        al_terminar: [viajar("h_tumba")],
    },
    {
        id: "ii_faraon",
        acto: 2,
        lugar: "h_tumba",
        tipo: "jefe",
        jefe: "faraon",
        arena: { map: 594, x: 50, y: 40 },
        objetivo: "Vencé al Faraón de Arena Negra",
        marca: { punto: { map: 594, x: 50, y: 40 } },
        al_terminar: [premio(38, 3000)],
    },
    {
        id: "ii_grieta",
        acto: 2,
        lugar: "h_tumba",
        tipo: "hablar",
        con: "faraon",
        objetivo: "Escuchá al Faraón",
        marca: { personaje: "faraon" },
        dialogo: {
            lineas: [
                d("faraon", "Basta. Ya está. Ganaste."),
                d("faraon", "Yo no atacaba a los tuyos. Mirá abajo de mi trono. Hay una grieta. Me acosté encima hace tres mil años para que no se abriera."),
                d("faraon", "Era la más chica. Ahora no hay nadie que la tape."),
                d("vos", "Las Anclas las tenemos nosotros. Están a salvo."),
                d("faraon", "¿Nosotros? Las Anclas no hay que guardarlas. Hay que dejarlas donde están."),
            ],
        },
        al_terminar: [viajar("h_nix")],
    },
    {
        id: "ii_entrega",
        acto: 2,
        lugar: "h_nix",
        tipo: "hablar",
        con: "dorian",
        objetivo: "Encontrá a Dorian al lado de la fuente de Nix",
        marca: { personaje: "dorian" },
        dialogo: {
            lineas: [
                d("dorian", "Llegaste justo. Mirá qué linda está la ciudad. Aprovechá."),
                d("vos", "El Faraón dijo que no había que sacarlas. ¿Qué dicen tus libros?"),
                d("dorian", "Mis libros dicen que las Anclas son clavos. Que sostienen una pared. Y que del otro lado hay alguien que espera hace muchísimo tiempo."),
                d("dorian", "Asomate a la fuente. Leé mi nombre en el agua."),
            ],
        },
        al_terminar: [{ tipo: "cinematica", id: "pared" }],
    },
    // --- Acto III ---
    {
        id: "iii_vecinos",
        acto: 3,
        lugar: "h_partida",
        tipo: "rescatar",
        objetivo: "Sacá a los vecinos que quedaron atrapados",
        al_empezar: [{ tipo: "acto", acto: 3 }],
        guardias: NPC.eco,
        porVecino: 2,
        quienes: {
            ben: { lineas: [d("ben", "¡Son iguales a nosotros! Yo le abrí la puerta a uno que tenía la cara de mi mujer."), d("ben", "Las catacumbas todavía están enteras. Voy para allá.")] },
            inigo: { lineas: [d("inigo", "La calle terminaba en la esquina. Ahora termina en el cielo."), d("inigo", "Ese encapuchado me sacó de abajo de una viga. Tiene tu voz.")] },
            ninera: { lineas: [d("ninera", "Conté a los chicos. Están todos. Los conté dos veces y al derecho."), d("ninera", "Llevanos con el de la capucha. Dijo que nos iba a esperar.")] },
        },
        al_terminar: [premio(38, 2000)],
    },
    {
        id: "iii_grieta",
        acto: 3,
        lugar: "h_partida",
        tipo: "hablar",
        con: "caminante",
        objetivo: "El Caminante te espera al lado de la fuente rota",
        marca: { personaje: "caminante" },
        dialogo: {
            lineas: [
                d("caminante", "Ahora sí me escuchás. La pared se cayó y la voz pasa."),
                d("vos", "Tenés mi cara."),
                d("caminante", "Tengo tu cara y todo lo demás. Soy el de tu lado del agua. Salí a frenarte y llegué siempre un día antes. Allá las horas van para el otro lado."),
                d("caminante", "Nairod nació sin reflejo. Nadie lo esperó nunca del otro lado. Por eso quiere juntar los dos mundos: para encontrar al que le falta."),
                d("caminante", "No existe. No hay nadie. Eso no lo leyó en ningún libro."),
                d("caminante", "Está en la fuente de Xin, que es esta misma vista del otro lado. Vamos juntos. Allá te van a servir todas las cosas que juntaste."),
            ],
        },
        al_terminar: [viajar("h_xin")],
    },
    {
        id: "iii_faroles",
        acto: 3,
        lugar: "h_xin",
        tipo: "faroles",
        cantidad: 3,
        sala: 1,
        objetivo: "Prendé los tres faroles de Xin para abrir la fuente",
        al_empezar: [
            habla(
                d("caminante", "Esta es mi casa. Es Nix, pero para el otro lado. No golpees las puertas que tengan luz."),
                d("caminante", "La fuente está ahí arriba, pero la cerró. Hay tres faroles muertos: uno cruzando el canal, uno adentro del templo derrumbado y uno del otro lado de la grieta grande."),
                d("caminante", "Prendelos con el Polvo mágico y la reja se va a abrir."),
            ),
        ],
        al_terminar: [premio(39, 2000), { tipo: "aviso", texto: "Se abrió la reja: podés entrar a la fuente de Xin." }],
    },
    {
        id: "iii_plaza",
        acto: 3,
        lugar: "h_xin",
        tipo: "llegar",
        zona: { map: 597, x1: 71, y1: 63, x2: 83, y2: 67 },
        abre: 1,
        objetivo: "Entrá a la fuente de Xin",
        marca: { punto: { map: 597, x: 76, y: 66 } },
        al_terminar: [
            habla(
                d("nairod", "Mirá. La fuente. Vine todos los días de mi vida a esta fuente, de los dos lados."),
                d("nairod", "Vos te asomás y hay alguien. Todos se asoman y hay alguien. ¿Sabés lo que es que el agua te mire y no te encuentre?"),
                d("nairod", "Cuando sean un solo mundo, alguno va a tener mi cara. Alguno tiene que ser."),
                d("caminante", "No hay nadie, Dorian. Te busqué."),
                d("nairod", "Entonces voy a usar la de ustedes."),
            ),
            {
                tipo: "final",
                lugar: "h_fuente",
                dialogo: {
                    lineas: [
                        d("caminante", "Está ahí adentro. Podemos entrar ahora, vos y yo."),
                        d("caminante", "O volvés y traés a los tuyos. En Nix, atrás de los portales, hay una puerta que da a este mismo lugar: ahora que lo viste de este lado, se te abre. Con más gente, él también va a ser más."),
                    ],
                    opciones: [
                        { id: "solo", texto: "Entrar ahora, solo" },
                        { id: "grupo", texto: "Volver a Nix a buscar a mi grupo" },
                    ],
                },
            },
        ],
    },
    {
        id: "iii_nairod",
        acto: 3,
        lugar: "h_fuente",
        tipo: "jefe",
        jefe: "nairod",
        arena: { map: 598, x: 50, y: 58 },
        objetivo: "Terminá con Nairod",
        al_terminar: [{ tipo: "cinematica", id: "sinreflejo" }, premio(40, 5000), { tipo: "fin" }],
    },
];

module.exports = { LUGARES, PASOS, ACTOS, ANCLAS, NPC, nombreDe };
