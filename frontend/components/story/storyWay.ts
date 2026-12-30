import type { StoryStatePayload } from "../../lib/aowProtocol";
import { STORY_CINEMATICS } from "../../lib/storyCinematics";

// La ilustración de la Historia es la de la última cinemática que ya vio: así no adelanta nada.
export function storyCover(state: StoryStatePayload): string {
    if (state.terminada && !state.activa) return STORY_CINEMATICS.sinreflejo.portada;
    return (state.empezada && state.acto === 3 ? STORY_CINEMATICS.pared : STORY_CINEMATICS.pozo).portada;
}

// Qué dice el objetivo de la Historia: al que todavía no empezó, en el mapa del cochero le conviene hablar con él.
export function storyPlace(state: StoryStatePayload, map: number | undefined) {
    const oferta = state.oferta && state.oferta.map === map ? state.oferta : null;
    return { oferta, donde: oferta?.donde ?? state.donde, objetivo: oferta?.objetivo ?? state.objetivo };
}

// Cómo se llega a donde sigue, si no es acá: viajando a la ciudad o entrando a su momento aparte.
export function storyTravel(state: StoryStatePayload, map: number | undefined): string | null {
    if (!state.sigue || map === undefined || map === state.sigue.map) return null;
    return state.sigue.map === 0 ? "Seguir la Historia" : `Viajar a ${state.donde}`;
}
