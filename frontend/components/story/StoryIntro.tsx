"use client";

import React from "react";
import { useRouter } from "next/navigation";
import CinematicPlayer from "./CinematicPlayer";
import { cinzel, focusRing } from "../character-creation/styles";

// Apenas se crea un personaje: la primera cinemática de la Historia y después, directo al mundo. La Historia no se elige
// acá: la dan los personajes de las ciudades, en el mismo mundo que todos (server/src/story.ts).
export default function StoryIntro({ characterId }: { characterId: string }) {
    const router = useRouter();
    const [watched, setWatched] = React.useState(false);
    const [error, setError] = React.useState<string | null>(null);
    const enteringRef = React.useRef(false);

    const enter = React.useCallback(async () => {
        if (enteringRef.current) return;
        enteringRef.current = true;
        setError(null);
        try {
            const response = await fetch("/api/auth/select-character", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ characterId }),
            });
            if (!response.ok) throw new Error("No se pudo entrar con el personaje.");
            router.push("/play");
            router.refresh();
        } catch (problem) {
            setError(problem instanceof Error ? problem.message : "No se pudo entrar con el personaje.");
            enteringRef.current = false;
        }
    }, [characterId, router]);

    const finishCinematic = React.useCallback(() => {
        setWatched(true);
        void enter();
    }, [enter]);

    if (!watched) return <CinematicPlayer id="pozo" onEnd={finishCinematic} />;

    return (
        <main data-testid="story-intro" className="flex min-h-screen flex-col items-center justify-center gap-5 bg-black px-5 text-center text-stone-200">
            <p role={error ? "alert" : "status"} style={cinzel} className="text-2xl text-[#f0d9a0]">
                {error ?? "Entrando a Argentum…"}
            </p>
            {error ? (
                <button type="button" onClick={() => void enter()} className={`${focusRing} border border-[#d6a62d] px-6 py-3 text-sm text-[#f0d9a0] transition-colors hover:bg-[#d6a62d]/15`}>
                    Probar de nuevo
                </button>
            ) : null}
        </main>
    );
}
