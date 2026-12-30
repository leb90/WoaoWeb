import React from "react";
import { DUNGEON_ART_SHEETS, type DungeonArtKey } from "../game/engine/dungeonArtSheets";

// La fachada de una mazmorra, la misma que se ve en el mundo: el primer cuadro es cerrada y el segundo, abierta.
export default function DungeonFacade({ id, open, height, className = "" }: { id: string; open: boolean; height: number; className?: string }) {
    const key = `fachada_${id === "h_fuente" ? "fuente" : id}`;
    if (!(key in DUNGEON_ART_SHEETS)) return null;
    const [width, full, columns] = DUNGEON_ART_SHEETS[key as DungeonArtKey];
    const scale = height / full;
    return (
        <span
            aria-hidden="true"
            className={`block shrink-0 bg-no-repeat ${className}`}
            style={{
                width: Math.round(width * scale),
                height,
                backgroundImage: `url(/sprites/mazmorras/${key}.png)`,
                backgroundSize: `${width * scale * columns}px ${height}px`,
                backgroundPosition: `${open ? -width * scale : 0}px 0`,
                imageRendering: scale >= 1 ? "pixelated" : "auto",
            }}
        />
    );
}
