"use client";

import React from "react";
import { buildLayers, loadSpriteData } from "../wiki/WikiNpcSprite";

// El retrato de los diálogos de la Historia: el mismo dibujo que camina por el mapa, de cerca (cabeza y hombros).
const SIZE = 108;
const ZOOM = 4;

export default function StoryPortrait({ body, head, flip = false }: { body: number; head: number; flip?: boolean }) {
    const canvasRef = React.useRef<HTMLCanvasElement | null>(null);

    React.useEffect(() => {
        let cancelled = false;
        void loadSpriteData()
            .then(async ([graphics, bodies, heads]) => {
                const layers = await buildLayers(graphics, bodies, heads, body, head);
                const context = canvasRef.current?.getContext("2d");
                if (cancelled || !context) return;
                context.imageSmoothingEnabled = false;
                context.clearRect(0, 0, SIZE, SIZE);
                if (!layers.length) return;
                const top = Math.min(...layers.map((layer) => layer.y));
                const left = Math.min(...layers.map((layer) => layer.x));
                const right = Math.max(...layers.map((layer) => layer.x + layer.graphic.width));
                // Los cuerpos grandes entran enteros; los de tamaño normal, de los hombros para arriba.
                const zoom = Math.min(ZOOM, (SIZE * 1.5) / (right - left));
                const offsetX = SIZE / 2 - ((left + right) / 2) * zoom;
                for (const { graphic, image, x, y } of layers) {
                    context.drawImage(image, graphic.sX, graphic.sY, graphic.width, graphic.height, Math.round(x * zoom + offsetX), Math.round((y - top) * zoom + 10), Math.round(graphic.width * zoom), Math.round(graphic.height * zoom));
                }
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [body, head]);

    return (
        <canvas
            ref={canvasRef}
            width={SIZE}
            height={SIZE}
            aria-hidden="true"
            className="h-[84px] w-[84px] shrink-0 rounded-xl border border-amber-200/25 bg-[radial-gradient(circle_at_50%_30%,#4a3524_0%,#140d09_80%)] [image-rendering:pixelated] sm:h-[108px] sm:w-[108px]"
            style={flip ? { transform: "scaleX(-1)" } : undefined}
        />
    );
}
