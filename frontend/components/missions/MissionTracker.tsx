"use client";

import React from "react";
import { BookOpen, DoorOpen, Plus, ScrollText, X } from "lucide-react";
import type { DungeonEntrance, MissionGuidePayload, QuestEntryState, SkillsState, StoryStatePayload } from "../../lib/aowProtocol";
import { useIsMobile } from "../../hooks/useIsMobile";
import { useStoryBoss } from "../../lib/combatMusic";
import { storyPlace, storyTravel } from "../story/storyWay";
import { MissionNote, MissionWay, wayTo, type MissionPlayer, type MissionTone } from "./missionWay";

// Lo que cada uno eligió seguir (en el menú, pestaña Misiones), en la esquina de arriba a la izquierda del mapa: qué hay
// que hacer y a cuántos pasos o mapas queda. Si no sigue nada, no ocupa lugar. En el celular ahí están los datos del
// personaje: va al lado, en un renglón por misión, y se saca desde el menú.
type Props = {
    story?: StoryStatePayload;
    quests?: QuestEntryState[];
    guide?: MissionGuidePayload;
    // La entrada de mazmorra que eligió seguir, en la pestaña Mazmorras.
    dungeon?: DungeonEntrance;
    onOpenDungeons?: () => void;
    player?: MissionPlayer | null;
    skills?: SkillsState | null;
    castsSpells?: boolean;
    insideDungeon?: boolean;
    onOpenSkills?: () => void;
    onOpen: (mission: "historia" | number) => void;
    onSendCommand?: (command: string) => void;
};

const PHONE_PLACE: React.CSSProperties = { left: "calc(env(safe-area-inset-left, 0px) + 236px)", top: 8, width: "min(280px, calc(100% - 430px))" };

