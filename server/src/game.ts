import {
    getFactionColor,
    getFactionConfig,
    getFactionRewardItemIdsUpToRank,
    getMaxEligibleFactionRank as getMaxEligibleFactionRankByThreshold,
    getRequiredFactionForItem,
    type CharacterFaction,
} from "./factions";
import {
    applyIncomingHit,
    getRacialEvasionMultiplier,
    getRacialMagicResistPercent,
    modifyOutgoingPhysicalDamage,
    shouldAvoidParalysis,
    shouldIgnoreHarmfulSpell,
} from "./racialPassives";
import type {
    BankTab,
    ClanRuntimeStateDelta,
    ClanRuntimeMember,
    CombatResult,
    DataObject,
    EntityId,
    InventoryRecord,
    MapObjectInfo,
    NumericFlag,
    PartyRuntimeStateDelta,
    PartyRuntimeMember,
    PartyRuntimeState,
    Position,
    RespawnPosition,
    RuntimeCallback,
    RuntimeCharacter,
    RuntimeCharacters,
    RuntimeClient,
    RuntimeNpc,
    SerializedBankItem,
    SerializedInventoryItem,
    SerializedSpellSlot,
    SpellEffect,
    SpellRecord,
    UserSpellEffect,
    HitTracker,
    SpellTracker,
    UseItemTracker,
    WalkTracker,
    WorldSaveResult,
} from "./types/runtime";
import type { SocketApi } from "./socket";
import {
    getCharacterById as getRuntimeCharacterById,
    getClientById as getRuntimeClientById,
    getOnlineSessionById as getRuntimeOnlineSessionById,
    hasOpenClientById,
} from "./runtimeRegistry";
import * as safeZone from "./safeZone";
import {
    INVENTORY_SLOT_COUNT,
    countOccupiedInventorySlots,
    getEquipmentStorageSlotForObjectType,
    isInventorySlot,
    normalizeEquipmentStorage,
} from "./equipmentStorage";
import {
    calculateMagicDamage,
    clampMagicResistance,
    getMagicEquipmentTotals,
    getHealthPotionRecovery,
    getManaPotionRecovery,
    getPlayerHealingAmount,
} from "./combatBalance";

export {};
const funct = require("./functions");
const socket = require("./socket") as SocketApi;
const vars = require("./vars");
const worldLayout = require("./worldLayout");
const handleProtocol = require("./handleProtocol");
const fishing = require("./fishing");
const harvesting = require("./harvesting");
const crafting = require("./crafting");
const smelting = require("./smelting");
const mapInstanceManager = require("./mapInstanceManager");
const balance = require("./balance");
const environment = require("./environment") as { getTemperatureForMap: (mapId: number) => number };
const { isWaterTileGraphics } = require("./waterTiles");
const workProfessions = require("./workProfessions");
const skills = require("./skills");
const tierSets = require("./tierSets") as typeof import("./tierSets");
const itemRarity = require("./itemRarity") as typeof import("./itemRarity");
const elementalEffects = require("./elementalEffects") as typeof import("./elementalEffects");
type SelfShieldKind = import("./elementalEffects").SelfShieldKind;
type AllyShieldKind = import("./elementalEffects").AllyShieldKind;

const SURVIVAL_HAMBRE_MAX = Number(balance.MAX_HAMBRE ?? 100);
const SURVIVAL_SED_MAX = Number(balance.MAX_SED ?? 100);
// Hambre y sed bajan 1 punto cada 32 s. Sin vestimenta y con frío (menos de 15 °C) bajan cada 6,5 s, y bajo cero
// (0 °C o menos) además se pierde un 5% de la vida máxima cada 5 s. El frío nunca mata: deja como mínimo 1 de vida,
// igual que el hambre. La temperatura es la del mapa (environment.ts, la misma del HUD).
const HUNGER_DRAIN_INTERVAL_MS = 32000;
const HUNGER_DRAIN_COLD_INTERVAL_MS = 6500;
const COLD_TEMPERATURE_C = 15;
const FREEZING_TEMPERATURE_C = 0;
const FREEZING_DAMAGE_INTERVAL_MS = 5000;
const FREEZING_DAMAGE_PERCENT = 0.05;
const STA_REGEN_INTERVAL_MS = 2000;
// Energía: peleando sube de a 2 por intervalo. Sin atacar durante STA_REST_DELAY_MS se recarga entera en
// STA_REST_FULL_REGEN_MS (de 0 a lleno en menos de 15 s desde el último golpe).
const STA_REST_DELAY_MS = 2000;
const STA_REST_FULL_REGEN_MS = 12000;
/**
 * Regeneración pasiva de vida (legacy Sanar / SanaIntervaloSinDescansar).
 * En el motor viejo: 400 ticks del GameTimer (40ms) ≈ 16s entre curas.
 * Cura Random(2, 5% de maxSta) si hay hambre y sed > 0.
 */
const HP_REGEN_INTERVAL_MS = 16000;
// Inanición: con hambre Y sed en 0 a la vez, la estamina deja de regenerar y en
// cambio se drena. Además se resta un % FIJO de la vida máxima una sola vez (no es
// un daño por tiempo: 100/100 -> 90/100 y se queda ahí), y se devuelve ese mismo
// % apenas comas o bebas algo. Nunca puede matar por sí sola.
const STARVATION_HP_PENALTY_PERCENT = 0.1;

// Cuánto frío siente: 0 nada, 1 frío (menos de 15 °C), 2 bajo cero. Solo sin vestimenta; los muertos y los GM no.
function getColdExposure(user: { dead?: unknown; privileges?: unknown; idItemBody?: unknown; map?: unknown }): 0 | 1 | 2 {
    const hasBodyItem = String(user.idItemBody ?? 0) !== "0" && String(user.idItemBody ?? "") !== "";
    if (user.dead || Number(user.privileges ?? 0) > 0 || hasBodyItem || !Number(user.map ?? 0)) {
        return 0;
    }

    const temperatureC = environment.getTemperatureForMap(Number(user.map));
    if (temperatureC <= FREEZING_TEMPERATURE_C) {
        return 2;
    }
    return temperatureC < COLD_TEMPERATURE_C ? 1 : 0;
}

function clampVital(value: number, max: number) {
    return Math.max(0, Math.min(max, Math.floor(Number(value) || 0)));
}

function safeNumber(value: unknown): number {
    const numericValue = Number(value ?? 0);
    return Number.isFinite(numericValue) ? numericValue : 0;
}

function rollInclusiveRange(minValue: unknown, maxValue: unknown): number {
    const min = Math.floor(safeNumber(minValue));
    const rawMax = Math.floor(safeNumber(maxValue));
    const max = rawMax > 0 ? rawMax : min;
    const lower = Math.min(min, max);
    const upper = Math.max(min, max);

    if (upper <= 0) {
        return 0;
    }

    return funct.randomIntFromInterval(lower, upper);
}

function ensureSurvivalVitals(user: Record<string, unknown>) {
    const maxSta = balance.getMaxStaForLevel(
        Number(user.attrConstitucion ?? 18),
        Number(user.level ?? 1),
    );
    user.maxHambre = SURVIVAL_HAMBRE_MAX;
    user.maxSed = SURVIVAL_SED_MAX;
    user.maxSta = maxSta;
    user.hambre = clampVital(
        user.hambre == null ? SURVIVAL_HAMBRE_MAX : Number(user.hambre),
        SURVIVAL_HAMBRE_MAX,
    );
    user.sed = clampVital(
        user.sed == null ? SURVIVAL_SED_MAX : Number(user.sed),
        SURVIVAL_SED_MAX,
    );
    user.sta = clampVital(user.sta == null ? maxSta : Number(user.sta), maxSta);
}

function buildSelfVitalsPayload(user: Record<string, unknown>) {
    ensureSurvivalVitals(user);
    return {
        hp: Number(user.hp ?? 0),
        maxHp: Number(user.maxHp ?? 0),
        mana: Number(user.mana ?? 0),
        maxMana: Number(user.maxMana ?? 0),
        sta: Number(user.sta ?? 0),
        maxSta: Number(user.maxSta ?? 0),
        hambre: Number(user.hambre ?? 0),
        maxHambre: Number(user.maxHambre ?? SURVIVAL_HAMBRE_MAX),
        sed: Number(user.sed ?? 0),
        maxSed: Number(user.maxSed ?? SURVIVAL_SED_MAX),
    };
}

function sendSelfVitals(user: Record<string, unknown>, client: RuntimeClient) {
    handleProtocol.selfVitalsDelta(buildSelfVitalsPayload(user), client);
}

const PARTY_MAX_MEMBERS = 10;
const PARTY_INVITATION_MS = 30000;
const NEWBIE_MAX_LEVEL = 12;
const DEAD_WORLD_DELAY_MS = 15000;
const FLOOR_ITEM_CLEANUP_SOURCE = "drop";
const DROP_RENDER_BATCH_SIZE = 4;
const TELEPORT_CLIENT_MOVEMENT_LOCK_MS = 75;
const PVP_MAP_CHANGE_BLOCK_MS = 5000;
// Cuánto dura el "revelado" de un invisible después de su último golpe o hechizo contra (o de) un jugador.
const PVP_INVISIBILITY_REVEAL_MS = 5000;
const DRAGON_SLAYER_SWORD_ITEM_ID = 402;
const HOBBIT_CLOAK_OBJECT_TYPE = 50;
const CRAFTING_RECIPE_OBJECT_TYPE = 46;
const CLAN_RING_MAP_ID = 273;
const MERCHANT_NPC_TYPE = 10;

type MerchantTradeItem = { item: number; cant?: number; valor?: number };

function hasTradeObjects(objs: unknown) {
    if (Array.isArray(objs)) {
        return objs.length > 0;
    }

    return objs && typeof objs === "object"
        ? Object.keys(objs).length > 0
        : false;
}

function getNpcTemplate(npc: { templateNpcIndex?: unknown } | undefined) {
    const templateNpcIndex = Number(npc?.templateNpcIndex ?? 0);

    return Number.isFinite(templateNpcIndex) && templateNpcIndex > 0
        ? vars.datNpc?.[templateNpcIndex]
        : undefined;
}

function getMerchantTradeObjects(npc: { templateNpcIndex?: unknown; objs?: unknown } | undefined) {
    if (hasTradeObjects(npc?.objs)) {
        return npc?.objs as Record<string, MerchantTradeItem> | MerchantTradeItem[];
    }

    return getNpcTemplate(npc)?.objs ?? {};
}

function getMerchantItems(npc: { templateNpcIndex?: unknown; objs?: unknown } | undefined): MerchantTradeItem[] {
    return Object.values(getMerchantTradeObjects(npc) as Record<string, MerchantTradeItem>).filter(
        (entry): entry is MerchantTradeItem => Number(entry?.item ?? 0) > 0,
    );
}

function getMerchantItemAtSlot(
    npc: { templateNpcIndex?: unknown; objs?: unknown } | undefined,
    idPos: number | string,
): MerchantTradeItem | undefined {
    const tradeObjects = getMerchantTradeObjects(npc) as Record<string, MerchantTradeItem>;
    const item = tradeObjects[String(idPos)];

    return Number(item?.item ?? 0) > 0 ? item : undefined;
}

function isMerchantNpc(npc: { templateNpcIndex?: unknown; npcType?: unknown; comercia?: unknown; objs?: unknown } | undefined) {
    if (!npc) {
        return false;
    }

    const templateNpc = getNpcTemplate(npc);
    const npcType = Number(npc.npcType ?? templateNpc?.npcType ?? 0);

    if (npcType === MERCHANT_NPC_TYPE) {
        return true;
    }

    if (Number(npc.comercia ?? templateNpc?.comercia ?? 0) !== 1) {
        return false;
    }

    return getMerchantItems(npc).length > 0;
}

type TileExitDestination = {
    map: number;
    x: number;
    y: number;
};

type TileExitDefinition = TileExitDestination | TileExitDestination[] | { destinations?: TileExitDestination[] };

function normalizeTileExitDestinations(tileExit: TileExitDefinition | undefined): TileExitDestination[] {
    let rawDestinations: TileExitDestination[] = [];

    if (Array.isArray(tileExit)) {
        rawDestinations = tileExit as TileExitDestination[];
    } else if (
        tileExit &&
        typeof tileExit === "object" &&
        "destinations" in tileExit &&
        Array.isArray(tileExit.destinations)
    ) {
        rawDestinations = tileExit.destinations;
    } else if (tileExit && typeof tileExit === "object") {
        rawDestinations = [tileExit as TileExitDestination];
    }

    return rawDestinations.filter(
        (destination): destination is TileExitDestination =>
            Number.isFinite(destination?.map) && Number.isFinite(destination?.x) && Number.isFinite(destination?.y),
    );
}

function pickRandomDestination(destinations: TileExitDestination[]): TileExitDestination | undefined {
    if (destinations.length === 0) {
        return undefined;
    }

    return destinations[funct.randomIntFromInterval(0, destinations.length - 1)];
}

function isItemSoldByMerchantNpc(itemId: number): boolean {
    if (!Number.isInteger(itemId) || itemId <= 0) {
        return false;
    }

    for (const npc of Object.values(vars.npcs as Record<string, Record<string, unknown>>)) {
        if (!isMerchantNpc(npc)) {
            continue;
        }

        if (getMerchantItems(npc).some((entry) => Number(entry?.item ?? 0) === itemId)) {
            return true;
        }
    }

    return false;
}

type TravelTicketDestination = {
    map: number;
    x: number;
    y: number;
};

function getTravelTicketDestination(obj: DataObject | undefined): TravelTicketDestination | null {
    const rawDestination = obj?.travelTicketDestination as Record<string, unknown> | undefined;
    const map = Number(rawDestination?.map ?? 0);
    const x = Number(rawDestination?.x ?? 0);
    const y = Number(rawDestination?.y ?? 0);

    if (!Number.isInteger(map) || !Number.isInteger(x) || !Number.isInteger(y) || map <= 0 || x <= 0 || y <= 0) {
        return null;
    }

    return { map, x, y };
}

function findNearbyMerchantNpcSellingItem(user: Pick<GameCharacter, "map" | "pos">, itemId: number): GameNpc | null {
    for (const npc of Object.values(vars.npcs as Record<string, GameNpc>)) {
        if (npc.map !== user.map || !isMerchantNpc(npc)) {
            continue;
        }

        if (!getMerchantItems(npc).some((entry) => Number(entry?.item ?? 0) === itemId)) {
            continue;
        }

        if (!isOriginalNpcInteractionOutOfRange(user, npc, 3)) {
            return npc;
        }
    }

    return null;
}

function waitForNextEventLoopTurn(): Promise<void> {
    return new Promise((resolve) => {
        setImmediate(resolve);
    });
}

function getFloorItemRegistryKey(idMap: number, pos: Position): string {
    return `${idMap}:${pos.x}:${pos.y}`;
}

function isDroppedFloorItem(objInfo: MapObjectInfo | undefined): boolean {
    return objInfo?.cleanupSource === FLOOR_ITEM_CLEANUP_SOURCE;
}

const isOriginalNpcInteractionOutOfRange = (
    user: Pick<GameCharacter, "pos">,
    npc: Pick<GameNpc, "pos"> | undefined,
    maxDistance: number,
): boolean => {
    if (!npc) {
        return true;
    }

    return Math.round(Math.hypot(user.pos.x - npc.pos.x, user.pos.y - npc.pos.y)) > maxDistance;
};

function isBoundMountItem(itemId: number): boolean {
    const obj = vars.datObj[itemId] as DataObject | undefined;

    return Boolean(obj && obj.objType === vars.objType.mascotas && require("./mounts").isMountItem(Number(itemId)));
}

function isMarketEnabled(): boolean {
    return vars.subastasHabilitadas !== false;
}

type AreaTarget = GameCharacter | GameNpc;
type DoorObject = DataObject & {
    llave?: boolean;
    indexAbierta: number;
    indexCerrada: number;
};
type StabResult = {
    stabbed: boolean;
    extraDamage: number;
    totalDamage: number;
    // Apuñalada por la espalda a un jugador: daño de cada tick del desangrado (0 = no sangra).
    bleedDamage?: number;
};
// Desangrado de la apuñalada (ver startBleeding / processBleedTick).
type BleedState = { attackerId: EntityId; tickDamage: number; endsAt: number; nextTickAt: number };
type FloorItemRegistryEntry = {
    mapId: number;
    pos: Position;
};
type CharacterSnapshotPersistOptions = {
    connected?: boolean;
};
type ActivityCharacter = {
    id: EntityId;
    _id?: string;
    idAccount?: string | null;
    pvpChar?: boolean;
    nameCharacter: string;
};
type GameCharacter = RuntimeCharacter & {
    id: EntityId;
    _id?: string;
    nameCharacter: string;
    map: number;
    pos: Position;
    banned?: Date | number | null;
    hp: number;
    maxHp: number;
    mana: number;
    maxMana: number;
    gold: number;
    level: number;
    exp: number;
    expNextLevel: number;
    idClase: number;
    idRaza: number;
    idGenero: number;
    minHit: number;
    maxHit: number;
    attrFuerza: number;
    attrAgilidad: number;
    attrInteligencia: number;
    attrConstitucion: number;
    bkAttrFuerza: number;
    bkAttrAgilidad: number;
    privileges: number;
    dead: NumericFlag;
    criminal: NumericFlag;
    faction: CharacterFaction;
    factionScoreArmada: number;
    factionScoreCaos: number;
    factionRankArmada: number;
    factionRankCaos: number;
    factionRewardsArmada: number;
    factionRewardsCaos: number;
    factionTreachery?: number;
    skills?: number[];
    skillPts?: number;
    segCritico?: boolean;
    meditar: boolean;
    meditarFx?: number;
    navegando: NumericFlag;
    seguroActivado: boolean;
    seguroClanActivado: boolean;
    pvpChar?: boolean;
    connected?: boolean;
    posX?: number;
    posY?: number;
    color?: string;
    clan?: string;
    clanId?: string | null;
    clanName?: string | null;
    cooldownParalizado?: number;
    cooldownFuerza: number;
    cooldownAgilidad: number;
    envenenado?: number;
    cooldownVeneno?: number;
    bleed?: BleedState | null;
    elemental?: import("./elementalEffects").ElementalState | null;
    ceguera?: NumericFlag;
    cooldownCeguera?: number;
    estupidez?: NumericFlag;
    cooldownEstupidez?: number;
    sta?: number;
    maxSta?: number;
    hambre?: number;
    maxHambre?: number;
    sed?: number;
    maxSed?: number;
    lastHungerDrainAt?: number;
    lastStaRegenAt?: number;
    lastStaminaSpentAt?: number;
    coldExposure?: 0 | 1 | 2;
    lastFreezingDamageAt?: number;
    protec?: number;
    cooldownProtec?: number;
    morphBody?: number;
    cooldownMorph?: number;
    nextDialogAt: number;
    nextMeleeAt: number;
    nextRangeAt: number;
    nextSpellAt: number;
    nextSpellAfterMeleeAt: number;
    nextMeleeAfterSpellAt: number;
    nextUseItemAt: number;
    nextUseItemAfterMeleeAt: number;
    paralizado?: NumericFlag;
    inmovilizado: NumericFlag;
    useObj: UseItemTracker;
    spell: SpellTracker;
    hit: HitTracker;
    walk: WalkTracker;
    inv: InventoryRecord;
    bank: InventoryRecord;
    spells: SpellRecord;
    learnedCraftingRecipes?: number[];
    items?: SerializedInventoryItem[];
    bankItems?: SerializedBankItem[];
    npcTrade?: EntityId;
    tradeMode?: "merchant" | "bank" | "market";
    tradeBankTab?: BankTab;
    tradeBankItems?: InventoryRecord;
    tradeBankGold?: number;
    tradeHasClanVault?: boolean;
    tradeClanName?: string | null;
    idHead: number;
    idBody: number;
    idWeapon: number;
    idShield: number;
    idHelmet: number;
    idLastHead: number;
    idLastBody: number;
    idLastHelmet: number;
    idLastWeapon: number;
    idLastShield: number;
    idItemWeapon: number | string;
    idItemBody: number | string;
    idItemShield: number | string;
    idItemHelmet: number | string;
    idItemArrow: number | string;
    idItemRing: number | string;
};
type GameNpc = RuntimeNpc & {
    id: EntityId;
    isNpc: true;
    nameCharacter: string;
    map: number;
    pos: Position;
    movement: number;
    hp: number;
    maxHp: number;
    minHp: number;
    def: number;
    defM?: number;
    magicResistance?: number;
    magicDef?: number;
    exp: number;
    npcType: number;
    poderEvasion: number;
    cooldownParalizado?: number;
    paralizado?: NumericFlag;
    inmovilizado?: NumericFlag;
    envenenado?: number;
    aguaValida?: boolean;
    tierraInvalida?: boolean;
    comercia?: number;
    objs?: Record<string, MerchantTradeItem> | MerchantTradeItem[];
    rute: unknown[];
    hitExpAwarded?: number;
};

// Tabla de "suerte" de Apuñalar tal cual el servidor viejo (Trabajo.bas: DoApuñalar).
// A menor "suerte", mayor probabilidad de éxito (1 en `suerte`, salvo Asesino que usa un umbral fijo).
const STABBING_SUERTE_BY_SKILL: Array<[maxSkill: number, suerte: number]> = [
    [20, 35],
    [40, 30],
    [60, 28],
    [80, 24],
    [100, 22],
    [120, 20],
    [140, 18],
    [160, 15],
    [180, 12],
    [200, 9],
];

function getStabbingSuerte(skillApu: number, isAsesino: boolean): number {
    if (isAsesino) {
        return 10;
    }

    if (skillApu >= 200) {
        return 7;
    }

    for (const [maxSkill, suerte] of STABBING_SUERTE_BY_SKILL) {
        if (skillApu <= maxSkill) {
            return suerte;
        }
    }

    return 9;
}

function rollStabbingSuccess(skillApu: number, isAsesino: boolean): boolean {
    const suerte = getStabbingSuerte(skillApu, isAsesino);
    const roll = funct.randomIntFromInterval(1, suerte);
    return isAsesino ? roll <= 4 : roll === 2;
}

// Apuñalada por la espalda a un jugador: suma poco daño en el momento pero abre un desangrado que cada
// BLEED_TICK_MS saca lo mismo que el golpe, durante BLEED_DURATION_MS (10 ticks). Curarse no lo corta: hay
// que curarse muy rápido (magias de otros jugadores o pociones seguidas) o se muere. Contra NPC sigue el
// daño doble de siempre.
const STAB_PVP_EXTRA_DAMAGE_PCT = 0.1;
const BLEED_DURATION_MS = 10000;
const BLEED_TICK_MS = 1000;

const COMBAT_HIT_FX_ID = 14;
const COMBAT_SHIELD_BLOCK_FX_ID = 88;
// El chorro de sangre de la apuñalada (frontend/public/init/fxs.json, docs/CREDITOS_GRAFICOS.md).
const COMBAT_STABBING_FX_ID = 156;
const COMBAT_MISS_FX_ID = 144;
const LEVEL_UP_FX_ID = 145;

function clampChance(value: number, min = 5, max = 95): number {
    return Math.max(min, Math.min(max, value));
}

function getCharacterSkill(user: GameCharacter | null | undefined, skillId: number): number {
    return skills.getSkill(user, skillId);
}

function trainCharacterSkill(user: GameCharacter | null | undefined, skillId: number) {
    skills.applyTraining(user, skillId);
}

function findBestBoatItemForUser(user: GameCharacter): number | undefined {
    let fallbackBoat: { idItem: number; requiredSkill: number } | undefined;
    const currentSkill = getCharacterSkill(user, skills.SKILLS.navegacion);

    for (const item of Object.values(user.inv ?? {})) {
        if (!item || Number(item.cant ?? 0) <= 0) {
            continue;
        }

        const idItem = Number(item.idItem ?? 0);
        const obj = vars.datObj[idItem] as DataObject | undefined;

        if (!obj || obj.objType !== vars.objType.barcos) {
            continue;
        }

        const requiredSkill = workProfessions.getRequiredNavegacionSkill(
            Number(obj.minSkill ?? 0),
            Number(user.idClase ?? 0),
        );

        if (currentSkill >= requiredSkill) {
            return idItem;
        }

        if (!fallbackBoat || requiredSkill < fallbackBoat.requiredSkill) {
            fallbackBoat = {
                idItem,
                requiredSkill,
            };
        }
    }

    return fallbackBoat?.idItem;
}

function getAttackTrainSkillId(user: GameCharacter): number {
    const weapon = getEquippedWeaponData(user);

    if (weapon?.proyectil) {
        return skills.SKILLS.proyectiles;
    }

    return skills.SKILLS.armas;
}

// Sistema general de golpes críticos contra NPCs (SistemaCombate.bas: UserDañoNpc).
// No es racial: depende del skill Suerte y de si el NPC es "duro" (exp >= 37000).
// Nota: el viejo también excluía a un NPC puntual (numero=664) del insta-kill; el dato
// de "número de plantilla" no existe en los NPCs runtime nuevos, así que esa exclusión
// puntual no se portó (solo queda el resguardo general de "raid").
const NPC_CRIT_TOUGH_EXP_THRESHOLD = 37000;

function rollNpcCriticalHit(
    user: GameCharacter,
    npc: GameNpc,
    isRanged: boolean,
): { multiplier: number; instaKill: boolean } {
    if (user.segCritico) {
        return { multiplier: 1, instaKill: false };
    }

    const suerte = skills.getSkill(user, skills.SKILLS.suerte);
    const isToughNpc = Number(npc.exp ?? 0) >= NPC_CRIT_TOUGH_EXP_THRESHOLD;

    let cf = 3500;
    if (isRanged) {
        cf += 2000;
    }

    let critico: number;
    if (isToughNpc) {
        critico = funct.randomIntFromInterval(1, cf + 7000) - suerte * 10;
    } else {
        critico = funct.randomIntFromInterval(1, cf) - suerte * 5;
    }

    let criti = 1;
    if (critico < 60) {
        criti = 2;
    } else if (critico < 109) {
        criti = 3;
    } else if (critico < 118) {
        criti = 4;
    } else if (!isToughNpc && critico < 120) {
        criti = 5;
    }

    if (criti === 5) {
        const canInstaKill = !(Number((npc as any).raid ?? 0) > 0);
        return { multiplier: 1, instaKill: canInstaKill };
    }

    return { multiplier: criti, instaKill: false };
}

function getInventoryItem(user: GameCharacter, slot: number | string | undefined) {
    if (!slot) {
        return null;
    }

    return user.inv[String(slot)] ?? null;
}

const raceLooks = require("./raceLooks") as typeof import("./raceLooks");
const itemKinds = require("./itemKinds") as {
    isHelmetObject: (obj: DataObject | null | undefined) => boolean;
    getEquipObjectType: (obj: DataObject | null | undefined) => number;
    isRaceSizedBodyArmor: (obj: DataObject | null | undefined, itemId?: number) => boolean;
};

function getEquippedWeaponData(user: GameCharacter): DataObject | null {
    const item = getInventoryItem(user, user.idItemWeapon);
    if (!item) {
        return null;
    }

    // Stats con la rareza de la instancia (itemRarity.ts).
    return (itemRarity.getEffectiveItemData(item.idItem, item.rarity) as DataObject | null) ?? null;
}

function isDragonSlayerSword(itemId: number): boolean {
    return itemId === DRAGON_SLAYER_SWORD_ITEM_ID;
}

function isStaffUser(user: { privileges?: number } | null | undefined): boolean {
    const privileges = Number(user?.privileges ?? 0);
    return privileges === 1 || privileges === 2;
}

function isItemBlockedByClass(user: GameCharacter, obj: DataObject | undefined, itemId: number): boolean {
    if (!obj || isDragonSlayerSword(itemId) || isStaffUser(user)) {
        return false;
    }

    return Array.isArray(obj.clasesNoPermitidas) && obj.clasesNoPermitidas.includes(user.idClase);
}

type EquipmentSpecialBonuses = {
    fuerza: number;
    agilidad: number;
    maxMana: number;
};

function getObjectSpecialBonuses(obj: DataObject | null | undefined): EquipmentSpecialBonuses {
    switch (safeNumber(obj?.objetoEspecial)) {
        case 2:
            return { fuerza: 5, agilidad: 0, maxMana: 0 };
        case 3:
            return { fuerza: 2, agilidad: 0, maxMana: 0 };
        case 4:
            return { fuerza: 3, agilidad: 0, maxMana: 0 };
        case 5:
            return { fuerza: 0, agilidad: 5, maxMana: 0 };
        case 6:
            return { fuerza: 0, agilidad: 2, maxMana: 0 };
        case 7:
            return { fuerza: 0, agilidad: 3, maxMana: 0 };
        case 8:
            return { fuerza: 0, agilidad: 0, maxMana: 100 };
        case 9:
            return { fuerza: 0, agilidad: 0, maxMana: 200 };
        case 10:
            return { fuerza: 0, agilidad: 0, maxMana: 300 };
        case 12:
            return { fuerza: 1, agilidad: 3, maxMana: 0 };
        case 13:
            return { fuerza: 2, agilidad: 2, maxMana: 0 };
        case 14:
            return { fuerza: 5, agilidad: 2, maxMana: 0 };
        case 15:
            return { fuerza: 3, agilidad: 2, maxMana: 0 };
        case 16:
            return { fuerza: 1, agilidad: 1, maxMana: 0 };
        case 17:
            return { fuerza: 0, agilidad: 2, maxMana: 200 };
        case 18:
            return { fuerza: 0, agilidad: 1, maxMana: 0 };
        case 19:
            return { fuerza: 0, agilidad: 0, maxMana: 55 };
        default:
            return { fuerza: 0, agilidad: 0, maxMana: 0 };
    }
}

function getEquippedSpecialBonuses(user: GameCharacter): EquipmentSpecialBonuses {
    const total = { fuerza: 0, agilidad: 0, maxMana: 0 };

    for (const slot of [
        user.idItemWeapon,
        user.idItemBody,
        user.idItemShield,
        user.idItemHelmet,
        user.idItemRing,
    ]) {
        const inventoryItem = getInventoryItem(user, slot);
        if (!inventoryItem) {
            continue;
        }

        const bonus = getObjectSpecialBonuses(vars.datObj[inventoryItem.idItem] as DataObject | undefined);
        total.fuerza += bonus.fuerza;
        total.agilidad += bonus.agilidad;
        total.maxMana += bonus.maxMana;
    }

    return total;
}

function getEffectiveFuerza(user: GameCharacter): number {
    return safeNumber(user.attrFuerza) + getEquippedSpecialBonuses(user).fuerza;
}

function getEffectiveAgilidad(user: GameCharacter): number {
    return safeNumber(user.attrAgilidad) + getEquippedSpecialBonuses(user).agilidad;
}

// PvP: fuerza y agilidad efectivas (buff + equipo) con el tope clásico de AO. Contra NPC no hay tope.
// Ver docs/balance/BALANCE_PVP.md, sección 7.1.
const PVP_ATTRIBUTE_CAP = 40;

function getCombatFuerza(user: GameCharacter, pvp: boolean): number {
    const value = getEffectiveFuerza(user);
    return pvp ? Math.min(PVP_ATTRIBUTE_CAP, value) : value;
}

function getCombatAgilidad(user: GameCharacter, pvp: boolean): number {
    const value = getEffectiveAgilidad(user);
    return pvp ? Math.min(PVP_ATTRIBUTE_CAP, value) : value;
}

// Daño de más del bot de entrenamiento de la arena desde el nivel 11 (arenaTraining.ts), solo contra jugadores.
function getArenaBotDamagePct(user: GameCharacter): number {
    const value = Number((user as { arenaBotDanoPct?: number }).arenaBotDanoPct ?? 0);
    return Number.isFinite(value) && value > 0 ? value : 0;
}

// Factor de daño solo contra jugadores (tablas modDmgPvp* del balance). Sección 7.2.
function getPvpDamageFactor(table: unknown, classId: number): number {
    const value = Number((table as Record<number, number> | undefined)?.[classId] ?? 1);
    return Number.isFinite(value) && value > 0 ? value : 1;
}

function getEquippedItemIds(user: GameCharacter): number[] {
    return [user.idItemWeapon, user.idItemBody, user.idItemShield, user.idItemHelmet, user.idItemRing]
        .map((slot) => Number(getInventoryItem(user, slot)?.idItem ?? 0))
        .filter((idItem) => idItem > 0);
}

function getEquippedSetBonus(user: GameCharacter) {
    return tierSets.getEquippedSetBonus(getEquippedItemIds(user));
}

// Set con resistencia a la parálisis (Silvano completo): la parálisis o la inmovilización puede fallar.
function resistsParalysisBySet(user: GameCharacter | undefined): boolean {
    const pct = user ? Number(getEquippedSetBonus(user).paralysisResistPct ?? 0) : 0;
    return pct > 0 && Math.random() * 100 < pct;
}

// Vida y maná máximos con el equipo: bono de vida del set de tier y maná de objetoEspecial (8/9/10/17/19)
// más el % de maná del set. El bono se guarda aparte (equipHpBonus / equipManaBonus) y nunca se persiste.
// Si alguien reasignó maxHp o maxMana desde afuera (login, nivel, recarga de balance), ese valor es
// la nueva base; si no, la base es el valor efectivo menos el bono anterior.
function refreshEquipmentVitals(user: GameCharacter, notify = true): boolean {
    if (!user || user.botLoad || user.adminSummonedBot) {
        return false;
    }

    const currentMaxHp = safeNumber(user.maxHp);
    const currentMaxMana = safeNumber(user.maxMana);
    const previousHpBonus = currentMaxHp === safeNumber(user.equipVitalsMaxHp) ? safeNumber(user.equipHpBonus) : 0;
    const previousManaBonus = currentMaxMana === safeNumber(user.equipVitalsMaxMana) ? safeNumber(user.equipManaBonus) : 0;
    const baseMaxHp = Math.max(1, currentMaxHp - previousHpBonus);
    const baseMaxMana = Math.max(0, currentMaxMana - previousManaBonus);
    const set = getEquippedSetBonus(user);
    const hpBonus = Math.round((baseMaxHp * set.hpPct) / 100);
    // Las clases sin magia no tienen maná aunque lleven un ítem con +maná.
    const manaBonus = baseMaxMana > 0
        ? getEquippedSpecialBonuses(user).maxMana + Math.round((baseMaxMana * set.manaPct) / 100)
        : 0;
    const nextMaxHp = baseMaxHp + hpBonus;
    const nextMaxMana = baseMaxMana + manaBonus;

    user.equipHpBonus = hpBonus;
    user.equipManaBonus = manaBonus;
    user.equipVitalsMaxHp = nextMaxHp;
    user.equipVitalsMaxMana = nextMaxMana;

    if (nextMaxHp === currentMaxHp && nextMaxMana === currentMaxMana) {
        return false;
    }

    user.maxHp = nextMaxHp;
    user.maxMana = nextMaxMana;
    user.hp = Math.min(safeNumber(user.hp), nextMaxHp);
    user.mana = Math.min(safeNumber(user.mana), nextMaxMana);

    if (notify) {
        withUserClient(user.id, (client) => sendSelfVitals(user as unknown as Record<string, unknown>, client));
    }

    return true;
}

function getBaseMaxHp(user: GameCharacter): number {
    const bonus = safeNumber(user.maxHp) === safeNumber(user.equipVitalsMaxHp) ? safeNumber(user.equipHpBonus) : 0;
    return Math.max(1, safeNumber(user.maxHp) - bonus);
}

function getBaseMaxMana(user: GameCharacter): number {
    const bonus = safeNumber(user.maxMana) === safeNumber(user.equipVitalsMaxMana) ? safeNumber(user.equipManaBonus) : 0;
    return Math.max(0, safeNumber(user.maxMana) - bonus);
}

function isClass(user: GameCharacter, classId: number): boolean {
    return Number(user.idClase) === classId;
}

function hasEquippedWeaponItem(user: GameCharacter, itemId: number): boolean {
    const equippedWeapon = getInventoryItem(user, user.idItemWeapon);
    return Number(equippedWeapon?.idItem ?? 0) === itemId;
}

function syncUnequippedItemVisuals(user: GameCharacter, normalizedPos: string): void {
    let removedBody = false;
    let removedWeapon = false;
    let removedArrow = false;
    let removedShield = false;
    let removedHelmet = false;
    let removedRing = false;

    if (String(user.idItemBody) === normalizedPos) {
        const bodyNaked = game.bodyNaked(user.id);

        if (user.navegando || user.mounted) {
            user.idLastBody = bodyNaked;
        } else {
            user.idBody = bodyNaked;
        }

        user.idItemBody = 0;
        removedBody = true;
    }

    if (String(user.idItemWeapon) === normalizedPos) {
        if (user.navegando) {
            user.idLastWeapon = 0;
        } else {
            user.idWeapon = 0;
        }

        user.idItemWeapon = 0;
        removedWeapon = true;
    }

    if (String(user.idItemArrow) === normalizedPos) {
        user.idItemArrow = 0;
        removedArrow = true;
    }

    if (String(user.idItemShield) === normalizedPos) {
        if (user.navegando) {
            user.idLastShield = 0;
        } else {
            user.idShield = 0;
        }

        user.idItemShield = 0;
        removedShield = true;
    }

    if (String(user.idItemHelmet) === normalizedPos) {
        if (user.navegando) {
            user.idLastHelmet = 0;
        } else {
            user.idHelmet = 0;
        }

        user.idItemHelmet = 0;
        removedHelmet = true;
    }

    if (String(user.idItemRing) === normalizedPos) {
        user.idItemRing = 0;
        removedRing = true;
    }

    if (!removedBody && !removedWeapon && !removedArrow && !removedShield && !removedHelmet && !removedRing) {
        return;
    }

    game.loopAreaPos(user.map, user.pos, function (target: GameCharacter) {
        withUserClient(target.id, (targetClient) => {
            if (!canReceiveCharacterEvent(target.id, user.id)) {
                return;
            }

            if (removedBody && !user.navegando && !user.mounted) {
                handleProtocol.changeRopa(user.id, user.idBody, 0, targetClient);
            }

            if (removedWeapon) {
                handleProtocol.changeWeapon(user.id, user.idWeapon, 0, targetClient);
            }

            if (removedArrow) {
                handleProtocol.changeArrow(user.id, 0, targetClient);
            }

            if (removedShield) {
                handleProtocol.changeShield(user.id, user.idShield, 0, targetClient);
            }

            if (removedHelmet) {
                handleProtocol.changeHelmet(user.id, user.idHelmet, 0, targetClient);
            }
        });
    });
}

function rebuildEquippedInventoryState(user: GameCharacter): void {
    user.idItemBody = 0;
    user.idItemWeapon = 0;
    user.idItemShield = 0;
    user.idItemHelmet = 0;
    user.idItemArrow = 0;
    user.idItemRing = 0;
    const nakedBody = game.bodyNaked(user.id);
    // Montado se sigue viendo la montura (con casco, arma y escudo encima): la ropa va a idLastBody.
    const bodyHidden = Boolean(user.navegando || user.mounted);
    if (user.navegando) {
        user.idLastBody = nakedBody;
        user.idLastWeapon = 0;
        user.idLastShield = 0;
        user.idLastHelmet = 0;
    } else {
        if (bodyHidden) {
            user.idLastBody = nakedBody;
        } else {
            user.idBody = nakedBody;
        }
        user.idWeapon = 0;
        user.idShield = 0;
        user.idHelmet = 0;
    }

    for (const [idPos, item] of Object.entries(user.inv)) {
        if (!item.equipped) {
            continue;
        }

        const obj = vars.datObj[item.idItem];

        if (!obj) {
            continue;
        }

        const equipType = itemKinds.getEquipObjectType(obj);

        if (equipType == vars.objType.armaduras) {
            if (bodyHidden) {
                user.idLastBody = raceLooks.clothedBody(user, obj);
            } else {
                user.idBody = raceLooks.clothedBody(user, obj);
            }
            user.idItemBody = idPos;
        } else if (equipType == vars.objType.armas) {
            if (user.navegando) {
                user.idLastWeapon = obj.anim;
            } else {
                user.idWeapon = obj.anim;
            }
            user.idItemWeapon = idPos;
        } else if (equipType == vars.objType.anillos) {
            user.idItemRing = idPos;
        } else if (equipType == vars.objType.escudos) {
            if (user.navegando) {
                user.idLastShield = obj.anim;
            } else {
                user.idShield = obj.anim;
            }
            user.idItemShield = idPos;
        } else if (equipType == vars.objType.cascos) {
            if (user.navegando) {
                user.idLastHelmet = obj.anim;
            } else {
                user.idHelmet = obj.anim;
            }
            user.idItemHelmet = idPos;
        } else if (equipType == vars.objType.flechas) {
            user.idItemArrow = idPos;
        }
    }
}

// InvUsuario.bas: CheckRazaUsaRopa (usada para restaurar el auto-equipo al conectarse)
// SÍ bloquea en los dos sentidos, pero solo para Enano/Gnomo/Goblin: es una cuestión de
// sprite/cuerpo (esas razas no pueden ponerse ropa "normal" ni al revés). Las otras
// restricciones raciales (razaElfa/razaVampiro/razaHumana/razaOrca) son "de lore", no de
// sprite, y en el viejo solo bloquean en un sentido (UseInvItem/EquiparObjeto).
function isArmorRaceRestricted(user: GameCharacter, obj: DataObject, itemId?: number): boolean {
    if (!itemKinds.isRaceSizedBodyArmor(obj, itemId)) {
        return false;
    }

    const isDwarfRace =
        user.idRaza === vars.razas.gnomo || user.idRaza === vars.razas.enano || user.idRaza === vars.razas.goblin;
    const isElfRace = user.idRaza === vars.razas.elfo || user.idRaza === vars.razas.elfoDrow;

    if (obj.razaEnana && !isDwarfRace) {
        return true;
    }

    if (!obj.razaEnana && isDwarfRace) {
        return true;
    }

    if (obj.razaElfa && !isElfRace) {
        return true;
    }

    if (obj.razaVampiro && user.idRaza !== vars.razas.vampiro) {
        return true;
    }

    if (obj.razaHumana && user.idRaza !== vars.razas.humano) {
        return true;
    }

    if (obj.razaOrca && user.idRaza !== vars.razas.orco) {
        return true;
    }

    return false;
}

function canAutoEquipInventoryItem(user: GameCharacter, obj: DataObject | undefined, itemId: number): boolean {
    if (!obj) {
        return false;
    }

    if (isItemBlockedByClass(user, obj, itemId)) {
        return false;
    }

    if (isArmorRaceRestricted(user, obj, itemId)) {
        return false;
    }

    return true;
}

function restoreAutoEquippedInventoryState(user: GameCharacter): void {
    const normalized = normalizeEquipmentStorage(user.inv, (item) => {
        const obj = vars.datObj[item.idItem] as DataObject | undefined;
        if (!canAutoEquipInventoryItem(user, obj, item.idItem)) {
            return null;
        }

        return getEquipmentStorageSlotForObjectType(
            itemKinds.getEquipObjectType(obj),
            vars.objType,
        );
    });
    user.inv = normalized.inventory;

    rebuildEquippedInventoryState(user);
}

function enforceAdminSummonedBotMaxBuffs(user: GameCharacter, now: number): void {
    const maxStrength = Math.max(0, Number(user.bkAttrFuerza ?? 0) * 2);
    const maxAgility = Math.max(0, Number(user.bkAttrAgilidad ?? 0) * 2);

    user.attrFuerza = maxStrength;
    user.attrAgilidad = maxAgility;
    user.cooldownFuerza = now;
    user.cooldownAgilidad = now;
}

function getEquippedRingData(user: GameCharacter): DataObject | null {
    const item = getInventoryItem(user, user.idItemRing);
    if (!item) {
        return null;
    }

    // Stats con la rareza de la instancia (itemRarity.ts).
    return (itemRarity.getEffectiveItemData(item.idItem, item.rarity) as DataObject | null) ?? null;
}

function getEquippedHelmetData(user: GameCharacter): DataObject | null {
    const item = getInventoryItem(user, user.idItemHelmet);
    if (!item) {
        return null;
    }

    // Stats con la rareza de la instancia (itemRarity.ts).
    return (itemRarity.getEffectiveItemData(item.idItem, item.rarity) as DataObject | null) ?? null;
}

function getEquippedBodyData(user: GameCharacter): DataObject | null {
    const item = getInventoryItem(user, user.idItemBody);
    if (!item) {
        return null;
    }

    // Stats con la rareza de la instancia (itemRarity.ts).
    return (itemRarity.getEffectiveItemData(item.idItem, item.rarity) as DataObject | null) ?? null;
}

function getEquippedShieldData(user: GameCharacter): DataObject | null {
    const item = getInventoryItem(user, user.idItemShield);
    if (!item) {
        return null;
    }

    // Stats con la rareza de la instancia (itemRarity.ts).
    return (itemRarity.getEffectiveItemData(item.idItem, item.rarity) as DataObject | null) ?? null;
}

function getTargetMagicResistanceBonus(target: GameCharacter): number {
    const helmet = getEquippedHelmetData(target);
    const body = getEquippedBodyData(target);
    const shield = getEquippedShieldData(target);
    const ring = getEquippedRingData(target);

    let total = 0;

    for (const item of [helmet, body, shield, ring]) {
        total += Number(item?.resistenciaMagica ?? 0);
    }

    return total;
}

function getTargetMagicDefenseRoll(target: GameCharacter): number {
    const helmet = getEquippedHelmetData(target);
    const body = getEquippedBodyData(target);
    const shield = getEquippedShieldData(target);
    const ring = getEquippedRingData(target);
    let total = 0;

    for (const item of [helmet, body, shield, ring]) {
        if (!item) {
            continue;
        }

        total += rollInclusiveRange(item.minDefMag, item.maxDefMag);
    }

    return total;
}

function getClassMagicResistanceBonus(classId: number): number {
    const modifier = Number(vars.modResistenciaMagica?.[classId] ?? 0);
    return Number.isFinite(modifier) ? modifier : 0;
}

function hasMagicResistanceRing(target: GameCharacter): boolean {
    return safeNumber(getEquippedRingData(target)?.subtipo) === 4;
}

function getMagicDamageModifier(classId: number): number {
    const modifier = Number(vars.modDmgMagia?.[classId] ?? 1);
    return Number.isFinite(modifier) ? modifier : 1;
}

function applyMagicBonuses(baseDamage: number, caster: GameCharacter) {
    const weapon = getEquippedWeaponData(caster);
    const helmet = getEquippedHelmetData(caster);
    const body = getEquippedBodyData(caster);
    const ring = getEquippedRingData(caster);
    // El escudo también suma: los sets de mago y druida traen escudo con daño mágico.
    const shield = getEquippedShieldData(caster);
    const equipment = getMagicEquipmentTotals([weapon, helmet, body, ring, shield]);
    const damage = calculateMagicDamage(baseDamage, caster.level, getMagicDamageModifier(caster.idClase), equipment);

    return { damage, magicPenetration: equipment.penetration };
}

function applyMagicResistanceToNpc(
    damage: number,
    caster: GameCharacter,
    npc: GameNpc,
    magicPenetration: number,
): number {
    let nextDamage = damage;
    const casterMagicSkill = getCharacterSkill(caster, skills.SKILLS.magia);
    const npcMagicResistance = Number(npc.magicResistance ?? 0);
    const npcMagicDef = Number(npc.magicDef ?? npc.defM ?? 0);

    if (npcMagicResistance > 0) {
        const diffSkill = npcMagicResistance - casterMagicSkill;
        const percentReduction = clampMagicResistance(
            npcMagicDef + (diffSkill > 0 ? diffSkill * 2 : 0) - magicPenetration,
        );
        nextDamage -= Math.floor((nextDamage * percentReduction) / 100);
    }

    nextDamage -= Number(npc.defM ?? 0);
    return nextDamage;
}

function applyMagicResistanceToUser(
    damage: number,
    caster: GameCharacter,
    target: GameCharacter,
    magicPenetration: number,
): number {
    let nextDamage = damage;
    const casterMagicSkill = getCharacterSkill(caster, skills.SKILLS.magia);
    const targetMagicResistance = getCharacterSkill(target, skills.SKILLS.defMagia);
    const targetItemMagicResistance = getTargetMagicResistanceBonus(target);
    const targetClassMagicResistance = getClassMagicResistanceBonus(target.idClase);
    const diffSkill = targetMagicResistance - casterMagicSkill;
    const percentReduction = clampMagicResistance(
        targetItemMagicResistance +
            targetClassMagicResistance +
            getRacialMagicResistPercent(target) +
            (diffSkill > 0 ? diffSkill * 2 : 0) -
            magicPenetration,
    );

    nextDamage -= Math.floor((nextDamage * percentReduction) / 100);
    if (hasMagicResistanceRing(target)) {
        nextDamage -= Math.round(nextDamage / 30);
    }
    nextDamage -= getTargetMagicDefenseRoll(target);
    return nextDamage;
}

function getRandomBodyPart(): number {
    const roll = funct.randomIntFromInterval(1, 8);
    if (roll > vars.partesCuerpo.torso) {
        return funct.randomIntFromInterval(vars.partesCuerpo.piernaIzquierda, vars.partesCuerpo.torso);
    }

    return roll;
}

function refreshAgilityBuff(user: GameCharacter, minBoost: number, maxBoost: number, client: RuntimeClient) {
    const maxAttr = user.bkAttrAgilidad * 2;

    if (user.attrAgilidad < maxAttr) {
        user.attrAgilidad += funct.randomIntFromInterval(minBoost, maxBoost);

        if (user.attrAgilidad > maxAttr) {
            user.attrAgilidad = maxAttr;
        }
    }

    refreshFuerzaAgilidadBuffTimers(user, client, "agilidad");
}

function refreshStrengthBuff(user: GameCharacter, minBoost: number, maxBoost: number, client: RuntimeClient) {
    const maxAttr = user.bkAttrFuerza * 2;

    if (user.attrFuerza < maxAttr) {
        user.attrFuerza += funct.randomIntFromInterval(minBoost, maxBoost);

        if (user.attrFuerza > maxAttr) {
            user.attrFuerza = maxAttr;
        }
    }

    refreshFuerzaAgilidadBuffTimers(user, client, "fuerza");
}

function refreshFuerzaAgilidadBuffTimers(
    user: GameCharacter,
    client: RuntimeClient,
    refreshedStat: "agilidad" | "fuerza",
) {
    const now = Date.now();
    const buffSeconds = Math.ceil(vars.timing.statusDurations.fuerzaAgilidadBuffMs / 1000);
    const agilityActive =
        refreshedStat === "agilidad" || (user.cooldownAgilidad > 0 && user.attrAgilidad > user.bkAttrAgilidad);
    const strengthActive =
        refreshedStat === "fuerza" || (user.cooldownFuerza > 0 && user.attrFuerza > user.bkAttrFuerza);

    if (agilityActive) {
        user.cooldownAgilidad = now;
        handleProtocol.updateAgilidad(user.attrAgilidad, buffSeconds, client);
    }

    if (strengthActive) {
        user.cooldownFuerza = now;
        handleProtocol.updateFuerza(user.attrFuerza, buffSeconds, client);
    }
}

function resetFuerzaAgilidadBuffs(user: GameCharacter, client?: RuntimeClient) {
    user.attrFuerza = user.bkAttrFuerza;
    user.attrAgilidad = user.bkAttrAgilidad;
    user.cooldownFuerza = 0;
    user.cooldownAgilidad = 0;

    if (client) {
        handleProtocol.updateFuerza(user.attrFuerza, 0, client);
        handleProtocol.updateAgilidad(user.attrAgilidad, 0, client);
    }
}

function isArenaCombat(user: GameCharacter | undefined, userAttacked: GameCharacter | undefined): boolean {
    return Boolean(
        require("./tournamentAuto").isTournamentCombat(user?.id, userAttacked?.id) ||
        (user?.arenaFfa && userAttacked?.arenaFfa && user.map === userAttacked.map) ||
        getHuntersGame().isHuntersCombat(user?.id, userAttacked?.id) ||
        (user?.rankedMatchId &&
            userAttacked?.rankedMatchId &&
            user.rankedMatchId === userAttacked.rankedMatchId &&
            user.rankedTeam &&
            userAttacked.rankedTeam &&
            user.rankedTeam !== userAttacked.rankedTeam) ||
        (user?.challengeMatchId &&
            userAttacked?.challengeMatchId &&
            user.challengeMatchId === userAttacked.challengeMatchId &&
            user.challengeTeam &&
            userAttacked.challengeTeam &&
            user.challengeTeam !== userAttacked.challengeTeam),
    );
}

function getChallengeManager() {
    return require("./challengeManager") as {
        getCombatRelation: (
            left: GameCharacter | undefined,
            right: GameCharacter | undefined,
        ) => "ally" | "enemy" | null;
        isCharacterInActiveMatch: (user: GameCharacter | undefined) => boolean;
    };
}

function getFactionWars() {
    return require("./factionWars") as typeof import("./factionWars");
}

function getHuntersGame() {
    return require("./huntersGame") as typeof import("./huntersGame");
}

function isUnsafeArenaTile(character: Pick<GameCharacter, "map" | "pos">): boolean {
    return safeZone.isUnsafeArenaPosition(character.map, character.pos);
}

function canCitizenSupportCriminal(user: GameCharacter, userAttacked: GameCharacter): boolean {
    return isUnsafeArenaTile(user) && isUnsafeArenaTile(userAttacked);
}

function isCitizenAlignedCharacter(character: Pick<GameCharacter, "criminal" | "faction">): boolean {
    const faction = normalizeFaction(character.faction);

    return faction === "armada" || (!character.criminal && faction === "none");
}

function isCitizenClanMember(
    character: Pick<GameCharacter, "clanId" | "clanAlignment" | "criminal" | "faction">,
): boolean {
    return Boolean(character.clanId && character.clanAlignment === "citizen" && isCitizenAlignedCharacter(character));
}

function isJailTile(character: Pick<GameCharacter, "map" | "pos">): boolean {
    return vars.mapa[character.map]?.[character.pos.y]?.[character.pos.x]?.trigger === 4;
}

function isBlockedBySafeZone(user: GameCharacter, userAttacked: GameCharacter): boolean {
    return !isUnsafeArenaTile(user) || !isUnsafeArenaTile(userAttacked);
}

function applyOpenWorldAttackRules(user: GameCharacter, userAttacked: GameCharacter, arenaCombat: boolean): boolean {
    const huntersDeniedReason = getHuntersGame().getAttackDeniedReason(user, userAttacked);
    if (huntersDeniedReason) {
        withUserClient(user.id, (userClient) => {
            handleProtocol.console(huntersDeniedReason, "white", 1, 0, userClient);
        });
        return false;
    }

    if (arenaCombat) {
        return true;
    }

    const factionWars = getFactionWars();
    const warDeniedReason = factionWars.getAttackDeniedReason(user, userAttacked);

    if (warDeniedReason) {
        withUserClient(user.id, (userClient) => {
            handleProtocol.console(warDeniedReason, "white", 1, 0, userClient);
        });
        return false;
    }

    if (factionWars.isWarCombat(user.id, userAttacked.id)) {
        return true;
    }

    if (arenaCombat || !isBlockedBySafeZone(user, userAttacked)) {
        return true;
    }

    if (isCitizenClanMember(user) && isCitizenAlignedCharacter(userAttacked)) {
        withUserClient(user.id, (userClient) => {
            handleProtocol.console(
                "No puedes atacar ciudadanos perteneciendo a un clan de ciudadanos.",
                "white",
                1,
                0,
                userClient,
            );
        });

        return false;
    }

    if (user.criminal || userAttacked.criminal) {
        return true;
    }

    if (user.seguroActivado) {
        withUserClient(user.id, (userClient) => {
            handleProtocol.console(
                "Debes desactivar el seguro para poder atacar a ciudadanos (K). ¡Te convertiras en un criminal!",
                "white",
                1,
                0,
                userClient,
            );
        });

        return false;
    }

    if (
        normalizeFaction(user.faction) === "armada" &&
        normalizeFaction(userAttacked.faction) === "none" &&
        !userAttacked.criminal
    ) {
        game.clearCharacterFaction(user.id);
        withUserClient(user.id, (userClient) => {
            handleProtocol.console(
                "Perdiste tu enlistamiento en la Armada por atacar a un ciudadano.",
                "white",
                1,
                0,
                userClient,
            );
        });
    }

    game.hacerCriminal(user.id);
    return true;
}

function resolveAreaTarget(map: number, x: number, y: number) {
    const tile = vars.mapData[map]?.[y]?.[x];
    const targetId = tile?.id;

    if (!targetId) {
        return;
    }

    const npc = vars.npcs[targetId] as GameNpc | undefined;

    if (npc) {
        return {
            id: targetId,
            target: npc,
            isNpc: true,
        };
    }

    const character = getCharacterById(targetId);

    if (character) {
        return {
            id: targetId,
            target: character,
            isNpc: false,
        };
    }

    tile.id = 0;

    return;
}

function isInvisibleAdmin(user: GameCharacter | undefined) {
    return Boolean(user?.privileges === 1 && user.invisibleAdmin);
}

function isSpellInvisible(user: GameCharacter | undefined) {
    return Boolean(user?.invisibleSpell);
}

function isVisibleToPartyViewer(viewerId: EntityId, character: GameCharacter | undefined) {
    const viewer = getCharacterById(viewerId);

    return Boolean(viewer && character && viewer.partyId && character.partyId && viewer.partyId === character.partyId);
}

function isVisibleToClanViewer(viewerId: EntityId, character: GameCharacter | undefined) {
    const viewer = getCharacterById(viewerId);

    return Boolean(
        viewer && character && viewer.clanId && character.clanId && String(viewer.clanId) === String(character.clanId),
    );
}

function isDeadWorldActive(user: Pick<GameCharacter, "deadWorldActive"> | undefined) {
    return Boolean(user?.deadWorldActive);
}

function isSameClan(leftId: EntityId, rightId: EntityId): boolean {
    if (isSameEntityId(leftId, rightId)) {
        return false;
    }

    const left = getCharacterById(leftId);
    const right = getCharacterById(rightId);

    return Boolean(left?.clanId && right?.clanId && String(left.clanId) === String(right.clanId));
}

function isAlliedClan(leftId: EntityId, rightId: EntityId): boolean {
    if (isSameClan(leftId, rightId)) {
        return false;
    }

    const left = getCharacterById(leftId);
    const right = getCharacterById(rightId);
    const leftClanName = String(left?.clanName ?? "")
        .replace(/[<>]/g, "")
        .trim()
        .toLowerCase();
    const rightClanName = String(right?.clanName ?? "")
        .replace(/[<>]/g, "")
        .trim()
        .toLowerCase();

    if (!left?.clanId || !right?.clanId || !leftClanName || !rightClanName) {
        return false;
    }

    const clanMeta = require("./clanMeta") as {
        isAlliedWith: (clanId: string | null | undefined, clanName: string) => boolean;
    };

    return (
        clanMeta.isAlliedWith(left.clanId, rightClanName) ||
        clanMeta.isAlliedWith(right.clanId, leftClanName)
    );
}

function getFriendlyFireBlockReason(
    attackerId: EntityId,
    victimId: EntityId,
    challengeRelation?: string | null,
): string | null {
    if (isSameEntityId(attackerId, victimId)) {
        return null;
    }

    const attacker = getCharacterById(attackerId);
    const victim = getCharacterById(victimId);
    const tournamentRelation = require("./tournamentAuto").getCombatRelation(attackerId, victimId);
    if (tournamentRelation === "enemy") return null;
    if (tournamentRelation === "waiting") return "Sólo puedes atacar al rival de tu duelo. Espera tu turno.";
    if (getHuntersGame().isHuntersCombat(attackerId, victimId)) return null;
    if (
        attacker?.rankedMatchId &&
        victim?.rankedMatchId &&
        attacker.rankedMatchId === victim.rankedMatchId
    ) {
        return attacker.rankedTeam && victim.rankedTeam && attacker.rankedTeam !== victim.rankedTeam
            ? null
            : "No puedes atacar a tu compañero de equipo.";
    }

    if (isSameParty(attackerId, victimId)) {
        return "No puedes atacar a un miembro de tu party.";
    }

    if (isSameClan(attackerId, victimId)) {
        return "No puedes atacar a un miembro de tu clan.";
    }

    if (challengeRelation === "enemy") {
        return null;
    }

    if (isAlliedClan(attackerId, victimId)) {
        return "No puedes atacar a gente de clanes aliados.";
    }

    return null;
}

function canRenderCharacter(viewerId: EntityId, character: GameCharacter | undefined) {
    if (!character) {
        return false;
    }

    const viewer = getCharacterById(viewerId);

    if (
        character.id === viewerId ||
        isVisibleToPartyViewer(viewerId, character) ||
        isVisibleToClanViewer(viewerId, character)
    ) {
        return true;
    }

    if (isDeadWorldActive(viewer)) {
        return Boolean(character.dead);
    }

    return !isInvisibleAdmin(character);
}

function canReceiveCharacterEvent(viewerId: EntityId, subjectId: EntityId | null | undefined) {
    const subject = getCharacterById(subjectId);

    if (!subject) {
        return true;
    }

    return canRenderCharacter(viewerId, subject);
}

function emitCharacterFxToUserArea(entityId: EntityId, fxId: number) {
    loopAreaByUserId(entityId, function (target: AreaTarget) {
        if (target.isNpc) {
            return;
        }

        const targetClient = getClientById(target.id);
        if (!targetClient) {
            return;
        }

        if (!canReceiveCharacterEvent(target.id, entityId)) {
            return;
        }

        handleProtocol.animFX(entityId, fxId, targetClient);
    });
}

function emitCharacterSoundToUserArea(entityId: EntityId, soundId: number) {
    if (!soundId) {
        return;
    }

    loopAreaByUserId(entityId, function (target: AreaTarget) {
        if (target.isNpc) {
            return;
        }

        const targetClient = getClientById(target.id);
        if (!targetClient) {
            return;
        }

        if (!canReceiveCharacterEvent(target.id, entityId)) {
            return;
        }

        handleProtocol.playSound(entityId, soundId, targetClient);
    });
}

const CHARACTER_SWING_SHIELD = 2;

function emitCharacterSwingToUserArea(entityId: EntityId, flags: number) {
    if (!flags) {
        return;
    }

    loopAreaByUserId(entityId, function (target: AreaTarget) {
        if (target.isNpc) {
            return;
        }

        const targetClient = getClientById(target.id);
        if (!targetClient) {
            return;
        }

        if (!canReceiveCharacterEvent(target.id, entityId)) {
            return;
        }

        handleProtocol.characterSwing(entityId, flags, targetClient);
    });
}

function emitNpcFxToArea(npc: GameNpc, fxId: number) {
    game.loopAreaPos(npc.map, npc.pos, function (target: GameCharacter) {
        withUserClient(target.id, (targetClient) => {
            if (!canReceiveCharacterEvent(target.id, npc.id)) {
                return;
            }

            handleProtocol.animFX(npc.id, fxId, targetClient);
        });
    });
}

function canNpcDetectCharacter(user: GameCharacter | undefined) {
    return Boolean(
        user && !isInvisibleAdmin(user) && !isSpellInvisible(user) && (!user.dead || isDeadWorldActive(user)),
    );
}

function clearDeadWorldTransition(user: GameCharacter | undefined) {
    if (!user?.deadWorldTimeoutId) {
        return;
    }

    clearTimeout(user.deadWorldTimeoutId);
    user.deadWorldTimeoutId = null;
}

function syncVisibleCharactersForViewer(idUser: EntityId) {
    const user = getCharacterById(idUser);
    const ws = getClientById(idUser);

    if (!user || !ws) {
        return;
    }

    handleProtocol.sendMyCharacter(user);
    socket.send(ws);
    require("./mounts").sendMountState(String(idUser));

    game.loopArea(ws, function (target: AreaTarget) {
        if (target.isNpc || target.id === idUser) {
            return;
        }

        const areaCharacter = target as GameCharacter;

        if (canRenderCharacter(idUser, areaCharacter)) {
            handleProtocol.sendCharacter(areaCharacter, idUser);
            socket.send(ws);
            return;
        }

        handleProtocol.deleteCharacter(target.id, ws);
    });
}

function syncCharacterVisibilityForOthers(idUser: EntityId) {
    const user = getCharacterById(idUser);
    const ws = getClientById(idUser);

    if (!user || !ws) {
        return;
    }

    game.loopArea(ws, function (target: AreaTarget) {
        if (target.isNpc || target.id === idUser) {
            return;
        }

        const targetClient = getClientById(target.id);

        if (!targetClient) {
            return;
        }

        if (canRenderCharacter(target.id, user)) {
            handleProtocol.sendCharacter(user, target.id);
            socket.send(targetClient);
        } else {
            handleProtocol.deleteCharacter(idUser, targetClient);
        }
    });
}

function setDeadWorldState(idUser: EntityId, enabled: boolean) {
    const user = getCharacterById(idUser);

    if (!user) {
        return;
    }

    clearDeadWorldTransition(user);
    user.deadWorldTransitionEndsAt = 0;

    if (Boolean(user.deadWorldActive) === enabled) {
        return;
    }

    user.deadWorldActive = enabled;
    syncVisibleCharactersForViewer(idUser);
    game.syncUserNpcVisibility(idUser);
}

function scheduleDeadWorldTransition(idUser: EntityId, delayMs = DEAD_WORLD_DELAY_MS) {
    const user = getCharacterById(idUser);

    if (!user) {
        return;
    }

    clearDeadWorldTransition(user);
    user.deadWorldActive = false;
    user.deadWorldTransitionEndsAt = Date.now() + delayMs;
    user.deadWorldTimeoutId = setTimeout(() => {
        const targetUser = getCharacterById(idUser);

        if (!targetUser?.dead) {
            return;
        }

        setDeadWorldState(idUser, true);
    }, delayMs);
}

function syncCharacterVisibility(idUser: EntityId) {
    const user = getCharacterById(idUser);
    const ws = getClientById(idUser);

    if (!user || !ws) {
        return;
    }

    syncVisibleCharactersForViewer(idUser);
    syncCharacterVisibilityForOthers(idUser);
}

function startBleeding(attacker: GameCharacter, target: GameCharacter, tickDamage: number, now = Date.now()) {
    // Una apuñalada nueva reinicia el desangrado con el daño de ese golpe.
    target.bleed = { attackerId: attacker.id, tickDamage: Math.max(1, Math.floor(tickDamage)), endsAt: now + BLEED_DURATION_MS, nextTickAt: now + BLEED_TICK_MS };
    withUserClient(target.id, (targetClient) => handleProtocol.bleedState(BLEED_DURATION_MS, targetClient));
}

function stopBleeding(target: GameCharacter, message?: string) {
    if (!target.bleed) {
        return;
    }

    target.bleed = null;
    withUserClient(target.id, (targetClient) => {
        handleProtocol.bleedState(0, targetClient);
        if (message) {
            handleProtocol.console(message, "white", 0, 0, targetClient);
        }
    });
}

// Muerte por desangrado: cuenta como si la hubiera matado el atacante (criminalidad, arenas, experiencia).
// Si el atacante ya no está, muere como por veneno.
function killByBleeding(target: GameCharacter, attackerId: EntityId) {
    const attackerClient = getCharacterById(attackerId) ? getClientById(attackerId) : null;
    if (attackerClient) {
        require("./respawn").muere(attackerClient, target.id);
        return;
    }

    game.putBodyAndHeadDead(target.id);
    void game.tirarItemsUser(target.id);
}

function processBleedTick(now: number) {
    for (const idUser in vars.personajes) {
        const target = getCharacterById(idUser);
        const bleed = target?.bleed;
        if (!target || !bleed) {
            continue;
        }

        if (target.dead || Number(target.hp ?? 0) <= 0) {
            stopBleeding(target);
            continue;
        }

        if (Number(target.zonaSegura ?? 0) === 1) {
            stopBleeding(target, "Estás en zona segura: la herida dejó de sangrar.");
            continue;
        }

        while (target.bleed && bleed.nextTickAt <= now && bleed.nextTickAt <= bleed.endsAt) {
            bleed.nextTickAt += BLEED_TICK_MS;
            target.hp = Math.max(0, Number(target.hp ?? 0) - bleed.tickDamage);
            interruptPendingLogoutOnAttack(target.id, "[Servidor] La salida se canceló porque te estás desangrando.");
            // Misma animación de sangre que un golpe y el daño arriba del personaje.
            emitCharacterFxToUserArea(target.id, COMBAT_HIT_FX_ID);
            loopAreaByUserId(target.id, (areaTarget: AreaTarget) => {
                if (areaTarget.isNpc) return;
                const areaClient = getClientById(areaTarget.id);
                if (areaClient && canReceiveCharacterEvent(areaTarget.id, target.id)) {
                    handleProtocol.dialog(target.id, `-${bleed.tickDamage}`, "", "red", 0, areaClient);
                }
            });
            withUserClient(target.id, (targetClient) => {
                handleProtocol.updateHP(target.hp, targetClient);
                handleProtocol.console(`Te desangrás: -${bleed.tickDamage}.`, "red", 1, 0, targetClient);
            });
            if (isAdminSummonedBot(target)) {
                broadcastCharacterVitalsDelta(target);
            }

            if (target.hp <= 0) {
                stopBleeding(target);
                killByBleeding(target, bleed.attackerId);
                break;
            }
        }

        if (target.bleed && bleed.nextTickAt > bleed.endsAt) {
            stopBleeding(target, "La herida dejó de sangrar.");
        }
    }
}

// ---- Chamán elemental (elementalEffects.ts tiene las reglas) ----
// Fuego chico que aparece en cada golpe de la quemadura y gráfico de la piedra del escudo de energía.
const BURN_TICK_FX_ID = 153;
// Piedra chica recortada de la roca del efecto 80 (indexada para el chamán).
const ENERGY_STONE_GRH = 38035;
const ENERGY_STONE_FLIGHT_MS = 300;
const ENERGY_STONE_SPELL = {
    name: "Piedra",
    minHp: elementalEffects.ENERGY_STONE_MIN_DAMAGE,
    maxHp: elementalEffects.ENERGY_STONE_MAX_DAMAGE,
    elemental: 1,
};

/** Estado de los efectos del chamán para el propio jugador y quienes lo ven (auras, lentitud, contadores). */
function sendElementalState(target: GameCharacter | undefined, now = Date.now()) {
    if (!target) return;
    const payload = { id: target.id, ...elementalEffects.buildPayload(target, now) };
    withUserClient(target.id, (targetClient) => handleProtocol.elementalState(payload, targetClient));
    loopAreaByUserId(target.id, (areaTarget: AreaTarget) => {
        if (areaTarget.isNpc || isSameEntityId(areaTarget.id, target.id)) return;
        const areaClient = getClientById(areaTarget.id);
        if (areaClient && canReceiveCharacterEvent(areaTarget.id, target.id)) {
            handleProtocol.elementalState(payload, areaClient);
        }
    });
}

/** Escudos propios, escudos para aliados y Evasión de viento. Devuelve el efecto o null si no se pudo. */
function castElementalBuff(
    caster: GameCharacter,
    target: GameCharacter,
    datSpell: Record<string, unknown>,
): "Elemental" | null {
    const now = Date.now();
    const tell = (message: string) =>
        withUserClient(caster.id, (casterClient) => handleProtocol.console(message, "white", 1, 0, casterClient));

    if (datSpell.escudoPropio) {
        elementalEffects.setSelfShield(target, String(datSpell.escudoPropio) as SelfShieldKind, now);
    } else if (datSpell.escudoAliado) {
        elementalEffects.setAllyShield(target, String(datSpell.escudoAliado) as AllyShieldKind, now);
    } else {
        const waitMs = elementalEffects.startWindEvasion(target, now);
        if (waitMs > 0) {
            tell(`La Evasión de viento estará lista en ${Math.ceil(waitMs / 1000)} s.`);
            return null;
        }
        // No se puede estar invisible ni oculto mientras dura.
        if (target.invisibleSpell) setSpellInvisibility(target.id, false);
    }

    sendElementalState(target, now);
    return "Elemental";
}

/**
 * Lo que un hechizo elemental deja además del daño: lentitud, silencios y quemadura.
 * Devuelve false solo si el hechizo no tenía otro efecto y el silencio no entró (ya silenciado o en el respiro).
 */
function applyElementalStatusOnHit(caster: GameCharacter, target: GameCharacter, datSpell: Record<string, unknown>) {
    const now = Date.now();
    let changed = false;
    let silenceRejected = false;

    const slowMs = Number(datSpell.ralentiza ?? 0);
    if (slowMs > 0) {
        elementalEffects.applySlow(target, slowMs, now);
        changed = true;
    }

    const magicSilenceMs = Number(datSpell.silencioMagia ?? 0);
    if (magicSilenceMs > 0) {
        elementalEffects.applyMagicSilence(target, magicSilenceMs, now);
        changed = true;
    }

    const fullSilenceMs = Number(datSpell.silencioTotal ?? 0);
    if (fullSilenceMs > 0) {
        const result = elementalEffects.applyFullSilence(
            target,
            fullSilenceMs,
            now,
            Number(datSpell.silencioRespiro ?? 0),
            datSpell.silencioTipo === "rayo" ? "rayo" : "agua",
        );
        if (result === "applied") changed = true;
        else silenceRejected = true;
    }

    const burnDamage = Number(datSpell.quema ?? 0);
    if (burnDamage > 0) {
        elementalEffects.startBurn(target, burnDamage, caster.id, now);
        changed = true;
    }

    if (changed) {
        sendElementalState(target, now);
    }

    elementalEffects.rememberTarget(caster, target.id, false, now);
    return !(silenceRejected && !changed);
}

function processBurnTick(target: GameCharacter, now: number) {
    const burn = target.elemental?.burn;
    if (!burn || burn.nextTickAt > now) return;

    if (Number(target.zonaSegura ?? 0) === 1) {
        elementalEffects.stopBurn(target);
        sendElementalState(target, now);
        withUserClient(target.id, (targetClient) =>
            handleProtocol.console("Estás en zona segura: las llamas se apagaron.", "white", 0, 0, targetClient),
        );
        return;
    }

    burn.nextTickAt = now + elementalEffects.BURN_TICK_MS;
    const damage = applyIncomingHit(target, burn.damage, "elemental", false, burn.attackerId);
    target.hp = Math.max(0, Number(target.hp ?? 0));
    interruptPendingLogoutOnAttack(target.id, "[Servidor] La salida se canceló porque te estás quemando.");
    emitCharacterFxToUserArea(target.id, BURN_TICK_FX_ID);
    loopAreaByUserId(target.id, (areaTarget: AreaTarget) => {
        if (areaTarget.isNpc) return;
        const areaClient = getClientById(areaTarget.id);
        if (areaClient && canReceiveCharacterEvent(areaTarget.id, target.id)) {
            handleProtocol.dialog(target.id, `-${damage}`, "", "#ff8a3d", 0, areaClient);
        }
    });
    withUserClient(target.id, (targetClient) => {
        handleProtocol.updateHP(target.hp, targetClient);
        handleProtocol.console(`Te estás quemando: -${damage}.`, "#ff8a3d", 1, 0, targetClient);
    });
    if (isAdminSummonedBot(target)) {
        broadcastCharacterVitalsDelta(target);
    }

    if (Number(target.hp ?? 0) <= 0) {
        elementalEffects.stopBurn(target);
        sendElementalState(target, now);
        killByBleeding(target, burn.attackerId);
    }
}

/** Escudo de energía: cada 2 s una piedra vuela del chamán a quien atacó hace poco, si está a 4 baldosas o menos. */
function processEnergyStone(shaman: GameCharacter, now: number) {
    const shield = shaman.elemental?.selfShield;
    if (!shield || shield.kind !== "energia" || shield.nextStoneAt > now) return;
    shield.nextStoneAt = now + elementalEffects.ENERGY_STONE_INTERVAL_MS;

    const remembered = elementalEffects.getStoneTarget(shaman, now);
    if (!remembered || Number(shaman.zonaSegura ?? 0) === 1) return;

    const target = remembered.isNpc ? (vars.npcs[remembered.id] as GameNpc | undefined) : getCharacterById(remembered.id);
    if (!target || target.map !== shaman.map || Number(target.hp ?? 0) <= 0 || (target as GameCharacter).dead) return;
    if (!remembered.isNpc && Number((target as GameCharacter).zonaSegura ?? 0) === 1) return;
    const distance = Math.max(Math.abs(target.pos.x - shaman.pos.x), Math.abs(target.pos.y - shaman.pos.y));
    if (distance > elementalEffects.ENERGY_STONE_RANGE_TILES) return;

    const start = { map: shaman.map, x: shaman.pos.x, y: shaman.pos.y };
    const end = { map: target.map, x: target.pos.x, y: target.pos.y };
    loopAreaByUserId(shaman.id, (areaTarget: AreaTarget) => {
        if (areaTarget.isNpc) return;
        const areaClient = getClientById(areaTarget.id);
        if (areaClient && canReceiveCharacterEvent(areaTarget.id, shaman.id)) {
            handleProtocol.createProjectile(start, end, ENERGY_STONE_GRH, areaClient);
        }
    });
    withUserClient(shaman.id, (shamanClient) => handleProtocol.createProjectile(start, end, ENERGY_STONE_GRH, shamanClient));

    // El golpe llega cuando la piedra termina de volar.
    setTimeout(() => hitWithEnergyStone(shaman.id, remembered.id, remembered.isNpc), ENERGY_STONE_FLIGHT_MS);
}

function hitWithEnergyStone(shamanId: EntityId, targetId: EntityId, isNpc: boolean) {
    const shaman = getCharacterById(shamanId);
    const shamanClient = getClientById(shamanId);
    if (!shaman || shaman.dead || !shamanClient || elementalEffects.getSelfShield(shaman) !== "energia") return;

    let damage = 0;
    if (isNpc) {
        const npc = vars.npcs[targetId] as GameNpc | undefined;
        if (!npc || Number(npc.hp ?? 0) <= 0 || npc.map !== shaman.map) return;
        markNpcAggressor(targetId, shamanId);
        damage = applyNpcSpellDamage(shaman, npc, ENERGY_STONE_SPELL);
        game.calcularExp(shamanId, targetId, damage);
        broadcastNpcVitalsDelta(npc);
    } else {
        const target = getCharacterById(targetId);
        if (!target || target.dead || target.map !== shaman.map) return;
        const landed = applyUserSpellDamage(shaman, target, ENERGY_STONE_SPELL);
        if (landed == null) return;
        damage = landed;
        markUsersInPvpCombat(shaman, target);
        withUserClient(targetId, (targetClient) => handleProtocol.updateHP(target.hp, targetClient));
        if (isAdminSummonedBot(target)) broadcastCharacterVitalsDelta(target);
    }

    emitCharacterFxToUserArea(targetId, COMBAT_HIT_FX_ID);
    loopAreaByUserId(shamanId, (areaTarget: AreaTarget) => {
        if (areaTarget.isNpc) return;
        const areaClient = getClientById(areaTarget.id);
        if (areaClient && canReceiveCharacterEvent(areaTarget.id, shamanId)) {
            handleProtocol.dialog(targetId, `${damage}`, "", "#d8b27a", 0, areaClient);
        }
    });
    require("./respawn").muere(shamanClient, targetId);
}

// Cada 2 s se reenvía el estado de quien tenga efectos: así lo ve también quien recién llega a la zona.
const ELEMENTAL_REFRESH_MS = 2000;
const elementalRefreshAt = new Map<string, number>();

function processElementalTick(now: number) {
    for (const idUser in vars.personajes) {
        const user = getCharacterById(idUser);
        if (!user?.elemental) {
            elementalRefreshAt.delete(idUser);
            continue;
        }

        if (user.dead || Number(user.hp ?? 0) <= 0) {
            if (elementalEffects.hasVisibleEffects(user, now)) {
                elementalEffects.clearOnDeath(user);
                sendElementalState(user, now);
            } else {
                elementalEffects.clearOnDeath(user);
            }
            continue;
        }

        if (elementalEffects.expire(user, now)) {
            sendElementalState(user, now);
            elementalRefreshAt.set(idUser, now + ELEMENTAL_REFRESH_MS);
        } else if (elementalEffects.hasVisibleEffects(user, now) && (elementalRefreshAt.get(idUser) ?? 0) <= now) {
            sendElementalState(user, now);
            elementalRefreshAt.set(idUser, now + ELEMENTAL_REFRESH_MS);
        }
        processBurnTick(user, now);
        processEnergyStone(user, now);
    }
}

function interruptPendingLogoutOnAttack(
    idUser: EntityId,
    reason = "[Servidor] La salida se canceló porque recibiste un ataque.",
) {
    const user = getCharacterById(idUser);

    if (!user || user.dead) {
        return;
    }

    const now = Date.now();
    const hadPendingLogout = Boolean(user.disconnectOnDeath || (user.logoutExpiresAt && user.logoutExpiresAt > now));

    if (!hadPendingLogout) {
        return;
    }

    user.logoutRequestedAt = 0;
    user.logoutExpiresAt = 0;
    user.disconnectOnDeath = true;

    const client = getClientById(idUser);

    if (client) {
        handleProtocol.console(reason, "#E69500", 0, 0, client);
    }
}

function setSpellInvisibility(idUser: EntityId, enabled: boolean) {
    const user = getCharacterById(idUser);

    if (!user) {
        return;
    }

    user.invisibleSpell = enabled;
    user.cooldownInvisibleSpell = enabled ? Date.now() : 0;

    syncCharacterVisibility(idUser);
    game.syncUserNpcVisibility(idUser);
}

function setHiddenSkillState(idUser: EntityId, enabled: boolean) {
    const user = getCharacterById(idUser);

    if (!user) {
        return;
    }

    user.hiddenSkill = enabled;

    syncCharacterVisibility(idUser);
    game.syncUserNpcVisibility(idUser);
}

// Quien entra invisible u oculto a un mapa sin invisibilidad vuelve a ser visible.
function dropInvisibilityOnBlockedMap(user: GameCharacter, ws: RuntimeClient) {
    if ((!user.invisibleSpell && !user.hiddenSkill) || !safeZone.isInvisibilityBlockedMap(user.map)) {
        return;
    }

    if (user.invisibleSpell) {
        setSpellInvisibility(user.id, false);
    }

    if (user.hiddenSkill) {
        user.hiddenSkillStartedAt = 0;
        user.hiddenSkillExpiresAt = 0;
        setHiddenSkillState(user.id, false);
    }

    handleProtocol.console("En este mapa no se puede estar invisible: vuelves a ser visible.", "white", 0, 0, ws);
}

// Hacerle daño a un jugador corta el ocultamiento (Ocultarse). La invisibilidad (el hechizo y la Capa Hobbit) no se
// corta: como al recibir un golpe, el que pega parpadea durante la ventana de pelea (markUsersInPvpCombat) y después
// vuelve a ser invisible.
function breakHiddenSkillOnPvPDamageAttack(idUser: EntityId) {
    const user = getCharacterById(idUser);

    if (!user?.hiddenSkill) {
        return;
    }

    user.hiddenSkill = false;
    user.hiddenSkillStartedAt = 0;
    user.hiddenSkillExpiresAt = 0;
    user.hiddenSkillCooldownUntil = 0;

    syncCharacterVisibility(idUser);
    game.syncUserNpcVisibility(idUser);
}

function markUsersInPvpCombat(
    attacker: GameCharacter | undefined,
    target: GameCharacter | undefined,
    now = Date.now(),
) {
    if (!attacker || !target || attacker.id === target.id) {
        return;
    }

    const blockedUntil = now + PVP_MAP_CHANGE_BLOCK_MS;
    attacker.pvpMapChangeBlockedUntil = Math.max(Number(attacker.pvpMapChangeBlockedUntil ?? 0), blockedUntil);
    target.pvpMapChangeBlockedUntil = Math.max(Number(target.pvpMapChangeBlockedUntil ?? 0), blockedUntil);

    // Invisible peleando contra jugadores: durante la ventana de combate los demás lo ven parpadear
    // (la invisibilidad sirve para escapar, no para pelear a ciegas). Ver writeCharacterPayload.
    for (const fighter of [attacker, target]) {
        const wasRevealed = Number(fighter.pvpCombatUntil ?? 0) > now;
        fighter.pvpCombatUntil = Math.max(Number(fighter.pvpCombatUntil ?? 0), now + PVP_INVISIBILITY_REVEAL_MS);
        const invisible = Boolean(fighter.invisibleSpell || fighter.hiddenSkill);
        if (invisible && (!wasRevealed || now - Number(fighter.pvpRevealSyncedAt ?? 0) >= 1000)) {
            fighter.pvpRevealSyncedAt = now;
            syncCharacterVisibilityForOthers(fighter.id);
        }
    }
}

function getPvpMapChangeDeniedMessage(
    user: Pick<GameCharacter, "pvpMapChangeBlockedUntil"> | undefined,
    now = Date.now(),
) {
    const remainingMs = Number(user?.pvpMapChangeBlockedUntil ?? 0) - now;

    if (remainingMs <= 0) {
        return null;
    }

    return `No puedes cambiar de mapa hasta salir de combate (${Math.ceil(remainingMs / 1000)}s).`;
}

function restoreDismountedAppearance(user: GameCharacter) {
    if (user.dead) {
        user.idBody = 8;
        user.idHead = 500;
        user.idWeapon = 0;
        user.idHelmet = 0;
        user.idShield = 0;
        return;
    }

    user.idBody = user.idLastBody;
    user.idHead = user.idLastHead;

    if (!user.mounted) {
        user.idWeapon = user.idLastWeapon;
        user.idHelmet = user.idLastHelmet;
        user.idShield = user.idLastShield;
    }
}

function dismountMount(user: GameCharacter) {
    if (!user.mounted) {
        return false;
    }

    restoreDismountedAppearance(user);
    user.mounted = 0;
    user.mountBodyId = 0;
    user.mountTypeId = 0;
    user.mountInstanceId = "";
    return true;
}

function suspendMountForBoat(user: GameCharacter) {
    if (!user.mounted) {
        return false;
    }

    const suspendedMount = {
        bodyId: Number(user.mountBodyId ?? user.idBody ?? 0),
        typeId: Number(user.mountTypeId ?? 0),
        instanceId: String(user.mountInstanceId ?? ""),
    };

    if (!dismountMount(user)) {
        return false;
    }

    if (suspendedMount.bodyId > 0) {
        user.mountSuspendedByBoat = suspendedMount;
    }

    return true;
}

function remountAfterBoat(user: GameCharacter) {
    const suspendedMount = user.mountSuspendedByBoat;
    user.mountSuspendedByBoat = null;

    if (!suspendedMount || user.dead || suspendedMount.bodyId <= 0) {
        return false;
    }

    user.idLastBody = Number(user.idBody ?? user.idLastBody ?? 0);
    user.idLastHead = Number(user.idHead ?? user.idLastHead ?? 0);
    user.idLastWeapon = Number(user.idWeapon ?? 0);
    user.idLastHelmet = Number(user.idHelmet ?? 0);
    user.idLastShield = Number(user.idShield ?? 0);
    user.idBody = suspendedMount.bodyId;
    user.mounted = 1;
    user.mountBodyId = suspendedMount.bodyId;
    user.mountTypeId = suspendedMount.typeId;
    user.mountInstanceId = suspendedMount.instanceId;
    return true;
}

function dismountUser(user: GameCharacter) {
    if (dismountMount(user)) {
        return;
    }

    if (!user.navegando) {
        return;
    }

    restoreDismountedAppearance(user);
    user.navegando = 0;
    user.mountSuspendedByBoat = null;
}

function resolveBoatBodyId(currentBodyId: number | undefined, dead: number | boolean) {
    if (dead) {
        return 87;
    }

    return currentBodyId === 85 || currentBodyId === 86 ? currentBodyId : 84;
}

function applyBoatVisualState(user: GameCharacter) {
    if (!user.navegando) {
        return;
    }

    user.idBody = resolveBoatBodyId(user.idBody, user.dead);
    user.idHead = 0;
    user.idWeapon = 0;
    user.idHelmet = 0;
    user.idShield = 0;
}

function broadcastAppearance(idUser: EntityId) {
    loopAreaByUserId(idUser, function (client: AreaTarget) {
        if (client.isNpc) {
            return;
        }

        const targetClient = getClientById(client.id);
        if (targetClient) {
            handleProtocol.changeBody(idUser, targetClient);
        }
    });
}

function findNearestLegalPosition(
    numMap: number,
    posX: number,
    posY: number,
    aguaValida: boolean,
): Position | undefined {
    const tmpPos = {
        x: posX,
        y: posY,
    };

    let count = 0;
    let level = 1;

    while (!game.legalPos(tmpPos.x, tmpPos.y, numMap, aguaValida) || hasTileExitAtPosition(numMap, tmpPos)) {
        if (count === 0) {
            tmpPos.x = posX - level;
            tmpPos.y = posY - level;
        } else {
            tmpPos.x++;
        }

        const filas = 3 * level - (level - 1);

        if (count % filas === 0 && count !== 0) {
            tmpPos.y++;
            tmpPos.x = posX - level;
        }

        count++;

        if (count == filas * filas) {
            count = 0;
            level++;
        }

        if ((tmpPos.x > 100 || tmpPos.x < 0) && (tmpPos.y > 100 || tmpPos.y < 0)) {
            tmpPos.x = 50;
            tmpPos.y = 50;
            numMap = 1;
        }

        if (count > 20000) {
            return;
        }
    }

    return tmpPos;
}

type DropPositionOptions = {
    ignoreOccupantId?: EntityId;
    maxRadius?: number;
    allowWater?: boolean;
    allowReplacingDroppedFloorItem?: boolean;
    excludedPositions?: Set<string>;
};

function canDropItemAtPosition(idMap: number, pos: Position, options?: DropPositionOptions): boolean {
    const ignoreOccupantId = options?.ignoreOccupantId;
    const allowWater = options?.allowWater ?? false;
    const canStandOnTile = allowWater
        ? game.legalPos(pos.x, pos.y, idMap, false, ignoreOccupantId) ||
          game.legalPos(pos.x, pos.y, idMap, true, ignoreOccupantId)
        : game.legalPos(pos.x, pos.y, idMap, false, ignoreOccupantId);

    if (!canStandOnTile) {
        return false;
    }

    const tile = vars.mapa[idMap]?.[pos.y]?.[pos.x];

    if (!tile) {
        return false;
    }

    if (options?.excludedPositions?.has(getFloorItemRegistryKey(idMap, pos))) {
        return false;
    }

    if (typeof tile.tileExit !== "undefined") {
        return false;
    }

    if (tile.objInfo?.objIndex) {
        return Boolean(options?.allowReplacingDroppedFloorItem) && isDroppedFloorItem(tile.objInfo);
    }

    return true;
}

function hasTileExitAtPosition(idMap: number, pos: Position): boolean {
    return typeof vars.mapa[idMap]?.[pos.y]?.[pos.x]?.tileExit !== "undefined";
}

function findNearestDropPosition(idMap: number, origin: Position, options?: DropPositionOptions): Position | undefined {
    const maxRadius = Math.max(0, options?.maxRadius ?? 100);

    for (let radius = 0; radius <= maxRadius; radius++) {
        const minX = origin.x - radius;
        const maxX = origin.x + radius;
        const minY = origin.y - radius;
        const maxY = origin.y + radius;

        for (let y = minY; y <= maxY; y++) {
            for (let x = minX; x <= maxX; x++) {
                const isInnerTile = radius > 0 && x > minX && x < maxX && y > minY && y < maxY;

                if (isInnerTile) {
                    continue;
                }

                const tmpPos = { x, y };

                if (canDropItemAtPosition(idMap, tmpPos, options)) {
                    return tmpPos;
                }
            }
        }
    }
}

function resolveTeleportPosition(
    numMap: number,
    posX: number,
    posY: number,
    aguaValida: boolean,
): Position | undefined {
    if (game.legalPos(posX, posY, numMap, aguaValida)) {
        return {
            x: posX,
            y: posY,
        };
    }

    if (aguaValida && game.legalPos(posX, posY, numMap, false)) {
        return {
            x: posX,
            y: posY,
        };
    }

    return findNearestLegalPosition(numMap, posX, posY, aguaValida);
}

function hasMapCell(idMap: number, posX: number, posY: number): boolean {
    if (posX < 1 || posY < 1 || posX > 100 || posY > 100) {
        return false;
    }

    return Boolean(vars.mapData[idMap]?.[posY]?.[posX] && vars.mapa[idMap]?.[posY]?.[posX]);
}

function resolveTeleportPositionForUser(
    user: GameCharacter,
    numMap: number,
    posX: number,
    posY: number,
    source?: string,
): Position | undefined {
    const waterPos = resolveTeleportPosition(numMap, posX, posY, Boolean(user.navegando));

    if (!user.navegando || waterPos) {
        return waterPos;
    }

    const landPos = resolveTeleportPosition(numMap, posX, posY, false);

    if (!landPos) {
        return;
    }

    console.log(
        `[telep] Bajo a ${user.nameCharacter} del barco para teletransportarlo a ${numMap}@${posX},${posY} (${source ?? "origen desconocido"})`,
    );

    dismountUser(user);

    return landPos;
}

function isSameEntityId(left: EntityId | undefined, right: EntityId | undefined): boolean {
    if (typeof left === "undefined" || typeof right === "undefined") {
        return false;
    }

    return String(left) === String(right);
}

function getCharacterById(idUser: EntityId | null | undefined): GameCharacter | undefined {
    return getRuntimeCharacterById<GameCharacter>(idUser);
}

function getClientById(idUser: EntityId | null | undefined): RuntimeClient | undefined {
    return getRuntimeClientById<RuntimeClient>(idUser);
}

const onlinePartyMemberIdsByPartyId = new Map<string, Set<string>>();
const onlineClanMemberIdsByClanId = new Map<string, Set<string>>();
const partyStateCacheByViewerId = new Map<string, Map<string, PartyRuntimeMember>>();
const clanStateCacheByViewerId = new Map<string, Map<string, ClanRuntimeMember>>();

function isOnlineRelationshipMember(user: GameCharacter | undefined): user is GameCharacter {
    return Boolean(user?.connected && !user?.cerrado && getClientById(user.id));
}

function getGroupIndex(index: Map<string, Set<string>>, groupId?: string | null): Set<string> | undefined {
    if (!groupId) {
        return;
    }

    return index.get(String(groupId));
}

function addMemberToIndex(index: Map<string, Set<string>>, groupId: string, memberId: EntityId): void {
    const groupKey = String(groupId);
    const memberKey = String(memberId);
    let members = index.get(groupKey);

    if (!members) {
        members = new Set();
        index.set(groupKey, members);
    }

    members.add(memberKey);
}

function removeMemberFromIndex(index: Map<string, Set<string>>, groupId: string, memberId: EntityId): void {
    const members = index.get(String(groupId));

    if (!members) {
        return;
    }

    members.delete(String(memberId));

    if (members.size === 0) {
        index.delete(String(groupId));
    }
}

function updateIndexedMembership(
    index: Map<string, Set<string>>,
    user: GameCharacter | undefined,
    previousGroupId?: string | null,
    nextGroupId?: string | null,
): void {
    if (!user) {
        return;
    }

    if (previousGroupId) {
        removeMemberFromIndex(index, previousGroupId, user.id);
    }

    if (nextGroupId && isOnlineRelationshipMember(user)) {
        addMemberToIndex(index, nextGroupId, user.id);
    }
}

function updatePartyIndexForUser(user: GameCharacter | undefined, previousPartyId?: string | null): void {
    updateIndexedMembership(onlinePartyMemberIdsByPartyId, user, previousPartyId, user?.partyId);
}

function updateClanIndexForUser(user: GameCharacter | undefined, previousClanId?: string | null): void {
    updateIndexedMembership(onlineClanMemberIdsByClanId, user, previousClanId, user?.clanId);
}

function clearRelationshipStateCache(idUser: EntityId): void {
    const viewerKey = String(idUser);
    partyStateCacheByViewerId.delete(viewerKey);
    clanStateCacheByViewerId.delete(viewerKey);
}

function getOnlineSessionById(
    idUser: EntityId | null | undefined,
): { user: GameCharacter; client: RuntimeClient } | undefined {
    return getRuntimeOnlineSessionById<GameCharacter, RuntimeClient>(idUser);
}

function loopAreaByUserId(idUser: EntityId, callback: (target: AreaTarget) => void): boolean {
    const client = getClientById(idUser);

    if (!client) {
        return false;
    }

    game.loopArea(client, callback);
    return true;
}

/**
 * Un item del piso desapareció (se limpió o alguien lo levantó): se avisa a todos los que están en ese mapa o en
 * uno vecino, no solo a los que lo tienen a la vista. Si no, quien estaba lejos (por ejemplo, muerto yendo a
 * resucitar) seguía viendo sus items al volver, sin poder agarrarlos, mientras que nadie más los veía.
 */
function notifyFloorItemRemoved(idMap: number, pos: Position): void {
    for (const character of Object.values(vars.personajes as Record<string, GameCharacter | undefined>)) {
        if (!character || character.isNpc || !worldLayout.isNeighborMap(Number(character.map), idMap)) {
            continue;
        }

        withUserClient(character.id, (client) => {
            handleProtocol.deleteItem(idMap, pos, client);
        });
    }
}

function withUserClient(idUser: EntityId | null | undefined, callback: (client: RuntimeClient) => void): boolean {
    const client = getClientById(idUser);

    if (!client) {
        return false;
    }

    callback(client);
    return true;
}

function syncCharacterColor(user: GameCharacter): void {
    user.faction = normalizeFaction(user.faction);
    user.color = getDefaultCharacterColor(user);

    loopAreaByUserId(user.id, (target: AreaTarget) => {
        if (target.isNpc) {
            return;
        }

        const targetClient = getClientById(target.id);

        if (targetClient) {
            handleProtocol.actColorName(user.id, String(user.color), targetClient);
        }
    });

    withUserClient(user.id, (userClient) => {
        handleProtocol.sendMyCharacter(user);
        socket.send(userClient);
    });
}

function isOccupiedByAnotherEntity(idMap: number, pos: Position, entityId: EntityId): boolean {
    const occupantId = vars.mapData[idMap]?.[pos.y]?.[pos.x]?.id ?? 0;

    return Boolean(occupantId) && !isSameEntityId(occupantId, entityId);
}

const normalizeExperienceFields = (user: Pick<GameCharacter, "level" | "exp" | "expNextLevel">): void => {
    if (user.level >= balance.MAX_EXP_LEVEL) {
        user.exp = 0;
        user.expNextLevel = 0;
        return;
    }

    user.exp = Math.max(0, Math.floor(user.exp));
    user.expNextLevel = Math.max(1, Math.floor(user.expNextLevel));
};

function isNewbieCharacter(user: Pick<GameCharacter, "level"> | undefined | null): boolean {
    return Number(user?.level ?? 0) <= NEWBIE_MAX_LEVEL;
}

function hasDragonSlayerSwordInInventory(user: Pick<GameCharacter, "inv" | "privileges"> | undefined | null): boolean {
    if (Number(user?.privileges ?? 0) === 1) {
        return false;
    }

    return Object.values(user?.inv ?? {}).some((item) => Number(item?.idItem ?? 0) === DRAGON_SLAYER_SWORD_ITEM_ID);
}

function getMapEntryDeniedMessage(
    user: Pick<GameCharacter, "level" | "privileges" | "inv" | "clan" | "clanId"> | undefined | null,
    mapId: number,
): string {
    if (Number(user?.privileges ?? 0) === 1) {
        return "";
    }

    const castleDeniedMessage = require("./clanCastles").getCastleEntryDeniedMessage(user, mapId);
    if (castleDeniedMessage) {
        return castleDeniedMessage;
    }

    if (mapId === CLAN_RING_MAP_ID) {
        if (hasDragonSlayerSwordInInventory(user)) {
            return `No puedes entrar a la arena con una Espada Mata Dragones en el inventario.`;
        }
    }

    const minLevel = Math.max(0, Number(vars.mapData[mapId]?.minLevel ?? 0));
    const maxLevel = Math.max(0, Number(vars.mapData[mapId]?.maxLevel ?? 0));
    const mapName = String(vars.mapData[mapId]?.name ?? "").trim() || "este lugar";
    const userLevel = Number(user?.level ?? 0);
    const hasMinLevel = minLevel > 0;
    const hasMaxLevel = maxLevel > 0;
    const hasLevelRange = hasMinLevel && hasMaxLevel;

    if (hasMinLevel && userLevel < minLevel) {
        if (hasLevelRange) {
            return `Solo los personajes desde nivel ${minLevel} hasta nivel ${maxLevel} pueden entrar a ${mapName}`;
        }

        return `Solo los personajes desde nivel ${minLevel} pueden entrar a ${mapName}`;
    }

    if (hasMaxLevel && userLevel > maxLevel) {
        if (hasLevelRange) {
            return `Solo los personajes desde nivel ${minLevel} hasta nivel ${maxLevel} pueden entrar a ${mapName}`;
        }

        return `Solo los personajes hasta nivel ${maxLevel} pueden entrar a ${mapName}`;
    }

    return "";
}

const FACTION_PORTAL_RESTRICTIONS: Array<{
    mapId: number;
    x: number;
    y: number;
    faction: Exclude<CharacterFaction, "none">;
}> = [
    { mapId: 151, x: 18, y: 65, faction: "caos" },
    { mapId: 60, x: 79, y: 24, faction: "armada" },
];

function getFactionPortalDeniedMessage(
    user: Pick<GameCharacter, "faction" | "privileges"> | undefined | null,
    mapId: number,
    posX: number,
    posY: number,
): string {
    if (Number(user?.privileges ?? 0) === 1) {
        return "";
    }

    const restriction = FACTION_PORTAL_RESTRICTIONS.find(
        (entry) => entry.mapId === mapId && entry.x === posX && entry.y === posY,
    );

    if (!restriction) {
        return "";
    }

    const userFaction = normalizeFaction(user?.faction);

    if (userFaction === restriction.faction) {
        return "";
    }

    return restriction.faction === "caos"
        ? "Solo los miembros del Caos pueden usar este portal."
        : "Solo los miembros de la Armada pueden usar este portal.";
}

const MAP_LEVEL_FALLBACK_MAP_ID = 1;
const MAP_LEVEL_FALLBACK_POS_X = 54;
const MAP_LEVEL_FALLBACK_POS_Y = 59;

// Al dejar de ser newbie (nivel 13) el personaje sale de la zona de principiantes y aparece en Nix.
const HOME_NEWBIE_MAP_ID = 37;
const NEWBIE_GRADUATION_MAP_ID = 34;
const NEWBIE_GRADUATION_POS_X = 50;
const NEWBIE_GRADUATION_POS_Y = 50;

/**
 * No se lo saca de donde está si está preso, muerto, en un evento, en una arena o dentro de una mazmorra:
 * ahí manda esa actividad (y al terminarla, las reglas de nivel del mapa se encargan).
 */
function canSendNewbieGraduateToNix(user: GameCharacter): boolean {
    return !(
        user.dead ||
        isJailTile(user) ||
        user.huntersGame ||
        user.hungerGames ||
        user.bloodCastle ||
        user.rankedArena ||
        require("./dungeons").isDungeonInstanceMap(user.map) ||
        // Si sigue la Historia, queda en la ciudad donde está (de la zona de principiantes sale igual).
        (Number(user.map) !== HOME_NEWBIE_MAP_ID && require("./story").siguiendo(user))
    );
}

function sendNewbieGraduateToNix(user: GameCharacter, client: RuntimeClient, source: string): boolean {
    if (!canSendNewbieGraduateToNix(user)) {
        return false;
    }

    handleProtocol.console(
        "Dejaste de ser newbie: te llevamos a Nix para que sigas tu aventura.",
        "#f6d98a",
        1,
        0,
        client,
    );
    game.telep(client, NEWBIE_GRADUATION_MAP_ID, NEWBIE_GRADUATION_POS_X, NEWBIE_GRADUATION_POS_Y, source);
    return true;
}

function relocateUserIfCurrentMapLevelDenied(user: GameCharacter, client: RuntimeClient, source: string): boolean {
    const deniedMessage = getMapEntryDeniedMessage(user, user.map);

    if (!deniedMessage) {
        return false;
    }

    handleProtocol.console(deniedMessage, "white", 1, 0, client);
    game.telep(client, MAP_LEVEL_FALLBACK_MAP_ID, MAP_LEVEL_FALLBACK_POS_X, MAP_LEVEL_FALLBACK_POS_Y, source);
    return true;
}

function unequipRestrictedNewbieItems(user: GameCharacter, client: RuntimeClient): void {
    if (isNewbieCharacter(user)) {
        return;
    }

    const removedSlots = new Set<string>();
    const previousWeaponItemId =
        user.idItemWeapon && user.inv[user.idItemWeapon] ? Number(user.inv[user.idItemWeapon].idItem) : 0;

    const unequipSlot = (slot: number | string | undefined) => {
        if (!slot || String(slot) === "0") {
            return undefined;
        }

        const normalizedSlot = String(slot);
        const inventoryItem = user.inv[normalizedSlot];

        if (!inventoryItem?.equipped) {
            return undefined;
        }

        const datObj = vars.datObj[inventoryItem.idItem] as DataObject | undefined;

        if (!datObj?.newbie) {
            return undefined;
        }

        inventoryItem.equipped = 0;
        return { slot: normalizedSlot };
    };

    const bodySlot = unequipSlot(user.idItemBody);
    if (bodySlot) {
        const bodyNaked = game.bodyNaked(user.id);
        if (user.navegando || user.mounted) {
            user.idLastBody = bodyNaked;
        } else {
            user.idBody = bodyNaked;
        }
        user.idItemBody = 0;
    }

    const weaponSlot = unequipSlot(user.idItemWeapon);
    if (weaponSlot) {
        if (user.navegando) {
            user.idLastWeapon = 0;
        } else {
            user.idWeapon = 0;
        }
        user.idItemWeapon = 0;
    }

    const arrowSlot = unequipSlot(user.idItemArrow);
    if (arrowSlot) {
        user.idItemArrow = 0;
    }

    const shieldSlot = unequipSlot(user.idItemShield);
    if (shieldSlot) {
        if (user.navegando) {
            user.idLastShield = 0;
        } else {
            user.idShield = 0;
        }
        user.idItemShield = 0;
    }

    const helmetSlot = unequipSlot(user.idItemHelmet);
    if (helmetSlot) {
        if (user.navegando) {
            user.idLastHelmet = 0;
        } else {
            user.idHelmet = 0;
        }
        user.idItemHelmet = 0;
    }

    const ringSlot = unequipSlot(user.idItemRing);
    if (ringSlot) {
        user.idItemRing = 0;
    }

    if (!user.navegando) {
        game.loopArea(client, function (target: AreaTarget) {
            if (!target.isNpc) {
                withUserClient(target.id, (targetClient) => {
                    if (!canReceiveCharacterEvent(target.id, user.id)) {
                        return;
                    }

                    if (bodySlot) {
                        handleProtocol.changeRopa(user.id, user.idBody, 0, targetClient);
                    }

                    if (weaponSlot) {
                        handleProtocol.changeWeapon(user.id, user.idWeapon, 0, targetClient);
                    }

                    if (arrowSlot) {
                        handleProtocol.changeArrow(user.id, 0, targetClient);
                    }

                    if (shieldSlot) {
                        handleProtocol.changeShield(user.id, user.idShield, 0, targetClient);
                    }

                    if (helmetSlot) {
                        handleProtocol.changeHelmet(user.id, user.idHelmet, 0, targetClient);
                    }
                });
            }
        });
    }

    for (const [slot, inventoryItem] of Object.entries(user.inv)) {
        const datObj = vars.datObj[inventoryItem.idItem] as DataObject | undefined;

        if (!datObj?.newbie) {
            continue;
        }

        removedSlots.add(slot);
        game.quitarUserInvItem(user.id, slot, inventoryItem.cant);
    }

    if (removedSlots.size === 0) {
        return;
    }

    handleProtocol.console(
        "Al llegar a nivel 13 dejaste de ser newbie, se eliminaron tus objetos newbie del inventario.",
        "white",
        1,
        0,
        client,
    );

    if (weaponSlot && fishing.isFishingRod(previousWeaponItemId)) {
        fishing.cancelFishing(user.id, "La pesca se canceló porque dejaste de ser newbie.");
    }

    if (weaponSlot && harvesting.usesHarvestingTool(previousWeaponItemId)) {
        harvesting.cancelHarvesting(user.id, "La recolección se canceló porque dejaste de ser newbie.");
    }

    void persistCharacterItems(user).catch((error) => {
        funct.dumpError(error);
    });
}

function getPartyRecord(partyId?: string | null): PartyRuntimeState | undefined {
    if (!partyId) {
        return;
    }

    return vars.parties?.[partyId] as PartyRuntimeState | undefined;
}

function arePartyAlignmentsCompatible(left: GameCharacter | undefined, right: GameCharacter | undefined): boolean {
    return Boolean(left?.criminal) === Boolean(right?.criminal);
}

function isSupportSpell(datSpell: Record<string, unknown> | undefined): boolean {
    return Boolean(
        datSpell &&
        (Number(datSpell.subeHp ?? 0) === 1 ||
            Number(datSpell.revivir ?? 0) === 1 ||
            datSpell.removerParalisis ||
            datSpell.invisibilidad ||
            datSpell.curaVeneno ||
            Number(datSpell.subeAg ?? 0) === 1 ||
            Number(datSpell.subeFz ?? 0) === 1 ||
            Number(datSpell.subeMana ?? 0) === 1 ||
            Number(datSpell.subeHam ?? 0) === 1 ||
            Number(datSpell.subeSed ?? 0) === 1 ||
            Number(datSpell.protec ?? 0) > 0 ||
            elementalEffects.hasSupportElementalEffect(datSpell)),
    );
}

function isOffensiveSpellData(datSpell: Record<string, unknown> | undefined): boolean {
    if (!datSpell) {
        return false;
    }

    const subeHp = Number(datSpell.subeHp ?? 0);
    const name = String(datSpell.name ?? "").toLowerCase();

    return Boolean(
        datSpell.paraliza ||
            datSpell.inmoviliza ||
            datSpell.paralizaarea ||
            datSpell.envenena ||
            datSpell.ceguera ||
            datSpell.estupidez ||
            subeHp === 2 ||
            subeHp === 3 ||
            subeHp === 4 ||
            Number(datSpell.subeAg ?? 0) === 2 ||
            Number(datSpell.subeFz ?? 0) === 2 ||
            Number(datSpell.subeHam ?? 0) === 2 ||
            Number(datSpell.subeSed ?? 0) === 2 ||
            Number(datSpell.subeMana ?? 0) === 2 ||
            elementalEffects.hasHostileElementalEffect(datSpell) ||
            name === "remover invisibilidad",
    );
}

const SPELL_SCREEN_RANGE_X = 11;
const SPELL_SCREEN_RANGE_Y = 7;
const SPELL_NEAR_RANGE = 2;

let lastSpellAreaTargetIds: EntityId[] = [];

function resetSpellAreaTargets() {
    lastSpellAreaTargetIds = [];
}

function rememberSpellAreaTarget(targetId: EntityId) {
    if (!lastSpellAreaTargetIds.some((id) => isSameEntityId(id, targetId))) {
        lastSpellAreaTargetIds.push(targetId);
    }
}

function getSpellAreaRange(subeHp: number): Position | null {
    if (subeHp === 3) {
        return { x: SPELL_NEAR_RANGE, y: SPELL_NEAR_RANGE };
    }

    if (subeHp === 4) {
        return { x: SPELL_SCREEN_RANGE_X, y: SPELL_SCREEN_RANGE_Y };
    }

    return null;
}

function forEachMapOccupant(
    map: number,
    origin: Position,
    rangeX: number,
    rangeY: number,
    callback: (occupant: { id: EntityId; isNpc: boolean; npc?: GameNpc; user?: GameCharacter }) => void,
) {
    const seen = new Set<string>();
    const minX = Math.max(1, origin.x - rangeX);
    const maxX = Math.min(100, origin.x + rangeX);
    const minY = Math.max(1, origin.y - rangeY);
    const maxY = Math.min(100, origin.y + rangeY);

    for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
            const resolved = resolveAreaTarget(map, x, y);

            if (!resolved) {
                continue;
            }

            const key = String(resolved.id);

            if (seen.has(key)) {
                continue;
            }

            seen.add(key);
            callback({
                id: resolved.id,
                isNpc: resolved.isNpc,
                npc: resolved.isNpc ? (resolved.target as GameNpc) : undefined,
                user: resolved.isNpc ? undefined : (resolved.target as GameCharacter),
            });
        }
    }
}

function isAreaNpcImmune(npc: GameNpc, attacker: GameCharacter): boolean {
    return Boolean(
        npc.npcType == 6 ||
            Number(npc.attackable ?? 1) === 0 ||
            npc.summonedByUserId ||
            Number(npc.raid ?? 0) > 0 ||
            Number(npc.hp ?? 0) <= 0 ||
            require("./npcPowers").hasSpecialPower(npc, 2) ||
            require("./dungeons").getNpcInvulnerableReason(npc, attacker, "hechizo") !== null,
    );
}

// Daño elemental (chamán): se calcula como el mágico pero no lo frenan la resistencia ni la defensa mágica.
const isElementalSpell = (datSpell: { elemental?: unknown } | undefined) => elementalEffects.isElementalSpell(datSpell);

function applyNpcSpellDamage(
    user: GameCharacter,
    npc: GameNpc,
    datSpell: { minHp?: number; maxHp?: number; elemental?: unknown },
): number {
    if (require("./dungeons").getNpcInvulnerableReason(npc, user, "hechizo")) return 0;
    const magicCalc = applyMagicBonuses(funct.randomIntFromInterval(datSpell.minHp, datSpell.maxHp), user);
    let dmg = isElementalSpell(datSpell)
        ? magicCalc.damage
        : applyMagicResistanceToNpc(magicCalc.damage, user, npc, magicCalc.magicPenetration);

    if (dmg < 1) {
        dmg = 1;
    }

    npc.hp -= dmg;
    return dmg;
}

function applyUserSpellDamage(
    user: GameCharacter,
    userAttacked: GameCharacter,
    datSpell: { minHp?: number; maxHp?: number; elemental?: unknown },
): number | null {
    if (shouldIgnoreHarmfulSpell(userAttacked)) {
        return null;
    }

    const elemental = isElementalSpell(datSpell);
    const magicCalc = applyMagicBonuses(funct.randomIntFromInterval(datSpell.minHp, datSpell.maxHp), user);
    const mountedDamage = require("./mounts").applyOutgoingDamage(user, magicCalc.damage, "magic", false);
    let dmg = elemental
        ? mountedDamage
        : applyMagicResistanceToUser(mountedDamage, user, userAttacked, magicCalc.magicPenetration);

    if (!elemental && Number(userAttacked.protec ?? 0) > 0) {
        dmg -= Math.round((dmg * Number(userAttacked.protec)) / 100);
    }

    // Solo contra jugadores: factor PvP mágico de la clase y bono de daño del set de tier.
    dmg = Math.floor(
        dmg *
            getPvpDamageFactor(vars.modDmgPvpMagia, user.idClase) *
            (1 + (getEquippedSetBonus(user).dmgPct + getArenaBotDamagePct(user)) / 100),
    );

    if (dmg < 1) {
        dmg = 1;
    }

    return applyIncomingHit(userAttacked, dmg, elemental ? "elemental" : "magic", false, user.id);
}

function notifyNpcSpellDamage(user: GameCharacter, npc: GameNpc, dmg: number) {
    const petDamage = applyMountNpcAttack(user, npc, dmg, "magic");
    const totalDamage = dmg + petDamage;

    withUserClient(user.id, (userClient) => {
        handleProtocol.console(
            "Le has quitado " + dmg + " puntos de vida a " + npc.nameCharacter,
            "red",
            1,
            0,
            userClient,
        );

        if (petDamage > 0) {
            handleProtocol.console(
                "La Mascota ha causado " + petDamage + " puntos de daño.",
                "#E69500",
                1,
                0,
                userClient,
            );
        }
    });

    game.loopAreaPos(npc.map, npc.pos, function (target: GameCharacter) {
        withUserClient(target.id, (targetClient) => {
            handleProtocol.playSound(
                npc.id,
                Number(npc.snd2 ?? 0) > 0 ? Number(npc.snd2) : vars.arSounds.SND_IMPACTO2,
                targetClient,
            );
        });
    });

    game.calcularExp(user.id, npc.id, totalDamage);
    broadcastNpcVitalsDelta(npc);
}

function applyMountNpcAttack(
    user: GameCharacter,
    npc: GameNpc,
    baseDamage: number,
    kind: "melee" | "ranged" | "magic",
) {
    if (Number(npc.hp ?? 0) <= 0) {
        return 0;
    }

    const mounts = require("./mounts") as typeof import("./mounts");
    const result = mounts.rollNpcAttackDamage(user, baseDamage, kind);
    const damage = Math.min(Math.max(0, Math.floor(Number(result.damage ?? 0))), Math.max(0, Number(npc.hp ?? 0)));

    if (damage <= 0) {
        return 0;
    }

    npc.hp -= damage;
    return damage;
}

function notifyUserSpellDamage(user: GameCharacter, userAttacked: GameCharacter, dmg: number) {
    require("./combatActivity").recordCombatActivity(user.id, userAttacked.id, dmg > 0);
    withUserClient(user.id, (userClient) => {
        handleProtocol.console(
            "Le has quitado " + dmg + " puntos de vida a " + userAttacked.nameCharacter,
            "red",
            1,
            0,
            userClient,
        );
    });
    withUserClient(userAttacked.id, (targetClient) => {
        handleProtocol.console(user.nameCharacter + " te ha quitado " + dmg + " puntos de vida", "red", 1, 0, targetClient);
        handleProtocol.updateHP(userAttacked.hp, targetClient);
    });

    if (isAdminSummonedBot(userAttacked)) {
        broadcastCharacterVitalsDelta(userAttacked);
    }
}

function canAreaSpellUser(user: GameCharacter, target: GameCharacter): boolean {
    if (isSameEntityId(user.id, target.id) || target.dead || Number(target.privileges ?? 0) > 0) {
        return false;
    }

    const arenaCombat = isArenaCombat(user, target);
    const challengeRelation = getChallengeManager().getCombatRelation(user, target);

    if (arenaCombat) {
        return true;
    }

    const factionWars = getFactionWars();
    if (factionWars.getAttackDeniedReason(user, target)) {
        return false;
    }

    if (factionWars.isWarCombat(user.id, target.id)) {
        return true;
    }

    if (challengeRelation === "ally") {
        return false;
    }

    if (getFriendlyFireBlockReason(user.id, target.id, challengeRelation)) {
        return false;
    }

    if (isJailTile(user) || isJailTile(target)) {
        return false;
    }

    if (vars.mapData[user.map]?.pk && !arenaCombat && isBlockedBySafeZone(user, target)) {
        return false;
    }

    if (!arenaCombat && Boolean(user.criminal) === Boolean(target.criminal)) {
        return false;
    }

    if (arenaCombat || !isBlockedBySafeZone(user, target)) {
        return true;
    }

    if (isCitizenClanMember(user) && isCitizenAlignedCharacter(target)) {
        return false;
    }

    if (!user.criminal && !target.criminal && user.seguroActivado) {
        return false;
    }

    return true;
}

function applyAreaSpellDamageToNpcs(
    user: GameCharacter,
    datSpell: { minHp?: number; maxHp?: number; subeHp?: number },
    primaryNpcId: EntityId,
) {
    const range = getSpellAreaRange(Number(datSpell.subeHp ?? 0));

    if (!range) {
        return;
    }

    forEachMapOccupant(user.map, user.pos, range.x, range.y, (occupant) => {
        if (!occupant.isNpc || !occupant.npc || isSameEntityId(occupant.id, primaryNpcId) || isAreaNpcImmune(occupant.npc, user)) {
            return;
        }

        markNpcAggressor(occupant.id, user.id);
        const previousHp = Number(occupant.npc.hp ?? 0);
        const extraDmg = applyNpcSpellDamage(user, occupant.npc, datSpell);
        rememberSpellAreaTarget(occupant.id);
        notifyNpcSpellDamage(user, occupant.npc, extraDmg);
        require("./npcPowers").onDamagedByUser(occupant.npc, user, previousHp);
    });
}

function applyAreaSpellDamageToUsers(
    user: GameCharacter,
    datSpell: { minHp?: number; maxHp?: number; subeHp?: number },
    primaryUserId: EntityId,
) {
    const range = getSpellAreaRange(Number(datSpell.subeHp ?? 0));

    if (!range) {
        return;
    }

    forEachMapOccupant(user.map, user.pos, range.x, range.y, (occupant) => {
        if (!occupant.user || occupant.isNpc || isSameEntityId(occupant.id, primaryUserId) || !canAreaSpellUser(user, occupant.user)) {
            return;
        }

        const extraDmg = applyUserSpellDamage(user, occupant.user, datSpell);

        if (extraDmg == null) {
            return;
        }

        getFactionWars().onUserDamage(user.id, occupant.id, extraDmg);
        markUsersInPvpCombat(user, occupant.user);
        rememberSpellAreaTarget(occupant.id);
        notifyUserSpellDamage(user, occupant.user, extraDmg);
    });
}

function applyParalizaAreaToNpcs(user: GameCharacter, primaryNpcId: EntityId) {
    forEachMapOccupant(user.map, user.pos, SPELL_SCREEN_RANGE_X, SPELL_SCREEN_RANGE_Y, (occupant) => {
        if (!occupant.isNpc || !occupant.npc || occupant.npc.npcType == 6 || Number(occupant.npc.hp ?? 0) <= 0) {
            return;
        }

        occupant.npc.paralizado = 1;
        occupant.npc.cooldownParalizado = Date.now();
        broadcastNpcSnapshot(occupant.npc);

        if (!isSameEntityId(occupant.id, primaryNpcId)) {
            rememberSpellAreaTarget(occupant.id);
        }
    });
}

function isPartyCompatibleWithUser(party: PartyRuntimeState | undefined, user: GameCharacter | undefined): boolean {
    if (!party || !user) {
        return true;
    }

    return party.memberIds.every((memberId) => {
        const member = getCharacterById(memberId);
        return !member || arePartyAlignmentsCompatible(member, user);
    });
}

function normalizePartyMembership(user: GameCharacter | undefined): PartyRuntimeState | undefined {
    if (!user?.partyId) {
        if (user) {
            user.partyId = null;
            user.partyLeaderId = null;
        }

        return;
    }

    const party = getPartyRecord(user.partyId);

    if (!party || !party.memberIds.some((memberId) => isSameEntityId(memberId, user.id))) {
        user.partyId = null;
        user.partyLeaderId = null;
        return;
    }

    if (party.memberIds.length <= 1) {
        disbandParty(party.id);
        return;
    }

    if (!isPartyCompatibleWithUser(party, user)) {
        disbandParty(party.id);
        return;
    }

    user.partyLeaderId = party.leaderId;
    return party;
}

function clearPartyInvitation(user: GameCharacter | undefined): void {
    if (!user) {
        return;
    }

    user.partyInvitationFrom = null;
    user.partyInvitationExpiresAt = 0;
}

function arePartyMembersEqual(left: PartyRuntimeMember | undefined, right: PartyRuntimeMember): boolean {
    return Boolean(
        left &&
        isSameEntityId(left.id, right.id) &&
        left.nameCharacter === right.nameCharacter &&
        left.map === right.map &&
        left.pos.x === right.pos.x &&
        left.pos.y === right.pos.y &&
        left.online === right.online &&
        left.isLeader === right.isLeader,
    );
}

function areClanMembersEqual(left: ClanRuntimeMember | undefined, right: ClanRuntimeMember): boolean {
    return Boolean(
        left &&
        isSameEntityId(left.id, right.id) &&
        left.nameCharacter === right.nameCharacter &&
        left.map === right.map &&
        left.pos.x === right.pos.x &&
        left.pos.y === right.pos.y &&
        left.online === right.online,
    );
}

function buildPartyMemberState(member: GameCharacter, party: PartyRuntimeState): PartyRuntimeMember {
    return {
        id: member.id,
        nameCharacter: member.nameCharacter,
        map: member.map,
        pos: { ...member.pos },
        online: true,
        isLeader: isSameEntityId(member.id, party.leaderId),
    };
}

function buildClanMemberState(member: GameCharacter): ClanRuntimeMember {
    return {
        id: member.id,
        nameCharacter: member.nameCharacter,
        map: member.map,
        pos: { ...member.pos },
        online: true,
    };
}

function diffRelationshipState<T extends { id: EntityId }>(
    previousState: Map<string, T>,
    currentState: Map<string, T>,
    areEqual: (left: T | undefined, right: T) => boolean,
): { upsert: T[]; remove: EntityId[] } {
    const upsert: T[] = [];
    const remove: EntityId[] = [];

    currentState.forEach((member, memberKey) => {
        if (!areEqual(previousState.get(memberKey), member)) {
            upsert.push(member);
        }
    });

    previousState.forEach((member, memberKey) => {
        if (!currentState.has(memberKey)) {
            remove.push(member.id);
        }
    });

    return { upsert, remove };
}

function getOrCreatePartyStateCache(idUser: EntityId): Map<string, PartyRuntimeMember> {
    const viewerKey = String(idUser);
    let cache = partyStateCacheByViewerId.get(viewerKey);

    if (!cache) {
        cache = new Map();
        partyStateCacheByViewerId.set(viewerKey, cache);
    }

    return cache;
}

function getOrCreateClanStateCache(idUser: EntityId): Map<string, ClanRuntimeMember> {
    const viewerKey = String(idUser);
    let cache = clanStateCacheByViewerId.get(viewerKey);

    if (!cache) {
        cache = new Map();
        clanStateCacheByViewerId.set(viewerKey, cache);
    }

    return cache;
}

function buildCurrentPartyStateForViewer(idUser: EntityId): Map<string, PartyRuntimeMember> {
    const user = getCharacterById(idUser);
    const party = normalizePartyMembership(user);
    const nextState = new Map<string, PartyRuntimeMember>();

    if (!party) {
        return nextState;
    }

    for (const memberId of party.memberIds) {
        const member = getCharacterById(memberId);

        if (!isOnlineRelationshipMember(member)) {
            continue;
        }

        nextState.set(String(member.id), buildPartyMemberState(member, party));
    }

    return nextState;
}

function buildCurrentClanStateForViewer(idUser: EntityId): Map<string, ClanRuntimeMember> {
    const user = getCharacterById(idUser);
    const nextState = new Map<string, ClanRuntimeMember>();
    const memberIds = getGroupIndex(onlineClanMemberIdsByClanId, user?.clanId);

    if (!user?.clanId || !memberIds) {
        return nextState;
    }

    memberIds.forEach((memberId) => {
        const member = getCharacterById(memberId);

        if (!isOnlineRelationshipMember(member)) {
            return;
        }

        nextState.set(String(member.id), buildClanMemberState(member));
    });

    return nextState;
}

function sendPartyStateToUser(idUser: EntityId): void {
    const client = getClientById(idUser);

    if (!client) {
        return;
    }

    const cache = getOrCreatePartyStateCache(idUser);
    const nextState = buildCurrentPartyStateForViewer(idUser);
    const delta: PartyRuntimeStateDelta = diffRelationshipState(cache, nextState, arePartyMembersEqual);

    if (!delta.upsert.length && !delta.remove.length) {
        return;
    }

    partyStateCacheByViewerId.set(String(idUser), new Map(nextState));
    handleProtocol.partyState(delta, client);

    if (isDeadWorldActive(getCharacterById(idUser))) {
        syncVisibleCharactersForViewer(idUser);
    }
}

function sendClanStateToUser(idUser: EntityId): void {
    const client = getClientById(idUser);

    if (!client) {
        return;
    }

    const cache = getOrCreateClanStateCache(idUser);
    const nextState = buildCurrentClanStateForViewer(idUser);
    const delta: ClanRuntimeStateDelta = diffRelationshipState(cache, nextState, areClanMembersEqual);

    if (!delta.upsert.length && !delta.remove.length) {
        return;
    }

    clanStateCacheByViewerId.set(String(idUser), new Map(nextState));
    handleProtocol.clanState(delta, client);

    if (isDeadWorldActive(getCharacterById(idUser))) {
        syncVisibleCharactersForViewer(idUser);
    }
}

function syncPartyState(partyId?: string | null): void {
    const memberIds = getGroupIndex(onlinePartyMemberIdsByPartyId, partyId);

    if (!memberIds) {
        return;
    }

    memberIds.forEach((memberId) => {
        sendPartyStateToUser(memberId);
    });
}

// Mapa y coordenadas de un miembro para los mensajes de clan. Las instancias (mazmorras) se muestran con su mapa base.
function formatClanMemberLocation(member: GameCharacter): string {
    const mapId = Number(member.map ?? 0);
    const baseMapId = mapInstanceManager.isInstanceMap(mapId) ? (mapInstanceManager.getBaseMapId(mapId) ?? mapId) : mapId;
    const mapName = String(vars.mapData[baseMapId]?.name ?? "").trim();
    return `Mapa ${baseMapId}${mapName ? ` (${mapName})` : ""} ${member.pos?.x ?? 0} ${member.pos?.y ?? 0}`;
}

function getOnlineClanMembers(clanId?: string | null): GameCharacter[] {
    const memberIds = getGroupIndex(onlineClanMemberIdsByClanId, clanId);

    if (!memberIds) {
        return [];
    }

    return [...memberIds]
        .map((memberId) => getCharacterById(memberId))
        .filter((member): member is GameCharacter => isOnlineRelationshipMember(member));
}

// Avisa en el chat a todos los miembros conectados del clan dónde murió un compañero.
function announceClanMemberDeath(user: GameCharacter): void {
    if (!user.clanId) {
        return;
    }

    const message = `${user.nameCharacter} murió en ${formatClanMemberLocation(user)}`;

    getOnlineClanMembers(user.clanId).forEach((member) => {
        const client = getClientById(member.id);

        if (client) {
            handleProtocol.console(message, "#E69500", 1, 0, client);
        }
    });
}

function syncClanState(clanId?: string | null): void {
    const memberIds = getGroupIndex(onlineClanMemberIdsByClanId, clanId);

    if (!memberIds) {
        return;
    }

    memberIds.forEach((memberId) => {
        sendClanStateToUser(memberId);
    });
}

function disbandParty(partyId?: string | null): void {
    const party = getPartyRecord(partyId);

    if (!party) {
        return;
    }

    const memberIds = [...party.memberIds];
    delete vars.parties[party.id];

    memberIds.forEach((memberId) => {
        const member = getCharacterById(memberId);

        if (!member) {
            return;
        }

        member.partyId = null;
        member.partyLeaderId = null;
        updatePartyIndexForUser(member, party.id);
        sendPartyStateToUser(memberId);
    });
}

function isSameParty(leftId: EntityId, rightId: EntityId): boolean {
    if (isSameEntityId(leftId, rightId)) {
        return false;
    }

    const left = getCharacterById(leftId);
    const right = getCharacterById(rightId);

    const leftParty = normalizePartyMembership(left);
    const rightParty = normalizePartyMembership(right);

    return Boolean(leftParty && rightParty && leftParty.id === rightParty.id);
}

function isWithinServerArea(origin: Position, target: Position): boolean {
    return Math.abs(origin.x - target.x) <= AREA_RANGE_X && Math.abs(origin.y - target.y) <= AREA_RANGE_Y;
}

const NPC_HIT_EXP_RATIO = 0.3;

function scaleNpcExpReward(rawExp: number): number {
    let exp = Math.floor(rawExp * vars.multiplicadorExp);

    if (!exp) {
        return 0;
    }

    if (vars.dobleExp) {
        exp *= 2;
    }

    return exp;
}

function distribuirExpNpcEscalada(idUser: EntityId, npc: GameNpc, exp: number) {
    if (!exp) {
        return;
    }

    const recipients = getPartyRewardRecipients(idUser, npc);
    // Con las mazmorras se sube hasta 10 niveles menos que el máximo (dungeonSerie.ts); el resto se hace en el mundo.
    const topLevel = require("./dungeons").isDungeonInstanceMap(npc.map) ? require("./dungeonSerie").NIVEL_TOPE : balance.MAX_EXP_LEVEL;
    const eligibleRecipients = recipients.filter((recipient) => recipient.level < topLevel);

    if (!eligibleRecipients.length) {
        return;
    }

    const hasSharedPartyReward = eligibleRecipients.length > 1;
    let share = Math.floor(exp / Math.max(1, eligibleRecipients.length));

    if (hasSharedPartyReward) {
        share = Math.floor(share * (1 + Number(vars.partyExpBonusPct ?? 0) / 100));
    }

    if (!share) {
        return;
    }

    const rewardBonuses = require("./equipmentRewardBonuses") as {
        applyPercentBonus: (baseAmount: number, bonusPct: number) => number;
        getEquippedNpcExpBonusPct: (user: GameCharacter) => number;
    };

    eligibleRecipients.forEach((recipient) => {
        const awarded = rewardBonuses.applyPercentBonus(
            share,
            rewardBonuses.getEquippedNpcExpBonusPct(recipient),
        );
        recipient.exp += awarded;
        withUserClient(recipient.id, (recipientClient) => {
            handleProtocol.console(
                "¡Has ganado " + awarded + " puntos de experiencia!",
                "red",
                1,
                0,
                recipientClient,
            );
        });
        game.checkUserLevel(recipient.id);
    });
}

function getPartyRewardRecipients(idUser: EntityId, npc: GameNpc): GameCharacter[] {
    const user = getCharacterById(idUser);

    if (!user) {
        return [];
    }

    const party = normalizePartyMembership(user);

    if (!party) {
        return [user];
    }

    return party.memberIds
        .map((memberId) => getCharacterById(memberId))
        .filter((member): member is GameCharacter => {
            if (!member || member.dead || !member.connected || !getClientById(member.id)) {
                return false;
            }

            if (member.map !== npc.map) {
                return false;
            }

            return isWithinServerArea(npc.pos, member.pos);
        });
}

export type GameApi = {
    legalPos: (x: number, y: number, idMapa: number, aguaValida: boolean, ignoreOccupantId?: EntityId) => boolean;
    legalPosNpc: (x: number, y: number, idMapa: number, aguaValida: boolean, tierraInvalida?: boolean) => boolean;
    validInitialNpcSpawn: (
        pos: Position,
        map: number,
        aguaValida: boolean,
        movement: number,
        tierraInvalida?: boolean,
    ) => boolean;
    findDropPosition: (
        idMap: number,
        origin: Position,
        ignoreOccupantId?: EntityId,
        options?: DropPositionOptions,
    ) => Position | undefined;
    hayAgua: (idMap: number, pos: Position) => boolean;
    isBlocked: (idMap: number, pos: Position) => boolean;
    getName: (id: EntityId) => string | undefined;
    useItem: (ws: RuntimeClient, idPos: number | string) => Promise<void>;
    agarrarItem: (ws: RuntimeClient) => Promise<void>;
    putItemToInv: (idUser: EntityId, idItem: number, cant: number, rarity?: number) => void;
    placeDroppedFloorItem: (idMap: number, pos: Position, idItem: number, amount: number, rarity?: number) => void;
    renderDroppedFloorItem: (idMap: number, pos: Position, idItem: number) => void;
    cleanupDroppedFloorItems: (batchSize?: number) => Promise<number>;
    cleanupDroppedFloorItemsInMap: (idMap: number, batchSize?: number) => Promise<number>;
    tirarItem: (ws: RuntimeClient, idPos: number | string, cant: number) => Promise<void>;
    reorderInventoryItem: (idUser: EntityId, sourceSlot: number, targetSlot: number) => Promise<void>;
    existPjOrClose: (ws: RuntimeClient) => boolean;
    worldSave: (callback: RuntimeCallback<WorldSaveResult>) => Promise<void>;
    processAdminSummonedBotTick: (now: number) => void;
    processBleedTick: (now: number) => void;
    processElementalTick: (now: number) => void;
    respawnNpc: (map: number, aguaValida: boolean, tierraInvalida?: boolean) => RespawnPosition;
    validPosRespawn: (pos: Position, map: number, aguaValida: boolean) => boolean;
    validPosRespawnNpc: (pos: Position, map: number, aguaValida: boolean, tierraInvalida?: boolean) => boolean;
    isTelep: (posX: number, posY: number) => boolean;
    setNewAreas: (ws: RuntimeClient) => void;
    loopArea: (ws: RuntimeClient | undefined, callback: RuntimeCallback<AreaTarget>) => void;
    loopAreaPos: (idMap: number, pos: Position, callback: RuntimeCallback<GameCharacter>) => void;
    getFactionPortalDeniedMessage: (
        user: Pick<GameCharacter, "faction" | "privileges"> | undefined | null,
        mapId: number,
        posX: number,
        posY: number,
    ) => string;
    resolveTileExitDestination: (
        ws: RuntimeClient,
        tileExit: TileExitDefinition | undefined,
        source?: string,
        origin?: {
            mapId: number;
            x: number;
            y: number;
        },
    ) => TileExitDestination | undefined;
    telep: (ws: RuntimeClient, numMap: number, posX: number, posY: number, source?: string) => void;
    getFreeSpace: (
        ws: RuntimeClient,
        numMap: number,
        posX: number,
        posY: number,
        source?: string,
    ) => Position | undefined;
    puedePegar: (posX: number, posY: number) => boolean;
    bodyNaked: (idUser: EntityId) => number;
    putBodyAndHeadDead: (idUser: EntityId, killerId?: EntityId) => void;
    revivirUsuario: (
        idUser: EntityId,
        options?: {
            hp?: number;
            mana?: number;
            full?: boolean;
        },
    ) => void;
    resetFuerzaAgilidadBuffs: (idUser: EntityId) => void;
    refreshEquippedVisuals: (idUser: EntityId) => void;
    interruptPendingLogoutOnAttack: (idUser: EntityId, reason?: string) => void;
    getPvpMapChangeDeniedMessage: (
        user: Pick<GameCharacter, "pvpMapChangeBlockedUntil"> | undefined,
        now?: number,
    ) => string | null;
    getMapEntryDeniedMessage: (user: GameCharacter, numMap: number) => string | null;
    setSpellInvisibility: (idUser: EntityId, enabled: boolean) => void;
    syncUserNpcVisibility: (idUser: EntityId) => void;
    inviteToParty: (idUser: EntityId, targetId: EntityId) => { ok: boolean; message: string };
    acceptPartyInvitation: (idUser: EntityId) => { ok: boolean; message: string };
    leaveParty: (idUser: EntityId) => { ok: boolean; message: string };
    kickPartyMember: (idUser: EntityId, targetId: EntityId) => { ok: boolean; message: string };
    clearPartyInvitation: (idUser: EntityId) => void;
    syncPartyStateForMember: (idUser: EntityId) => void;
    syncClanState: (clanId?: string | null) => void;
    withClanVaultExclusive: <T>(clanId: string, run: () => Promise<T>) => Promise<T>;
    syncClanStateForMember: (idUser: EntityId) => void;
    describeOnlineClanMembers: (idUser: EntityId) => string[];
    refreshRelationshipIndexesForMember: (
        idUser: EntityId,
        previousPartyId?: string | null,
        previousClanId?: string | null,
    ) => void;
    clearRelationshipStateCache: (idUser: EntityId) => void;
    setSummonTargetNpc: (idUser: EntityId, idNpc: EntityId) => void;
    getFriendlyFireBlockReason: (attackerId: EntityId, victimId: EntityId) => string | null;
    consumeSpellAreaTargets: () => EntityId[];
    clearSummonTargetNpc: (idUser: EntityId) => void;
    checkUserLevel: (idUser: EntityId) => void;
    isNewbieCharacter: (user: Pick<GameCharacter, "level"> | undefined | null) => boolean;
    quitarUserInvItem: (idUser: EntityId, idPos: number | string, cant: number) => void;
    userSpellNpc: (idUser: EntityId, idNpc: EntityId, idSpell: number) => number | SpellEffect;
    userSpellUser: (idUser: EntityId, idUserAttacked: EntityId, idSpell: number) => number | UserSpellEffect;
    calcularDmg: (idUser: EntityId, targetIsNpc?: boolean) => number;
    userDmgNpc: (idUser: EntityId, idNpc: EntityId) => CombatResult;
    userDmgUser: (idUser: EntityId, idUserAttacked: EntityId) => CombatResult;
    apuNpc: (idUser: EntityId, idNpc: EntityId, dmg: number) => StabResult;
    apuUser: (idUser: EntityId, idUserAttacked: EntityId, dmg: number) => StabResult;
    getSkillTacticasCombate: (idUser: EntityId) => number;
    getSkillDefensa: (idUser: EntityId) => number;
    getSkillArmas: (idUser: EntityId) => number;
    getSkillProyectiles: (idUser: EntityId) => number;
    getSkillWrestling: (idUser: EntityId) => number;
    getSkillOcultarse: (idUser: EntityId) => number;
    getSkillApu: (idUser: EntityId) => number;
    puedeApu: (idUser: EntityId) => boolean;
    poderEvasion: (idUser: EntityId, pvp?: boolean) => number;
    poderEvasionEscudo: (idUser: EntityId) => number;
    poderAtaqueArma: (idUser: EntityId, pvp?: boolean) => number;
    hayObj: (idMap: number, pos: Position) => boolean;
    objMap: (idMap: number, pos: Position) => MapObjectInfo;
    tirarItemsUser: (idUser: EntityId) => Promise<void>;
    blockMap: (idMap: number, pos: Position, block: number | boolean) => void;
    changeObjIndex: (idMap: number, pos: Position, objIndex: number) => void;
    openDoor: (idUser: EntityId, pos: Position, objMap: MapObjectInfo, obj: DoorObject) => void;
    buyItem: (idUser: EntityId, idPos: number | string, cant: number) => Promise<void>;
    sellItem: (idUser: EntityId, idPos: number | string, cant: number) => Promise<void>;
    reorderBankItem: (idUser: EntityId, sourceSlot: number, targetSlot: number) => Promise<void>;
    openBankTrade: (idUser: EntityId, idNpc: EntityId, tab?: BankTab) => Promise<boolean>;
    changeBankTab: (idUser: EntityId, tab: BankTab) => Promise<boolean>;
    closeTradeSession: (idUser: EntityId) => void;
    depositBankGold: (idUser: EntityId, amount: number) => Promise<void>;
    withdrawBankGold: (idUser: EntityId, amount: number) => Promise<void>;
    persistCharacterSnapshot: (user: RuntimeCharacter, options?: CharacterSnapshotPersistOptions) => Promise<void>;
    broadcastCharacterSnapshot: (user: GameCharacter | undefined) => void;
    refreshEquipmentVitals: (user: RuntimeCharacter, notify?: boolean) => boolean;
    getEquippedSetBonus: (user: RuntimeCharacter) => ReturnType<typeof tierSets.getEquippedSetBonus>;
    resistsParalysisBySet: (user: RuntimeCharacter | undefined) => boolean;
    persistCharacterItemsById: (idUser: EntityId) => Promise<void>;
    persistCharacterItemsAndTransmogById: (idUser: EntityId) => Promise<void>;
    waitForCharacterPersistence: (characterId?: string) => Promise<void>;
    openMarketTrade: (idUser: EntityId, idNpc: EntityId) => Promise<boolean>;
    getMarketState: (
        idUser: EntityId,
        npcName?: string,
        browseOptions?: MarketBrowseOptions,
    ) => Promise<MarketUiState | null>;
    listMarketListings: (options?: { limit?: number }) => Promise<MarketListingSummary[]>;
    listCharacterMarketListings: (characterId: string) => Promise<MarketListingSummary[]>;
    getMarketClaims: (characterId: string) => Promise<MarketClaimSummary[]>;
    getAuctionHouseState: (
        idUser: EntityId,
        npcName?: string,
        browseOptions?: AuctionBrowseOptions,
    ) => Promise<AuctionHouseUiState | null>;
    createAuctionListing: (
        idUser: EntityId,
        slot: number,
        quantity: number,
        startPrice: number,
        buyoutPrice: number | null,
        durationHours: number,
    ) => Promise<MarketCommandResult & { listingId?: string }>;
    placeAuctionBid: (idUser: EntityId, auctionId: string, amount: number) => Promise<MarketCommandResult>;
    buyoutAuctionListing: (idUser: EntityId, auctionId: string) => Promise<MarketCommandResult>;
    cancelAuctionListing: (idUser: EntityId, auctionId: string) => Promise<MarketCommandResult>;
    claimAuctionReward: (idUser: EntityId, claimId: string) => Promise<MarketCommandResult>;
    markAuctionMailRead: (idUser: EntityId, mailId: string) => Promise<MarketCommandResult>;
    createMarketListing: (
        idUser: EntityId,
        slot: number,
        quantity: number,
        price: number,
        durationHours?: number,
    ) => Promise<MarketCommandResult & { listingId?: string }>;
    buyMarketListing: (
        idUser: EntityId,
        listingId: string,
        expected?: { itemId?: number; quantity?: number; price?: number },
    ) => Promise<MarketCommandResult>;
    cancelMarketListing: (idUser: EntityId, listingId: string) => Promise<MarketCommandResult>;
    claimMarket: (idUser: EntityId) => Promise<MarketCommandResult & { claims?: MarketClaimSummary[] }>;
    logCharacterActivity: (
        user: ActivityCharacter,
        payload: {
            category: "combat" | "economy" | "progression" | "session";
            action:
                | "character_death"
                | "npc_kill"
                | "bail_paid"
                | "buy_item"
                | "sell_item"
                | "bank_deposit"
                | "bank_withdraw"
                | "bank_reorder"
                | "shared_vault_open"
                | "shared_vault_access_denied"
                | "market_listing_create"
                | "market_listing_cancel"
                | "market_listing_buy"
                | "market_claim"
                | "learn_spell"
                | "character_connect"
                | "character_disconnect";
            itemId?: number | null;
            itemName?: string | null;
            spellId?: number | null;
            spellName?: string | null;
            amount?: number | null;
            goldDelta?: number;
            details?: Record<string, unknown>;
        },
    ) => void;
    reorderSpell: (idUser: EntityId, sourceSlot: number, targetSlot: number) => Promise<void>;
    accionMeditar: (idUser: EntityId) => void;
    meditar: (idUser: EntityId) => void;
    ensureSurvivalVitals: (user: RuntimeCharacter) => void;
    consumeAttackStamina: (
        user: RuntimeCharacter,
        client: RuntimeClient,
        minRequired: number,
        maxDrain: number,
    ) => boolean;
    tickSurvivalVitals: (
        user: RuntimeCharacter,
        now: number,
        client?: RuntimeClient | null,
    ) => void;
    setHiddenSkill: (idUser: EntityId, enabled: boolean) => void;
    closeForce: (idUser: EntityId) => Promise<void>;
    calcularExp: (idUser: EntityId, idNpc: EntityId, dmg: number) => void;
    distribuirExpRestanteNpc: (idUser: EntityId, idNpc: EntityId) => number;
    distribuirOroNpc: (idUser: EntityId, idNpc: EntityId, totalGold: number) => void;
    markNpcAggressor: (idNpc: EntityId, idAttacker: EntityId) => void;
    forceDismount: (idUser: EntityId) => void;
    useMount: (idUser: EntityId, idItem: number) => void;
    navegar: (idUser: EntityId, idBarco?: number) => boolean;
    autoEmbarkForMovement: (idUser: EntityId) => boolean;
    autoDisembarkForMovement: (idUser: EntityId) => boolean;
    deleteUserToAllNpcs: (idUser: EntityId) => void;
    hacerCriminal: (idUser: EntityId) => void;
    setCharacterFaction: (idUser: EntityId, faction: CharacterFaction) => void;
    clearCharacterFaction: (idUser: EntityId) => void;
    getFactionScore: (idUser: EntityId, faction: CharacterFaction) => number;
    addFactionScore: (idUser: EntityId, faction: CharacterFaction, amount: number) => number;
    getMaxEligibleFactionRank: (idUser: EntityId, faction: CharacterFaction) => number;
    claimFactionRewards: (idUser: EntityId) => { ok: boolean; message: string; rank: number; grantedItems: number[] };
    canUseFactionItem: (idUser: EntityId, idItem: number) => boolean;
    isRazaEnana: (idRaza: number) => boolean;
};

const game = {} as GameApi;

Game.call(game);
const AREA_RANGE_X = vars.areaVisionRangeX;
const AREA_RANGE_Y = vars.areaVisionRangeY;
const MAX_INVENTORY_SLOTS = INVENTORY_SLOT_COUNT;
const MAX_BANK_SLOTS = 100;
const NPC_TARGET_LOCK_MS = vars.npcAi.targetLockMs as number;
const characterPersistenceQueue = new Map<string, Promise<void>>();
const sharedVaultPersistenceQueue = new Map<string, Promise<void>>();
const sharedVaultSessions = new Map<string, SharedVaultSession>();
const CITIZEN_COLOR = "#3333ff";
const CRIMINAL_COLOR = "red";
const STAFF_COLOR = "#419900";
const MARKET_DEFAULT_LISTING_HOURS = 24;
const MARKET_MAX_LISTING_HOURS = 72;
const MARKET_PUBLICATION_FEE_BPS = 200;

function broadcastNpcSnapshot(npc: RuntimeNpc | undefined): void {
    if (!npc) {
        return;
    }

    game.loopAreaPos(npc.map, npc.pos, function (target: GameCharacter) {
        withUserClient(target.id, (targetClient) => {
            handleProtocol.sendNpc(npc);
            socket.send(targetClient);
        });
    });
}

function broadcastNpcVitalsDelta(npc: RuntimeNpc | undefined): void {
    if (!npc) {
        return;
    }

    require("./clanCastles").syncCastleNpcDamageState(npc);

    game.loopAreaPos(npc.map, npc.pos, function (target: GameCharacter) {
        withUserClient(target.id, (targetClient) => {
            handleProtocol.entityVitalsDelta(npc.id, npc.hp, npc.maxHp, 0, 0, targetClient);
        });
    });
}

function broadcastCharacterSnapshot(user: GameCharacter | undefined): void {
    if (!user) {
        return;
    }

    game.loopAreaPos(user.map, user.pos, function (target: GameCharacter) {
        if (target.id === user.id) {
            return;
        }

        withUserClient(target.id, (targetClient) => {
            handleProtocol.sendCharacter(user as any, target.id);
            socket.send(targetClient);
        });
    });
}

function isAdminSummonedBot(user: Pick<GameCharacter, "adminSummonedBot"> | undefined): boolean {
    return Boolean(user?.adminSummonedBot);
}

function broadcastCharacterVitalsDelta(user: GameCharacter | undefined): void {
    if (!user) {
        return;
    }

    game.loopAreaPos(user.map, user.pos, function (target: GameCharacter) {
        if (target.id === user.id) {
            return;
        }

        withUserClient(target.id, (targetClient) => {
            if (!canReceiveCharacterEvent(target.id, user.id)) {
                return;
            }

            handleProtocol.entityVitalsDelta(
                user.id,
                Number(user.hp ?? 0),
                Number(user.maxHp ?? 0),
                Number(user.mana ?? 0),
                Number(user.maxMana ?? 0),
                targetClient,
            );
        });
    });
}

function findFirstHealthPotionSlot(user: GameCharacter): string | null {
    for (const [slot, item] of Object.entries(user.inv)) {
        const obj = vars.datObj[item.idItem];

        if (
            obj?.objType === vars.objType.pociones &&
            obj.tipoPocion === vars.typePociones.vida &&
            Number(item.cant ?? 0) > 0
        ) {
            return slot;
        }
    }

    return null;
}

type SharedVaultScope = "account" | "clan";

type SharedVaultSession = {
    revision: number;
    key: string;
    scope: SharedVaultScope;
    ownerId: string;
    holderCharacterId: EntityId;
    holderCharacterName: string;
    items: InventoryRecord;
    gold: number;
};

type MarketListingSummary = {
    id: string;
    sellerCharacterId: string;
    sellerName: string;
    buyerCharacterId: string | null;
    buyerName: string | null;
    itemId: number;
    quantity: number;
    price: number;
    publicationFee: number;
    status: "active" | "sold" | "expired" | "cancelled";
    expiresAt: string;
    soldAt: string | null;
    createdAt: string;
};

type MarketClaimSummary = {
    id: string;
    ownerCharacterId: string;
    claimType: "gold" | "item";
    goldAmount: number;
    itemId: number | null;
    itemQuantity: number | null;
    sourceListingId: string | null;
    createdAt: string;
};

type MarketCommandResult = {
    ok: boolean;
    message: string;
};

type MarketUiListing = {
    id: string;
    itemId: number;
    sellerName: string;
    itemName: string;
    itemGrhIndex: number;
    quantity: number;
    price: number;
    status: "active" | "sold" | "expired" | "cancelled";
    expiresAt: string;
    createdAt: string;
};

type MarketUiListingGroup = {
    itemId: number;
    itemName: string;
    itemGrhIndex: number;
    totalListings: number;
    totalQuantity: number;
    minUnitPrice: number;
    listings: MarketUiListing[];
};

type MarketUiClaim = {
    id: string;
    claimType: "gold" | "item";
    goldAmount: number;
    itemName: string | null;
    itemGrhIndex: number | null;
    itemQuantity: number | null;
    createdAt: string;
};

type MarketBrowseOptions = {
    listingLimit?: number;
    search?: string;
    objType?: number | null;
    sortPrice?: "recent" | "asc" | "desc";
};

type MarketUiState = {
    npcName: string;
    publicationFeeBps: number;
    defaultDurationHours: number;
    maxDurationHours: number;
    hasMoreListings: boolean;
    listingGroups: MarketUiListingGroup[];
    myListings: MarketUiListing[];
    claims: MarketUiClaim[];
};

type AuctionListingSummary = {
    id: string;
    auctionType: "ITEM" | "MOUNT";
    sellerCharacterId: string;
    sellerName: string;
    itemId: number | null;
    quantity: number;
    startPrice: number;
    buyoutPrice: number | null;
    currentBidAmount: number | null;
    currentBidderCharacterId: string | null;
    currentBidderName: string | null;
    startsAt: string;
    endsAt: string;
    status: "ACTIVE" | "SOLD_BY_BID" | "SOLD_BY_BUYOUT" | "EXPIRED" | "CANCELLED";
    version: number;
    createdAt: string;
};

type AuctionClaimSummary = {
    id: string;
    characterId: string;
    auctionId: string | null;
    claimType: "ITEM_WON" | "ITEM_RETURN" | "GOLD_SALE";
    assetType: "ITEM" | "MOUNT" | "GOLD";
    itemId: number | null;
    quantity: number | null;
    goldAmount: number;
    status: "PENDING" | "CLAIMED";
    createdAt: string;
    claimedAt: string | null;
};

type AuctionMailSummary = {
    id: string;
    recipientCharacterId: string;
    category: "AUCTION_SOLD" | "AUCTION_EXPIRED" | "AUCTION_WON" | "AUCTION_OUTBID" | "AUCTION_BID_RECEIVED" | "SYSTEM";
    subject: string;
    body: string;
    claimId: string | null;
    createdAt: string;
    readAt: string | null;
    deletedAt: string | null;
};

type AuctionUiListing = AuctionListingSummary & {
    itemName: string;
    itemGrhIndex: number;
    itemObjType: number | null;
    itemLevel: number;
    itemRarity: "Comun" | "Raro" | "Epico";
    minimumBid: number;
    isMine: boolean;
    isWinning: boolean;
};

type AuctionUiClaim = AuctionClaimSummary & {
    itemName: string | null;
    itemGrhIndex: number | null;
};

type AuctionHouseUiState = {
    kind: "auctionHouse";
    npcName: string;
    gold: number;
    listings: AuctionUiListing[];
    myAuctions: AuctionUiListing[];
    myBids: AuctionUiListing[];
    claims: AuctionUiClaim[];
    mails: AuctionMailSummary[];
    totalListings: number;
    unreadMailCount: number;
    config: {
        minDurationHours: number;
        maxDurationHours: number;
        minBidIncrementPercent: number;
        saleFeePercent: number;
        maxActiveListingsPerCharacter: number;
    };
};

type AuctionBrowseOptions = {
    page?: number;
    pageSize?: number;
    search?: string;
    category?: string;
    minLevel?: number;
    maxLevel?: number;
    buyoutOnly?: boolean;
};

const FX_MEDITAR_ORBITAL_AZUL = 18;
const FX_MEDITAR_ORBITAL_ROJO = 21;

function getMeditationFx(user: GameCharacter): number {
    const level = Number(user.level ?? 0);
    const isHorde = normalizeFaction(user.faction) === "caos";
    const isAlliance = normalizeFaction(user.faction) === "armada";

    if (level < 13) {
        return isHorde ? 136 : 135;
    }
    if (level < 20) {
        return isHorde ? 138 : 137;
    }
    if (level < 30) {
        return isHorde ? 140 : 139;
    }
    if (level < 40) {
        return isHorde ? 143 : 142;
    }
    if (level < 50) {
        return isAlliance ? 70 : 69;
    }
    if (level > 60) {
        return isAlliance ? 131 : 130;
    }

    return isHorde ? FX_MEDITAR_ORBITAL_ROJO : FX_MEDITAR_ORBITAL_AZUL;
}

function normalizeFaction(value: unknown): CharacterFaction {
    return value === "armada" || value === "caos" ? value : "none";
}

function getScoreFieldName(faction: CharacterFaction): "factionScoreArmada" | "factionScoreCaos" | null {
    if (faction === "armada") {
        return "factionScoreArmada";
    }

    if (faction === "caos") {
        return "factionScoreCaos";
    }

    return null;
}

function getRankFieldName(faction: CharacterFaction): "factionRankArmada" | "factionRankCaos" | null {
    if (faction === "armada") {
        return "factionRankArmada";
    }

    if (faction === "caos") {
        return "factionRankCaos";
    }

    return null;
}

function getRewardsFieldName(faction: CharacterFaction): "factionRewardsArmada" | "factionRewardsCaos" | null {
    if (faction === "armada") {
        return "factionRewardsArmada";
    }

    if (faction === "caos") {
        return "factionRewardsCaos";
    }

    return null;
}

function getDefaultCharacterColor(user: Pick<GameCharacter, "privileges" | "criminal" | "faction">): string {
    if (user.privileges === 1 || user.privileges === 2) {
        return STAFF_COLOR;
    }

    const factionColor = getFactionColor(normalizeFaction(user.faction));

    if (factionColor) {
        return factionColor;
    }

    return user.criminal ? CRIMINAL_COLOR : CITIZEN_COLOR;
}

function getFactionScoreValue(user: GameCharacter, faction: CharacterFaction): number {
    const fieldName = getScoreFieldName(faction);
    return fieldName ? Number(user[fieldName] ?? 0) : 0;
}

function setFactionScoreValue(user: GameCharacter, faction: CharacterFaction, score: number): void {
    const fieldName = getScoreFieldName(faction);

    if (!fieldName) {
        return;
    }

    user[fieldName] = Math.max(0, Math.floor(score));
}

function setFactionRankValue(user: GameCharacter, faction: CharacterFaction, rank: number): void {
    const fieldName = getRankFieldName(faction);

    if (!fieldName) {
        return;
    }

    user[fieldName] = Math.max(0, Math.floor(rank));
}

function getFactionRewardsValue(user: GameCharacter, faction: CharacterFaction): number {
    const fieldName = getRewardsFieldName(faction);
    return fieldName ? Number(user[fieldName] ?? 0) : 0;
}

function queueCharacterPersistence(characterId: string, operation: () => Promise<void>): Promise<void> {
    const previous = characterPersistenceQueue.get(characterId) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(operation);
    const tracked = next.finally(() => {
        if (characterPersistenceQueue.get(characterId) === tracked) {
            characterPersistenceQueue.delete(characterId);
        }
    });

    characterPersistenceQueue.set(characterId, tracked);
    return tracked;
}

function queueSharedVaultPersistence(vaultKey: string, operation: () => Promise<void>): Promise<void> {
    const previous = sharedVaultPersistenceQueue.get(vaultKey) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(operation);
    const tracked = next.finally(() => {
        if (sharedVaultPersistenceQueue.get(vaultKey) === tracked) {
            sharedVaultPersistenceQueue.delete(vaultKey);
        }
    });

    sharedVaultPersistenceQueue.set(vaultKey, tracked);
    return tracked;
}

function cloneInventoryRecord(record: InventoryRecord | undefined): InventoryRecord {
    if (!record) {
        return {};
    }

    return Object.fromEntries(Object.entries(record).map(([slot, item]) => [slot, { ...item }]));
}

function replaceInventoryRecord(target: InventoryRecord, next: InventoryRecord): void {
    for (const key of Object.keys(target)) {
        delete target[key];
    }

    for (const [key, value] of Object.entries(next)) {
        target[key] = { ...value };
    }
}

function removeItemFromInventoryRecord(record: InventoryRecord, idPos: number | string, cant: number): void {
    const normalizedPos = String(idPos);
    const item = record[normalizedPos];

    if (!item) {
        return;
    }

    item.cant -= cant;

    if (item.cant <= 0) {
        item.equipped = 0;
        delete record[normalizedPos];
    }
}

function getSharedVaultKey(scope: SharedVaultScope, ownerId: string): string {
    return `${scope}:${ownerId}`;
}

function getSharedVaultTabScope(tab: BankTab): SharedVaultScope | null {
    if (tab === "account") {
        return "account";
    }

    if (tab === "clan") {
        return "clan";
    }

    return null;
}

function getBankTabOwnerId(user: GameCharacter, tab: BankTab): string | null {
    if (tab === "account") {
        return typeof user.idAccount === "string" ? user.idAccount : null;
    }

    if (tab === "clan") {
        return typeof user.clanId === "string" ? user.clanId : null;
    }

    return user._id ?? null;
}

function getCurrentSharedVaultSession(user: GameCharacter): SharedVaultSession | null {
    const scope = getSharedVaultTabScope(user.tradeBankTab ?? "character");
    const ownerId = getBankTabOwnerId(user, user.tradeBankTab ?? "character");

    if (!scope || !ownerId) {
        return null;
    }

    const session = sharedVaultSessions.get(getSharedVaultKey(scope, ownerId));
    return session?.holderCharacterId === user.id ? session : null;
}

function markNpcAggressor(idNpc: EntityId, idUser: EntityId) {
    const npc = vars.npcs[idNpc] as
        | {
              lastAggressorId?: EntityId;
              lastAggressedAt?: number;
              currentTargetId?: EntityId;
              currentTargetLockedUntil?: number;
          }
        | undefined;
    const attackerNpc = vars.npcs[idUser] as
        | {
              summonedByUserId?: EntityId;
          }
        | undefined;
    const attackerIsSummon = Boolean(attackerNpc?.summonedByUserId);

    if (!npc) {
        return;
    }

    const now = Date.now();

    if (
        !attackerIsSummon &&
        npc.lastAggressorId &&
        npc.lastAggressorId !== idUser &&
        now - (npc.lastAggressedAt ?? 0) <= (vars.npcAi.lastAggressorMemoryMs as number)
    ) {
        return;
    }

    npc.lastAggressorId = idUser;
    npc.lastAggressedAt = now;
    npc.currentTargetId = idUser;
    npc.currentTargetLockedUntil = now + NPC_TARGET_LOCK_MS;
}

function serializeInventory(record: InventoryRecord): SerializedInventoryItem[] {
    return Object.entries(record).map(([idPos, item]) => ({
        idPos,
        idItem: item.idItem,
        cant: item.cant,
        equipped: item.equipped ? 1 : 0,
        rarity: itemRarity.getItemRarity(item.idItem, item.rarity),
    }));
}

function getPersistableInventoryRecord(user: GameCharacter): InventoryRecord {
    const backup = user.huntersInventoryBackup as { inv?: InventoryRecord } | undefined;
    return backup?.inv ?? user.inv;
}

function serializeBank(record: InventoryRecord): SerializedBankItem[] {
    return Object.entries(record).map(([idPos, item]) => ({
        idPos,
        idItem: item.idItem,
        cant: item.cant,
        rarity: itemRarity.getItemRarity(item.idItem, item.rarity),
    }));
}

function hydrateBankRecord(
    items: Array<{ idPos: number | string; idItem: number; cant: number; rarity?: number }>,
): InventoryRecord {
    return items.reduce<InventoryRecord>((record, item) => {
        const rarity = itemRarity.getItemRarity(item.idItem, item.rarity);
        record[String(item.idPos)] = {
            idItem: item.idItem,
            cant: item.cant,
            equipped: 0,
            ...(rarity > 0 ? { rarity } : {}),
        };
        return record;
    }, {});
}

async function fetchSharedVaultState(
    scope: SharedVaultScope,
    ownerId: string,
): Promise<{
    gold: number;
    items: InventoryRecord;
    revision: number;
}> {
    const path =
        scope === "account"
            ? `/internal/vaults/account/${encodeURIComponent(ownerId)}`
            : `/internal/vaults/clan/${encodeURIComponent(ownerId)}`;
    const result = (await funct.fetchUrl(path, {
        method: "GET",
        headers: {
            Authorization: vars.tokenAuth,
        },
    })) as {
        revision?: number;
        gold: number;
        items: Array<{ idPos: number | string; idItem: number; cant: number; rarity?: number }>;
    };

    return {
        gold: balance.clampGold(Number(result.gold ?? 0)),
        items: hydrateBankRecord(result.items ?? []),
        revision: Number(result.revision ?? 0),
    };
}

async function persistSharedVaultAndCharacterState(
    user: GameCharacter,
    session: SharedVaultSession,
    options: {
        characterItems?: boolean;
        characterGold?: boolean;
        vaultItems?: boolean;
        vaultGold?: boolean;
    },
): Promise<void> {
    if (!user._id) {
        return;
    }

    const path =
        session.scope === "account"
            ? `/internal/vaults/account/${encodeURIComponent(session.ownerId)}`
            : `/internal/vaults/clan/${encodeURIComponent(session.ownerId)}`;

    await queueSharedVaultPersistence(session.key, async () => {
        const body: Record<string, unknown> = {
            characterId: user._id,
            expectedRevision: session.revision,
        };

        if (options.characterItems) {
            body.characterItems = serializeInventory(getPersistableInventoryRecord(user));
        }

        if (options.characterGold) {
            body.characterGold = balance.clampGold(user.gold);
        }

        if (options.vaultItems) {
            body.items = serializeBank(session.items);
        }

        if (options.vaultGold) {
            body.gold = balance.clampGold(session.gold);
        }

        const saved = (await funct.fetchUrl(path, {
            method: "PUT",
            body: JSON.stringify(body),
            headers: {
                "Content-Type": "application/json",
                Authorization: vars.tokenAuth,
            },
        })) as { revision?: number };
        if (saved.revision !== undefined) session.revision = saved.revision;
    });
}

function applyTradeBankState(user: GameCharacter, tab: BankTab, bank: InventoryRecord, gold: number): void {
    user.tradeMode = "bank";
    user.tradeBankTab = tab;
    user.tradeBankItems = bank;
    user.tradeBankGold = balance.clampGold(gold);
    user.tradeHasClanVault = Boolean(user.clanId);
    user.tradeClanName = user.clanName ?? null;
}

function clearTradeBankState(user: GameCharacter): void {
    user.tradeMode = undefined;
    user.tradeBankTab = undefined;
    user.tradeBankItems = undefined;
    user.tradeBankGold = undefined;
    user.tradeHasClanVault = undefined;
    user.tradeClanName = undefined;
    user.npcTrade = 0;
}

function isSharedBankTab(tab: BankTab | undefined): tab is "account" | "clan" {
    return tab === "account" || tab === "clan";
}

function getActiveBankRecord(user: GameCharacter): InventoryRecord {
    return user.tradeBankItems ?? user.bank;
}

function syncActiveBankGold(user: GameCharacter): void {
    const session = getCurrentSharedVaultSession(user);
    user.tradeBankGold = session ? balance.clampGold(session.gold) : 0;
}

function buildBankActivityDetails(
    user: GameCharacter,
    overrides: Record<string, unknown> = {},
): Record<string, unknown> {
    const tab = user.tradeBankTab ?? "character";
    const details: Record<string, unknown> = {
        bankTab: tab,
        ...overrides,
    };

    if (tab === "account") {
        details.vaultScope = "account";
        details.vaultOwnerId = user.idAccount ?? null;
    }

    if (tab === "clan") {
        details.vaultScope = "clan";
        details.vaultOwnerId = user.clanId ?? null;
        details.vaultClanName = user.clanName ?? user.clan ?? null;
    }

    return details;
}

function releaseSharedVaultSessionForUser(user: GameCharacter): void {
    const session = getCurrentSharedVaultSession(user);

    if (session) {
        sharedVaultSessions.delete(session.key);
    }
}

async function acquireSharedVaultSession(
    user: GameCharacter,
    tab: Extract<BankTab, "account" | "clan">,
): Promise<{ ok: true; session: SharedVaultSession } | { ok: false; message: string }> {
    const scope = getSharedVaultTabScope(tab);
    const owner = getBankTabOwnerId(user, tab);
    let result: Awaited<ReturnType<typeof acquireSharedVaultSessionUnlocked>> = {
        ok: false,
        message: "Bóveda inválida",
    };
    await queueSharedVaultPersistence(getSharedVaultKey(scope ?? "account", owner ?? ""), async () => {
        result = await acquireSharedVaultSessionUnlocked(user, tab);
    });
    return result;
}
async function acquireSharedVaultSessionUnlocked(
    user: GameCharacter,
    tab: Extract<BankTab, "account" | "clan">,
): Promise<{ ok: true; session: SharedVaultSession } | { ok: false; message: string }> {
    const scope = getSharedVaultTabScope(tab);
    const ownerId = getBankTabOwnerId(user, tab);

    if (!scope || !ownerId) {
        return {
            ok: false,
            message: tab === "clan" ? "No perteneces a ningun clan." : "No se pudo identificar la cuenta compartida.",
        };
    }

    const key = getSharedVaultKey(scope, ownerId);
    const existing = sharedVaultSessions.get(key);

    if (existing && existing.holderCharacterId !== user.id) {
        logCharacterActivity(user, {
            category: "economy",
            action: "shared_vault_access_denied",
            details: buildBankActivityDetails(user, {
                requestedTab: tab,
                requestedScope: scope,
                requestedOwnerId: ownerId,
                holderCharacterId: existing.holderCharacterId,
                holderCharacterName: existing.holderCharacterName,
            }),
        });
        return {
            ok: false,
            message:
                scope === "clan"
                    ? `La boveda del clan la esta usando ${existing.holderCharacterName}. Debes esperar a que la cierre.`
                    : `La boveda compartida la esta usando ${existing.holderCharacterName}. Debes esperar a que la cierre.`,
        };
    }

    if (existing) {
        return { ok: true, session: existing };
    }

    const state = await fetchSharedVaultState(scope, ownerId);
    const session: SharedVaultSession = {
        key,
        scope,
        ownerId,
        holderCharacterId: user.id,
        holderCharacterName: user.nameCharacter,
        items: state.items,
        gold: state.gold,
        revision: state.revision,
    };
    sharedVaultSessions.set(key, session);

    return { ok: true, session };
}

async function setBankTabForUser(
    user: GameCharacter,
    tab: BankTab,
): Promise<{ ok: true; bank: InventoryRecord; gold: number } | { ok: false; message: string }> {
    if (tab === "character") {
        releaseSharedVaultSessionForUser(user);
        return { ok: true, bank: user.bank, gold: 0 };
    }

    const acquired = await acquireSharedVaultSession(user, tab);

    if (!acquired.ok) {
        return acquired;
    }

    const previousSession = getCurrentSharedVaultSession(user);

    if (previousSession && previousSession.key !== acquired.session.key) {
        sharedVaultSessions.delete(previousSession.key);
    }

    return {
        ok: true,
        bank: acquired.session.items,
        gold: acquired.session.gold,
    };
}

const MAX_USER_SPELLS = 50;

function canonicalizeSpellRecord(record: SpellRecord): SpellRecord {
    const next: SpellRecord = {};

    for (const [idPos, spell] of Object.entries(record)) {
        if (!spell) {
            continue;
        }

        const parsedSlot = Number(idPos);
        const slot =
            Number.isFinite(parsedSlot) && parsedSlot >= 1
                ? Math.min(MAX_USER_SPELLS, parsedSlot)
                : 0;

        if (slot >= 1 && !next[String(slot)]) {
            next[String(slot)] = { idSpell: spell.idSpell };
            continue;
        }

        for (let candidate = 1; candidate <= MAX_USER_SPELLS; candidate += 1) {
            if (!next[String(candidate)]) {
                next[String(candidate)] = { idSpell: spell.idSpell };
                break;
            }
        }
    }

    return next;
}

function serializeSpells(record: SpellRecord): SerializedSpellSlot[] {
    return Object.entries(record).map(([idPos, spell]) => ({
        idPos,
        idSpell: spell.idSpell,
    }));
}

function normalizeSpellRecord(spells: SpellRecord | SerializedSpellSlot[] | undefined): SpellRecord {
    if (!spells) {
        return {};
    }

    if (Array.isArray(spells)) {
        const record = spells.reduce<SpellRecord>((nextRecord, spell, index) => {
            const idPos = typeof spell?.idPos !== "undefined" ? String(spell.idPos) : String(index + 1);

            nextRecord[idPos] = {
                idSpell: spell.idSpell,
            };

            return nextRecord;
        }, {});

        return canonicalizeSpellRecord(record);
    }

    return canonicalizeSpellRecord(spells);
}

async function persistCharacterStorage(user: GameCharacter): Promise<void> {
    await persistCharacterStoragePatch(user, { items: true, bankItems: true });
}

async function persistCharacterItems(user: GameCharacter): Promise<void> {
    await persistCharacterStoragePatch(user, { items: true });
}

async function persistCharacterGold(user: GameCharacter): Promise<void> {
    await persistCharacterStoragePatch(user, { gold: true });
}

async function persistCharacterEconomyState(user: GameCharacter): Promise<void> {
    await persistCharacterStoragePatch(user, { gold: true, items: true });
}

async function persistCharacterStoragePatch(
    user: GameCharacter,
    options: {
        gold?: boolean;
        items?: boolean;
        bankItems?: boolean;
        transmog?: boolean;
    },
): Promise<void> {
    if (!user._id || user.pvpChar) {
        return;
    }

    await queueCharacterPersistence(user._id, async () => {
        const body: Record<string, unknown> = {};

        if (options.gold) {
            body.gold = balance.clampGold(user.gold);
        }

        if (options.items) {
            body.items = serializeInventory(getPersistableInventoryRecord(user));
        }

        if (options.bankItems) {
            body.bankItems = serializeBank(user.bank ?? {});
        }

        if (options.transmog) {
            // Va en el mismo PUT que los ítems: la api lo guarda en una sola
            // transacción y un objeto nunca queda en el inventario y en la
            // transfiguración a la vez.
            body.transmog = require("./transmog").normalizeTransmog(user.transmog);
        }

        if (Object.keys(body).length === 0) {
            return;
        }

        await funct.fetchUrl(`/character_save/${user._id}`, {
            method: "PUT",
            body: JSON.stringify(body),
            headers: {
                "Content-Type": "application/json",
                Authorization: vars.tokenAuth,
            },
        });
    });
}

function buildCharacterSnapshotPayload(
    user: GameCharacter,
    options?: CharacterSnapshotPersistOptions,
): Record<string, unknown> {
    normalizeExperienceFields(user);
    user.gold = balance.clampGold(user.gold);
    user.posX = user.pos.x;
    user.posY = user.pos.y;
    user.spells = normalizeSpellRecord(user.spells);

    const persistedAttrFuerza = user.cooldownFuerza > 0 ? user.bkAttrFuerza : user.attrFuerza;
    const persistedAttrAgilidad = user.cooldownAgilidad > 0 ? user.bkAttrAgilidad : user.attrAgilidad;
    const persistedMap = mapInstanceManager.isInstanceMap(user.map)
        ? (mapInstanceManager.getBaseMapId(user.map) ?? user.map)
        : user.map;
    const {
        connected,
        inv,
        bank,
        pendingMoveTimerId,
        deadWorldActive,
        deadWorldTransitionEndsAt,
        deadWorldTimeoutId,
        pendingReviveCast,
        equipHpBonus,
        equipManaBonus,
        equipVitalsMaxHp,
        equipVitalsMaxMana,
        ...persistableCharacter
    } = user;

    void equipHpBonus;
    void equipManaBonus;
    void equipVitalsMaxHp;
    void equipVitalsMaxMana;

    void connected;
    void inv;
    void bank;
    void pendingMoveTimerId;
    void deadWorldActive;
    void deadWorldTransitionEndsAt;
    void deadWorldTimeoutId;
    void pendingReviveCast;

    return {
        ...persistableCharacter,
        map: persistedMap,
        ...(Object.prototype.hasOwnProperty.call(options ?? {}, "connected") ? { connected: options?.connected } : {}),
        attrFuerza: persistedAttrFuerza,
        attrAgilidad: persistedAttrAgilidad,
        // Los máximos se guardan sin el bono del equipo (set de tier, +maná), que se recalcula al entrar. La vida y el
        // maná actuales se guardan como están, con el bono incluido: recortarlos a la base hacía que al volver a
        // entrar faltara justo lo que da el equipo.
        maxHp: getBaseMaxHp(user),
        maxMana: getBaseMaxMana(user),
        hp: Math.min(safeNumber(user.hp), safeNumber(user.maxHp)),
        mana: Math.min(safeNumber(user.mana), safeNumber(user.maxMana)),
        spells: serializeSpells(user.spells),
        items: serializeInventory(getPersistableInventoryRecord(user)),
        bankItems: serializeBank(user.bank ?? {}),
        updatedAt: new Date(),
    };
}

async function persistCharacterSnapshot(
    user: RuntimeCharacter,
    options?: CharacterSnapshotPersistOptions,
): Promise<void> {
    const runtimeUser = user as GameCharacter;

    if (!runtimeUser._id || runtimeUser.pvpChar) {
        return;
    }

    await queueCharacterPersistence(runtimeUser._id, async () => {
        try {
            require("./woaoProgress").saveProgress(runtimeUser);
            await funct.fetchUrl(`/character_save/${runtimeUser._id}`, {
                method: "PUT",
                body: JSON.stringify(buildCharacterSnapshotPayload(runtimeUser, options)),
                headers: {
                    "Content-Type": "application/json",
                    Authorization: vars.tokenAuth,
                },
            });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);

            // Development seeding can delete/recreate a character while an old
            // runtime session is still finishing its disconnect path.
            if (message === "Character not found") {
                return;
            }

            throw error;
        }
    });
}

async function waitForCharacterPersistence(characterId?: string): Promise<void> {
    if (!characterId) {
        return;
    }

    const pendingPersistence = characterPersistenceQueue.get(characterId);

    if (!pendingPersistence) {
        return;
    }

    await pendingPersistence;
}

async function fetchMarketListings(options?: {
    limit?: number;
    sellerCharacterId?: string;
    includeInactive?: boolean;
    sortPrice?: "recent" | "asc" | "desc";
}) {
    const params = new URLSearchParams();

    if (options?.limit) {
        params.set("limit", String(options.limit));
    }

    if (options?.sellerCharacterId) {
        params.set("sellerCharacterId", options.sellerCharacterId);
    }

    if (options?.includeInactive) {
        params.set("includeInactive", "true");
    }

    if (options?.sortPrice) {
        params.set("sortPrice", options.sortPrice);
    }

    const query = params.toString();
    const result = (await funct.fetchUrl(`/internal/market/listings${query ? `?${query}` : ""}`, {
        headers: {
            Authorization: vars.tokenAuth,
        },
    })) as { listings?: MarketListingSummary[] };

    return result.listings ?? [];
}

async function fetchMarketClaims(characterId: string) {
    const result = (await funct.fetchUrl(`/internal/market/claims/${encodeURIComponent(characterId)}`, {
        headers: {
            Authorization: vars.tokenAuth,
        },
    })) as { claims?: MarketClaimSummary[] };

    return result.claims ?? [];
}

async function fetchAuctionHouseState(characterId: string, browseOptions?: AuctionBrowseOptions) {
    const params = new URLSearchParams();
    params.set("characterId", characterId);

    if (browseOptions?.page) params.set("page", String(browseOptions.page));
    if (browseOptions?.pageSize) params.set("pageSize", String(browseOptions.pageSize));
    if (browseOptions?.search) params.set("search", browseOptions.search);
    if (browseOptions?.category) params.set("category", browseOptions.category);
    if (browseOptions?.minLevel) params.set("minLevel", String(browseOptions.minLevel));
    if (browseOptions?.maxLevel) params.set("maxLevel", String(browseOptions.maxLevel));
    if (browseOptions?.buyoutOnly) params.set("buyoutOnly", "true");

    return (await funct.fetchUrl(`/internal/auction-house/state?${params.toString()}`, {
        headers: {
            Authorization: vars.tokenAuth,
        },
    })) as {
        listings: AuctionListingSummary[];
        myAuctions: AuctionListingSummary[];
        myBids: AuctionListingSummary[];
        claims: AuctionClaimSummary[];
        mails: AuctionMailSummary[];
        totalListings: number;
        unreadMailCount: number;
        config: AuctionHouseUiState["config"];
    };
}

function toMarketUiListing(listing: MarketListingSummary): MarketUiListing {
    const objectData = vars.datObj[listing.itemId] as DataObject | undefined;

    return {
        id: listing.id,
        itemId: listing.itemId,
        sellerName: listing.sellerName,
        itemName: objectData?.name ?? `Item ${listing.itemId}`,
        itemGrhIndex: Number(objectData?.grhIndex ?? 0),
        quantity: listing.quantity,
        price: listing.price,
        status: listing.status,
        expiresAt: listing.expiresAt,
        createdAt: listing.createdAt,
    };
}

function getAuctionItemLevel(objectData: DataObject | undefined): number {
    return Math.max(
        1,
        Math.floor(
            Number(
                (objectData as any)?.minLevel ??
                    (objectData as any)?.nivel ??
                    (objectData as any)?.requiredLevel ??
                    1,
            ) || 1,
        ),
    );
}

function getAuctionItemRarity(objectData: DataObject | undefined): "Comun" | "Raro" | "Epico" {
    const level = getAuctionItemLevel(objectData);

    if (level >= 45) {
        return "Epico";
    }

    if (level >= 25) {
        return "Raro";
    }

    return "Comun";
}

function calculateAuctionMinimumBid(listing: Pick<AuctionListingSummary, "startPrice" | "currentBidAmount">): number {
    const currentBid = Number(listing.currentBidAmount ?? 0);
    if (currentBid <= 0) {
        return listing.startPrice;
    }

    return currentBid + Math.max(1, Math.ceil(currentBid * 0.05));
}

function toAuctionUiListing(listing: AuctionListingSummary, characterId: string): AuctionUiListing {
    const objectData = listing.itemId ? (vars.datObj[listing.itemId] as DataObject | undefined) : undefined;

    return {
        ...listing,
        itemName: objectData?.name ?? (listing.itemId ? `Item ${listing.itemId}` : "Montura"),
        itemGrhIndex: Number(objectData?.grhIndex ?? 0),
        itemObjType: typeof objectData?.objType === "number" ? objectData.objType : null,
        itemLevel: getAuctionItemLevel(objectData),
        itemRarity: getAuctionItemRarity(objectData),
        minimumBid: calculateAuctionMinimumBid(listing),
        isMine: listing.sellerCharacterId === characterId,
        isWinning: listing.currentBidderCharacterId === characterId,
    };
}

function toAuctionUiClaim(claim: AuctionClaimSummary): AuctionUiClaim {
    const objectData = claim.itemId ? (vars.datObj[claim.itemId] as DataObject | undefined) : undefined;

    return {
        ...claim,
        itemName: objectData?.name ?? (claim.itemId ? `Item ${claim.itemId}` : null),
        itemGrhIndex: objectData ? Number(objectData.grhIndex ?? 0) : null,
    };
}

function getMarketListingUnitPrice(listing: Pick<MarketListingSummary, "price" | "quantity">): number {
    if (listing.quantity <= 0) {
        return listing.price;
    }

    return listing.price / listing.quantity;
}

function compareMarketListings(left: MarketListingSummary, right: MarketListingSummary): number {
    const unitPriceDiff = getMarketListingUnitPrice(left) - getMarketListingUnitPrice(right);

    if (unitPriceDiff !== 0) {
        return unitPriceDiff;
    }

    const createdAtDiff = new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();

    if (createdAtDiff !== 0) {
        return createdAtDiff;
    }

    return left.id.localeCompare(right.id);
}

function compareMarketListingGroups(
    left: MarketUiListingGroup,
    right: MarketUiListingGroup,
    sortPrice: MarketBrowseOptions["sortPrice"],
): number {
    if (sortPrice === "asc") {
        const unitPriceDiff = left.minUnitPrice - right.minUnitPrice;

        if (unitPriceDiff !== 0) {
            return unitPriceDiff;
        }
    }

    if (sortPrice === "desc") {
        const unitPriceDiff = right.minUnitPrice - left.minUnitPrice;

        if (unitPriceDiff !== 0) {
            return unitPriceDiff;
        }
    }

    const leftCreatedAt = left.listings[0]?.createdAt ?? "";
    const rightCreatedAt = right.listings[0]?.createdAt ?? "";
    const createdAtDiff = new Date(rightCreatedAt).getTime() - new Date(leftCreatedAt).getTime();

    if (createdAtDiff !== 0) {
        return createdAtDiff;
    }

    return left.itemName.localeCompare(right.itemName);
}

function groupMarketListings(
    listings: MarketListingSummary[],
    browseOptions: MarketBrowseOptions,
): MarketUiListingGroup[] {
    const groupedListings = new Map<number, MarketListingSummary[]>();

    for (const listing of listings) {
        const currentListings = groupedListings.get(listing.itemId);

        if (currentListings) {
            currentListings.push(listing);
            continue;
        }

        groupedListings.set(listing.itemId, [listing]);
    }

    const groups: MarketUiListingGroup[] = [];

    for (const [itemId, itemListings] of groupedListings.entries()) {
        const sortedListings = itemListings.slice().sort(compareMarketListings);
        const firstListing = sortedListings[0];

        if (!firstListing) {
            continue;
        }

        const objectData = vars.datObj[itemId] as DataObject | undefined;
        groups.push({
            itemId,
            itemName: objectData?.name ?? `Item ${itemId}`,
            itemGrhIndex: Number(objectData?.grhIndex ?? 0),
            totalListings: sortedListings.length,
            totalQuantity: sortedListings.reduce((total, listing) => total + listing.quantity, 0),
            minUnitPrice: getMarketListingUnitPrice(firstListing),
            listings: sortedListings.map(toMarketUiListing),
        });
    }

    return groups.sort((left, right) => compareMarketListingGroups(left, right, browseOptions.sortPrice));
}

function toMarketUiClaim(claim: MarketClaimSummary, listingFallback?: MarketListingSummary): MarketUiClaim {
    const resolvedItemId = claim.itemId ?? listingFallback?.itemId ?? null;
    const resolvedItemQuantity = claim.itemQuantity ?? listingFallback?.quantity ?? null;
    const objectData = resolvedItemId
        ? ((vars.datObj[resolvedItemId] as DataObject | undefined) ?? undefined)
        : undefined;

    return {
        id: claim.id,
        claimType: claim.claimType,
        goldAmount: claim.goldAmount,
        itemName: objectData?.name ?? null,
        itemGrhIndex: objectData ? Number(objectData.grhIndex ?? 0) : null,
        itemQuantity: resolvedItemQuantity,
        createdAt: claim.createdAt,
    };
}

function filterMarketListing(listing: MarketListingSummary, browseOptions: MarketBrowseOptions): boolean {
    const objectData = vars.datObj[listing.itemId] as DataObject | undefined;
    const rawSearch = browseOptions.search?.trim().toLowerCase() ?? "";
    const normalizedSearch = rawSearch.length >= 4 ? rawSearch : "";

    if (typeof browseOptions.objType === "number" && objectData?.objType !== browseOptions.objType) {
        return false;
    }

    if (!normalizedSearch) {
        return true;
    }

    const itemName = objectData?.name?.toLowerCase() ?? "";
    return itemName.includes(normalizedSearch);
}

async function persistCharacterSpells(user: GameCharacter): Promise<void> {
    if (!user._id || user.pvpChar) {
        return;
    }

    await funct.fetchUrl(`/character_save/${user._id}/spells`, {
        method: "PUT",
        body: JSON.stringify({
            spells: serializeSpells(user.spells),
        }),
        headers: {
            "Content-Type": "application/json",
            Authorization: vars.tokenAuth,
        },
    });
}

function logCharacterActivity(
    user: ActivityCharacter,
    payload: {
        category: "combat" | "economy" | "progression" | "session";
        action:
            | "character_death"
            | "npc_kill"
            | "bail_paid"
            | "buy_item"
            | "sell_item"
            | "bank_deposit"
            | "bank_withdraw"
            | "bank_reorder"
            | "shared_vault_open"
            | "shared_vault_access_denied"
            | "market_listing_create"
            | "market_listing_cancel"
            | "market_listing_buy"
            | "market_claim"
            | "learn_spell"
            | "character_connect"
            | "character_disconnect";
        itemId?: number | null;
        itemName?: string | null;
        spellId?: number | null;
        spellName?: string | null;
        amount?: number | null;
        goldDelta?: number;
        details?: Record<string, unknown>;
    },
): void {
    if (!user._id || user.pvpChar) {
        return;
    }

    const client = vars.clients[user.id] as RuntimeClient | undefined;

    funct.logCharacterActivity({
        observedAt: new Date().toISOString(),
        accountId: user.idAccount ?? null,
        characterId: user._id,
        characterName: user.nameCharacter,
        clientIp: client ? (socket.getIp(client) ?? null) : null,
        category: payload.category,
        action: payload.action,
        itemId: payload.itemId ?? null,
        itemName: payload.itemName ?? null,
        spellId: payload.spellId ?? null,
        spellName: payload.spellName ?? null,
        amount: payload.amount ?? null,
        goldDelta: payload.goldDelta ?? 0,
        details: payload.details ?? {},
    });
}

function remapEquippedInventorySlots(user: GameCharacter, sourceSlot: number, targetSlot: number): void {
    const slotFields: Array<
        "idItemWeapon" | "idItemBody" | "idItemShield" | "idItemHelmet" | "idItemArrow" | "idItemRing"
    > = ["idItemWeapon", "idItemBody", "idItemShield", "idItemHelmet", "idItemArrow", "idItemRing"];

    for (const field of slotFields) {
        if (Number(user[field]) === sourceSlot) {
            user[field] = targetSlot;
            continue;
        }

        if (Number(user[field]) === targetSlot) {
            user[field] = sourceSlot;
        }
    }
}

function findAvailableRecordSlot(
    record: Record<string, unknown>,
    maxSlot?: number,
): number {
    if (typeof maxSlot === "number") {
        for (let slot = 1; slot <= maxSlot; slot += 1) {
            if (!record[String(slot)]) {
                return slot;
            }
        }

        return 0;
    }

    let nextSlot = 1;
    const usedSlots = Object.keys(record)
        .map((value) => Number(value))
        .sort((left, right) => left - right);

    while (usedSlots[nextSlot - 1] === nextSlot) {
        nextSlot++;
    }

    return nextSlot;
}

function findAvailableSpellSlot(record: SpellRecord): number {
    for (let slot = 1; slot <= MAX_USER_SPELLS; slot += 1) {
        if (!record[String(slot)]) {
            return slot;
        }
    }

    return 0;
}

function addItemToRecord(
    record: InventoryRecord,
    idItem: number,
    cant: number,
    options?: { maxSlots?: number; equipped?: number | boolean; rarity?: number },
): number[] | null {
    if (!Number.isSafeInteger(cant) || cant < 1) {
        return null;
    }

    // Se apilan únicamente el mismo objeto y la misma mejora efectiva.
    const rarity = itemRarity.getItemRarity(idItem, options?.rarity);
    const stackLimit = 10000;
    const matchingSlots: Array<{ idPos: string; available: number }> = [];
    let existingCapacity = 0;

    for (const [idPos, item] of Object.entries(record)) {
        if (
            (typeof options?.maxSlots === "number" &&
                Number(idPos) > options.maxSlots) ||
            !itemRarity.canStackWith(item, idItem, rarity) ||
            item.cant >= 10000
        ) {
            continue;
        }

        const available = 10000 - item.cant;
        matchingSlots.push({ idPos, available });
        existingCapacity += available;
    }

    const maxSlots = options?.maxSlots;
    const slotsNeeded = Math.ceil(Math.max(0, cant - existingCapacity) / stackLimit);

    const occupiedSlots =
        maxSlots === INVENTORY_SLOT_COUNT
            ? countOccupiedInventorySlots(record)
            : Object.keys(record).filter(
                  (slot) =>
                      typeof maxSlots !== "number" || Number(slot) <= maxSlots,
              ).length;

    if (typeof maxSlots === "number" && occupiedSlots + slotsNeeded > maxSlots) {
        return null;
    }

    const affectedSlots: number[] = [];
    let remaining = cant;

    for (const { idPos, available } of matchingSlots) {
        if (remaining <= 0) {
            break;
        }

        const amountToAdd = Math.min(remaining, available);

        if (amountToAdd <= 0) {
            continue;
        }

        record[idPos].cant += amountToAdd;
        affectedSlots.push(Number(idPos));
        remaining -= amountToAdd;
    }

    while (remaining > 0) {
        const idPos = findAvailableRecordSlot(record, maxSlots);
        if (!idPos) {
            return null;
        }
        const amountToAdd = Math.min(remaining, stackLimit);

        record[idPos] = {
            idItem,
            cant: amountToAdd,
            equipped: options?.equipped ?? 0,
            ...(rarity > 0 ? { rarity } : {}),
        };
        affectedSlots.push(idPos);
        remaining -= amountToAdd;
    }

    return affectedSlots;
}

/**
 * [Game description]
 */
function Game(this: GameApi) {
    const getFloorItemsRegistry = (): Record<string, FloorItemRegistryEntry> => {
        if (!vars.floorItems || typeof vars.floorItems !== "object") {
            vars.floorItems = {};
        }

        return vars.floorItems as Record<string, FloorItemRegistryEntry>;
    };

    const unregisterDroppedFloorItem = (idMap: number, pos: Position) => {
        delete getFloorItemsRegistry()[getFloorItemRegistryKey(idMap, pos)];
    };

    const hasLegalOccupancy = (
        x: number,
        y: number,
        idMapa: number,
        aguaValida: boolean,
        ignoreOccupantId?: EntityId,
    ) => {
        if (x < 1 || y < 1 || x > 100 || y > 100) {
            return false;
        }

        const occupantId = vars.mapData[idMapa]?.[y]?.[x]?.id ?? 0;
        const hasOccupant = Boolean(occupantId) && !isSameEntityId(occupantId, ignoreOccupantId);
        const tile = vars.mapa[idMapa]?.[y]?.[x];
        const graphicLayer1 = tile?.graphics?.[1] ?? 0;
        const graphicLayer2 = tile?.graphics?.[2] ?? 0;
        const isWaterTile = isWaterTileGraphics(graphicLayer1, graphicLayer2);

        if (aguaValida) {
            return isWaterTile && !tile?.blocked && !hasOccupant;
        }

        return !isWaterTile && !tile?.blocked && !hasOccupant;
    };

    // Mundo continuo: los NPC no cambian de mapa ni pisan las franjas de exits
    // del borde. Si pudieran pararse ahí quedarían dibujados "dentro" del mapa
    // vecino, y una criatura arrastrada hasta el borde seguiría al jugador de
    // mapa en mapa.
    const hasLegalNpcMovement = (x: number, y: number, idMapa: number, aguaValida: boolean, tierraInvalida = false) => {
        if (x < 1 || y < 1 || x > 100 || y > 100) {
            return false;
        }

        const hasOccupant = Boolean(vars.mapData[idMapa]?.[y]?.[x]?.id);
        const tile = vars.mapa[idMapa]?.[y]?.[x];

        if (typeof tile?.tileExit !== "undefined") {
            return false;
        }
        // Trigger 2 (POSINVALIDA): pozos y lava de las mazmorras.
        if (Number(tile?.trigger ?? 0) === 2) {
            return false;
        }
        const graphicLayer1 = tile?.graphics?.[1] ?? 0;
        const graphicLayer2 = tile?.graphics?.[2] ?? 0;
        const isWaterTile = isWaterTileGraphics(graphicLayer1, graphicLayer2);

        if (aguaValida && tierraInvalida) {
            return !hasOccupant && isWaterTile && !tile?.blocked;
        }

        if (aguaValida) {
            return !hasOccupant && (isWaterTile || !tile?.blocked);
        }

        return !isWaterTile && !tile?.blocked && !hasOccupant;
    };

    const hasLegalNpcRespawn = (x: number, y: number, idMapa: number, aguaValida: boolean, tierraInvalida = false) => {
        if (x < 1 || y < 1 || x > 100 || y > 100) {
            return false;
        }

        const hasOccupant = Boolean(vars.mapData[idMapa]?.[y]?.[x]?.id);
        const tile = vars.mapa[idMapa]?.[y]?.[x];

        if (typeof tile?.tileExit !== "undefined") {
            return false;
        }
        const graphicLayer1 = tile?.graphics?.[1] ?? 0;
        const graphicLayer2 = tile?.graphics?.[2] ?? 0;
        const isWaterTile = isWaterTileGraphics(graphicLayer1, graphicLayer2);

        if (aguaValida && tierraInvalida) {
            return !hasOccupant && isWaterTile && !tile?.blocked;
        }

        if (aguaValida) {
            return !hasOccupant && (isWaterTile || !tile?.blocked);
        }

        return !isWaterTile && !tile?.blocked && !hasOccupant;
    };

    const hasLegalInitialNpcSpawn = (
        x: number,
        y: number,
        idMapa: number,
        aguaValida: boolean,
        movement: number,
        tierraInvalida = false,
    ) => {
        if (x < 1 || y < 1 || x > 100 || y > 100) {
            return false;
        }

        const hasOccupant = Boolean(vars.mapData[idMapa]?.[y]?.[x]?.id);
        const tile = vars.mapa[idMapa]?.[y]?.[x];
        const graphicLayer1 = tile?.graphics?.[1] ?? 0;
        const graphicLayer2 = tile?.graphics?.[2] ?? 0;
        const isWaterTile = isWaterTileGraphics(graphicLayer1, graphicLayer2);
        const allowBlockedTile = movement !== 3;

        if (aguaValida && tierraInvalida) {
            return !hasOccupant && isWaterTile && (allowBlockedTile || !tile?.blocked);
        }

        if (aguaValida) {
            return !hasOccupant && (isWaterTile || allowBlockedTile || !tile?.blocked);
        }

        return !isWaterTile && !hasOccupant && (allowBlockedTile || !tile?.blocked);
    };

    const findRespawnPosition = (
        map: number,
        aguaValida: boolean,
        useNpcRules = false,
        tierraInvalida = false,
    ): RespawnPosition | null => {
        for (let y = 1; y <= 100; y++) {
            for (let x = 1; x <= 100; x++) {
                const isValid = useNpcRules
                    ? game.validPosRespawnNpc({ x, y }, map, aguaValida, tierraInvalida)
                    : game.validPosRespawn({ x, y }, map, aguaValida);

                if (isValid) {
                    return {
                        posNewX: x,
                        posNewY: y,
                    };
                }
            }
        }

        return null;
    };

    /**
     * [legalPos Permite saber si hay bloqueos o agua en determinada posición]
     * @param  {number} x          [description]
     * @param  {number} y          [description]
     * @param  {number} idMapa     [description]
     * @param  {boolean} aguaValida [description]
     * @return {Boolean}            [description]
     */
    this.legalPos = function (
        x: number,
        y: number,
        idMapa: number,
        aguaValida: boolean,
        ignoreOccupantId?: EntityId,
    ): boolean {
        try {
            return hasLegalOccupancy(x, y, idMapa, aguaValida, ignoreOccupantId);
        } catch (err) {
            funct.dumpError(err);
            return false;
        }
    };

    this.legalPosNpc = function (
        x: number,
        y: number,
        idMapa: number,
        aguaValida: boolean,
        tierraInvalida = false,
    ): boolean {
        try {
            return hasLegalNpcMovement(x, y, idMapa, aguaValida, tierraInvalida);
        } catch (err) {
            funct.dumpError(err);
            return false;
        }
    };

    this.findDropPosition = function (
        idMap: number,
        origin: Position,
        ignoreOccupantId?: EntityId,
        options?: DropPositionOptions,
    ): Position | undefined {
        try {
            return findNearestDropPosition(idMap, origin, {
                ...options,
                ignoreOccupantId,
            });
        } catch (err) {
            funct.dumpError(err);
            return;
        }
    };

    /**
     * [hayAgua Permite saber si hay agua en determinada posición]
     * @param  {number} idMap [description]
     * @param  {object} pos   [description]
     * @return {Boolean}       [description]
     */
    this.hayAgua = function (idMap: number, pos: Position) {
        const graphicLayer1 = vars.mapa[idMap]?.[pos.y]?.[pos.x]?.graphics?.[1] ?? 0;
        const graphicLayer2 = vars.mapa[idMap]?.[pos.y]?.[pos.x]?.graphics?.[2] ?? 0;

        if (isWaterTileGraphics(graphicLayer1, graphicLayer2)) {
            return true;
        } else {
            return false;
        }
    };

    /**
     * [isBlocked Permite saber si está bloqueada determinada posición]
     * @param  {number}  idMap [description]
     * @param  {object}  pos   [description]
     * @return {Boolean}       [description]
     */
    this.isBlocked = function (idMap: number, pos: Position): boolean {
        try {
            if (vars.mapa[idMap][pos.y][pos.x].blocked) {
                return true;
            } else {
                return false;
            }
        } catch (err) {
            funct.dumpError(err);
            return false;
        }
    };

    /**
     * [getName Devuelve el nombre del usuario o npc]
     * @param  {number} id [description]
     * @return {String}    [description]
     */
    this.getName = function (id: EntityId) {
        try {
            let pjSelected = vars.personajes[id];

            if (!pjSelected) {
                pjSelected = vars.npcs[id];
            }

            return pjSelected.nameCharacter;
        } catch (err) {
            funct.dumpError(err);
        }
    };

    /**
     * [useItem Acción de usar items]
     * @param  {object} ws    [description]
     * @param  {number} idPos [description]
     * @return {}       [description]
     */
    this.useItem = async (ws: RuntimeClient, idPos: number | string): Promise<void> => {
        try {
            const clientId = ws.id!;
            const user = vars.personajes[clientId] as GameCharacter;
            const now = Date.now();

            if (user.useObj.usos >= 20) {
                user.useObj.usos = 0;
                user.useObj.startTimer = +Date.now();
            }

            user.useObj.usos++;

            const nextUseItemAt = user.nextUseItemAt ?? 0;
            const nextUseItemAfterMeleeAt = user.nextUseItemAfterMeleeAt ?? 0;

            if (nextUseItemAt > now) {
                return;
            }

            if (nextUseItemAfterMeleeAt > now) {
                return;
            }

            user.nextUseItemAt = now + vars.timing.actionCooldowns.useItemMs;

            if (user.meditar) {
                handleProtocol.console("Debes dejar de meditar para realizar esta acción.", "white", 0, 0, ws);
                return;
            }

            const item = user.inv[idPos];

            if (!item) {
                return;
            }

            const idItem = item.idItem;

            const obj = vars.datObj[idItem];

            if (!obj) {
                return;
            }

            if (isItemBlockedByClass(user, obj, idItem)) {
                handleProtocol.console("Tu clase no puede usar ese item.", "white", 0, 0, ws);
                return;
            }

            if (obj.newbie && !isNewbieCharacter(user)) {
                handleProtocol.console("Solo los personajes newbie pueden usar este item.", "white", 0, 0, ws);
                return;
            }

            if (obj.eventOnly === "HUNTERS_GAME" && !user.huntersGame) {
                handleProtocol.console("Este item solo se puede usar en Hunters Game.", "white", 0, 0, ws);
                return;
            }

            if (user.dead && obj.objType !== vars.objType.barcos) {
                handleProtocol.console("Los muertos no pueden usar items.", "white", 0, 0, ws);
                return;
            }

            switch (safeNumber(obj.objetoEspecial)) {
                case 50: {
                    if (!isStaffUser(user) && !isClass(user, vars.clases.mago)) {
                        handleProtocol.console("Solo los Magos pueden usar este objeto.", "white", 0, 0, ws);
                        return;
                    }

                    if (!hasEquippedWeaponItem(user, 842)) {
                        handleProtocol.console("No tienes equipado el objeto.", "white", 0, 0, ws);
                        return;
                    }

                    const recoveredMana = Math.max(1, Math.floor((safeNumber(user.maxMana) * 10) / 100));
                    user.mana = Math.min(safeNumber(user.maxMana), safeNumber(user.mana) + recoveredMana);
                    handleProtocol.updateMana(user.mana, ws);
                    game.loopArea(ws, function (client: AreaTarget) {
                        if (!client.isNpc && canReceiveCharacterEvent(client.id, user.id)) {
                            handleProtocol.playSound(user.id, 47, vars.clients[client.id]);
                        }
                    });
                    return;
                }
                case 51: {
                    if (
                        !isStaffUser(user) &&
                        !isClass(user, vars.clases.mago) &&
                        !isClass(user, vars.clases.clerigo)
                    ) {
                        handleProtocol.console("Solo los Clerigos o Magos pueden usar este objeto.", "white", 0, 0, ws);
                        return;
                    }

                    user.hp = Math.min(safeNumber(user.maxHp), safeNumber(user.hp) + 50);
                    handleProtocol.updateHP(user.hp, ws);
                    game.loopArea(ws, function (client: AreaTarget) {
                        if (!client.isNpc && canReceiveCharacterEvent(client.id, user.id)) {
                            handleProtocol.playSound(user.id, 47, vars.clients[client.id]);
                        }
                    });
                    return;
                }
                case 52: {
                    if (!hasEquippedWeaponItem(user, 840)) {
                        handleProtocol.console("No tienes equipado el objeto.", "white", 0, 0, ws);
                        return;
                    }

                    ensureSurvivalVitals(user as unknown as Record<string, unknown>);
                    user.hambre = Math.min(safeNumber(user.maxHambre), safeNumber(user.hambre) + 50);
                    user.sed = Math.min(safeNumber(user.maxSed), safeNumber(user.sed) + 50);
                    sendSelfVitals(user as unknown as Record<string, unknown>, ws);
                    game.loopArea(ws, function (client: AreaTarget) {
                        if (!client.isNpc && canReceiveCharacterEvent(client.id, user.id)) {
                            handleProtocol.playSound(user.id, 47, vars.clients[client.id]);
                        }
                    });
                    return;
                }
            }

            switch (obj.objType) {
                case vars.objType.pociones: {
                    //Pociones
                    let consumido = false;

                    if (obj.tipoPocion == vars.typePociones.vida) {
                        if (user.hp < user.maxHp) {
                            const recoveredHp = getHealthPotionRecovery(
                                user.maxHp,
                                funct.randomIntFromInterval(obj.minModificador, obj.maxModificador),
                                Number(obj.porcentaje ?? 0),
                            );

                            user.hp += recoveredHp;

                            if (user.hp > user.maxHp) {
                                user.hp = user.maxHp;
                            }

                            handleProtocol.updateHP(user.hp, ws);
                        }

                        consumido = true;
                    } else if (obj.tipoPocion == vars.typePociones.mana) {
                        if (user.mana < user.maxMana) {
                            const recoveredMana = getManaPotionRecovery(
                                user.maxMana,
                                user.level,
                                funct.randomIntFromInterval(obj.minModificador, obj.maxModificador),
                                Number(obj.porcentaje ?? 0),
                            );

                            user.mana += recoveredMana;

                            if (user.mana > user.maxMana) {
                                user.mana = user.maxMana;
                            }

                            handleProtocol.updateMana(user.mana, ws);
                        }

                        consumido = true;
                    } else if (obj.tipoPocion == vars.typePociones.agilidad) {
                        refreshAgilityBuff(user, obj.minModificador, obj.maxModificador, ws);
                        consumido = true;
                    } else if (obj.tipoPocion == vars.typePociones.fuerza) {
                        refreshStrengthBuff(user, obj.minModificador, obj.maxModificador, ws);
                        consumido = true;
                    }

                    if (!consumido) {
                        handleProtocol.console("Este item todavía no tiene un efecto implementado.", "white", 0, 0, ws);
                        return;
                    }

                    game.quitarUserInvItem(clientId, idPos, 1);
                    await persistCharacterItems(user);

                    if (isAdminSummonedBot(user)) {
                        broadcastCharacterVitalsDelta(user);
                    }

                    game.loopArea(ws, function (client: AreaTarget) {
                        if (!client.isNpc) {
                            if (!canReceiveCharacterEvent(client.id, user.id)) {
                                return;
                            }

                            handleProtocol.playSound(user.id, vars.arSounds.SND_BEBER, vars.clients[client.id]);
                        }
                    });
                    break;
                }
                case vars.objType.comida:
                case vars.objType.bebidas: {
                    ensureSurvivalVitals(user as unknown as Record<string, unknown>);
                    if (obj.objType === vars.objType.comida) {
                        const restored = Math.max(
                            1,
                            Number(obj.minHam ?? obj.maxHam ?? 25),
                        );
                        user.hambre = Math.min(
                            Number(user.maxHambre ?? SURVIVAL_HAMBRE_MAX),
                            Number(user.hambre ?? 0) + restored,
                        );
                    } else {
                        const restored = Math.max(
                            1,
                            Number(obj.minAgu ?? obj.minSed ?? obj.maxSed ?? 25),
                        );
                        user.sed = Math.min(
                            Number(user.maxSed ?? SURVIVAL_SED_MAX),
                            Number(user.sed ?? 0) + restored,
                        );
                    }
                    sendSelfVitals(user as unknown as Record<string, unknown>, ws);
                    game.quitarUserInvItem(clientId, idPos, 1);
                    await persistCharacterItems(user);

                    const consumeSound =
                        obj.objType === vars.objType.comida
                            ? vars.arSounds.SND_COMIDA
                            : vars.arSounds.SND_BEBER;

                    game.loopArea(ws, function (client: AreaTarget) {
                        if (!client.isNpc) {
                            if (!canReceiveCharacterEvent(client.id, user.id)) {
                                return;
                            }

                            handleProtocol.playSound(user.id, consumeSound, vars.clients[client.id]);
                        }
                    });
                    break;
                }
                case HOBBIT_CLOAK_OBJECT_TYPE: {
                    if (!user.invisibleSpell && safeZone.isInvisibilityBlockedMap(user.map)) {
                        handleProtocol.console(safeZone.INVISIBILITY_BLOCKED_MESSAGE, "white", 0, 0, ws);
                        return;
                    }

                    if (user.morphBody || user.mounted || user.navegando) {
                        handleProtocol.console("No puedes usar la Capa Hobbit transformado, montado o navegando.", "white", 0, 0, ws);
                        return;
                    }

                    if (!user.invisibleSpell && !elementalEffects.canBecomeInvisible(user)) {
                        handleProtocol.console("Durante la Evasión de viento no puedes hacerte invisible.", "white", 0, 0, ws);
                        return;
                    }

                    setSpellInvisibility(clientId, !user.invisibleSpell);
                    handleProtocol.console(
                        user.invisibleSpell ? "Te ocultas bajo la Capa Hobbit." : "Te quitas la Capa Hobbit.",
                        "white",
                        0,
                        0,
                        ws,
                    );
                    break;
                }
                case CRAFTING_RECIPE_OBJECT_TYPE:
                    if (await crafting.handleRecipeItemUse(ws, idPos, idItem)) {
                        break;
                    }
                    return;
                case vars.objType.pergaminos:
                    user.spells = normalizeSpellRecord(user.spells);

                    if (
                        user.idClase === vars.clases.guerrero ||
                        user.idClase === vars.clases.cazador ||
                        !user.maxMana
                    ) {
                        handleProtocol.console("Tu clase no puede aprender este hechizo.", "white", 0, 0, ws);
                        return;
                    }

                    if (!vars.datSpell[obj.spellIndex]) {
                        handleProtocol.console("Este pergamino ya no enseña ningún hechizo.", "white", 0, 0, ws);
                        return;
                    }

                    let spellAprendido = false;

                    for (const spell of Object.values(user.spells)) {
                        if (spell.idSpell == obj.spellIndex) {
                            spellAprendido = true;
                        }
                    }

                    if (spellAprendido) {
                        handleProtocol.console("Este hechizo ya lo has aprendido.", "white", 0, 0, ws);
                    } else {
                        const idPosFinal = findAvailableSpellSlot(user.spells);

                        if (idPosFinal < 1) {
                            handleProtocol.console(
                                "No tienes espacio para más hechizos.",
                                "white",
                                0,
                                0,
                                ws,
                            );
                            return;
                        }

                        user.spells[idPosFinal] = {
                            idSpell: obj.spellIndex,
                        };

                        const tmpSpells: Array<{
                            idPos: string;
                            idSpell: number;
                        }> = [];
                        Object.keys(user.spells).map((idPos: string) => {
                            tmpSpells.push({
                                idPos: idPos,
                                idSpell: user.spells[idPos].idSpell,
                            });
                        });

                        const bodyPersonaje = {
                            spells: tmpSpells,
                        };

                        await funct.fetchUrl(`/character_save/${user._id}/spells`, {
                            method: "PUT",
                            body: JSON.stringify(bodyPersonaje),
                            headers: {
                                "Content-Type": "application/json",
                                Authorization: vars.tokenAuth,
                            },
                        });

                        const learnedSpell = vars.datSpell[obj.spellIndex] as { name?: string } | undefined;
                        logCharacterActivity(user, {
                            category: "progression",
                            action: "learn_spell",
                            itemId: idItem,
                            itemName: obj.name,
                            spellId: obj.spellIndex,
                            spellName: learnedSpell?.name ?? null,
                            amount: 1,
                            details: {
                                inventorySlot: Number(idPos),
                                spellSlot: Number(idPosFinal),
                            },
                        });

                        handleProtocol.aprenderSpell(clientId, idPosFinal);
                        game.quitarUserInvItem(clientId, idPos, 1);
                        await persistCharacterItems(user);
                    }

                    break;
                case vars.objType.barcos:
                    game.navegar(clientId, idItem);
                    break;
                case vars.objType.huevos: {
                    const mounts = require("./mounts") as typeof import("./mounts");
                    const result = mounts.hatchMountEgg(user, idItem);
                    handleProtocol.console(result.message, result.ok ? "#E69500" : "white", 1, 0, ws);

                    if (!result.ok) {
                        return;
                    }

                    game.quitarUserInvItem(clientId, idPos, 1);
                    await persistCharacterItems(user);
                    mounts.sendMountState(String(clientId));
                    break;
                }
                case vars.objType.mascotas:
                    game.useMount(clientId, idItem);
                    break;
                case vars.objType.teleport: {
                    const mapChangeDeniedMessage = getPvpMapChangeDeniedMessage(user);

                    if (mapChangeDeniedMessage) {
                        handleProtocol.console(mapChangeDeniedMessage, "white", 0, 0, ws);
                        return;
                    }

                    const destination = getTravelTicketDestination(obj);

                    if (!destination) {
                        handleProtocol.console("Este item todavía no tiene un destino configurado.", "white", 0, 0, ws);
                        return;
                    }

                    const nearbyMerchant = findNearbyMerchantNpcSellingItem(user, idItem);

                    if (!nearbyMerchant) {
                        handleProtocol.console(
                            "Debes estar cerca del NPC del puerto que vende este pasaje para usarlo.",
                            "white",
                            0,
                            0,
                            ws,
                        );
                        return;
                    }

                    game.quitarUserInvItem(clientId, idPos, 1);
                    await persistCharacterItems(user);

                    if (isAdminSummonedBot(user)) {
                        broadcastCharacterVitalsDelta(user);
                    }

                    game.telep(ws, destination.map, destination.x, destination.y, `pasaje:${idItem}`);
                    break;
                }
                default:
                    if (fishing.handleRodUse(ws, idPos)) {
                        break;
                    }

                    if (harvesting.handleToolUse(ws, idPos)) {
                        break;
                    }

                    if (crafting.handleToolUse(ws, idPos)) {
                        break;
                    }

                    if (smelting.handleMineralUse(ws, idPos)) {
                        break;
                    }
            }
        } catch (err) {
            funct.dumpError(err);
        }
    };

    this.processBleedTick = processBleedTick;
    this.processElementalTick = processElementalTick;

    this.processAdminSummonedBotTick = function (now: number) {
        try {
            for (const entry of Object.values(vars.personajes as RuntimeCharacters)) {
                const adminBot = entry as GameCharacter | undefined;

                if (!adminBot || !isAdminSummonedBot(adminBot) || adminBot.cerrado || !adminBot.connected) {
                    continue;
                }

                if (!adminBot.dead) {
                    enforceAdminSummonedBotMaxBuffs(adminBot, now);
                }

                if (adminBot.dead || Number(adminBot.hp ?? 0) >= Number(adminBot.maxHp ?? 0)) {
                    continue;
                }

                if ((adminBot.nextUseItemAt ?? 0) > now || (adminBot.nextUseItemAfterMeleeAt ?? 0) > now) {
                    continue;
                }

                const potionSlot = findFirstHealthPotionSlot(adminBot);

                if (!potionSlot) {
                    continue;
                }

                const potionItem = getInventoryItem(adminBot, potionSlot);
                const potionData = potionItem ? vars.datObj[potionItem.idItem] : null;

                if (
                    !potionItem ||
                    !potionData ||
                    potionData.objType !== vars.objType.pociones ||
                    potionData.tipoPocion !== vars.typePociones.vida
                ) {
                    continue;
                }

                adminBot.nextUseItemAt = now + vars.timing.actionCooldowns.useItemMs;
                adminBot.hp = Math.min(
                    Number(adminBot.maxHp ?? 0),
                    Number(adminBot.hp ?? 0) +
                        getHealthPotionRecovery(
                            Number(adminBot.maxHp ?? 0),
                            funct.randomIntFromInterval(potionData.minModificador, potionData.maxModificador),
                            Number(potionData.porcentaje ?? 0),
                        ),
                );

                game.quitarUserInvItem(adminBot.id, potionSlot, 1);

                withUserClient(adminBot.id, (targetClient) => {
                    handleProtocol.updateHP(adminBot.hp, targetClient);
                });

                broadcastCharacterVitalsDelta(adminBot);

                game.loopAreaPos(adminBot.map, adminBot.pos, function (target: GameCharacter) {
                    withUserClient(target.id, (targetClient) => {
                        if (!canReceiveCharacterEvent(target.id, adminBot.id)) {
                            return;
                        }

                        handleProtocol.playSound(adminBot.id, vars.arSounds.SND_BEBER, targetClient);
                    });
                });
            }
        } catch (err) {
            funct.dumpError(err);
        }
    };

    /**
     * [agarrarItem Acción de agarrar item]
     * @param  {object} ws [description]
     * @return {}    [description]
     */
    this.agarrarItem = async function (ws: RuntimeClient) {
        try {
            const clientId = ws.id!;
            const user = vars.personajes[clientId] as GameCharacter;

            if (!user) {
                return;
            }

            if (user.dead) {
                handleProtocol.console("Los muertos no pueden agarrar items.", "white", 0, 0, ws);
                return;
            }

            if (user.huntersGame) {
                handleProtocol.console("En Hunters Game solo puedes obtener items desde cofres del evento.", "white", 0, 0, ws);
                return;
            }

            if (game.hayObj(user.map, user.pos)) {
                const item = game.objMap(user.map, user.pos)!;
                const datObj = vars.datObj[item.objIndex];

                if (!datObj) {
                    handleProtocol.console(`Objeto ${item.objIndex} no esta definido.`, "white", 0, 0, ws);
                    return;
                }

                const isDroppedItem = isDroppedFloorItem(item);

                // Some fixed map props use agarrable=1 as a guard against being lifted.
                // Runtime drops are explicitly marked with cleanupSource and must remain pickupable.
                if (!isDroppedItem && datObj.agarrable && Number(user.privileges ?? 0) < 1) {
                    return;
                }

                if (datObj.objType == vars.objType.dinero) {
                    user.gold = balance.clampGold(user.gold + item.amount);

                    handleProtocol.actGold(user.gold, ws);
                } else {
                    const slots = addItemToRecord(user.inv, item.objIndex, item.amount, {
                        maxSlots: 21,
                        equipped: 0,
                        rarity: item.rarity,
                    });

                    if (slots == null) {
                        handleProtocol.console("Tienes el inventario lleno.", "white", 0, 0, ws);
                        return;
                    }

                    for (const slot of slots) {
                        handleProtocol.agregarUserInvItem(clientId, slot, ws);
                    }
                }

                unregisterDroppedFloorItem(user.map, user.pos);
                delete vars.mapa[user.map][user.pos.y][user.pos.x].objInfo;

                if (isDroppedItem) {
                    notifyFloorItemRemoved(user.map, { x: user.pos.x, y: user.pos.y });
                } else {
                    game.loopAreaPos(user.map, user.pos, function (target: GameCharacter) {
                        handleProtocol.deleteItem(user.map, user.pos, vars.clients[target.id]);
                    });
                }

                if (datObj.objType == vars.objType.dinero) {
                    await persistCharacterGold(user);
                } else {
                    await persistCharacterItems(user);
                }
            }
        } catch (err) {
            funct.dumpError(err);
        }
    };

    /**
     * [putItemToInv Acción de meter item en inventario]
     * @param  {number} idUser [description]
     * @param  {number} idItem [description]
     * @param  {number} cant   [description]
     * @return {}        [description]
     */
    this.putItemToInv = function (idUser: EntityId, idItem: number, cant: number, rarity = 0) {
        try {
            const user = getCharacterById(idUser);

            if (!user) {
                return;
            }

            if (!Number.isFinite(cant) || cant < 1) {
                return;
            }

            const datObj = vars.datObj[idItem];

            if (!datObj) {
                return;
            }

            if (datObj.objType == vars.objType.dinero) {
                user.gold = balance.clampGold(user.gold + cant);

                withUserClient(idUser, (userClient) => {
                    handleProtocol.actGold(user.gold, userClient);
                });
            } else {
                const slots = addItemToRecord(user.inv, idItem, cant, {
                    maxSlots: 21,
                    equipped: 0,
                    rarity,
                });

                if (slots == null) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console("Tienes el inventario lleno.", "white", 0, 0, userClient);
                    });
                    return;
                }

                withUserClient(idUser, (userClient) => {
                    for (const slot of slots) {
                        handleProtocol.agregarUserInvItem(idUser, slot, userClient);
                    }
                });
            }
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    this.placeDroppedFloorItem = function (idMap: number, pos: Position, idItem: number, amount: number, rarity = 0) {
        const tile = vars.mapa[idMap]?.[pos.y]?.[pos.x];

        if (!tile) {
            return;
        }

        const effectiveRarity = itemRarity.getItemRarity(idItem, rarity);
        tile.objInfo = {
            objIndex: idItem,
            amount,
            ...(effectiveRarity > 0 ? { rarity: effectiveRarity } : {}),
            cleanupSource: FLOOR_ITEM_CLEANUP_SOURCE,
            cleanupRegisteredAt: Date.now(),
        };

        getFloorItemsRegistry()[getFloorItemRegistryKey(idMap, pos)] = {
            mapId: idMap,
            pos: {
                x: pos.x,
                y: pos.y,
            },
        };
    };

    this.renderDroppedFloorItem = function (idMap: number, pos: Position, idItem: number) {
        game.loopAreaPos(idMap, pos, function (target: GameCharacter) {
            withUserClient(target.id, (targetClient) => {
                handleProtocol.renderItem(idItem, idMap, pos, targetClient);
            });
        });
    };

    this.cleanupDroppedFloorItems = async function (batchSize = 200) {
        const registry = getFloorItemsRegistry();
        const entries = Object.entries(registry) as Array<[string, FloorItemRegistryEntry]>;
        let removed = 0;

        for (let index = 0; index < entries.length; index++) {
            const [registryKey, entry] = entries[index];
            const tile = vars.mapa[entry.mapId]?.[entry.pos.y]?.[entry.pos.x];

            if (!isDroppedFloorItem(tile?.objInfo)) {
                delete registry[registryKey];
                continue;
            }

            delete tile.objInfo;
            delete registry[registryKey];
            removed++;

            notifyFloorItemRemoved(entry.mapId, entry.pos);

            if ((index + 1) % Math.max(1, batchSize) === 0) {
                await new Promise<void>((resolve) => {
                    setImmediate(resolve);
                });
            }
        }

        return removed;
    };

    this.cleanupDroppedFloorItemsInMap = async function (idMap: number, batchSize = 200) {
        const registry = getFloorItemsRegistry();
        const entries = Object.entries(registry) as Array<[string, FloorItemRegistryEntry]>;
        let removed = 0;

        for (let index = 0; index < entries.length; index++) {
            const [registryKey, entry] = entries[index];

            if (entry.mapId !== idMap) {
                continue;
            }

            const tile = vars.mapa[entry.mapId]?.[entry.pos.y]?.[entry.pos.x];

            if (!isDroppedFloorItem(tile?.objInfo)) {
                delete registry[registryKey];
                continue;
            }

            delete tile.objInfo;
            delete registry[registryKey];
            removed++;

            notifyFloorItemRemoved(entry.mapId, entry.pos);

            if (removed % Math.max(1, batchSize) === 0) {
                await new Promise<void>((resolve) => {
                    setImmediate(resolve);
                });
            }
        }

        return removed;
    };

    this.persistCharacterItemsById = async function (idUser: EntityId) {
        const user = vars.personajes[idUser] as GameCharacter | undefined;

        if (!user) {
            return;
        }

        await persistCharacterItems(user);
    };

    this.persistCharacterItemsAndTransmogById = async function (idUser: EntityId) {
        const user = vars.personajes[idUser] as GameCharacter | undefined;

        if (!user) {
            return;
        }

        await persistCharacterStoragePatch(user, { items: true, transmog: true });
    };

    /**
     * [tirarItem Acción de tirar item]
     * @param  {object} ws    [description]
     * @param  {number} idPos [description]
     * @param  {number} cant  [description]
     * @return {}       [description]
     */
    this.tirarItem = async function (ws: RuntimeClient, idPos: number | string, cant: number) {
        try {
            if (!ws || typeof ws.id === "undefined") {
                return;
            }

            const clientId = ws.id;
            const user = vars.personajes[clientId] as GameCharacter | undefined;

            if (!user) {
                return;
            }

            if (user.dead) {
                handleProtocol.console("Los muertos no pueden tirar items.", "white", 0, 0, ws);
                return;
            }

            if (user.huntersGame) {
                handleProtocol.console("No puedes tirar items dentro de Hunters Game.", "white", 0, 0, ws);
                return;
            }

            if (!isInventorySlot(idPos)) {
                return;
            }

            const item = user.inv[idPos];

            if (cant < 1) {
                return;
            }

            if (!item) {
                return;
            }

            const idItem = item.idItem;

            if (isBoundMountItem(idItem)) {
                handleProtocol.console("No puedes tirar items de montura.", "white", 0, 0, ws);
                return;
            }

            if (item.equipped) {
                handleProtocol.console("Debes desequipar el item para poder tirarlo.", "white", 0, 0, ws);
                return;
            }

            if (user.navegando && vars.datObj[idItem].objType === vars.objType.barcos) {
                handleProtocol.console("No puedes tirar la barca mientras estas navegando.", "white", 0, 0, ws);
                return;
            }

            if (vars.datObj[idItem].newbie || user.pvpChar || vars.datObj[idItem].eventOnly === "HUNTERS_GAME") {
                handleProtocol.console("No puedes tirar este item.", "white", 0, 0, ws);
                return;
            }

            if (isJailTile(user)) {
                handleProtocol.console("No puedes tirar items en la carcel.", "white", 0, 0, ws);
                return;
            }

            if (cant > item.cant) {
                cant = item.cant;
            }

            const tmpPos = game.findDropPosition(user.map, user.pos, clientId, {
                maxRadius: 0,
            });

            if (!tmpPos) {
                console.log("<<<>>> NO HAY LUGAR EN EL PISO MAPA:" + user.map);
                handleProtocol.console("No hay lugar en el piso.", "white", 0, 0, ws);
                return;
            }

            const droppedRarity = itemRarity.getItemRarity(idItem, item.rarity);
            game.quitarUserInvItem(clientId, idPos, cant);

            game.placeDroppedFloorItem(user.map, tmpPos, idItem, cant, droppedRarity);

            game.loopAreaPos(user.map, tmpPos, function (target: GameCharacter) {
                withUserClient(target.id, (targetClient) => {
                    handleProtocol.renderItem(idItem, user.map, tmpPos, targetClient);
                });
            });

            await persistCharacterItems(user);
        } catch (err) {
            funct.dumpError(err);
        }
    };

    this.reorderInventoryItem = async function (
        idUser: EntityId,
        sourceSlot: number,
        targetSlot: number,
    ): Promise<void> {
        const user = getCharacterById(idUser);
        const client = getClientById(idUser);

        if (!user || !client) {
            return;
        }

        if (
            !Number.isInteger(sourceSlot) ||
            !Number.isInteger(targetSlot) ||
            sourceSlot < 1 ||
            targetSlot < 1 ||
            sourceSlot > MAX_INVENTORY_SLOTS ||
            targetSlot > MAX_INVENTORY_SLOTS ||
            sourceSlot === targetSlot
        ) {
            return;
        }

        const sourceKey = String(sourceSlot);
        const targetKey = String(targetSlot);
        const sourceItem = user.inv[sourceKey];
        const targetItem = user.inv[targetKey];

        if (!sourceItem) {
            return;
        }

        handleProtocol.quitarUserInvItem(idUser, sourceSlot, sourceItem.cant, client);

        if (targetItem) {
            handleProtocol.quitarUserInvItem(idUser, targetSlot, targetItem.cant, client);
            user.inv[sourceKey] = targetItem;
        } else {
            delete user.inv[sourceKey];
        }

        user.inv[targetKey] = sourceItem;
        remapEquippedInventorySlots(user, sourceSlot, targetSlot);

        if (user.inv[sourceKey]) {
            handleProtocol.agregarUserInvItem(idUser, sourceSlot, client);
        }

        handleProtocol.agregarUserInvItem(idUser, targetSlot, client);

        await persistCharacterItems(user);
    };

    this.reorderBankItem = async function (idUser: EntityId, sourceSlot: number, targetSlot: number): Promise<void> {
        const user = getCharacterById(idUser);
        const client = getClientById(idUser);

        if (!user || !client) {
            return;
        }

        if (
            !Number.isInteger(sourceSlot) ||
            !Number.isInteger(targetSlot) ||
            sourceSlot < 1 ||
            targetSlot < 1 ||
            sourceSlot > MAX_BANK_SLOTS ||
            targetSlot > MAX_BANK_SLOTS ||
            sourceSlot === targetSlot
        ) {
            return;
        }

        if (user.dead || user.tradeMode !== "bank" || !user.npcTrade) {
            return;
        }

        const npc = vars.npcs[user.npcTrade] as GameNpc | undefined;

        if (!npc || npc.npcType !== vars.npcType.banquero || isOriginalNpcInteractionOutOfRange(user, npc, 6)) {
            return;
        }

        const sourceKey = String(sourceSlot);
        const targetKey = String(targetSlot);
        const bankRecord = getActiveBankRecord(user);
        const sourceItem = bankRecord[sourceKey];
        const targetItem = bankRecord[targetKey];

        if (!sourceItem) {
            return;
        }

        const sharedSession = getCurrentSharedVaultSession(user);
        const bankSnapshot = cloneInventoryRecord(bankRecord);

        if (targetItem) {
            bankRecord[sourceKey] = targetItem;
        } else {
            delete bankRecord[sourceKey];
        }

        bankRecord[targetKey] = sourceItem;

        try {
            if (sharedSession) {
                await persistSharedVaultAndCharacterState(user, sharedSession, {
                    vaultItems: true,
                });
                syncActiveBankGold(user);
            } else {
                await persistCharacterStoragePatch(user, { bankItems: true });
            }
        } catch {
            replaceInventoryRecord(bankRecord, bankSnapshot);
            withUserClient(idUser, (userClient) => {
                handleProtocol.console(
                    "No se pudo actualizar la boveda. Intentalo otra vez.",
                    "white",
                    1,
                    0,
                    userClient,
                );
            });
            return;
        }

        logCharacterActivity(user, {
            category: "economy",
            action: "bank_reorder",
            itemId: sourceItem.idItem,
            itemName: vars.datObj[sourceItem.idItem]?.name ?? null,
            amount: sourceItem.cant,
            details: buildBankActivityDetails(user, {
                sourceSlot,
                targetSlot,
                swappedWithItemId: targetItem?.idItem ?? null,
            }),
        });
        handleProtocol.openTrade(idUser, user.npcTrade, client);
    };

    this.openBankTrade = async function (
        idUser: EntityId,
        idNpc: EntityId,
        tab: BankTab = "character",
    ): Promise<boolean> {
        const user = getCharacterById(idUser);
        const client = getClientById(idUser);
        const npc = vars.npcs[idNpc] as GameNpc | undefined;

        if (!user || !client || !npc || npc.npcType !== vars.npcType.banquero || user.dead) {
            return false;
        }

        if (user.huntersGame) {
            handleProtocol.console("No puedes usar el banco dentro de Hunters Game.", "white", 1, 0, client);
            return false;
        }

        if (isOriginalNpcInteractionOutOfRange(user, npc, 6)) {
            handleProtocol.console("Te encuentras muy lejos para operar con el banco.", "white", 1, 0, client);
            return false;
        }

        const resolved = await setBankTabForUser(user, tab);

        if (!resolved.ok) {
            handleProtocol.console(resolved.message, "white", 1, 0, client);
            return false;
        }

        user.npcTrade = idNpc;
        applyTradeBankState(user, tab, resolved.bank, resolved.gold);

        if (isSharedBankTab(tab)) {
            logCharacterActivity(user, {
                category: "economy",
                action: "shared_vault_open",
                details: buildBankActivityDetails(user, {
                    openedBy: "npc_interaction",
                    npcId: idNpc,
                }),
            });
        }

        handleProtocol.openTrade(idUser, idNpc, client);
        return true;
    };

    this.changeBankTab = async function (idUser: EntityId, tab: BankTab): Promise<boolean> {
        const user = getCharacterById(idUser);
        const client = getClientById(idUser);

        if (!user || !client || user.dead || user.tradeMode !== "bank" || !user.npcTrade) {
            return false;
        }

        const npc = vars.npcs[user.npcTrade] as GameNpc | undefined;

        if (!npc || npc.npcType !== vars.npcType.banquero || isOriginalNpcInteractionOutOfRange(user, npc, 6)) {
            return false;
        }

        const resolved = await setBankTabForUser(user, tab);

        if (!resolved.ok) {
            handleProtocol.console(resolved.message, "white", 1, 0, client);
            return false;
        }

        applyTradeBankState(user, tab, resolved.bank, resolved.gold);

        if (isSharedBankTab(tab)) {
            logCharacterActivity(user, {
                category: "economy",
                action: "shared_vault_open",
                details: buildBankActivityDetails(user, {
                    openedBy: "tab_change",
                    npcId: user.npcTrade,
                }),
            });
        }

        handleProtocol.openTrade(idUser, user.npcTrade, client);
        return true;
    };

    this.closeTradeSession = function (idUser: EntityId): void {
        const user = getCharacterById(idUser);

        if (!user) {
            return;
        }

        releaseSharedVaultSessionForUser(user);
        clearTradeBankState(user);
    };

    this.depositBankGold = async function (idUser: EntityId, amount: number): Promise<void> {
        const user = getCharacterById(idUser);
        const client = getClientById(idUser);
        const sharedSession = user ? getCurrentSharedVaultSession(user) : null;

        if (!user || !client || !sharedSession || !Number.isFinite(amount) || amount < 1) {
            return;
        }

        const safeAmount = Math.min(Math.floor(amount), user.gold);

        if (safeAmount < 1) {
            return;
        }

        const previousGold = user.gold;
        const previousVaultGold = sharedSession.gold;
        user.gold = balance.clampGold(user.gold - safeAmount);
        sharedSession.gold = balance.clampGold(sharedSession.gold + safeAmount);

        try {
            await persistSharedVaultAndCharacterState(user, sharedSession, {
                characterGold: true,
                vaultGold: true,
            });
        } catch {
            user.gold = previousGold;
            sharedSession.gold = previousVaultGold;
            handleProtocol.console("No se pudo mover el oro a la boveda. Intentalo otra vez.", "white", 1, 0, client);
            return;
        }

        syncActiveBankGold(user);
        handleProtocol.actGold(user.gold, client);
        logCharacterActivity(user, {
            category: "economy",
            action: "bank_deposit",
            goldDelta: -safeAmount,
            details: buildBankActivityDetails(user, {
                goldTransferred: safeAmount,
            }),
        });
        handleProtocol.openTrade(idUser, user.npcTrade, client);
    };

    this.withdrawBankGold = async function (idUser: EntityId, amount: number): Promise<void> {
        const user = getCharacterById(idUser);
        const client = getClientById(idUser);
        const sharedSession = user ? getCurrentSharedVaultSession(user) : null;

        if (!user || !client || !sharedSession || !Number.isFinite(amount) || amount < 1) {
            return;
        }

        const safeAmount = Math.min(Math.floor(amount), sharedSession.gold);

        if (safeAmount < 1) {
            return;
        }

        const nextUserGold = balance.clampGold(user.gold + safeAmount);
        const goldDeltaApplied = nextUserGold - user.gold;

        if (goldDeltaApplied < 1) {
            return;
        }

        const previousGold = user.gold;
        const previousVaultGold = sharedSession.gold;
        user.gold = nextUserGold;
        sharedSession.gold = balance.clampGold(sharedSession.gold - goldDeltaApplied);

        try {
            await persistSharedVaultAndCharacterState(user, sharedSession, {
                characterGold: true,
                vaultGold: true,
            });
        } catch {
            user.gold = previousGold;
            sharedSession.gold = previousVaultGold;
            handleProtocol.console(
                "No se pudo retirar el oro de la boveda. Intentalo otra vez.",
                "white",
                1,
                0,
                client,
            );
            return;
        }

        syncActiveBankGold(user);
        handleProtocol.actGold(user.gold, client);
        logCharacterActivity(user, {
            category: "economy",
            action: "bank_withdraw",
            goldDelta: goldDeltaApplied,
            details: buildBankActivityDetails(user, {
                goldTransferred: goldDeltaApplied,
            }),
        });
        handleProtocol.openTrade(idUser, user.npcTrade, client);
    };

    this.getAuctionHouseState = async function (
        idUser: EntityId,
        npcName = "Casa de Subastas",
        browseOptions?: AuctionBrowseOptions,
    ): Promise<AuctionHouseUiState | null> {
        const user = getCharacterById(idUser);

        if (!user || !user._id || user.pvpChar) {
            return null;
        }

        const characterId = user._id;
        const state = await fetchAuctionHouseState(characterId, browseOptions);
        return {
            kind: "auctionHouse",
            npcName,
            gold: Math.max(0, Math.floor(Number(user.gold ?? 0))),
            listings: state.listings.map((listing) => toAuctionUiListing(listing, characterId)),
            myAuctions: state.myAuctions.map((listing) => toAuctionUiListing(listing, characterId)),
            myBids: state.myBids.map((listing) => toAuctionUiListing(listing, characterId)),
            claims: state.claims.map(toAuctionUiClaim),
            mails: state.mails,
            totalListings: state.totalListings,
            unreadMailCount: state.unreadMailCount,
            config: state.config,
        };
    };

    this.createAuctionListing = async function (
        idUser: EntityId,
        slot: number,
        quantity: number,
        startPrice: number,
        buyoutPrice: number | null,
        durationHours: number,
    ): Promise<MarketCommandResult & { listingId?: string }> {
        const user = getCharacterById(idUser);
        const client = getClientById(idUser);

        if (!user || !client || !user._id || user.pvpChar) {
            return { ok: false, message: "El personaje no esta listo para usar la casa de subastas." };
        }

        if (
            !Number.isInteger(slot) ||
            !isInventorySlot(slot) ||
            !Number.isInteger(quantity) ||
            !Number.isInteger(startPrice) ||
            !Number.isInteger(durationHours) ||
            quantity < 1 ||
            startPrice < 1 ||
            durationHours < 1 ||
            durationHours > 48
        ) {
            return { ok: false, message: "Parametros invalidos para publicar la subasta." };
        }

        if (buyoutPrice != null && (!Number.isInteger(buyoutPrice) || buyoutPrice < startPrice)) {
            return { ok: false, message: "La compra directa debe ser mayor o igual al precio inicial." };
        }

        const sourceItem = user.inv[String(slot)];
        if (!sourceItem) {
            return { ok: false, message: "No hay ningun item en ese slot." };
        }
        if (sourceItem.equipped) {
            return { ok: false, message: "Debes desequipar el item antes de publicarlo." };
        }
        // La subasta todavía no guarda la rareza: no se publican ítems con rareza para no perderla.
        if (itemRarity.getItemRarity(sourceItem.idItem, sourceItem.rarity) > 0) {
            return { ok: false, message: "Los items con rareza (Mejorado, Epico o Legendario) no se pueden subastar." };
        }
        if (quantity > sourceItem.cant) {
            return { ok: false, message: "No tienes esa cantidad disponible." };
        }

        const objectData = vars.datObj[sourceItem.idItem] as DataObject | undefined;
        if (!objectData || objectData.objType === vars.objType.dinero) {
            return { ok: false, message: "Ese item no se puede subastar." };
        }
        if (isBoundMountItem(sourceItem.idItem)) {
            return { ok: false, message: "Los items de montura no se subastan en esta etapa." };
        }
        if (objectData.newbie) {
            return { ok: false, message: "Los items newbie no se pueden subastar." };
        }
        if (objectData.eventOnly === "HUNTERS_GAME") {
            return { ok: false, message: "Este item solo se puede usar en Hunters Game." };
        }

        const previousInventory = cloneInventoryRecord(user.inv);
        const nextInventory = cloneInventoryRecord(user.inv);
        removeItemFromInventoryRecord(nextInventory, slot, quantity);

        try {
            const result = (await funct.fetchUrl("/internal/auction-house/listings", {
                method: "POST",
                body: JSON.stringify({
                    sellerCharacterId: user._id,
                    sellerName: user.nameCharacter,
                    itemId: sourceItem.idItem,
                    quantity,
                    startPrice,
                    buyoutPrice,
                    durationHours,
                    characterItems: serializeInventory(nextInventory),
                }),
                headers: {
                    "Content-Type": "application/json",
                    Authorization: vars.tokenAuth,
                },
            })) as { listing: AuctionListingSummary };

            replaceInventoryRecord(user.inv, nextInventory);
            syncUnequippedItemVisuals(user, String(slot));
            handleProtocol.quitarUserInvItem(idUser, slot, quantity, client);
            logCharacterActivity(user, {
                category: "economy",
                action: "market_listing_create",
                itemId: sourceItem.idItem,
                itemName: objectData.name ?? null,
                amount: quantity,
                details: {
                    auctionId: result.listing.id,
                    startPrice,
                    buyoutPrice,
                    durationHours,
                },
            });
            return { ok: true, message: "Subasta publicada correctamente.", listingId: result.listing.id };
        } catch (error) {
            replaceInventoryRecord(user.inv, previousInventory);
            return { ok: false, message: error instanceof Error ? error.message : "No se pudo publicar la subasta." };
        }
    };

    this.placeAuctionBid = async function (idUser: EntityId, auctionId: string, amount: number): Promise<MarketCommandResult> {
        const user = getCharacterById(idUser);
        const client = getClientById(idUser);

        if (!user || !client || !user._id || user.pvpChar) {
            return { ok: false, message: "El personaje no esta listo para ofertar." };
        }

        const safeAmount = Math.floor(Number(amount) || 0);
        if (!auctionId || safeAmount < 1) {
            return { ok: false, message: "Oferta invalida." };
        }
        const state = await fetchAuctionHouseState(user._id, { pageSize: 50 });
        const listing = [...state.listings, ...state.myBids].find((entry) => entry.id === auctionId);
        const reservedOwnBid =
            listing?.currentBidderCharacterId === user._id ? Number(listing.currentBidAmount ?? 0) : 0;
        const extraCost = Math.max(0, safeAmount - reservedOwnBid);

        if (user.gold < extraCost) {
            return { ok: false, message: "No tienes oro suficiente." };
        }

        const previousGold = user.gold;
        const nextGold = balance.clampGold(user.gold - extraCost);

        try {
            const result = (await funct.fetchUrl("/internal/auction-house/bids", {
                method: "POST",
                body: JSON.stringify({
                    bidderCharacterId: user._id,
                    bidderName: user.nameCharacter,
                    auctionId,
                    amount: safeAmount,
                    characterGold: nextGold,
                }),
                headers: {
                    "Content-Type": "application/json",
                    Authorization: vars.tokenAuth,
                },
            })) as { previousBidderId?: string | null; previousBidAmount?: number; sameBidder?: boolean };

            user.gold = nextGold;
            handleProtocol.actGold(user.gold, client);

            if (result.previousBidderId && !result.sameBidder && result.previousBidAmount) {
                for (const onlineUser of Object.values(vars.personajes) as GameCharacter[]) {
                    if (onlineUser?._id === result.previousBidderId) {
                        onlineUser.gold = balance.clampGold(Number(onlineUser.gold ?? 0) + result.previousBidAmount);
                        const onlineClient = getClientById(onlineUser.id);
                        if (onlineClient) {
                            handleProtocol.actGold(onlineUser.gold, onlineClient);
                            handleProtocol.console("Has sido superado en una subasta. Tu oro fue devuelto.", "#E69500", 0, 0, onlineClient);
                        }
                    }
                }
            }

            logCharacterActivity(user, {
                category: "economy",
                action: "market_listing_buy",
                goldDelta: nextGold - previousGold,
                details: { auctionId, bidAmount: safeAmount },
            });
            return { ok: true, message: "Oferta realizada correctamente." };
        } catch (error) {
            return { ok: false, message: error instanceof Error ? error.message : "No se pudo ofertar." };
        }
    };

    this.buyoutAuctionListing = async function (idUser: EntityId, auctionId: string): Promise<MarketCommandResult> {
        const user = getCharacterById(idUser);
        const client = getClientById(idUser);

        if (!user || !client || !user._id || user.pvpChar) {
            return { ok: false, message: "El personaje no esta listo para comprar." };
        }

        const state = await fetchAuctionHouseState(user._id, { pageSize: 50 });
        const listing = [...state.listings, ...state.myBids].find((entry) => entry.id === auctionId);
        if (!listing?.buyoutPrice) {
            return { ok: false, message: "Esa subasta no tiene compra directa." };
        }
        if (listing.sellerCharacterId === user._id) {
            return { ok: false, message: "No puedes comprar tu propia subasta." };
        }

        const reservedOwnBid =
            listing.currentBidderCharacterId === user._id ? Number(listing.currentBidAmount ?? 0) : 0;
        const extraCost = Math.max(0, listing.buyoutPrice - reservedOwnBid);
        if (user.gold < extraCost) {
            return { ok: false, message: "No tienes oro suficiente." };
        }

        const previousGold = user.gold;
        const nextGold = balance.clampGold(user.gold - extraCost);

        try {
            const result = (await funct.fetchUrl("/internal/auction-house/buyout", {
                method: "POST",
                body: JSON.stringify({
                    buyerCharacterId: user._id,
                    buyerName: user.nameCharacter,
                    auctionId,
                    characterGold: nextGold,
                }),
                headers: {
                    "Content-Type": "application/json",
                    Authorization: vars.tokenAuth,
                },
            })) as { previousBidderId?: string | null; previousBidAmount?: number };

            user.gold = nextGold;
            handleProtocol.actGold(user.gold, client);

            if (result.previousBidderId && result.previousBidderId !== user._id && result.previousBidAmount) {
                for (const onlineUser of Object.values(vars.personajes) as GameCharacter[]) {
                    if (onlineUser?._id === result.previousBidderId) {
                        onlineUser.gold = balance.clampGold(Number(onlineUser.gold ?? 0) + result.previousBidAmount);
                        const onlineClient = getClientById(onlineUser.id);
                        if (onlineClient) {
                            handleProtocol.actGold(onlineUser.gold, onlineClient);
                        }
                    }
                }
            }

            logCharacterActivity(user, {
                category: "economy",
                action: "market_listing_buy",
                goldDelta: nextGold - previousGold,
                details: { auctionId, buyoutPrice: listing.buyoutPrice },
            });
            return { ok: true, message: "Compra directa realizada. Reclama el item en Mis Ofertas o Correo." };
        } catch (error) {
            return { ok: false, message: error instanceof Error ? error.message : "No se pudo comprar." };
        }
    };

    this.cancelAuctionListing = async function (idUser: EntityId, auctionId: string): Promise<MarketCommandResult> {
        void idUser;
        void auctionId;
        return { ok: false, message: "Las subastas publicadas no se pueden cancelar." };
    };

    this.claimAuctionReward = async function (idUser: EntityId, claimId: string): Promise<MarketCommandResult> {
        const user = getCharacterById(idUser);
        const client = getClientById(idUser);

        if (!user || !client || !user._id || user.pvpChar) {
            return { ok: false, message: "El personaje no esta listo para reclamar." };
        }

        const state = await fetchAuctionHouseState(user._id, { pageSize: 1 });
        const claim = state.claims.find((entry) => entry.id === claimId);
        if (!claim) {
            return { ok: false, message: "No se encontro ese reclamo pendiente." };
        }
        const claimAuction = [...state.listings, ...state.myAuctions, ...state.myBids].find(
            (entry) => entry.id === claim.auctionId,
        );
        const auctionItemName = claimAuction?.itemId ? vars.datObj[claimAuction.itemId]?.name : null;
        const claimedItemName =
            auctionItemName ??
            (claim.itemId ? vars.datObj[claim.itemId]?.name : null) ??
            "item";

        const previousInventory = cloneInventoryRecord(user.inv);
        const nextInventory = cloneInventoryRecord(user.inv);
        const previousGold = user.gold;
        let nextGold = user.gold;

        if (claim.claimType === "GOLD_SALE") {
            nextGold = balance.clampGold(user.gold + claim.goldAmount);
        } else {
            if (!claim.itemId || !claim.quantity) {
                return { ok: false, message: "El reclamo de item es invalido." };
            }
            const addedSlots = addItemToRecord(nextInventory, claim.itemId, claim.quantity, {
                maxSlots: 21,
                equipped: 0,
            });
            if (addedSlots == null) {
                return { ok: false, message: "No tienes espacio suficiente en el inventario." };
            }
        }

        try {
            await funct.fetchUrl(`/internal/auction-house/claims/${encodeURIComponent(claimId)}/claim`, {
                method: "POST",
                body: JSON.stringify({
                    characterId: user._id,
                    characterGold: nextGold,
                    characterItems: serializeInventory(nextInventory),
                }),
                headers: {
                    "Content-Type": "application/json",
                    Authorization: vars.tokenAuth,
                },
            });

            replaceInventoryRecord(user.inv, nextInventory);
            user.gold = nextGold;

            const affectedSlots = new Set<string>([...Object.keys(previousInventory), ...Object.keys(nextInventory)]);
            for (const slotKey of affectedSlots) {
                const before = previousInventory[slotKey];
                const after = nextInventory[slotKey];
                if (!after && before) {
                    handleProtocol.quitarUserInvItem(idUser, slotKey, before.cant, client);
                } else if (
                    after &&
                    (!before || before.idItem !== after.idItem || before.cant !== after.cant || before.equipped !== after.equipped)
                ) {
                    handleProtocol.agregarUserInvItem(idUser, slotKey, client);
                }
            }

            if (nextGold !== previousGold) {
                handleProtocol.actGold(user.gold, client);
            }
            if (claim.claimType === "GOLD_SALE") {
                const soldItemText = auctionItemName ? ` por ${auctionItemName}` : "";
                return { ok: true, message: `Reclamaste ${Number(claim.goldAmount ?? 0).toLocaleString("es-AR")} oro${soldItemText}.` };
            }
            const quantityText = claim.quantity && claim.quantity > 1 ? ` x${claim.quantity}` : "";
            return { ok: true, message: `Reclamaste ${claimedItemName}${quantityText}.` };
        } catch (error) {
            replaceInventoryRecord(user.inv, previousInventory);
            user.gold = previousGold;
            return { ok: false, message: error instanceof Error ? error.message : "No se pudo reclamar." };
        }
    };

    this.markAuctionMailRead = async function (idUser: EntityId, mailId: string): Promise<MarketCommandResult> {
        const user = getCharacterById(idUser);
        if (!user || !user._id || user.pvpChar) {
            return { ok: false, message: "El personaje no esta listo." };
        }
        try {
            await funct.fetchUrl(`/internal/auction-house/mail/${encodeURIComponent(mailId)}/read`, {
                method: "POST",
                body: JSON.stringify({ characterId: user._id }),
                headers: {
                    "Content-Type": "application/json",
                    Authorization: vars.tokenAuth,
                },
            });
            return { ok: true, message: "" };
        } catch (error) {
            return { ok: false, message: error instanceof Error ? error.message : "No se pudo marcar el correo." };
        }
    };

    this.getMarketState = async function (
        idUser: EntityId,
        npcName = "Mercado Global",
        browseOptions?: MarketBrowseOptions,
    ): Promise<MarketUiState | null> {
        const user = getCharacterById(idUser);

        if (!user || !user._id || user.pvpChar) {
            return null;
        }

        const safeListingLimit = Math.max(1, Math.min(60, Math.floor(browseOptions?.listingLimit ?? 20)));
        const safeSortPrice =
            browseOptions?.sortPrice === "asc" || browseOptions?.sortPrice === "desc"
                ? browseOptions.sortPrice
                : "recent";
        const [listings, myListings, claims] = await Promise.all([
            fetchMarketListings({ limit: 200, sortPrice: safeSortPrice }),
            fetchMarketListings({ sellerCharacterId: user._id, includeInactive: true, limit: 20 }),
            fetchMarketClaims(user._id),
        ]);
        const filteredListings = listings.filter((listing) => filterMarketListing(listing, browseOptions ?? {}));
        const listingById = new Map<string, MarketListingSummary>();
        const listingGroups = groupMarketListings(filteredListings, browseOptions ?? {});
        const uiListingGroups = listingGroups.slice(0, safeListingLimit);
        const uiMyListings = myListings.map(toMarketUiListing);

        for (const listing of [...listings, ...myListings]) {
            listingById.set(listing.id, listing);
        }

        return {
            npcName,
            publicationFeeBps: MARKET_PUBLICATION_FEE_BPS,
            defaultDurationHours: MARKET_DEFAULT_LISTING_HOURS,
            maxDurationHours: MARKET_MAX_LISTING_HOURS,
            hasMoreListings: listingGroups.length > safeListingLimit,
            listingGroups: uiListingGroups,
            myListings: uiMyListings,
            claims: claims.map((claim) =>
                toMarketUiClaim(claim, claim.sourceListingId ? listingById.get(claim.sourceListingId) : undefined),
            ),
        };
    };

    this.openMarketTrade = async function (idUser: EntityId, idNpc: EntityId): Promise<boolean> {
        const user = getCharacterById(idUser);
        const client = getClientById(idUser);
        const npc = vars.npcs[idNpc] as GameNpc | undefined;

        if (!user || !client || !npc || user.dead) {
            return false;
        }

        if (user.huntersGame) {
            handleProtocol.console("No puedes usar subastas dentro de Hunters Game.", "white", 1, 0, client);
            return false;
        }

        if (!isMarketEnabled()) {
            handleProtocol.console("Las subastas se encuentran deshabilitadas.", "white", 1, 0, client);
            return false;
        }

        if (npc.npcType !== vars.npcType.subastador || isOriginalNpcInteractionOutOfRange(user, npc, 6)) {
            return false;
        }

        releaseSharedVaultSessionForUser(user);
        clearTradeBankState(user);
        user.npcTrade = idNpc;
        user.tradeMode = "market";

        try {
            const marketState = await this.getAuctionHouseState(idUser, npc.nameCharacter);

            if (!marketState) {
                handleProtocol.console("No se pudo abrir la casa de subastas.", "white", 1, 0, client);
                return false;
            }

            handleProtocol.openMarket(marketState, client);
            return true;
        } catch {
            handleProtocol.console("No se pudo abrir la casa de subastas.", "white", 1, 0, client);
            return false;
        }
    };

    this.listMarketListings = async function (options?: { limit?: number }): Promise<MarketListingSummary[]> {
        return fetchMarketListings({ limit: options?.limit ?? 20 });
    };

    this.listCharacterMarketListings = async function (characterId: string): Promise<MarketListingSummary[]> {
        return fetchMarketListings({ sellerCharacterId: characterId, includeInactive: true, limit: 20 });
    };

    this.getMarketClaims = async function (characterId: string): Promise<MarketClaimSummary[]> {
        return fetchMarketClaims(characterId);
    };

    this.createMarketListing = async function (
        idUser: EntityId,
        slot: number,
        quantity: number,
        price: number,
        durationHours = MARKET_DEFAULT_LISTING_HOURS,
    ): Promise<MarketCommandResult & { listingId?: string }> {
        const user = getCharacterById(idUser);
        const client = getClientById(idUser);

        if (!user || !client || !user._id || user.pvpChar) {
            return { ok: false, message: "El personaje no está listo para usar el mercado." };
        }

        if (
            !Number.isInteger(slot) ||
            !isInventorySlot(slot) ||
            !Number.isInteger(quantity) ||
            !Number.isInteger(price) ||
            quantity < 1 ||
            price < 1
        ) {
            return { ok: false, message: "Parámetros inválidos para publicar." };
        }

        const sourceItem = user.inv[String(slot)];

        if (!sourceItem) {
            return { ok: false, message: "No hay ningún item en ese slot." };
        }

        if (sourceItem.equipped) {
            return { ok: false, message: "Debes desequipar el item antes de publicarlo." };
        }

        if (quantity > sourceItem.cant) {
            return { ok: false, message: "No tienes esa cantidad disponible." };
        }

        const objectData = vars.datObj[sourceItem.idItem] as DataObject | undefined;

        if (!objectData || objectData.objType === vars.objType.dinero) {
            return { ok: false, message: "Ese item no se puede publicar en el mercado." };
        }

        if (isBoundMountItem(sourceItem.idItem)) {
            return { ok: false, message: "Los items de montura no se pueden publicar en el mercado." };
        }

        if (objectData.newbie) {
            return { ok: false, message: "Los items newbie no se pueden publicar en el mercado." };
        }

        // El mercado todavía no guarda la rareza: no se publican ítems con rareza para no perderla.
        if (itemRarity.getItemRarity(sourceItem.idItem, sourceItem.rarity) > 0) {
            return { ok: false, message: "Los items con rareza (Mejorado, Épico o Legendario) no se pueden publicar en el mercado." };
        }

        if (isItemSoldByMerchantNpc(Number(sourceItem.idItem))) {
            return { ok: false, message: "Ese item no se puede publicar porque está en venta en NPCs." };
        }

        const safeDurationHours = Math.max(1, Math.min(MARKET_MAX_LISTING_HOURS, Math.floor(durationHours)));
        const publicationFee = Math.max(1, Math.floor((price * MARKET_PUBLICATION_FEE_BPS) / 10000));

        if (user.gold < publicationFee) {
            return { ok: false, message: `No tienes oro suficiente para la publicación (${publicationFee}).` };
        }

        const nextInventory = cloneInventoryRecord(user.inv);
        removeItemFromInventoryRecord(nextInventory, slot, quantity);
        const nextGold = balance.clampGold(user.gold - publicationFee);

        try {
            const result = (await funct.fetchUrl("/internal/market/listings", {
                method: "POST",
                body: JSON.stringify({
                    sellerCharacterId: user._id,
                    sellerAccountId: user.idAccount,
                    sellerName: user.nameCharacter,
                    itemId: sourceItem.idItem,
                    quantity,
                    price,
                    publicationFee,
                    durationHours: safeDurationHours,
                    characterGold: nextGold,
                    characterItems: serializeInventory(nextInventory),
                }),
                headers: {
                    "Content-Type": "application/json",
                    Authorization: vars.tokenAuth,
                },
            })) as { listing: MarketListingSummary };

            replaceInventoryRecord(user.inv, nextInventory);
            syncUnequippedItemVisuals(user, String(slot));
            user.gold = nextGold;
            handleProtocol.quitarUserInvItem(idUser, slot, quantity, client);
            handleProtocol.actGold(user.gold, client);
            logCharacterActivity(user, {
                category: "economy",
                action: "market_listing_create",
                itemId: sourceItem.idItem,
                itemName: objectData.name ?? null,
                amount: quantity,
                goldDelta: -publicationFee,
                details: {
                    listingId: result.listing.id,
                    price,
                    durationHours: safeDurationHours,
                },
            });
            return { ok: true, message: "Publicación creada correctamente.", listingId: result.listing.id };
        } catch (error) {
            return { ok: false, message: error instanceof Error ? error.message : "No se pudo crear la publicación." };
        }
    };

    this.buyMarketListing = async function (
        idUser: EntityId,
        listingId: string,
        expected?: { itemId?: number; quantity?: number; price?: number },
    ): Promise<MarketCommandResult> {
        const user = getCharacterById(idUser);
        const client = getClientById(idUser);

        if (!user || !client || !user._id || user.pvpChar) {
            return { ok: false, message: "El personaje no está listo para usar el mercado." };
        }

        const normalizedListingId = listingId.trim().toLowerCase();

        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(normalizedListingId)) {
            return { ok: false, message: "Selecciona una publicación válida para comprar." };
        }

        const listings = await fetchMarketListings({ limit: 200 });
        const listing = listings.find((entry) => entry.id.toLowerCase() === normalizedListingId);

        if (!listing) {
            return { ok: false, message: "No se encontró esa publicación activa." };
        }

        if (user.gold < listing.price) {
            return { ok: false, message: "No tienes oro suficiente." };
        }

        if (
            (expected?.itemId !== undefined && listing.itemId !== expected.itemId) ||
            (expected?.quantity !== undefined && listing.quantity !== expected.quantity) ||
            (expected?.price !== undefined && listing.price !== expected.price)
        ) {
            return { ok: false, message: "La publicación cambió. Actualiza el mercado antes de comprar." };
        }

        const nextGold = balance.clampGold(user.gold - listing.price);

        try {
            await funct.fetchUrl("/internal/market/buy", {
                method: "POST",
                body: JSON.stringify({
                    buyerCharacterId: user._id,
                    buyerName: user.nameCharacter,
                    listingId: normalizedListingId,
                    expectedItemId: expected?.itemId,
                    expectedQuantity: expected?.quantity,
                    expectedPrice: expected?.price,
                    characterGold: nextGold,
                    characterItems: serializeInventory(getPersistableInventoryRecord(user)),
                }),
                headers: {
                    "Content-Type": "application/json",
                    Authorization: vars.tokenAuth,
                },
            });

            user.gold = nextGold;
            handleProtocol.actGold(user.gold, client);
            logCharacterActivity(user, {
                category: "economy",
                action: "market_listing_buy",
                itemId: listing.itemId,
                itemName: vars.datObj[listing.itemId]?.name ?? null,
                amount: listing.quantity,
                goldDelta: -listing.price,
                details: {
                    listingId: normalizedListingId,
                    sellerCharacterId: listing.sellerCharacterId,
                    sellerName: listing.sellerName,
                },
            });
            return { ok: true, message: "Compra realizada. Reclama el item dentro de Reclamos." };
        } catch (error) {
            return { ok: false, message: error instanceof Error ? error.message : "No se pudo completar la compra." };
        }
    };

    this.cancelMarketListing = async function (idUser: EntityId, listingId: string): Promise<MarketCommandResult> {
        const user = getCharacterById(idUser);

        if (!user || !user._id || user.pvpChar) {
            return { ok: false, message: "El personaje no está listo para usar el mercado." };
        }

        const normalizedListingId = listingId.trim().toLowerCase();
        const ownListings = await fetchMarketListings({
            sellerCharacterId: user._id,
            includeInactive: true,
            limit: 20,
        });
        const resolvedListing =
            ownListings.find((entry) => entry.id.toLowerCase() === normalizedListingId) ??
            ownListings.find((entry) => entry.id.toLowerCase().startsWith(normalizedListingId));

        if (!resolvedListing) {
            return { ok: false, message: "No se encontró esa publicación tuya." };
        }

        try {
            await funct.fetchUrl(`/internal/market/listings/${encodeURIComponent(resolvedListing.id)}/cancel`, {
                method: "POST",
                body: JSON.stringify({
                    sellerCharacterId: user._id,
                }),
                headers: {
                    "Content-Type": "application/json",
                    Authorization: vars.tokenAuth,
                },
            });

            logCharacterActivity(user, {
                category: "economy",
                action: "market_listing_cancel",
                details: {
                    listingId: resolvedListing.id,
                },
            });
            return { ok: true, message: "Publicación cancelada. Reclama el item dentro de Reclamos." };
        } catch (error) {
            return {
                ok: false,
                message: error instanceof Error ? error.message : "No se pudo cancelar la publicación.",
            };
        }
    };

    this.claimMarket = async function (
        idUser: EntityId,
    ): Promise<MarketCommandResult & { claims?: MarketClaimSummary[] }> {
        const user = getCharacterById(idUser);
        const client = getClientById(idUser);

        if (!user || !client || !user._id || user.pvpChar) {
            return { ok: false, message: "El personaje no está listo para usar el mercado." };
        }

        const claims = await fetchMarketClaims(user._id);

        if (!claims.length) {
            return { ok: false, message: "No tienes reclamos pendientes." };
        }

        const previousGold = user.gold;
        const previousInventory = cloneInventoryRecord(user.inv);
        const nextInventory = cloneInventoryRecord(user.inv);
        let nextGold = user.gold;

        for (const claim of claims) {
            if (claim.claimType === "gold") {
                nextGold = balance.clampGold(nextGold + claim.goldAmount);
                continue;
            }

            if (!claim.itemId || !claim.itemQuantity) {
                return { ok: false, message: "Hay un reclamo de item inválido." };
            }

            const addedSlots = addItemToRecord(nextInventory, claim.itemId, claim.itemQuantity, {
                maxSlots: 21,
                equipped: 0,
            });

            if (addedSlots == null) {
                return { ok: false, message: "No tienes espacio suficiente para reclamar todos los items." };
            }
        }

        try {
            await funct.fetchUrl(`/internal/market/claims/${encodeURIComponent(user._id)}/claim`, {
                method: "POST",
                body: JSON.stringify({
                    characterGold: nextGold,
                    characterItems: serializeInventory(nextInventory),
                }),
                headers: {
                    "Content-Type": "application/json",
                    Authorization: vars.tokenAuth,
                },
            });

            replaceInventoryRecord(user.inv, nextInventory);
            user.gold = nextGold;

            const affectedSlots = new Set<string>([...Object.keys(previousInventory), ...Object.keys(nextInventory)]);

            for (const slotKey of affectedSlots) {
                const before = previousInventory[slotKey];
                const after = nextInventory[slotKey];

                if (!after && before) {
                    handleProtocol.quitarUserInvItem(idUser, slotKey, before.cant, client);
                    continue;
                }

                if (
                    after &&
                    (!before ||
                        before.idItem !== after.idItem ||
                        before.cant !== after.cant ||
                        before.equipped !== after.equipped)
                ) {
                    handleProtocol.agregarUserInvItem(idUser, slotKey, client);
                }
            }

            handleProtocol.actGold(user.gold, client);
            logCharacterActivity(user, {
                category: "economy",
                action: "market_claim",
                goldDelta: nextGold - previousGold,
                details: {
                    claimsCount: claims.length,
                },
            });
            return { ok: true, message: "Reclamos acreditados correctamente.", claims };
        } catch (error) {
            return {
                ok: false,
                message: error instanceof Error ? error.message : "No se pudieron reclamar los resultados.",
            };
        }
    };

    /**
     * [existPjOrClose Si el personaje no existe cierra la conexión]
     * @param  {object} ws [description]
     * @return {Boolean}    [description]
     */
    this.existPjOrClose = function (ws: RuntimeClient): boolean {
        try {
            if (ws.readyState == ws.OPEN) {
                if (ws.id) {
                    if (vars.personajes[ws.id]) {
                        return true;
                    } else {
                        console.log("ID desconectada: " + ws.id);
                        socket.close(ws);
                        return false;
                    }
                } else {
                    console.log("WS desconectado");
                    socket.close(ws);
                    return false;
                }
            } else {
                console.log("WS desconectado por diferente state");
                socket.close(ws);
                return false;
            }
        } catch (err) {
            funct.dumpError(err);
            return false;
        }
    };

    /**
     * [worldSave Guardado del mundo]
     * @param  {Function} callback [description]
     * @return {}            [description]
     */
    this.worldSave = async (callback: RuntimeCallback<WorldSaveResult>): Promise<void> => {
        const startedAt = Date.now();
        let savedCharacters = 0;
        let failedCharacters = 0;

        for (let i in vars.personajes) {
            const user = vars.personajes[i];
            if (!user.pvpChar && !user.cerrado) {
                try {
                    await persistCharacterSnapshot(user, { connected: true });

                    savedCharacters++;
                } catch (err) {
                    failedCharacters++;
                    console.log(`[WORLDSAVE] Fallo al guardar ${user.name ?? user._id}. Se continua con el resto.`);
                    funct.dumpError(err);
                }
            }
        }

        const durationMs = Date.now() - startedAt;

        if (failedCharacters > 0) {
            console.log(
                `[WORLDSAVE] Guardados ${savedCharacters} personajes en ${durationMs}ms con ${failedCharacters} fallos.`,
            );
            callback({ ok: false, durationMs, savedCharacters });
            return;
        }

        console.log(`[WORLDSAVE] Guardados ${savedCharacters} personajes en ${durationMs}ms.`);
        callback({ ok: true, durationMs, savedCharacters });
    };

    /**
     * [respawnNpc Devuelve la posición de nacimiento del nuevo NPC]
     * @param  {number} map        [description]
     * @param  {boolean} aguaValida [description]
     * @return {Object}            [description]
     */
    this.respawnNpc = function (map: number, aguaValida: boolean, tierraInvalida = false): RespawnPosition {
        try {
            let posNewX = funct.randomIntFromInterval(1, 100);
            let posNewY = funct.randomIntFromInterval(1, 100);

            let count = 0;

            while (
                !game.validPosRespawnNpc(
                    {
                        x: posNewX,
                        y: posNewY,
                    },
                    map,
                    aguaValida,
                    tierraInvalida,
                )
            ) {
                posNewX = funct.randomIntFromInterval(1, 100);
                posNewY = funct.randomIntFromInterval(1, 100);

                count++;

                if (count > 10000) {
                    const exactMatch = findRespawnPosition(map, aguaValida, true, tierraInvalida);

                    if (exactMatch) {
                        return exactMatch;
                    }

                    const fallbackMatch = tierraInvalida ? null : findRespawnPosition(map, !aguaValida, true);

                    if (fallbackMatch) {
                        console.log(`<<<>>> NPC respawn fallback en mapa ${map}: aguaValida=${aguaValida ? 1 : 0}`);

                        return fallbackMatch;
                    }

                    console.log("<<<>>> EXPLOTO UN NPC EN EL MAPA " + map);

                    return {
                        posNewX: 50,
                        posNewY: 50,
                    };
                }
            }

            return {
                posNewX: posNewX,
                posNewY: posNewY,
            };
        } catch (err) {
            funct.dumpError(err);
            return {
                posNewX: 50,
                posNewY: 50,
            };
        }
    };

    /**
     * [validPosRespawn description]
     * @param  {[type]} pos        [description]
     * @param  {[type]} map        [description]
     * @param  {[type]} aguaValida [description]
     * @return {[type]}            [description]
     */
    this.validPosRespawn = function (pos: Position, map: number, aguaValida: boolean): boolean {
        try {
            if (game.legalPos(pos.x, pos.y, map, aguaValida) && !game.isTelep(pos.x, pos.y)) {
                return true;
            } else {
                return false;
            }
        } catch (err) {
            funct.dumpError(err);
            return false;
        }
    };

    this.validPosRespawnNpc = function (
        pos: Position,
        map: number,
        aguaValida: boolean,
        tierraInvalida = false,
    ): boolean {
        try {
            if (hasLegalNpcRespawn(pos.x, pos.y, map, aguaValida, tierraInvalida) && !game.isTelep(pos.x, pos.y)) {
                return true;
            } else {
                return false;
            }
        } catch (err) {
            funct.dumpError(err);
            return false;
        }
    };

    this.validInitialNpcSpawn = function (
        pos: Position,
        map: number,
        aguaValida: boolean,
        movement: number,
        tierraInvalida = false,
    ): boolean {
        try {
            if (
                hasLegalInitialNpcSpawn(pos.x, pos.y, map, aguaValida, movement, tierraInvalida) &&
                !game.isTelep(pos.x, pos.y)
            ) {
                return true;
            } else {
                return false;
            }
        } catch (err) {
            funct.dumpError(err);
            return false;
        }
    };

    /**
     * [isTelep description]
     * @param  {[type]}  posX [description]
     * @param  {[type]}  posY [description]
     * @return {Boolean}      [description]
     */
    this.isTelep = function (posX: number, posY: number): boolean {
        try {
            if (posX >= 52 && posX <= 55 && posY >= 48 && posY <= 51) {
                return true;
            } else {
                return false;
            }
        } catch (err) {
            funct.dumpError(err);
            return false;
        }
    };

    /**
     * [setNewAreas description]
     * @param {[type]} ws [description]
     */
    this.setNewAreas = function (ws: RuntimeClient) {
        try {
            const clientId = ws.id!;
            const user = vars.personajes[clientId] as GameCharacter;
            const visibleCharactersForUser: RuntimeCharacter[] = [];
            const visibleNpcsForUser: RuntimeNpc[] = [];
            const visibleItemsForUser: Array<{ idItem: number; map: number; pos: Position }> = [];
            const blockedTilesForUser: Array<{ pos: Position; blocked: number }> = [];
            const dungeons = require("./dungeons");

            socket.withFlushGroup(ws, () => {
                const mapName = vars.mapData[user.map].name;

                const posXStart = user.pos.x - AREA_RANGE_X;
                const posYStart = user.pos.y - AREA_RANGE_Y;

                const posXEnd = user.pos.x + AREA_RANGE_X;
                const posYEnd = user.pos.y + AREA_RANGE_Y;

                // Mundo continuo: el área cruza a los mapas vecinos recíprocos.
                worldLayout.forEachAreaTile(user.map, posXStart, posXEnd, posYStart, posYEnd, (tileMap: number, x: number, y: number) => {
                    const mapData = vars.mapData[tileMap][y][x];

                    if (mapData.id) {
                        const areaTarget = resolveAreaTarget(tileMap, x, y);

                        if (areaTarget) {
                            if (!areaTarget.isNpc) {
                                if (areaTarget.id != clientId) {
                                    if (canRenderCharacter(areaTarget.id, user)) {
                                        handleProtocol.sendCharacter(user, areaTarget.id);
                                        withUserClient(areaTarget.id, (targetClient) => {
                                            socket.send(targetClient);
                                            if (user.meditar && Number(user.meditarFx ?? 0) > 0) {
                                                handleProtocol.animFX(user.id, user.meditarFx, targetClient);
                                            }
                                        });
                                    }

                                    const areaCharacter = areaTarget.target as GameCharacter;

                                    if (canRenderCharacter(clientId, areaCharacter)) {
                                        visibleCharactersForUser.push(areaCharacter);
                                    }
                                }
                            } else {
                                const npcArea = Array.isArray(vars.areaNpc[areaTarget.id])
                                    ? vars.areaNpc[areaTarget.id]
                                    : [];

                                if (vars.areaNpc[areaTarget.id] !== npcArea) {
                                    vars.areaNpc[areaTarget.id] = npcArea;
                                }

                                // Las criaturas también ven a quien está en el
                                // mapa vecino: la correa y la zona segura deciden
                                // si lo persiguen.
                                if (
                                    areaTarget.target.movement == 3 &&
                                    canNpcDetectCharacter(user) &&
                                    npcArea.indexOf(clientId) < 0
                                ) {
                                    npcArea.push(clientId);
                                }

                                visibleNpcsForUser.push(areaTarget.target as RuntimeNpc);
                            }
                        }
                    }

                    const pos = {
                        x: x,
                        y: y,
                    };

                    // Mazmorras: puertas, cofres y bloques que cambiaron en la corrida.
                    if (tileMap === user.map) {
                        const dungeonBlocked = dungeons.getDynamicBlocked(tileMap, x, y);
                        if (dungeonBlocked !== null) {
                            blockedTilesForUser.push({ pos, blocked: dungeonBlocked });
                        }
                    }

                    if (game.hayObj(tileMap, pos)) {
                        const item = game.objMap(tileMap, pos)!;
                        const obj = vars.datObj[item.objIndex];

                        // Los bloqueos de puertas viajan sin mapa: solo los del mapa propio.
                        if (tileMap === user.map && obj && obj.objType == vars.objType.puerta) {
                            if (item.objIndex == obj.indexAbierta) {
                                blockedTilesForUser.push(
                                    {
                                        pos,
                                        blocked: 0,
                                    },
                                    {
                                        pos: {
                                            x: pos.x - 1,
                                            y: pos.y,
                                        },
                                        blocked: 0,
                                    },
                                );
                            }
                        }

                        visibleItemsForUser.push({
                            idItem: item.objIndex,
                            map: tileMap,
                            pos,
                        });
                    }
                });

                handleProtocol.areaMetaSnapshot(
                    {
                        map: user.map,
                        name: mapName,
                        blockedTiles: blockedTilesForUser,
                    },
                    ws,
                );
                handleProtocol.areaCharactersSnapshot(visibleCharactersForUser, clientId, ws);
                for (const visibleCharacter of visibleCharactersForUser) {
                    const meditationFx = Number((visibleCharacter as GameCharacter).meditarFx ?? 0);
                    if ((visibleCharacter as GameCharacter).meditar && meditationFx > 0) {
                        handleProtocol.animFX(visibleCharacter.id, meditationFx, ws);
                    }
                }
                handleProtocol.areaNpcsSnapshot(visibleNpcsForUser, ws);
                handleProtocol.areaItemsSnapshot(visibleItemsForUser, ws);

                game.refreshRelationshipIndexesForMember(clientId);
                game.syncPartyStateForMember(clientId);
                game.syncClanStateForMember(clientId);
            });
        } catch (err) {
            funct.dumpError(err);
            return "¡Fallas!";
        }
    };

    /**
     * [loopArea description]
     * @param  {[type]}   ws       [description]
     * @param  {Function} callback [description]
     * @return {[type]}            [description]
     */
    this.loopArea = function (ws: RuntimeClient | undefined, callback: RuntimeCallback<AreaTarget>) {
        try {
            if (!ws) {
                return;
            }

            const user = vars.personajes[ws.id!] as GameCharacter;

            if (!hasMapCell(user.map, user.pos.x, user.pos.y)) {
                return;
            }

            const posXStart = user.pos.x - AREA_RANGE_X;
            const posYStart = user.pos.y - AREA_RANGE_Y;

            const posXEnd = user.pos.x + AREA_RANGE_X;
            const posYEnd = user.pos.y + AREA_RANGE_Y;

            worldLayout.forEachAreaTile(user.map, posXStart, posXEnd, posYStart, posYEnd, (tileMap: number, x: number, y: number) => {
                const mapData = vars.mapData[tileMap]?.[y]?.[x];

                if (mapData?.id) {
                    const areaTarget = resolveAreaTarget(tileMap, x, y);

                    if (areaTarget) {
                        callback(areaTarget.target);
                    }
                }
            });
        } catch (err) {
            funct.dumpError(err);
        }
    };

    /**
     * [loopAreaPos description]
     * @param  {[type]}   idMap    [description]
     * @param  {[type]}   pos      [description]
     * @param  {Function} callback [description]
     * @return {[type]}            [description]
     */
    this.loopAreaPos = function (idMap: number, pos: Position, callback: RuntimeCallback<GameCharacter>) {
        try {
            if (!hasMapCell(idMap, pos.x, pos.y)) {
                return;
            }

            const posXStart = pos.x - AREA_RANGE_X;
            const posYStart = pos.y - AREA_RANGE_Y;

            const posXEnd = pos.x + AREA_RANGE_X;
            const posYEnd = pos.y + AREA_RANGE_Y;

            worldLayout.forEachAreaTile(idMap, posXStart, posXEnd, posYStart, posYEnd, (tileMap: number, x: number, y: number) => {
                const mapData = vars.mapData[tileMap]?.[y]?.[x];

                if (mapData?.id) {
                    const target = vars.personajes[mapData.id];

                    if (target) {
                        callback(target);
                    }
                }
            });
        } catch (err) {
            funct.dumpError(err);
        }
    };

    this.resolveTileExitDestination = function (
        ws: RuntimeClient,
        tileExit: TileExitDefinition | undefined,
        source = "tileExit",
        origin,
    ): TileExitDestination | undefined {
        const clientId = ws.id;
        const user = clientId ? (vars.personajes[clientId] as GameCharacter | undefined) : undefined;

        if (origin) {
            const deniedMessage = getFactionPortalDeniedMessage(user, origin.mapId, origin.x, origin.y);

            if (deniedMessage) {
                handleProtocol.console(deniedMessage, "white", 0, 0, ws);
                return undefined;
            }
        }

        const destinations = normalizeTileExitDestinations(tileExit);

        if (destinations.length === 0) {
            return undefined;
        }

        const exactDestinations = destinations.filter(
            (destination) =>
                hasMapCell(destination.map, destination.x, destination.y) &&
                user &&
                game.legalPos(destination.x, destination.y, destination.map, Boolean(user.navegando), clientId),
        );

        const exactDestination = pickRandomDestination(exactDestinations);
        if (exactDestination) {
            return exactDestination;
        }

        const fallbackDestinations = destinations.filter((destination) =>
            hasMapCell(destination.map, destination.x, destination.y),
        );

        const fallbackDestination = pickRandomDestination(fallbackDestinations);
        if (fallbackDestination) {
            return fallbackDestination;
        }

        console.log(`[tileExit] Ningun destino valido para ${source}.`);
        return undefined;
    };

    this.getFactionPortalDeniedMessage = getFactionPortalDeniedMessage;
    this.getPvpMapChangeDeniedMessage = getPvpMapChangeDeniedMessage;
    this.getMapEntryDeniedMessage = getMapEntryDeniedMessage;

    /**
     * [telep description]
     * @param  {[type]} ws     [description]
     * @param  {[type]} numMap [description]
     * @param  {[type]} posX   [description]
     * @param  {[type]} posY   [description]
     * @return {[type]}        [description]
     */
    this.telep = function (ws: RuntimeClient, numMap: number, posX: number, posY: number, source = "telep") {
        try {
            const clientId = ws.id!;
            const user = vars.personajes[clientId] as GameCharacter;
            const hasCurrentCell = hasMapCell(user.map, user.pos.x, user.pos.y);

            if (!hasCurrentCell) {
                console.log(
                    `[telep] Usuario ${user.nameCharacter} con posicion invalida ${user.map}@${user.pos.x},${user.pos.y} antes de ${source}`,
                );
            }

            if (!hasMapCell(numMap, posX, posY)) {
                console.log(
                    `[telep] Destino invalido ${numMap}@${posX},${posY} (${source}) para ${user.nameCharacter}`,
                );
                return;
            }

            if (
                user.huntersGame &&
                typeof require("./huntersGame").isArenaMap === "function" &&
                !require("./huntersGame").isArenaMap(Number(numMap))
            ) {
                handleProtocol.console("No puedes salir de la arena de Hunters Game.", "white", 0, 0, ws);
                handleProtocol.actPositionServer(user.map, user.pos, user.heading, ws);
                return;
            }

            const deniedPortalMessage = getFactionPortalDeniedMessage(user, numMap, posX, posY);

            if (deniedPortalMessage) {
                handleProtocol.console(deniedPortalMessage, "white", 0, 0, ws);
                handleProtocol.actPositionServer(
                    user.map,
                    user.pos,
                    user.heading,
                    Number(user.lastProcessedMoveId ?? 0),
                    Number(user.stateVersion ?? 0),
                    ws,
                );
                return;
            }

            if (user.map !== numMap) {
                const deniedMessage = getMapEntryDeniedMessage(user, numMap);

                if (deniedMessage) {
                    handleProtocol.console(deniedMessage, "white", 0, 0, ws);
                    handleProtocol.actPositionServer(
                        user.map,
                        user.pos,
                        user.heading,
                        Number(user.lastProcessedMoveId ?? 0),
                        Number(user.stateVersion ?? 0),
                        ws,
                    );
                    return;
                }
            }

            if (user.map !== numMap) {
                const npcApi = require("./npcs") as {
                    removeOwnerSummons: (idUser: EntityId) => void;
                };

                npcApi.removeOwnerSummons(clientId);
                user.summonTargetNpcId = 0;
            }

            fishing.cancelFishing(clientId);
            harvesting.cancelHarvesting(clientId);
            smelting.cancelSmelting(clientId);
            crafting.cancelPendingTarget(clientId);
            user.pendingMoveQueue = [];
            if (user.pendingMoveTimerId) {
                clearTimeout(user.pendingMoveTimerId);
                user.pendingMoveTimerId = null;
            }
            user.ignoreMovementUntil = Date.now() + vars.timing.walkStepMs;
            user.nextWalkAt = user.ignoreMovementUntil;

            if (hasCurrentCell) {
                vars.mapData[user.map][user.pos.y][user.pos.x].id = 0;
            }

            game.loopArea(ws, function (target: AreaTarget) {
                if (!target.isNpc && target.id != clientId) {
                    handleProtocol.deleteCharacter(target.id, ws);
                    withUserClient(target.id, (targetClient) => {
                        handleProtocol.deleteCharacter(clientId, targetClient);
                    });
                } else if (target.isNpc && vars.npcs[target.id].movement == 3) {
                    const index = vars.areaNpc[target.id].indexOf(clientId);

                    if (index > -1) {
                        vars.areaNpc[target.id].splice(index, 1);
                    }
                }

                if (target.isNpc) {
                    handleProtocol.deleteCharacter(target.id, ws);
                }
            });

            const tileExit = vars.mapa[numMap]?.[posY]?.[posX]?.tileExit;
            const tileExitDestination = game.resolveTileExitDestination(
                ws,
                tileExit,
                `${source} -> tileExit ${numMap}@${posX},${posY}`,
                { mapId: numMap, x: posX, y: posY },
            );

            if (tileExitDestination) {
                game.deleteUserToAllNpcs(clientId);
                game.telep(
                    ws,
                    tileExitDestination.map,
                    tileExitDestination.x,
                    tileExitDestination.y,
                    `${source} -> tileExit ${numMap}@${posX},${posY}`,
                );
                return;
            }

            const requestedPos = { x: posX, y: posY };
            const canUseRequestedPosDirectly =
                user.privileges === 1 && !user.navegando && !isOccupiedByAnotherEntity(numMap, requestedPos, clientId);

            let tmpPos: Position | undefined = requestedPos;

            if (!canUseRequestedPosDirectly) {
                tmpPos = resolveTeleportPositionForUser(user, numMap, posX, posY, source);
            }

            if (tmpPos && isOccupiedByAnotherEntity(numMap, tmpPos, clientId)) {
                tmpPos = resolveTeleportPositionForUser(user, numMap, posX, posY, `${source} -> occupied fallback`);
            }

            if (!tmpPos) {
                console.log(
                    "CIERRO A USUARIO " +
                        user.nameCharacter +
                        " ESTÁ EXPLOTANDO TODO MAPA " +
                        numMap +
                        " DESTINO " +
                        posX +
                        "," +
                        posY +
                        " ORIGEN " +
                        source +
                        " NAVEGANDO " +
                        user.navegando,
                );

                tmpPos = { x: 50, y: 50 };
                numMap = 1;

                user.map = numMap;
                user.pos.x = tmpPos.x;
                user.pos.y = tmpPos.y;

                vars.mapData[user.map][user.pos.y][user.pos.x].id = clientId;

                game.closeForce(clientId);

                return;
            }

            user.map = numMap;
            user.pos.x = tmpPos.x;
            user.pos.y = tmpPos.y;
            user.stateVersion = Number(user.stateVersion ?? 0) + 1;
            user.zonaSegura = safeZone.getSafeZoneFlag(user.map, user.pos);

            vars.mapData[user.map][user.pos.y][user.pos.x].id = clientId;

            socket.withFlushGroup(ws, () => {
                handleProtocol.telepMe(
                    clientId,
                    user.map,
                    user.pos,
                    user.heading,
                    Number(user.stateVersion ?? 0),
                    Number(user.lastProcessedMoveId ?? 0),
                    Math.min(vars.timing.walkStepMs, TELEPORT_CLIENT_MOVEMENT_LOCK_MS),
                    ws,
                );
                handleProtocol.selfFlagsDelta(
                    {
                        zonaSegura: Number(user.zonaSegura ?? 0),
                        seguroActivado: Boolean(user.seguroActivado),
                        seguroClanActivado: Boolean(user.seguroClanActivado),
                    },
                    ws,
                );
                handleProtocol.inmo(clientId, user.paralizado ? 2 : user.inmovilizado ? 1 : 0, ws);
                handleProtocol.selfMapMetaDelta(
                    {
                        navegando: Number(user.navegando ?? 0),
                    },
                    ws,
                );
                handleProtocol.changeBody(clientId, ws);

                game.setNewAreas(ws);
            });
            const protocolApi = require("./protocol") as {
                syncPendingReviveCastVisibilityForUser?: (movedUserId: EntityId) => void;
            };
            protocolApi.syncPendingReviveCastVisibilityForUser?.(clientId);
            dropInvisibilityOnBlockedMap(user, ws);
            game.refreshRelationshipIndexesForMember(clientId);
            game.syncPartyStateForMember(clientId);
            game.syncClanStateForMember(clientId);
        } catch (err) {
            funct.dumpError(err);
            return undefined;
        }
    };

    /**
     * [getFreeSpace description]
     * @param  {[type]} ws     [description]
     * @param  {[type]} numMap [description]
     * @param  {[type]} posX   [description]
     * @param  {[type]} posY   [description]
     * @return {[type]}        [description]
     */
    this.getFreeSpace = function (
        ws: RuntimeClient,
        numMap: number,
        posX: number,
        posY: number,
        source = "getFreeSpace",
    ): Position | undefined {
        try {
            const clientId = ws.id!;
            const user = vars.personajes[clientId] as GameCharacter;
            const tmpPos = resolveTeleportPositionForUser(user, numMap, posX, posY, source);

            if (!tmpPos) {
                console.log(
                    "CIERRO A USUARIO " +
                        user.nameCharacter +
                        " ESTÁ EXPLOTANDO TODO MAPA " +
                        numMap +
                        " DESTINO " +
                        posX +
                        "," +
                        posY +
                        " ORIGEN " +
                        source +
                        " NAVEGANDO " +
                        user.navegando,
                );

                game.closeForce(clientId);

                return;
            }

            return tmpPos;
        } catch (err) {
            funct.dumpError(err);
            return undefined;
        }
    };

    /**
     * [puedePegar description]
     * @param  {[type]} posX [description]
     * @param  {[type]} posY [description]
     * @return {[type]}      [description]
     */
    this.puedePegar = function (): boolean {
        try {
            return true;
        } catch (err) {
            funct.dumpError(err);
            return true;
        }

        return true;
    };

    /**
     * [bodyNaked description]
     * @param  {[type]} idUser [description]
     * @return {[type]}        [description]
     */
    this.bodyNaked = function (idUser: EntityId): number {
        try {
            const user = vars.personajes[idUser];
            // Las caras nuevas llevan los cuerpos nuevos de su raza.
            const newBody = raceLooks.nakedBodyOfHead(raceLooks.ownHead(user));
            if (newBody !== null) return newBody;

            const isFemale = user.idGenero == vars.genero.mujer;
            const nakedBodiesByRace: Record<number, { male: number; female: number }> =
                {
                    [vars.razas.humano]: { male: 21, female: 39 },
                    // Elfos y gnomos usan los cuerpos desnudos de humano y de enano (los mismos que dibuja el
                    // cliente, scenePreload.ts). Los 210/259/222/260 del AO original acá son otros gráficos:
                    // el 260, por ejemplo, es el Murciélago Gigante.
                    [vars.razas.elfo]: { male: 21, female: 39 },
                    [vars.razas.elfoDrow]: { male: 32, female: 40 },
                    [vars.razas.enano]: { male: 53, female: 60 },
                    [vars.razas.gnomo]: { male: 53, female: 60 },
                    [vars.razas.orco]: { male: 215, female: 217 },
                    [vars.razas.vampiro]: { male: 32, female: 40 },
                    [vars.razas.abisario]: { male: 488, female: 486 },
                    [vars.razas.goblin]: { male: 178, female: 212 },
                    [vars.razas.tauros]: { male: 529, female: 528 },
                    [vars.razas.licantropo]: { male: 531, female: 530 },
                    [vars.razas.nomuerto]: { male: 527, female: 526 },
                };
            const raceBodies = nakedBodiesByRace[user.idRaza];

            if (!raceBodies) {
                return 0;
            }

            return isFemale ? raceBodies.female : raceBodies.male;
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    /**
     * [putBodyAndHeadDead description]
     * @param  {[type]} idUser [description]
     * @return {[type]}        [description]
     */
    this.putBodyAndHeadDead = function (idUser: EntityId, killerId?: EntityId) {
        try {
            const user = vars.personajes[idUser];
            const userClient = getClientById(idUser);
            const shouldSyncVisibilityState = Boolean(user.invisibleSpell || user.hiddenSkill);
            const hadMovementRestriction = Boolean(user.inmovilizado || user.paralizado);
            const wasAlreadyDead = Boolean(user.dead);
            // Al morir montado se baja de la montura: si no, seguía "montado" con el cuerpo de muerto y al
            // revivir volvía con la ropa puesta pero marcado como montado.
            if (!wasAlreadyDead && user.mounted && dismountMount(user)) {
                require("./mounts").sendMountState(String(idUser));
            }
            fishing.cancelFishing(idUser);
            harvesting.cancelHarvesting(idUser);
            smelting.cancelSmelting(idUser);
            crafting.cancelPendingTarget(idUser);

            if (!user.navegando) {
                user.idLastHead = JSON.parse(user.idHead);
                user.idBody = 8;
                user.idHead = 500;
            } else {
                user.idBody = 87;
            }

            user.idWeapon = 0;
            user.idHelmet = 0;
            user.idShield = 0;
            resetFuerzaAgilidadBuffs(user, userClient ?? undefined);
            user.dead = 1;
            // Los combates con restauración automática no pasan al mundo de los muertos.
            const arena = require("./arena");
            const useAutomaticDeathFlow =
                require("./factionWars").shouldUseWarDeathFlow(String(idUser)) ||
                arena.isArenaCharacter(user) || Boolean(user.rankedMatchId) ||
                require("./dungeons").isDungeonInstanceMap(user.map);
            require("./summonRoom").scheduleDeadUserExit(idUser);
            require("./playerTrade").onUserLeft(String(idUser));
            user.deadWorldActive = false;
            user.invisibleSpell = false;
            user.hiddenSkill = false;
            user.hiddenSkillStartedAt = 0;
            user.hiddenSkillExpiresAt = 0;
            user.hiddenSkillCooldownUntil = 0;
            user.cooldownInvisibleSpell = 0;
            user.inmovilizado = 0;
            user.paralizado = 0;
            user.cooldownParalizado = 0;

            user.idLastHelmet = 0;
            user.idLastWeapon = 0;
            user.idLastShield = 0;

            user.idItemBody = 0;
            user.idItemWeapon = 0;
            user.idItemArrow = 0;
            user.idItemShield = 0;
            user.idItemHelmet = 0;
            user.idItemRing = 0;

            if (hadMovementRestriction && userClient) {
                handleProtocol.inmo(idUser, 0, userClient);
            }

            if (userClient) {
                if (useAutomaticDeathFlow) {
                    clearDeadWorldTransition(user);
                    user.deadWorldTransitionEndsAt = 0;
                } else {
                    scheduleDeadWorldTransition(idUser);
                }
                handleProtocol.sendMyCharacter(user);
                socket.send(userClient);
            } else if (!useAutomaticDeathFlow) {
                user.deadWorldTransitionEndsAt = Date.now() + DEAD_WORLD_DELAY_MS;
            } else {
                user.deadWorldTransitionEndsAt = 0;
            }

            loopAreaByUserId(idUser, function (target: AreaTarget) {
                if (!target.isNpc) {
                    const targetClient = getClientById(target.id);

                    if (targetClient) {
                        handleProtocol.putBodyAndHeadDead(idUser, targetClient);
                    }
                }
            });

            if (shouldSyncVisibilityState) {
                syncCharacterVisibilityForOthers(idUser);
            }

            if (!wasAlreadyDead && !require("./story").onPlayerDied(String(idUser)) && !require("./dungeons").onPlayerDied(String(idUser))) {
                announceClanMemberDeath(user);
            }

            // Un cierre puede revivir y restaurar el equipo. Debe suceder después
            // de limpiar y transmitir la muerte, sin sobrescribir esa restauración.
            require("./bloodCastle").onUserDied(String(idUser));
            require("./hungerGames").onUserDied(String(idUser));
            if (killerId !== undefined && user.huntersGame) {
                require("./huntersGame").onUserKilled(String(killerId), String(idUser));
            } else {
                require("./huntersGame").onUserDied(String(idUser));
            }
            require("./tournamentAuto").onUserDied(String(idUser));
            require("./rankedArena").onUserDied(String(idUser));
            require("./factionWars").onUserDied(String(idUser));
            arena.onUserDied(idUser);
        } catch (err) {
            funct.dumpError(err);
            return false;
        }
    };

    this.setSpellInvisibility = function (idUser: EntityId, enabled: boolean) {
        setSpellInvisibility(idUser, enabled);
    };

    this.refreshEquippedVisuals = function (idUser: EntityId) {
        const user = getCharacterById(idUser);

        if (!user) {
            return;
        }

        rebuildEquippedInventoryState(user);
        broadcastAppearance(idUser);
    };

    this.clearPartyInvitation = function (idUser: EntityId) {
        clearPartyInvitation(getCharacterById(idUser));
    };

    this.syncPartyStateForMember = function (idUser: EntityId) {
        const user = getCharacterById(idUser);

        if (!user) {
            return;
        }

        const party = normalizePartyMembership(user);

        if (party) {
            syncPartyState(party.id);
            return;
        }

        sendPartyStateToUser(idUser);
    };

    this.syncClanStateForMember = function (idUser: EntityId) {
        const user = getCharacterById(idUser);

        if (!user?.clanId) {
            sendClanStateToUser(idUser);
            return;
        }

        syncClanState(user.clanId);
    };

    this.syncClanState = function (clanId?: string | null) {
        syncClanState(clanId);
    };

    // /onlineclan: una línea por miembro conectado con su mapa y coordenadas.
    this.describeOnlineClanMembers = function (idUser: EntityId): string[] {
        const user = getCharacterById(idUser);

        if (!user?.clanId) {
            return ["No perteneces a un clan."];
        }

        const members = getOnlineClanMembers(user.clanId).sort((a, b) =>
            String(a.nameCharacter).localeCompare(String(b.nameCharacter)),
        );

        return [
            `Miembros del clan conectados: ${members.length}`,
            ...members.map((member) => `${member.nameCharacter}${member.dead ? " (muerto)" : ""} - ${formatClanMemberLocation(member)}`),
        ];
    };

    this.withClanVaultExclusive = async function <T>(clanId: string, run: () => Promise<T>): Promise<T> {
        const key = getSharedVaultKey("clan", clanId);
        let result: T;
        await queueSharedVaultPersistence(key, async () => {
            if (sharedVaultSessions.has(key))
                throw new Error("Cierra la bóveda del clan antes de subir de nivel. Otro miembro puede estar usándola");
            result = await run();
        });
        return result!;
    };

    this.refreshRelationshipIndexesForMember = function (
        idUser: EntityId,
        previousPartyId?: string | null,
        previousClanId?: string | null,
    ) {
        const user = getCharacterById(idUser);

        updatePartyIndexForUser(user, previousPartyId ?? user?.partyId);
        updateClanIndexForUser(user, previousClanId ?? user?.clanId);
    };

    this.clearRelationshipStateCache = function (idUser: EntityId) {
        clearRelationshipStateCache(idUser);
    };

    this.inviteToParty = function (idUser: EntityId, targetId: EntityId) {
        const user = getCharacterById(idUser);
        const target = getCharacterById(targetId);

        if (!user || !target) {
            return { ok: false, message: "El usuario no está disponible." };
        }

        if (!user.connected || user.cerrado || !hasOpenClientById(user.id)) {
            return { ok: false, message: "Tu personaje no tiene una conexión válida en este momento." };
        }

        if (!target.connected || target.cerrado || !hasOpenClientById(target.id)) {
            return { ok: false, message: `${target.nameCharacter} no está online.` };
        }

        if (isSameEntityId(idUser, targetId)) {
            return { ok: false, message: "No puedes invitarte a ti mismo." };
        }

        normalizePartyMembership(user);
        normalizePartyMembership(target);

        if (target.partyId) {
            return { ok: false, message: `${target.nameCharacter} ya está en una party.` };
        }

        const party = normalizePartyMembership(user);

        if (party) {
            if (!isSameEntityId(party.leaderId, idUser)) {
                return { ok: false, message: "Solo el líder de la party puede invitar jugadores." };
            }

            if (party.memberIds.length >= PARTY_MAX_MEMBERS) {
                return { ok: false, message: "La party ya alcanzó el máximo de 10 miembros." };
            }
        }

        if (!arePartyAlignmentsCompatible(user, target)) {
            return {
                ok: false,
                message: "Solo puedes hacer party con personas de tu misma facción.",
            };
        }

        target.partyInvitationFrom = idUser;
        target.partyInvitationExpiresAt = Date.now() + PARTY_INVITATION_MS;

        return { ok: true, message: `${target.nameCharacter} recibió la invitación a tu party.` };
    };

    this.acceptPartyInvitation = function (idUser: EntityId) {
        const user = getCharacterById(idUser);

        if (!user) {
            return { ok: false, message: "No se pudo procesar la invitación." };
        }

        normalizePartyMembership(user);

        if (user.partyId) {
            clearPartyInvitation(user);
            return { ok: false, message: "Ya estás en una party." };
        }

        if (
            !user.partyInvitationFrom ||
            !user.partyInvitationExpiresAt ||
            user.partyInvitationExpiresAt <= Date.now()
        ) {
            clearPartyInvitation(user);
            return { ok: false, message: "No tienes ninguna invitación de party pendiente." };
        }

        const inviter = getCharacterById(user.partyInvitationFrom);

        if (!inviter || !inviter.connected || inviter.cerrado || !hasOpenClientById(inviter.id)) {
            clearPartyInvitation(user);
            return { ok: false, message: "La invitación ya no es válida." };
        }

        let party = normalizePartyMembership(inviter);

        if (!party) {
            const partyId = `party-${Date.now()}-${inviter.id}`;
            party = {
                id: partyId,
                leaderId: inviter.id,
                memberIds: [inviter.id],
            };
            vars.parties[partyId] = party;
            const previousInviterPartyId = inviter.partyId;
            inviter.partyId = partyId;
            inviter.partyLeaderId = inviter.id;
            updatePartyIndexForUser(inviter, previousInviterPartyId);
        }

        if (!isSameEntityId(party.leaderId, inviter.id)) {
            clearPartyInvitation(user);
            return { ok: false, message: "Solo el líder original puede sumar nuevos miembros." };
        }

        if (party.memberIds.length >= PARTY_MAX_MEMBERS) {
            clearPartyInvitation(user);
            return { ok: false, message: "La party ya alcanzó el máximo de 10 miembros." };
        }

        if (!isPartyCompatibleWithUser(party, user)) {
            clearPartyInvitation(user);
            return {
                ok: false,
                message: "Solo puedes hacer party con personas de tu misma facción.",
            };
        }

        if (!party.memberIds.some((memberId) => isSameEntityId(memberId, user.id))) {
            party.memberIds.push(user.id);
        }

        const previousUserPartyId = user.partyId;
        user.partyId = party.id;
        user.partyLeaderId = party.leaderId;
        clearPartyInvitation(user);
        updatePartyIndexForUser(user, previousUserPartyId);

        party.memberIds.forEach((memberId) => {
            const member = getCharacterById(memberId);

            if (member) {
                const previousMemberPartyId = member.partyId;
                member.partyId = party!.id;
                member.partyLeaderId = party!.leaderId;
                updatePartyIndexForUser(member, previousMemberPartyId);
            }
        });

        syncPartyState(party.id);
        return { ok: true, message: `Te uniste a la party de ${inviter.nameCharacter}.` };
    };

    this.leaveParty = function (idUser: EntityId) {
        const user = getCharacterById(idUser);
        const party = normalizePartyMembership(user);

        if (!user || !party) {
            if (user) {
                user.partyId = null;
                user.partyLeaderId = null;
            }

            return { ok: false, message: "No estás en una party." };
        }

        const previousPartyId = user.partyId;
        party.memberIds = party.memberIds.filter((memberId) => !isSameEntityId(memberId, idUser));
        // Salir de la party en una mazmorra de grupo te deja afuera (dungeons.ts).
        require("./dungeons").onLeftParty(idUser);
        user.partyId = null;
        user.partyLeaderId = null;
        updatePartyIndexForUser(user, previousPartyId);

        if (isSameEntityId(party.leaderId, idUser)) {
            disbandParty(party.id);
            sendPartyStateToUser(idUser);
            return { ok: true, message: "Disolviste la party." };
        }

        if (party.memberIds.length <= 1) {
            disbandParty(party.id);
            sendPartyStateToUser(idUser);
            return { ok: true, message: "Saliste de la party." };
        }

        party.memberIds.forEach((memberId) => {
            const member = getCharacterById(memberId);

            if (member) {
                member.partyLeaderId = party.leaderId;
            }
        });

        sendPartyStateToUser(idUser);
        syncPartyState(party.id);
        return { ok: true, message: "Saliste de la party." };
    };

    this.kickPartyMember = function (idUser: EntityId, targetId: EntityId) {
        const user = getCharacterById(idUser);
        const target = getCharacterById(targetId);
        const party = normalizePartyMembership(user);

        if (!user || !target || !party) {
            return { ok: false, message: "No se pudo procesar la party." };
        }

        if (!isSameEntityId(party.leaderId, idUser)) {
            return { ok: false, message: "Solo el líder de la party puede echar miembros." };
        }

        if (isSameEntityId(idUser, targetId)) {
            return { ok: false, message: "No puedes echarte a ti mismo. Usa /salirparty para cerrar la party." };
        }

        if (!isSameParty(idUser, targetId)) {
            return { ok: false, message: `${target.nameCharacter} no está en tu party.` };
        }

        const previousTargetPartyId = target.partyId;
        party.memberIds = party.memberIds.filter((memberId) => !isSameEntityId(memberId, targetId));
        require("./dungeons").onLeftParty(targetId);
        target.partyId = null;
        target.partyLeaderId = null;
        updatePartyIndexForUser(target, previousTargetPartyId);
        sendPartyStateToUser(targetId);

        if (party.memberIds.length <= 1) {
            disbandParty(party.id);
            syncPartyState(party.id);
            return { ok: true, message: `${target.nameCharacter} fue expulsado de la party.` };
        }

        syncPartyState(party.id);
        return { ok: true, message: `${target.nameCharacter} fue expulsado de la party.` };
    };

    this.interruptPendingLogoutOnAttack = function (idUser: EntityId, reason?: string) {
        interruptPendingLogoutOnAttack(idUser, reason);
    };

    /**
     * [revivirUsuario description]
     * @param  {[type]} idUser [description]
     * @return {[type]}        [description]
     */
    this.revivirUsuario = function (
        idUser: EntityId,
        options?: {
            hp?: number;
            mana?: number;
            /** Revive con la vida y el maná al máximo, ya con el bono del equipo que vuelve a ponerse. */
            full?: boolean;
        },
    ) {
        try {
            const session = getOnlineSessionById(idUser);

            if (!session) {
                return 0;
            }

            const { user, client } = session;
            const reviveOnWater = game.hayAgua(user.map, user.pos);

            resetFuerzaAgilidadBuffs(user, client);

            if (user.navegando && !reviveOnWater) {
                console.log(
                    `[revivirUsuario] Limpio navegando de ${user.nameCharacter} en ${user.map}@${user.pos.x},${user.pos.y}`,
                );
                user.navegando = 0;
            }

            user.hp = Math.max(0, Math.min(Number(options?.hp ?? user.maxHp), user.maxHp));
            user.mana = Math.max(0, Math.min(Number(options?.mana ?? user.mana), user.maxMana));
            user.dead = 0;
            clearDeadWorldTransition(user);
            user.deadWorldActive = false;
            user.deadWorldTransitionEndsAt = 0;

            if (isAdminSummonedBot(user)) {
                restoreAutoEquippedInventoryState(user);
                enforceAdminSummonedBotMaxBuffs(user, Date.now());
                user.nextUseItemAt = 0;
                user.nextUseItemAfterMeleeAt = 0;
            } else {
                rebuildEquippedInventoryState(user);
            }

            // Al morir se desequipa todo y el máximo pierde el bono del set: vuelve con el equipo.
            refreshEquipmentVitals(user, false);
            if (options?.full) {
                user.hp = safeNumber(user.maxHp);
                user.mana = safeNumber(user.maxMana);
            }

            if (user.navegando && reviveOnWater) {
                applyBoatVisualState(user);
            } else {
                user.idHead = user.idLastHead;
            }

            handleProtocol.selfVitalsDelta(
                buildSelfVitalsPayload(user as unknown as Record<string, unknown>),
                client,
            );
            handleProtocol.selfMapMetaDelta(
                {
                    navegando: Number(user.navegando ?? 0),
                },
                client,
            );
            handleProtocol.changeBody(idUser, client);
            syncVisibleCharactersForViewer(idUser);
            game.syncUserNpcVisibility(idUser);

            if (isAdminSummonedBot(user)) {
                broadcastCharacterVitalsDelta(user);
                broadcastCharacterSnapshot(user);
            }

            game.loopArea(client, function (target: AreaTarget) {
                if (!target.isNpc) {
                    const targetClient = getClientById(target.id);

                    if (!targetClient) {
                        return;
                    }

                    handleProtocol.revivirUsuario(idUser, targetClient);
                    handleProtocol.changeBody(idUser, targetClient);
                    handleProtocol.sendCharacter(user as any, target.id);
                    socket.send(targetClient);
                }
            });
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    this.resetFuerzaAgilidadBuffs = function (idUser: EntityId) {
        const session = getOnlineSessionById(idUser);

        if (!session) {
            return;
        }

        resetFuerzaAgilidadBuffs(session.user, session.client);
    };

    const formatSignedAverage = (delta: number): string => {
        const normalized = Math.round(delta * 10) / 10;
        const magnitude = Math.abs(normalized);
        const body = Number.isInteger(magnitude) ? String(magnitude) : magnitude.toFixed(1);

        if (normalized > 0) {
            return `+${body}`;
        }

        if (normalized < 0) {
            return `-${body}`;
        }

        return "+0";
    };

    /**
     * [checkUserLevel description]
     * @param  {[type]} idUser [description]
     * @return {[type]}        [description]
     */
    this.checkUserLevel = function (idUser: EntityId) {
        try {
            const session = getOnlineSessionById(idUser);
            let leveledUp = false;

            if (!session) {
                return;
            }

            const { user, client } = session;
            const wasNewbie = isNewbieCharacter(user);
            let gainedHp = 0;
            let gainedMana = 0;
            let gainedHit = 0;
            let gainedSkillPoints = 0;

            normalizeExperienceFields(user);

            if (user.exp < user.expNextLevel) {
                handleProtocol.actExp(user.exp, client);
                return;
            }

            while (user.exp >= user.expNextLevel) {
                if (user.level >= balance.MAX_EXP_LEVEL) {
                    break;
                }

                user.level++;
                leveledUp = true;
                user.exp -= user.expNextLevel;

                user.expNextLevel = balance.getLegacyExpNextLevelForLevel(user.level);

                const aumentoHP = balance.rollHpGain(user.idClase, user.attrConstitucion);
                const newMaxHp = getBaseMaxHp(user) + aumentoHP;
                const newMaxMana = balance.getMaxManaForLevel(user.idClase, user.attrInteligencia, user.level);
                const newMinHit = balance.getMinHitForLevel(user.idClase, user.level);
                const newMaxHit = balance.getMaxHitForLevel(user.idClase, user.level);

                const aumentoMana = newMaxMana - getBaseMaxMana(user);
                const aumentoHIT = newMaxHit - user.maxHit;

                user.maxHp = newMaxHp;
                user.maxMana = newMaxMana;
                refreshEquipmentVitals(user, false);
                user.hp = user.maxHp;
                user.mana = user.maxMana;

                user.minHit = newMinHit;
                user.maxHit = newMaxHit;

                const skillPointsGained = skills.grantLevelUpSkillPoints(user);
                gainedHp += aumentoHP;
                gainedMana += aumentoMana;
                gainedHit += aumentoHIT;
                gainedSkillPoints += skillPointsGained;

                handleProtocol.console("¡Has subido a nivel " + user.level + "!", "red", 1, 0, client);

                handleProtocol.console("¡Has ganado " + aumentoHP + " puntos de vida!", "red", 1, 0, client);

                if (skillPointsGained > 0) {
                    handleProtocol.console(
                        "Has ganado " + skillPointsGained + " skillpoints.",
                        "white",
                        1,
                        0,
                        client,
                    );
                    skills.sendSkillsState(user);
                }

                if (aumentoMana) {
                    handleProtocol.console("¡Has ganado " + aumentoMana + " puntos de maná!", "red", 1, 0, client);
                }

                handleProtocol.console("¡Tu golpe máximo aumento en " + aumentoHIT + " puntos!", "red", 1, 0, client);
                handleProtocol.console("¡Tu golpe mínimo aumento en " + aumentoHIT + " puntos!", "red", 1, 0, client);

                handleProtocol.actMyLevel(idUser, client);
                unequipRestrictedNewbieItems(user, client);
            }

            if (leveledUp) {
                const promedio = balance.getHpAverageDelta(user.idClase, user.attrConstitucion);
                handleProtocol.console(
                    "Promedio: " + formatSignedAverage(promedio),
                    "#f6d98a",
                    1,
                    0,
                    client,
                );
                handleProtocol.levelUpNotice(
                    {
                        level: user.level,
                        hp: gainedHp,
                        mana: gainedMana,
                        hit: gainedHit,
                        skillPoints: gainedSkillPoints,
                    },
                    client,
                );
                emitCharacterFxToUserArea(idUser, LEVEL_UP_FX_ID);
                emitCharacterSoundToUserArea(idUser, vars.arSounds.SND_NIVEL);
                // Con el nivel nuevo se puede abrir la puerta de la mazmorra que sigue.
                require("./dungeonEntrances").avisar(idUser);
                const graduatedFromNewbie = wasNewbie && !isNewbieCharacter(user);
                if (
                    !graduatedFromNewbie ||
                    !sendNewbieGraduateToNix(user, client, `checkUserLevel ${user.level} newbie`)
                ) {
                    relocateUserIfCurrentMapLevelDenied(user, client, `checkUserLevel ${user.level}`);
                }
                void persistCharacterSnapshot(user, { connected: true }).catch((error: unknown) => {
                    funct.dumpError(error);
                });
            }
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    this.consumeSpellAreaTargets = function (): EntityId[] {
        const targetIds = lastSpellAreaTargetIds;
        lastSpellAreaTargetIds = [];
        return targetIds;
    };

    this.getFriendlyFireBlockReason = function (attackerId: EntityId, victimId: EntityId): string | null {
        const attacker = getCharacterById(attackerId);
        const victim = getCharacterById(victimId);

        if (!attacker || !victim || attacker.isNpc || victim.isNpc) {
            return null;
        }

        return getFriendlyFireBlockReason(
            attackerId,
            victimId,
            getChallengeManager().getCombatRelation(attacker, victim),
        );
    };

    this.setSummonTargetNpc = function (idUser: EntityId, idNpc: EntityId) {
        try {
            const user = vars.personajes[idUser] as GameCharacter | undefined;
            const npc = vars.npcs[idNpc] as GameNpc | undefined;

            if (!user) {
                return;
            }

            if (!npc || npc.map !== user.map || npc.hp <= 0) {
                user.summonTargetNpcId = 0;
                return;
            }

            if (npc.summonedByUserId && String(npc.summonedByUserId) === String(idUser)) {
                user.summonTargetNpcId = 0;
                return;
            }

            user.summonTargetNpcId = idNpc;
        } catch (err) {
            funct.dumpError(err);
        }
    };

    this.clearSummonTargetNpc = function (idUser: EntityId) {
        try {
            const user = vars.personajes[idUser] as GameCharacter | undefined;

            if (!user) {
                return;
            }

            user.summonTargetNpcId = 0;
        } catch (err) {
            funct.dumpError(err);
        }
    };

    /**
     * [quitarUserInvItem description]
     * @param  {[type]} idUser [description]
     * @param  {[type]} idPos  [description]
     * @param  {[type]} cant   [description]
     * @return {[type]}        [description]
     */
    this.quitarUserInvItem = function (idUser: EntityId, idPos: number | string, cant: number) {
        try {
            const user = getCharacterById(idUser);

            if (!user) {
                return 0;
            }

            const normalizedPos = String(idPos);
            const item = user.inv[normalizedPos];

            if (user.pvpChar) return;

            if (!item) {
                syncUnequippedItemVisuals(user, normalizedPos);

                return 0;
            }

            item.cant -= cant;

            const client = getClientById(idUser);

            if (client) {
                handleProtocol.quitarUserInvItem(idUser, normalizedPos, cant, client);
            }

            if (item.cant <= 0) {
                item.equipped = 0;
                syncUnequippedItemVisuals(user, normalizedPos);

                delete user.inv[normalizedPos];
            }
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    this.reorderSpell = async function (idUser: EntityId, sourceSlot: number, targetSlot: number): Promise<void> {
        const user = vars.personajes[idUser] as GameCharacter | undefined;

        if (!user) {
            return;
        }

        user.spells = normalizeSpellRecord(user.spells);

        const sourceKey = String(sourceSlot);
        const targetKey = String(targetSlot);
        const sourceSpell = user.spells[sourceKey];
        const targetSpell = user.spells[targetKey];

        if (
            sourceSlot < 1 ||
            targetSlot < 1 ||
            sourceSlot > MAX_USER_SPELLS ||
            targetSlot > MAX_USER_SPELLS
        ) {
            return;
        }

        if (!sourceSpell) {
            return;
        }

        if (targetSpell) {
            user.spells[sourceKey] = targetSpell;
        } else {
            delete user.spells[sourceKey];
        }

        user.spells[targetKey] = sourceSpell;

        await persistCharacterSpells(user);
    };

    /**
     * [userSpellNpc description]
     * @param  {[type]} idUser  [description]
     * @param  {[type]} idNpc   [description]
     * @param  {[type]} idSpell [description]
     * @return {[type]}         [description]
     */
    this.userSpellNpc = function (idUser: EntityId, idNpc: EntityId, idSpell: number): number | SpellEffect {
        try {
            resetSpellAreaTargets();
            const user = getCharacterById(idUser);
            const npc = vars.npcs[idNpc];

            if (!user || !npc) {
                return 0;
            }

            trainCharacterSkill(user, skills.SKILLS.magia);

            const datSpell = vars.datSpell[idSpell];
            const isHostileSpell = isOffensiveSpellData(datSpell);

            if (isHostileSpell) {
                const castleDeniedMessage =
                    require("./clanCastles").getCastleAttackDeniedMessage(user, npc) ||
                    require("./factionWars").getKingAttackDeniedMessage(user, npc) ||
                    require("./dungeons").getNpcInvulnerableReason(npc, user, "hechizo");
                if (castleDeniedMessage) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(castleDeniedMessage, "white", 1, 0, userClient);
                    });
                    return 0;
                }
            }

            if (Number(datSpell?.subeHp ?? 0) === 1) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(
                        "No puedes lanzar hechizos de curación sobre NPCs.",
                        "white",
                        0,
                        0,
                        userClient,
                    );
                });
                return 0;
            }

            let dmg = 0;
            let spellEffect: "Paraliza" | "Inmoviliza" | "Envenena" | null = null;
            const hpBeforeSpell = Number(npc.hp ?? 0);

            if (isHostileSpell) {
                markNpcAggressor(idNpc, idUser);
            }

            if (datSpell.paraliza || datSpell.paralizaarea) {
                if (npc.npcType == 6) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            "Este hechizo no funciona sobre esta criatura.",
                            "white",
                            1,
                            0,
                            userClient,
                        );
                    });
                    if (!datSpell.paralizaarea) {
                        return 0;
                    }
                } else {
                    npc.paralizado = 1;
                    npc.cooldownParalizado = +Date.now();
                    broadcastNpcSnapshot(npc);

                    spellEffect = "Paraliza";
                }

                if (datSpell.paralizaarea) {
                    applyParalizaAreaToNpcs(user, npc.id);
                    if (!spellEffect && lastSpellAreaTargetIds.length > 0) {
                        spellEffect = "Paraliza";
                    }
                    if (!spellEffect) {
                        return 0;
                    }
                }
            } else if (datSpell.inmoviliza) {
                if (npc.npcType == 6) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            "Este hechizo no funciona sobre esta criatura.",
                            "white",
                            1,
                            0,
                            userClient,
                        );
                    });
                    return 0;
                } else {
                    npc.inmovilizado = 1;
                    npc.cooldownParalizado = +Date.now();
                    broadcastNpcSnapshot(npc);

                    spellEffect = "Inmoviliza";
                }
            } else {
                if (datSpell.subeHp === 1) {
                    //Cura HP
                    let curo = getPlayerHealingAmount(funct.randomIntFromInterval(datSpell.minHp, datSpell.maxHp));

                    if (npc.hp + curo > npc.maxHp) {
                        curo = npc.maxHp - npc.hp;
                    }

                    npc.hp += curo;

                    dmg = -curo;
                } else if (datSpell.subeHp == 2 || datSpell.subeHp == 3 || datSpell.subeHp == 4) {
                    if (Number(datSpell.subeHp) === 3) {
                        if (
                            npc.pos.x > user.pos.x + 1 ||
                            npc.pos.x < user.pos.x - 1 ||
                            npc.pos.y > user.pos.y + 10 ||
                            npc.pos.y < user.pos.y - 10
                        ) {
                            withUserClient(idUser, (userClient) => {
                                handleProtocol.console("El objetivo está demasiado lejos.", "white", 1, 0, userClient);
                            });
                            return 0;
                        }
                    }

                    const areaSpell = Number(datSpell.subeHp) === 3 || Number(datSpell.subeHp) === 4;

                    if (areaSpell && require("./npcPowers").hasSpecialPower(npc, 2)) {
                        applyAreaSpellDamageToNpcs(user, datSpell, npc.id);
                    } else {
                        dmg = applyNpcSpellDamage(user, npc, datSpell);

                        if (areaSpell) {
                            applyAreaSpellDamageToNpcs(user, datSpell, npc.id);
                        }
                    }
                } else if (Number(datSpell.envenena ?? 0) > 0) {
                    npc.envenenado = Number(datSpell.envenena);
                    spellEffect = "Envenena";
                }
            }

            withUserClient(idUser, (userClient) => {
                handleProtocol.console(
                    "Has lanzado " + datSpell.name + " sobre " + npc.nameCharacter,
                    "red",
                    1,
                    0,
                    userClient,
                );
            });

            if (dmg > 0) {
                const petDamage = applyMountNpcAttack(user, npc, dmg, "magic");
                const totalDamage = dmg + petDamage;

                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(
                        "Le has quitado " + dmg + " puntos de vida a " + npc.nameCharacter,
                        "red",
                        1,
                        0,
                        userClient,
                    );

                    if (petDamage > 0) {
                        handleProtocol.console(
                            "La Mascota ha causado " + petDamage + " puntos de daño.",
                            "#E69500",
                            1,
                            0,
                            userClient,
                        );
                    }
                });

                game.loopAreaPos(npc.map, npc.pos, function (target: GameCharacter) {
                    withUserClient(target.id, (targetClient) => {
                        handleProtocol.playSound(
                            idNpc,
                            Number(npc.snd2 ?? 0) > 0 ? Number(npc.snd2) : vars.arSounds.SND_IMPACTO2,
                            targetClient,
                        );
                    });
                });

                game.calcularExp(idUser, idNpc, totalDamage);
                dmg = totalDamage;
            } else if (dmg < 0) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(
                        "Le has curado " + Math.abs(dmg) + " puntos de vida a " + npc.nameCharacter,
                        "red",
                        1,
                        0,
                        userClient,
                    );
                });
            }

            if (Number(npc.hp ?? 0) < hpBeforeSpell) {
                require("./npcPowers").onDamagedByUser(npc, user, hpBeforeSpell);
                elementalEffects.rememberTarget(user, idNpc, true);
            }

            if (dmg !== 0) {
                broadcastNpcVitalsDelta(npc);
            }

            return spellEffect ?? dmg;
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    /**
     * [userSpellUser description]
     * @param  {[type]} idUser         [description]
     * @param  {[type]} idUserAttacked [description]
     * @param  {[type]} idSpell        [description]
     * @return {[type]}                [description]
     */
    this.userSpellUser = function (
        idUser: EntityId,
        idUserAttacked: EntityId,
        idSpell: number,
    ): number | UserSpellEffect {
        try {
            resetSpellAreaTargets();
            const user = getCharacterById(idUser);
            const userAttacked = getCharacterById(idUserAttacked);

            if (!user || !userAttacked) {
                return 0;
            }

            if (idUser !== idUserAttacked && (isJailTile(user) || isJailTile(userAttacked))) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(
                        "No puedes lanzar hechizos sobre otros usuarios en la carcel.",
                        "white",
                        0,
                        0,
                        userClient,
                    );
                });
                return 0;
            }

            trainCharacterSkill(user, skills.SKILLS.magia);

            const arenaCombat = isArenaCombat(user, userAttacked);
            const challengeCombatRelation = getChallengeManager().getCombatRelation(user, userAttacked);
            const datSpell = vars.datSpell[idSpell];
            const removesInvisibility = String(datSpell.name ?? "").toLowerCase() === "remover invisibilidad";
            const isOffensiveSpell = idUser !== idUserAttacked && isOffensiveSpellData(datSpell);
            const factionWars = getFactionWars();
            const isSupportSpellCast = idUser !== idUserAttacked && isSupportSpell(datSpell);
            const huntersDeniedReason = isOffensiveSpell
                ? (getHuntersGame().getAttackDeniedReason(user, userAttacked) ??
                  require("./dungeons").getAttackDeniedReason(user, userAttacked))
                : null;
            if (huntersDeniedReason) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(huntersDeniedReason, "white", 0, 0, userClient);
                });
                return 0;
            }

            if (
                vars.mapData[user.map].pk &&
                !user.isNpc &&
                idUser != idUserAttacked &&
                isOffensiveSpell &&
                !arenaCombat &&
                !factionWars.isWarCombat(idUser, idUserAttacked) &&
                isBlockedBySafeZone(user, userAttacked)
            ) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(
                        "No puedes atacar a otro usuario estando en una zona segura.",
                        "white",
                        0,
                        0,
                        userClient,
                    );
                });
                return 0;
            }

            if (datSpell.invisibilidad && safeZone.isInvisibilityBlockedMap(userAttacked.map)) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(safeZone.INVISIBILITY_BLOCKED_MESSAGE, "white", 0, 0, userClient);
                });
                return 0;
            }

            if (datSpell.invisibilidad && getChallengeManager().isCharacterInActiveMatch(user)) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(
                        "[Retos] No puedes usar invisibilidad dentro de la arena.",
                        "white",
                        0,
                        0,
                        userClient,
                    );
                });
                return 0;
            }

            if (!arenaCombat && challengeCombatRelation === "ally" && isOffensiveSpell) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(
                        "[Retos] No puedes atacar a tu compañero de equipo.",
                        "white",
                        0,
                        0,
                        userClient,
                    );
                });
                return 0;
            }

            if (isOffensiveSpell && !arenaCombat) {
                const warDeniedReason = factionWars.getAttackDeniedReason(user, userAttacked);
                if (warDeniedReason) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(warDeniedReason, "white", 0, 0, userClient);
                    });
                    return 0;
                }

                const friendlyFireReason = getFriendlyFireBlockReason(
                    idUser,
                    idUserAttacked,
                    challengeCombatRelation,
                );
                if (friendlyFireReason) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(friendlyFireReason, "white", 0, 0, userClient);
                    });
                    return 0;
                }
            }

            if (isSupportSpellCast) {
                const warSupportDeniedReason = factionWars.getSupportDeniedReason(user, userAttacked);
                if (warSupportDeniedReason) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(warSupportDeniedReason, "white", 0, 0, userClient);
                    });
                    return 0;
                }
            }

            if (
                idUser !== idUserAttacked &&
                !user.criminal &&
                userAttacked.criminal &&
                isSupportSpell(datSpell) &&
                !canCitizenSupportCriminal(user, userAttacked)
            ) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(
                        "Los ciudadanos no pueden lanzar hechizos de soporte sobre criminales.",
                        "white",
                        0,
                        0,
                        userClient,
                    );
                });
                return 0;
            }

            if (isOffensiveSpell) {
                interruptPendingLogoutOnAttack(idUserAttacked);
            }

            let dmg = 0;
            let spellEffect:
                | "Paraliza"
                | "Inmoviliza"
                | "Remueve"
                | "Agilidad"
                | "Fuerza"
                | "Invisibilidad"
                | "RemueveInvisibilidad"
                | "Envenena"
                | "CuraVeneno"
                | "Ceguera"
                | "Estupidez"
                | "Mana"
                | "Hambre"
                | "Sed"
                | "Morph"
                | "Protec"
                | "Elemental"
                | null = null;

            if (datSpell.paraliza || datSpell.paralizaarea) {
                if (idUser == idUserAttacked) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console("¡No puedes atacarte a ti mismo!", "white", 1, 0, userClient);
                    });
                    return 0;
                }

                if (userAttacked.paralizado || userAttacked.inmovilizado) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console("El objetivo ya está paralizado", "white", 1, 0, userClient);
                    });
                    return 0;
                }

                if (!applyOpenWorldAttackRules(user, userAttacked, arenaCombat)) {
                    return 0;
                }

                markUsersInPvpCombat(user, userAttacked);

                if (shouldAvoidParalysis(userAttacked) || resistsParalysisBySet(userAttacked)) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console("El objetivo evitó la parálisis.", "white", 1, 0, userClient);
                    });
                    return 0;
                }

                const controlAppliedAt = Date.now();
                userAttacked.paralizado = 1;
                userAttacked.cooldownParalizado = controlAppliedAt;

                withUserClient(idUserAttacked, (targetClient) => {
                    handleProtocol.inmo(idUserAttacked, 2, targetClient);
                });
                broadcastCharacterSnapshot(userAttacked);

                spellEffect = "Paraliza";
            } else if (datSpell.inmoviliza) {
                if (idUser == idUserAttacked) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console("¡No puedes atacarte a ti mismo!", "white", 1, 0, userClient);
                    });
                    return 0;
                }

                if (userAttacked.paralizado || userAttacked.inmovilizado) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console("El objetivo ya está inmobilizado", "white", 1, 0, userClient);
                    });
                    return 0;
                }

                if (!applyOpenWorldAttackRules(user, userAttacked, arenaCombat)) {
                    return 0;
                }

                markUsersInPvpCombat(user, userAttacked);

                if (resistsParalysisBySet(userAttacked)) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console("El objetivo evitó la inmovilización.", "white", 1, 0, userClient);
                    });
                    return 0;
                }

                const controlAppliedAt = Date.now();
                userAttacked.inmovilizado = 1;
                userAttacked.cooldownParalizado = controlAppliedAt;

                withUserClient(idUserAttacked, (targetClient) => {
                    handleProtocol.inmo(idUserAttacked, 1, targetClient);
                });
                broadcastCharacterSnapshot(userAttacked);

                spellEffect = "Inmoviliza";
            } else if (datSpell.removerParalisis) {
                if (!userAttacked.inmovilizado && !userAttacked.paralizado) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console("El objetivo no está paralizado", "white", 1, 0, userClient);
                    });
                    return 0;
                }

                if (Number(userAttacked.challengeLockedUntil ?? 0) > Date.now()) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            "[Retos] Ese personaje sigue inmovilizado por la cuenta regresiva.",
                            "white",
                            1,
                            0,
                            userClient,
                        );
                    });
                    return 0;
                }

                userAttacked.inmovilizado = 0;
                userAttacked.paralizado = 0;
                userAttacked.cooldownParalizado = 0;

                withUserClient(idUserAttacked, (targetClient) => {
                    handleProtocol.inmo(idUserAttacked, 0, targetClient);
                });
                broadcastCharacterSnapshot(userAttacked);

                spellEffect = "Remueve";
            } else if (datSpell.invisibilidad) {
                setSpellInvisibility(idUserAttacked, true);
                spellEffect = "Invisibilidad";
            } else if (removesInvisibility) {
                setSpellInvisibility(idUserAttacked, false);
                spellEffect = "RemueveInvisibilidad";
            } else if (Number(datSpell.protec ?? 0) > 0) {
                if (idUser !== idUserAttacked) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            "No puedes lanzar este hechizo sobre otros usuarios.",
                            "white",
                            1,
                            0,
                            userClient,
                        );
                    });
                    return 0;
                }

                userAttacked.protec = Number(datSpell.protec);
                userAttacked.cooldownProtec = Date.now();
                spellEffect = "Protec";
            } else if (datSpell.escudoPropio || datSpell.escudoAliado || Number(datSpell.evasionViento ?? 0) === 1) {
                const result = castElementalBuff(user, userAttacked, datSpell);
                if (!result) {
                    return 0;
                }
                spellEffect = result;
            } else if (Number(datSpell.silencioTotal ?? 0) > 0 && ![2, 3, 4].includes(Number(datSpell.subeHp ?? 0))) {
                // Prisión de agua: sin daño, solo el silencio.
                if (idUser == idUserAttacked) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console("¡No puedes atacarte a ti mismo!", "white", 1, 0, userClient);
                    });
                    return 0;
                }

                if (!applyOpenWorldAttackRules(user, userAttacked, arenaCombat)) {
                    return 0;
                }

                markUsersInPvpCombat(user, userAttacked);
                if (!applyElementalStatusOnHit(user, userAttacked, datSpell)) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console("El objetivo ya está silenciado.", "white", 1, 0, userClient);
                    });
                    return 0;
                }
                spellEffect = "Elemental";
            } else if (Number(datSpell.morph ?? 0) === 1) {
                const morphBodies = [5, 6, 9, 10, 13, 42, 51, 59, 68, 71, 73, 88];
                if (userAttacked.navegando || userAttacked.dead || userAttacked.mounted) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            "No puedes usar este hechizo contra una mascota.",
                            "white",
                            1,
                            0,
                            userClient,
                        );
                    });
                    return 0;
                }

                userAttacked.morphBody = Number(userAttacked.idBody ?? 0);
                userAttacked.cooldownMorph = Date.now();
                userAttacked.idBody = morphBodies[funct.randomIntFromInterval(0, morphBodies.length - 1)];
                broadcastAppearance(idUserAttacked);
                spellEffect = "Morph";
            } else {
                if (datSpell.subeHp === 1) {
                    //Cura HP
                    let curo = getPlayerHealingAmount(funct.randomIntFromInterval(datSpell.minHp, datSpell.maxHp));

                    if (userAttacked.hp + curo > userAttacked.maxHp) {
                        curo = userAttacked.maxHp - userAttacked.hp;
                    }

                    userAttacked.hp += curo;

                    dmg = -curo;
                } else if (datSpell.subeHp == 2 || datSpell.subeHp == 3 || datSpell.subeHp == 4) {
                    //Resta HP
                    if (idUser == idUserAttacked) {
                        withUserClient(idUser, (userClient) => {
                            handleProtocol.console("¡No puedes atacarte a ti mismo!", "white", 1, 0, userClient);
                        });
                        return 0;
                    }

                    if (!applyOpenWorldAttackRules(user, userAttacked, arenaCombat)) {
                        return 0;
                    }

                    markUsersInPvpCombat(user, userAttacked);

                    breakHiddenSkillOnPvPDamageAttack(idUser);

                    const resisted = applyUserSpellDamage(user, userAttacked, datSpell);
                    if (resisted == null) {
                        withUserClient(idUser, (userClient) => {
                            handleProtocol.console("El objetivo evitó el hechizo.", "white", 1, 0, userClient);
                        });
                        return 0;
                    }

                    dmg = resisted;
                    applyElementalStatusOnHit(user, userAttacked, datSpell);

                    if (Number(datSpell.subeHp) === 3 || Number(datSpell.subeHp) === 4) {
                        applyAreaSpellDamageToUsers(user, datSpell, idUserAttacked);
                    }
                }

                if (datSpell.subeAg === 1) {
                    withUserClient(idUserAttacked, (targetClient) => {
                        refreshAgilityBuff(userAttacked, datSpell.minAg, datSpell.maxAg, targetClient);
                    });
                    spellEffect = spellEffect ?? "Agilidad";
                } else if (datSpell.subeAg === 2) {
                    if (idUser !== idUserAttacked && !applyOpenWorldAttackRules(user, userAttacked, arenaCombat)) {
                        return 0;
                    }
                    userAttacked.attrAgilidad = Math.max(
                        1,
                        Number(userAttacked.attrAgilidad ?? 1) -
                            funct.randomIntFromInterval(datSpell.minAg, datSpell.maxAg),
                    );
                    spellEffect = spellEffect ?? "Agilidad";
                }

                if (datSpell.subeFz === 1) {
                    withUserClient(idUserAttacked, (targetClient) => {
                        refreshStrengthBuff(userAttacked, datSpell.minFz, datSpell.maxFz, targetClient);
                    });
                    spellEffect = spellEffect ?? "Fuerza";
                } else if (datSpell.subeFz === 2) {
                    if (idUser !== idUserAttacked && !applyOpenWorldAttackRules(user, userAttacked, arenaCombat)) {
                        return 0;
                    }
                    userAttacked.attrFuerza = Math.max(
                        1,
                        Number(userAttacked.attrFuerza ?? 1) -
                            funct.randomIntFromInterval(datSpell.minFz, datSpell.maxFz),
                    );
                    spellEffect = spellEffect ?? "Fuerza";
                }

                if (Number(datSpell.subeMana ?? 0) === 1) {
                    const restored = funct.randomIntFromInterval(
                        Number(datSpell.minMana ?? 0),
                        Number(datSpell.maxMana ?? 0),
                    );
                    const nextMana = Math.min(
                        Number(userAttacked.maxMana ?? 0),
                        Number(userAttacked.mana ?? 0) + Math.max(1, restored),
                    );
                    userAttacked.mana = nextMana;
                    withUserClient(idUserAttacked, (targetClient) => {
                        handleProtocol.updateMana(userAttacked.mana, targetClient);
                    });
                    spellEffect = spellEffect ?? "Mana";
                }

                if (Number(datSpell.subeHam ?? 0) === 1 || Number(datSpell.subeHam ?? 0) === 2) {
                    userAttacked.maxHambre = Number(userAttacked.maxHambre ?? 100);
                    userAttacked.hambre = Number(userAttacked.hambre ?? userAttacked.maxHambre);
                    const hamDelta = funct.randomIntFromInterval(
                        Number(datSpell.minHam ?? 0),
                        Number(datSpell.maxHam ?? 0),
                    );
                    if (Number(datSpell.subeHam) === 1) {
                        userAttacked.hambre = Math.min(userAttacked.maxHambre, userAttacked.hambre + hamDelta);
                    } else {
                        if (idUser !== idUserAttacked && !applyOpenWorldAttackRules(user, userAttacked, arenaCombat)) {
                            return 0;
                        }
                        userAttacked.hambre = Math.max(1, userAttacked.hambre - hamDelta);
                    }
                    spellEffect = spellEffect ?? "Hambre";
                    withUserClient(idUserAttacked, (targetClient) => {
                        sendSelfVitals(
                            userAttacked as unknown as Record<string, unknown>,
                            targetClient,
                        );
                    });
                }

                if (Number(datSpell.subeSed ?? 0) === 1 || Number(datSpell.subeSed ?? 0) === 2) {
                    userAttacked.maxSed = Number(userAttacked.maxSed ?? 100);
                    userAttacked.sed = Number(userAttacked.sed ?? userAttacked.maxSed);
                    const sedDelta = funct.randomIntFromInterval(
                        Number(datSpell.minSed ?? 0),
                        Number(datSpell.maxSed ?? 0),
                    );
                    if (Number(datSpell.subeSed) === 1) {
                        userAttacked.sed = Math.min(userAttacked.maxSed, userAttacked.sed + sedDelta);
                    } else {
                        if (idUser !== idUserAttacked && !applyOpenWorldAttackRules(user, userAttacked, arenaCombat)) {
                            return 0;
                        }
                        userAttacked.sed = Math.max(1, userAttacked.sed - sedDelta);
                    }
                    spellEffect = spellEffect ?? "Sed";
                    withUserClient(idUserAttacked, (targetClient) => {
                        sendSelfVitals(
                            userAttacked as unknown as Record<string, unknown>,
                            targetClient,
                        );
                    });
                }

                if (Number(datSpell.envenena ?? 0) > 0) {
                    if (idUser === idUserAttacked) {
                        withUserClient(idUser, (userClient) => {
                            handleProtocol.console("¡No puedes atacarte a ti mismo!", "white", 1, 0, userClient);
                        });
                        return 0;
                    }

                    if (!applyOpenWorldAttackRules(user, userAttacked, arenaCombat)) {
                        return 0;
                    }

                    markUsersInPvpCombat(user, userAttacked);
                    userAttacked.envenenado = Number(datSpell.envenena);
                    userAttacked.cooldownVeneno = Date.now();
                    spellEffect = "Envenena";
                } else if (datSpell.curaVeneno) {
                    userAttacked.envenenado = 0;
                    userAttacked.cooldownVeneno = 0;
                    // Curar efectos: también apaga la quemadura del Rayo de Fuego.
                    if (Number(datSpell.curaEfectos ?? 0) === 1 && elementalEffects.stopBurn(userAttacked)) {
                        sendElementalState(userAttacked);
                    }
                    spellEffect = "CuraVeneno";
                } else if (datSpell.ceguera) {
                    if (idUser === idUserAttacked) {
                        withUserClient(idUser, (userClient) => {
                            handleProtocol.console("¡No puedes atacarte a ti mismo!", "white", 1, 0, userClient);
                        });
                        return 0;
                    }

                    if (!applyOpenWorldAttackRules(user, userAttacked, arenaCombat)) {
                        return 0;
                    }

                    markUsersInPvpCombat(user, userAttacked);
                    userAttacked.ceguera = 1;
                    userAttacked.cooldownCeguera = Date.now();
                    spellEffect = "Ceguera";
                } else if (datSpell.estupidez) {
                    if (idUser === idUserAttacked) {
                        withUserClient(idUser, (userClient) => {
                            handleProtocol.console("¡No puedes atacarte a ti mismo!", "white", 1, 0, userClient);
                        });
                        return 0;
                    }

                    if (!applyOpenWorldAttackRules(user, userAttacked, arenaCombat)) {
                        return 0;
                    }

                    markUsersInPvpCombat(user, userAttacked);
                    userAttacked.estupidez = 1;
                    userAttacked.cooldownEstupidez = Date.now();
                    spellEffect = "Estupidez";
                }
            }

            if (idUser == idUserAttacked) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console("Has lanzado " + datSpell.name + " sobre ti.", "red", 1, 0, userClient);
                });
            } else {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(
                        "Has lanzado " + datSpell.name + " sobre " + userAttacked.nameCharacter,
                        "red",
                        1,
                        0,
                        userClient,
                    );
                });
                withUserClient(idUserAttacked, (targetClient) => {
                    handleProtocol.console(
                        user.nameCharacter + " ha lanzado " + datSpell.name + " sobre ti",
                        "red",
                        1,
                        0,
                        targetClient,
                    );
                });
            }

            if (dmg > 0) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(
                        "Le has quitado " + dmg + " puntos de vida a " + userAttacked.nameCharacter,
                        "red",
                        1,
                        0,
                        userClient,
                    );
                });
                withUserClient(idUserAttacked, (targetClient) => {
                    handleProtocol.console(
                        user.nameCharacter + " te ha quitado " + dmg + " puntos de vida",
                        "red",
                        1,
                        0,
                        targetClient,
                    );
                });
            } else if (dmg < 0) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(
                        "Le has curado " + Math.abs(dmg) + " puntos de vida a " + userAttacked.nameCharacter,
                        "red",
                        1,
                        0,
                        userClient,
                    );
                });
                withUserClient(idUserAttacked, (targetClient) => {
                    handleProtocol.console(
                        user.nameCharacter + " te ha curado " + Math.abs(dmg) + " puntos de vida",
                        "red",
                        1,
                        0,
                        targetClient,
                    );
                });
            }

            if (dmg !== 0) {
                withUserClient(idUserAttacked, (targetClient) => {
                    handleProtocol.updateHP(userAttacked.hp, targetClient);
                });

                if (isAdminSummonedBot(userAttacked)) {
                    broadcastCharacterVitalsDelta(userAttacked);
                }
            }

            getFactionWars().onUserSpellEffect(idUser, idUserAttacked, spellEffect, dmg);
            require("./combatActivity").recordCombatActivity(idUser, idUserAttacked, Boolean(spellEffect) || dmg > 0);
            return spellEffect ?? dmg;
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    /**
     * [calcularDmg description]
     * @param  {[type]} idUser [description]
     * @return {[type]}        [description]
     */
    this.calcularDmg = function (idUser: EntityId, targetIsNpc = false): number {
        try {
            const user = getCharacterById(idUser);

            if (!user) {
                return 0;
            }

            let dmgArma = 0;
            let dmgMaxArma = 0;
            let modClase = 0;
            let isRanged = false;

            if (user.idItemWeapon) {
                const itemInventary = getInventoryItem(user, user.idItemWeapon);

                if (!itemInventary) {
                    return 0;
                }

                const idItem = itemInventary.idItem;
                const itemWeapon = itemRarity.getEffectiveItemData(idItem, itemInventary.rarity) as DataObject;

                dmgArma = rollInclusiveRange(itemWeapon.minHit, itemWeapon.maxHit);

                if (itemWeapon.proyectil) {
                    const itemInventaryArrow = getInventoryItem(user, user.idItemArrow);

                    if (!itemInventaryArrow) {
                        return 0;
                    }

                    const idItemArrow = itemInventaryArrow.idItem;
                    const itemArrow = vars.datObj[idItemArrow];

                    dmgArma += rollInclusiveRange(itemArrow.minHit, itemArrow.maxHit);

                    modClase = vars.modDmgProyectiles[user.idClase];
                    isRanged = true;
                } else {
                    modClase = vars.modDmgArmas[user.idClase];
                }

                dmgMaxArma = safeNumber(itemWeapon.maxHit);
            } else {
                dmgArma = funct.randomIntFromInterval(4, 9);
                modClase = vars.modDmgWrestling[user.idClase];

                dmgMaxArma = 9;
            }

            const dmgUser = rollInclusiveRange(user.minHit, user.maxHit);

            const effectiveFuerza = getCombatFuerza(user, !targetIsNpc);
            const dmg = Math.floor(
                (3 * dmgArma + (dmgMaxArma / 5) * Math.max(0, effectiveFuerza - 15) + dmgUser) * modClase,
            );

            const outgoing = require("./mounts").applyOutgoingDamage(
                user,
                modifyOutgoingPhysicalDamage(user, dmg, isRanged ? "ranged" : "melee"),
                isRanged ? "ranged" : "melee",
                targetIsNpc,
            );

            if (targetIsNpc) {
                return outgoing;
            }

            // Solo contra jugadores: factor PvP de la clase y bono de daño del set de tier.
            const pvpFactor = getPvpDamageFactor(isRanged ? vars.modDmgPvpProyectiles : vars.modDmgPvpArmas, user.idClase);
            const setDamagePct = getEquippedSetBonus(user).dmgPct + getArenaBotDamagePct(user);
            return Math.max(1, Math.floor(outgoing * pvpFactor * (1 + setDamagePct / 100)));
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    /**
     * [userDmgNpc description]
     * @param  {[type]} idUser [description]
     * @param  {[type]} idNpc  [description]
     * @return {[type]}        [description]
     */
    this.userDmgNpc = function (idUser: EntityId, idNpc: EntityId): CombatResult {
        try {
            const user = getCharacterById(idUser);
            const npc = vars.npcs[idNpc];

            if (!user || !npc) {
                return 0;
            }

            // Mazmorras: el escarabajo que retrocede no recibe daño, se corre (y puede caer a un pozo).
            if (require("./dungeons").onNpcStruck(npc, user)) {
                return 0;
            }

            const castleDeniedMessage =
                    require("./clanCastles").getCastleAttackDeniedMessage(user, npc) ||
                    require("./factionWars").getKingAttackDeniedMessage(user, npc) ||
                    require("./dungeons").getNpcInvulnerableReason(npc, user);
            if (castleDeniedMessage) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(castleDeniedMessage, "white", 1, 0, userClient);
                });
                return 0;
            }

            markNpcAggressor(idNpc, idUser);
            elementalEffects.rememberTarget(user, idNpc, true);

            const poderAtaque = game.poderAtaqueArma(idUser);

            let probExito = clampChance(50 + (poderAtaque - npc.poderEvasion) * 0.4);

            const userImpacto = funct.randomIntFromInterval(1, 100) <= probExito;

            if (userImpacto) {
                const hpBeforeHit = Number(npc.hp ?? 0);
                const weaponItem = getInventoryItem(user, user.idItemWeapon);
                const weaponItemId = Number(weaponItem?.idItem ?? 0);
                const isDragonSlayerHit =
                    isDragonSlayerSword(weaponItemId) && Number(npc.npcType ?? 0) === Number(vars.npcType.dragon);
                let dmg = game.calcularDmg(idUser, true);

                if (isDragonSlayerHit) {
                    dmg = Math.max(1, npc.hp);
                    npc.hp = 0;

                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            `La Espada Mata Dragones atraviesa a ${npc.nameCharacter} de un golpe y se consume.`,
                            "red",
                            1,
                            0,
                            userClient,
                        );
                    });

                    if (user.idItemWeapon) {
                        game.quitarUserInvItem(idUser, user.idItemWeapon, 1);
                    }
                } else {
                    dmg -= npc.def;

                    if (dmg < 1) {
                        dmg = 1;
                    }

                    const isRanged = Boolean(vars.datObj[weaponItemId]?.proyectil);
                    const critResult = rollNpcCriticalHit(user, npc, isRanged);

                    if (critResult.instaKill) {
                        dmg = Math.max(1, npc.hp);
                        npc.hp = 0;

                        withUserClient(idUser, (userClient) => {
                            handleProtocol.console(
                                `¡Golpe mortal! Has eliminado a ${npc.nameCharacter} de un solo golpe.`,
                                "red",
                                1,
                                0,
                                userClient,
                            );
                        });
                    } else {
                        dmg = Math.max(1, Math.floor(dmg * critResult.multiplier));
                        npc.hp -= dmg;
                    }

                    require("./racialPassives").applyVampireLifestealOnNpcHit(user);
                }

                let stabResult: StabResult = {
                    stabbed: false,
                    extraDamage: 0,
                    totalDamage: dmg,
                };

                if (!isDragonSlayerHit && npc.hp > 0 && game.puedeApu(idUser)) {
                    stabResult = game.apuNpc(idUser, idNpc, dmg);
                }

                const attackKind = Boolean(vars.datObj[weaponItemId]?.proyectil) ? "ranged" : "melee";
                const petDamage = applyMountNpcAttack(user, npc, stabResult.totalDamage, attackKind);
                const totalDamage = stabResult.totalDamage + petDamage;

                if (stabResult.stabbed) {
                    emitNpcFxToArea(npc, COMBAT_STABBING_FX_ID);
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            "¡Has apuñalado a " + npc.nameCharacter + " por " + stabResult.totalDamage + "!",
                            "red",
                            1,
                            0,
                            userClient,
                        );
                    });
                } else {
                    emitNpcFxToArea(npc, COMBAT_HIT_FX_ID);
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            "Le has pegado a " + npc.nameCharacter + " por " + dmg,
                            "red",
                            1,
                            0,
                            userClient,
                        );
                    });
                }

                if (petDamage > 0) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            "La Mascota ha causado " + petDamage + " puntos de daño.",
                            "#E69500",
                            1,
                            0,
                            userClient,
                        );
                    });
                }

                game.loopAreaPos(npc.map, npc.pos, function (target: GameCharacter) {
                    withUserClient(target.id, (targetClient) => {
                        handleProtocol.playSound(idUser, vars.arSounds.SND_IMPACTO, targetClient);
                        handleProtocol.playSound(
                            idNpc,
                            Number(npc.snd2 ?? 0) > 0 ? Number(npc.snd2) : vars.arSounds.SND_IMPACTO2,
                            targetClient,
                        );
                    });
                });

                game.calcularExp(idUser, idNpc, totalDamage);
                require("./npcPowers").onDamagedByUser(npc, user, hpBeforeHit);
                broadcastNpcVitalsDelta(npc);
                trainCharacterSkill(user, getAttackTrainSkillId(user));

                if (stabResult.stabbed) {
                    trainCharacterSkill(user, skills.SKILLS.apunalar);
                }

                return stabResult.stabbed ? `¡${totalDamage}!` : totalDamage;
            } else {
                // Fallar un golpe entrena el arma con la que se pega. La evasión (tácticas) sube al esquivar los
                // golpes del NPC (npcs.ts), no al fallar los propios.
                trainCharacterSkill(user, getAttackTrainSkillId(user));
                emitNpcFxToArea(npc, COMBAT_MISS_FX_ID);
                game.loopAreaPos(user.map, user.pos, function (target: GameCharacter) {
                    withUserClient(target.id, (targetClient) => {
                        if (!canReceiveCharacterEvent(target.id, idUser)) {
                            return;
                        }

                        handleProtocol.playSound(idUser, vars.arSounds.SND_SWING, targetClient);
                    });
                });

                return "¡Fallas!";
            }
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    /**
     * [userDmgUser description]
     * @param  {[type]} idUser         [description]
     * @param  {[type]} idUserAttacked [description]
     * @return {[type]}                [description]
     */
    this.userDmgUser = function (idUser: EntityId, idUserAttacked: EntityId): CombatResult {
        try {
            const user = getCharacterById(idUser);
            const userAttacked = getCharacterById(idUserAttacked);

            if (!user || !userAttacked) {
                return 0;
            }

            if (idUser !== idUserAttacked && (isJailTile(user) || isJailTile(userAttacked))) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(
                        "No puedes atacar a otros usuarios en la carcel.",
                        "white",
                        0,
                        0,
                        userClient,
                    );
                });
                return 0;
            }

            const arenaCombat = isArenaCombat(user, userAttacked);
            const challengeCombatRelation = getChallengeManager().getCombatRelation(user, userAttacked);
            const huntersDeniedReason =
                getHuntersGame().getAttackDeniedReason(user, userAttacked) ??
                require("./dungeons").getAttackDeniedReason(user, userAttacked);
            if (huntersDeniedReason) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(huntersDeniedReason, "white", 0, 0, userClient);
                });
                return 0;
            }

            if (idUser == idUserAttacked) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console("¡No puedes atacarte a ti mismo!", "white", 0, 0, userClient);
                });
                return 0;
            }

            if (!arenaCombat && challengeCombatRelation === "ally") {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(
                        "[Retos] No puedes atacar a tu compañero de equipo.",
                        "white",
                        0,
                        0,
                        userClient,
                    );
                });
                return 0;
            }

            const friendlyFireReason = !arenaCombat
                ? getFriendlyFireBlockReason(idUser, idUserAttacked, challengeCombatRelation)
                : null;
            if (friendlyFireReason) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(friendlyFireReason, "white", 0, 0, userClient);
                });
                return 0;
            }

            const factionWars = getFactionWars();
            const warDeniedReason = factionWars.getAttackDeniedReason(user, userAttacked);
            if (warDeniedReason && !arenaCombat) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(warDeniedReason, "white", 0, 0, userClient);
                });
                return 0;
            }

            if (
                vars.mapData[user.map].pk &&
                !userAttacked.isNpc &&
                idUser != idUserAttacked &&
                !arenaCombat &&
                !factionWars.isWarCombat(idUser, idUserAttacked) &&
                isBlockedBySafeZone(user, userAttacked)
            ) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(
                        "No puedes atacar a otro usuario estando en una zona segura.",
                        "white",
                        0,
                        0,
                        userClient,
                    );
                });
                return 0;
            }

            const poderAtaque = game.poderAtaqueArma(idUser, true);
            let userAttackedEvasion = game.poderEvasion(idUserAttacked, true),
                userAttackedPoderEvasionEscudo = game.poderEvasionEscudo(idUserAttacked);

            if (userAttacked.idItemShield) {
                userAttackedEvasion += userAttackedPoderEvasionEscudo;
            }

            let probExito = clampChance(50 + (poderAtaque - userAttackedEvasion) * 0.4);
            const hitRoll = funct.randomIntFromInterval(1, 100);
            // Evasión de viento del chamán: el 90 % de los golpes y flechas no le entran.
            const userImpacto = hitRoll <= probExito && !elementalEffects.rollWindEvasion(userAttacked);

            let dmg = 0;
            let attackMissed = false;
            let rechazo = false;
            let stabResult: StabResult = {
                stabbed: false,
                extraDamage: 0,
                totalDamage: 0,
            };

            if (!applyOpenWorldAttackRules(user, userAttacked, arenaCombat)) {
                return 0;
            }

            markUsersInPvpCombat(user, userAttacked);
            elementalEffects.rememberTarget(user, idUserAttacked, false);

            interruptPendingLogoutOnAttack(idUserAttacked);

            if (userImpacto) {
                breakHiddenSkillOnPvPDamageAttack(idUser);

                dmg = game.calcularDmg(idUser);

                const lugarCuerpo = getRandomBodyPart();

                let absorbeDmg = 0;

                switch (lugarCuerpo) {
                    case vars.partesCuerpo.cabeza:
                        if (userAttacked.idItemHelmet) {
                            const itemInventaryHelmet = getInventoryItem(userAttacked, userAttacked.idItemHelmet);

                            if (!itemInventaryHelmet) {
                                break;
                            }

                            const idItemHelmet = itemInventaryHelmet.idItem;
                            const itemHelmet = itemRarity.getEffectiveItemData(idItemHelmet, itemInventaryHelmet.rarity) as DataObject;

                            absorbeDmg = rollInclusiveRange(itemHelmet.minDef, itemHelmet.maxDef);
                        }

                        break;
                    default:
                        let minDef = 0,
                            maxDef = 0;

                        if (userAttacked.idItemBody) {
                            const itemInventaryBody = getInventoryItem(userAttacked, userAttacked.idItemBody);

                            if (itemInventaryBody) {
                                const idItemBody = itemInventaryBody.idItem;
                                const itemBody = itemRarity.getEffectiveItemData(idItemBody, itemInventaryBody.rarity) as DataObject;

                                minDef = safeNumber(itemBody.minDef);
                                maxDef = safeNumber(itemBody.maxDef);
                            }
                        }

                        if (userAttacked.idItemShield) {
                            const itemInventaryShield = getInventoryItem(userAttacked, userAttacked.idItemShield);

                            if (itemInventaryShield) {
                                const idItemShield = itemInventaryShield.idItem;
                                const itemShield = itemRarity.getEffectiveItemData(idItemShield, itemInventaryShield.rarity) as DataObject;

                                minDef += safeNumber(itemShield.minDef);
                                maxDef += safeNumber(itemShield.maxDef);
                            }
                        }

                        absorbeDmg = rollInclusiveRange(minDef, maxDef);
                        break;
                }

                dmg -= absorbeDmg;

                if (dmg < 1) {
                    dmg = 1;
                }

                const attackerWeapon = user.idItemWeapon
                    ? vars.datObj[getInventoryItem(user, user.idItemWeapon)?.idItem ?? 0]
                    : null;
                dmg = applyIncomingHit(
                    userAttacked,
                    dmg,
                    attackerWeapon?.proyectil ? "ranged" : "melee",
                    false,
                    idUser,
                );

                stabResult = {
                    stabbed: false,
                    extraDamage: 0,
                    totalDamage: dmg,
                };

                if (userAttacked.hp > 0 && game.puedeApu(idUser)) {
                    stabResult = game.apuUser(idUser, idUserAttacked, dmg);
                }

                withUserClient(idUserAttacked, (targetClient) => {
                    handleProtocol.updateHP(userAttacked.hp, targetClient);
                });

                if (isAdminSummonedBot(userAttacked)) {
                    broadcastCharacterVitalsDelta(userAttacked);
                }

                if (stabResult.stabbed) {
                    emitCharacterFxToUserArea(idUserAttacked, COMBAT_STABBING_FX_ID);
                    const bleeding = Number(stabResult.bleedDamage ?? 0) > 0 && userAttacked.hp > 0;
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            "¡Has apuñalado a " +
                                userAttacked.nameCharacter +
                                " por " +
                                stabResult.totalDamage +
                                "!" +
                                (bleeding ? " Se está desangrando." : ""),
                            "red",
                            1,
                            0,
                            userClient,
                        );
                    });
                    withUserClient(idUserAttacked, (targetClient) => {
                        handleProtocol.console(
                            user.nameCharacter +
                                " te ha apuñalado por " +
                                stabResult.totalDamage +
                                "!" +
                                (bleeding ? " ¡Te estás desangrando, curate rápido!" : ""),
                            "red",
                            1,
                            0,
                            targetClient,
                        );
                    });
                    if (bleeding) {
                        startBleeding(user, userAttacked, Number(stabResult.bleedDamage));
                    }
                } else {
                    emitCharacterFxToUserArea(idUserAttacked, COMBAT_HIT_FX_ID);
                    switch (lugarCuerpo) {
                        case vars.partesCuerpo.cabeza:
                            withUserClient(idUserAttacked, (targetClient) => {
                                handleProtocol.console(
                                    user.nameCharacter + " te ha pegado en la cabeza por " + dmg,
                                    "red",
                                    1,
                                    0,
                                    targetClient,
                                );
                            });
                            withUserClient(idUser, (userClient) => {
                                handleProtocol.console(
                                    "Le has pegado a " + userAttacked.nameCharacter + " en la cabeza por " + dmg,
                                    "red",
                                    1,
                                    0,
                                    userClient,
                                );
                            });
                            break;
                        case vars.partesCuerpo.piernaIzquierda:
                            withUserClient(idUserAttacked, (targetClient) => {
                                handleProtocol.console(
                                    user.nameCharacter + " te ha pegado en la pierna izquierda por " + dmg,
                                    "red",
                                    1,
                                    0,
                                    targetClient,
                                );
                            });
                            withUserClient(idUser, (userClient) => {
                                handleProtocol.console(
                                    "Le has pegado a " +
                                        userAttacked.nameCharacter +
                                        " en la pierna izquierda por " +
                                        dmg,
                                    "red",
                                    1,
                                    0,
                                    userClient,
                                );
                            });
                            break;
                        case vars.partesCuerpo.piernaDerecha:
                            withUserClient(idUserAttacked, (targetClient) => {
                                handleProtocol.console(
                                    user.nameCharacter + " te ha pegado en la pierna derecha por " + dmg,
                                    "red",
                                    1,
                                    0,
                                    targetClient,
                                );
                            });
                            withUserClient(idUser, (userClient) => {
                                handleProtocol.console(
                                    "Le has pegado a " +
                                        userAttacked.nameCharacter +
                                        " en la pierna derecha por " +
                                        dmg,
                                    "red",
                                    1,
                                    0,
                                    userClient,
                                );
                            });
                            break;
                        case vars.partesCuerpo.brazoDerecho:
                            withUserClient(idUserAttacked, (targetClient) => {
                                handleProtocol.console(
                                    user.nameCharacter + " te ha pegado en el brazo derecho por " + dmg,
                                    "red",
                                    1,
                                    0,
                                    targetClient,
                                );
                            });
                            withUserClient(idUser, (userClient) => {
                                handleProtocol.console(
                                    "Le has pegado a " + userAttacked.nameCharacter + " en el brazo derecho por " + dmg,
                                    "red",
                                    1,
                                    0,
                                    userClient,
                                );
                            });
                            break;
                        case vars.partesCuerpo.brazoIzquierdo:
                            withUserClient(idUserAttacked, (targetClient) => {
                                handleProtocol.console(
                                    user.nameCharacter + " te ha pegado en el brazo izquierdo por " + dmg,
                                    "red",
                                    1,
                                    0,
                                    targetClient,
                                );
                            });
                            withUserClient(idUser, (userClient) => {
                                handleProtocol.console(
                                    "Le has pegado a " +
                                        userAttacked.nameCharacter +
                                        " en el brazo izquierdo por " +
                                        dmg,
                                    "red",
                                    1,
                                    0,
                                    userClient,
                                );
                            });
                            break;
                        case vars.partesCuerpo.torso:
                            withUserClient(idUserAttacked, (targetClient) => {
                                handleProtocol.console(
                                    user.nameCharacter + " te ha pegado en el torso por " + dmg,
                                    "red",
                                    1,
                                    0,
                                    targetClient,
                                );
                            });
                            withUserClient(idUser, (userClient) => {
                                handleProtocol.console(
                                    "Le has pegado a " + userAttacked.nameCharacter + " en el torso por " + dmg,
                                    "red",
                                    1,
                                    0,
                                    userClient,
                                );
                            });
                            break;
                    }
                }

                loopAreaByUserId(idUser, function (target: AreaTarget) {
                    if (!target.isNpc) {
                        const targetClient = getClientById(target.id);

                        if (targetClient) {
                            if (!canReceiveCharacterEvent(target.id, user.id)) {
                                return;
                            }

                            handleProtocol.playSound(user.id, vars.arSounds.SND_IMPACTO, targetClient);
                        }
                    }
                });
            } else {
                if (userAttacked.idItemShield) {
                    const skillDefensa = game.getSkillDefensa(idUserAttacked);
                    const skillTacticasCombate = game.getSkillTacticasCombate(idUserAttacked);
                    const shield = getEquippedShieldData(userAttacked);
                    const shieldChancePercentage = Math.max(0, Number(shield?.porcentaje ?? 0));

                    if (shieldChancePercentage > 0) {
                        const probRechazo =
                            skillDefensa > 0
                                ? clampChance(
                                      shieldChancePercentage *
                                          (skillDefensa / Math.max(skillDefensa + skillTacticasCombate, 1)) *
                                          0.7,
                                      5,
                                      75,
                                  )
                                : 10;

                        rechazo = funct.randomIntFromInterval(1, 100) <= probRechazo;
                    }
                }

                attackMissed = true;

                if (rechazo) {
                    emitCharacterFxToUserArea(idUserAttacked, COMBAT_SHIELD_BLOCK_FX_ID);
                    emitCharacterSwingToUserArea(idUserAttacked, CHARACTER_SWING_SHIELD);
                    withUserClient(idUserAttacked, (targetClient) => {
                        handleProtocol.console(
                            "¡Has bloqueado el golpe con el escudo a " + user.nameCharacter + "!",
                            "red",
                            1,
                            0,
                            targetClient,
                        );
                    });
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            userAttacked.nameCharacter + " te ha bloqueado el ataque con el escudo.",
                            "red",
                            1,
                            0,
                            userClient,
                        );
                    });

                    loopAreaByUserId(idUser, function (target: AreaTarget) {
                        if (!target.isNpc) {
                            const targetClient = getClientById(target.id);

                            if (targetClient) {
                                if (!canReceiveCharacterEvent(target.id, user.id)) {
                                    return;
                                }

                                handleProtocol.playSound(user.id, vars.arSounds.SND_ESCUDO, targetClient);
                            }
                        }
                    });
                } else {
                    emitCharacterFxToUserArea(idUserAttacked, COMBAT_MISS_FX_ID);
                    withUserClient(idUserAttacked, (targetClient) => {
                        handleProtocol.console(user.nameCharacter + " ha fallado un golpe.", "red", 1, 0, targetClient);
                    });
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            "Le has fallado un golpe a  " + userAttacked.nameCharacter,
                            "red",
                            1,
                            0,
                            userClient,
                        );
                    });

                    loopAreaByUserId(idUser, function (target: AreaTarget) {
                        if (!target.isNpc) {
                            const targetClient = getClientById(target.id);

                            if (targetClient) {
                                if (!canReceiveCharacterEvent(target.id, user.id)) {
                                    return;
                                }

                                handleProtocol.playSound(user.id, vars.arSounds.SND_SWING, targetClient);
                            }
                        }
                    });
                }
            }

            if (!attackMissed) {
                require("./combatActivity").recordCombatActivity(idUser, idUserAttacked, dmg > 0);
                trainCharacterSkill(user, getAttackTrainSkillId(user));

                if (stabResult.stabbed) {
                    trainCharacterSkill(user, skills.SKILLS.apunalar);
                }
            } else if (rechazo) {
                trainCharacterSkill(userAttacked, skills.SKILLS.defensa);
            } else {
                const weapon = getEquippedWeaponData(user);
                trainCharacterSkill(
                    userAttacked,
                    weapon?.proyectil ? skills.SKILLS.evitarProyec : skills.SKILLS.tacticas,
                );
            }

            if (userAttacked.meditar) {
                userAttacked.meditar = false;
                userAttacked.meditarFx = 0;

                withUserClient(idUserAttacked, (targetClient) => {
                    handleProtocol.console("Terminas de meditar.", "white", 0, 0, targetClient);
                });

                emitCharacterFxToUserArea(idUserAttacked, 0);
            }

            if (!attackMissed) {
                getFactionWars().onUserDamage(
                    idUser,
                    idUserAttacked,
                    stabResult.stabbed ? stabResult.totalDamage : dmg,
                );
            }

            return attackMissed ? "¡Fallas!" : stabResult.stabbed ? `¡${stabResult.totalDamage}!` : dmg;
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    /**
     * [apuNpc description]
     * @param  {[type]} idUser [description]
     * @param  {[type]} idNpc  [description]
     * @param  {[type]} dmg    [description]
     * @return {[type]}        [description]
     */
    this.apuNpc = function (idUser: EntityId, idNpc: EntityId, dmg: number): StabResult {
        try {
            const user = getCharacterById(idUser);
            const npc = vars.npcs[idNpc];

            if (!user || !npc) {
                return {
                    stabbed: false,
                    extraDamage: 0,
                    totalDamage: dmg,
                };
            }

            const skillApu = game.getSkillApu(idUser);
            const isAsesino = user.idClase === vars.clases.asesino;

            if (rollStabbingSuccess(skillApu, isAsesino)) {
                const fromBehind = user.heading === npc.heading;
                const totalDamage = fromBehind ? dmg * 2 : dmg;
                const extraDamage = totalDamage - dmg;

                if (extraDamage > 0) {
                    npc.hp -= extraDamage;
                }

                return {
                    stabbed: true,
                    extraDamage,
                    totalDamage,
                };
            }

            return {
                stabbed: false,
                extraDamage: 0,
                totalDamage: dmg,
            };
        } catch (err) {
            funct.dumpError(err);
            return {
                stabbed: false,
                extraDamage: 0,
                totalDamage: dmg,
            };
        }
    };

    /**
     * [apuUser description]
     * @param  {[type]} idUser         [description]
     * @param  {[type]} idUserAttacked [description]
     * @param  {[type]} dmg            [description]
     * @return {[type]}                [description]
     */
    this.apuUser = function (idUser: EntityId, idUserAttacked: EntityId, dmg: number): StabResult {
        try {
            const user = getCharacterById(idUser);
            const userAttacked = getCharacterById(idUserAttacked);

            if (!user || !userAttacked) {
                return {
                    stabbed: false,
                    extraDamage: 0,
                    totalDamage: dmg,
                };
            }

            const skillApu = game.getSkillApu(idUser);
            const isAsesino = user.idClase === vars.clases.asesino;

            if (rollStabbingSuccess(skillApu, isAsesino)) {
                const fromBehind = user.heading === userAttacked.heading;
                // Asesino por la espalda: un poco de daño extra y el desangrado (cada tick = el daño del golpe).
                // Las demás clases que apuñalan siguen con el daño doble por la espalda.
                const bleeds = fromBehind && isAsesino;
                const extraDamage = !fromBehind ? 0 : bleeds ? Math.max(1, Math.round(dmg * STAB_PVP_EXTRA_DAMAGE_PCT)) : dmg;
                const totalDamage = dmg + extraDamage;

                if (extraDamage > 0) {
                    userAttacked.hp -= extraDamage;
                }

                return {
                    stabbed: true,
                    extraDamage,
                    totalDamage,
                    bleedDamage: bleeds ? dmg : 0,
                };
            }

            return {
                stabbed: false,
                extraDamage: 0,
                totalDamage: dmg,
            };
        } catch (err) {
            funct.dumpError(err);
            return {
                stabbed: false,
                extraDamage: 0,
                totalDamage: dmg,
            };
        }
    };

    /**
     * [getSkillTacticasCombate description]
     * @param  {[type]} idUser [description]
     * @return {[type]}        [description]
     */
    this.getSkillTacticasCombate = function (idUser: EntityId): number {
        try {
            const user = getCharacterById(idUser);
            if (!user) {
                return 0;
            }
            return getCharacterSkill(user, skills.SKILLS.tacticas);
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    /**
     * [getSkillDefensa description]
     * @param  {[type]} idUser [description]
     * @return {[type]}        [description]
     */
    this.getSkillDefensa = function (idUser: EntityId): number {
        try {
            const user = getCharacterById(idUser);
            if (!user) {
                return 0;
            }
            return getCharacterSkill(user, skills.SKILLS.defensa);
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    /**
     * [getSkillArmas description]
     * @param  {[type]} idUser [description]
     * @return {[type]}        [description]
     */
    this.getSkillArmas = function (idUser: EntityId): number {
        try {
            const user = getCharacterById(idUser);
            if (!user) {
                return 0;
            }
            return getCharacterSkill(user, skills.SKILLS.armas);
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    this.getSkillProyectiles = function (idUser: EntityId): number {
        try {
            const user = getCharacterById(idUser);
            if (!user) {
                return 0;
            }
            return getCharacterSkill(user, skills.SKILLS.proyectiles);
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    this.getSkillWrestling = function (idUser: EntityId): number {
        try {
            const user = getCharacterById(idUser);
            if (!user) {
                return 0;
            }
            return getCharacterSkill(user, skills.SKILLS.armas);
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    this.getSkillOcultarse = function (idUser: EntityId): number {
        try {
            const user = getCharacterById(idUser);
            if (!user) {
                return 0;
            }
            return getCharacterSkill(user, skills.SKILLS.ocultarse);
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    /**
     * [getSkillApu description]
     * @param  {[type]} idUser [description]
     * @return {[type]}        [description]
     */
    this.getSkillApu = function (idUser: EntityId): number {
        try {
            const user = getCharacterById(idUser);
            if (!user) {
                return 0;
            }
            return getCharacterSkill(user, skills.SKILLS.apunalar);
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    /**
     * [puedeApu description]
     * @param  {[type]} idUser [description]
     * @return {[type]}        [description]
     */
    this.puedeApu = function (idUser: EntityId): boolean {
        try {
            const user = getCharacterById(idUser);

            if (!user) {
                return false;
            }

            if (!user.idItemWeapon) {
                return false;
            }

            const itemInventary = getInventoryItem(user, user.idItemWeapon);

            if (!itemInventary) {
                return false;
            }

            const idItem = itemInventary.idItem;
            const itemWeapon = vars.datObj[idItem];

            if (!itemWeapon.apu) {
                return false;
            }

            let skillApu = game.getSkillApu(idUser);

            if (skillApu < 10 && user.idClase != vars.clases.asesino) {
                return false;
            } else {
                return true;
            }
        } catch (err) {
            funct.dumpError(err);
            return false;
        }
    };

    /**
     * [poderEvasion description]
     * @param  {[type]} idUser [description]
     * @return {[type]}        [description]
     */
    this.poderEvasion = function (idUser: EntityId, pvp = false): number {
        try {
            const user = getCharacterById(idUser);

            if (!user) {
                return 0;
            }

            const skillTacticasCombate = game.getSkillTacticasCombate(idUser);
            const n = skillTacticasCombate / 66;

            const effectiveAgilidad = getCombatAgilidad(user, pvp);
            const tmpCalc =
                (effectiveAgilidad + Math.round(skillTacticasCombate / 2) + n * effectiveAgilidad) *
                vars.modEvasion[user.idClase];

            return (tmpCalc + 2.5 * Math.max(user.level - 12, 0)) * getRacialEvasionMultiplier(user);
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    /**
     * [poderEvasionEscudo description]
     * @param  {[type]} idUser [description]
     * @return {[type]}        [description]
     */
    this.poderEvasionEscudo = function (idUser: EntityId): number {
        try {
            const user = vars.personajes[idUser];

            const shield = getEquippedShieldData(user);

            if (!shield) {
                return 0;
            }

            const itemModifier = Number(shield.porcentaje ?? 0) / 100;

            if (itemModifier <= 0) {
                return 0;
            }

            const skillDefensa = game.getSkillDefensa(idUser);

            return ((skillDefensa * vars.modEscudo[user.idClase]) / 4) * itemModifier;
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    /**
     * [poderAtaqueArma description]
     * @param  {[type]} idUser [description]
     * @return {[type]}        [description]
     */
    this.poderAtaqueArma = function (idUser: EntityId, pvp = false): number {
        try {
            const user = vars.personajes[idUser];

            let skill = game.getSkillWrestling(idUser);
            let modifier = vars.modAtaqueWrestling[user.idClase];
            const itemWeapon = getEquippedWeaponData(user);

            if (itemWeapon) {
                if (itemWeapon.proyectil) {
                    skill = game.getSkillProyectiles(idUser);
                    modifier = vars.modAtaqueProyectiles[user.idClase];
                } else if (itemWeapon.apu) {
                    skill = game.getSkillApu(idUser);
                    modifier = vars.modAtaqueArmas[user.idClase];
                } else {
                    skill = game.getSkillArmas(idUser);
                    modifier = vars.modAtaqueArmas[user.idClase];
                }
            }

            const n = skill / 66;
            const effectiveAgilidad = getCombatAgilidad(user, pvp);
            const poderAtaqueArmaTmp = (effectiveAgilidad + Math.round(skill / 2) + n * effectiveAgilidad) * modifier;

            let poderAtaqueArma = poderAtaqueArmaTmp + 2.5 * Math.max(user.level - 12, 0);

            return poderAtaqueArma;
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    /**
     * [hayObj description]
     * @param  {[type]} idMap [description]
     * @param  {[type]} pos   [description]
     * @return {[type]}       [description]
     */
    this.hayObj = function (idMap: number, pos: Position): boolean {
        try {
            const tile = vars.mapa[idMap]?.[pos.y]?.[pos.x];

            if (tile && tile.objInfo && tile.objInfo.objIndex > 0 && tile.objInfo.amount > 0) {
                return true;
            } else {
                return false;
            }
        } catch (err) {
            funct.dumpError(err);
            return false;
        }

        return false;
    };

    /**
     * [objMap description]
     * @param  {[type]} idMap [description]
     * @param  {[type]} pos   [description]
     * @return {[type]}       [description]
     */
    this.objMap = function (idMap: number, pos: Position) {
        try {
            return vars.mapa[idMap]?.[pos.y]?.[pos.x]?.objInfo || false;
        } catch (err) {
            funct.dumpError(err);
            return false;
        }

        return false;
    };

    /**
     * [tirarItemsUser description]
     * @param  {[type]} idUser [description]
     * @return {[type]}        [description]
     */
    this.tirarItemsUser = async function (idUser: EntityId) {
        try {
            const user = vars.personajes[idUser] as GameCharacter | undefined;
            const reservedDropPositions = new Set<string>();
            const initialDropRadius = 3;
            const maxExpandedDropRadius = 5;
            let droppedItemsCount = 0;

            // Los personajes PvP (arena y bots) no pierden items: quitarUserInvItem no les descuenta nada,
            // así que tirar dejaba una copia en el piso.
            if (!user || user.populationBot || user.pvpChar) {
                return;
            }

            // En la Historia y en las mazmorras de la serie no se pierde nada al morir.
            if (require("./dungeons").isDungeonInstanceMap(user.map)) {
                return;
            }

            if (getFactionWars().shouldPreventItemDrop(idUser)) {
                return;
            }

            for (let idPos in user.inv) {
                const item = user.inv[idPos];

                if (!item) {
                    continue;
                }

                const idItem = item.idItem;
                const datObj = vars.datObj[idItem];

                if (!datObj) {
                    continue;
                }

                // Los legendarios (y los sets de tier, que siempre lo son) no se caen al morir. Los barcos tampoco:
                // sin barca no se puede volver a navegar para buscar lo que quedó tirado.
                const isBoat = Number(datObj.objType) === vars.objType.barcos;
                if (!datObj.newbie && !datObj.noSeCae && !isBoat && !itemRarity.isRarityNoDrop(idItem, item.rarity)) {
                    const cant = item.cant;
                    const droppedRarity = itemRarity.getItemRarity(idItem, item.rarity);
                    let tmpPos: Position | undefined;

                    for (let radius = initialDropRadius; !tmpPos && radius <= maxExpandedDropRadius; radius++) {
                        tmpPos = game.findDropPosition(user.map, user.pos, idUser, {
                            maxRadius: radius,
                            excludedPositions: reservedDropPositions,
                        });

                        if (!tmpPos) {
                            tmpPos = game.findDropPosition(user.map, user.pos, idUser, {
                                maxRadius: radius,
                                allowWater: true,
                                excludedPositions: reservedDropPositions,
                            });
                        }

                        if (!tmpPos) {
                            tmpPos = game.findDropPosition(user.map, user.pos, idUser, {
                                maxRadius: radius,
                                allowReplacingDroppedFloorItem: true,
                                excludedPositions: reservedDropPositions,
                            });
                        }

                        if (!tmpPos) {
                            tmpPos = game.findDropPosition(user.map, user.pos, idUser, {
                                maxRadius: radius,
                                allowWater: true,
                                allowReplacingDroppedFloorItem: true,
                                excludedPositions: reservedDropPositions,
                            });
                        }
                    }

                    if (!tmpPos) {
                        // Sin lugar en el piso: lo que queda se lo guarda, pero lo ya tirado se persiste igual.
                        console.log("<<<>>> NO HAY LUGAR EN EL PISO MAPA:" + user.map);
                        break;
                    }

                    reservedDropPositions.add(getFloorItemRegistryKey(user.map, tmpPos));

                    game.quitarUserInvItem(idUser, idPos, cant);

                    game.placeDroppedFloorItem(user.map, tmpPos, idItem, cant, droppedRarity);
                    game.renderDroppedFloorItem(user.map, tmpPos, idItem);
                    droppedItemsCount++;

                    if (droppedItemsCount % DROP_RENDER_BATCH_SIZE === 0) {
                        await waitForNextEventLoopTurn();
                    }
                }
            }

            await persistCharacterItems(user);
        } catch (err) {
            funct.dumpError(err);
            return;
        }
    };

    /**
     * [blockMap description]
     * @param  {[type]} idMap [description]
     * @param  {[type]} pos   [description]
     * @param  {[type]} block [description]
     * @return {[type]}       [description]
     */
    this.blockMap = function (idMap: number, pos: Position, block: number | boolean) {
        try {
            vars.mapa[idMap][pos.y][pos.x].blocked = block;

            game.loopAreaPos(idMap, pos, function (target: GameCharacter) {
                handleProtocol.blockMap(idMap, pos, block, vars.clients[target.id]);
            });
        } catch (err) {
            funct.dumpError(err);
            return false;
        }
    };

    /**
     * [changeObjIndex description]
     * @param  {[type]} idMap    [description]
     * @param  {[type]} pos      [description]
     * @param  {[type]} objIndex [description]
     * @return {[type]}          [description]
     */
    this.changeObjIndex = function (idMap: number, pos: Position, objIndex: number) {
        try {
            vars.mapa[idMap][pos.y][pos.x].objInfo.objIndex = objIndex;

            game.loopAreaPos(idMap, pos, function (target: GameCharacter) {
                handleProtocol.renderItem(objIndex, idMap, pos, vars.clients[target.id]);
            });
        } catch (err) {
            funct.dumpError(err);
            return false;
        }
    };

    /**
     * [openDoor description]
     * @param  {[type]} idUser [description]
     * @param  {[type]} pos    [description]
     * @param  {[type]} objMap [description]
     * @param  {[type]} obj    [description]
     * @return {[type]}        [description]
     */
    this.openDoor = function (idUser: EntityId, pos: Position, objMap: MapObjectInfo, obj: DoorObject) {
        try {
            const user = getCharacterById(idUser);
            const client = getClientById(idUser);
            const now = Date.now();

            if (!user) {
                return false;
            }

            if (client && Number(client.nextDoorToggleAt ?? 0) > now) {
                return;
            }

            if (client) {
                client.nextDoorToggleAt = now + vars.timing.actionCooldowns.doorToggleMs;
            }

            if (Math.abs(user.pos.x - pos.x) > 2 || Math.abs(user.pos.y - pos.y) > 2) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console("Te encuentras muy lejos para abrir la puerta.", "white", 1, 0, userClient);
                });
                return;
            }

            if (obj.llave && !require("./houses").canOpenLockedDoor(String(idUser))) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console("La puerta está cerrada con llave.", "white", 1, 0, userClient);
                });
                return;
            }

            if (objMap.objIndex == obj.indexCerrada) {
                vars.mapa[user.map][pos.y][pos.x].objInfo.objIndex = obj.indexAbierta;

                game.blockMap(user.map, pos, 0);
                game.blockMap(
                    user.map,
                    {
                        x: pos.x - 1,
                        y: pos.y,
                    },
                    0,
                );
            } else {
                vars.mapa[user.map][pos.y][pos.x].objInfo.objIndex = obj.indexCerrada;

                game.blockMap(user.map, pos, 1);
                game.blockMap(
                    user.map,
                    {
                        x: pos.x - 1,
                        y: pos.y,
                    },
                    1,
                );
            }

            game.changeObjIndex(user.map, pos, vars.mapa[user.map][pos.y][pos.x].objInfo.objIndex);

            game.loopAreaPos(user.map, pos, function (target: GameCharacter) {
                withUserClient(target.id, (targetClient) => {
                    handleProtocol.playSound(idUser, vars.arSounds.SND_PUERTA, targetClient);
                });
            });
        } catch (err) {
            funct.dumpError(err);
            return false;
        }
    };

    /**
     * [buyItem description]
     * @param  {[type]} idUser [description]
     * @param  {[type]} idPos  [description]
     * @param  {[type]} cant   [description]
     * @return {[type]}        [description]
     */
    this.buyItem = async function (idUser: EntityId, idPos: number | string, cant: number) {
        try {
            const user = getCharacterById(idUser);

            if (!user) {
                return;
            }

            if (!Number.isFinite(cant) || cant < 1) {
                return;
            }

            if (user.huntersGame) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console("No puedes comerciar con NPCs dentro de Hunters Game.", "white", 0, 0, userClient);
                });
                return;
            }

            if (user.dead) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(
                        user.tradeMode === "bank"
                            ? "Los muertos no pueden retirar items del banco."
                            : "Los muertos no pueden comprar items.",
                        "white",
                        0,
                        0,
                        userClient,
                    );
                });
                return;
            }

            if (user.npcTrade) {
                const npc = vars.npcs[user.npcTrade] as GameNpc;

                if (
                    (user.tradeMode === "merchant" && isOriginalNpcInteractionOutOfRange(user, npc, 3)) ||
                    (user.tradeMode === "bank" && isOriginalNpcInteractionOutOfRange(user, npc, 6))
                ) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            user.tradeMode === "bank"
                                ? "Te encuentras muy lejos para operar con el banco."
                                : "Te encuentras muy lejos para comerciar.",
                            "white",
                            1,
                            0,
                            userClient,
                        );
                    });
                    return;
                }

                if (user.tradeMode === "bank" || npc.npcType === vars.npcType.banquero) {
                    const bankRecord = getActiveBankRecord(user);
                    const sharedSession = getCurrentSharedVaultSession(user);
                    const inventorySnapshot = sharedSession ? cloneInventoryRecord(user.inv) : null;
                    const bankSnapshot = sharedSession ? cloneInventoryRecord(bankRecord) : null;
                    const bankItem = bankRecord[String(idPos)];

                    if (!bankItem) {
                        return;
                    }

                    const cantWithdraw = Math.min(cant, bankItem.cant);
                    const slots = addItemToRecord(user.inv, bankItem.idItem, cantWithdraw, {
                        maxSlots: 21,
                        equipped: 0,
                        rarity: bankItem.rarity,
                    });

                    if (slots == null) {
                        withUserClient(idUser, (userClient) => {
                            handleProtocol.console("No tienes espacio en el inventario.", "white", 0, 0, userClient);
                        });
                        return;
                    }

                    bankItem.cant -= cantWithdraw;

                    if (bankItem.cant <= 0) {
                        delete bankRecord[String(idPos)];
                    }

                    try {
                        if (sharedSession) {
                            await persistSharedVaultAndCharacterState(user, sharedSession, {
                                characterItems: true,
                                vaultItems: true,
                            });
                            syncActiveBankGold(user);
                        } else {
                            await persistCharacterStorage(user);
                        }
                    } catch {
                        if (inventorySnapshot && bankSnapshot) {
                            replaceInventoryRecord(user.inv, inventorySnapshot);
                            replaceInventoryRecord(bankRecord, bankSnapshot);
                            rebuildEquippedInventoryState(user);
                        }
                        withUserClient(idUser, (userClient) => {
                            handleProtocol.console(
                                "No se pudo retirar el item del banco. Intentalo otra vez.",
                                "white",
                                1,
                                0,
                                userClient,
                            );
                        });
                        return;
                    }

                    withUserClient(idUser, (userClient) => {
                        for (const slot of slots) {
                            handleProtocol.agregarUserInvItem(idUser, slot, userClient);
                        }
                    });
                    logCharacterActivity(user, {
                        category: "economy",
                        action: "bank_withdraw",
                        itemId: bankItem.idItem,
                        itemName: vars.datObj[bankItem.idItem]?.name ?? null,
                        amount: cantWithdraw,
                        details: buildBankActivityDetails(user, {
                            bankSlot: Number(idPos),
                            inventorySlot: slots[0] ?? null,
                        }),
                    });
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.openTrade(idUser, user.npcTrade, userClient);
                    });
                    return;
                }

                const itemNpc = getMerchantItemAtSlot(npc, idPos);

                if (!itemNpc) {
                    return;
                }

                const cantBuy = cant;

                const objItem = vars.datObj[itemNpc.item];

                if (objItem.objType === vars.objType.dinero) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            "No se puede comerciar oro como si fuera un item.",
                            "white",
                            1,
                            0,
                            userClient,
                        );
                    });
                    return;
                }

                const treacheryPriceMultiplier =
                    Number(user.factionTreachery ?? 0) > 0
                        ? 1 + require("./factions").FACTION_TREACHERY_PRICE_SURCHARGE
                        : 1;
                // Una tienda puede tener precio propio (TradeItem.valor); si no, el del objeto.
                const unitValue = Number(itemNpc.valor ?? 0) > 0 ? Number(itemNpc.valor) : objItem.valor;
                // Precio por unidad: la mitad del valor, nunca menos de 1 de oro. Antes se redondeaba el total y una
                // poción de valor 1 comprada de a una salía 0 (y de a varias sí cobraba).
                const unitBuyPrice = Math.max(1, Math.floor((unitValue / 2) * treacheryPriceMultiplier));
                const buyTotalCost = unitBuyPrice * cantBuy;

                if (buyTotalCost > user.gold) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console("No tienes oro suficiente.", "white", 1, 0, userClient);
                    });
                    return;
                }
                //Comercio 100 en skils es dividido 2

                const slots = addItemToRecord(user.inv, itemNpc.item, cantBuy, {
                    maxSlots: 21,
                    equipped: 0,
                });

                if (slots == null) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console("Tienes el inventario lleno.", "white", 0, 0, userClient);
                    });
                    return;
                }

                user.gold = balance.clampGold(user.gold - buyTotalCost);

                withUserClient(idUser, (userClient) => {
                    for (const slot of slots) {
                        handleProtocol.agregarUserInvItem(idUser, slot, userClient);
                    }
                });

                withUserClient(idUser, (userClient) => {
                    handleProtocol.actGold(user.gold, userClient);
                });
                logCharacterActivity(user, {
                    category: "economy",
                    action: "buy_item",
                    itemId: itemNpc.item,
                    itemName: objItem.name ?? null,
                    amount: cantBuy,
                    goldDelta: -buyTotalCost,
                    details: {
                        npcId: Number(user.npcTrade ?? 0),
                        tradeSlot: Number(idPos),
                        unitPrice: unitBuyPrice,
                    },
                });
                await persistCharacterEconomyState(user);
            }
        } catch (err) {
            funct.dumpError(err);
        }
    };

    /**
     * [sellItem description]
     * @param  {[type]} idUser [description]
     * @param  {[type]} idPos  [description]
     * @param  {[type]} cant   [description]
     * @return {[type]}        [description]
     */
    this.sellItem = async function (idUser: EntityId, idPos: number | string, cant: number) {
        try {
            const user = getCharacterById(idUser);

            if (!user) {
                return;
            }

            if (cant < 1) {
                return;
            }

            if (user.huntersGame) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console("No puedes comerciar con NPCs dentro de Hunters Game.", "white", 0, 0, userClient);
                });
                return;
            }

            if (user.dead) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(
                        user.tradeMode === "bank"
                            ? "Los muertos no pueden guardar items en el banco."
                            : "Los muertos no pueden vender items.",
                        "white",
                        0,
                        0,
                        userClient,
                    );
                });
                return;
            }

            if (user.npcTrade) {
                const npc = vars.npcs[user.npcTrade] as GameNpc;

                if (
                    (user.tradeMode === "merchant" && isOriginalNpcInteractionOutOfRange(user, npc, 3)) ||
                    (user.tradeMode === "bank" && isOriginalNpcInteractionOutOfRange(user, npc, 6))
                ) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            user.tradeMode === "bank"
                                ? "Te encuentras muy lejos para operar con el banco."
                                : "Te encuentras muy lejos para comerciar.",
                            "white",
                            1,
                            0,
                            userClient,
                        );
                    });
                    return;
                }

                if (!isInventorySlot(idPos)) {
                    return;
                }

                const itemUser = user.inv[idPos];

                if (!itemUser) {
                    return;
                }

                if (itemUser.equipped) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            "Debes desequipar el item para poder venderlo.",
                            "white",
                            0,
                            0,
                            userClient,
                        );
                    });
                    return;
                }

                if (user.navegando && vars.datObj[itemUser.idItem].objType === vars.objType.barcos) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            "No puedes guardar la barca en el banco mientras estas navegando.",
                            "white",
                            0,
                            0,
                            userClient,
                        );
                    });
                    return;
                }

                if (isBoundMountItem(itemUser.idItem)) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            user.tradeMode === "bank"
                                ? "No puedes guardar items de montura en la boveda."
                                : "No puedes comerciar items de montura.",
                            "white",
                            0,
                            0,
                            userClient,
                        );
                    });
                    return;
                }

                if (vars.datObj[itemUser.idItem]?.eventOnly === "HUNTERS_GAME") {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            user.tradeMode === "bank"
                                ? "No puedes guardar items de Hunters Game en la boveda."
                                : "Este item solo se puede usar en Hunters Game.",
                            "white",
                            0,
                            0,
                            userClient,
                        );
                    });
                    return;
                }

                let cantSell = cant;

                if (cantSell > itemUser.cant) {
                    cantSell = itemUser.cant;
                }

                if (user.tradeMode === "bank" || npc.npcType === vars.npcType.banquero) {
                    const bankRecord = getActiveBankRecord(user);
                    const sharedSession = getCurrentSharedVaultSession(user);
                    const inventorySnapshot = sharedSession ? cloneInventoryRecord(user.inv) : null;
                    const bankSnapshot = sharedSession ? cloneInventoryRecord(bankRecord) : null;
                    const bankSlot = addItemToRecord(bankRecord, itemUser.idItem, cantSell, {
                        maxSlots: MAX_BANK_SLOTS,
                        equipped: 0,
                        rarity: itemUser.rarity,
                    });

                    if (bankSlot == null) {
                        withUserClient(idUser, (userClient) => {
                            handleProtocol.console("No tienes mas espacio en el banco.", "white", 0, 0, userClient);
                        });
                        return;
                    }

                    if (sharedSession) {
                        removeItemFromInventoryRecord(user.inv, idPos, cantSell);
                        syncUnequippedItemVisuals(user, String(idPos));

                        try {
                            await persistSharedVaultAndCharacterState(user, sharedSession, {
                                characterItems: true,
                                vaultItems: true,
                            });
                            syncActiveBankGold(user);
                        } catch {
                            if (inventorySnapshot && bankSnapshot) {
                                replaceInventoryRecord(user.inv, inventorySnapshot);
                                replaceInventoryRecord(bankRecord, bankSnapshot);
                                rebuildEquippedInventoryState(user);
                            }
                            withUserClient(idUser, (userClient) => {
                                handleProtocol.console(
                                    "No se pudo guardar el item en la boveda. Intentalo otra vez.",
                                    "white",
                                    1,
                                    0,
                                    userClient,
                                );
                            });
                            return;
                        }

                        withUserClient(idUser, (userClient) => {
                            handleProtocol.quitarUserInvItem(idUser, String(idPos), cantSell, userClient);
                        });
                    } else {
                        game.quitarUserInvItem(idUser, idPos, cantSell);
                        await persistCharacterStorage(user);
                    }

                    logCharacterActivity(user, {
                        category: "economy",
                        action: "bank_deposit",
                        itemId: itemUser.idItem,
                        itemName: vars.datObj[itemUser.idItem]?.name ?? null,
                        amount: cantSell,
                        details: buildBankActivityDetails(user, {
                            inventorySlot: Number(idPos),
                            bankSlot: bankSlot[0] ?? null,
                        }),
                    });
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.openTrade(idUser, user.npcTrade, userClient);
                    });
                    return;
                }

                const objItem = vars.datObj[itemUser.idItem];

                if (objItem.objType === vars.objType.dinero) {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            "No se puede comerciar oro como si fuera un item.",
                            "white",
                            1,
                            0,
                            userClient,
                        );
                    });
                    return;
                }

                /*if (objItem.newbie) {
                    handleProtocol.console('No se puede vender este item.', 'white', 1, 0, vars.clients[idUser]);
                    return;
                }*/

                user.gold = balance.clampGold(user.gold + Math.floor((objItem.valor * cantSell) / 3));

                game.quitarUserInvItem(idUser, idPos, cantSell);

                withUserClient(idUser, (userClient) => {
                    handleProtocol.actGold(user.gold, userClient);
                });
                logCharacterActivity(user, {
                    category: "economy",
                    action: "sell_item",
                    itemId: itemUser.idItem,
                    itemName: objItem.name ?? null,
                    amount: cantSell,
                    goldDelta: Math.floor((objItem.valor * cantSell) / 3),
                    details: {
                        npcId: Number(user.npcTrade ?? 0),
                        inventorySlot: Number(idPos),
                        unitPrice: Math.floor(objItem.valor / 3),
                    },
                });
                await persistCharacterEconomyState(user);
            }
        } catch (err) {
            funct.dumpError(err);
        }
    };

    /**
     * [accionMeditar description]
     * @param  {[type]} idUser [description]
     * @return {[type]}        [description]
     */
    this.accionMeditar = function (idUser: EntityId) {
        try {
            const user = getCharacterById(idUser);

            if (!user) {
                return;
            }

            if (user.meditar) {
                user.meditar = false;
                user.meditarFx = 0;

                withUserClient(idUser, (userClient) => {
                    handleProtocol.console("Terminas de meditar.", "white", 0, 0, userClient);
                });

                emitCharacterFxToUserArea(idUser, 0);
                return;
            }

            if (user.dead) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console("Los muertos no pueden meditar.", "white", 0, 0, userClient);
                });
                return;
            }

            if (!user.maxMana) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console("Solo las clases mágicas pueden meditar.", "white", 0, 0, userClient);
                });
                return;
            }

            if (user.mana == user.maxMana) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console("Tienes la maná al máximo.", "white", 0, 0, userClient);
                });
                return;
            }

            const fxMeditar = getMeditationFx(user);
            user.meditarFx = fxMeditar;
            user.meditar = true;

            withUserClient(idUser, (userClient) => {
                handleProtocol.console("Comenzas a meditar.", "white", 0, 0, userClient);
            });

            emitCharacterFxToUserArea(idUser, fxMeditar);
        } catch (err) {
            funct.dumpError(err);
        }
    };

    /**
     * [meditar description]
     * @param  {[type]} idUser [description]
     * @return {[type]}        [description]
     */
    this.meditar = function (idUser: EntityId) {
        try {
            const user = getCharacterById(idUser);

            if (!user) {
                return;
            }

            let cantMana = Math.floor((user.maxMana * 6) / 100);

            if (user.maxMana <= user.mana + cantMana) {
                cantMana = user.maxMana - user.mana;
            }

            user.mana += cantMana;
            trainCharacterSkill(user, skills.SKILLS.meditar);

            withUserClient(idUser, (userClient) => {
                handleProtocol.updateMana(user.mana, userClient);
                handleProtocol.console("¡Has recuperado " + cantMana + " puntos de maná!", "white", 0, 0, userClient);
            });

            if (user.maxMana == user.mana) {
                user.meditar = false;
                user.meditarFx = 0;

                withUserClient(idUser, (userClient) => {
                    handleProtocol.console("Terminas de meditar.", "white", 0, 0, userClient);
                });

                emitCharacterFxToUserArea(idUser, 0);
            }
        } catch (err) {
            funct.dumpError(err);
        }
    };

    this.setHiddenSkill = function (idUser: EntityId, enabled: boolean) {
        try {
            setHiddenSkillState(idUser, enabled);
        } catch (err) {
            funct.dumpError(err);
        }
    };

    this.refreshEquipmentVitals = function (user: RuntimeCharacter, notify = true): boolean {
        return refreshEquipmentVitals(user as GameCharacter, notify);
    };

    this.resistsParalysisBySet = function (user: RuntimeCharacter | undefined) {
        return resistsParalysisBySet(user as GameCharacter | undefined);
    };

    this.getEquippedSetBonus = function (user: RuntimeCharacter) {
        return getEquippedSetBonus(user as GameCharacter);
    };

    // Reenvía el personaje a quienes lo ven (por ejemplo, después de sacarle una parálisis desde otro módulo).
    this.broadcastCharacterSnapshot = broadcastCharacterSnapshot;

    this.persistCharacterSnapshot = async function (
        user: RuntimeCharacter,
        options?: CharacterSnapshotPersistOptions,
    ): Promise<void> {
        await persistCharacterSnapshot(user, options);
    };

    this.waitForCharacterPersistence = async function (characterId?: string): Promise<void> {
        await waitForCharacterPersistence(characterId);
    };

    /**
     * [closeForce description]
     * @param  {[type]} idUser [description]
     * @return {[type]}        [description]
     */
    this.closeForce = async function (idUser: EntityId) {
        try {
            require("./rankedArena").onUserLeft(String(idUser));
            require("./playerTrade").onUserLeft(String(idUser));
            require("./hungerGames").onUserDied(String(idUser));
            require("./huntersGame").onUserDied(String(idUser));
            require("./tournamentAuto").onUserDied(String(idUser));
            require("./factionWars").onUserLeft(String(idUser));
            const client = getClientById(idUser);

            if (client) {
                handleProtocol.closeForce(idUser);
                await socket.close(client);
                return;
            }

            await socket.closePjById(idUser);
        } catch (err) {
            funct.dumpError(err);
        }
    };

    /**
     * [calcularExp description]
     * @param  {[type]} idUser [description]
     * @param  {[type]} idNpc  [description]
     * @param  {[type]} dmg    [description]
     * @return {[type]}        [description]
     */
    this.distribuirExpRestanteNpc = function (idUser: EntityId, idNpc: EntityId) {
        try {
            const npc = vars.npcs[idNpc] as GameNpc | undefined;

            if (!npc || npc.exp <= 0) {
                return 0;
            }

            const totalScaledExp = scaleNpcExpReward(npc.exp);
            const hitExpAwarded = Math.max(0, Number(npc.hitExpAwarded ?? 0));
            const remainingExp = Math.max(0, totalScaledExp - hitExpAwarded);

            distribuirExpNpcEscalada(idUser, npc, remainingExp);
            return totalScaledExp;
        } catch (err) {
            funct.dumpError(err);
            return 0;
        }
    };

    this.calcularExp = function (idUser: EntityId, idNpc: EntityId, dmg: number) {
        require("./combatActivity").recordCombatActivity(idUser, idNpc, dmg > 0);
        try {
            const npc = vars.npcs[idNpc] as GameNpc | undefined;

            if (!npc) {
                return;
            }

            if (dmg < 0) {
                dmg = 0;
            }

            // Lo que sacó de verdad: el último golpe no cuenta de más.
            require("./worldBosses").anotar(npc, idUser, Math.min(dmg, Math.max(0, npc.hp + dmg)));

            if (npc.maxHp <= 0 || npc.exp <= 0) {
                return;
            }

            const remainingHpBeforeHit = Math.max(0, npc.hp + dmg);
            const effectiveDamage = Math.min(dmg, remainingHpBeforeHit);
            const exp = scaleNpcExpReward(effectiveDamage * ((npc.exp * NPC_HIT_EXP_RATIO) / npc.maxHp));

            if (!exp) {
                return;
            }

            const rewarded = require("./diaEspecial").scaleExp(npc, exp);
            npc.hitExpAwarded = Math.max(0, Number(npc.hitExpAwarded ?? 0)) + rewarded;
            distribuirExpNpcEscalada(idUser, npc, rewarded);
        } catch (err) {
            funct.dumpError(err);
        }
    };

    this.distribuirOroNpc = function (idUser: EntityId, idNpc: EntityId, totalGold: number) {
        try {
            const npc = vars.npcs[idNpc] as GameNpc | undefined;

            if (!npc || totalGold <= 0) {
                return;
            }

            const recipients = getPartyRewardRecipients(idUser, npc);
            const share = Math.floor(totalGold / Math.max(1, recipients.length));

            if (!share) {
                return;
            }

            const rewardBonuses = require("./equipmentRewardBonuses") as {
                applyPercentBonus: (baseAmount: number, bonusPct: number) => number;
                getEquippedNpcGoldBonusPct: (user: GameCharacter) => number;
            };

            recipients.forEach((recipient) => {
                const awarded = rewardBonuses.applyPercentBonus(
                    share,
                    rewardBonuses.getEquippedNpcGoldBonusPct(recipient),
                );
                recipient.gold = balance.clampGold(recipient.gold + awarded);
                withUserClient(recipient.id, (recipientClient) => {
                    handleProtocol.console(
                        "¡Has ganado " + awarded + " monedas de oro!",
                        "red",
                        1,
                        0,
                        recipientClient,
                    );
                    handleProtocol.actGold(recipient.gold, recipientClient);
                });
            });
        } catch (err) {
            funct.dumpError(err);
        }
    };

    this.markNpcAggressor = function (idNpc: EntityId, idAttacker: EntityId) {
        markNpcAggressor(idNpc, idAttacker);
    };

    this.forceDismount = function (idUser: EntityId) {
        try {
            const user = getCharacterById(idUser);

            if (!user) {
                return;
            }

            const wasMounted = Boolean(user.mounted);
            dismountUser(user);

            if (wasMounted) {
                broadcastAppearance(idUser);
            }
        } catch (err) {
            funct.dumpError(err);
        }
    };

    this.useMount = function (idUser: EntityId, idItem: number) {
        try {
            const user = getCharacterById(idUser);

            if (!user) {
                return;
            }

            if (user.rankedArena || user.rankedMatchId) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console("No puedes usar monturas dentro de Ranked.", "white", 0, 0, userClient);
                });
                return;
            }

            if (user.navegando) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console("No puedes usar mascotas mientras navegas.", "white", 0, 0, userClient);
                });
                return;
            }

            if (user.mounted) {
                dismountMount(user);
                broadcastAppearance(idUser);
                require("./mounts").sendMountState(String(idUser));
                return;
            }

            const obj = vars.datObj[idItem] as { anim?: number; name?: string; subtipo?: number } | undefined;
            const mountBodyId = Number(obj?.anim ?? 0);

            if (mountBodyId <= 0) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console("Esa mascota no tiene un cuerpo valido.", "white", 0, 0, userClient);
                });
                return;
            }

            const mountResult = require("./mounts").prepareMount(user, idItem) as {
                ok: boolean;
                message?: string;
            };

            if (!mountResult.ok) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(mountResult.message ?? "No se pudo usar la mascota.", "white", 0, 0, userClient);
                });
                return;
            }

            user.idLastBody = Number(user.idBody ?? user.idLastBody ?? 0);
            user.idLastHead = Number(user.idHead ?? user.idLastHead ?? 0);
            user.idLastWeapon = Number(user.idWeapon ?? 0);
            user.idLastHelmet = Number(user.idHelmet ?? 0);
            user.idLastShield = Number(user.idShield ?? 0);
            user.idBody = mountBodyId;
            user.mounted = 1;
            user.mountBodyId = mountBodyId;
            broadcastAppearance(idUser);
            require("./mounts").sendMountState(String(idUser));
        } catch (err) {
            funct.dumpError(err);
        }
    };

    /**
     * [navegar description]
     * @param  {[type]} idUser [description]
     * @return {[type]}        [description]
     */
    this.autoEmbarkForMovement = function (idUser: EntityId) {
        try {
            const user = getCharacterById(idUser);

            if (!user) {
                return false;
            }

            const idBarco = findBestBoatItemForUser(user);

            if (!idBarco) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console("Necesitas una barca para navegar.", "white", 0, 0, userClient);
                });
                return false;
            }

            return game.navegar(idUser, idBarco);
        } catch (err) {
            funct.dumpError(err);
            return false;
        }
    };

    this.autoDisembarkForMovement = function (idUser: EntityId) {
        try {
            return game.navegar(idUser);
        } catch (err) {
            funct.dumpError(err);
            return false;
        }
    };

    this.navegar = function (idUser: EntityId, idBarco?: number) {
        try {
            const user = getCharacterById(idUser);

            if (!user) {
                return false;
            }

            const barco = idBarco ? vars.datObj[idBarco] : undefined;
            const requiredSkill = workProfessions.getRequiredNavegacionSkill(
                Number(barco?.minSkill ?? 0),
                Number(user.idClase ?? 0),
            );
            const currentSkill = getCharacterSkill(user, skills.SKILLS.navegacion);

            if (currentSkill < requiredSkill) {
                withUserClient(idUser, (userClient) => {
                    handleProtocol.console(
                        "No tenes suficientes conocimientos para usar este barco.",
                        "white",
                        0,
                        0,
                        userClient,
                    );
                    handleProtocol.console(
                        `Para usar este barco necesitas ${requiredSkill} puntos en navegacion.`,
                        "white",
                        0,
                        0,
                        userClient,
                    );
                });
                return false;
            }

            const hayAguaCerca = () => {
                for (let x = user.pos.x - 1; x <= user.pos.x + 1; x++) {
                    for (let y = user.pos.y - 1; y <= user.pos.y + 1; y++) {
                        if (game.hayAgua(user.map, { x, y })) {
                            return true;
                        }
                    }
                }

                return false;
            };

            const canDisembark = () =>
                !(
                    game.hayAgua(user.map, { x: user.pos.x + 1, y: user.pos.y }) &&
                    game.hayAgua(user.map, { x: user.pos.x, y: user.pos.y + 1 }) &&
                    game.hayAgua(user.map, { x: user.pos.x, y: user.pos.y - 1 }) &&
                    game.hayAgua(user.map, { x: user.pos.x - 1, y: user.pos.y })
                );

            if (user.navegando) {
                if (canDisembark()) {
                    if (user.dead) {
                        user.idBody = 8;
                        user.idHead = 500;
                    } else {
                        user.idBody = user.idLastBody;
                        user.idHead = user.idLastHead;
                    }
                    user.idWeapon = user.idLastWeapon;
                    user.idHelmet = user.idLastHelmet;
                    user.idShield = user.idLastShield;

                    user.navegando = 0;
                    remountAfterBoat(user);

                    withUserClient(idUser, (userClient) => {
                        handleProtocol.selfMapMetaDelta(
                            {
                                navegando: Number(user.navegando ?? 0),
                            },
                            userClient,
                        );
                    });

                    loopAreaByUserId(idUser, function (client: AreaTarget) {
                        if (!client.isNpc) {
                            const targetClient = getClientById(client.id);

                            if (targetClient) {
                                handleProtocol.changeBody(idUser, targetClient);
                            }
                        }
                    });
                    return true;
                } else {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            "No Puedes bajar del barco.",
                            "white",
                            0,
                            0,
                            userClient,
                        );
                    });
                    return false;
                }
            } else {
                if (hayAguaCerca()) {
                    suspendMountForBoat(user);

                    if (user.idHead != 500) {
                        user.idLastHead = Number(user.idHead);
                    }
                    if (user.idBody != 8) {
                        user.idLastBody = Number(user.idBody);
                    }
                    user.idLastHelmet = Number(user.idHelmet);
                    user.idLastWeapon = Number(user.idWeapon);
                    user.idLastShield = Number(user.idShield);

                    if (user.dead) {
                        user.idBody = 87;
                    } else {
                        user.idBody = Number(barco?.anim) || 84;
                    }

                    user.idHead = 0;
                    user.idWeapon = 0;
                    user.idHelmet = 0;
                    user.idShield = 0;

                    user.navegando = 1;
                    trainCharacterSkill(user, skills.SKILLS.navegacion);

                    withUserClient(idUser, (userClient) => {
                        handleProtocol.selfMapMetaDelta(
                            {
                                navegando: Number(user.navegando ?? 0),
                            },
                            userClient,
                        );
                    });

                    loopAreaByUserId(idUser, function (client: AreaTarget) {
                        if (!client.isNpc) {
                            const targetClient = getClientById(client.id);

                            if (targetClient) {
                                handleProtocol.changeBody(idUser, targetClient);
                            }
                        }
                    });
                    return true;
                } else {
                    withUserClient(idUser, (userClient) => {
                        handleProtocol.console(
                            "No puedes usar el barco en tierra.",
                            "white",
                            0,
                            0,
                            userClient,
                        );
                    });
                    return false;
                }
            }
        } catch (err) {
            funct.dumpError(err);
            return false;
        }
    };

    /**
     * [deleteUserToAllNpcs description]
     * @param  {[type]} idUser [description]
     * @return {[type]}        [description]
     */
    this.deleteUserToAllNpcs = function (idUser: EntityId) {
        try {
            loopAreaByUserId(idUser, function (target: AreaTarget) {
                if (target.isNpc && target.movement == 3) {
                    const index = vars.areaNpc[target.id].indexOf(idUser);

                    if (index > -1) {
                        vars.areaNpc[target.id].splice(index, 1);
                    }
                }
            });
        } catch (err) {
            funct.dumpError(err);
        }
    };

    this.syncUserNpcVisibility = function (idUser: EntityId) {
        try {
            const user = vars.personajes[idUser] as GameCharacter | undefined;
            const ws = vars.clients[idUser] as RuntimeClient | undefined;

            if (!user || !ws) {
                return;
            }

            const shouldBeVisibleToNpcs = canNpcDetectCharacter(user);

            game.loopArea(ws, function (target: AreaTarget) {
                if (!target.isNpc || vars.npcs[target.id]?.movement != 3) {
                    return;
                }

                const npcArea = Array.isArray(vars.areaNpc[target.id]) ? vars.areaNpc[target.id] : [];

                if (vars.areaNpc[target.id] !== npcArea) {
                    vars.areaNpc[target.id] = npcArea;
                }

                const index = npcArea.indexOf(idUser);

                if (shouldBeVisibleToNpcs) {
                    if (index < 0) {
                        npcArea.push(idUser);
                    }
                } else if (index > -1) {
                    npcArea.splice(index, 1);
                }
            });
        } catch (err) {
            funct.dumpError(err);
        }
    };

    /**
     * [hacerCriminal description]
     * @param  {[type]} idUser [description]
     * @return {[type]}        [description]
     */
    this.hacerCriminal = function (idUser: EntityId) {
        try {
            const user = vars.personajes[idUser];

            user.criminal = 1;
            user.faction = normalizeFaction(user.faction);

            const leavePartyResult = this.leaveParty(idUser);

            if (leavePartyResult.ok) {
                const userClient = getClientById(idUser);

                if (userClient) {
                    handleProtocol.console(
                        "Abandonaste la party porque los criminales no pueden mezclarse con ciudadanos.",
                        "white",
                        0,
                        0,
                        userClient,
                    );
                }
            }

            syncCharacterColor(user);
        } catch (err) {
            funct.dumpError(err);
        }
    };

    this.setCharacterFaction = function (idUser: EntityId, faction: CharacterFaction) {
        const user = getCharacterById(idUser);

        if (!user) {
            return;
        }

        user.faction = normalizeFaction(faction);
        syncCharacterColor(user);
    };

    this.clearCharacterFaction = function (idUser: EntityId) {
        const user = getCharacterById(idUser);

        if (!user) {
            return;
        }

        user.faction = "none";
        syncCharacterColor(user);
    };

    this.getFactionScore = function (idUser: EntityId, faction: CharacterFaction): number {
        const user = getCharacterById(idUser);

        if (!user) {
            return 0;
        }

        return getFactionScoreValue(user, faction);
    };

    this.addFactionScore = function (idUser: EntityId, faction: CharacterFaction, amount: number): number {
        const user = getCharacterById(idUser);

        if (!user) {
            return 0;
        }

        const nextScore = Math.max(0, getFactionScoreValue(user, faction) + Math.floor(Number(amount) || 0));
        setFactionScoreValue(user, faction, nextScore);
        return getFactionScoreValue(user, faction);
    };

    this.getMaxEligibleFactionRank = function (idUser: EntityId, faction: CharacterFaction): number {
        const user = getCharacterById(idUser);

        if (!user) {
            return 0;
        }

        return getMaxEligibleFactionRankByThreshold(
            faction,
            Number(user.level ?? 0),
            getFactionScoreValue(user, faction),
        );
    };

    this.claimFactionRewards = function (idUser: EntityId) {
        const user = getCharacterById(idUser);

        if (!user) {
            return { ok: false, message: "Personaje invalido.", rank: 0, grantedItems: [] };
        }

        const faction = normalizeFaction(user.faction);

        if (faction === "none") {
            return { ok: false, message: "No perteneces a ninguna faccion.", rank: 0, grantedItems: [] };
        }

        const eligibleRank = this.getMaxEligibleFactionRank(idUser, faction);
        const claimedRank = getFactionRewardsValue(user, faction);
        const factionConfig = getFactionConfig(faction);

        setFactionRankValue(user, faction, eligibleRank);

        if (eligibleRank <= claimedRank) {
            const nextRankConfig = factionConfig?.ranks.find((rank) => rank.rank > claimedRank) ?? null;

            if (!nextRankConfig) {
                return {
                    ok: false,
                    message: "Ya alcanzaste el maximo rango disponible.",
                    rank: eligibleRank,
                    grantedItems: [],
                };
            }

            const missingScore = Math.max(0, nextRankConfig.minScore - getFactionScoreValue(user, faction));
            const missingLevel = Math.max(0, nextRankConfig.minLevel - Number(user.level ?? 0));
            const missingParts: string[] = [];

            if (missingLevel > 0) {
                missingParts.push(`${missingLevel} nivel(es)`);
            }

            if (missingScore > 0) {
                missingParts.push(`${missingScore} punto(s) de faccion`);
            }

            return {
                ok: false,
                message:
                    missingParts.length > 0
                        ? `Para ascender a ${nextRankConfig.title} te falta ${missingParts.join(" y ")}.`
                        : "No tienes nuevas recompensas disponibles.",
                rank: eligibleRank,
                grantedItems: [],
            };
        }

        const grantedItems: number[] = [];
        const rewardField = getRewardsFieldName(faction);
        const rankField = getRankFieldName(faction);

        const rewardItemIds = getFactionRewardItemIdsUpToRank(faction, eligibleRank).filter((itemId) => {
            return !getFactionRewardItemIdsUpToRank(faction, claimedRank).includes(itemId);
        });

        for (const itemId of rewardItemIds) {
            if (grantedItems.includes(itemId)) {
                continue;
            }

            const addedSlots = addItemToRecord(user.inv, itemId, 1, {
                maxSlots: 21,
                equipped: 0,
            });

            if (addedSlots == null) {
                const dropPos = this.findDropPosition(user.map, user.pos, user.id) ?? user.pos;
                this.placeDroppedFloorItem(user.map, dropPos, itemId, 1);
                this.renderDroppedFloorItem(user.map, dropPos, itemId);
            } else {
                withUserClient(idUser, (userClient) => {
                    for (const slot of addedSlots) {
                        handleProtocol.agregarUserInvItem(idUser, slot, userClient);
                    }
                });
            }

            grantedItems.push(itemId);
        }

        if (rewardField) {
            user[rewardField] = eligibleRank;
        }

        if (rankField) {
            user[rankField] = eligibleRank;
        }

        return {
            ok: true,
            message: "Recibiste tus recompensas faccionarias.",
            rank: eligibleRank,
            grantedItems,
        };
    };

    this.canUseFactionItem = function (idUser: EntityId, idItem: number): boolean {
        const user = getCharacterById(idUser);

        if (!user) {
            return true;
        }

        const requiredFaction = getRequiredFactionForItem(idItem);

        return requiredFaction === "none" || normalizeFaction(user.faction) === requiredFaction;
    };

    /**
     * [isRazaEnana description]
     * @param  {[type]}  idRaza [description]
     * @return {Boolean}        [description]
     */
    this.isRazaEnana = function (idRaza: number): boolean {
        try {
            if (idRaza == vars.razas.gnomo || idRaza == vars.razas.enano) {
                return true;
            } else {
                return false;
            }
        } catch (err) {
            funct.dumpError(err);
            return false;
        }
    };

    this.isNewbieCharacter = function (user: Pick<GameCharacter, "level"> | undefined | null): boolean {
        return isNewbieCharacter(user);
    };

    this.logCharacterActivity = logCharacterActivity;

    this.ensureSurvivalVitals = function (user: RuntimeCharacter) {
        ensureSurvivalVitals(user as unknown as Record<string, unknown>);
    };

    this.consumeAttackStamina = function (
        user: RuntimeCharacter,
        client: RuntimeClient,
        minRequired: number,
        maxDrain: number,
    ) {
        const record = user as unknown as Record<string, unknown>;
        ensureSurvivalVitals(record);
        if (Number(user.privileges ?? 0) > 0) {
            return true;
        }

        const sta = Number(user.sta ?? 0);
        if (sta < minRequired) {
            handleProtocol.console("Estás muy cansado.", "#bf0000", 0, 0, client);
            return false;
        }

        user.sta = Math.max(0, sta - funct.randomIntFromInterval(1, maxDrain));
        user.lastStaminaSpentAt = Date.now();
        sendSelfVitals(record, client);
        return true;
    };

    this.tickSurvivalVitals = function (
        user: RuntimeCharacter,
        now: number,
        client?: RuntimeClient | null,
    ) {
        const record = user as unknown as Record<string, unknown>;
        ensureSurvivalVitals(record);
        let changed = false;

        const previousColdExposure = user.coldExposure ?? 0;
        user.coldExposure = getColdExposure(user);
        if (client && user.coldExposure > previousColdExposure) {
            handleProtocol.console(
                user.coldExposure === 2
                    ? "Hace bajo cero y estás sin vestimenta: vas a perder vida por el frío hasta que te pongas algo."
                    : "Hace frío y estás sin vestimenta: el hambre y la sed bajan más rápido.",
                "#9ED8FF",
                0,
                0,
                client,
            );
        }

        if (!user.dead) {
            const hungerInterval = user.coldExposure > 0 ? HUNGER_DRAIN_COLD_INTERVAL_MS : HUNGER_DRAIN_INTERVAL_MS;
            const lastHunger = Number(user.lastHungerDrainAt ?? 0);
            // En la arena no hay comida: el hambre y la sed no bajan.
            if (!user.arenaFfa && now - lastHunger >= hungerInterval) {
                user.lastHungerDrainAt = now;
                const nextHambre = Math.max(0, Number(user.hambre ?? 0) - 1);
                const nextSed = Math.max(0, Number(user.sed ?? 0) - 1);
                if (nextHambre !== Number(user.hambre ?? 0) || nextSed !== Number(user.sed ?? 0)) {
                    user.hambre = nextHambre;
                    user.sed = nextSed;
                    changed = true;
                }
            }

            if (user.coldExposure === 2) {
                const lastFreezing = Number(user.lastFreezingDamageAt ?? 0);
                // El primer golpe llega después de un intervalo entero: da tiempo a vestirse al entrar en la nieve.
                if (lastFreezing <= 0) {
                    user.lastFreezingDamageAt = now;
                } else if (now - lastFreezing >= FREEZING_DAMAGE_INTERVAL_MS) {
                    user.lastFreezingDamageAt = now;
                    const currentHp = Number(user.hp ?? 0);
                    const damage = Math.max(1, Math.floor(Number(user.maxHp ?? 0) * FREEZING_DAMAGE_PERCENT));
                    const nextHp = Math.max(1, currentHp - damage);
                    if (nextHp !== currentHp) {
                        user.hp = nextHp;
                        changed = true;
                    }
                    if (client) {
                        handleProtocol.console(
                            nextHp < currentHp
                                ? `Te estás congelando: perdés ${currentHp - nextHp} de vida por el frío. Ponete una vestimenta.`
                                : "Te estás congelando. Ponete una vestimenta.",
                            "#9ED8FF",
                            0,
                            0,
                            client,
                        );
                    }
                }
            } else {
                user.lastFreezingDamageAt = 0;
            }

            // Estamina: requiere hambre Y sed en 0 a la vez.
            const isStaminaStarving = Number(user.hambre ?? 0) <= 0 && Number(user.sed ?? 0) <= 0;

            const lastSta = Number(user.lastStaRegenAt ?? 0);
            if (now - lastSta >= STA_REGEN_INTERVAL_MS) {
                user.lastStaRegenAt = now;
                const maxSta = Number(user.maxSta ?? 0);
                const isResting = now - Number(user.lastStaminaSpentAt ?? 0) >= STA_REST_DELAY_MS;
                const regenAmount = isResting
                    ? Math.max(2, Math.ceil((maxSta * STA_REGEN_INTERVAL_MS) / STA_REST_FULL_REGEN_MS))
                    : 2;
                const nextSta = isStaminaStarving
                    ? Math.max(0, Number(user.sta ?? 0) - 2)
                    : Math.min(maxSta, Number(user.sta ?? 0) + regenAmount);
                if (nextSta !== Number(user.sta ?? 0)) {
                    user.sta = nextSta;
                    changed = true;
                }
            }

            // Vida pasiva (legacy Sanar): solo con hambre y sed por encima de 0.
            const canRegenHp =
                Number(user.hambre ?? 0) > 0 && Number(user.sed ?? 0) > 0;
            const maxHp = Number(user.maxHp ?? 0);
            const currentHp = Number(user.hp ?? 0);
            const starvationCap = user.starvationPenaltyApplied
                ? Math.max(
                      1,
                      maxHp - Number(user.starvationPenaltyAmount ?? 0),
                  )
                : maxHp;
            const hpRegenCap = Math.min(maxHp, starvationCap);

            if (canRegenHp && currentHp > 0 && currentHp < hpRegenCap) {
                const lastHp = Number(user.lastHpRegenAt ?? 0);
                if (now - lastHp >= HP_REGEN_INTERVAL_MS) {
                    user.lastHpRegenAt = now;
                    const maxSta = Number(user.maxSta ?? 0);
                    const maxHeal = Math.max(
                        2,
                        Math.floor((maxSta * 5) / 100),
                    );
                    const heal = funct.randomIntFromInterval(2, maxHeal);
                    const nextHp = Math.min(hpRegenCap, currentHp + heal);
                    if (nextHp !== currentHp) {
                        user.hp = nextHp;
                        changed = true;
                    }
                }
            }

            // Vida: alcanza con que hambre O sed (o ambas) estén en 0.
            const hasHpPenaltyCondition = Number(user.hambre ?? 0) <= 0 || Number(user.sed ?? 0) <= 0;

            if (hasHpPenaltyCondition && !user.starvationPenaltyApplied) {
                user.starvationPenaltyApplied = true;
                const maxHp = Number(user.maxHp ?? 0);
                const penalty = Math.max(1, Math.floor(maxHp * STARVATION_HP_PENALTY_PERCENT));
                user.starvationPenaltyAmount = penalty;
                // Nunca mata por sí sola: se queda como mínimo en 1 de vida.
                user.hp = Math.max(1, Number(user.hp ?? 0) - penalty);
                changed = true;

                if (client) {
                    handleProtocol.console(
                        "Tenés hambre o sed: perdés un 10% de tu vida máxima hasta que comas o bebas algo.",
                        "red",
                        1,
                        0,
                        client,
                    );
                }
            } else if (!hasHpPenaltyCondition && user.starvationPenaltyApplied) {
                user.starvationPenaltyApplied = false;
                const maxHp = Number(user.maxHp ?? 0);
                const penalty = Number(user.starvationPenaltyAmount ?? 0);
                user.starvationPenaltyAmount = 0;
                user.hp = Math.min(maxHp, Number(user.hp ?? 0) + penalty);
                changed = true;

                if (client) {
                    handleProtocol.console(
                        "Comer y beber te devolvió las fuerzas.",
                        "white",
                        1,
                        0,
                        client,
                    );
                }
            } else if (user.starvationPenaltyApplied) {
                // Mientras siga afectado, ninguna curación (poción, hechizo, regen) puede
                // pasar el techo reducido: solo comer/beber levanta el 10% de tope.
                const maxHp = Number(user.maxHp ?? 0);
                const penalty = Number(user.starvationPenaltyAmount ?? 0);
                const cap = Math.max(1, maxHp - penalty);
                if (Number(user.hp ?? 0) > cap) {
                    user.hp = cap;
                    changed = true;
                }
            }
        }

        if (changed && client) {
            sendSelfVitals(record, client);
        }
    };
}

module.exports = game;
