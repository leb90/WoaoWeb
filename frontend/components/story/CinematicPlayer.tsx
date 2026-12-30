"use client";

import React from "react";
import { SkipForward, Volume2, VolumeX } from "lucide-react";
import { STORY_CINEMATICS } from "../../lib/storyCinematics";
import { announceVideoSound } from "../../lib/videoSound";

// La música del juego es de fondo (arranca al 10 %); en una cinemática va adelante.
export const cinematicVolume = (musicVolume: number) => Math.min(1, musicVolume * 4);

// Una cinemática de la Historia a pantalla completa. Se salta desde el primer segundo, con el botón o con Escape.
// Si el video no carga, pasan igual los textos sobre la portada: nadie queda trabado.
export default function CinematicPlayer({ id, volume = 0.6, onEnd }: { id: string; volume?: number; onEnd: () => void }) {
    const cinematic = STORY_CINEMATICS[id];
    const videoRef = React.useRef<HTMLVideoElement | null>(null);
    const audioRef = React.useRef<HTMLAudioElement | null>(null);
    const [time, setTime] = React.useState(0);
    const [failed, setFailed] = React.useState(false);
    const [muted, setMuted] = React.useState(false);
    const endedRef = React.useRef(false);

    const finish = React.useCallback(() => {
        if (endedRef.current) return;
        endedRef.current = true;
        audioRef.current?.pause();
        onEnd();
    }, [onEnd]);

    // La música va atada al video: si se corta para cargar, espera.
    const playMusic = React.useCallback((from: number) => {
        const audio = audioRef.current;
        if (!audio || endedRef.current) return;
        if (Math.abs(audio.currentTime - from) > 0.25) audio.currentTime = from;
        // El navegador puede no dejar sonar nada hasta que se toque la página.
        void audio.play().catch(() => undefined);
    }, []);

    React.useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            // El juego no recibe teclas mientras dura.
            event.stopPropagation();
            if (event.key === "Escape") {
                event.preventDefault();
                finish();
            }
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [finish]);

    // La música del menú o del juego se calla mientras dura.
    React.useEffect(() => announceVideoSound(), []);

    const length = cinematic ? Math.max(...cinematic.textos.map((cue) => cue.hasta)) + 2 : 0;

    React.useEffect(() => {
        if (audioRef.current) audioRef.current.volume = Math.max(0, Math.min(1, volume));
        if (failed) playMusic(0);
        else void videoRef.current?.play().catch(() => undefined);
        const start = performance.now();
        const timer = window.setInterval(() => {
            const video = videoRef.current;
            const now = !failed && video && video.readyState >= 2 ? video.currentTime : failed ? (performance.now() - start) / 1000 : 0;
            setTime(now);
            if (failed && now > length) finish();
        }, 100);
        return () => window.clearInterval(timer);
    }, [failed, finish, length, playMusic, volume]);

    React.useEffect(() => {
        if (!cinematic) finish();
    }, [cinematic, finish]);
    if (!cinematic) return null;
    const cue = cinematic.textos.find((entry) => time >= entry.desde && time < entry.hasta);

    return (
        <div data-testid="story-cinematic" role="dialog" aria-label={`Cinemática: ${cinematic.titulo}`} className="fixed inset-0 z-[200] flex items-center justify-center bg-black">
            {failed ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={cinematic.portada} alt="" className="h-full w-full object-contain opacity-70" />
            ) : (
                <video ref={videoRef} src={cinematic.video} poster={cinematic.portada} muted playsInline preload="auto" onPlaying={(event) => playMusic(event.currentTarget.currentTime)} onWaiting={() => audioRef.current?.pause()} onEnded={finish} onError={() => setFailed(true)} className="h-full w-full object-contain" />
            )}
            <audio ref={audioRef} src={cinematic.musica} muted={muted} preload="auto" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/85 to-transparent" />
            <div className="pointer-events-none absolute inset-x-0 bottom-[11vh] flex justify-center px-6 text-center">
                {cue ? (
                    <p key={cue.desde} aria-live="polite" className="story-fade max-w-3xl font-serif text-xl leading-relaxed text-stone-50 [text-shadow:0_2px_10px_#000] sm:text-[26px]">
                        {cue.quien ? <span className="mb-1 block text-base text-amber-200 sm:text-lg">{cue.quien}</span> : null}
                        {cue.texto}
                    </p>
                ) : null}
            </div>
            <div className="absolute right-5 top-5 flex gap-2">
                <button
                    type="button"
                    onClick={() => setMuted((value) => !value)}
                    aria-label={muted ? "Activar el sonido" : "Silenciar"}
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-black/50 text-stone-200 transition hover:border-white/50 hover:text-white"
                >
                    {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <button
                    type="button"
                    data-testid="story-skip"
                    onClick={finish}
                    className="flex h-11 items-center gap-2 rounded-full border border-white/20 bg-black/50 px-5 text-sm text-stone-100 transition hover:border-white/50 hover:text-white"
                >
                    Saltar
                    <SkipForward className="h-4 w-4" />
                </button>
            </div>
        </div>
    );
}
