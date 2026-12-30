/* eslint-disable @next/next/no-img-element */

"use client";

import React from "react";
import ClanProgressionPanel,{type ClanProgressionState} from "./clans/ClanProgressionPanel";
import { createPortal } from "react-dom";
import { formatNumber } from "../lib/number-format";
import { formatStackAmount } from "../lib/itemAmount";
import {
    ChevronDown,
    ChevronUp,
    LogOut,
    Settings,
    Settings2,
    Volume2,
    Sparkles,
    Keyboard,
    X,
    Crown,
    Flame,
    DoorOpen,
    Users,
    UserRoundX,
    Shield,
    Trash2,
    MoreHorizontal,
    Map as MapIcon,
    Search,
    Plus,
    Minus,
    Check,
    Clock3,
    Swords,
    ShoppingBag,
    Music,
    Footprints,
    CloudRain,
    Menu,
    type LucideIcon,
} from "lucide-react";
import type {
    CharacterStatsSnapshot,
    InventoryItem,
    MountStateEntry,
    PlayerHudState,
    QuestEntryState,
    SpellEntry,
} from "../lib/aowProtocol";
import type { GraphicData, ObjectsDB, SpellData } from "../types/game";
import { OBJECT_TYPE } from "../lib/aowProtocol";
import { MIN_SOUND_VOLUMES, type SoundCategory, type SoundVolumes } from "../lib/soundVolumes";
import {
    getTexturePath,
    loadGraphicsDB,
    loadObjectsDB,
    loadSpellsDB,
} from "../utils/gameLoader";
import {
    cloneHotkeySettings,
    expandHotkeyCode,
    formatHotkeyBinding,
    formatHotkeyCode,
    isHotkeyMatch,
    sanitizeHotkeyCodes,
    type HotkeyAction,
    type HotkeySettings,
} from "../lib/hotkeys";
import {
    detectHardwareAccelerationDiagnostics,
    type BrowserHardwareAccelerationHelp,
} from "../lib/hardware-acceleration";
import WoaoHubModal, { type WoaoHubTab } from "./WoaoHubModal";
import TransmogModal from "./transmog/TransmogModal";
import EquipmentPanel, { getInventoryItemEquipmentKind } from "./EquipmentPanel";
import { formatItemNameWithRarity, getRarityName, getRarityTextColor, getRaritySlotClasses } from "../lib/itemRarity";
import { getEquippedItemAction } from "../lib/equipmentKinds";
import DonationShopModal from "./transmog/DonationShopModal";
import DungeonOverlay, { DungeonMinimapFog } from "./DungeonOverlay";
import MissionTracker from "./missions/MissionTracker";
import StoryOverlay from "./story/StoryOverlay";
import { DungeonBar, DungeonMusicPlayer } from "./DungeonBackpack";
import SkillsModal from "./SkillsModal";
import PanelVitals from "./PanelVitals";
import PanelStatusLine from "./PanelStatusLine";
import WorldMusicPlayer from "./WorldMusicPlayer";
import type { SkillsState } from "../lib/aowProtocol";
import type { EnvironmentState } from "../lib/aowProtocol";
import {
    formatSpecialRewardBonusLine,
    getSpecialItemAccent,
    getSpecialItemSlotClasses,
} from "../lib/specialItems";

type InventoryFloatingPanelProps = {
    hud: PlayerHudState | null;
    mapName?: string;
    connected?: boolean;
    characterStatsSnapshot?: CharacterStatsSnapshot | null;
    skillsState?: SkillsState | null;
    environment?: EnvironmentState | null;
    onAssignSkill?: (skillId: number) => void;
    panelHeight?: number | string;
    portalTarget?: HTMLElement | null;
    minimapHost?: HTMLElement | null;
    minimapVisible?: boolean;
    onMinimapVisibleChange?: (visible: boolean) => void;
    selectedSpellSlot: number | null;
    hotkeySettings: HotkeySettings;
    useItemRepeatMs: number;
    soundVolumes: SoundVolumes;
    onHotkeySettingsChange: (settings: HotkeySettings) => void;
    onSoundVolumesChange: (volumes: SoundVolumes) => void;
    onSelectSpell: (slot: number | null) => void;
    onCastSpell: (spell: SpellEntry) => void;
    onMoveSpell?: (slot: number, direction: "up" | "down") => void;
    onReorderSpell?: (sourceSlot: number, targetSlot: number) => void;
    onMoveInventoryItem?: (sourceSlot: number, targetSlot: number) => void;
    onEquipRequest?: (slot: number) => void;
    onUseItemClickRequest?: (slot: number) => void;
    onUseItemURequest?: (slot: number) => void;
    onRangeAttackRequest?: () => void;
    onDropRequest?: (slot: number, amount: number) => void;
    onSendCommand?: (message: string) => void;
    selectedCharacterId?: string | null;
    // Permite abrir el modal de ajustes desde afuera (ej. un botón dedicado
    // en el HUD mobile) sin depender de que el panel completo esté visible -
    // el modal se renderiza en un portal, así que no necesita que el panel
    // que lo contiene deje de estar oculto.
    openSettingsRequest?: { token: number } | null;
    // Versión mobile del modal de ajustes: scrolleable, sin opciones que
    // solo aplican a desktop (teclas, minimapa junto al chat) y con los
    // accesos del menú (Party, Clanes, Misiones...) que en mobile no tienen
    // otro lugar donde vivir.
    compactSettings?: boolean;
    // Salir del juego (desconecta con la espera de /salir y vuelve al home).
    onLogoutRequest?: () => void;
    onToggleSeguroRequest?: () => void;
    onToggleClanSeguroRequest?: () => void;
    // Arena (todos contra todos): los accesos del mundo abierto quedan deshabilitados.
    arenaMode?: boolean;
    auctionPanel?: React.ReactNode;
    onOpenAuctionHouse?: () => void;
    onCloseAuctionHouse?: () => void;
};

type HardwareAccelerationWarning = {
    details: string;
    help: BrowserHardwareAccelerationHelp;
};

type ClanAlignment = "citizen" | "criminal";

type ClanSummary = {
    level:number;
    maxMembers:number;
    id: string;
    name: string;
    alignment: ClanAlignment;
    minJoinLevel: number;
    points: number;
    memberCount: number;
    leaderName: string;
};

type ClanMember = {
    characterId: string;
    name: string;
    classId: number;
    level: number;
    criminal: boolean;
    online: boolean | null;
    role: "leader" | "co_leader" | "member";
    seasonPointsWon: number;
    seasonPointsLost: number;
    lifetimePointsWon: number;
    lifetimePointsLost: number;
};

type ClanRequest = {
    id: string;
    characterId: string;
    name: string;
    classId: number;
    level: number;
    criminal: boolean;
    online: boolean;
    message: string;
    createdAt: string;
};

type ClanDetails = {
    level:number;
    maxMembers:number;
    progression?:ClanProgressionState|null;
    id: string;
    name: string;
    alignment: ClanAlignment;
    minJoinLevel: number;
    points: number;
    leaderCharacterId: string;
    leaderName: string;
    memberCount: number;
    members: ClanMember[];
    requests: ClanRequest[];
};

type ClanOverview = {
    currentClan: ClanDetails | null;
    clans: ClanSummary[];
    pendingRequestClanId: string | null;
};

function detectHardwareAccelerationWarning(): HardwareAccelerationWarning | null {
    const diagnostics = detectHardwareAccelerationDiagnostics();

    if (!diagnostics.browserHelp || diagnostics.enabled !== false) {
        return null;
    }

    return {
        details:
            diagnostics.details ??
            "Parece que la aceleración por hardware no está disponible.",
        help: diagnostics.browserHelp,
    };
}

function inferFactionFromHud(
    hud: PlayerHudState | null,
    snapshot?: CharacterStatsSnapshot | null,
): "none" | "armada" | "caos" {
    if (snapshot?.factions.activeFaction) {
        return snapshot.factions.activeFaction;
    }

    const normalizedColor = String(hud?.color ?? "")
        .trim()
        .toLowerCase();

    if (normalizedColor === "#00afff") {
        return "armada";
    }

    if (normalizedColor === "#9b0000") {
        return "caos";
    }

    return "none";
}

const classLabels: Record<number, string> = {
    1: "Mago",
    2: "Clerigo",
    3: "Guerrero",
    4: "Asesino",
    5: "Ladron",
    6: "Bardo",
    7: "Druida",
    8: "Paladin",
    9: "Cazador",
    12: "Bandido",
    13: "Pescador",
    14: "Herrero",
    15: "Lenador",
    16: "Minero",
    17: "Carpintero",
    18: "Pirata",
    19: "Ermitano",
    20: "Arquero",
    21: "Domador",
    22: "Chaman",
};

const clanNamePattern = /^[A-Za-z ]+$/;
// Los volúmenes de Configuración, uno por tipo de sonido (lib/soundVolumes.ts).
const SOUND_VOLUME_CONTROLS: Array<{ key: SoundCategory; label: string; icon: LucideIcon; note?: string }> = [
    { key: "musica", label: "Música del mundo", icon: Music },
    { key: "mazmorras", label: "Música de las mazmorras", icon: DoorOpen, note: "Se puede bajar, pero no silenciar." },
    { key: "ambiente", label: "Clima y ambiente", icon: CloudRain },
    { key: "efectos", label: "Efectos", icon: Sparkles },
    { key: "pisadas", label: "Pisadas", icon: Footprints },
];

const CLAN_CREATION_LEVEL_REQUIRED = 30;
const CLAN_CREATION_COST = 150_000;

function normalizeClanSearch(value: string): string {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim()
        .toLowerCase();
}

function getClanMemberNetPoints(member: ClanMember): number {
    return member.seasonPointsWon - member.seasonPointsLost;
}

type HotkeySection = {
    title: string;
    items: Array<{
        action: HotkeyAction;
        label: string;
        description: string;
        slots: number;
    }>;
};

const HOTKEY_SECTIONS: HotkeySection[] = [
    {
        title: "Movimiento",
        items: [
            {
                action: "moveUp",
                label: "Mover arriba",
                description: "",
                slots: 1,
            },
            {
                action: "moveLeft",
                label: "Mover izquierda",
                description: "",
                slots: 1,
            },
            {
                action: "moveDown",
                label: "Mover abajo",
                description: "",
                slots: 1,
            },
            {
                action: "moveRight",
                label: "Mover derecha",
                description: "",
                slots: 1,
            },
        ],
    },
    {
        title: "Mundo y combate",
        items: [
            {
                action: "toggleWorldMap",
                label: "Abrir / cerrar mapa",
                description: "Alterna el mapa del mundo.",
                slots: 1,
            },
            {
                action: "toggleMissions",
                label: "Abrir / cerrar misiones",
                description: "Tus misiones y cuáles seguir en pantalla.",
                slots: 1,
            },
            {
                action: "toggleSeguro",
                label: "Activar / desactivar seguro",
                description: "Alterna el modo seguro del personaje.",
                slots: 1,
            },
            {
                action: "toggleClanSeguro",
                label: "Activar / desactivar seguro de clan",
                description: "Alterna el seguro contra companeros de clan.",
                slots: 1,
            },
            {
                action: "toggleHiddenSkill",
                label: "Ocultarse",
                description: "Intenta usar la habilidad de ocultarse.",
                slots: 1,
            },
            {
                action: "pickupItem",
                label: "Agarrar item",
                description: "Levanta el item del suelo.",
                slots: 1,
            },
            {
                action: "attackOrTarget",
                label: "Atacar / apuntar",
                description: "Ataca con melee o inicia apuntado a distancia.",
                slots: 1,
            },
            {
                action: "meditate",
                label: "Meditar",
                description: "Envía el comando /meditar.",
                slots: 1,
            },
        ],
    },
    {
        title: "Mazmorras",
        items: [
            {
                action: "dungeonItem1",
                label: "Objeto 1",
                description: "Usa el ítem de mazmorra que elegiste para esta tecla en la Mochila (solo en mazmorras).",
                slots: 1,
            },
            {
                action: "dungeonItem2",
                label: "Objeto 2",
                description: "Usa el ítem de mazmorra que elegiste para esta tecla en la Mochila (solo en mazmorras).",
                slots: 1,
            },
        ],
    },
    {
        title: "Inventario y hechizos",
        items: [
            {
                action: "equipItem",
                label: "Equipar item",
                description: "",
                slots: 1,
            },
            {
                action: "useItem",
                label: "Usar item",
                description: "",
                slots: 1,
            },
            {
                action: "dropItem",
                label: "Tirar item",
                description: "",
                slots: 1,
            },
        ],
    },
];

const MIN_SLOTS = 21;
const MAX_USER_SPELLS = 50;
const EMPTY_SPELL_LABEL = "Ninguno";
const HOVER_DELAY_MS = 450;
const DOUBLE_ACTIVATE_WINDOW_MS = 240;
const MINIMAP_PREVIEW_SIZE = 100;
const HUD_ACTION_BUTTON_CLASS =
    "inline-flex min-h-[24px] min-w-0 items-center justify-center gap-0.5 rounded-sm border border-[#6a5132] bg-[linear-gradient(180deg,#3a2a1c_0%,#1a120c_100%)] px-1.5 text-[9px] font-semibold uppercase tracking-[0.04em] text-[#f0e0c4] shadow-[inset_0_1px_0_rgba(255,220,180,0.12)] transition hover:border-[#c49a62] hover:text-amber-50 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:border-[#6a5132] disabled:hover:text-[#f0e0c4]";
// En la Arena los accesos del mundo abierto (tienda, party, misiones, castillos...) no se usan.
const ARENA_DISABLED_CLASS = "disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:brightness-100";
const CASTLE_HUD_ENTRIES = [
    { id: "norte", short: "N", label: "Norte", command: "/castillo norte" },
    { id: "sur", short: "S", label: "Sur", command: "/castillo sur" },
    { id: "fortaleza", short: "F", label: "Fortaleza", command: "/castillos" },
    { id: "este", short: "E", label: "Este", command: "/castillo este" },
    { id: "oeste", short: "O", label: "Oeste", command: "/castillo oeste" },
] as const;
const DYNAMIC_INSTANCE_MAP_START = 30_000;
const DYNAMIC_INSTANCE_MAP_STRIDE = 50;

function resolveBaseInstanceMapId(mapId: number | null | undefined): number | null {
    if (typeof mapId !== "number") {
        return null;
    }

    if (mapId < DYNAMIC_INSTANCE_MAP_START) {
        return mapId;
    }

    return Math.floor(
        (mapId - DYNAMIC_INSTANCE_MAP_START) / DYNAMIC_INSTANCE_MAP_STRIDE,
    );
}
const DEFAULT_MAP_GRID_SIZE = 100;
const WORLD_MAP_MARKER_SIZE = 10;
const WORLD_MAP_ZOOM_LEVELS = [1, 1.5, 2, 3, 4];
const SPELL_LIST_ROW_HEIGHT = 24;
const SPELL_LIST_AUTOSCROLL_EDGE_PX = 22;
const SPELL_LIST_AUTOSCROLL_STEP = 12;
const WORLD_MAP_GRID_URL = "/init/world-map-atlas.json";
const WORLD_MAP_GENERAL_GRID_URL = "/init/world-map-atlas.json";
const WORLD_MAP_SRC = "/imgs/world-map-old.jpg";
const WORLD_MAP_GENERAL_SRC = "/imgs/world-map-old.jpg";

type WorldMapLayoutEntry = {
    id: number;
    gridX?: number;
    gridY?: number;
    leftPct?: number;
    topPct?: number;
    widthPct?: number;
    heightPct?: number;
    control?: number;
    name?: string;
    type?: string;
    info?: string;
    creatures?: string;
    hasOldData?: boolean;
    hasOldHotspot?: boolean;
    hasPreview?: boolean;
    layoutSource?: string;
};

type WorldMapGridData = {
    generatedAt?: string;
    totalCols?: number;
    totalRows?: number;
    visibleMapCount?: number;
    image?: {
        src?: string;
        width?: number;
        height?: number;
        originalWidth?: number;
    };
    maps: WorldMapLayoutEntry[];
};

type WorldMapConnectedPlayer = {
    name: string;
    map: number;
    pos: { x: number; y: number };
};

type WorldMapGrid = {
    maps: Map<number, WorldMapLayoutEntry>;
    mapIdsByGrid: Map<string, number>;
    totalCols: number;
    totalRows: number;
};

const worldMapGridPromises = new Map<string, Promise<WorldMapGridData>>();

function loadWorldMapGrid(url: string) {
    if (!worldMapGridPromises.has(url)) {
        worldMapGridPromises.set(
            url,
            fetch(url, {
                cache: "force-cache",
            }).then(async (response) => {
                if (!response.ok) {
                    throw new Error(
                        `No se pudo cargar ${url}: ${response.status}`,
                    );
                }

                return (await response.json()) as WorldMapGridData;
            }),
        );
    }

    return worldMapGridPromises.get(url)!;
}

function buildWorldMapGrid(worldMapGridData: WorldMapGridData): WorldMapGrid {
    const maps = new Map<number, WorldMapLayoutEntry>();
    const mapIdsByGrid = new Map<string, number>();

    for (const map of worldMapGridData.maps) {
        maps.set(map.id, map);
        if (
            typeof map.gridX === "number" &&
            typeof map.gridY === "number"
        ) {
            mapIdsByGrid.set(`${map.gridX}:${map.gridY}`, map.id);
        }
    }

    return {
        maps,
        mapIdsByGrid,
        totalCols: worldMapGridData.totalCols ?? 1,
        totalRows: worldMapGridData.totalRows ?? 1,
    };
}

function getMinimapImageFrame(
    containerWidth: number,
    containerHeight: number,
    aspectRatio: number,
) {
    const safeAspectRatio =
        Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1;

    if (containerWidth <= 0 || containerHeight <= 0) {
        return null;
    }

    const containerAspect = containerWidth / containerHeight;

    if (safeAspectRatio >= containerAspect) {
        const width = containerWidth;
        const height = containerWidth / safeAspectRatio;

        return {
            left: 0,
            top: (containerHeight - height) / 2,
            width,
            height,
        };
    }

    const height = containerHeight;
    const width = containerHeight * safeAspectRatio;

    return {
        left: (containerWidth - width) / 2,
        top: 0,
        width,
        height,
    };
}

function getMinimapMarkerStyle(
    pos: { x: number; y: number } | null | undefined,
    frame: {
        left: number;
        top: number;
        width: number;
        height: number;
    } | null,
) {
    if (!pos || !frame) {
        return null;
    }

    const maxCoordinate = DEFAULT_MAP_GRID_SIZE;
    const normalizedX = Math.max(
        0,
        Math.min(1, (pos.x - 0.5) / maxCoordinate),
    );
    const normalizedY = Math.max(
        0,
        Math.min(1, (pos.y - 0.5) / maxCoordinate),
    );

    return {
        left: `${frame.left + normalizedX * frame.width}px`,
        top: `${frame.top + normalizedY * frame.height}px`,
    };
}

function getWorldMapMarkerStyle(
    worldMapGrid: WorldMapGrid | null,
    mapId: number | null,
    pos: { x: number; y: number } | null | undefined,
) {
    if (!worldMapGrid || !mapId || !pos) {
        return null;
    }

    const mapLayout = worldMapGrid.maps.get(mapId);

    if (!mapLayout) {
        return null;
    }

    const normalizedX = Math.max(
        0,
        Math.min(1, (pos.x - 0.5) / DEFAULT_MAP_GRID_SIZE),
    );
    const normalizedY = Math.max(
        0,
        Math.min(1, (pos.y - 0.5) / DEFAULT_MAP_GRID_SIZE),
    );
    if (
        typeof mapLayout.leftPct === "number" &&
        typeof mapLayout.topPct === "number" &&
        typeof mapLayout.widthPct === "number" &&
        typeof mapLayout.heightPct === "number"
    ) {
        return {
            left: `${mapLayout.leftPct + normalizedX * mapLayout.widthPct}%`,
            top: `${mapLayout.topPct + normalizedY * mapLayout.heightPct}%`,
        };
    }

    if (
        typeof mapLayout.gridX !== "number" ||
        typeof mapLayout.gridY !== "number"
    ) {
        return null;
    }

    const left =
        ((mapLayout.gridX + normalizedX) / worldMapGrid.totalCols) * 100;
    const top =
        ((mapLayout.gridY + normalizedY) / worldMapGrid.totalRows) * 100;

    return {
        left: `${left}%`,
        top: `${top}%`,
    };
}

function getWorldMapCellStyle(
    worldMapGrid: WorldMapGrid | null,
    entry: WorldMapLayoutEntry,
) {
    if (
        typeof entry.leftPct === "number" &&
        typeof entry.topPct === "number" &&
        typeof entry.widthPct === "number" &&
        typeof entry.heightPct === "number"
    ) {
        return {
            left: `${entry.leftPct}%`,
            top: `${entry.topPct}%`,
            width: `${entry.widthPct}%`,
            height: `${entry.heightPct}%`,
        };
    }

    if (
        !worldMapGrid ||
        typeof entry.gridX !== "number" ||
        typeof entry.gridY !== "number"
    ) {
        return null;
    }

    return {
        left: `${(entry.gridX / worldMapGrid.totalCols) * 100}%`,
        top: `${(entry.gridY / worldMapGrid.totalRows) * 100}%`,
        width: `${(1 / worldMapGrid.totalCols) * 100}%`,
        height: `${(1 / worldMapGrid.totalRows) * 100}%`,
    };
}

function normalizeWorldMapSearch(value: string) {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();
}

function isWorldMapSearchMatch(entry: WorldMapLayoutEntry, search: string) {
    if (!search) {
        return true;
    }

    const haystack = normalizeWorldMapSearch(
        [
            entry.id,
            entry.name,
            entry.type,
            entry.info,
            entry.creatures,
        ]
            .filter(Boolean)
            .join(" "),
    );

    return haystack.includes(search);
}

function ItemGraphic({
    graphicData,
    name,
}: {
    graphicData?: GraphicData;
    name: string;
}) {
    if (!graphicData?.numFile) {
        return <div className="h-8 w-8 bg-black/20" />;
    }

    const scale = Math.min(
        1,
        28 / Math.max(graphicData.width, graphicData.height, 1),
    );

    return (
        <div className="relative h-8 w-8 overflow-hidden">
            <div
                aria-label={name}
                className="absolute left-1/2 top-1/2 bg-no-repeat"
                style={{
                    width: graphicData.width,
                    height: graphicData.height,
                    backgroundImage: `url(${getTexturePath(graphicData)})`,
                    backgroundPosition: `-${graphicData.sX}px -${graphicData.sY}px`,
                    transform: `translate(-50%, -50%) scale(${scale})`,
                    transformOrigin: "center",
                }}
            />
        </div>
    );
}

function MountHudIcon({
    mount,
    objectsDB,
    graphicsDB,
}: {
    mount: MountStateEntry;
    objectsDB: ObjectsDB | null;
    graphicsDB: Record<string, GraphicData> | null;
}) {
    const objectData = objectsDB?.[mount.itemId.toString()];
    const graphicData =
        objectData?.grhIndex !== undefined
            ? graphicsDB?.[objectData.grhIndex.toString()]
            : undefined;

    if (!graphicData?.numFile) {
        return (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-amber-200/15 bg-black/25">
                <Crown className="h-5 w-5 text-amber-300/80" />
            </div>
        );
    }

    const scale = Math.min(
        1,
        34 / Math.max(graphicData.width, graphicData.height, 1),
    );

    return (
        <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded border border-amber-200/15 bg-black/25">
            <div
                aria-label={mount.name}
                className="absolute left-1/2 top-1/2 bg-no-repeat"
                style={{
                    width: graphicData.width,
                    height: graphicData.height,
                    backgroundImage: `url(${getTexturePath(graphicData)})`,
                    backgroundPosition: `-${graphicData.sX}px -${graphicData.sY}px`,
                    transform: `translate(-50%, -50%) scale(${scale})`,
                    transformOrigin: "center",
                }}
            />
        </div>
    );
}

function ActiveMountHud({
    mount,
    objectsDB,
    graphicsDB,
}: {
    mount: MountStateEntry | null;
    objectsDB: ObjectsDB | null;
    graphicsDB: Record<string, GraphicData> | null;
}) {
    if (!mount) {
        return (
            <div className="flex h-[42px] min-w-0 flex-1 items-center justify-center border-l border-amber-200/10 pl-2 text-[9px] font-semibold uppercase tracking-[0.08em] text-stone-500">
                Sin montura
            </div>
        );
    }

    const expRequired = Math.max(0, mount.expRequired);
    const exp = Math.max(0, mount.exp);
    const expRatio =
        expRequired > 0 ? Math.max(0, Math.min(1, exp / expRequired)) : 0;

    return (
        <div className="flex h-[42px] min-w-0 flex-1 items-center gap-2 border-l border-amber-200/10 pl-2">
            <MountHudIcon
                mount={mount}
                objectsDB={objectsDB}
                graphicsDB={graphicsDB}
            />
            <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                    <p className="truncate text-[10px] font-semibold leading-tight text-amber-100">
                        {mount.name}
                    </p>
                    <p className="shrink-0 text-[7px] font-semibold uppercase text-[#d7c4a4]">
                        Nv {mount.level}
                    </p>
                </div>
                <div className="mt-0.5 h-[6px] overflow-hidden rounded-[2px] border border-[#6d512a] bg-black/60">
                    <div
                        className="h-full bg-[linear-gradient(90deg,#2fb8ed,#f3c94b)]"
                        style={{ width: `${expRatio * 100}%` }}
                    />
                </div>
                <p className="mt-0.5 truncate text-[8px] font-semibold tabular-nums text-[#cbb18e]">
                    EXP {formatNumber(exp)}/{formatNumber(expRequired)}
                </p>
            </div>
        </div>
    );
}

function CastleHud({
    onSendCommand,
    castleState,
    disabled = false,
}: {
    onSendCommand?: (message: string) => void;
    castleState?: PlayerHudState["castleState"];
    disabled?: boolean;
}) {
    return (
        <div
            className={`flex w-[104px] shrink-0 items-end justify-end gap-0.5 ${
                disabled ? "opacity-35" : ""
            }`}
        >
            {CASTLE_HUD_ENTRIES.map((entry) => {
                const isFortress = entry.id === "fortaleza";
                const underAttack = Boolean(
                    castleState?.underAttack?.[entry.id],
                );

                return (
                    <button
                        key={entry.id}
                        type="button"
                        onClick={() => onSendCommand?.(entry.command)}
                        disabled={disabled}
                        className="group flex w-5 shrink-0 flex-col items-center gap-0.5 text-[8px] font-semibold text-[#d7c4a4] transition hover:text-amber-100 disabled:pointer-events-none"
                        title={entry.label}
                        aria-label={entry.label}
                    >
                        <span
                            className={`relative flex h-[18px] w-[18px] items-center justify-center border ${
                                isFortress
                                    ? "border-amber-300/65 bg-amber-400/20 text-amber-100 shadow-[0_0_10px_rgba(251,191,36,0.28)]"
                                    : "border-stone-500/35 bg-black/25 text-stone-400"
                            } ${
                                underAttack
                                    ? "border-orange-300/80 text-orange-100 shadow-[0_0_12px_rgba(249,115,22,0.55)]"
                                    : ""
                            } group-hover:border-amber-300/70`}
                        >
                            {underAttack ? (
                                <Flame
                                    aria-hidden="true"
                                    className="absolute -top-2.5 h-3.5 w-3.5 animate-pulse fill-orange-400/80 text-orange-300 drop-shadow-[0_0_5px_rgba(251,146,60,0.8)]"
                                    strokeWidth={2.2}
                                />
                            ) : null}
                            <Crown
                                aria-hidden="true"
                                className="h-3 w-3"
                                strokeWidth={2.1}
                            />
                        </span>
                        <span className="leading-none">{entry.short}</span>
                    </button>
                );
            })}
        </div>
    );
}

