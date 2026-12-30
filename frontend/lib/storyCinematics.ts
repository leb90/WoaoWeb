// Las tres cinemáticas del modo Historia. El video va sin letras (public/cinematicas): los textos se ponen acá, en
// segundos, para poder corregirlos sin volver a hacer el video.
export type StoryCinematic = {
    id: string;
    titulo: string;
    video: string;
    portada: string;
    musica: string;
    textos: Array<{ desde: number; hasta: number; quien?: string; texto: string }>;
};

export const STORY_CINEMATICS: Record<string, StoryCinematic> = {
    pozo: {
        id: "pozo",
        titulo: "La noche del pozo",
        video: "/cinematicas/pozo.webm",
        portada: "/cinematicas/pozo.webp",
        musica: "/cinematicas/pozo.mp3",
        textos: [
            { desde: 1, hasta: 5.5, texto: "En Ullathorpe dicen que el agua del pozo es tan quieta que se ve el otro lado." },
            { desde: 6.5, hasta: 11, texto: "Todas las noches, Lila se asomaba a saludar a la nena del agua." },
            { desde: 12.5, hasta: 17, texto: "Esa noche, la nena del agua sonrió primero." },
            { desde: 19, hasta: 24, texto: "Se apagó una casa. Después otra. Después todas." },
            { desde: 26, hasta: 31, texto: "Y del pozo salió alguien que ya conocía el camino." },
            { desde: 33, hasta: 38, texto: "Tenía tu cara." },
        ],
    },
    pared: {
        id: "pared",
        titulo: "La pared",
        video: "/cinematicas/pared.webm",
        portada: "/cinematicas/pared.webp",
        musica: "/cinematicas/pared.mp3",
        textos: [
            { desde: 1, hasta: 6, quien: "Dorian", texto: "Siete clavos. Siete. No sabés lo que me costó que alguien me creyera." },
            { desde: 7.5, hasta: 12, texto: "Dorian apoyó la última Ancla. Y sonrió un segundo antes de tiempo." },
            { desde: 13.5, hasta: 18.5, texto: "En el agua, su nombre se leía al revés: NAIROD." },
            { desde: 20, hasta: 25, quien: "Nairod", texto: "Las Anclas no guardaban nada. Sostenían la pared." },
            { desde: 27, hasta: 32.5, texto: "Las calles de Nix se doblaron hacia arriba. Y del cielo empezó a colgar otra ciudad." },
            { desde: 34, hasta: 39, quien: "Nairod", texto: "Mirá qué linda. Se llama Xin." },
        ],
    },
    sinreflejo: {
        id: "sinreflejo",
        titulo: "Sin reflejo",
        video: "/cinematicas/sinreflejo.webm",
        portada: "/cinematicas/sinreflejo.webp",
        musica: "/cinematicas/sinreflejo.mp3",
        textos: [
            { desde: 1, hasta: 6, quien: "El Caminante", texto: "La grieta se cierra sola si alguien la sostiene desde adentro." },
            { desde: 7, hasta: 11.5, quien: "El Caminante", texto: "No pongas esa cara. Es la mía." },
            { desde: 13, hasta: 18, texto: "Y tu reflejo se quedó del otro lado, sosteniendo la pared." },
            { desde: 20, hasta: 25.5, texto: "En Nix amaneció. La gente volvió a asomarse a la fuente y a encontrarse." },
            { desde: 27, hasta: 32, texto: "Vos también te asomaste. No había nadie." },
            { desde: 34, hasta: 39.5, texto: "Pero muy abajo, donde el agua es negra, alguien levantó la mano primero." },
        ],
    },
};