export default function MissionTracker({ story, quests = [], guide, dungeon, onOpenDungeons, player = null, skills, castsSpells, insideDungeon = false, onOpenSkills, onOpen, onSendCommand }: Props) {
    const { isMobile } = useIsMobile();
    const corner = useMapCorner();
    const fighting = useStoryBoss() !== null;
    const [hint, dismissHint] = useSkillsHint(skills, castsSpells);
    const send = (command: string) => onSendCommand?.(command);
    // Peleando con un jefe, arriba va su barra.
    if (fighting) return null;
    const tracked = quests.filter((quest) => quest.siguiendo);
    const showStory = Boolean(story?.activa);
    const entrance = insideDungeon ? undefined : dungeon;
    if (!showStory && !tracked.length && !entrance && !hint) return null;
    const travel = story ? storyTravel(story, player?.map) : null;
    const place = story ? storyPlace(story, player?.map) : null;

    if (isMobile) {
        const storyWay = story ? wayTo(guide?.historia, player, story.marcas) : null;
        return (
            // En una mazmorra, arriba está su cartel, y las misiones comunes no avanzan ahí adentro.
            <div style={insideDungeon ? { ...PHONE_PLACE, top: 60 } : PHONE_PLACE} className="fixed z-[58]">
                <ul data-testid="mission-tracker" className="flex flex-col items-start gap-1 text-stone-100">
                    {showStory && story && place ? (
                        <PhoneLine tone="historia" testId="story-objective" text={place.objetivo} count={story.avance ? `${story.avance.hechos}/${story.avance.total}` : null} onOpen={() => onOpen("historia")}>
                            <MissionWay short tone="historia" way={storyWay} />
                        </PhoneLine>
                    ) : null}
                    {showStory && travel && !place?.oferta ? (
                        <li>
                            <button type="button" data-testid="story-go" onClick={() => send("/historia entrar")} className="h-8 rounded-lg border border-violet-200/60 bg-violet-600/80 px-3 text-xs font-semibold text-white">
                                {travel}
                            </button>
                        </li>
                    ) : null}
                    {entrance ? (
                        <PhoneLine testId="dungeon-objective" icon={DoorOpen} text={entrance.nombre} onOpen={() => onOpenDungeons?.()}>
                            <MissionWay short way={wayTo(guide?.mazmorra, player)} />
                        </PhoneLine>
                    ) : null}
                    {(insideDungeon ? [] : tracked).map((quest) => {
                        const next = quest.objectives.find((objective) => objective.current < objective.amount);
                        return (
                            <PhoneLine
                                key={quest.id}
                                testId={`quest-objective-${quest.id}`}
                                text={quest.status === "ready" || !next ? `Entregar: ${quest.name}` : next.name}
                                count={quest.status === "ready" || !next ? null : `${next.current}/${next.amount}`}
                                onOpen={() => onOpen(quest.id)}
                            >
                                <MissionWay short way={wayTo(guide?.misiones[quest.id], player)} />
                            </PhoneLine>
                        );
                    })}
                    {hint && onOpenSkills ? (
                        <li>
                            <button type="button" data-testid="story-skills-hint" onClick={onOpenSkills} className="flex items-center gap-2 rounded-lg border border-amber-300/40 bg-[#3a1510]/90 px-3 py-1.5 text-left text-xs leading-snug text-amber-50">
                                <Plus aria-hidden="true" className="h-4 w-4 shrink-0 text-amber-300" />
                                {hint}
                            </button>
                        </li>
                    ) : null}
                </ul>
            </div>
        );
    }

    return (
        <div style={corner} className="fixed z-[58] flex w-[min(62vw,264px)] flex-col gap-2">
            {showStory || tracked.length || entrance ? (
                <ul data-testid="mission-tracker" className="flex flex-col gap-1.5 text-stone-100">
                    {showStory && story && place ? (
                        <TrackedMission
                            tone="historia"
                            testId="story-objective"
                            title={story.empezada ? `Acto ${["", "I", "II", "III"][story.acto]}: ${place.donde}` : `Historia: ${place.donde}`}
                            onOpen={() => onOpen("historia")}
                            onHide={() => send("/historia mostrar 0")}
                            footer={
                                travel && !place.oferta ? (
                                    <button type="button" data-testid="story-go" onClick={() => send("/historia entrar")} className="-mt-1 mb-2 ml-3 rounded text-xs font-semibold text-violet-200 underline decoration-violet-200/50 underline-offset-4 transition-colors hover:text-white">
                                        {travel}
                                    </button>
                                ) : null
                            }
                        >
                            <Objective text={place.objetivo} count={story.avance ? `${story.avance.hechos} de ${story.avance.total}` : null} />
                            <MissionWay tone="historia" way={wayTo(guide?.historia, player, story.marcas)} />
                        </TrackedMission>
                    ) : null}
                    {entrance ? (
                        <TrackedMission testId="dungeon-objective" icon={DoorOpen} title="Mazmorra" onOpen={() => onOpenDungeons?.()} onHide={() => send(`/mazmorra seguir ${entrance.id}`)}>
                            <Objective text={entrance.nombre} />
                            <MissionWay way={wayTo(guide?.mazmorra, player)} />
                        </TrackedMission>
                    ) : null}
                    {tracked.map((quest) => (
                        <TrackedMission key={quest.id} testId={`quest-objective-${quest.id}`} title={quest.name} onOpen={() => onOpen(quest.id)} onHide={() => send(`/questseguir ${quest.id} 0`)}>
                            {quest.status === "ready" ? (
                                <Objective text={guide?.misiones[quest.id]?.que ? `Cumplida: entregásela a ${guide.misiones[quest.id].que}` : "Cumplida: andá a entregarla"} />
                            ) : (
                                quest.objectives
                                    .filter((objective) => objective.current < objective.amount)
                                    .map((objective) => <Objective key={`${objective.type}-${objective.index}`} text={objective.name} count={`${objective.current} de ${objective.amount}`} />)
                            )}
                            <MissionWay way={wayTo(guide?.misiones[quest.id], player)} />
                            <MissionNote way={guide?.misiones[quest.id]} />
                        </TrackedMission>
                    ))}
                </ul>
            ) : null}
            {hint && onOpenSkills ? (
                <div className="relative">
                    <button type="button" data-testid="story-skills-hint" onClick={onOpenSkills} className="flex w-full items-center gap-2 rounded-lg border border-amber-300/40 bg-[#3a1510]/90 py-2 pl-3 pr-9 text-left text-sm leading-snug text-amber-50 shadow-[0_10px_30px_rgba(0,0,0,0.45)] transition-colors hover:border-amber-200/80">
                        <Plus aria-hidden="true" className="h-4 w-4 shrink-0 text-amber-300" />
                        {hint}
                    </button>
                    <HideButton label="Sacar este aviso" onClick={dismissHint} />
                </div>
            ) : null}
        </div>
    );
}