export function VitalBar({
    label,
    value,
    max,
    fromColor,
    toColor,
}: {
    label: string;
    value: number;
    max: number;
    fromColor: string;
    toColor: string;
}) {
    const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;

    return (
        <div className="flex h-[11px] items-center gap-1">
            <span className="w-[44px] shrink-0 text-[9px] font-semibold uppercase tracking-[0.04em] text-[#d7c4a4]">
                {label}
            </span>
            <div className="relative h-[7px] min-w-0 flex-1 overflow-hidden rounded-[2px] border border-[#8b6b3e]/90 bg-black/65">
                <div
                    className="absolute inset-y-0 left-0"
                    style={{
                        width: `${ratio * 100}%`,
                        background: `linear-gradient(90deg, ${fromColor}, ${toColor})`,
                    }}
                />
                <div className="pointer-events-none absolute inset-0 bg-linear-to-b from-white/22 to-transparent" />
            </div>
            <span className="w-[48px] shrink-0 text-right text-[9px] font-semibold tabular-nums leading-none text-[#f4ead6]">
                {value}/{max}
            </span>
        </div>
    );
}

export function VitalBars({
    hp,
    maxHp,
    mana,
    maxMana,
    sta,
    maxSta,
    hambre,
    maxHambre,
    sed,
    maxSed,
}: {
    hp: number;
    maxHp: number;
    mana: number;
    maxMana: number;
    sta: number;
    maxSta: number;
    hambre: number;
    maxHambre: number;
    sed: number;
    maxSed: number;
}) {
    // Hambre y sed en 0 a la vez: el personaje está perdiendo vida y estamina.
    // La barra de vida se pinta bordó para que se note de un vistazo.
    const isStarving = hambre <= 0 && sed <= 0;

    return (
        <div className="space-y-0.5">
            <VitalBar
                label="Energia"
                value={sta}
                max={maxSta}
                fromColor="#7a5b12"
                toColor="#e6c35a"
            />
            <VitalBar
                label="Vida"
                value={hp}
                max={maxHp}
                fromColor={isStarving ? "#4a0a12" : "#951212"}
                toColor={isStarving ? "#7a1224" : "#f06b34"}
            />
            <VitalBar
                label="Mana"
                value={mana}
                max={maxMana}
                fromColor="#0e436f"
                toColor="#2fb8ed"
            />
            <VitalBar
                label="Hambre"
                value={hambre}
                max={maxHambre}
                fromColor={hambre <= 0 ? "#4a0a12" : "#6b3a12"}
                toColor={hambre <= 0 ? "#7a1224" : "#d4893a"}
            />
            <VitalBar
                label="Sed"
                value={sed}
                max={maxSed}
                fromColor={sed <= 0 ? "#4a0a12" : "#1a5f73"}
                toColor={sed <= 0 ? "#7a1224" : "#5ad0e6"}
            />
            {isStarving ? (
                <p className="pl-[52px] text-[8px] font-semibold uppercase tracking-[0.03em] text-[#e08a8a]">
                    Hambre y sed te están quitando vida
                </p>
            ) : null}
        </div>
    );
}

function RankedGameplayOverlay({
    hud,
    onSendCommand,
}: {
    hud: PlayerHudState | null;
    onSendCommand?: (message: string) => void;
}) {
    const rankedState = hud?.rankedState ?? null;
    const confirmation = rankedState?.confirmation ?? null;
    const match = rankedState?.match ?? null;
    const confirmationId = confirmation?.id ?? null;
    const [now, setNow] = React.useState(() => Date.now());

    React.useEffect(() => {
        if (!confirmationId && !match?.lockedUntil) {
            return;
        }

        const timer = window.setInterval(() => setNow(Date.now()), 120);
        return () => window.clearInterval(timer);
    }, [confirmationId, match?.id, match?.lockedUntil]);

    if (!rankedState || (!confirmation && !match)) {
        return null;
    }

    const ownScore = match ? (match.team === "A" ? match.scoreA : match.scoreB) : 0;
    const enemyScore = match ? (match.team === "A" ? match.scoreB : match.scoreA) : 0;
    const countdownMs = match?.lockedUntil ? Math.max(0, match.lockedUntil - now) : 0;
    const countdownSeconds = Math.ceil(countdownMs / 1000);
    const confirmationRemainingMs = confirmation ? Math.max(0, confirmation.expiresAt - now) : 0;
    const confirmationRatio = confirmation ? Math.max(0, Math.min(1, confirmationRemainingMs / 20_000)) : 0;

    return (
        <>
            {match ? (
                <div className="pointer-events-none fixed left-1/2 top-[168px] z-[78] -translate-x-1/2 max-[900px]:top-16">
                    <div className="min-w-[360px] rounded border border-amber-300/35 bg-[#100905]/92 px-5 py-2 text-center text-stone-100 shadow-[0_16px_40px_rgba(0,0,0,0.55)]">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-amber-200/80">
                            Ranked {match.mode === "RANKED_2V2" ? "2 vs 2" : "1 vs 1"}
                        </p>
                        <div className="mt-1 grid grid-cols-[minmax(0,1fr)_92px_minmax(0,1fr)] items-center gap-3">
                            <span className="truncate text-right text-sm font-bold text-stone-50">
                                {hud?.nameCharacter || "Vos"}
                            </span>
                            <span className="rounded border border-amber-300/35 bg-black/45 px-3 py-1 text-xl font-black tabular-nums text-amber-100">
                                {ownScore} vs {enemyScore}
                            </span>
                            <span className="truncate text-left text-sm font-bold text-stone-50">
                                {match.opponentName || "Rival"}
                            </span>
                        </div>
                    </div>
                </div>
            ) : null}

            {match && countdownMs > 0 ? (
                <div className="pointer-events-none fixed left-1/2 top-[252px] z-[79] -translate-x-1/2 text-center max-[900px]:top-[132px]">
                    <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-full border border-amber-300/70 bg-[radial-gradient(circle_at_50%_35%,rgba(250,204,21,0.32),rgba(27,12,4,0.96)_66%)] text-5xl font-black tabular-nums text-amber-100 shadow-[0_0_32px_rgba(245,158,11,0.42)]">
                        {countdownSeconds}
                    </div>
                    <p className="mt-2 rounded border border-amber-300/25 bg-black/70 px-4 py-1 text-xs font-bold uppercase tracking-[0.22em] text-amber-100">
                        Preparense
                    </p>
                </div>
            ) : null}

            {confirmation ? (
                <div className="fixed left-1/2 top-[238px] z-[86] w-[min(520px,calc(100vw-28px))] -translate-x-1/2 rounded border border-amber-300/45 bg-[#130b06]/96 p-4 text-stone-100 shadow-[0_24px_70px_rgba(0,0,0,0.68)] max-[900px]:top-[118px]">
                    <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                            <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-amber-200">
                                Duelo Ranked
                            </p>
                            <h3 className="mt-1 text-xl font-black text-stone-50">{confirmation.title}</h3>
                            <p className="mt-1 text-sm text-stone-300">{confirmation.description}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1 rounded border border-amber-300/25 bg-black/35 px-2 py-1 text-sm font-black tabular-nums text-amber-100">
                            <Clock3 className="h-4 w-4" />
                            {Math.ceil(confirmationRemainingMs / 1000)}s
                        </div>
                    </div>
                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-stone-800">
                        <div
                            className="h-full rounded-full bg-amber-300 transition-[width]"
                            style={{ width: `${Math.round(confirmationRatio * 100)}%` }}
                        />
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                        {confirmation.participants.map((participant) => (
                            <span
                                key={participant.id}
                                className={`rounded border px-2.5 py-1 text-xs font-bold ${
                                    participant.accepted
                                        ? "border-emerald-400/40 bg-emerald-950/35 text-emerald-200"
                                        : "border-stone-600/45 bg-black/30 text-stone-300"
                                }`}
                            >
                                {participant.accepted ? "OK " : ""}
                                {participant.name}
                            </span>
                        ))}
                    </div>
                    <div className="mt-4 flex justify-end gap-2">
                        <button
                            type="button"
                            onClick={() => onSendCommand?.("/rankedrechazar")}
                            className="flex h-10 min-w-[120px] items-center justify-center gap-2 rounded border border-stone-600/80 bg-black/20 px-4 text-sm font-bold text-stone-100 transition hover:border-stone-400"
                        >
                            <X className="h-4 w-4" />
                            Rechazar
                        </button>
                        <button
                            type="button"
                            onClick={() => onSendCommand?.("/rankedaceptar")}
                            disabled={confirmation.accepted}
                            className="flex h-10 min-w-[140px] items-center justify-center gap-2 rounded border border-amber-300/80 bg-[linear-gradient(180deg,#f7c84f,#9b5a0c)] px-4 text-sm font-black text-stone-950 transition hover:brightness-110 disabled:cursor-default disabled:border-emerald-400/35 disabled:bg-none disabled:bg-emerald-950/35 disabled:text-emerald-200 disabled:hover:brightness-100"
                        >
                            {confirmation.accepted ? <Check className="h-4 w-4" /> : <Swords className="h-4 w-4" />}
                            {confirmation.accepted ? "Aceptado" : "Aceptar"}
                        </button>
                    </div>
                </div>
            ) : null}
        </>
    );
}

function formatHuntersSeconds(seconds: number): string {
    const safeSeconds = Math.max(0, Math.floor(seconds || 0));
    const minutes = Math.floor(safeSeconds / 60);
    const rest = safeSeconds % 60;
    return `${minutes}:${String(rest).padStart(2, "0")}`;
}

function HuntersGameOverlay({ hud }: { hud: PlayerHudState | null }) {
    const huntersState = hud?.huntersGameState ?? null;

    if (!huntersState?.active) {
        return null;
    }

    const phaseLabel =
        huntersState.statusLabel ||
        (huntersState.phase === "REGISTRATION"
            ? "Inscripcion"
            : huntersState.phase === "ACTIVE"
              ? "Combate activo"
              : huntersState.phase === "PREPARING"
                ? "Preparando"
                : huntersState.phase);
    const primaryCountdown = huntersState.safePhaseActive
        ? huntersState.safePhaseSecondsRemaining
        : huntersState.zoneSecondsRemaining;

    return (
        <>
            <div className="pointer-events-none fixed left-1/2 top-[168px] z-[77] -translate-x-1/2 max-[900px]:top-16">
                <div className="min-w-[380px] rounded border border-amber-300/35 bg-[#100905]/92 px-5 py-2 text-center text-stone-100 shadow-[0_16px_40px_rgba(0,0,0,0.55)]">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-amber-200/80">
                        Hunters Game
                    </p>
                    <div className="mt-1 grid grid-cols-3 items-center gap-3 text-sm font-bold">
                        <span className="flex items-center justify-center gap-1 text-emerald-200">
                            <Users className="h-4 w-4" />
                            {huntersState.aliveCount}/{huntersState.totalPlayers}
                        </span>
                        <span className="rounded border border-amber-300/35 bg-black/45 px-3 py-1 text-base font-black uppercase text-amber-100">
                            {phaseLabel}
                        </span>
                        <span className="flex items-center justify-center gap-1 text-red-200">
                            <Swords className="h-4 w-4" />
                            {huntersState.kills}
                        </span>
                    </div>
                    {primaryCountdown > 0 ? (
                        <div className="mt-1 flex items-center justify-center gap-1 text-xs font-bold text-cyan-100">
                            <Clock3 className="h-3.5 w-3.5" />
                            {huntersState.safePhaseActive ? "PvP en " : "Termina en "}
                            {formatHuntersSeconds(primaryCountdown)}
                        </div>
                    ) : null}
                </div>
            </div>

            {huntersState.killFeed.length > 0 ? (
                <div className="pointer-events-none fixed right-[360px] top-[170px] z-[77] w-[260px] space-y-1 max-[1200px]:right-6 max-[900px]:top-[116px]">
                    {huntersState.killFeed.slice(-3).map((entry) => (
                        <div
                            key={entry.id}
                            className="rounded border border-red-400/25 bg-[#110603]/86 px-3 py-1.5 text-xs font-bold text-stone-100 shadow-[0_10px_30px_rgba(0,0,0,0.35)]"
                        >
                            <span className="text-amber-200">{entry.killerName}</span>
                            <span className="text-stone-400"> mato a </span>
                            <span className="text-red-200">{entry.victimName}</span>
                        </div>
                    ))}
                </div>
            ) : null}
        </>
    );
}

