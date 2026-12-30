import { OBJECT_TYPE, type PlayerHudState } from "../../../lib/aowProtocol";
import type { Engine } from "../engine/Engine";

// Lo que el mapa necesita saber del estado del personaje. Se aplica con cada novedad y también al armar un Engine nuevo:
// al cambiar de mapa, lo que llegó durante la carga quedó en el anterior.
export function applyHudToEngine(engine: Engine, hud: PlayerHudState | null | undefined) {
    engine.canAutoEmbark = Boolean(
        hud?.inventory?.some((item) => item.objType === OBJECT_TYPE.barcos && item.amount > 0 && item.validForUser),
    );
    engine.inDungeon = Boolean(hud?.dungeonState?.enMazmorra);
    engine.dungeonSwim = Boolean(hud?.dungeonState?.enMazmorra?.patas);
    engine.dungeonDarkRooms = hud?.dungeonState?.enMazmorra?.oscuras ?? [];
    engine.entradas = hud?.dungeonEntrances ?? [];
    engine.story = hud?.storyState ?? null;
}