function TrackedMission({ title, testId, tone = "comun", icon, footer, onOpen, onHide, children }: { title: string; testId: string; tone?: MissionTone; icon?: typeof ScrollText; footer?: React.ReactNode; onOpen: () => void; onHide: () => void; children: React.ReactNode }) {
    const isStory = tone === "historia";
    const Icon = icon ?? (isStory ? BookOpen : ScrollText);
    return (
        <li className={`relative overflow-hidden rounded-lg border shadow-[0_10px_30px_rgba(0,0,0,0.45)] ${isStory ? "border-violet-300/50 bg-[#1b1233]/88" : "border-amber-300/20 bg-[#0d0907]/78"}`}>
            <button type="button" data-testid={testId} onClick={onOpen} title="Ver en Misiones" className="flex w-full flex-col gap-1 py-2 pl-3 pr-9 text-left transition-colors hover:bg-white/5">
                <span className={`flex max-w-full items-center gap-1.5 text-xs ${isStory ? "text-violet-200" : "text-amber-200/85"}`}>
                    <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{title}</span>
                </span>
                {children}
            </button>
            {footer}
            <HideButton label={`Sacar de la pantalla: ${title}`} onClick={onHide} />
        </li>
    );
}

function PhoneLine({ testId, tone = "comun", icon, text, count, onOpen, children }: { testId: string; tone?: MissionTone; icon?: typeof ScrollText; text: string; count?: string | null; onOpen: () => void; children: React.ReactNode }) {
    const isStory = tone === "historia";
    const Icon = icon ?? (isStory ? BookOpen : ScrollText);
    return (
        <li className="max-w-full">
            <button type="button" data-testid={testId} onClick={onOpen} className={`flex h-8 max-w-full items-center gap-2 rounded-lg border px-2.5 text-xs ${isStory ? "border-violet-300/50 bg-[#1b1233]/85" : "border-amber-300/20 bg-[#0d0907]/70"}`}>
                <Icon aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${isStory ? "text-violet-200" : "text-amber-200"}`} />
                <span className="truncate">{text}</span>
                {count ? <span className="shrink-0 tabular-nums text-stone-300">{count}</span> : null}
                <span className="shrink-0">{children}</span>
            </button>
        </li>
    );
}

function Objective({ text, count }: { text: string; count?: string | null }) {
    return (
        <span className="flex w-full items-baseline justify-between gap-3 text-sm leading-snug">
            <span>{text}</span>
            {count ? <span className="shrink-0 text-xs tabular-nums text-stone-300">{count}</span> : null}
        </span>
    );
}

function HideButton({ label, onClick }: { label: string; onClick: () => void }) {
    return (
        <button type="button" onClick={onClick} aria-label={label} title={label} className="absolute right-0 top-0 flex h-8 w-8 items-center justify-center text-stone-500 transition-colors hover:text-white">
            <X aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
    );
}

// La esquina de arriba a la izquierda del mapa, sin tapar los datos del personaje.
function useMapCorner(): React.CSSProperties {
    const [corner, setCorner] = React.useState({ left: 12, top: 12 });
    React.useEffect(() => {
        const measure = () => {
            const box = document.querySelector("[data-game-viewport]")?.getBoundingClientRect();
            if (!box?.width) return;
            const next = { left: Math.round(Math.max(0, box.left) + 10), top: Math.round(Math.max(0, box.top) + 10) };
            setCorner((current) => (current.left === next.left && current.top === next.top ? current : next));
        };
        measure();
        // El tablero se reacomoda solo (paneles, pantalla completa): con mirar cada tanto alcanza.
        const timer = window.setInterval(measure, 700);
        window.addEventListener("resize", measure);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener("resize", measure);
        };
    }, []);
    return corner;
}

// Un personaje nuevo no puede tirar ni su primer hechizo (pide 6 en magia) hasta que reparte sus puntos.
const MAGIC_SKILL = 1;
const FIRST_SPELL_SKILL = 6;
const HINT_STORAGE_KEY = "ao-skills-hint-hidden";
function useSkillsHint(skills: SkillsState | null | undefined, castsSpells?: boolean): [string | null, () => void] {
    const [hidden, setHidden] = React.useState(false);
    React.useEffect(() => {
        try {
            setHidden(window.localStorage.getItem(HINT_STORAGE_KEY) === "1");
        } catch {
            setHidden(false);
        }
    }, []);
    const dismiss = () => {
        setHidden(true);
        try {
            window.localStorage.setItem(HINT_STORAGE_KEY, "1");
        } catch {
            // Sin almacenamiento, se vuelve a ver la próxima vez.
        }
    };
    if (hidden || !skills || skills.skillPts <= 0) return [null, dismiss];
    if (castsSpells && (skills.values[MAGIC_SKILL] ?? 0) < FIRST_SPELL_SKILL) return ["Para tirar hechizos, poné 6 puntos en Aprendizaje de Magias", dismiss];
    // Con la mitad repartida ya sabe cómo es.
    return [skills.values.some((value) => value > 0) ? null : `Repartí tus ${skills.skillPts} puntos de habilidad`, dismiss];
}