export default function InventoryFloatingPanel({
    hud,
    mapName,
    characterStatsSnapshot,
    skillsState,
    environment,
    onAssignSkill,
    panelHeight,
    portalTarget,
    minimapHost,
    minimapVisible = true,
    onMinimapVisibleChange,
    selectedSpellSlot,
    hotkeySettings,
    useItemRepeatMs,
    soundVolumes,
    onHotkeySettingsChange,
    onSoundVolumesChange,
    onSelectSpell,
    onCastSpell,
    onMoveSpell,
    onReorderSpell,
    onMoveInventoryItem,
    onEquipRequest,
    onUseItemClickRequest,
    onUseItemURequest,
    onRangeAttackRequest,
    onDropRequest,
    onSendCommand,
    selectedCharacterId,
    openSettingsRequest,
    compactSettings = false,
    onLogoutRequest,
    onToggleSeguroRequest,
    onToggleClanSeguroRequest,
    arenaMode = false,
    auctionPanel,
    onOpenAuctionHouse,
    onCloseAuctionHouse,
}: InventoryFloatingPanelProps) {
    const items = React.useMemo(() => hud?.inventory ?? [], [hud?.inventory]);
    const spells = React.useMemo(() => hud?.spells ?? [], [hud?.spells]);
    const [graphicsDB, setGraphicsDB] = React.useState<Record<
        string,
        GraphicData
    > | null>(null);
    const [activeTab, setActiveTab] = React.useState<"inventory" | "spells">(
        "inventory",
    );
    const [rangedWeaponIds, setRangedWeaponIds] = React.useState<Set<number>>(
        new Set(),
    );
    const [objectsDB, setObjectsDB] = React.useState<ObjectsDB | null>(null);
    const [spellsDB, setSpellsDB] = React.useState<Record<
        string,
        SpellData
    > | null>(null);
    const [hoveredItem, setHoveredItem] = React.useState<InventoryItem | null>(
        null,
    );
    const [draggedInventoryItem, setDraggedInventoryItem] =
        React.useState<InventoryItem | null>(null);
    // De dónde salió el arrastre: un lugar del inventario o el panel de equipo.
    const [dragSource, setDragSource] = React.useState<"inventory" | "equipment">(
        "inventory",
    );
    const [dragPointer, setDragPointer] = React.useState({ x: 0, y: 0 });
    // Arrastre con click izquierdo: arranca recién cuando el mouse se mueve
    // unos píxeles, así un click o un doble click siguen funcionando igual.
    const pendingDragCleanupRef = React.useRef<(() => void) | null>(null);
    const [isSpellInfoOpen, setIsSpellInfoOpen] = React.useState(false);
    const [woaoHubTab, setWoaoHubTab] = React.useState<WoaoHubTab | null>(null);
    // Party y Clanes viven como pestañas del Panel WOAO.
    const isClanModalOpen = woaoHubTab === "clanes";
    const [isTransmogOpen, setIsTransmogOpen] = React.useState(false);
    const [isShopOpen, setIsShopOpen] = React.useState(false);
    const [isQuestNpcDialogOpen, setIsQuestNpcDialogOpen] = React.useState(false);
    const [questBoard, setQuestBoard] = React.useState<QuestEntryState[] | null>(null);
    // La misión con la que se abre la pestaña Misiones (la que se tocó en la pantalla).
    const [missionFocus, setMissionFocus] = React.useState<"historia" | number | null>(null);
    const openMissions = React.useCallback((mission: "historia" | number | null = null) => {
        setIsQuestNpcDialogOpen(false);
        setMissionFocus(mission);
        setWoaoHubTab("misiones");
    }, []);
    const missionPlayer = hud?.pos ? { map: Number(hud.map), x: hud.pos.x, y: hud.pos.y } : null;
    const [clanOverview, setClanOverview] = React.useState<ClanOverview | null>(
        null,
    );
    const [clanView, setClanView] = React.useState<
        "list" | "detail" | "manage" | "create" | "ranking"
    >("list");
    const [clanLoading, setClanLoading] = React.useState(false);
    const [clanError, setClanError] = React.useState<string | null>(null);
    const [selectedClanId, setSelectedClanId] = React.useState<string | null>(
        null,
    );
    const [selectedClanDetails, setSelectedClanDetails] =
        React.useState<ClanDetails | null>(null);
    const [clanListSearch, setClanListSearch] = React.useState("");
    const [clanRankingSearch, setClanRankingSearch] = React.useState("");
    const [clanMemberSearch, setClanMemberSearch] = React.useState("");
    const [clanMemberSort, setClanMemberSort] = React.useState<
        "points_desc" | "points_asc" | "name"
    >("points_desc");
    const [clanCreateName, setClanCreateName] = React.useState("");
    const [clanCreateMinLevel, setClanCreateMinLevel] = React.useState("1");
    const [clanRequestMessage, setClanRequestMessage] = React.useState("");
    const [clanRequestSubmitting, setClanRequestSubmitting] =
        React.useState(false);
    const [clanReviewActionId, setClanReviewActionId] = React.useState<
        string | null
    >(null);
    const [clanKickActionId, setClanKickActionId] = React.useState<
        string | null
    >(null);
    const [clanMemberActionMenu, setClanMemberActionMenu] = React.useState<{
        characterId: string;
        memberName: string;
        left: number;
        top: number;
    } | null>(null);
    const [clanRoleActionId, setClanRoleActionId] = React.useState<
        string | null
    >(null);
    const [clanLeadershipTransferActionId, setClanLeadershipTransferActionId] =
        React.useState<string | null>(null);
    const [clanLeaveSubmitting, setClanLeaveSubmitting] = React.useState(false);
    const [clanDeleteSubmitting, setClanDeleteSubmitting] =
        React.useState(false);
    const [isClanDeleteDialogOpen, setIsClanDeleteDialogOpen] =
        React.useState(false);
    const [clanDeleteConfirmationText, setClanDeleteConfirmationText] =
        React.useState("");
    const panelRef = React.useRef<HTMLDivElement | null>(null);

    const getPanelScale = React.useCallback(() => {
        const panelElement = panelRef.current;
        if (!panelElement || !panelElement.offsetWidth) {
            return 1;
        }

        const bounds = panelElement.getBoundingClientRect();
        const measuredScale = bounds.width / panelElement.offsetWidth;

        return Number.isFinite(measuredScale) && measuredScale > 0
            ? measuredScale
            : 1;
    }, []);

    const refreshClanOverview = React.useCallback(async () => {
        if (!selectedCharacterId) {
            setClanOverview(null);
            setClanError(null);
            return;
        }

        setClanLoading(true);
        setClanError(null);

        try {
            const response = await fetch("/api/clans", {
                cache: "no-store",
            });
            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    typeof result?.error === "string"
                        ? result.error
                        : "No se pudieron cargar los clanes.",
                );
            }

            const nextOverview = result as ClanOverview;
            setClanOverview(nextOverview);
            setSelectedClanId((current) => {
                if (
                    current &&
                    nextOverview.clans.some((clan) => clan.id === current)
                ) {
                    return current;
                }

                return nextOverview.clans[0]?.id ?? null;
            });
        } catch (error) {
            setClanOverview(null);
            setSelectedClanId(null);
            setSelectedClanDetails(null);
            setClanError(
                error instanceof Error
                    ? error.message
                    : "No se pudieron cargar los clanes.",
            );
        } finally {
            setClanLoading(false);
        }
    }, [selectedCharacterId]);

    React.useEffect(() => {
        if (!isClanModalOpen) {
            return;
        }

        void refreshClanOverview();
    }, [isClanModalOpen, refreshClanOverview]);

    const scheduleClanRefresh = React.useCallback(() => {
        window.setTimeout(() => {
            void refreshClanOverview();
        }, 700);
    }, [refreshClanOverview]);

    const [selectedSlot, setSelectedSlot] = React.useState<number | null>(null);
    const [dropAmount, setDropAmount] = React.useState("1");
    const [dropSlot, setDropSlot] = React.useState<number | null>(null);
    const [mapPreviewErrored, setMapPreviewErrored] = React.useState(false);
    const [mapPreviewAspectRatio, setMapPreviewAspectRatio] = React.useState(1);
    const minimapStageRef = React.useRef<HTMLDivElement | null>(null);
    const [minimapStageSize, setMinimapStageSize] = React.useState({
        width: 0,
        height: 0,
    });
    const [worldMapGridData, setWorldMapGridData] =
        React.useState<WorldMapGridData | null>(null);
    const [worldMapPlayers, setWorldMapPlayers] = React.useState<
        WorldMapConnectedPlayer[]
    >([]);
    const [worldMapPlayersSampledAt, setWorldMapPlayersSampledAt] =
        React.useState<string | null>(null);
    const [worldMapPlayersLoading, setWorldMapPlayersLoading] =
        React.useState(false);
    const [worldMapPlayersError, setWorldMapPlayersError] = React.useState<
        string | null
    >(null);
    const [isWorldMapOpen, setIsWorldMapOpen] = React.useState(false);
    // En pantallas chicas (celular) se ve una sola parte a la vez: el mapa ocupa toda la ventana.
    const [worldMapTab, setWorldMapTab] = React.useState<
        "map" | "atlas" | "detail"
    >("map");
    const [worldMapZoom, setWorldMapZoom] = React.useState(1);
    const [worldMapViewport, setWorldMapViewport] = React.useState({
        width: 0,
        height: 0,
    });
    const worldMapScrollerRef = React.useRef<HTMLDivElement | null>(null);
    const [worldMapSearch, setWorldMapSearch] = React.useState("");
    const [selectedWorldMapId, setSelectedWorldMapId] = React.useState<
        number | null
    >(null);
    const [missingWorldMapId, setMissingWorldMapId] = React.useState<
        number | null
    >(null);
    const [isSettingsOpen, setIsSettingsOpen] = React.useState(false);
    const lastOpenSettingsTokenRef = React.useRef<number | null>(null);
    React.useEffect(() => {
        if (
            !openSettingsRequest ||
            openSettingsRequest.token === lastOpenSettingsTokenRef.current
        ) {
            return;
        }

        lastOpenSettingsTokenRef.current = openSettingsRequest.token;
        setIsSettingsOpen(true);
    }, [openSettingsRequest]);
    const [isSkillsOpen, setIsSkillsOpen] = React.useState(false);
    const [hardwareAccelerationWarning, setHardwareAccelerationWarning] =
        React.useState<HardwareAccelerationWarning | null>(null);
    const [isHotkeySettingsOpen, setIsHotkeySettingsOpen] =
        React.useState(false);
    const [hotkeyError, setHotkeyError] = React.useState<string | null>(null);
    const [listeningBinding, setListeningBinding] = React.useState<{
        action: HotkeyAction;
        slotIndex: number;
    } | null>(null);
    const [isSpellListDragging, setIsSpellListDragging] = React.useState(false);
    const [pendingSpellMoveSlot, setPendingSpellMoveSlot] = React.useState<
        number | null
    >(null);
    const hoverTimerRef = React.useRef<number | null>(null);
    const spellListRef = React.useRef<HTMLDivElement | null>(null);
    // En la Arena los hechizos van en los últimos casilleros (como en argentumonline.io): la lista arranca al final.
    const spellListScrollTopRef = React.useRef(arenaMode ? Number.MAX_SAFE_INTEGER : 0);
    const arenaSpellsTabOpenedRef = React.useRef(false);
    const skipNextSpellDoubleClickRef = React.useRef(false);
    const heldUseItemTimerRef = React.useRef<number | null>(null);
    const heldUseItemKeyRef = React.useRef<string | null>(null);
    const lastClickedSlotRef = React.useRef<{
        slot: number;
        timestamp: number;
    } | null>(null);

    const selectedItem = React.useMemo(
        () => items.find((item) => item.slot === selectedSlot) ?? null,
        [items, selectedSlot],
    );

    const selectedSpell = React.useMemo(() => {
        const exact =
            spells.find((spell) => spell.slot === selectedSpellSlot) ?? null;

        if (exact) {
            return exact;
        }

        if (selectedSpellSlot === 1) {
            return spells.find((spell) => spell.slot < 1) ?? null;
        }

        return null;
    }, [selectedSpellSlot, spells]);
    const selectedSpellData = React.useMemo(() => {
        if (!selectedSpell || !spellsDB) {
            return null;
        }

        return spellsDB[selectedSpell.idSpell.toString()] ?? null;
    }, [selectedSpell, spellsDB]);

    const stopHeldUseItem = React.useCallback(() => {
        if (heldUseItemTimerRef.current !== null) {
            window.clearInterval(heldUseItemTimerRef.current);
            heldUseItemTimerRef.current = null;
        }

        heldUseItemKeyRef.current = null;
    }, []);

    const selectedItemRef = React.useRef<InventoryItem | null>(selectedItem);
    const hotkeySettingsRef = React.useRef(hotkeySettings);
    const rangedWeaponIdsRef = React.useRef(rangedWeaponIds);
    const onRangeAttackRequestRef = React.useRef(onRangeAttackRequest);
    const onUseItemURequestRef = React.useRef(onUseItemURequest);

    React.useEffect(() => {
        selectedItemRef.current = selectedItem;
    }, [selectedItem]);

    React.useEffect(() => {
        hotkeySettingsRef.current = hotkeySettings;
    }, [hotkeySettings]);

    React.useEffect(() => {
        rangedWeaponIdsRef.current = rangedWeaponIds;
    }, [rangedWeaponIds]);

    React.useEffect(() => {
        onRangeAttackRequestRef.current = onRangeAttackRequest;
    }, [onRangeAttackRequest]);

    React.useEffect(() => {
        const state = hud?.questState;
        if (!state?.board) {
            return;
        }

        setQuestBoard(state.board);
        if (state.openBoard) {
            setIsQuestNpcDialogOpen(true);
            setWoaoHubTab("misiones");
        }
    }, [hud?.questState]);

    React.useEffect(() => {
        onUseItemURequestRef.current = onUseItemURequest;
    }, [onUseItemURequest]);

    const requestHeldSelectedPotionUse = React.useCallback(() => {
        const item = selectedItemRef.current;

        if (!item || item.objType !== OBJECT_TYPE.pociones) {
            stopHeldUseItem();
            return;
        }

        onUseItemURequestRef.current?.(item.slot);
    }, [stopHeldUseItem]);

    React.useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (
                isHotkeySettingsOpen ||
                !isHotkeyMatch(event, hotkeySettingsRef.current.useItem)
            ) {
                return;
            }

            const target = event.target;
            const isTypingTarget =
                target instanceof HTMLInputElement ||
                target instanceof HTMLTextAreaElement ||
                target instanceof HTMLSelectElement ||
                (target instanceof HTMLElement && target.isContentEditable);

            if (isTypingTarget) {
                return;
            }

            const item = selectedItemRef.current;
            if (!item) {
                return;
            }

            event.preventDefault();
            if (event.repeat) {
                return;
            }

            if (rangedWeaponIdsRef.current.has(item.idItem) && item.equipped) {
                onRangeAttackRequestRef.current?.();
                return;
            }

            onUseItemURequestRef.current?.(item.slot);

            if (item.objType !== OBJECT_TYPE.pociones) {
                return;
            }

            stopHeldUseItem();
            heldUseItemKeyRef.current = event.code;
            heldUseItemTimerRef.current = window.setInterval(() => {
                requestHeldSelectedPotionUse();
            }, useItemRepeatMs);
        };

        const handleKeyUp = (event: KeyboardEvent) => {
            if (
                heldUseItemKeyRef.current !== null &&
                isHotkeyMatch(event, hotkeySettingsRef.current.useItem)
            ) {
                stopHeldUseItem();
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        window.addEventListener("keyup", handleKeyUp);
        window.addEventListener("blur", stopHeldUseItem);
        return () => {
            window.removeEventListener("keydown", handleKeyDown);
            window.removeEventListener("keyup", handleKeyUp);
            window.removeEventListener("blur", stopHeldUseItem);
            stopHeldUseItem();
        };
    }, [
        isHotkeySettingsOpen,
        requestHeldSelectedPotionUse,
        stopHeldUseItem,
        useItemRepeatMs,
    ]);

    const spellSlots = React.useMemo(() => {
        const spellsBySlot = new Map<number, SpellEntry>();

        for (const spell of spells) {
            const slot =
                spell.slot < 1 ? 1 : Math.min(MAX_USER_SPELLS, spell.slot);

            if (!spellsBySlot.has(slot)) {
                spellsBySlot.set(slot, { ...spell, slot });
            }
        }

        return Array.from({ length: MAX_USER_SPELLS }, (_, index) => {
            const slot = index + 1;
            return {
                slot,
                spell: spellsBySlot.get(slot) ?? null,
            };
        });
    }, [spells]);
    const canUseSpellBook =
        spells.length > 0 || Number(hud?.maxMana ?? 0) > 0;
    const canMoveSelectedSpellUp =
        Boolean(selectedSpell) && (selectedSpell?.slot ?? 1) > 1;
    const canMoveSelectedSpellDown =
        Boolean(selectedSpell) &&
        (selectedSpell?.slot ?? MAX_USER_SPELLS) < MAX_USER_SPELLS;
    const selectedSpellDamageLabel = React.useMemo(() => {
        if (
            !selectedSpellData ||
            selectedSpellData.subeHp !== 2 ||
            typeof selectedSpellData.minHp !== "number" ||
            typeof selectedSpellData.maxHp !== "number"
        ) {
            return null;
        }

        return `${selectedSpellData.minHp} - ${selectedSpellData.maxHp}`;
    }, [selectedSpellData]);
    const selectedSpellRequiredLevel = React.useMemo(() => {
        const requiredLevel = Number(selectedSpellData?.minNivel ?? 0);
        return requiredLevel > 0 ? requiredLevel : null;
    }, [selectedSpellData]);

    const dropItem = React.useMemo(
        () => items.find((item) => item.slot === dropSlot) ?? null,
        [dropSlot, items],
    );

    const currentClan = clanOverview?.currentClan ?? null;
    const detailClan =
        selectedClanDetails ??
        (selectedClanId === currentClan?.id ? currentClan : null);
    const currentLevel = hud?.level ?? 0;
    const isCurrentCharacterCriminal =
        String(hud?.color ?? "").toLowerCase() === "red";
    const currentFaction = inferFactionFromHud(hud, characterStatsSnapshot);
    const missingClanJoinRequirements = React.useMemo(() => {
        if (!detailClan || currentClan) {
            return [] as string[];
        }

        const issues: string[] = [];

        if (currentLevel < detailClan.minJoinLevel) {
            issues.push(
                `Necesitas nivel ${detailClan.minJoinLevel} para postularte a este clan.`,
            );
        }

        const isCitizenCompatible =
            currentFaction === "armada" ||
            (!isCurrentCharacterCriminal && currentFaction === "none");
        const isCriminalCompatible =
            currentFaction === "caos" ||
            (isCurrentCharacterCriminal && currentFaction === "none");

        if (detailClan.alignment === "citizen" && !isCitizenCompatible) {
            issues.push("Tu faccion no puede ingresar a un clan ciudadano.");
        }

        if (detailClan.alignment === "criminal" && !isCriminalCompatible) {
            issues.push("Tu faccion no puede ingresar a un clan criminal.");
        }

        return issues;
    }, [
        currentClan,
        currentFaction,
        currentLevel,
        detailClan,
        isCurrentCharacterCriminal,
    ]);
    const canRequestJoinSelectedClan = missingClanJoinRequirements.length === 0;
    const hasPendingRequestToSelectedClan = Boolean(
        !currentClan &&
        detailClan &&
        clanOverview?.pendingRequestClanId === detailClan.id,
    );
    const isClanLeader = currentClan?.members.some(
        (member) =>
            member.role === "leader" &&
            member.characterId === selectedCharacterId,
    );
    const isClanCoLeader = currentClan?.members.some(
        (member) =>
            member.role === "co_leader" &&
            member.characterId === selectedCharacterId,
    );
    const canReviewClanRequests = Boolean(isClanLeader || isClanCoLeader);
    const clanMemberActionTarget = clanMemberActionMenu
        ? (currentClan?.members.find(
              (member) =>
                  member.characterId === clanMemberActionMenu.characterId,
          ) ?? null)
        : null;
    const normalizedClanListSearch = React.useMemo(
        () => normalizeClanSearch(clanListSearch),
        [clanListSearch],
    );
    const normalizedClanRankingSearch = React.useMemo(
        () => normalizeClanSearch(clanRankingSearch),
        [clanRankingSearch],
    );
    const normalizedClanMemberSearch = React.useMemo(
        () => normalizeClanSearch(clanMemberSearch),
        [clanMemberSearch],
    );
    const filteredClans = React.useMemo(() => {
        const clans = clanOverview?.clans ?? [];

        if (!normalizedClanListSearch) {
            return clans;
        }

        return clans.filter((clan) =>
            normalizeClanSearch(`${clan.name} ${clan.leaderName}`).includes(
                normalizedClanListSearch,
            ),
        );
    }, [clanOverview?.clans, normalizedClanListSearch]);
    const rankedClans = React.useMemo(() => {
        const clans = [...(clanOverview?.clans ?? [])].sort((left, right) => {
            const byPoints = right.points - left.points;

            if (byPoints !== 0) {
                return byPoints;
            }

            return left.name.localeCompare(right.name);
        });

        if (!normalizedClanRankingSearch) {
            return clans;
        }

        return clans.filter((clan) =>
            normalizeClanSearch(`${clan.name} ${clan.leaderName}`).includes(
                normalizedClanRankingSearch,
            ),
        );
    }, [clanOverview?.clans, normalizedClanRankingSearch]);
    const managedClanMembers = React.useMemo(() => {
        const members = [...(currentClan?.members ?? [])].filter((member) => {
            if (!normalizedClanMemberSearch) {
                return true;
            }

            return normalizeClanSearch(member.name).includes(
                normalizedClanMemberSearch,
            );
        });

        return members.sort((left, right) => {
            if (clanMemberSort === "name") {
                return left.name.localeCompare(right.name);
            }

            const leftPoints = getClanMemberNetPoints(left);
            const rightPoints = getClanMemberNetPoints(right);
            const byPoints =
                clanMemberSort === "points_desc"
                    ? rightPoints - leftPoints
                    : leftPoints - rightPoints;

            if (byPoints !== 0) {
                return byPoints;
            }

            return left.name.localeCompare(right.name);
        });
    }, [clanMemberSort, currentClan?.members, normalizedClanMemberSearch]);

    React.useEffect(() => {
        if (!isClanModalOpen) {
            return;
        }

        setClanView((current) => {
            if (current === "ranking" || current === "detail") {
                return current;
            }

            if (current === "create" && !currentClan) {
                return current;
            }

            return currentClan ? "manage" : "list";
        });
    }, [currentClan, isClanModalOpen]);

    function formatClanAlignment(alignment: ClanAlignment) {
        switch (alignment) {
            case "citizen":
                return "Ciudadano";
            case "criminal":
                return "Criminal";
        }
    }

    function formatClassName(classId: number) {
        return classLabels[classId] ?? `Clase ${classId}`;
    }

    function formatClanRole(role: ClanMember["role"]) {
        switch (role) {
            case "leader":
                return "Lider";
            case "co_leader":
                return "Co-lider";
            default:
                return "Miembro";
        }
    }

    function validateClanName(rawName: string) {
        const normalizedName = rawName.replace(/\s+/g, " ").trim();

        if (normalizedName.length < 3) {
            return "El nombre del clan debe tener al menos 3 caracteres.";
        }

        if (normalizedName.length > 18) {
            return "El nombre del clan no puede superar 18 caracteres.";
        }

        const spaceCount = (normalizedName.match(/ /g) ?? []).length;

        if (spaceCount > 1) {
            return "El nombre del clan solo puede contener un espacio.";
        }

        if (!clanNamePattern.test(normalizedName)) {
            return "El nombre del clan solo puede contener letras y espacios.";
        }

        return null;
    }

    function sendClanCommand(command: string) {
        onSendCommand?.(command);
        scheduleClanRefresh();
    }

    function handleCreateClan() {
        const name = clanCreateName.replace(/\s+/g, " ").trim();
        const minLevel = Number.parseInt(clanCreateMinLevel, 10);
        const nameError = validateClanName(clanCreateName);
        const currentGold = hud?.gold ?? 0;
        const currentLevel = hud?.level ?? 0;

        if (nameError) {
            setClanError(nameError);
            return;
        }

        if (currentLevel < CLAN_CREATION_LEVEL_REQUIRED) {
            setClanError(
                `Necesitas nivel ${CLAN_CREATION_LEVEL_REQUIRED} para crear un clan.`,
            );
            return;
        }

        if (currentGold < CLAN_CREATION_COST) {
            setClanError("Necesitas 150.000 de oro para crear un clan.");
            return;
        }

        if (!name || !Number.isInteger(minLevel) || minLevel < 1) {
            setClanError("Completa nombre y nivel minimo validos.");
            return;
        }

        setClanError(null);
        setClanCreateName(name);
        sendClanCommand(`/clancrear ${name}|${minLevel}`);
    }

    async function handleRequestJoin() {
        if (!detailClan) {
            setClanError("Selecciona un clan primero.");
            return;
        }

        if (
            hasPendingRequestToSelectedClan ||
            clanRequestSubmitting ||
            !canRequestJoinSelectedClan
        ) {
            return;
        }

        setClanRequestSubmitting(true);
        setClanError(null);

        try {
            sendClanCommand(
                `/clanpostular ${detailClan.id}|${clanRequestMessage.trim()}`,
            );
            setClanRequestMessage("");
            setClanOverview((current) =>
                current
                    ? {
                          ...current,
                          pendingRequestClanId: detailClan.id,
                      }
                    : current,
            );
        } finally {
            window.setTimeout(() => setClanRequestSubmitting(false), 700);
        }
    }

    function handleClanReviewAction(
        requestId: string,
        action: "accept" | "reject",
    ) {
        if (clanReviewActionId) {
            return;
        }

        setClanReviewActionId(requestId);
        setClanError(null);
        sendClanCommand(
            action === "accept"
                ? `/clanaceptar ${requestId}`
                : `/clanrechazar ${requestId}`,
        );
        window.setTimeout(() => setClanReviewActionId(null), 700);
    }

    function handleClanKick(characterId: string, memberName?: string) {
        if (clanKickActionId) {
            return;
        }

        const confirmed = window.confirm(
            memberName
                ? `¿Seguro que quieres echar a ${memberName} del clan?`
                : "¿Seguro que quieres echar a este miembro del clan?",
        );

        if (!confirmed) {
            return;
        }

        setClanKickActionId(characterId);
        setClanMemberActionMenu(null);
        setClanError(null);
        sendClanCommand(`/clanexpulsar ${characterId}`);
        window.setTimeout(() => setClanKickActionId(null), 700);
    }

    function handleLeaveClan() {
        if (clanLeaveSubmitting) {
            return;
        }

        setClanLeaveSubmitting(true);
        setClanError(null);
        sendClanCommand("/clansalir");
        window.setTimeout(() => setClanLeaveSubmitting(false), 700);
    }

    function handleClanRoleChange(
        characterId: string,
        role: "co_leader" | "member",
    ) {
        if (clanRoleActionId) {
            return;
        }

        setClanRoleActionId(characterId);
        setClanMemberActionMenu(null);
        setClanError(null);
        sendClanCommand(`/clancolider ${characterId}|${role}`);
        window.setTimeout(() => setClanRoleActionId(null), 700);
    }

    function handleDeleteClan() {
        if (
            clanDeleteSubmitting ||
            clanDeleteConfirmationText.trim() !== "BORRAR"
        ) {
            return;
        }

        setIsClanDeleteDialogOpen(false);
        setClanDeleteConfirmationText("");
        setClanDeleteSubmitting(true);
        setClanError(null);
        sendClanCommand("/claneliminar confirmar");
        window.setTimeout(() => setClanDeleteSubmitting(false), 700);
    }

    function closeClanDeleteDialog() {
        setIsClanDeleteDialogOpen(false);
        setClanDeleteConfirmationText("");
    }

    function handleTransferClanLeadership(
        characterId: string,
        memberName?: string,
    ) {
        if (clanLeadershipTransferActionId) {
            return;
        }

        const confirmed = window.confirm(
            memberName
                ? `¿Seguro que quieres transferir el liderazgo del clan a ${memberName}? Dejarás de ser el lider.`
                : "¿Seguro que quieres transferir el liderazgo del clan? Dejarás de ser el lider.",
        );

        if (!confirmed) {
            return;
        }

        setClanLeadershipTransferActionId(characterId);
        setClanMemberActionMenu(null);
        setClanError(null);
        sendClanCommand(`/clanlider ${characterId}`);
        window.setTimeout(() => setClanLeadershipTransferActionId(null), 700);
    }

    async function openClanDetail(clanId: string) {
        setSelectedClanId(clanId);
        setClanLoading(true);
        setClanError(null);

        try {
            if (!selectedCharacterId) {
                throw new Error("No hay personaje seleccionado.");
            }

            const response = await fetch(
                `/api/clans/${encodeURIComponent(clanId)}`,
                { cache: "no-store" },
            );
            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    typeof result?.error === "string"
                        ? result.error
                        : "No se pudo cargar el clan.",
                );
            }

            setSelectedClanDetails(result as ClanDetails);
        } catch (error) {
            setClanError(
                error instanceof Error
                    ? error.message
                    : "No se pudo cargar el clan.",
            );
            return;
        } finally {
            setClanLoading(false);
        }

        setClanView("detail");
    }
    const activeMount = React.useMemo(
        () =>
            hud?.mountState?.mounts.find((mount) => mount.mounted || mount.active) ??
            null,
        [hud?.mountState?.mounts],
    );
    const isChallengeInstanceMap = Boolean(
        hud?.map && hud.map >= 2000 && hud.map < DYNAMIC_INSTANCE_MAP_START,
    );
    const resolvedHudMapId = resolveBaseInstanceMapId(hud?.map);
    const previewMapId = resolvedHudMapId
        ? isChallengeInstanceMap
            ? null
            : resolvedHudMapId >= 1000
              ? 272
              : resolvedHudMapId
        : null;
    const partyMembers = hud?.partyMembers ?? [];
    const partyLeaderId = partyMembers.find((member) => member.isLeader)?.id;
    const normalizedHudId =
        typeof hud?.id === "undefined" || hud.id === null
            ? null
            : String(hud.id);
    const isPartyLeader = Boolean(
        normalizedHudId &&
        partyMembers.some(
            (member) =>
                String(member.id) === normalizedHudId && member.isLeader,
        ),
    );
    const isAdmin = hud?.privileges === 1;
    const worldMapTriggerRef = React.useRef<HTMLButtonElement | null>(null);
    const worldMapGrid = React.useMemo(
        () => (worldMapGridData ? buildWorldMapGrid(worldMapGridData) : null),
        [worldMapGridData],
    );
    const worldMapEntries = React.useMemo(
        () =>
            worldMapGridData?.maps
                ? [...worldMapGridData.maps].sort((a, b) => a.id - b.id)
                : [],
        [worldMapGridData],
    );
    const normalizedWorldMapSearch = React.useMemo(
        () => normalizeWorldMapSearch(worldMapSearch),
        [worldMapSearch],
    );
    const filteredWorldMapEntries = React.useMemo(
        () =>
            worldMapEntries.filter((entry) =>
                isWorldMapSearchMatch(entry, normalizedWorldMapSearch),
            ),
        [normalizedWorldMapSearch, worldMapEntries],
    );
    const selectedWorldMapEntry = React.useMemo(() => {
        if (missingWorldMapId !== null) {
            return null;
        }

        const fallbackMapId = selectedWorldMapId ?? previewMapId;

        return (
            worldMapEntries.find((entry) => entry.id === fallbackMapId) ??
            worldMapEntries[0] ??
            null
        );
    }, [missingWorldMapId, previewMapId, selectedWorldMapId, worldMapEntries]);
    const mapPreviewSrc = previewMapId
        ? `/imgs_maps/${previewMapId}.png`
        : null;
    const worldMapBaseSrc =
        worldMapGridData?.image?.src ??
        (isAdmin ? WORLD_MAP_GENERAL_SRC : WORLD_MAP_SRC);
    const worldMapAssetSrc = worldMapGridData?.generatedAt
        ? `${worldMapBaseSrc}?v=${encodeURIComponent(worldMapGridData.generatedAt)}`
        : worldMapBaseSrc;
    const worldMapVisibleImageWidth = worldMapGridData?.image?.width ?? 912;
    const worldMapImageHeight = worldMapGridData?.image?.height ?? 720;
    const worldMapOriginalImageWidth =
        worldMapGridData?.image?.originalWidth ?? worldMapVisibleImageWidth;
    const worldMapImageRenderWidth =
        (worldMapOriginalImageWidth / worldMapVisibleImageWidth) * 100;
    const adminWorldMapAlt = "Mapa del mundo completo";
    React.useLayoutEffect(() => {
        const node = minimapStageRef.current;

        if (!node) {
            return;
        }

        const update = () => {
            const width = node.clientWidth;
            const height = node.clientHeight;

            setMinimapStageSize((current) =>
                current.width === width && current.height === height
                    ? current
                    : { width, height },
            );
        };

        update();
        const observer = new ResizeObserver(update);
        observer.observe(node);

        return () => observer.disconnect();
    }, [minimapHost, minimapVisible, mapPreviewSrc]);
    const minimapImageFrame = React.useMemo(
        () =>
            getMinimapImageFrame(
                minimapStageSize.width,
                minimapStageSize.height,
                mapPreviewAspectRatio,
            ),
        [
            mapPreviewAspectRatio,
            minimapStageSize.height,
            minimapStageSize.width,
        ],
    );
    const minimapMarkerPosition = React.useMemo(() => {
        if (isChallengeInstanceMap) {
            return null;
        }

        return getMinimapMarkerStyle(hud?.pos, minimapImageFrame);
    }, [hud?.pos, isChallengeInstanceMap, minimapImageFrame]);
    const worldMapMarkerPosition = React.useMemo(() => {
        return getWorldMapMarkerStyle(worldMapGrid, previewMapId, hud?.pos);
    }, [hud?.pos, previewMapId, worldMapGrid]);
    const worldMapPlayerMarkers = React.useMemo(() => {
        return worldMapPlayers
            .map((player) => {
                const markerStyle = getWorldMapMarkerStyle(
                    worldMapGrid,
                    player.map,
                    player.pos,
                );

                if (!markerStyle) {
                    return null;
                }

                return {
                    id: `${player.name}-${player.map}-${player.pos.x}-${player.pos.y}`,
                    left: markerStyle.left,
                    top: markerStyle.top,
                    title: `${player.name} (Mapa ${player.map} - ${player.pos.x}, ${player.pos.y})`,
                };
            })
            .filter(
                (
                    marker,
                ): marker is {
                    id: string;
                    left: string;
                    top: string;
                    title: string;
                } => marker !== null,
            );
    }, [worldMapGrid, worldMapPlayers]);
    const partyMinimapMarkerPositions = React.useMemo(() => {
        if (isChallengeInstanceMap || !hud?.partyMembers?.length) {
            return [];
        }

        return hud.partyMembers
            .filter(
                (member) =>
                    member.online &&
                    member.map === hud.map &&
                    String(member.id) !== normalizedHudId,
            )
            .map((member) => {
                const markerStyle = getMinimapMarkerStyle(
                    member.pos,
                    minimapImageFrame,
                );

                return {
                    id: member.id,
                    left: markerStyle?.left ?? "0px",
                    top: markerStyle?.top ?? "0px",
                    title: member.nameCharacter,
                };
            });
    }, [hud, isChallengeInstanceMap, minimapImageFrame, normalizedHudId]);
    const clanMinimapMarkerPositions = React.useMemo(() => {
        if (isChallengeInstanceMap || !hud?.clanMembers?.length) {
            return [];
        }

        return hud.clanMembers
            .filter(
                (member) =>
                    member.online &&
                    member.map === hud.map &&
                    String(member.id) !== normalizedHudId,
            )
            .map((member) => {
                const markerStyle = getMinimapMarkerStyle(
                    member.pos,
                    minimapImageFrame,
                );

                return {
                    id: member.id,
                    left: markerStyle?.left ?? "0px",
                    top: markerStyle?.top ?? "0px",
                    title: member.nameCharacter,
                };
            });
    }, [hud, isChallengeInstanceMap, minimapImageFrame, normalizedHudId]);

    const closeWorldMap = React.useCallback(() => {
        setIsWorldMapOpen(false);
        setWorldMapZoom(1);
        setWorldMapTab("map");
        worldMapTriggerRef.current?.blur();
    }, []);

    // Tamaño del mapa: entra entero en el espacio disponible (zoom 1) y con el zoom crece y se recorre con scroll.
    const setWorldMapScroller = React.useCallback(
        (node: HTMLDivElement | null) => {
            worldMapScrollerRef.current = node;
        },
        [],
    );
    React.useEffect(() => {
        const node = worldMapScrollerRef.current;
        if (!isWorldMapOpen || !node || typeof ResizeObserver === "undefined") {
            return;
        }

        const measure = () => {
            setWorldMapViewport((current) =>
                current.width === node.clientWidth &&
                current.height === node.clientHeight
                    ? current
                    : { width: node.clientWidth, height: node.clientHeight },
            );
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        return () => observer.disconnect();
    }, [isWorldMapOpen]);
    const worldMapStageSize = React.useMemo(() => {
        const { width, height } = worldMapViewport;
        if (!(width > 0) || !(height > 0)) {
            return null;
        }

        const aspect = worldMapVisibleImageWidth / worldMapImageHeight;
        const fitHeight = Math.min(height, width / aspect);
        return {
            width: Math.floor(fitHeight * aspect * worldMapZoom),
            height: Math.floor(fitHeight * worldMapZoom),
        };
    }, [
        worldMapImageHeight,
        worldMapViewport,
        worldMapVisibleImageWidth,
        worldMapZoom,
    ]);
    const changeWorldMapZoom = React.useCallback((direction: 1 | -1) => {
        setWorldMapZoom((current) => {
            const index = WORLD_MAP_ZOOM_LEVELS.indexOf(current);
            const nextIndex = Math.max(
                0,
                Math.min(
                    WORLD_MAP_ZOOM_LEVELS.length - 1,
                    (index < 0 ? 0 : index) + direction,
                ),
            );
            return WORLD_MAP_ZOOM_LEVELS[nextIndex];
        });
    }, []);
    // Al cambiar el zoom se centra en el mapa elegido (o en donde está el personaje).
    React.useLayoutEffect(() => {
        const node = worldMapScrollerRef.current;
        if (!node || !worldMapStageSize) {
            return;
        }

        const selectedCell = selectedWorldMapEntry
            ? getWorldMapCellStyle(worldMapGrid, selectedWorldMapEntry)
            : null;
        const focus = selectedCell
            ? {
                  x:
                      parseFloat(selectedCell.left) +
                      parseFloat(selectedCell.width) / 2,
                  y:
                      parseFloat(selectedCell.top) +
                      parseFloat(selectedCell.height) / 2,
              }
            : worldMapMarkerPosition
              ? {
                    x: parseFloat(worldMapMarkerPosition.left),
                    y: parseFloat(worldMapMarkerPosition.top),
                }
              : { x: 50, y: 50 };
        const offsetX = Math.max(0, (node.clientWidth - worldMapStageSize.width) / 2);
        const offsetY = Math.max(0, (node.clientHeight - worldMapStageSize.height) / 2);
        node.scrollLeft =
            offsetX + (focus.x / 100) * worldMapStageSize.width - node.clientWidth / 2;
        node.scrollTop =
            offsetY + (focus.y / 100) * worldMapStageSize.height - node.clientHeight / 2;
        // Solo cuando cambia el zoom: elegir otro mapa no tiene que mover la vista.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [worldMapZoom]);
    const handleWorldMapSearchChange = React.useCallback(
        (event: React.ChangeEvent<HTMLInputElement>) => {
            const nextSearch = event.target.value;
            setWorldMapSearch(nextSearch);

            const trimmedSearch = nextSearch.trim();
            const numericSearch = Number(trimmedSearch);
            if (Number.isInteger(numericSearch) && trimmedSearch !== "") {
                const exactEntry = worldMapEntries.find(
                    (entry) => entry.id === numericSearch,
                );

                if (exactEntry) {
                    setSelectedWorldMapId(exactEntry.id);
                    setMissingWorldMapId(null);
                } else {
                    setSelectedWorldMapId(null);
                    setMissingWorldMapId(numericSearch);
                }
            } else {
                setMissingWorldMapId(null);
            }
        },
        [worldMapEntries],
    );
    const handleLoadWorldMapPlayers = React.useCallback(async () => {
        setWorldMapPlayers([]);
        setWorldMapPlayersSampledAt(null);
        setWorldMapPlayersError(null);
        setWorldMapPlayersLoading(false);
    }, []);
    const handleWorldMapContextMenu = React.useCallback(
        (event: React.MouseEvent<HTMLElement>) => {
            event.preventDefault();
        },
        [],
    );

    React.useEffect(() => {
        let cancelled = false;

        loadWorldMapGrid(
            isAdmin ? WORLD_MAP_GENERAL_GRID_URL : WORLD_MAP_GRID_URL,
        )
            .then((nextWorldMapGridData) => {
                if (!cancelled) {
                    setWorldMapGridData(nextWorldMapGridData);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setWorldMapGridData(null);
                }
            });

        return () => {
            cancelled = true;
        };
    }, [isAdmin]);

    React.useEffect(() => {
        if (!isWorldMapOpen || missingWorldMapId !== null) {
            return;
        }

        setSelectedWorldMapId((current) => {
            if (current && worldMapEntries.some((entry) => entry.id === current)) {
                return current;
            }

            return previewMapId ?? worldMapEntries[0]?.id ?? null;
        });
    }, [isWorldMapOpen, missingWorldMapId, previewMapId, worldMapEntries]);

    React.useEffect(() => {
        setMapPreviewErrored(false);
        setMapPreviewAspectRatio(1);
    }, [hud?.map]);

    React.useEffect(() => {
        if (!isWorldMapOpen) {
            return;
        }

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                closeWorldMap();
            }
        };

        window.addEventListener("keydown", handleKeyDown);

        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [closeWorldMap, isWorldMapOpen]);

    const closeDropDialog = React.useCallback(() => {
        setDropSlot(null);
        setDropAmount("1");
    }, []);

    const openDropDialog = React.useCallback(() => {
        if (!selectedItem) {
            return;
        }

        setDropSlot(selectedItem.slot);
        setDropAmount("1");
    }, [selectedItem]);

    const submitDropRequest = React.useCallback(() => {
        if (!dropItem) {
            closeDropDialog();
            return;
        }

        const parsedAmount = Number.parseInt(dropAmount, 10);
        const amount = Number.isFinite(parsedAmount)
            ? Math.max(1, Math.min(dropItem.amount, parsedAmount))
            : 1;

        onDropRequest?.(dropItem.slot, amount);
        closeDropDialog();
    }, [closeDropDialog, dropAmount, dropItem, onDropRequest]);

    const submitDropAllRequest = React.useCallback(() => {
        if (!dropItem) {
            closeDropDialog();
            return;
        }

        onDropRequest?.(dropItem.slot, dropItem.amount);
        closeDropDialog();
    }, [closeDropDialog, dropItem, onDropRequest]);

    React.useEffect(() => {
        if (
            selectedSlot !== null &&
            !items.some((item) => item.slot === selectedSlot)
        ) {
            setSelectedSlot(null);
        }
    }, [items, selectedSlot]);

    // Solo se vuelve al inventario si ya no queda ningún hechizo. Al mover un hechizo a un slot
    // vacío, la selección pasa al slot destino antes de que el server confirme: ese instante
    // con el slot vacío no debe sacar al jugador de la pestaña de hechizos.
    React.useEffect(() => {
        if (selectedSpellSlot !== null && spells.length === 0) {
            setActiveTab("inventory");
        }
    }, [selectedSpellSlot, spells]);

    React.useEffect(() => {
        if (
            dropSlot !== null &&
            !items.some((item) => item.slot === dropSlot)
        ) {
            closeDropDialog();
        }
    }, [closeDropDialog, dropSlot, items]);

    React.useEffect(() => {
        let isActive = true;

        loadGraphicsDB()
            .then((data) => {
                if (isActive) {
                    setGraphicsDB(data);
                }
            })
            .catch(() => {
                if (isActive) {
                    setGraphicsDB({});
                }
            });

        return () => {
            isActive = false;
        };
    }, []);

    React.useEffect(() => {
        let isActive = true;

        loadObjectsDB()
            .then((data) => {
                if (!isActive) {
                    return;
                }

                setObjectsDB(data);

                const nextIds = new Set<number>();

                Object.entries(data).forEach(([id, objectData]) => {
                    if (objectData.proyectil) {
                        nextIds.add(Number(id));
                    }
                });

                setRangedWeaponIds(nextIds);
            })
            .catch(() => {
                if (isActive) {
                    setObjectsDB({});
                    setRangedWeaponIds(new Set());
                }
            });

        return () => {
            isActive = false;
        };
    }, []);

    React.useEffect(() => {
        let isActive = true;

        loadSpellsDB()
            .then((data) => {
                if (isActive) {
                    setSpellsDB(data);
                }
            })
            .catch(() => {
                if (isActive) {
                    setSpellsDB({});
                }
            });

        return () => {
            isActive = false;
        };
    }, []);

    React.useEffect(() => {
        if (!selectedSpell) {
            setIsSpellInfoOpen(false);
        }
    }, [selectedSpell]);

    React.useEffect(() => {
        return () => {
            if (hoverTimerRef.current) {
                window.clearTimeout(hoverTimerRef.current);
            }
        };
    }, []);

    React.useEffect(() => {
        setHardwareAccelerationWarning(detectHardwareAccelerationWarning());
    }, []);

    React.useEffect(() => {
        if (!isHotkeySettingsOpen) {
            setListeningBinding(null);
            setHotkeyError(null);
        }
    }, [isHotkeySettingsOpen]);

    React.useEffect(() => {
        if (!isSpellListDragging) {
            return;
        }

        const handleMouseUp = () => {
            setIsSpellListDragging(false);
        };

        window.addEventListener("mouseup", handleMouseUp);
        return () => window.removeEventListener("mouseup", handleMouseUp);
    }, [isSpellListDragging]);

    // En la Arena, quien tiene hechizos entra con la pestaña de hechizos abierta, lista para pelear.
    React.useEffect(() => {
        if (!arenaMode || arenaSpellsTabOpenedRef.current || spells.length === 0) {
            return;
        }

        arenaSpellsTabOpenedRef.current = true;
        setActiveTab("spells");
    }, [arenaMode, spells.length]);

    React.useEffect(() => {
        if (activeTab !== "spells") {
            return;
        }

        const frame = window.requestAnimationFrame(() => {
            if (spellListRef.current) {
                spellListRef.current.scrollTop = spellListScrollTopRef.current;
            }
        });

        return () => window.cancelAnimationFrame(frame);
    }, [activeTab, spellSlots.length]);

    React.useEffect(() => {
        if (activeTab !== "spells") {
            setPendingSpellMoveSlot(null);
        }
    }, [activeTab]);

    React.useEffect(() => {
        if (!isHotkeySettingsOpen || !listeningBinding) {
            return;
        }

        const handleCapture = (event: KeyboardEvent) => {
            event.preventDefault();
            event.stopPropagation();

            if (event.code === "Escape") {
                setListeningBinding(null);
                setHotkeyError(null);
                return;
            }

            const shouldClear =
                event.code === "Backspace" || event.code === "Delete";
            const nextSettings = cloneHotkeySettings(hotkeySettings);

            const nextCodes = shouldClear
                ? []
                : sanitizeHotkeyCodes(listeningBinding.action, [event.code]);
            const usedByAction = Object.entries(nextSettings).find(
                ([action, codes]) => {
                    if (action === listeningBinding.action) {
                        return false;
                    }

                    return nextCodes.some((nextCode) =>
                        codes.some((assignedCode) =>
                            expandHotkeyCode(assignedCode).includes(nextCode),
                        ),
                    );
                },
            );

            if (usedByAction) {
                setHotkeyError(
                    `La tecla ${formatHotkeyCode(nextCodes[0] ?? event.code)} ya esta asignada.`,
                );
                return;
            }

            nextSettings[listeningBinding.action] = nextCodes;
            onHotkeySettingsChange(nextSettings);
            setListeningBinding(null);
            setHotkeyError(null);
        };

        window.addEventListener("keydown", handleCapture, true);
        return () => window.removeEventListener("keydown", handleCapture, true);
    }, [
        hotkeySettings,
        isHotkeySettingsOpen,
        listeningBinding,
        onHotkeySettingsChange,
    ]);

    React.useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            const activeElement = document.activeElement;
            const isTyping =
                activeElement instanceof HTMLInputElement ||
                activeElement instanceof HTMLTextAreaElement ||
                activeElement instanceof HTMLSelectElement ||
                activeElement?.getAttribute("contenteditable") === "true";
            const key = event.key.toLowerCase();

            if (isHotkeySettingsOpen) {
                return;
            }

            if (key === "escape" && pendingSpellMoveSlot !== null) {
                setPendingSpellMoveSlot(null);
                event.preventDefault();
                return;
            }

            if (key === "escape" && dropSlot !== null) {
                closeDropDialog();
                event.preventDefault();
                return;
            }

            if (key === "enter" && dropSlot !== null) {
                submitDropRequest();
                event.preventDefault();
                return;
            }

            if (isTyping) {
                return;
            }

            if (
                isHotkeyMatch(event, hotkeySettings.toggleWorldMap) &&
                !event.repeat
            ) {
                setIsWorldMapOpen((current) => !current);
                event.preventDefault();
                return;
            }

            if (
                isHotkeyMatch(event, hotkeySettings.toggleMissions) &&
                !event.repeat
            ) {
                if (woaoHubTab === "misiones") setWoaoHubTab(null);
                else openMissions();
                event.preventDefault();
                return;
            }

            if (
                isHotkeyMatch(event, hotkeySettings.equipItem) &&
                selectedSlot !== null
            ) {
                onEquipRequest?.(selectedSlot);
                event.preventDefault();
                return;
            }

            if (
                isHotkeyMatch(event, hotkeySettings.dropItem) &&
                selectedSlot !== null
            ) {
                openDropDialog();
                event.preventDefault();
                return;
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [
        closeDropDialog,
        dropSlot,
        pendingSpellMoveSlot,
        onCastSpell,
        onEquipRequest,
        hotkeySettings.dropItem,
        hotkeySettings.equipItem,
        hotkeySettings.toggleMissions,
        hotkeySettings.toggleWorldMap,
        isHotkeySettingsOpen,
        openMissions,
        woaoHubTab,
        openDropDialog,
        selectedSlot,
        selectedSpell,
        submitDropRequest,
    ]);

    const inventoryStartSlot = 1;

    const handleSpellListMouseMove = React.useCallback(
        (event: React.MouseEvent<HTMLDivElement>) => {
            if (!isSpellListDragging) {
                return;
            }

            const spellListElement = spellListRef.current;

            if (!spellListElement) {
                return;
            }

            const bounds = spellListElement.getBoundingClientRect();
            const pointerOffsetY = event.clientY - bounds.top;

            if (pointerOffsetY < SPELL_LIST_AUTOSCROLL_EDGE_PX) {
                spellListElement.scrollTop -= SPELL_LIST_AUTOSCROLL_STEP;
                return;
            }

            if (
                pointerOffsetY >
                bounds.height - SPELL_LIST_AUTOSCROLL_EDGE_PX
            ) {
                spellListElement.scrollTop += SPELL_LIST_AUTOSCROLL_STEP;
            }
        },
        [isSpellListDragging],
    );

    const totalSlots = MIN_SLOTS;

    const activateItem = React.useCallback(
        (item: InventoryItem) => {
            setSelectedSlot(item.slot);

            if (rangedWeaponIds.has(item.idItem) && item.equipped) {
                onRangeAttackRequest?.();
                return;
            }

            if (
                item.objType === OBJECT_TYPE.armaduras ||
                item.objType === OBJECT_TYPE.armas ||
                item.objType === OBJECT_TYPE.anillos ||
                item.objType === OBJECT_TYPE.escudos ||
                item.objType === OBJECT_TYPE.cascos ||
                item.objType === OBJECT_TYPE.flechas
            ) {
                onEquipRequest?.(item.slot);
                return;
            }

            onUseItemClickRequest?.(item.slot);
        },
        [
            onEquipRequest,
            onRangeAttackRequest,
            onUseItemClickRequest,
            rangedWeaponIds,
        ],
    );

    const handleSlotClick = React.useCallback(
        (item?: InventoryItem) => {
            setSelectedSlot(item?.slot ?? null);

            if (!item) {
                lastClickedSlotRef.current = null;
                return;
            }

            const now = performance.now();
            const lastClickedSlot = lastClickedSlotRef.current;

            if (
                lastClickedSlot?.slot === item.slot &&
                now - lastClickedSlot.timestamp <= DOUBLE_ACTIVATE_WINDOW_MS
            ) {
                lastClickedSlotRef.current = null;
                activateItem(item);
                return;
            }

            lastClickedSlotRef.current = {
                slot: item.slot,
                timestamp: now,
            };
        },
        [activateItem],
    );

    // Los slots 22-27 son posiciones persistentes exclusivas de equipo. La
    // mochila siempre conserva sus 21 espacios independientes.
    const slotItems = React.useMemo(() => {
        const itemsBySlot = new Map(items.map((item) => [item.slot, item]));

        return Array.from({ length: totalSlots }, (_, index) => {
            const slot = index + inventoryStartSlot;
            return { slot, item: itemsBySlot.get(slot) };
        }).filter(
            ({ item }) =>
                !item?.equipped ||
                !getInventoryItemEquipmentKind(item, objectsDB),
        );
    }, [inventoryStartSlot, items, objectsDB, totalSlots]);

    const isItemBlockedForClass = React.useCallback(
        (item: InventoryItem) => {
            if (hud?.privileges === 1 || hud?.privileges === 2) {
                return false;
            }

            const classId = hud?.idClase;
            const objectData = objectsDB?.[item.idItem.toString()];

            return (
                typeof classId === "number" &&
                Array.isArray(objectData?.clasesNoPermitidas) &&
                objectData.clasesNoPermitidas.includes(classId)
            );
        },
        [hud?.idClase, hud?.privileges, objectsDB],
    );

    const currentClassLabel =
        typeof hud?.idClase === "number"
            ? (classLabels[hud.idClase] ?? `Clase ${hud.idClase}`)
            : "tu clase";
    const inventoryDetailItem = selectedItem ?? hoveredItem;
    const inventoryDetailItemBlockedForClass = inventoryDetailItem
        ? isItemBlockedForClass(inventoryDetailItem)
        : false;
    const inventoryDetailRewardLine = inventoryDetailItem
        ? formatSpecialRewardBonusLine(
              objectsDB?.[String(inventoryDetailItem.idItem)],
          )
        : "";
    const inventoryDetailText = React.useMemo(() => {
        if (!inventoryDetailItem) return "";
        const base = inventoryDetailItem.details?.trim() ?? "";
        if (!inventoryDetailRewardLine) return base;
        if (!base) return inventoryDetailRewardLine;
        if (base.includes(inventoryDetailRewardLine)) return base;
        return `${base} | ${inventoryDetailRewardLine}`;
    }, [inventoryDetailItem, inventoryDetailRewardLine]);

    const showTooltipWithDelay = (item: InventoryItem) => {
        if (hoverTimerRef.current) {
            window.clearTimeout(hoverTimerRef.current);
        }

        hoverTimerRef.current = window.setTimeout(() => {
            setHoveredItem(item);
        }, HOVER_DELAY_MS);
    };

    const clearTooltip = () => {
        if (hoverTimerRef.current) {
            window.clearTimeout(hoverTimerRef.current);
            hoverTimerRef.current = null;
        }
        setHoveredItem(null);
    };

    const startInventoryDrag = React.useCallback(
        (
            item: InventoryItem,
            clientX: number,
            clientY: number,
            source: "inventory" | "equipment",
        ) => {
            clearTooltip();
            setSelectedSlot(item.slot);
            const panelScale = getPanelScale();
            setDragSource(source);
            setDraggedInventoryItem(item);
            setDragPointer({
                x: clientX / panelScale,
                y: clientY / panelScale,
            });
        },
        [getPanelScale],
    );

    const beginPendingDrag = React.useCallback(
        (
            item: InventoryItem,
            event: React.MouseEvent<HTMLElement>,
            source: "inventory" | "equipment",
        ) => {
            pendingDragCleanupRef.current?.();
            const startX = event.clientX;
            const startY = event.clientY;

            const handleMove = (moveEvent: MouseEvent) => {
                if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 6) {
                    return;
                }

                cleanup();
                startInventoryDrag(item, moveEvent.clientX, moveEvent.clientY, source);
            };
            const cleanup = () => {
                window.removeEventListener("mousemove", handleMove);
                window.removeEventListener("mouseup", cleanup);
                pendingDragCleanupRef.current = null;
            };

            window.addEventListener("mousemove", handleMove);
            window.addEventListener("mouseup", cleanup);
            pendingDragCleanupRef.current = cleanup;
        },
        [startInventoryDrag],
    );

    React.useEffect(() => () => pendingDragCleanupRef.current?.(), []);

    // En el panel de equipo el click selecciona (para usarlo con U) y el
    // doble click dispara el arco, usa la herramienta o saca lo demás.
    const lastEquipmentClickRef = React.useRef<{ slot: number; at: number } | null>(null);
    const handleEquipmentSlotClick = React.useCallback(
        (item: InventoryItem) => {
            setSelectedSlot(item.slot);
            const now = performance.now();
            const last = lastEquipmentClickRef.current;

            if (last?.slot === item.slot && now - last.at <= DOUBLE_ACTIVATE_WINDOW_MS) {
                lastEquipmentClickRef.current = null;
                if (!item.equipped) {
                    return;
                }

                const action = getEquippedItemAction(item, objectsDB);
                if (action === "disparar") {
                    onRangeAttackRequest?.();
                } else if (action === "usar") {
                    onUseItemClickRequest?.(item.slot);
                } else {
                    onEquipRequest?.(item.slot);
                }
                return;
            }

            lastEquipmentClickRef.current = { slot: item.slot, at: now };
        },
        [objectsDB, onEquipRequest, onRangeAttackRequest, onUseItemClickRequest],
    );

    const finishInventoryDrag = React.useCallback(
        (clientX: number, clientY: number) => {
            if (!draggedInventoryItem) {
                return;
            }

            const elementUnderPointer = document.elementFromPoint(clientX, clientY);
            const dropTarget = elementUnderPointer?.closest("[data-inventory-slot]");
            const equipmentTarget = elementUnderPointer?.closest(
                "[data-equipment-panel]",
            );
            const slotAttribute = dropTarget?.getAttribute(
                "data-inventory-slot",
            );
            const targetSlot = slotAttribute ? Number(slotAttribute) : NaN;
            const dragged = draggedInventoryItem;

            if (dragSource === "equipment") {
                // El servidor elige un lugar libre de la mochila de forma
                // atómica; si está llena, el objeto permanece equipado.
                if (Number.isFinite(targetSlot) && dragged.equipped) {
                    onEquipRequest?.(dragged.slot);
                }
            } else if (equipmentTarget) {
                // Del inventario al equipo: se equipa (el server lo ubica en su
                // lugar según el tipo; si ya estaba equipado no se toca).
                if (
                    !dragged.equipped &&
                    getInventoryItemEquipmentKind(dragged, objectsDB)
                ) {
                    onEquipRequest?.(dragged.slot);
                }
            } else if (
                Number.isFinite(targetSlot) &&
                targetSlot !== dragged.slot
            ) {
                onMoveInventoryItem?.(dragged.slot, targetSlot);
                setSelectedSlot(targetSlot);
            }

            setDraggedInventoryItem(null);
            setDragSource("inventory");
        },
        [draggedInventoryItem, dragSource, objectsDB, onEquipRequest, onMoveInventoryItem],
    );

    React.useEffect(() => {
        if (!draggedInventoryItem) {
            return;
        }

        const handleMouseMove = (event: MouseEvent) => {
            const panelScale = getPanelScale();

            setDragPointer({
                x: event.clientX / panelScale,
                y: event.clientY / panelScale,
            });
        };

        const handleMouseUp = (event: MouseEvent) => {
            finishInventoryDrag(event.clientX, event.clientY);
        };

        window.addEventListener("mousemove", handleMouseMove);
        window.addEventListener("mouseup", handleMouseUp);

        return () => {
            window.removeEventListener("mousemove", handleMouseMove);
            window.removeEventListener("mouseup", handleMouseUp);
        };
    }, [draggedInventoryItem, finishInventoryDrag, getPanelScale]);

    const overlayTarget =
        typeof document !== "undefined" ? (portalTarget ?? document.body) : null;

    // Transfigurar y Tienda van en una barra propia arriba de las vitales (y
    // al final del menú en mobile), no en la grilla de 2 columnas.
    const openTransmog = () => {
        setIsShopOpen(false);
        setWoaoHubTab(null);
        setIsTransmogOpen(true);
        onSendCommand?.("/transmog");
    };

    const openShop = () => {
        setIsTransmogOpen(false);
        setWoaoHubTab(null);
        setIsShopOpen(true);
        onSendCommand?.("/tienda");
    };

    const featuredActions: Array<{
        label: string;
        icon?: React.ReactNode;
        onClick: () => void;
    }> = [
        {
            label: "Transfigurar",
            icon: <Sparkles className="h-3 w-3 text-fuchsia-200" />,
            onClick: openTransmog,
        },
        {
            label: "Tienda",
            icon: <ShoppingBag className="h-3 w-3 text-amber-200" />,
            onClick: openShop,
        },
    ];

    const hubActions: Array<{
        label: string;
        icon?: React.ReactNode;
        onClick: () => void;
    }> = [
        {
            label: "Party",
            icon: <Users className="h-3 w-3 text-cyan-300" />,
            onClick: () => setWoaoHubTab("party"),
        },
        {
            label: "Clanes",
            icon: <Shield className="h-3 w-3 text-amber-300" />,
            onClick: () => setWoaoHubTab("clanes"),
        },
        {
            label: "Misiones",
            onClick: () => openMissions(),
        },
        {
            label: "Montura",
            onClick: () => {
                setWoaoHubTab("montura");
                onSendCommand?.("/montura");
            },
        },
        { label: "Premios", onClick: () => setWoaoHubTab("premios") },
        { label: "Ranked", onClick: () => setWoaoHubTab("ranked") },
        { label: "Mazmorras", onClick: () => setWoaoHubTab("mazmorras") },
        { label: "Viajes", onClick: () => setWoaoHubTab("viajes") },
        { label: "WOAO", onClick: () => setWoaoHubTab("eventos") },
    ];

    // Escritorio: el botón Menú reemplaza a los ocho de arriba y hace lo mismo que WOAO (abre el Panel WOAO en
    // Eventos). Party y Clanes son pestañas más del panel.
    const openWoaoMenu = () => setWoaoHubTab("eventos");
    const closeWoaoHub = () => {
        if (woaoHubTab === "subastas") {
            onCloseAuctionHouse?.();
        }
        if (woaoHubTab === "clanes") {
            closeClanDeleteDialog();
        }
        setIsQuestNpcDialogOpen(false);
        setWoaoHubTab(null);
    };

    // Party y Clanes son pestañas del Panel WOAO: su contenido se muestra dentro del panel, con la barra de
    // pestañas siempre visible para pasar a otra.
    const partyPanel = (
                    <div className="mx-auto w-full max-w-3xl overflow-hidden rounded-[18px] border border-amber-200/12 bg-black/25 text-stone-100">
                        <div className="flex items-center justify-between gap-4 border-b border-amber-200/10 bg-[linear-gradient(180deg,rgba(127,78,35,0.28),rgba(18,12,8,0))] px-4 py-3">
                            <div>
                                <p className="text-[11px] uppercase tracking-[0.28em] text-amber-300/72">
                                    Party (15% mas experiencia)
                                </p>
                                <h3 className="mt-1 text-lg font-semibold text-[#f2e5ca]">
                                    {partyMembers.length
                                        ? `Miembros ${partyMembers.length}/10`
                                        : "Crear o unirte a una party"}
                                </h3>
                            </div>
                        </div>

                        <div className="space-y-3 px-4 py-4">
                            {partyMembers.length ? (
                                <>
                                    <div className="grid gap-2 sm:grid-cols-2">
                                        {partyMembers.map((member) => {
                                            const isLeader =
                                                typeof partyLeaderId !==
                                                    "undefined" &&
                                                String(member.id) ===
                                                    String(partyLeaderId);
                                            const canKick =
                                                isPartyLeader &&
                                                !isLeader &&
                                                normalizedHudId !== null &&
                                                String(member.id) !==
                                                    normalizedHudId;

                                            return (
                                                <div
                                                    key={member.id}
                                                    className="flex items-center gap-2 rounded-[14px] border border-white/8 bg-white/4 px-3 py-3"
                                                >
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex items-center gap-1.5 text-[13px] font-semibold text-stone-100">
                                                            <span className="truncate">
                                                                {
                                                                    member.nameCharacter
                                                                }
                                                            </span>
                                                            {isLeader ? (
                                                                <Crown className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                                                            ) : null}
                                                        </div>
                                                        <div className="mt-1 text-[11px] text-stone-400">
                                                            {member.online
                                                                ? `Mapa ${member.map} (${member.pos.x}, ${member.pos.y})`
                                                                : "Offline"}
                                                        </div>
                                                    </div>

                                                    {canKick ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                onSendCommand?.(
                                                                    `/expulsarparty ${member.nameCharacter}`,
                                                                );
                                                            }}
                                                            className="inline-flex h-9 items-center justify-center rounded-[10px] border border-rose-700/60 bg-rose-950/70 px-3 text-[11px] font-semibold text-rose-100 transition hover:border-rose-500 hover:bg-rose-900/80"
                                                        >
                                                            <UserRoundX className="mr-1.5 h-3.5 w-3.5" />
                                                            Echar
                                                        </button>
                                                    ) : null}
                                                </div>
                                            );
                                        })}
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() => {
                                            onSendCommand?.("/salirparty");
                                        }}
                                        className="flex w-full items-center justify-center rounded-[14px] border border-[#8b6a47] bg-[linear-gradient(180deg,#46331f_0%,#26180e_100%)] px-4 py-3 text-[12px] font-bold text-amber-100 transition hover:border-[#c39a6a] hover:text-amber-50"
                                    >
                                        <DoorOpen className="mr-2 h-4 w-4" />
                                        {isPartyLeader
                                            ? "Cerrar party"
                                            : "Salir de la party"}
                                    </button>
                                </>
                            ) : (
                                <div className="rounded-[16px] border border-white/8 bg-white/4 px-4 py-4 text-sm text-stone-300">
                                    <p className="font-semibold text-stone-100">
                                        Aun no estás en una party.
                                    </p>
                                    <p className="mt-2 leading-6 text-stone-400">
                                        Escribe{" "}
                                        <code>/party nombredeusuario</code> para
                                        invitar a otro jugador. El usuario
                                        invitado tiene que escribir{" "}
                                        <code>/aceptar</code> o{" "}
                                        <code>/aceptarparty</code> para unirse.
                                        Hasta 10 miembros. Usa{" "}
                                        <code>/partyinfo</code> para ver el
                                        grupo.
                                    </p>
                                </div>
                            )}
                        </div>
                    </div>
    );

    const clanPanel = (
                    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden rounded-[18px] border border-amber-200/12 bg-black/25 text-stone-100">
                        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-amber-200/10 bg-[linear-gradient(180deg,rgba(127,78,35,0.28),rgba(18,12,8,0))] px-4 py-3">
                            <div>
                                <p className="text-[11px] uppercase tracking-[0.28em] text-amber-300/72">
                                    Clanes
                                </p>
                                <h3 className="mt-1 text-lg font-semibold text-[#f2e5ca]">
                                    {clanView === "detail" && detailClan
                                        ? `<${detailClan.name}>`
                                        : clanView === "create"
                                          ? "Crear clan"
                                          : clanView === "ranking"
                                            ? "Ranking de clanes"
                                            : currentClan
                                              ? `<${currentClan.name}>`
                                              : "Clanes disponibles"}
                                </h3>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                {!currentClan && clanView !== "create" ? (
                                    <button
                                        type="button"
                                        onClick={() => setClanView("create")}
                                        className="rounded-[10px] border border-[#8b6a47] bg-[linear-gradient(180deg,#46331f_0%,#26180e_100%)] px-3 py-2 text-[11px] font-bold text-amber-100 transition hover:border-[#c39a6a]"
                                    >
                                        Crear clan
                                    </button>
                                ) : null}
                                {currentClan ? (
                                    <button
                                        type="button"
                                        onClick={() => setClanView("list")}
                                        className="rounded-[10px] border border-[#8b6a47] bg-[linear-gradient(180deg,#46331f_0%,#26180e_100%)] px-3 py-2 text-[11px] font-bold text-amber-100 transition hover:border-[#c39a6a]"
                                    >
                                        Ver clanes
                                    </button>
                                ) : null}
                                {clanView !== "ranking" ? (
                                    <button
                                        type="button"
                                        onClick={() => setClanView("ranking")}
                                        className="rounded-[10px] border border-[#8b6a47] bg-[linear-gradient(180deg,#46331f_0%,#26180e_100%)] px-3 py-2 text-[11px] font-bold text-amber-100 transition hover:border-[#c39a6a]"
                                    >
                                        Ranking
                                    </button>
                                ) : null}
                                {clanView === "detail" ? (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setClanView(
                                                currentClan ? "manage" : "list",
                                            )
                                        }
                                        className="rounded-[10px] border border-[#8b6a47] bg-[linear-gradient(180deg,#46331f_0%,#26180e_100%)] px-3 py-2 text-[11px] font-bold text-amber-100 transition hover:border-[#c39a6a]"
                                    >
                                        Volver
                                    </button>
                                ) : null}
                                {clanView === "create" ||
                                clanView === "ranking" ? (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setClanView(
                                                currentClan ? "manage" : "list",
                                            )
                                        }
                                        className="rounded-[10px] border border-[#8b6a47] bg-[linear-gradient(180deg,#46331f_0%,#26180e_100%)] px-3 py-2 text-[11px] font-bold text-amber-100 transition hover:border-[#c39a6a]"
                                    >
                                        Volver
                                    </button>
                                ) : null}
                                <button
                                    type="button"
                                    onClick={() => void refreshClanOverview()}
                                    className="rounded-[10px] border border-[#8b6a47] bg-[linear-gradient(180deg,#46331f_0%,#26180e_100%)] px-3 py-2 text-[11px] font-bold text-amber-100 transition hover:border-[#c39a6a]"
                                >
                                    Refrescar
                                </button>
                            </div>
                        </div>

                        <div className="min-h-0 overflow-y-auto px-4 py-4">
                            {clanView === "list" ? (
                                <div>
                                    <section className="rounded-[18px] border border-white/8 bg-white/4 p-4">
                                        <div className="flex items-center justify-between gap-2">
                                            <p className="text-[11px] uppercase tracking-[0.22em] text-amber-300/78">
                                                Clanes disponibles
                                            </p>
                                            <span className="text-[11px] text-stone-400">
                                                {filteredClans.length}/
                                                {clanOverview?.clans.length ?? 0}
                                            </span>
                                        </div>
                                        <label className="mt-3 flex items-center gap-2 rounded-[12px] border border-white/10 bg-black/20 px-3 py-2 text-sm text-stone-200">
                                            <Search className="h-4 w-4 shrink-0 text-stone-500" />
                                            <input
                                                type="search"
                                                value={clanListSearch}
                                                onChange={(event) =>
                                                    setClanListSearch(
                                                        event.target.value,
                                                    )
                                                }
                                                placeholder="Buscar clan o lider"
                                                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-stone-500"
                                            />
                                        </label>
                                        <div className="mt-3 max-h-[420px] space-y-3 overflow-y-auto pr-1">
                                            {filteredClans.map(
                                                (clan) => (
                                                    <div
                                                        key={clan.id}
                                                        className="rounded-[14px] border border-white/8 bg-white/3 px-3 py-3"
                                                    >
                                                        <div className="flex items-start justify-between gap-3">
                                                            <div className="min-w-0">
                                                                <div className="text-sm font-semibold text-stone-100">
                                                                    {`<${clan.name}>`}
                                                                </div>
                                                                <div className="mt-1 text-xs text-stone-400">
                                                                    {formatClanAlignment(
                                                                        clan.alignment,
                                                                    )}{" "}
                                                                    • Lider{" "}
                                                                    {
                                                                        clan.leaderName
                                                                    }
                                                                </div>
                                                                <div className="mt-1 text-xs text-stone-500">
                                                                    Puntos{" "}
                                                                    {formatNumber(
                                                                        clan.points,
                                                                    )}{" "}
                                                                    -{" "}
                                                                    Miembros{" "}
                                                                    {
                                                                        clan.memberCount
                                                                    }{" "}
                                                                    • Minimo{" "}
                                                                    {
                                                                        clan.minJoinLevel
                                                                    }
                                                                </div>
                                                            </div>
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    openClanDetail(
                                                                        clan.id,
                                                                    )
                                                                }
                                                                aria-label={`Ver clan ${clan.name}`}
                                                                className="shrink-0 rounded-[10px] border border-[#8b6a47] bg-[linear-gradient(180deg,#46331f_0%,#26180e_100%)] px-3 py-2 text-[11px] font-bold text-amber-100 transition hover:border-[#c39a6a]"
                                                            >
                                                                Ver clan
                                                            </button>
                                                        </div>
                                                    </div>
                                                ),
                                            )}
                                            {!clanLoading &&
                                            !clanError &&
                                            !(
                                                filteredClans.length
                                            ) ? (
                                                <div className="rounded-[14px] border border-white/8 bg-white/3 px-3 py-4 text-sm text-stone-400">
                                                    No hay clanes para mostrar.
                                                    todavía.
                                                </div>
                                            ) : null}
                                        </div>
                                    </section>
                                </div>
                            ) : null}

                            {clanView === "ranking" ? (
                                <section className="rounded-[18px] border border-white/8 bg-white/4 p-4">
                                    <div className="flex items-center justify-between gap-2">
                                        <p className="text-[11px] uppercase tracking-[0.22em] text-amber-300/78">
                                            Ranking de clanes
                                        </p>
                                        <span className="text-[11px] text-stone-400">
                                            {rankedClans.length}/
                                            {clanOverview?.clans.length ?? 0}
                                        </span>
                                    </div>
                                    <label className="mt-3 flex items-center gap-2 rounded-[12px] border border-white/10 bg-black/20 px-3 py-2 text-sm text-stone-200">
                                        <Search className="h-4 w-4 shrink-0 text-stone-500" />
                                        <input
                                            type="search"
                                            value={clanRankingSearch}
                                            onChange={(event) =>
                                                setClanRankingSearch(
                                                    event.target.value,
                                                )
                                            }
                                            placeholder="Buscar clan o lider"
                                            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-stone-500"
                                        />
                                    </label>
                                    <div className="mt-3 max-h-[470px] space-y-2 overflow-y-auto pr-1">
                                        {rankedClans.map((clan, index) => (
                                            <div
                                                key={clan.id}
                                                className="flex items-center gap-3 rounded-[14px] border border-white/8 bg-white/3 px-3 py-3"
                                            >
                                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-amber-300/20 bg-amber-400/10 text-sm font-bold text-amber-200">
                                                    #{index + 1}
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <div className="truncate text-sm font-semibold text-stone-100">
                                                        {`<${clan.name}>`}
                                                    </div>
                                                    <div className="mt-1 text-xs text-stone-400">
                                                        Lider {clan.leaderName}{" "}
                                                        - Miembros{" "}
                                                        {clan.memberCount}
                                                    </div>
                                                </div>
                                                <div className="shrink-0 text-right">
                                                    <div className="text-sm font-semibold text-amber-200">
                                                        {formatNumber(
                                                            clan.points,
                                                        )}
                                                    </div>
                                                    <div className="text-[11px] uppercase tracking-[0.16em] text-stone-500">
                                                        pts
                                                    </div>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        openClanDetail(clan.id)
                                                    }
                                                    aria-label={`Ver clan ${clan.name}`}
                                                    className="shrink-0 rounded-[10px] border border-[#8b6a47] bg-[linear-gradient(180deg,#46331f_0%,#26180e_100%)] px-3 py-2 text-[11px] font-bold text-amber-100 transition hover:border-[#c39a6a]"
                                                >
                                                    Ver
                                                </button>
                                            </div>
                                        ))}
                                        {!clanLoading &&
                                        !clanError &&
                                        !rankedClans.length ? (
                                            <div className="rounded-[14px] border border-white/8 bg-white/3 px-3 py-4 text-sm text-stone-400">
                                                No hay clanes para mostrar.
                                            </div>
                                        ) : null}
                                    </div>
                                </section>
                            ) : null}

                            {clanView === "create" && !currentClan ? (
                                <section className="rounded-[18px] border border-white/8 bg-white/4 p-4">
                                    <p className="text-[11px] uppercase tracking-[0.22em] text-amber-300/78">
                                        Crear clan
                                    </p>
                                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                                        <label className="sm:col-span-2">
                                            <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-stone-400">
                                                Nombre del clan
                                            </span>
                                            <input
                                                type="text"
                                                value={clanCreateName}
                                                onChange={(event) =>
                                                    setClanCreateName(
                                                        event.target.value,
                                                    )
                                                }
                                                maxLength={18}
                                                placeholder="Nombre del clan"
                                                className="w-full rounded-2xl border border-stone-700 bg-stone-950/90 px-4 py-3 text-sm outline-none transition focus:border-amber-400"
                                            />
                                        </label>
                                        <label>
                                            <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-stone-400">
                                                Nivel minimo
                                            </span>
                                            <input
                                                type="number"
                                                min={1}
                                                value={clanCreateMinLevel}
                                                onChange={(event) =>
                                                    setClanCreateMinLevel(
                                                        event.target.value,
                                                    )
                                                }
                                                placeholder="Nivel minimo"
                                                className="w-full rounded-2xl border border-stone-700 bg-stone-950/90 px-4 py-3 text-sm outline-none transition focus:border-amber-400"
                                            />
                                        </label>
                                    </div>
                                    <p className="mt-3 text-xs text-stone-400">
                                        Para crear un clan debes ser nivel 30 y
                                        pagar 150.000 de oro.
                                    </p>
                                    <button
                                        type="button"
                                        onClick={handleCreateClan}
                                        className="mt-4 w-full rounded-2xl bg-amber-300 px-4 py-3 text-sm font-semibold text-stone-950 transition hover:bg-amber-200"
                                    >
                                        Crear clan
                                    </button>
                                </section>
                            ) : null}

                            {clanView === "detail" && detailClan ? (
                                <div className="grid gap-4 md:grid-cols-[1fr_1fr]">
                                    <section className="rounded-[18px] border border-white/8 bg-white/4 p-4">
                                        <p className="text-[11px] uppercase tracking-[0.22em] text-amber-300/78">
                                            Información del clan
                                        </p>
                                        <h4 className="mt-2 text-xl font-semibold text-stone-100">
                                            {`<${detailClan.name}>`}
                                        </h4>
                                        <p className="mt-1 text-sm text-stone-400">
                                            {formatClanAlignment(
                                                detailClan.alignment,
                                            )}{" "}
                                            • Lider {detailClan.leaderName}
                                        </p>
                                        <p className="mt-1 text-sm text-stone-400">
                                            Miembros {detailClan.memberCount} •
                                            Nivel minimo{" "}
                                            {detailClan.minJoinLevel}
                                        </p>
                                        <p className="mt-1 text-sm text-stone-400">
                                            Puntos de clan{" "}
                                            {formatNumber(detailClan.points)}
                                        </p>
                                        {!currentClan ? (
                                            <>
                                                {hasPendingRequestToSelectedClan ? (
                                                    <div className="mt-3 rounded-[14px] border border-amber-300/20 bg-amber-400/10 px-3 py-3 text-sm text-amber-100">
                                                        Ya enviaste una
                                                        solicitud a este clan.
                                                    </div>
                                                ) : !canRequestJoinSelectedClan ? (
                                                    <div className="mt-3 rounded-[14px] border border-rose-400/25 bg-rose-500/10 px-3 py-3 text-sm text-rose-100">
                                                        {missingClanJoinRequirements.map(
                                                            (issue) => (
                                                                <p key={issue}>
                                                                    {issue}
                                                                </p>
                                                            ),
                                                        )}
                                                    </div>
                                                ) : (
                                                    <>
                                                        <textarea
                                                            value={
                                                                clanRequestMessage
                                                            }
                                                            onChange={(event) =>
                                                                setClanRequestMessage(
                                                                    event.target
                                                                        .value,
                                                                )
                                                            }
                                                            placeholder="Mensaje opcional para el lider"
                                                            rows={6}
                                                            className="mt-4 w-full rounded-2xl border border-stone-700 bg-stone-950/90 px-4 py-3 text-sm outline-none transition focus:border-amber-400"
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={
                                                                handleRequestJoin
                                                            }
                                                            disabled={
                                                                clanRequestSubmitting
                                                            }
                                                            className="mt-4 w-full rounded-2xl bg-cyan-300 px-4 py-3 text-sm font-semibold text-stone-950 transition hover:bg-cyan-200 disabled:cursor-not-allowed disabled:bg-stone-700 disabled:text-stone-400"
                                                        >
                                                            {clanRequestSubmitting
                                                                ? "Enviando solicitud..."
                                                                : "Enviar solicitud"}
                                                        </button>
                                                    </>
                                                )}
                                            </>
                                        ) : null}
                                    </section>

                                    <section className="rounded-[18px] border border-white/8 bg-white/4 p-4">
                                        <p className="text-[11px] uppercase tracking-[0.22em] text-amber-300/78">
                                            Miembros
                                        </p>
                                        <div className="mt-3 max-h-[320px] space-y-2 overflow-y-auto pr-1">
                                            {detailClan.members.map(
                                                (member) => (
                                                    <div
                                                        key={member.characterId}
                                                        className="rounded-[14px] border border-white/8 bg-white/3 px-3 py-3"
                                                    >
                                                        <div className="text-sm font-semibold text-stone-100">
                                                            {member.name}
                                                        </div>
                                                        <div className="mt-1 text-xs text-stone-400">
                                                            {formatClassName(
                                                                member.classId,
                                                            )}{" "}
                                                            • Nivel{" "}
                                                            {member.level} •{" "}
                                                            {member.criminal
                                                                ? "Criminal"
                                                                : "Ciudadano"}
                                                            {member.online ===
                                                            null ? null : (
                                                                <>
                                                                    {" "}
                                                                    •{" "}
                                                                    <span
                                                                        className={
                                                                            member.online
                                                                                ? "text-emerald-400"
                                                                                : "text-rose-400"
                                                                        }
                                                                    >
                                                                        {member.online
                                                                            ? "Online"
                                                                            : "Offline"}
                                                                    </span>
                                                                </>
                                                            )}
                                                        </div>
                                                        <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                                                            <span className="rounded-[8px] border border-emerald-400/20 bg-emerald-500/10 px-2 py-1 text-emerald-200">
                                                                Ganados{" "}
                                                                {formatNumber(
                                                                    member.seasonPointsWon,
                                                                )}
                                                            </span>
                                                            <span className="rounded-[8px] border border-rose-400/20 bg-rose-500/10 px-2 py-1 text-rose-200">
                                                                Perdidos{" "}
                                                                {formatNumber(
                                                                    member.seasonPointsLost,
                                                                )}
                                                            </span>
                                                        </div>
                                                    </div>
                                                ),
                                            )}
                                        </div>
                                    </section>
                                </div>
                            ) : null}

                            {clanView === "manage" && currentClan ? (
                                <div className="grid gap-4 md:grid-cols-[1fr_1fr]">
                                    <div className="space-y-4">
                                        <section className="relative rounded-[18px] border border-white/8 bg-white/4 p-4">
                                            <p className="text-[11px] uppercase tracking-[0.22em] text-amber-300/78">
                                                Tu clan
                                            </p>
                                            {isClanLeader ? (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setIsClanDeleteDialogOpen(
                                                            true,
                                                        );
                                                        setClanDeleteConfirmationText(
                                                            "",
                                                        );
                                                    }}
                                                    disabled={
                                                        clanDeleteSubmitting
                                                    }
                                                    aria-label="Borrar clan"
                                                    title="Borrar clan"
                                                    className="absolute right-3 top-3 inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/8 bg-black/20 text-stone-400 opacity-70 transition hover:border-rose-500/50 hover:bg-rose-950/40 hover:text-rose-200 hover:opacity-100 disabled:cursor-not-allowed disabled:border-white/5 disabled:bg-black/10 disabled:text-stone-600"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                            ) : null}
                                            <h4 className="mt-2 text-xl font-semibold text-stone-100">
                                                {`<${currentClan.name}>`}
                                            </h4>
                                            <p className="mt-1 text-sm text-stone-400">
                                                {formatClanAlignment(
                                                    currentClan.alignment,
                                                )}{" "}
                                                • Lider {currentClan.leaderName}
                                            </p>
                                            <p className="mt-1 text-sm text-stone-400">
                                                Miembros{" "}
                                                {currentClan.memberCount} •
                                                Nivel minimo{" "}
                                                {currentClan.minJoinLevel}
                                            </p>
                                            {currentClan.progression&&onSendCommand?<ClanProgressionPanel state={currentClan.progression} memberCount={currentClan.memberCount} isLeader={Boolean(isClanLeader)} questBalance={hud?.puntosCanje??0} onSend={onSendCommand} onRefresh={refreshClanOverview}/>:null}
                                            <p className="mt-1 text-sm text-stone-400">
                                                Puntos de clan{" "}
                                                {formatNumber(
                                                    currentClan.points,
                                                )}
                                            </p>
                                            {!isClanLeader && (
                                                <button
                                                    type="button"
                                                    onClick={handleLeaveClan}
                                                    disabled={
                                                        clanLeaveSubmitting
                                                    }
                                                    className="mt-4 w-full rounded-2xl border border-[#8b6a47] bg-[linear-gradient(180deg,#46331f_0%,#26180e_100%)] px-4 py-3 text-sm font-semibold text-amber-100 transition hover:border-[#c39a6a] disabled:cursor-not-allowed disabled:border-stone-700 disabled:bg-stone-900 disabled:text-stone-400"
                                                >
                                                    {clanLeaveSubmitting
                                                        ? "Saliendo del clan..."
                                                        : "Salir del clan"}
                                                </button>
                                            )}
                                        </section>

                                        <section className="rounded-[18px] border border-white/8 bg-white/4 p-4">
                                            <p className="text-[11px] uppercase tracking-[0.22em] text-amber-300/78">
                                                Miembros
                                            </p>
                                            <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_170px]">
                                                <label className="flex items-center gap-2 rounded-[12px] border border-white/10 bg-black/20 px-3 py-2 text-sm text-stone-200">
                                                    <Search className="h-4 w-4 shrink-0 text-stone-500" />
                                                    <input
                                                        type="search"
                                                        value={
                                                            clanMemberSearch
                                                        }
                                                        onChange={(event) =>
                                                            setClanMemberSearch(
                                                                event.target
                                                                    .value,
                                                            )
                                                        }
                                                        placeholder="Buscar usuario"
                                                        className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-stone-500"
                                                    />
                                                </label>
                                                <select
                                                    value={clanMemberSort}
                                                    onChange={(event) =>
                                                        setClanMemberSort(
                                                            event.target
                                                                .value as typeof clanMemberSort,
                                                        )
                                                    }
                                                    className="rounded-[12px] border border-white/10 bg-stone-950/80 px-3 py-2 text-sm text-stone-200 outline-none transition focus:border-amber-300/60"
                                                >
                                                    <option value="points_desc">
                                                        Mas puntos
                                                    </option>
                                                    <option value="points_asc">
                                                        Menos puntos
                                                    </option>
                                                    <option value="name">
                                                        Nombre
                                                    </option>
                                                </select>
                                            </div>
                                            <div className="mt-3 max-h-[300px] space-y-2 overflow-y-auto pr-1">
                                                {managedClanMembers.map(
                                                    (member) => {
                                                        const canKick =
                                                            isClanLeader &&
                                                            member.role !==
                                                                "leader";
                                                        const canManageRole =
                                                            isClanLeader &&
                                                            member.role !==
                                                                "leader";
                                                        const canTransferLeadership =
                                                            isClanLeader &&
                                                            member.role !==
                                                                "leader";
                                                        return (
                                                            <div
                                                                key={
                                                                    member.characterId
                                                                }
                                                                className="rounded-[14px] border border-white/8 bg-white/3 px-3 py-3"
                                                            >
                                                                <div className="flex items-center justify-between gap-3">
                                                                    <div className="min-w-0">
                                                                        <div className="truncate text-sm font-semibold text-stone-100">
                                                                            {
                                                                                member.name
                                                                            }
                                                                        </div>
                                                                        <div className="mt-1 text-xs text-stone-400">
                                                                            {formatClanRole(
                                                                                member.role,
                                                                            )}{" "}
                                                                            •{" "}
                                                                            {formatClassName(
                                                                                member.classId,
                                                                            )}{" "}
                                                                            •
                                                                            Nivel{" "}
                                                                            {
                                                                                member.level
                                                                            }{" "}
                                                                            •{" "}
                                                                            {member.criminal
                                                                                ? "Criminal"
                                                                                : "Ciudadano"}
                                                                            {member.online ===
                                                                            null ? null : (
                                                                                <>
                                                                                    {" "}
                                                                                    •{" "}
                                                                                    <span
                                                                                        className={
                                                                                            member.online
                                                                                                ? "text-emerald-400"
                                                                                                : "text-rose-400"
                                                                                        }
                                                                                    >
                                                                                        {member.online
                                                                                            ? "Online"
                                                                                            : "Offline"}
                                                                                    </span>
                                                                                </>
                                                                            )}
                                                                        </div>
                                                                        <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                                                                            <span className="rounded-[8px] border border-amber-300/20 bg-amber-400/10 px-2 py-1 text-amber-200">
                                                                                Neto{" "}
                                                                                {formatNumber(
                                                                                    getClanMemberNetPoints(
                                                                                        member,
                                                                                    ),
                                                                                )}
                                                                            </span>
                                                                            <span className="rounded-[8px] border border-emerald-400/20 bg-emerald-500/10 px-2 py-1 text-emerald-200">
                                                                                Ganados{" "}
                                                                                {formatNumber(
                                                                                    member.seasonPointsWon,
                                                                                )}
                                                                            </span>
                                                                            <span className="rounded-[8px] border border-rose-400/20 bg-rose-500/10 px-2 py-1 text-rose-200">
                                                                                Perdidos{" "}
                                                                                {formatNumber(
                                                                                    member.seasonPointsLost,
                                                                                )}
                                                                            </span>
                                                                        </div>
                                                                    </div>
                                                                    {canTransferLeadership ||
                                                                    canManageRole ||
                                                                    canKick ? (
                                                                        <div>
                                                                            <button
                                                                                type="button"
                                                                                onClick={(
                                                                                    event,
                                                                                ) => {
                                                                                    const bounds =
                                                                                        event.currentTarget.getBoundingClientRect();
                                                                                    setClanMemberActionMenu(
                                                                                        clanMemberActionMenu?.characterId ===
                                                                                            member.characterId
                                                                                            ? null
                                                                                            : {
                                                                                                  characterId:
                                                                                                      member.characterId,
                                                                                                  memberName:
                                                                                                      member.name,
                                                                                                  left: bounds.right,
                                                                                                  top: bounds.bottom,
                                                                                              },
                                                                                    );
                                                                                }}
                                                                                aria-label={`Acciones para ${member.name}`}
                                                                                className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-white/10 bg-black/20 text-stone-300 transition hover:border-white/20 hover:text-stone-100"
                                                                            >
                                                                                <MoreHorizontal className="h-4 w-4" />
                                                                            </button>
                                                                        </div>
                                                                    ) : null}
                                                                </div>
                                                            </div>
                                                        );
                                                    },
                                                )}
                                                {!managedClanMembers.length ? (
                                                    <div className="rounded-[14px] border border-white/8 bg-white/3 px-3 py-4 text-sm text-stone-400">
                                                        No hay miembros para
                                                        mostrar.
                                                    </div>
                                                ) : null}
                                            </div>
                                        </section>
                                    </div>

                                    <div className="space-y-4">
                                        <section className="rounded-[18px] border border-white/8 bg-white/4 p-4">
                                            <p className="text-[11px] uppercase tracking-[0.22em] text-amber-300/78">
                                                Castillos
                                            </p>
                                            <p className="mt-2 text-sm text-stone-400">
                                                Mata al Rey del Castillo para
                                                conquistar Norte, Sur, Este u
                                                Oeste. Con los 4, ataca al
                                                Defensor de la Fortaleza.
                                            </p>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    onSendCommand?.("/castillos")
                                                }
                                                className="mt-3 w-full rounded-2xl border border-[#8b6a47] bg-[linear-gradient(180deg,#46331f_0%,#26180e_100%)] px-4 py-2.5 text-[12px] font-semibold text-amber-100 transition hover:border-[#c39a6a]"
                                            >
                                                Ver dueños
                                            </button>
                                            <div className="mt-3 grid grid-cols-2 gap-2">
                                                {(
                                                    [
                                                        ["norte", "Norte"],
                                                        ["sur", "Sur"],
                                                        ["este", "Este"],
                                                        ["oeste", "Oeste"],
                                                    ] as const
                                                ).map(([id, label]) => (
                                                    <button
                                                        key={id}
                                                        type="button"
                                                        onClick={() =>
                                                            onSendCommand?.(
                                                                `/castillo ${id}`,
                                                            )
                                                        }
                                                        className="rounded-[12px] border border-white/8 bg-white/4 px-3 py-2 text-[11px] font-semibold text-stone-200 transition hover:border-amber-300/40 hover:text-amber-100"
                                                    >
                                                        Ir {label}
                                                    </button>
                                                ))}
                                            </div>
                                        </section>
                                        {canReviewClanRequests ? (
                                            <section className="rounded-[18px] border border-white/8 bg-white/4 p-4">
                                                <p className="text-[11px] uppercase tracking-[0.22em] text-amber-300/78">
                                                    Solicitudes
                                                </p>
                                                <div className="mt-3 max-h-[420px] space-y-2 overflow-y-auto pr-1">
                                                    {currentClan.requests
                                                        .length ? (
                                                        currentClan.requests.map(
                                                            (request) => (
                                                                <div
                                                                    key={
                                                                        request.id
                                                                    }
                                                                    className="rounded-[14px] border border-white/8 bg-white/3 px-3 py-3"
                                                                >
                                                                    <div className="text-sm font-semibold text-stone-100">
                                                                        {
                                                                            request.name
                                                                        }
                                                                    </div>
                                                                    <div className="mt-1 text-xs text-stone-400">
                                                                        {formatClassName(
                                                                            request.classId,
                                                                        )}{" "}
                                                                        • Nivel{" "}
                                                                        {
                                                                            request.level
                                                                        }{" "}
                                                                        •{" "}
                                                                        {request.criminal
                                                                            ? "Criminal"
                                                                            : "Ciudadano"}{" "}
                                                                        •{" "}
                                                                        <span
                                                                            className={
                                                                                request.online
                                                                                    ? "text-emerald-400"
                                                                                    : "text-rose-400"
                                                                            }
                                                                        >
                                                                            {request.online
                                                                                ? "Online"
                                                                                : "Offline"}
                                                                        </span>
                                                                    </div>
                                                                    <p className="mt-2 text-sm text-stone-300">
                                                                        {request.message ||
                                                                            "Sin mensaje"}
                                                                    </p>
                                                                    <div className="mt-3 flex gap-2">
                                                                        <button
                                                                            type="button"
                                                                            onClick={() =>
                                                                                handleClanReviewAction(
                                                                                    request.id,
                                                                                    "accept",
                                                                                )
                                                                            }
                                                                            aria-label={`Aceptar solicitud de ${request.name}`}
                                                                            disabled={Boolean(
                                                                                clanReviewActionId,
                                                                            )}
                                                                            className="flex-1 rounded-2xl bg-emerald-300 px-3 py-2 text-sm font-semibold text-stone-950 transition hover:bg-emerald-200 disabled:cursor-not-allowed disabled:bg-stone-700 disabled:text-stone-400"
                                                                        >
                                                                            {clanReviewActionId ===
                                                                            request.id
                                                                                ? "Procesando..."
                                                                                : "Aceptar"}
                                                                        </button>
                                                                        {isClanLeader ? (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() =>
                                                                                    handleClanReviewAction(
                                                                                        request.id,
                                                                                        "reject",
                                                                                    )
                                                                                }
                                                                                aria-label={`Rechazar solicitud de ${request.name}`}
                                                                                disabled={Boolean(
                                                                                    clanReviewActionId,
                                                                                )}
                                                                                className="flex-1 rounded-2xl border border-rose-700/60 bg-rose-950/70 px-3 py-2 text-sm font-semibold text-rose-100 transition hover:border-rose-500 disabled:cursor-not-allowed disabled:border-stone-700 disabled:bg-stone-900 disabled:text-stone-400"
                                                                            >
                                                                                {clanReviewActionId ===
                                                                                request.id
                                                                                    ? "Procesando..."
                                                                                    : "Rechazar"}
                                                                            </button>
                                                                        ) : null}
                                                                    </div>
                                                                </div>
                                                            ),
                                                        )
                                                    ) : (
                                                        <div className="rounded-[14px] border border-white/8 bg-white/3 px-3 py-4 text-sm text-stone-400">
                                                            No hay solicitudes
                                                            pendientes.
                                                        </div>
                                                    )}
                                                </div>
                                            </section>
                                        ) : (
                                            <section className="rounded-[18px] border border-white/8 bg-white/4 p-4">
                                                <p className="text-[11px] uppercase tracking-[0.22em] text-amber-300/78">
                                                    Estado del clan
                                                </p>
                                                <p className="mt-3 text-sm text-stone-300">
                                                    Aquí puedes ver la
                                                    información general del clan
                                                    y sus miembros.
                                                </p>
                                            </section>
                                        )}
                                    </div>
                                </div>
                            ) : null}

                            {clanLoading ? (
                                <div className="mt-4 rounded-[14px] border border-white/8 bg-white/3 px-3 py-4 text-sm text-stone-400">
                                    Cargando clanes...
                                </div>
                            ) : null}

                            {clanError ? (
                                <div className="mt-4 rounded-[14px] border border-rose-400/25 bg-rose-500/10 px-3 py-4 text-sm text-rose-100">
                                    {clanError}
                                </div>
                            ) : null}
                        </div>

                        {isClanDeleteDialogOpen ? (
                            <div
                                className="fixed inset-0 z-[85] flex items-center justify-center bg-black/55 px-4 backdrop-blur-[3px]"
                                onClick={closeClanDeleteDialog}
                            >
                                <div
                                    className="w-full max-w-md rounded-[28px] border border-rose-400/20 bg-[linear-gradient(180deg,rgba(32,12,12,0.97),rgba(18,12,8,0.98))] p-6 shadow-[0_28px_90px_rgba(0,0,0,0.6)]"
                                    onClick={(event) => event.stopPropagation()}
                                >
                                    <div className="flex items-start gap-4">
                                        <div className="rounded-2xl border border-rose-400/25 bg-rose-400/10 p-3 text-rose-100">
                                            <Trash2 className="h-5 w-5" />
                                        </div>
                                        <div>
                                            <p className="text-lg font-semibold text-white">
                                                Borrar clan
                                            </p>
                                            <p className="mt-2 text-sm leading-6 text-stone-300">
                                                Se eliminara el clan para todos
                                                los miembros, online y offline.
                                            </p>
                                            <p className="mt-3 text-sm leading-6 text-stone-400">
                                                Escribe{" "}
                                                <span className="font-semibold text-white">
                                                    BORRAR
                                                </span>{" "}
                                                para confirmar.
                                            </p>
                                        </div>
                                    </div>

                                    <label className="mt-6 block">
                                        <span className="text-xs font-medium uppercase tracking-[0.22em] text-stone-400">
                                            Confirmacion
                                        </span>
                                        <input
                                            type="text"
                                            value={clanDeleteConfirmationText}
                                            onChange={(event) =>
                                                setClanDeleteConfirmationText(
                                                    event.target.value,
                                                )
                                            }
                                            autoComplete="off"
                                            spellCheck={false}
                                            disabled={clanDeleteSubmitting}
                                            className="mt-2 w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none transition placeholder:text-stone-500 focus:border-rose-400/50 focus:bg-white/7 disabled:cursor-not-allowed disabled:opacity-60"
                                            placeholder="BORRAR"
                                        />
                                    </label>

                                    <div className="mt-6 flex justify-end gap-3">
                                        <button
                                            type="button"
                                            onClick={closeClanDeleteDialog}
                                            disabled={clanDeleteSubmitting}
                                            className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm font-medium text-stone-200 transition hover:border-white/20 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60"
                                        >
                                            Cancelar
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleDeleteClan}
                                            disabled={
                                                clanDeleteSubmitting ||
                                                clanDeleteConfirmationText.trim() !==
                                                    "BORRAR"
                                            }
                                            className="rounded-full border border-rose-400/35 bg-rose-500/15 px-4 py-2 text-sm font-medium text-rose-100 transition hover:border-rose-400/55 hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                                        >
                                            {clanDeleteSubmitting
                                                ? "Borrando..."
                                                : "Confirmar borrado"}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        ) : null}
                    </div>
    );

    return (
        <>
            <div
                ref={panelRef}
                className="pointer-events-auto flex w-[min(92vw,320px)] flex-col overflow-hidden bg-[#120c09]/94 text-slate-100"
                style={{
                    height: panelHeight,
                    minHeight: panelHeight,
                    maxHeight: panelHeight,
                }}
            >
                <div
                    className="flex min-h-0 flex-1 flex-col p-2"
                    style={{
                        touchAction: "pan-y",
                        scrollbarWidth: "none",
                        msOverflowStyle: "none",
                    }}
                >
                    <div className="flex h-full flex-col gap-1 text-stone-100">
                        <section className="bg-[radial-gradient(circle_at_top,rgba(120,86,44,0.35),rgba(21,14,10,0.96)_60%)] p-2">
                            <div className="flex items-start gap-2.5">
                                <div className="relative shrink-0">
                                    <div className="flex h-9 w-9 items-center justify-center rounded-full border border-amber-200/20 bg-black/25 text-sm font-bold text-amber-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
                                        {hud?.level ?? "-"}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setIsSkillsOpen(true)}
                                        className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-amber-300/50 bg-[#7d2e12] text-amber-50 shadow-[0_0_8px_rgba(251,191,36,0.35)] transition hover:border-amber-200 hover:bg-[#9a3b18]"
                                        aria-label="Habilidades"
                                        title="Habilidades"
                                    >
                                        <Plus
                                            aria-hidden="true"
                                            className="h-3 w-3"
                                            strokeWidth={2.6}
                                        />
                                    </button>
                                </div>
                                {/* Sin la etiqueta "Personaje": ese alto lo usan la vida, el maná y la línea de FPS y ping. */}
                                <div className="min-w-0 flex-1 pt-[2px]">
                                    <h3 className="truncate text-[20px] font-semibold leading-none text-[#efe2c5]">
                                        {hud?.nameCharacter || "Aventurero"}
                                    </h3>
                                    <p className="mt-1 text-[11px] font-semibold tabular-nums text-amber-200">
                                        {formatNumber(hud?.gold ?? 0)} oro
                                    </p>
                                </div>
                                <div className="flex shrink-0 items-start gap-2">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setIsSettingsOpen(true)
                                        }
                                        className="group relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-amber-200/15 bg-black/20 text-amber-100/80 transition hover:border-amber-300/45 hover:bg-black/35 hover:text-amber-50"
                                        aria-label={
                                            hardwareAccelerationWarning
                                                ? "Abrir ajustes. Revisar aceleración gráfica"
                                                : "Abrir ajustes"
                                        }
                                        title={
                                            hardwareAccelerationWarning
                                                ? "Revisar aceleración gráfica"
                                                : "Abrir ajustes"
                                        }
                                    >
                                        <span className="absolute inset-0 rounded-full bg-[radial-gradient(circle,rgba(251,191,36,0.16),transparent_62%)] opacity-0 transition group-hover:opacity-100" />
                                        <Settings
                                            aria-hidden="true"
                                            className="relative h-[18px] w-[18px] transition duration-300 group-hover:rotate-90"
                                            strokeWidth={1.8}
                                        />
                                        {hardwareAccelerationWarning ? (
                                            <>
                                                <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full bg-rose-500 ring-2 ring-[#1a120d]" />
                                                <span className="sr-only">
                                                    Advertencia de aceleración
                                                    gráfica
                                                </span>
                                            </>
                                        ) : null}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            onLogoutRequest
                                                ? onLogoutRequest()
                                                : onSendCommand?.("/salir")
                                        }
                                        className="h-9 shrink-0 rounded-sm border border-amber-300/60 bg-[linear-gradient(180deg,#563616,#25150b)] px-4 text-[12px] font-semibold text-amber-50 shadow-[inset_0_1px_0_rgba(255,220,180,0.16)] transition hover:border-amber-200 hover:brightness-110"
                                    >
                                        Salir
                                    </button>
                                </div>
                            </div>
                        </section>

                        <section className="flex min-h-0 flex-1 flex-col bg-[#19110d]/95 p-2">
                            <div className="grid grid-cols-2 gap-2">
                                <button
                                    type="button"
                                    onClick={() => setActiveTab("inventory")}
                                    className={`border px-3 py-1.5 text-sm font-semibold transition focus:outline-none focus-visible:outline-none ${
                                        activeTab === "inventory"
                                            ? "border-amber-300/70 bg-[linear-gradient(180deg,#7d2e12,#4f1608)] text-amber-50 shadow-[inset_0_1px_0_rgba(255,220,180,0.18)]"
                                            : "border-[#4a3424] bg-[#241813] text-stone-300 hover:border-amber-400/40 hover:text-stone-100"
                                    }`}
                                >
                                    Inventario
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setActiveTab("spells")}
                                    className={`border px-3 py-1.5 text-sm font-semibold transition focus:outline-none focus-visible:outline-none ${
                                        activeTab === "spells"
                                            ? "border-amber-300/70 bg-[linear-gradient(180deg,#7d2e12,#4f1608)] text-amber-50 shadow-[inset_0_1px_0_rgba(255,220,180,0.18)]"
                                            : "border-[#4a3424] bg-[#241813] text-stone-300 hover:border-amber-400/40 hover:text-stone-100"
                                    }`}
                                >
                                    Hechizos
                                </button>
                            </div>

                            {activeTab === "inventory" ? (
                                <div className="mt-1.5 flex min-h-0 flex-1 flex-col gap-1.5">
                                <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                                    {hud?.dungeonState?.enMazmorra ? (
                                        <DungeonBar
                                            inside={hud.dungeonState.enMazmorra}
                                            keyLabels={[
                                                formatHotkeyBinding(hotkeySettings.dungeonItem1 ?? []) || "—",
                                                formatHotkeyBinding(hotkeySettings.dungeonItem2 ?? []) || "—",
                                            ]}
                                            playerPos={hud.map ? { map: hud.map, x: hud.pos.x, y: hud.pos.y } : undefined}
                                            onSendCommand={onSendCommand}
                                        />
                                    ) : null}
                                    <div className="bg-[#120c09] p-1">
                                        <div className="grid grid-cols-6 gap-px">
                                            {slotItems.map(({ slot: slotNumber, item }) => {
                                                const graphicData = item
                                                    ? graphicsDB?.[
                                                          item.grhIndex.toString()
                                                      ]
                                                    : undefined;
                                                const isInvalidForUser = item
                                                    ? !item.validForUser ||
                                                      isItemBlockedForClass(
                                                          item,
                                                      )
                                                    : false;
                                                const specialAccent = item
                                                    ? getSpecialItemAccent(
                                                          item.idItem,
                                                          objectsDB?.[
                                                              String(
                                                                  item.idItem,
                                                              )
                                                          ],
                                                      )
                                                    : null;
                                                const slotSelected = Boolean(
                                                    item &&
                                                        selectedSlot ===
                                                            item.slot,
                                                );
                                                // Túnicas especiales primero; si no, el color de la rareza.
                                                const specialSlotClasses =
                                                    !isInvalidForUser
                                                        ? getSpecialItemSlotClasses(
                                                              specialAccent,
                                                              {
                                                                  selected:
                                                                      slotSelected,
                                                              },
                                                          ) ||
                                                          getRaritySlotClasses(
                                                              item?.rarity,
                                                              {
                                                                  selected:
                                                                      slotSelected,
                                                              },
                                                          )
                                                        : "";

                                                return (
                                                    <button
                                                        key={`slot-${slotNumber}`}
                                                        type="button"
                                                        data-inventory-slot={
                                                            slotNumber
                                                        }
                                                        className={`relative flex aspect-square items-center justify-center border text-left transition focus:outline-none focus-visible:outline-none ${
                                                            item
                                                                ? isInvalidForUser
                                                                    ? selectedSlot ===
                                                                      item.slot
                                                                        ? "border-rose-300/85 bg-[#3b2026]"
                                                                        : "border-rose-400/25 bg-[#24151a] hover:border-rose-300/60 hover:bg-[#2c181f]"
                                                                    : specialSlotClasses ||
                                                                      (selectedSlot ===
                                                                      item.slot
                                                                          ? "border-cyan-300/85 bg-[#3a2817]"
                                                                          : "border-amber-500/25 bg-[#2b2016] hover:border-amber-300/60 hover:bg-[#35271b]")
                                                                : "border-[#433126] bg-[#140f0a]"
                                                        }`}
                                                        onMouseDown={(
                                                            event,
                                                        ) => {
                                                            if (
                                                                event.button ===
                                                                    2 &&
                                                                item
                                                            ) {
                                                                event.preventDefault();
                                                                startInventoryDrag(
                                                                    item,
                                                                    event.clientX,
                                                                    event.clientY,
                                                                    "inventory",
                                                                );
                                                                return;
                                                            }

                                                            if (
                                                                event.button ===
                                                                    0 &&
                                                                item
                                                            ) {
                                                                beginPendingDrag(
                                                                    item,
                                                                    event,
                                                                    "inventory",
                                                                );
                                                            }

                                                            event.preventDefault();
                                                        }}
                                                        onContextMenu={(
                                                            event,
                                                        ) => {
                                                            event.preventDefault();
                                                        }}
                                                        onClick={() =>
                                                            handleSlotClick(
                                                                item,
                                                            )
                                                        }
                                                        onMouseEnter={() =>
                                                            item &&
                                                            showTooltipWithDelay(
                                                                item,
                                                            )
                                                        }
                                                        onMouseLeave={
                                                            clearTooltip
                                                        }
                                                        onFocus={() =>
                                                            item &&
                                                            showTooltipWithDelay(
                                                                item,
                                                            )
                                                        }
                                                        onBlur={clearTooltip}
                                                        title={
                                                            item &&
                                                            isInvalidForUser
                                                                ? `No permitido para ${currentClassLabel}`
                                                                : item?.name
                                                        }
                                                    >
                                                        {item ? (
                                                            <>
                                                                <ItemGraphic
                                                                    graphicData={
                                                                        graphicData
                                                                    }
                                                                    name={
                                                                        item.name
                                                                    }
                                                                />
                                                                {item.amount >
                                                                    1 && (
                                                                    <span className="pointer-events-none absolute left-1 top-0.5 text-[10px] font-bold text-stone-100 drop-shadow-[0_1px_1px_rgba(0,0,0,0.9)]">
                                                                        {formatStackAmount(
                                                                            item.amount,
                                                                            arenaMode,
                                                                        )}
                                                                    </span>
                                                                )}
                                                                {item.equipped && (
                                                                    <span className="pointer-events-none absolute bottom-0.5 right-0.5 rounded bg-amber-300 px-1 text-[9px] font-black leading-4 text-stone-950 shadow-sm">
                                                                        E
                                                                    </span>
                                                                )}
                                                                {isInvalidForUser && (
                                                                    <span className="pointer-events-none absolute inset-0 bg-[linear-gradient(135deg,rgba(244,63,94,0.18),rgba(0,0,0,0))]" />
                                                                )}
                                                            </>
                                                        ) : null}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    <EquipmentPanel
                                        infiniteItems={arenaMode}
                                        items={items}
                                        objectsDB={objectsDB}
                                        graphicsDB={graphicsDB}
                                        selectedSlot={selectedSlot}
                                        draggingKind={getInventoryItemEquipmentKind(
                                            draggedInventoryItem,
                                            objectsDB,
                                        )}
                                        draggingFromEquipment={
                                            dragSource === "equipment"
                                        }
                                        isBlocked={(entry) =>
                                            !entry.validForUser ||
                                            isItemBlockedForClass(entry)
                                        }
                                        onSlotMouseDown={(entry, event) => {
                                            event.preventDefault();
                                            if (event.button === 2) {
                                                startInventoryDrag(
                                                    entry,
                                                    event.clientX,
                                                    event.clientY,
                                                    "equipment",
                                                );
                                                return;
                                            }
                                            if (event.button === 0) {
                                                beginPendingDrag(
                                                    entry,
                                                    event,
                                                    "equipment",
                                                );
                                            }
                                        }}
                                        onSlotClick={handleEquipmentSlotClick}
                                        onHover={showTooltipWithDelay}
                                        onLeave={clearTooltip}
                                        onViewStats={() =>
                                            onSendCommand?.("/estadisticas")
                                        }
                                    />
                                </div>

                                    {/* La descripción del ítem elegido: fuera del scroll del inventario y con alto fijo, así
                                        no se aplasta cuando el panel es más bajo (pantalla completa). Si el texto es largo,
                                        se desplaza adentro. */}
                                    <div
                                        aria-live="polite"
                                        data-testid="inventory-item-detail"
                                        className="h-[56px] shrink-0 overflow-y-auto overscroll-contain border border-amber-200/15 bg-black/45 px-3 py-1 text-[11px] leading-[15px] text-stone-200 [scrollbar-width:thin]"
                                    >
                                        {inventoryDetailItem ? (
                                            <>
                                                <p
                                                    className="font-semibold text-amber-100"
                                                    style={{
                                                        color: getRarityTextColor(
                                                            inventoryDetailItem.rarity,
                                                        ),
                                                    }}
                                                >
                                                    {formatItemNameWithRarity(
                                                        inventoryDetailItem.name,
                                                        inventoryDetailItem.rarity,
                                                    )}
                                                    {inventoryDetailItem.rarity > 0 ? (
                                                        <span className="ml-1.5 text-[10px] font-medium uppercase tracking-wide opacity-80">
                                                            {getRarityName(
                                                                inventoryDetailItem.rarity,
                                                            )}
                                                        </span>
                                                    ) : null}
                                                </p>
                                                {inventoryDetailText ? (
                                                    <p className="mt-1 whitespace-pre-wrap break-words text-stone-300/90">
                                                        {inventoryDetailText}
                                                    </p>
                                                ) : null}
                                                {inventoryDetailItemBlockedForClass ? (
                                                    <p className="mt-1 font-semibold text-rose-200">
                                                        No permitido para {currentClassLabel}
                                                    </p>
                                                ) : null}
                                            </>
                                        ) : (
                                            <p className="flex h-full items-center justify-center text-center text-[10px] uppercase tracking-[0.12em] text-stone-500">
                                                Seleccioná un ítem para ver su descripción
                                            </p>
                                        )}
                                    </div>
                                </div>
                            ) : (
                                <div className="mt-2 flex min-h-0 flex-1 flex-col gap-2">
                                    {canUseSpellBook ? (
                                        <div className="flex min-h-0 flex-1 flex-col gap-2">
                                            {pendingSpellMoveSlot !== null ? (
                                                <p className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.08em] text-amber-200/85">
                                                    Selecciona un hueco
                                                </p>
                                            ) : null}
                                            <div className="flex min-h-0 flex-1 items-start gap-1.5">
                                                <div
                                                    ref={spellListRef}
                                                    role="listbox"
                                                    aria-label="Lista de hechizos"
                                                    aria-activedescendant={
                                                        selectedSpellSlot
                                                            ? `spell-option-${selectedSpellSlot}`
                                                            : undefined
                                                    }
                                                    tabIndex={-1}
                                                    onMouseMove={
                                                        handleSpellListMouseMove
                                                    }
                                                    onScroll={(event) => {
                                                        spellListScrollTopRef.current =
                                                            event.currentTarget.scrollTop;
                                                    }}
                                                    onMouseLeave={() => {
                                                        if (
                                                            isSpellListDragging
                                                        ) {
                                                            setIsSpellListDragging(
                                                                false,
                                                            );
                                                        }
                                                    }}
                                                    className={`h-full min-h-0 flex-1 overflow-y-auto bg-black p-1 ${
                                                        pendingSpellMoveSlot !==
                                                        null
                                                            ? "cursor-crosshair"
                                                            : ""
                                                    }`}
                                                >
                                                    {spellSlots.map(
                                                        ({ slot, spell }) => (
                                                            <button
                                                                key={`spell-slot-${slot}`}
                                                                id={`spell-option-${slot}`}
                                                                type="button"
                                                                role="option"
                                                                aria-selected={
                                                                    selectedSpellSlot ===
                                                                    slot
                                                                }
                                                                onMouseDown={(
                                                                    event,
                                                                ) => {
                                                                    if (
                                                                        event.button !==
                                                                        0
                                                                    ) {
                                                                        return;
                                                                    }

                                                                    event.preventDefault();

                                                                    if (
                                                                        pendingSpellMoveSlot !==
                                                                        null
                                                                    ) {
                                                                        skipNextSpellDoubleClickRef.current =
                                                                            true;
                                                                        if (
                                                                            pendingSpellMoveSlot !==
                                                                            slot
                                                                        ) {
                                                                            onReorderSpell?.(
                                                                                pendingSpellMoveSlot,
                                                                                slot,
                                                                            );
                                                                        }
                                                                        setPendingSpellMoveSlot(
                                                                            null,
                                                                        );
                                                                        onSelectSpell(
                                                                            spell
                                                                                ? slot
                                                                                : null,
                                                                        );
                                                                        return;
                                                                    }

                                                                    if (spell) {
                                                                        setIsSpellListDragging(
                                                                            true,
                                                                        );
                                                                        onSelectSpell(
                                                                            slot,
                                                                        );
                                                                    } else {
                                                                        onSelectSpell(
                                                                            null,
                                                                        );
                                                                    }
                                                                }}
                                                                onDoubleClick={(
                                                                    event,
                                                                ) => {
                                                                    event.preventDefault();
                                                                    if (
                                                                        skipNextSpellDoubleClickRef.current
                                                                    ) {
                                                                        skipNextSpellDoubleClickRef.current =
                                                                            false;
                                                                        return;
                                                                    }
                                                                    if (!spell) {
                                                                        return;
                                                                    }

                                                                    onSelectSpell(
                                                                        slot,
                                                                    );
                                                                    setPendingSpellMoveSlot(
                                                                        slot,
                                                                    );
                                                                }}
                                                                onMouseEnter={(
                                                                    event,
                                                                ) => {
                                                                    if (
                                                                        pendingSpellMoveSlot !==
                                                                            null ||
                                                                        (event.buttons &
                                                                            1) ===
                                                                            0 ||
                                                                        !spell
                                                                    ) {
                                                                        return;
                                                                    }

                                                                    setIsSpellListDragging(
                                                                        true,
                                                                    );
                                                                    onSelectSpell(
                                                                        slot,
                                                                    );
                                                                }}
                                                                onDragStart={(
                                                                    event,
                                                                ) => {
                                                                    event.preventDefault();
                                                                }}
                                                                className={`flex w-full items-center px-2 text-left text-[13px] leading-6 select-none ${
                                                                    selectedSpellSlot ===
                                                                    slot
                                                                        ? "bg-[#2f86ff] text-white"
                                                                        : spell
                                                                          ? "bg-transparent text-stone-100 hover:bg-white/8"
                                                                          : "bg-transparent text-stone-500 hover:bg-white/5"
                                                                } ${
                                                                    pendingSpellMoveSlot ===
                                                                    slot
                                                                        ? "outline outline-1 outline-amber-300/80"
                                                                        : ""
                                                                }`}
                                                                style={{
                                                                    minHeight: `${SPELL_LIST_ROW_HEIGHT}px`,
                                                                }}
                                                            >
                                                                <span className="block truncate">
                                                                    {spell
                                                                        ? spell.name
                                                                        : EMPTY_SPELL_LABEL}
                                                                </span>
                                                            </button>
                                                        ),
                                                    )}
                                                </div>

                                                <div className="flex w-4 shrink-0 flex-col gap-1">
                                                    <button
                                                        type="button"
                                                        aria-label="Subir hechizo seleccionado"
                                                        title="Subir hechizo seleccionado"
                                                        disabled={
                                                            !selectedSpell ||
                                                            !canMoveSelectedSpellUp
                                                        }
                                                        onClick={() => {
                                                            if (!selectedSpell) {
                                                                return;
                                                            }

                                                            const sourceSlot =
                                                                selectedSpell.slot <
                                                                1
                                                                    ? 1
                                                                    : selectedSpell.slot;
                                                            const targetSlot =
                                                                sourceSlot - 1;
                                                            if (targetSlot < 1) {
                                                                return;
                                                            }

                                                            if (onReorderSpell) {
                                                                onReorderSpell(
                                                                    sourceSlot,
                                                                    targetSlot,
                                                                );
                                                                return;
                                                            }

                                                            onMoveSpell?.(
                                                                selectedSpell.slot,
                                                                "up",
                                                            );
                                                        }}
                                                        className="flex h-7 items-center justify-center border border-[#8b6a47] bg-[linear-gradient(180deg,#46331f_0%,#26180e_100%)] text-stone-100 shadow-[inset_0_1px_0_rgba(255,240,210,0.18)] transition hover:border-[#c39a6a] hover:text-amber-100 disabled:cursor-not-allowed disabled:opacity-35"
                                                    >
                                                        <ChevronUp className="h-4 w-4" />
                                                    </button>

                                                    <button
                                                        type="button"
                                                        aria-label="Bajar hechizo seleccionado"
                                                        title="Bajar hechizo seleccionado"
                                                        disabled={
                                                            !selectedSpell ||
                                                            !canMoveSelectedSpellDown
                                                        }
                                                        onClick={() => {
                                                            if (!selectedSpell) {
                                                                return;
                                                            }

                                                            const sourceSlot =
                                                                selectedSpell.slot <
                                                                1
                                                                    ? 1
                                                                    : selectedSpell.slot;
                                                            const targetSlot =
                                                                sourceSlot + 1;
                                                            if (
                                                                targetSlot >
                                                                MAX_USER_SPELLS
                                                            ) {
                                                                return;
                                                            }

                                                            if (onReorderSpell) {
                                                                onReorderSpell(
                                                                    sourceSlot,
                                                                    targetSlot,
                                                                );
                                                                return;
                                                            }

                                                            onMoveSpell?.(
                                                                selectedSpell.slot,
                                                                "down",
                                                            );
                                                        }}
                                                        className="flex h-7 items-center justify-center border border-[#8b6a47] bg-[linear-gradient(180deg,#46331f_0%,#26180e_100%)] text-stone-100 shadow-[inset_0_1px_0_rgba(255,240,210,0.18)] transition hover:border-[#c39a6a] hover:text-amber-100 disabled:cursor-not-allowed disabled:opacity-35"
                                                    >
                                                        <ChevronDown className="h-4 w-4" />
                                                    </button>

                                                    <button
                                                        type="button"
                                                        aria-label="Informacion del hechizo seleccionado"
                                                        title="Informacion del hechizo"
                                                        disabled={
                                                            !selectedSpell
                                                        }
                                                        onClick={() => {
                                                            if (selectedSpell) {
                                                                setIsSpellInfoOpen(
                                                                    true,
                                                                );
                                                            }
                                                        }}
                                                        className="mt-3 flex h-7 items-center justify-center border border-[#8b6a47] bg-[linear-gradient(180deg,#46331f_0%,#26180e_100%)] text-[12px] font-bold leading-none text-stone-100 shadow-[inset_0_1px_0_rgba(255,240,210,0.18)] transition hover:border-[#c39a6a] hover:text-amber-100 disabled:cursor-not-allowed disabled:opacity-35"
                                                    >
                                                        i
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="border border-dashed border-white/10 bg-white/3 px-4 py-6 text-center text-sm text-stone-400">
                                            Este personaje no tiene hechizos
                                            disponibles.
                                        </div>
                                    )}

                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (selectedSpell) {
                                                onCastSpell(selectedSpell);
                                            }
                                        }}
                                        disabled={!selectedSpell}
                                        className="w-full shrink-0 border border-amber-300/70 bg-[linear-gradient(180deg,#7d2e12,#4f1608)] px-4 py-2 text-sm font-semibold text-amber-50 shadow-[inset_0_1px_0_rgba(255,220,180,0.18)] transition hover:brightness-110 focus:outline-none focus-visible:outline-none disabled:cursor-not-allowed disabled:border-[#4a3424] disabled:bg-[#241813] disabled:text-stone-500 disabled:shadow-none"
                                    >
                                        Lanzar
                                    </button>
                                </div>
                            )}
                        </section>

                        <section className="relative shrink-0 bg-[#19110d]/95 p-1.5">
                            <div className="mb-[6px] grid grid-cols-2 gap-1">
                                <button
                                    type="button"
                                    onClick={openTransmog}
                                    disabled={arenaMode}
                                    className={`inline-flex min-h-[24px] items-center justify-center gap-1.5 rounded-sm border border-fuchsia-300/45 bg-[linear-gradient(180deg,#3d1f45_0%,#1a0f1d_100%)] px-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-fuchsia-50 shadow-[inset_0_1px_0_rgba(255,200,255,0.14)] transition hover:border-fuchsia-200/80 hover:text-white ${ARENA_DISABLED_CLASS} disabled:hover:border-fuchsia-300/45 disabled:hover:text-fuchsia-50`}
                                >
                                    <Sparkles className="h-3.5 w-3.5 text-fuchsia-200" />
                                    Transfigurar
                                </button>
                                <button
                                    type="button"
                                    onClick={openShop}
                                    disabled={arenaMode}
                                    className={`inline-flex min-h-[24px] items-center justify-center gap-1.5 rounded-sm border border-amber-300/60 bg-[linear-gradient(180deg,#6b4614_0%,#2a1a08_100%)] px-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-amber-50 shadow-[inset_0_1px_0_rgba(255,230,170,0.18)] transition hover:border-amber-200 hover:text-white ${ARENA_DISABLED_CLASS} disabled:hover:border-amber-300/60 disabled:hover:text-amber-50`}
                                >
                                    <ShoppingBag className="h-3.5 w-3.5 text-amber-200" />
                                    Tienda
                                    {hud?.puntosDonacion ? (
                                        <span className="rounded-sm bg-black/35 px-1 text-[9px] font-bold normal-case tracking-normal text-amber-200">
                                            {formatNumber(hud.puntosDonacion)}
                                        </span>
                                    ) : null}
                                </button>
                            </div>
                            {/* La vida y el maná en grande (antes en el marco del personaje), el hambre, la sed y el botón
                                Menú, que abre el Panel WOAO (Misiones, Montura, Premios, Ranked, Subastas, Viajes y
                                Eventos, con accesos a Party y Clanes). El FPS, el ping y los seguros van sobre el render. */}
                            <PanelVitals
                                hp={hud?.hp ?? 0}
                                maxHp={hud?.maxHp ?? 0}
                                mana={hud?.mana ?? 0}
                                maxMana={hud?.maxMana ?? 0}
                                hambre={hud?.hambre ?? 100}
                                maxHambre={hud?.maxHambre ?? 100}
                                sed={hud?.sed ?? 100}
                                maxSed={hud?.maxSed ?? 100}
                            >
                                <button
                                    type="button"
                                    data-testid="hud-menu-button"
                                    onClick={openWoaoMenu}
                                    disabled={arenaMode}
                                    className={`${HUD_ACTION_BUTTON_CLASS} w-[92px] shrink-0 gap-1.5 text-[11px] tracking-[0.1em]`}
                                >
                                    <Menu className="h-3.5 w-3.5 text-amber-200" aria-hidden="true" />
                                    Menú
                                </button>
                            </PanelVitals>
                            {/* El nombre del mapa y el clima están en el recuadro de coordenadas del render. */}
                            <div className="mt-1 flex h-[40px] items-center gap-2 border-t border-amber-200/10 pt-1 text-stone-100">
                                <CastleHud
                                    onSendCommand={onSendCommand}
                                    castleState={hud?.castleState}
                                    disabled={arenaMode}
                                />
                                <div
                                    className={`contents ${arenaMode ? "[&>*]:opacity-35" : ""}`}
                                    aria-disabled={arenaMode || undefined}
                                >
                                    <ActiveMountHud
                                        mount={activeMount}
                                        objectsDB={objectsDB}
                                        graphicsDB={graphicsDB}
                                    />
                                </div>
                            </div>
                            {/* FPS, ping y seguros al pie del panel, como texto: fuera de la ventana del juego. */}
                            <PanelStatusLine
                                seguro={Boolean(hud?.seguroActivado)}
                                seguroClan={Boolean(hud?.seguroClanActivado)}
                                hasClan={Boolean(hud?.clan)}
                                onToggleSeguro={onToggleSeguroRequest}
                                onToggleClanSeguro={onToggleClanSeguroRequest}
                                className="mt-1 border-t border-amber-200/10 px-1 pt-[5px]"
                            />
                        </section>
                    </div>
                </div>
            </div>

            {minimapVisible && minimapHost
                ? createPortal(
                      <div
                          ref={minimapStageRef}
                          className="relative h-full w-full overflow-hidden bg-[#070504]"
                      >
                          <button
                              ref={worldMapTriggerRef}
                              type="button"
                              onClick={() => setIsWorldMapOpen(true)}
                              className="relative block h-full w-full overflow-hidden text-left transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70"
                              aria-label="Abrir mapa del mundo"
                              title={
                                  hud
                                      ? `Mapa ${hud.map} (${hud.pos.x}, ${hud.pos.y})`
                                      : "Abrir mapa del mundo"
                              }
                          >
                              {mapPreviewSrc && !mapPreviewErrored ? (
                                  <img
                                      src={mapPreviewSrc}
                                      alt={mapName || `Mapa ${hud?.map ?? ""}`}
                                      width={MINIMAP_PREVIEW_SIZE}
                                      height={MINIMAP_PREVIEW_SIZE}
                                      className="h-full w-full object-contain"
                                      onLoad={(event) => {
                                          const target = event.currentTarget;
                                          const naturalWidth =
                                              target.naturalWidth ||
                                              MINIMAP_PREVIEW_SIZE;
                                          const naturalHeight =
                                              target.naturalHeight ||
                                              MINIMAP_PREVIEW_SIZE;

                                          setMapPreviewAspectRatio(
                                              naturalWidth /
                                                  Math.max(1, naturalHeight),
                                          );
                                      }}
                                      onError={() =>
                                          setMapPreviewErrored(true)
                                      }
                                  />
                              ) : isChallengeInstanceMap ? (
                                  <span className="block h-full w-full bg-black" />
                              ) : (
                                  <span className="flex h-full w-full items-center justify-center bg-[linear-gradient(180deg,#3d2a1d,#1a120d)] text-[10px] font-semibold text-stone-300">
                                      Mapa {hud?.map ?? "-"}
                                  </span>
                              )}
                              {hud?.dungeonState?.enMazmorra?.minimapa && minimapImageFrame ? (
                                  <DungeonMinimapFog minimap={hud.dungeonState.enMazmorra.minimapa} frame={minimapImageFrame} />
                              ) : null}
                              {minimapMarkerPosition ? (
                                  <span
                                      data-testid="minimap-self-marker"
                                      className="pointer-events-none absolute block h-[5px] w-[5px] rounded-full border border-white/90 bg-[#ff3b22] shadow-[0_0_0_1px_rgba(90,14,2,0.9),0_0_5px_rgba(255,88,42,0.9)]"
                                      style={{
                                          left: minimapMarkerPosition.left,
                                          top: minimapMarkerPosition.top,
                                          transform: "translate(-50%, -50%)",
                                          transition:
                                              "left 120ms linear, top 120ms linear",
                                      }}
                                  />
                              ) : null}
                              {clanMinimapMarkerPositions.map((marker) => (
                                  <span
                                      key={`clan-${marker.id}`}
                                      data-testid={`minimap-clan-marker-${marker.id}`}
                                      title={marker.title}
                                      className="pointer-events-none absolute block h-[5px] w-[5px] rounded-full border border-white/90 bg-[#22c55e] shadow-[0_0_0_1px_rgba(20,83,45,0.95),0_0_5px_rgba(34,197,94,0.95)]"
                                      style={{
                                          left: marker.left,
                                          top: marker.top,
                                          transform: "translate(-50%, -50%)",
                                          transition:
                                              "left 120ms linear, top 120ms linear",
                                      }}
                                  />
                              ))}
                              {partyMinimapMarkerPositions.map((marker) => (
                                  <span
                                      key={marker.id}
                                      data-testid={`minimap-party-marker-${marker.id}`}
                                      title={marker.title}
                                      className="pointer-events-none absolute block h-[5px] w-[5px] rounded-full border border-white/90 bg-[#38bdf8] shadow-[0_0_0_1px_rgba(8,47,73,0.95),0_0_5px_rgba(56,189,248,0.95)]"
                                      style={{
                                          left: marker.left,
                                          top: marker.top,
                                          transform: "translate(-50%, -50%)",
                                          transition:
                                              "left 120ms linear, top 120ms linear",
                                      }}
                                  />
                              ))}
                          </button>
                      </div>,
                      minimapHost,
                  )
                : null}

            {dropItem ? (
                <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/35 px-4 backdrop-blur-[2px]">
                    <div className="w-full max-w-xs rounded-[24px] border border-amber-200/20 bg-[#120c08]/95 p-4 text-stone-100 shadow-[0_24px_80px_rgba(0,0,0,0.45)]">
                        <p className="text-[11px] uppercase tracking-[0.28em] text-amber-300/75">
                            Tirar item
                        </p>
                        <h3 className="mt-2 text-lg font-semibold text-stone-50">
                            {dropItem.name}
                        </h3>
                        <p className="mt-1 text-sm text-stone-400">
                            Cantidad disponible: {formatNumber(dropItem.amount)}
                        </p>

                        <label className="mt-4 block text-xs uppercase tracking-[0.22em] text-stone-400">
                            Cantidad
                        </label>
                        <input
                            type="number"
                            min={1}
                            max={dropItem.amount}
                            value={dropAmount}
                            onChange={(event) =>
                                setDropAmount(event.target.value)
                            }
                            className="mt-2 w-full rounded-2xl border border-stone-700 bg-stone-950/90 px-4 py-3 text-base outline-none transition focus:border-amber-400"
                            autoFocus
                        />

                        <div className="mt-4 grid grid-cols-2 gap-2">
                            <button
                                type="button"
                                onClick={closeDropDialog}
                                className="flex-1 rounded-2xl border border-stone-700 bg-stone-900/80 px-4 py-3 text-sm font-semibold text-stone-200 transition hover:border-stone-500 hover:bg-stone-800"
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                onClick={submitDropAllRequest}
                                className="flex-1 rounded-2xl border border-rose-400/35 bg-rose-500/12 px-4 py-3 text-sm font-semibold text-rose-100 transition hover:border-rose-300/55 hover:bg-rose-500/18"
                            >
                                Tirar todo
                            </button>
                            <button
                                type="button"
                                onClick={submitDropRequest}
                                className="col-span-2 rounded-2xl bg-amber-300 px-4 py-3 text-sm font-semibold text-stone-950 transition hover:bg-amber-200"
                            >
                                Tirar
                            </button>
                        </div>
                    </div>
                </div>
            ) : null}

            {isWorldMapOpen && typeof document !== "undefined"
                ? createPortal(
                      <div
                          className="fixed inset-0 z-[82] flex items-center justify-center bg-black/70 p-3 backdrop-blur-[3px] sm:p-5"
                          onClick={closeWorldMap}
                      >
                          <div
                              className="relative flex h-full w-full max-w-[1420px] flex-col overflow-hidden rounded-[24px] border border-amber-200/20 bg-[#120c08]/96 shadow-[0_28px_90px_rgba(0,0,0,0.6)] max-lg:rounded-[16px]"
                              onClick={(event) => event.stopPropagation()}
                          >
                              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-amber-200/10 bg-[linear-gradient(180deg,rgba(127,78,35,0.28),rgba(18,12,8,0))] px-4 py-3 sm:px-5 [@media(max-height:520px)]:py-2">
                                  <div className="min-w-0">
                                      <p className="text-[11px] uppercase tracking-[0.28em] text-amber-300/72 [@media(max-height:520px)]:hidden">
                                          Navegacion
                                      </p>
                                      <h3 className="mt-1 text-lg font-semibold text-[#f2e5ca] sm:text-xl [@media(max-height:520px)]:mt-0">
                                          Mapa del mundo
                                      </h3>
                                      {isAdmin ? (
                                          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-stone-300">
                                              <button
                                                  type="button"
                                                  onClick={
                                                      handleLoadWorldMapPlayers
                                                  }
                                                  disabled={
                                                      worldMapPlayersLoading
                                                  }
                                                  className="rounded-[10px] border border-sky-700/60 bg-sky-950/60 px-3 py-2 text-left font-semibold text-sky-100 transition hover:border-sky-500 disabled:cursor-not-allowed disabled:border-stone-700 disabled:bg-stone-900 disabled:text-stone-400"
                                              >
                                                  {worldMapPlayersLoading
                                                      ? "Cargando jugadores..."
                                                      : "Cargar todos los jugadores en el mapa"}
                                              </button>
                                              <span className="text-stone-400">
                                                  {worldMapPlayerMarkers.length}{" "}
                                                  visibles
                                              </span>
                                              {worldMapPlayersSampledAt ? (
                                                  <span className="text-stone-500">
                                                      Snapshot listo
                                                  </span>
                                              ) : null}
                                          </div>
                                      ) : null}
                                      {isAdmin && worldMapPlayersError ? (
                                          <p className="mt-2 text-xs text-rose-300">
                                              {worldMapPlayersError}
                                          </p>
                                      ) : null}
                                  </div>
                                  <div
                                      role="tablist"
                                      aria-label="Partes del mapa del mundo"
                                      className="order-3 flex w-full gap-1 rounded-[12px] border border-amber-200/12 bg-black/30 p-1 sm:order-none sm:ml-auto sm:w-auto lg:hidden"
                                  >
                                      {(
                                          [
                                              ["map", "Mapa"],
                                              ["atlas", "Atlas"],
                                              ["detail", "Detalle"],
                                          ] as const
                                      ).map(([tab, label]) => (
                                          <button
                                              key={tab}
                                              type="button"
                                              role="tab"
                                              aria-selected={worldMapTab === tab}
                                              onClick={() => setWorldMapTab(tab)}
                                              className={`flex-1 rounded-[9px] px-3 py-1.5 text-sm font-semibold transition sm:flex-none ${
                                                  worldMapTab === tab
                                                      ? "bg-amber-300/18 text-amber-50 shadow-[inset_0_0_0_1px_rgba(252,211,77,0.45)]"
                                                      : "text-stone-400 hover:text-stone-200"
                                              }`}
                                          >
                                              {label}
                                          </button>
                                      ))}
                                  </div>
                                  <button
                                      type="button"
                                      onClick={closeWorldMap}
                                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-stone-700 bg-black/20 text-stone-300 transition hover:border-stone-500 hover:text-white [@media(max-height:520px)]:h-8 [@media(max-height:520px)]:w-8"
                                      aria-label="Cerrar mapa del mundo"
                                  >
                                      <X
                                          aria-hidden="true"
                                          className="h-4 w-4"
                                          strokeWidth={1.8}
                                      />
                                  </button>
                              </div>

                              <div className="min-h-0 flex-1 overflow-hidden bg-[#0b0705] p-2 sm:p-3">
                                  <div className="grid h-full min-h-0 grid-cols-1 grid-rows-[minmax(0,1fr)] gap-3 lg:grid-cols-[250px_minmax(0,1fr)_280px]">
                                      <aside
                                          className={`${
                                              worldMapTab === "atlas"
                                                  ? ""
                                                  : "hidden "
                                          }min-h-0 overflow-hidden border border-amber-200/10 bg-black/22 lg:block`}
                                      >
                                          <div className="flex items-center justify-between gap-3 border-b border-amber-200/10 px-3 py-2">
                                              <span className="text-[11px] font-semibold uppercase tracking-[0.28em] text-amber-300">
                                                  Atlas
                                              </span>
                                              <span className="text-xs font-semibold text-stone-300">
                                                  {
                                                      filteredWorldMapEntries.length
                                                  }{" "}
                                                  / {worldMapEntries.length}
                                              </span>
                                          </div>
                                          <div className="border-b border-amber-200/10 p-2">
                                              <div className="relative">
                                                  <Search
                                                      aria-hidden="true"
                                                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-amber-200/60"
                                                      strokeWidth={1.8}
                                                  />
                                                  <input
                                                      value={worldMapSearch}
                                                      onChange={
                                                          handleWorldMapSearchChange
                                                      }
                                                      placeholder="Buscar mapa..."
                                                      className="h-9 w-full border border-amber-200/18 bg-black/35 pl-9 pr-3 text-sm font-semibold text-[#f2e5ca] outline-none transition placeholder:text-stone-500 focus:border-amber-300/60"
                                                  />
                                              </div>
                                          </div>
                                          <div className="h-[calc(100%-5.65rem)] overflow-y-auto p-2">
                                              {filteredWorldMapEntries.map(
                                                  (entry) => {
                                                      const isSelected =
                                                          selectedWorldMapEntry?.id ===
                                                          entry.id;
                                                      const isCurrent =
                                                          previewMapId ===
                                                          entry.id;

                                                      return (
                                                          <button
                                                              key={entry.id}
                                                              type="button"
                                                              onClick={() =>
                                                                  {
                                                                      setSelectedWorldMapId(
                                                                          entry.id,
                                                                      );
                                                                      setMissingWorldMapId(
                                                                          null,
                                                                      );
                                                                      // En el celular se vuelve al mapa para verlo marcado.
                                                                      setWorldMapTab(
                                                                          "map",
                                                                      );
                                                                  }
                                                              }
                                                              className={`mb-2 w-full border px-3 py-2 text-left transition ${
                                                                  isSelected
                                                                      ? "border-amber-300 bg-amber-400/16 text-amber-50"
                                                                      : "border-white/8 bg-white/[0.03] text-stone-200 hover:border-amber-300/50 hover:bg-amber-300/8"
                                                              }`}
                                                          >
                                                              <div className="flex items-center justify-between gap-2">
                                                                  <span className="truncate text-sm font-semibold">
                                                                      {entry.name ||
                                                                          `Mapa ${entry.id}`}
                                                                  </span>
                                                                  <span className="shrink-0 text-[11px] font-bold text-amber-200">
                                                                      #{entry.id}
                                                                  </span>
                                                              </div>
                                                              <div className="mt-1 flex items-center gap-2 text-[11px] text-stone-400">
                                                                  <span className="truncate">
                                                                      {entry.type ||
                                                                          "Sin tipo"}
                                                                  </span>
                                                                  {isCurrent ? (
                                                                      <span className="shrink-0 text-emerald-300">
                                                                          Actual
                                                                      </span>
                                                                  ) : null}
                                                              </div>
                                                          </button>
                                                      );
                                                  },
                                              )}
                                              {!filteredWorldMapEntries.length ? (
                                                  <div className="border border-dashed border-white/10 px-3 py-8 text-center text-sm text-stone-400">
                                                      No hay mapas para esa
                                                      busqueda.
                                                  </div>
                                              ) : null}
                                          </div>
                                      </aside>

                                      <section
                                          className={`${
                                              worldMapTab === "map"
                                                  ? "flex"
                                                  : "hidden"
                                          } relative min-h-0 overflow-hidden rounded-sm border border-amber-400/50 bg-black/35 p-1 shadow-[0_0_0_1px_rgba(0,0,0,0.45)] lg:flex`}
                                      >
                                          <div
                                              ref={setWorldMapScroller}
                                              data-testid="world-map-scroller"
                                              className="h-full w-full overflow-auto overscroll-contain"
                                          >
                                          <div
                                              className="flex items-center justify-center"
                                              style={
                                                  worldMapStageSize
                                                      ? {
                                                            width: Math.max(
                                                                worldMapViewport.width,
                                                                worldMapStageSize.width,
                                                            ),
                                                            height: Math.max(
                                                                worldMapViewport.height,
                                                                worldMapStageSize.height,
                                                            ),
                                                        }
                                                      : {
                                                            width: "100%",
                                                            height: "100%",
                                                        }
                                              }
                                          >
                                          <div
                                              data-testid="world-map-stage"
                                              className="relative shrink-0 overflow-hidden"
                                              onContextMenu={
                                                  handleWorldMapContextMenu
                                              }
                                              style={
                                                  worldMapStageSize
                                                      ? {
                                                            width: worldMapStageSize.width,
                                                            height: worldMapStageSize.height,
                                                        }
                                                      : {
                                                            height: "100%",
                                                            maxWidth: "100%",
                                                            aspectRatio: `${worldMapVisibleImageWidth} / ${worldMapImageHeight}`,
                                                        }
                                              }
                                              title={
                                                  isAdmin
                                                      ? "Click derecho para teletransportarte"
                                                      : undefined
                                              }
                                          >
                                              <img
                                                  src={worldMapAssetSrc}
                                                  alt={adminWorldMapAlt}
                                                  className="block h-full max-w-none object-fill"
                                                  style={{
                                                      width: `${worldMapImageRenderWidth}%`,
                                                  }}
                                              />
                                              <div className="absolute inset-0">
                                                  {worldMapEntries.map(
                                                      (entry) => {
                                                          const cellStyle =
                                                              getWorldMapCellStyle(
                                                                  worldMapGrid,
                                                                  entry,
                                                              );
                                                          if (!cellStyle) {
                                                              return null;
                                                          }

                                                          const isSelected =
                                                              selectedWorldMapEntry?.id ===
                                                              entry.id;
                                                          const isFiltered =
                                                              normalizedWorldMapSearch.length >
                                                                  0 &&
                                                              filteredWorldMapEntries.some(
                                                                  (filtered) =>
                                                                      filtered.id ===
                                                                      entry.id,
                                                              );

                                                          return (
                                                              <button
                                                                  key={entry.id}
                                                                  type="button"
                                                                  title={`Mapa ${entry.id}: ${
                                                                      entry.name ||
                                                                      "Sin nombre"
                                                                  }`}
                                                                  aria-label={`Seleccionar mapa ${entry.id}`}
                                                                  onClick={() =>
                                                                      {
                                                                          setSelectedWorldMapId(
                                                                              entry.id,
                                                                          );
                                                                          setMissingWorldMapId(
                                                                              null,
                                                                          );
                                                                      }
                                                                  }
                                                                  className={`absolute border transition ${
                                                                      isSelected
                                                                          ? "z-20 border-amber-200 bg-amber-300/30 shadow-[0_0_10px_rgba(251,191,36,0.75)]"
                                                                          : isFiltered
                                                                            ? "border-amber-200/30 bg-amber-300/6 hover:border-amber-200/80 hover:bg-amber-300/18"
                                                                            : "border-transparent bg-transparent hover:border-amber-200/55 hover:bg-amber-300/12"
                                                                  }`}
                                                                  style={
                                                                      cellStyle
                                                                  }
                                                              />
                                                          );
                                                      },
                                                  )}
                                              </div>
                                              {worldMapMarkerPosition ||
                                              worldMapPlayerMarkers.length >
                                                  0 ? (
                                                  <div className="pointer-events-none absolute inset-0 z-30">
                                                      {worldMapPlayerMarkers.map(
                                                          (marker) => (
                                                              <div
                                                                  key={
                                                                      marker.id
                                                                  }
                                                                  className="absolute h-[8px] w-[8px] rounded-full border border-white/70 bg-sky-400 shadow-[0_0_0_1px_rgba(8,47,73,0.9),0_0_6px_rgba(56,189,248,0.7)]"
                                                                  style={{
                                                                      left: marker.left,
                                                                      top: marker.top,
                                                                      transform:
                                                                          "translate(-50%, -50%)",
                                                                  }}
                                                                  title={
                                                                      marker.title
                                                                  }
                                                                  aria-label={
                                                                      marker.title
                                                                  }
                                                              />
                                                          ),
                                                      )}
                                                      {worldMapMarkerPosition ? (
                                                          <div
                                                              data-testid="world-map-self-marker"
                                                              aria-hidden="true"
                                                              className="absolute rounded-full border border-white/90 bg-[#ff3b22] shadow-[0_0_0_1px_rgba(90,14,2,0.9),0_0_5px_rgba(255,88,42,0.9)] before:absolute before:left-1/2 before:top-1/2 before:h-6 before:w-6 before:-translate-x-1/2 before:-translate-y-1/2 before:rounded-full before:border before:border-[#ff6a54]/80 before:bg-[#ff6a54]/10 before:content-['']"
                                                              style={{
                                                                  left: worldMapMarkerPosition.left,
                                                                  top: worldMapMarkerPosition.top,
                                                                  width: `${WORLD_MAP_MARKER_SIZE}px`,
                                                                  height: `${WORLD_MAP_MARKER_SIZE}px`,
                                                                  transform:
                                                                      "translate(-50%, -50%)",
                                                              }}
                                                          />
                                                      ) : null}
                                                  </div>
                                              ) : null}
                                          </div>
                                          </div>
                                          </div>
                                          <div className="pointer-events-none absolute inset-x-2 bottom-2 z-40 flex items-end justify-between gap-2">
                                              {selectedWorldMapEntry ? (
                                                  <button
                                                      type="button"
                                                      onClick={() =>
                                                          setWorldMapTab(
                                                              "detail",
                                                          )
                                                      }
                                                      className="pointer-events-auto min-w-0 truncate rounded-[10px] border border-amber-200/25 bg-black/75 px-3 py-1.5 text-left text-sm font-semibold text-[#f2e5ca] backdrop-blur-sm lg:invisible"
                                                  >
                                                      {selectedWorldMapEntry.name ||
                                                          `Mapa ${selectedWorldMapEntry.id}`}
                                                      <span className="ml-2 text-xs font-normal text-amber-200/80">
                                                          Ver detalle
                                                      </span>
                                                  </button>
                                              ) : (
                                                  <span />
                                              )}
                                              <div className="pointer-events-auto flex shrink-0 overflow-hidden rounded-[10px] border border-amber-200/25 bg-black/75 backdrop-blur-sm">
                                                  <button
                                                      type="button"
                                                      onClick={() =>
                                                          changeWorldMapZoom(-1)
                                                      }
                                                      disabled={
                                                          worldMapZoom <=
                                                          WORLD_MAP_ZOOM_LEVELS[0]
                                                      }
                                                      aria-label="Alejar el mapa"
                                                      className="flex h-9 w-9 items-center justify-center text-stone-200 transition hover:bg-white/10 disabled:text-stone-600"
                                                  >
                                                      <Minus
                                                          aria-hidden="true"
                                                          className="h-4 w-4"
                                                          strokeWidth={2}
                                                      />
                                                  </button>
                                                  <span
                                                      aria-live="polite"
                                                      className="flex min-w-[3.25rem] items-center justify-center border-x border-amber-200/15 text-xs font-semibold tabular-nums text-amber-100"
                                                  >
                                                      {worldMapZoom === 1
                                                          ? "Entero"
                                                          : `x${worldMapZoom}`}
                                                  </span>
                                                  <button
                                                      type="button"
                                                      onClick={() =>
                                                          changeWorldMapZoom(1)
                                                      }
                                                      disabled={
                                                          worldMapZoom >=
                                                          WORLD_MAP_ZOOM_LEVELS[
                                                              WORLD_MAP_ZOOM_LEVELS.length -
                                                                  1
                                                          ]
                                                      }
                                                      aria-label="Acercar el mapa"
                                                      className="flex h-9 w-9 items-center justify-center text-stone-200 transition hover:bg-white/10 disabled:text-stone-600"
                                                  >
                                                      <Plus
                                                          aria-hidden="true"
                                                          className="h-4 w-4"
                                                          strokeWidth={2}
                                                      />
                                                  </button>
                                              </div>
                                          </div>
                                      </section>

                                      <aside
                                          className={`${
                                              worldMapTab === "detail"
                                                  ? ""
                                                  : "hidden "
                                          }min-h-0 overflow-hidden border border-amber-200/10 bg-black/22 lg:block`}
                                      >
                                          <div className="border-b border-amber-200/10 px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.28em] text-amber-300">
                                              Detalle
                                          </div>
                                          {selectedWorldMapEntry ? (
                                              <div className="h-[calc(100%-2.25rem)] overflow-y-auto p-3">
                                                  <div className="flex items-start justify-between gap-3">
                                                      <div className="min-w-0">
                                                          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-200/70">
                                                              Mapa{" "}
                                                              {
                                                                  selectedWorldMapEntry.id
                                                              }
                                                          </p>
                                                          <h4 className="mt-1 text-xl font-semibold text-[#f4ead8]">
                                                              {selectedWorldMapEntry.name ||
                                                                  `Mapa ${selectedWorldMapEntry.id}`}
                                                          </h4>
                                                      </div>
                                                      {previewMapId ===
                                                      selectedWorldMapEntry.id ? (
                                                          <span className="shrink-0 border border-emerald-300/30 bg-emerald-400/12 px-2 py-1 text-xs font-semibold text-emerald-200">
                                                              Actual
                                                          </span>
                                                      ) : null}
                                                  </div>
                                                  {selectedWorldMapEntry.hasPreview ? (
                                                      <img
                                                          src={`/imgs_maps/${selectedWorldMapEntry.id}.png`}
                                                          alt={
                                                              selectedWorldMapEntry.name ||
                                                              `Mapa ${selectedWorldMapEntry.id}`
                                                          }
                                                          className="mt-3 h-32 w-full border border-amber-200/10 object-cover"
                                                      />
                                                  ) : null}
                                                  <dl className="mt-3 space-y-2 text-sm">
                                                      <div className="flex justify-between gap-3 border-b border-white/8 pb-2">
                                                          <dt className="text-stone-400">
                                                              Tipo
                                                          </dt>
                                                          <dd className="text-right font-semibold text-stone-100">
                                                              {selectedWorldMapEntry.type ||
                                                                  "-"}
                                                          </dd>
                                                      </div>
                                                      <div className="border-b border-white/8 pb-2">
                                                          <dt className="text-stone-400">
                                                              Criaturas
                                                          </dt>
                                                          <dd className="mt-1 text-stone-100">
                                                              {selectedWorldMapEntry.creatures ||
                                                                  "-"}
                                                          </dd>
                                                      </div>
                                                      <div>
                                                          <dt className="text-stone-400">
                                                              Info
                                                          </dt>
                                                          <dd className="mt-1 leading-relaxed text-stone-200">
                                                              {selectedWorldMapEntry.info ||
                                                                  "-"}
                                                          </dd>
                                                      </div>
                                                  </dl>
                                              </div>
                                          ) : missingWorldMapId !== null ? (
                                              <div className="p-4 text-sm text-stone-300">
                                                  <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-200/70">
                                                      Mapa {missingWorldMapId}
                                                  </p>
                                                  <h4 className="mt-1 text-xl font-semibold text-[#f4ead8]">
                                                      Sin informacion
                                                  </h4>
                                                  <p className="mt-3 leading-relaxed text-stone-400">
                                                      No hay informacion de ese
                                                      mapa en el atlas antiguo.
                                                  </p>
                                              </div>
                                          ) : (
                                              <div className="p-4 text-sm text-stone-400">
                                                  Selecciona un mapa.
                                              </div>
                                          )}
                                      </aside>
                                  </div>
                              </div>
                          </div>
                      </div>,
                      portalTarget ?? document.body,
                  )
                : null}

            {overlayTarget
                ? createPortal(
                      <>
                          <RankedGameplayOverlay hud={hud} onSendCommand={onSendCommand} />
                          <HuntersGameOverlay hud={hud} />
                      </>,
                      overlayTarget,
                  )
                : null}

            <SkillsModal
                isOpen={isSkillsOpen}
                skillsState={skillsState}
                onAssignSkill={onAssignSkill}
                onClose={() => setIsSkillsOpen(false)}
            />

            {isSettingsOpen && overlayTarget
                ? createPortal(
                      <div
                          className={`fixed inset-0 z-[84] flex items-center justify-center bg-black/45 backdrop-blur-[3px] ${
                              compactSettings ? "p-3" : "px-4 py-4"
                          }`}
                          onClick={(event) => {
                              if (
                                  compactSettings &&
                                  event.target === event.currentTarget
                              ) {
                                  setIsSettingsOpen(false);
                              }
                          }}
                      >
                    <div
                        className={`flex max-h-full w-full flex-col overflow-hidden border border-amber-200/20 bg-[#120c08]/95 text-stone-100 shadow-[0_28px_90px_rgba(0,0,0,0.55)] ${
                            compactSettings
                                ? "max-w-lg rounded-2xl"
                                : "max-w-md rounded-[28px]"
                        }`}
                    >
                        <div
                            className={`flex shrink-0 items-start justify-between gap-4 border-b border-amber-200/10 bg-[linear-gradient(180deg,rgba(127,78,35,0.28),rgba(18,12,8,0))] ${
                                compactSettings ? "px-4 py-2" : "px-5 py-4"
                            }`}
                        >
                            <div>
                                <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.28em] text-amber-300/72">
                                    <Settings
                                        aria-hidden="true"
                                        className="h-3.5 w-3.5"
                                        strokeWidth={1.9}
                                    />
                                    <p>Ajustes</p>
                                </div>
                                <h3 className="mt-1 text-xl font-semibold text-[#f2e5ca]">
                                    Configuración
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsSettingsOpen(false)}
                                className="flex h-10 w-10 items-center justify-center rounded-full border border-stone-700 bg-black/20 text-stone-300 transition hover:border-stone-500 hover:text-white"
                                aria-label="Cerrar ajustes"
                            >
                                <X
                                    aria-hidden="true"
                                    className="h-4 w-4"
                                    strokeWidth={1.8}
                                />
                            </button>
                        </div>

                        <div
                            className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${
                                compactSettings
                                    ? "space-y-3 px-4 py-3"
                                    : "space-y-4 px-5 py-5"
                            }`}
                        >
                            {compactSettings ? (
                                <section className="rounded-2xl border border-[#4f3926] bg-[#19110d]/92 p-3">
                                    <p className="mb-2 text-[11px] uppercase tracking-[0.26em] text-amber-200/78">
                                        Menú
                                    </p>
                                    <div className="grid grid-cols-4 gap-2">
                                        {[
                                            ...hubActions,
                                            ...featuredActions,
                                            {
                                                label: "Mapa",
                                                icon: (
                                                    <MapIcon className="h-3 w-3 text-emerald-300" />
                                                ),
                                                onClick: () =>
                                                    setIsWorldMapOpen(true),
                                            },
                                        ].map((action) => (
                                            <button
                                                key={action.label}
                                                type="button"
                                                onClick={() => {
                                                    setIsSettingsOpen(false);
                                                    action.onClick();
                                                }}
                                                disabled={
                                                    arenaMode &&
                                                    action.label !== "Mapa"
                                                }
                                                className={`flex h-10 items-center justify-center gap-1 rounded-xl border border-amber-300/20 bg-black/30 px-1 text-[11px] font-semibold text-amber-50 ${ARENA_DISABLED_CLASS}`}
                                            >
                                                {action.icon}
                                                {action.label}
                                            </button>
                                        ))}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setIsSettingsOpen(false);
                                            if (onLogoutRequest) {
                                                onLogoutRequest();
                                            } else {
                                                onSendCommand?.("/salir");
                                            }
                                        }}
                                        className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-rose-400/60 bg-[linear-gradient(180deg,#7f1d1d,#450a0a)] text-sm font-bold uppercase tracking-[0.12em] text-rose-50 shadow-[0_6px_18px_rgba(0,0,0,0.45)]"
                                    >
                                        <LogOut className="h-4 w-4" />
                                        Salir del juego
                                    </button>
                                </section>
                            ) : null}

                            {hardwareAccelerationWarning ? (
                                <section className="rounded-[22px] border border-rose-400/28 bg-[linear-gradient(180deg,rgba(127,29,29,0.28),rgba(40,10,10,0.96))] p-4">
                                    <div className="flex items-start gap-3">
                                        <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-rose-200/20 bg-rose-500/16 text-lg font-bold text-rose-50">
                                            !
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <p className="text-[11px] uppercase tracking-[0.26em] text-rose-200/85">
                                                Rendimiento del navegador
                                            </p>
                                            <p className="mt-1 text-sm font-semibold text-rose-50">
                                                Parece que la aceleración por
                                                hardware no está activa.
                                            </p>
                                            <p className="mt-3 text-sm leading-6 text-rose-100/85">
                                                Esto suele causar tirones, menos
                                                FPS o una experiencia más
                                                pesada. Para activarla en{" "}
                                                {
                                                    hardwareAccelerationWarning
                                                        .help.browserLabel
                                                }
                                                :
                                            </p>
                                            <ol className="mt-3 space-y-2 text-sm leading-6 text-rose-50/92">
                                                {hardwareAccelerationWarning.help.steps.map(
                                                    (step, index) => (
                                                        <li
                                                            key={step}
                                                            className="flex gap-2"
                                                        >
                                                            <span className="font-semibold text-rose-200">
                                                                {index + 1}.
                                                            </span>
                                                            <span>{step}</span>
                                                        </li>
                                                    ),
                                                )}
                                            </ol>
                                        </div>
                                    </div>
                                </section>
                            ) : null}

                            <section className="rounded-[22px] border border-[#4f3926] bg-[#19110d]/92 p-4">
                                <div className="flex items-start gap-3">
                                    <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-amber-300/15 bg-black/25 text-amber-100">
                                        <Volume2
                                            className="h-4.5 w-4.5"
                                            strokeWidth={1.8}
                                        />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <p className="text-[11px] uppercase tracking-[0.26em] text-amber-200/78">
                                            Sonido
                                        </p>
                                        <p className="mt-1 text-sm text-stone-300">
                                            Cada tipo de sonido tiene su volumen.
                                        </p>
                                    </div>
                                </div>

                                <div className="mt-4 space-y-3.5">
                                    {SOUND_VOLUME_CONTROLS.map(({ key, label, icon: Icon, note }) => (
                                        <div key={key} data-sound-volume={key}>
                                            <div className="mb-1.5 flex items-center gap-2 text-sm text-stone-200">
                                                <Icon className="h-4 w-4 shrink-0 text-amber-200/80" strokeWidth={1.8} aria-hidden="true" />
                                                <span className="flex-1">{label}</span>
                                                <span className="min-w-[3.25rem] rounded-full border border-amber-300/20 bg-black/30 px-2 py-0.5 text-center text-xs font-semibold tabular-nums text-amber-100">
                                                    {Math.round(soundVolumes[key] * 100)}%
                                                </span>
                                            </div>
                                            <input
                                                type="range"
                                                min={Math.round((MIN_SOUND_VOLUMES[key] ?? 0) * 100)}
                                                max="100"
                                                step="1"
                                                value={Math.round(soundVolumes[key] * 100)}
                                                onChange={(event) =>
                                                    onSoundVolumesChange({
                                                        ...soundVolumes,
                                                        [key]: Number(event.target.value) / 100,
                                                    })
                                                }
                                                className="h-2 w-full cursor-pointer appearance-none rounded-full bg-amber-200/15 accent-amber-400"
                                                aria-label={`Volumen de ${label.toLowerCase()}`}
                                            />
                                            {note ? <p className="mt-1 text-xs text-stone-400">{note}</p> : null}
                                        </div>
                                    ))}
                                    <div className="flex justify-between text-[10px] uppercase tracking-[0.2em] text-stone-500">
                                        <span>Silencio</span>
                                        <span>Máximo</span>
                                    </div>
                                </div>
                            </section>

                            {onMinimapVisibleChange && !compactSettings ? (
                                <section className="rounded-[22px] border border-[#4f3926] bg-[#19110d]/92 p-4">
                                    <div className="flex items-center gap-3">
                                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-amber-300/15 bg-black/25 text-amber-100">
                                            <MapIcon
                                                className="h-4.5 w-4.5"
                                                strokeWidth={1.8}
                                            />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <p className="text-[11px] uppercase tracking-[0.26em] text-amber-200/78">
                                                Minimapa
                                            </p>
                                            <p className="mt-1 text-sm text-stone-300">
                                                Mostrarlo junto al chat, como
                                                en el cliente original.
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            role="switch"
                                            aria-checked={minimapVisible}
                                            onClick={() =>
                                                onMinimapVisibleChange(
                                                    !minimapVisible,
                                                )
                                            }
                                            className={`relative h-7 w-12 shrink-0 rounded-full border transition ${
                                                minimapVisible
                                                    ? "border-amber-300/45 bg-amber-400/80"
                                                    : "border-stone-600 bg-stone-800"
                                            }`}
                                        >
                                            <span
                                                className={`absolute top-0.5 h-5 w-5 rounded-full bg-stone-100 transition ${
                                                    minimapVisible
                                                        ? "right-0.5"
                                                        : "left-0.5"
                                                }`}
                                            />
                                            <span className="sr-only">
                                                {minimapVisible
                                                    ? "Ocultar minimapa"
                                                    : "Mostrar minimapa"}
                                            </span>
                                        </button>
                                    </div>
                                </section>
                            ) : null}

                            <button
                                type="button"
                                hidden={compactSettings}
                                onClick={() => {
                                    setIsSettingsOpen(false);
                                    setIsHotkeySettingsOpen(true);
                                }}
                                className="flex w-full items-center justify-between rounded-[20px] border border-amber-300/25 bg-[linear-gradient(180deg,rgba(109,44,19,0.9),rgba(60,19,8,0.98))] px-4 py-3 text-left text-amber-50 transition hover:border-amber-200/45 hover:brightness-110"
                            >
                                <span className="flex items-center gap-3">
                                    <span className="flex h-10 w-10 items-center justify-center rounded-full border border-amber-200/20 bg-black/20 text-amber-100">
                                        <Keyboard
                                            className="h-4.5 w-4.5"
                                            strokeWidth={1.8}
                                        />
                                    </span>
                                    <span>
                                        <span className="block text-[11px] uppercase tracking-[0.24em] text-amber-200/78">
                                            Teclas
                                        </span>
                                        <span className="mt-1 block text-sm font-semibold">
                                            Ir a configuración de teclas
                                        </span>
                                    </span>
                                </span>
                                <Settings2
                                    className="h-4.5 w-4.5"
                                    strokeWidth={1.8}
                                />
                            </button>
                        </div>
                    </div>
                      </div>,
                      overlayTarget,
                  )
                : null}

            {isTransmogOpen && typeof document !== "undefined"
                ? createPortal(
                      <TransmogModal
                          state={hud?.transmogState}
                          graphicsDB={graphicsDB}
                          onSendCommand={onSendCommand}
                          onClose={() => setIsTransmogOpen(false)}
                          onOpenShop={openShop}
                      />,
                      portalTarget ?? document.body,
                  )
                : null}

            {typeof document !== "undefined"
                ? createPortal(
                      <>
                          <DungeonOverlay state={hud?.dungeonState} onSendCommand={onSendCommand} onOpenParty={() => setWoaoHubTab("party")} />
                          <StoryOverlay
                              state={hud?.storyState}
                              musicVolume={soundVolumes.musica}
                              onSendCommand={onSendCommand}
                          />
                          <MissionTracker
                              story={hud?.storyState}
                              quests={hud?.questState?.active}
                              guide={hud?.missionGuide}
                              dungeon={hud?.dungeonEntrances?.find((entrance) => entrance.seguida)}
                              onOpenDungeons={() => setWoaoHubTab("mazmorras")}
                              player={missionPlayer}
                              skills={skillsState}
                              castsSpells={Number(hud?.maxMana ?? 0) > 0}
                              insideDungeon={Boolean(hud?.dungeonState?.enMazmorra)}
                              onOpenSkills={() => setIsSkillsOpen(true)}
                              onOpen={openMissions}
                              onSendCommand={onSendCommand}
                          />
                      </>,
                      portalTarget ?? document.body,
                  )
                : null}
            <DungeonMusicPlayer inside={hud?.dungeonState?.enMazmorra} volume={soundVolumes.mazmorras} aggro={hud?.aggroState} />
            {/* Afuera de las mazmorras de la serie, la música del lugar (ciudad o tipo de lugar). */}
            <WorldMusicPlayer
                musicKey={environment?.music}
                off={Boolean(hud?.dungeonState?.enMazmorra)}
                aggro={hud?.aggroState}
                volume={soundVolumes.musica}
            />

            {isShopOpen && typeof document !== "undefined"
                ? createPortal(
                      <DonationShopModal
                          state={hud?.shopState}
                          graphicsDB={graphicsDB}
                          onSendCommand={onSendCommand}
                          onClose={() => setIsShopOpen(false)}
                          onOpenTransmog={openTransmog}
                      />,
                      portalTarget ?? document.body,
                  )
                : null}

            {woaoHubTab && typeof document !== "undefined"
                ? createPortal(
                      <WoaoHubModal
                          tab={woaoHubTab}
                          mapId={hud?.map}
                          questState={hud?.questState}
                          storyState={hud?.storyState}
                          missionGuide={hud?.missionGuide}
                          dungeonEntrances={hud?.dungeonEntrances}
                          missionPlayer={missionPlayer}
                          missionFocus={missionFocus}
                          musicVolume={soundVolumes.musica}
                          mountState={hud?.mountState}
                          rankedState={hud?.rankedState}
                          bossEventState={hud?.bossEventState}
                          questDialog={isQuestNpcDialogOpen ? questBoard : null}
                          questPoints={hud?.puntosCanje ?? 0}
                          donationPoints={hud?.puntosDonacion ?? 0}
                          auctionPanel={auctionPanel}
                          onTabChange={(nextTab) => {
                              if (woaoHubTab === "subastas" && nextTab !== "subastas") {
                                  onCloseAuctionHouse?.();
                              }
                              if (woaoHubTab === "clanes" && nextTab !== "clanes") {
                                  closeClanDeleteDialog();
                              }
                              setIsQuestNpcDialogOpen(false);
                              setWoaoHubTab(nextTab);
                              // Lo mismo que hacían los botones Misiones y Montura del panel: pedir el estado al día.
                              if (nextTab !== woaoHubTab) {
                                  if (nextTab === "misiones") onSendCommand?.("/quests");
                                  if (nextTab === "montura") onSendCommand?.("/montura");
                              }
                          }}
                          partyPanel={partyPanel}
                          clanPanel={clanPanel}
                          onClose={closeWoaoHub}
                          onOpenAuctionHouse={onOpenAuctionHouse}
                          onOpenShop={openShop}
                          onSendCommand={onSendCommand}
                      />,
                      portalTarget ?? document.body,
                  )
                : null}

            {isHotkeySettingsOpen && overlayTarget
                ? createPortal(
                      <div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/45 px-4 backdrop-blur-[3px]">
                    <div className="w-full max-w-2xl overflow-hidden rounded-[28px] border border-amber-200/20 bg-[#120c08]/95 text-stone-100 shadow-[0_28px_90px_rgba(0,0,0,0.55)]">
                        <div className="flex items-start justify-between gap-4 border-b border-amber-200/10 bg-[linear-gradient(180deg,rgba(127,78,35,0.28),rgba(18,12,8,0))] px-5 py-4">
                            <div>
                                <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.28em] text-amber-300/72">
                                    <Settings2
                                        aria-hidden="true"
                                        className="h-3.5 w-3.5"
                                        strokeWidth={1.9}
                                    />
                                    <p>Hotkeys</p>
                                </div>
                                <h3 className="mt-1 text-xl font-semibold text-[#f2e5ca]">
                                    Configuración de teclas
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsHotkeySettingsOpen(false)}
                                className="flex h-10 w-10 items-center justify-center rounded-full border border-stone-700 bg-black/20 text-stone-300 transition hover:border-stone-500 hover:text-white"
                                aria-label="Cerrar configuracion"
                            >
                                <X
                                    aria-hidden="true"
                                    className="h-4 w-4"
                                    strokeWidth={1.8}
                                />
                            </button>
                        </div>

                        <div className="max-h-[70vh] overflow-y-auto px-5 py-4">
                            <div className="space-y-4">
                                {HOTKEY_SECTIONS.map((section) => (
                                    <section
                                        key={section.title}
                                        className="rounded-[22px] border border-[#4f3926] bg-[#19110d]/92 p-4"
                                    >
                                        <h4 className="text-[11px] uppercase tracking-[0.26em] text-amber-200/78">
                                            {section.title}
                                        </h4>
                                        <div className="mt-3 space-y-3">
                                            {section.items.map((item) => (
                                                <div
                                                    key={item.action}
                                                    className="rounded-[18px] border border-white/6 bg-black/20 px-3 py-3"
                                                >
                                                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                                                        <div className="min-w-0 md:max-w-[52%]">
                                                            <p className="text-sm font-semibold text-stone-100">
                                                                {item.label}
                                                            </p>
                                                            <p className="mt-1 text-xs leading-5 text-stone-400">
                                                                {
                                                                    item.description
                                                                }
                                                            </p>
                                                        </div>
                                                        <div className="flex flex-wrap gap-2 md:justify-end">
                                                            {Array.from(
                                                                {
                                                                    length: item.slots,
                                                                },
                                                                (
                                                                    _,
                                                                    slotIndex,
                                                                ) => {
                                                                    const code =
                                                                        hotkeySettings[
                                                                            item
                                                                                .action
                                                                        ];
                                                                    const isListening =
                                                                        listeningBinding?.action ===
                                                                            item.action &&
                                                                        listeningBinding.slotIndex ===
                                                                            slotIndex;

                                                                    return (
                                                                        <button
                                                                            key={`${item.action}-${slotIndex}`}
                                                                            type="button"
                                                                            onClick={() =>
                                                                                setListeningBinding(
                                                                                    {
                                                                                        action: item.action,
                                                                                        slotIndex,
                                                                                    },
                                                                                )
                                                                            }
                                                                            className={`min-w-[132px] rounded-2xl border px-3 py-2 text-sm font-semibold transition ${
                                                                                isListening
                                                                                    ? "border-cyan-300/60 bg-cyan-300/10 text-cyan-100"
                                                                                    : "border-amber-200/15 bg-[#241813] text-stone-100 hover:border-amber-300/45 hover:bg-[#2f1d14]"
                                                                            }`}
                                                                        >
                                                                            {isListening
                                                                                ? "Presiona una tecla"
                                                                                : code.length
                                                                                  ? formatHotkeyBinding(
                                                                                        code,
                                                                                    )
                                                                                  : "Sin asignar"}
                                                                        </button>
                                                                    );
                                                                },
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </section>
                                ))}
                            </div>
                        </div>

                        <div className="flex flex-col gap-3 border-t border-amber-200/10 px-5 py-4 text-xs text-stone-400 md:flex-row md:items-center md:justify-between">
                            <p>
                                Click en una tecla para reasignarla. `Esc`
                                cancela la captura y `Backspace` o `Delete`
                                limpian el atajo.
                            </p>
                            {hotkeyError ? (
                                <p className="text-rose-300">{hotkeyError}</p>
                            ) : null}
                            <button
                                type="button"
                                onClick={() =>
                                    onHotkeySettingsChange(
                                        cloneHotkeySettings(),
                                    )
                                }
                                className="rounded-2xl border border-amber-300/30 px-4 py-2 text-sm font-semibold text-amber-100 transition hover:border-amber-300/55 hover:bg-amber-200/10"
                            >
                                Restaurar defaults
                            </button>
                        </div>
                    </div>
                      </div>,
                      overlayTarget,
                  )
                : null}

            {draggedInventoryItem ? (
                <div
                    className="pointer-events-none fixed z-[83]"
                    style={{
                        left: dragPointer.x,
                        top: dragPointer.y,
                        transform: "translate(-50%, -50%)",
                    }}
                >
                    <div className="relative flex h-11 w-11 items-center justify-center rounded-[8px] border border-amber-300/55 bg-[#2b2016]/90 shadow-[0_10px_30px_rgba(0,0,0,0.45)]">
                        <ItemGraphic
                            graphicData={
                                graphicsDB?.[
                                    draggedInventoryItem.grhIndex.toString()
                                ]
                            }
                            name={draggedInventoryItem.name}
                        />
                        {draggedInventoryItem.amount > 1 ? (
                            <span className="pointer-events-none absolute left-1 top-0.5 text-[10px] font-bold text-stone-100 drop-shadow-[0_1px_1px_rgba(0,0,0,0.9)]">
                                {formatNumber(draggedInventoryItem.amount)}
                            </span>
                        ) : null}
                    </div>
                </div>
            ) : null}

            {clanMemberActionMenu && clanMemberActionTarget
                ? createPortal(
                      <div
                          className="fixed inset-0 z-[86]"
                          onClick={() => setClanMemberActionMenu(null)}
                      >
                          <div
                              className="absolute flex min-w-[190px] flex-col gap-2 rounded-[14px] border border-white/10 bg-[#1b140f]/95 p-2 shadow-[0_12px_32px_rgba(0,0,0,0.35)] backdrop-blur-sm"
                              style={{
                                  left: clanMemberActionMenu.left,
                                  top: clanMemberActionMenu.top,
                                  transform: "translate(-100%, 8px)",
                              }}
                              onClick={(event) => event.stopPropagation()}
                          >
                              <button
                                  type="button"
                                  onClick={() =>
                                      handleTransferClanLeadership(
                                          clanMemberActionTarget.characterId,
                                          clanMemberActionTarget.name,
                                      )
                                  }
                                  disabled={Boolean(
                                      clanLeadershipTransferActionId,
                                  )}
                                  className="rounded-[10px] border border-amber-700/60 bg-amber-950/55 px-3 py-2 text-left text-[11px] font-semibold text-amber-100 transition hover:border-amber-500 disabled:cursor-not-allowed disabled:border-stone-700 disabled:bg-stone-900 disabled:text-stone-400"
                              >
                                  {clanLeadershipTransferActionId ===
                                  clanMemberActionTarget.characterId
                                      ? "Procesando..."
                                      : "Transferir liderazgo"}
                              </button>
                              <button
                                  type="button"
                                  onClick={() =>
                                      handleClanRoleChange(
                                          clanMemberActionTarget.characterId,
                                          clanMemberActionTarget.role ===
                                              "co_leader"
                                              ? "member"
                                              : "co_leader",
                                      )
                                  }
                                  disabled={Boolean(clanRoleActionId)}
                                  className="rounded-[10px] border border-sky-700/60 bg-sky-950/60 px-3 py-2 text-left text-[11px] font-semibold text-sky-100 transition hover:border-sky-500 disabled:cursor-not-allowed disabled:border-stone-700 disabled:bg-stone-900 disabled:text-stone-400"
                              >
                                  {clanRoleActionId ===
                                  clanMemberActionTarget.characterId
                                      ? "Procesando..."
                                      : clanMemberActionTarget.role ===
                                          "co_leader"
                                        ? "Quitar co-lider"
                                        : "Hacer co-lider"}
                              </button>
                              <button
                                  type="button"
                                  onClick={() =>
                                      handleClanKick(
                                          clanMemberActionTarget.characterId,
                                          clanMemberActionTarget.name,
                                      )
                                  }
                                  aria-label={`Echar a ${clanMemberActionTarget.name}`}
                                  disabled={Boolean(clanKickActionId)}
                                  className="rounded-[10px] border border-rose-700/60 bg-rose-950/70 px-3 py-2 text-left text-[11px] font-semibold text-rose-100 transition hover:border-rose-500 disabled:cursor-not-allowed disabled:border-stone-700 disabled:bg-stone-900 disabled:text-stone-400"
                              >
                                  {clanKickActionId ===
                                  clanMemberActionTarget.characterId
                                      ? "Procesando..."
                                      : "Echar"}
                              </button>
                          </div>
                      </div>,
                      portalTarget ?? document.body,
                  )
                : null}

            {isSpellInfoOpen && selectedSpell ? (
                <div
                    className="fixed inset-0 z-[84] flex items-center justify-center bg-black/50 px-4 backdrop-blur-[3px]"
                    onClick={() => setIsSpellInfoOpen(false)}
                >
                    <div
                        className="w-full max-w-md overflow-hidden rounded-[26px] border border-amber-200/20 bg-[#120c08]/95 text-stone-100 shadow-[0_28px_90px_rgba(0,0,0,0.55)]"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <div className="flex items-start justify-between gap-4 border-b border-amber-200/10 bg-[linear-gradient(180deg,rgba(127,78,35,0.28),rgba(18,12,8,0))] px-5 py-4">
                            <div>
                                <p className="text-[11px] uppercase tracking-[0.28em] text-amber-300/72">
                                    Hechizo
                                </p>
                                <h3 className="mt-1 text-xl font-semibold text-[#f2e5ca]">
                                    {selectedSpell.name}
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsSpellInfoOpen(false)}
                                className="flex h-10 w-10 items-center justify-center rounded-full border border-stone-700 bg-black/20 text-stone-300 transition hover:border-stone-500 hover:text-white"
                                aria-label="Cerrar informacion del hechizo"
                            >
                                <X
                                    aria-hidden="true"
                                    className="h-4 w-4"
                                    strokeWidth={1.8}
                                />
                            </button>
                        </div>

                        <div className="space-y-4 px-5 py-4">
                            <div className="rounded-[18px] border border-[#4f3926] bg-[#19110d]/92 p-4">
                                <div className="flex items-center justify-between gap-4 text-sm">
                                    <span className="text-stone-300">
                                        Mana requerida
                                    </span>
                                    <span className="font-semibold text-amber-100">
                                        {selectedSpell.manaRequired}
                                    </span>
                                </div>

                                {selectedSpellRequiredLevel ? (
                                    <div className="mt-3 flex items-center justify-between gap-4 text-sm">
                                        <span className="text-stone-300">
                                            Nivel requerido
                                        </span>
                                        <span className="font-semibold text-amber-100">
                                            {selectedSpellRequiredLevel}
                                        </span>
                                    </div>
                                ) : null}

                                {selectedSpellDamageLabel ? (
                                    <div className="mt-3 flex items-center justify-between gap-4 text-sm">
                                        <span className="text-stone-300">
                                            Daño
                                        </span>
                                        <span className="font-semibold text-amber-100">
                                            {selectedSpellDamageLabel}
                                        </span>
                                    </div>
                                ) : null}

                                {selectedSpellData?.desc ? (
                                    <p className="mt-4 text-sm leading-6 text-stone-300/92">
                                        {selectedSpellData.desc}
                                    </p>
                                ) : null}
                            </div>

                            <button
                                type="button"
                                onClick={() => setIsSpellInfoOpen(false)}
                                className="w-full rounded-2xl bg-amber-300 px-4 py-3 text-sm font-semibold text-stone-950 transition hover:bg-amber-200"
                            >
                                Cerrar
                            </button>
                        </div>
                    </div>
                </div>
            ) : null}
        </>
    );
}
