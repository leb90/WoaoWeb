"use client";

import { useEffect, useState } from "react";
import { RotateCw } from "lucide-react";
import CharacterSpritePreview from "../CharacterSpritePreview";
import RacePortrait from "./RacePortrait";
import { cinzel, focusRing, panelClass } from "./styles";
import type { AuthCharacterSummary, AuthErrorResponse, AuthSession } from "../../lib/auth";
import { PREVIEW_HEADING_CYCLE, type PreviewHeading } from "../../lib/characterCreation";
import { facesOf, raceLooks } from "../../lib/raceLooks";

const FEMALE = 2;

// Elegir otra cara para un personaje que ya existe. El cuerpo va con la cara; el equipo puesto no cambia.
export default function ChangeLookModal({
    character,
    onClose,
    onChanged,
}: {
    character: AuthCharacterSummary;
    onClose: () => void;
    onChanged: (session: AuthSession) => void;
}) {
    const look = raceLooks(character.raceId)[character.genderId === FEMALE ? "female" : "male"];
    const faces = facesOf(look);
    const [headId, setHeadId] = useState(faces.includes(character.id_head) ? character.id_head : faces[0]);
    const [heading, setHeading] = useState<PreviewHeading>("2");
    const [withGear, setWithGear] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [onClose]);

    const save = async () => {
        setSaving(true);
        setError(null);
        try {
            const response = await fetch("/api/auth/character-look", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ characterId: character._id, headId }),
            });
            const result = (await response.json()) as AuthSession | AuthErrorResponse;
            if (!response.ok || "error" in result) {
                throw new Error("error" in result ? result.error : "No se pudo cambiar el aspecto");
            }
            onChanged(result);
        } catch (saveError) {
            setError(saveError instanceof Error ? saveError.message : "No se pudo cambiar el aspecto");
            setSaving(false);
        }
    };

    const turn = () =>
        setHeading((current) => {
            const next = PREVIEW_HEADING_CYCLE.indexOf(current) + 1;
            return PREVIEW_HEADING_CYCLE[next % PREVIEW_HEADING_CYCLE.length];
        });
    const optionClass = (selected: boolean) =>
        `border px-3 py-1.5 text-[12px] transition duration-150 ${focusRing} ${
            selected ? "border-[#d6a62d] bg-[#2a2010] text-[#f3e6b8]" : "border-[#41351f] text-[#9f9587] hover:text-[#eee5d3]"
        }`;

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cambiar-aspecto"
            onClick={(event) => {
                if (event.target === event.currentTarget) onClose();
            }}
        >
            <div className={`${panelClass} max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto bg-[#0c0a08] p-5 text-[#eee5d3]`}>
                <h2 id="cambiar-aspecto" className="text-center text-xl tracking-[0.12em] text-[#f3e6c8]" style={cinzel}>
                    Cambiar aspecto
                </h2>
                <p className="mt-1 text-center text-[13px] text-[#9f9587]">
                    Elegí la cara de {character.name}. El cuerpo de tu raza va con la cara; tu equipo no cambia.
                </p>

                <div className="mt-3 flex justify-center">
                    <CharacterSpritePreview
                        bodyId={withGear ? character.id_body : look.clothedBodyId}
                        headId={headId}
                        weaponId={withGear ? character.id_weapon : 0}
                        shieldId={withGear ? character.id_shield : 0}
                        helmetId={withGear ? character.id_helmet : 0}
                        direction={heading}
                        scale={1.4}
                        framed={false}
                        className="bg-transparent"
                    />
                </div>

                <div className="flex justify-center gap-2">
                    <button type="button" aria-pressed={!withGear} onClick={() => setWithGear(false)} className={optionClass(!withGear)}>
                        Sin equipo
                    </button>
                    <button type="button" aria-pressed={withGear} onClick={() => setWithGear(true)} className={optionClass(withGear)}>
                        Con tu equipo
                    </button>
                    <button type="button" onClick={turn} aria-label="Girar" className={`${optionClass(false)} flex items-center gap-1`}>
                        <RotateCw size={14} aria-hidden="true" /> Girar
                    </button>
                </div>

                <div className="mt-4 flex flex-wrap justify-center gap-2" role="group" aria-label="Caras">
                    {faces.map((id, index) => (
                        <button
                            key={id}
                            type="button"
                            aria-label={`Rostro ${index + 1}`}
                            aria-pressed={id === headId}
                            onClick={() => setHeadId(id)}
                            className={`flex h-14 w-14 items-center justify-center border bg-black/60 transition duration-150 ${focusRing} ${
                                id === headId
                                    ? "border-[#d6a62d] bg-[#2a2010] shadow-[0_0_10px_rgba(214,166,45,0.45)]"
                                    : "border-[#41351f] opacity-75 hover:border-[#9c7a2a] hover:opacity-100"
                            }`}
                        >
                            <RacePortrait headId={id} label={String(index + 1)} size={48} />
                        </button>
                    ))}
                </div>

                <p className="mt-3 min-h-5 text-center text-[13px] text-[#e2706b]" role="alert">
                    {error}
                </p>
                <div className="mt-2 flex justify-end gap-2">
                    <button type="button" onClick={onClose} className={`border border-[#41351f] px-4 py-2 text-sm text-[#cbb892] hover:text-[#f3e6b8] ${focusRing}`}>
                        Cancelar
                    </button>
                    <button
                        type="button"
                        onClick={() => void save()}
                        disabled={saving || headId === character.id_head}
                        className={`border border-[#d6a62d] bg-[#2a2010] px-4 py-2 text-sm text-[#f3e6b8] transition duration-150 hover:bg-[#3a2c14] disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`}
                    >
                        {saving ? "Guardando..." : "Usar esta cara"}
                    </button>
                </div>
            </div>
        </div>
    );
}
