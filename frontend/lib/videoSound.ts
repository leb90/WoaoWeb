import React from "react";

// Mientras hay un video con sonido adelante (el del inicio o una cinemática de la Historia), la música de fondo se calla.
const VIDEO_SOUND_EVENT = "woao:video-sound";
let playing = 0;

/** Avisa que empieza a sonar un video; devuelve la función para avisar que terminó. */
export function announceVideoSound(): () => void {
    let active = true;
    playing++;
    window.dispatchEvent(new Event(VIDEO_SOUND_EVENT));
    return () => {
        if (!active) return;
        active = false;
        playing--;
        window.dispatchEvent(new Event(VIDEO_SOUND_EVENT));
    };
}

export function useVideoSound(): boolean {
    return React.useSyncExternalStore(
        (onChange) => {
            window.addEventListener(VIDEO_SOUND_EVENT, onChange);
            return () => window.removeEventListener(VIDEO_SOUND_EVENT, onChange);
        },
        () => playing > 0,
        () => false,
    );
}
