import type { PackageApi } from "./package";
import type { SocketApi } from "./socket";
import { getRequiredFactionForItem } from "./factions";
import type { GuiaDeMisiones } from "./missionGuide";
import type {
    ClanRuntimeStateDelta,
    DataObject,
    DataSpell,
    EntityId,
    InventoryRecord,
    NumericFlag,
    PartyRuntimeStateDelta,
    Position,
    RuntimeCharacter,
    RuntimeClient,
    RuntimeNpc,
    SpellRecord,
    TradeItem,
} from "./types/runtime";
import { getCharacterById, getClientById } from "./runtimeRegistry";
import { isFeedWatched, recordFeedLine } from "./gmSpectateFeed";

export {};

type ConsoleChannel = "console" | "global" | "party" | "clan" | "whisper" | "gmbot";

const DRAGON_SLAYER_SWORD_ITEM_ID = 402;

type CraftingOpenPayload = {
    profession: "carpentry" | "blacksmith" | "tailoring" | "global";
    mode?: "tool" | "npc";
    title: string;
    goldAvailable?: number;
    recipes: Array<{
        id?: number;
        profession: "carpentry" | "blacksmith" | "tailoring";
        itemId: number;
        name: string;
        grhIndex: number;
        objType: number;
        subtype: number;
        goldCost: number;
        details: string;
        stats: string;
        skill: number;
        level?: number;
        recipeItemId?: number;
        learned?: boolean;
        category: string;
        materials: Array<{
            itemId: number;
            name: string;
            grhIndex: number;
            amount: number;
            owned: number;
        }>;
    }>;
};

type MarketOpenPayload = {
    npcName: string;
    publicationFeeBps: number;
    defaultDurationHours: number;
    maxDurationHours: number;
    listingGroups: Array<{
        itemId: number;
        itemName: string;
        itemGrhIndex: number;
        totalListings: number;
        totalQuantity: number;
        minUnitPrice: number;
        listings: Array<{
            id: string;
            sellerName: string;
            itemName: string;
            itemGrhIndex: number;
            quantity: number;
            price: number;
            status: "active" | "sold" | "expired" | "cancelled";
            expiresAt: string;
            createdAt: string;
        }>;
    }>;
    myListings: Array<{
        id: string;
        sellerName: string;
        itemName: string;
        itemGrhIndex: number;
        quantity: number;
        price: number;
        status: "active" | "sold" | "expired" | "cancelled";
        expiresAt: string;
        createdAt: string;
    }>;
    claims: Array<{
        id: string;
        claimType: "gold" | "item";
        goldAmount: number;
        itemId: number | null;
        itemName: string | null;
        itemGrhIndex: number | null;
        itemQuantity: number | null;
        sourceListingId: string | null;
        createdAt: string;
    }>;
};

type AuctionHouseOpenPayload = {
    kind: "auctionHouse";
    npcName: string;
    listings: unknown[];
    myAuctions: unknown[];
    myBids: unknown[];
    claims: unknown[];
    mails: unknown[];
    totalListings: number;
    unreadMailCount: number;
    config: Record<string, unknown>;
};

type MarketPanelOpenPayload = MarketOpenPayload | AuctionHouseOpenPayload;

type RetosOpenPayload = {
    challenges: Array<{
        id: string;
        createdAt: number;
        teamSize: 1 | 2;
        proposer: {
            id: string;
            persistedId: string;
            name: string;
            level: number;
            className: string;
            raceName: string;
        };
    }>;
};

type FactionWarStatePayload = {
    active: boolean;
    map: number;
    remainingSeconds: number;
    hordeKills: number;
    allianceKills: number;
};

type MapPosition = Position & { map: number };

// Daño del veneno por golpe (0 = sano) y ms que le quedan a la ceguera y a la estupidez.
// frio: 0 nada, 1 frío sin vestimenta (hambre y sed bajan más rápido), 2 bajo cero (pierde vida).
export type AfflictionStatePayload = { venenoDmg: number; cegueraMs: number; estupidezMs: number; frio: number };

type AreaItemSnapshot = {
    idItem: number;
    map: number;
    pos: Position;
};

type AreaMetaSnapshot = {
    map: number;
    name: string;
    blockedTiles: Array<{
        pos: Position;
        blocked: number;
    }>;
};

type SelfFlagsDeltaPayload = {
    zonaSegura: NumericFlag;
    seguroActivado: boolean;
    seguroClanActivado: boolean;
};

type SelfVitalsDeltaPayload = {
    hp: number;
    maxHp: number;
    mana: number;
    maxMana: number;
    sta?: number;
    maxSta?: number;
    hambre?: number;
    maxHambre?: number;
    sed?: number;
    maxSed?: number;
};

type SelfMapMetaDeltaPayload = {
    map?: number;
    name?: string | null;
    navegando?: NumericFlag;
};

const vars = require("./vars");
const itemRarity = require("./itemRarity") as typeof import("./itemRarity");
const pkg = require("./package") as PackageApi;
const socket = require("./socket") as SocketApi;
const funct = require("./functions");
const balance = require("./balance");

const PANEL_SNAPSHOT_CHUNK_CHAR_LIMIT = 60000;

function splitSnapshotIntoChunks(serializedSnapshot: string) {
    const characters = Array.from(serializedSnapshot);

    if (characters.length <= PANEL_SNAPSHOT_CHUNK_CHAR_LIMIT) {
        return [serializedSnapshot];
    }

    const chunks: string[] = [];

    for (let index = 0; index < characters.length; index += PANEL_SNAPSHOT_CHUNK_CHAR_LIMIT) {
        chunks.push(characters.slice(index, index + PANEL_SNAPSHOT_CHUNK_CHAR_LIMIT).join(""));
    }

    return chunks;
}

type ProtocolCharacter = RuntimeCharacter & {
    id: EntityId;
    nameCharacter: string;
    idClase: number;
    map: number;
    pos: Position;
    idHead: number;
    idHelmet: number;
    idWeapon: number;
    idShield: number;
    idBody: number;
    hp: number;
    maxHp: number;
    mana: number;
    maxMana: number;
    privileges: number;
    exp: number;
    expNextLevel: number;
    level: number;
    gold: number;
    heading: number;
    stateVersion: number;
    lastProcessedMoveId: number;
    inmovilizado: NumericFlag;
    zonaSegura: NumericFlag;
    color: string;
    clan: string;
    navegando: NumericFlag;
    attrAgilidad: number;
    attrFuerza: number;
    attrInteligencia: number;
    attrConstitucion: number;
    minHit: number;
    maxHit: number;
    tradeMode?: "merchant" | "bank" | "market";
    tradeBankTab?: "character" | "account" | "clan";
    tradeBankItems?: InventoryRecord;
    tradeBankGold?: number;
    tradeHasClanVault?: boolean;
    tradeClanName?: string | null;
    cooldownAgilidad?: number;
    cooldownFuerza?: number;
    idRaza: number;
    inv: InventoryRecord;
    spells: SpellRecord;
    adminSummonedBot?: boolean;
};
type ProtocolNpc = RuntimeNpc & {
    id: EntityId;
    nameCharacter: string;
    idClase: number;
    map: number;
    pos: Position;
    idHead: number;
    idHelmet: number;
    idWeapon: number;
    idShield: number;
    idBody: number;
    heading: number;
    color: string;
    clan: string;
    etiqueta?: string;
    objs?: Record<string, TradeItem> | TradeItem[];
};

type QuestStatePayload = {
    active: unknown[];
    offer?: unknown | null;
    completedQuestId?: number;
};

type QuestProgressNoticePayload = {
    questName: string;
    objectiveName: string;
    current: number;
    amount: number;
    completed: boolean;
    message: string;
};

function arePartyMembersForViewer(viewerId: EntityId | undefined, character: RuntimeCharacter | undefined): boolean {
    if (typeof viewerId === "undefined" || !character) {
        return false;
    }

    const viewer = getCharacterById(viewerId);

    return Boolean(viewer && viewer.partyId && character.partyId && viewer.partyId === character.partyId);
}

function normalizeClanTag(value: unknown): string {
    return String(value ?? "")
        .replace(/[<>]/g, "")
        .trim()
        .toLowerCase();
}

function areClanMembersForViewer(viewerId: EntityId | undefined, character: RuntimeCharacter | undefined): boolean {
    if (typeof viewerId === "undefined" || !character) {
        return false;
    }

    const viewer = getCharacterById(viewerId);

    if (!viewer) {
        return false;
    }

    if (viewer.clanId && character.clanId) {
        return String(viewer.clanId) === String(character.clanId);
    }

    const viewerClanTag = normalizeClanTag(viewer.clan);
    const characterClanTag = normalizeClanTag(character.clan);

    return Boolean(viewerClanTag && characterClanTag && viewerClanTag === characterClanTag);
}

function shouldAnonymizeHuntersCharacter(viewerId: EntityId | undefined, character: RuntimeCharacter | undefined): boolean {
    if (!character?.huntersGame) {
        return false;
    }

    if (typeof viewerId === "undefined") {
        return Boolean(character.huntersGameMatchId);
    }

    const viewer = getCharacterById(viewerId);
    return Boolean(
        viewer?.huntersGame &&
            viewer.huntersGameMatchId &&
            character.huntersGameMatchId &&
            viewer.huntersGameMatchId === character.huntersGameMatchId,
    );
}

function getMovementRestrictionState(
    entity: Pick<RuntimeCharacter | RuntimeNpc, "inmovilizado" | "paralizado"> | undefined,
): number {
    if (entity?.paralizado) {
        return 2;
    }

    if (entity?.inmovilizado) {
        return 1;
    }

    return 0;
}

function getMovementRestrictionRemainingMs(
    entity: Pick<RuntimeCharacter | RuntimeNpc, "inmovilizado" | "paralizado" | "cooldownParalizado"> | undefined,
    durationMs: number,
): number {
    const movementRestriction = getMovementRestrictionState(entity);
    const startedAt = Number(entity?.cooldownParalizado ?? 0);

    if (movementRestriction === 0 || !Number.isFinite(startedAt) || startedAt <= 0) {
        return 0;
    }

    const remainingMs = startedAt + durationMs - Date.now();

    return Math.max(0, Math.min(durationMs, Math.round(remainingMs)));
}

export type HandleProtocolApi = {
    changeHeading: (idUser: EntityId, heading: number, client: RuntimeClient) => void;
    console: (
        msg: string,
        color: string | null,
        bold: number | boolean,
        italica: number | boolean,
        client: RuntimeClient,
        channel?: ConsoleChannel,
        senderName?: string,
    ) => void;
    consoleToAll: (msg: string, color: string | null, bold: number | boolean, italica: number | boolean) => void;
    globalNotice: (msg: string, durationMs: number, client: RuntimeClient) => void;
    globalNoticeToAll: (msg: string, durationMs: number) => void;
    changeHelmet: (idUser: EntityId, idHelmet: number, idPos: number | string, client: RuntimeClient) => void;
    changeRopa: (idUser: EntityId, idBody: number, idPos: number | string, client: RuntimeClient) => void;
    changeWeapon: (idUser: EntityId, idWeapon: number, idPos: number | string, client: RuntimeClient) => void;
    changeArrow: (idUser: EntityId, idPos: number | string, client: RuntimeClient) => void;
    changeShield: (idUser: EntityId, idShield: number, idPos: number | string, client: RuntimeClient) => void;
    inmo: (idUser: EntityId, movementRestriction: number | boolean, client: RuntimeClient) => void;
    legacyInmo: (idUser: EntityId, movementRestriction: number | boolean, client: RuntimeClient) => void;
    actPositionServer: (
        idMap: number,
        pos: Position,
        heading: number,
        lastProcessedMoveId: number,
        stateVersion: number,
        client: RuntimeClient,
    ) => void;
    moveEntity: (idUser: EntityId, map: number, pos: Position, heading: number, client: RuntimeClient) => void;
    actPosition: (idUser: EntityId, map: number, pos: Position, client: RuntimeClient) => void;
    deleteCharacter: (idUser: EntityId, client: RuntimeClient) => void;
    dialog: (
        idUser: EntityId,
        msg: string,
        name: string,
        color: string,
        consoleFlag: number | boolean,
        client: RuntimeClient,
    ) => void;
    pong: (
        client: RuntimeClient,
        payload?: {
            token?: number;
        },
    ) => void;
    animFX: (idUser: EntityId, fxGrh: number, client: RuntimeClient) => void;
    characterSwing: (idUser: EntityId, flags: number, client: RuntimeClient) => void;
    createProjectile: (startPos: MapPosition, endPos: MapPosition, grhIndex: number, client: RuntimeClient) => void;
    spellProjectile: (startPos: MapPosition, endPos: MapPosition, spellId: number, client: RuntimeClient) => void;
    spellVisual: (
        payload: {
            startPos?: MapPosition;
            endPos?: MapPosition;
            spellId?: number;
            targetId?: EntityId;
            fxGrh?: number;
            soundId?: number;
            casterId?: EntityId;
            msg?: string;
        },
        client: RuntimeClient,
    ) => void;
    playSound: (idUser: EntityId, idSound: number, client: RuntimeClient) => void;
    updateMana: (mana: number, client: RuntimeClient) => void;
    legacyUpdateMana: (mana: number, client: RuntimeClient) => void;
    updateAgilidad: (agilidad: number, buffSecondsRemaining: number, client: RuntimeClient) => void;
    updateFuerza: (fuerza: number, buffSecondsRemaining: number, client: RuntimeClient) => void;
    updateHP: (hp: number, client: RuntimeClient) => void;
    legacyUpdateHP: (hp: number, client: RuntimeClient) => void;
    updateMaxHP: (idUser: EntityId, hp: number, maxHP: number, client: RuntimeClient) => void;
    telepMe: (
        idUser: EntityId,
        idMap: number,
        pos: Position,
        heading: number,
        stateVersion: number,
        lastProcessedMoveId: number,
        movementLockMs: number,
        client: RuntimeClient,
    ) => void;
    sendMyCharacter: (character: ProtocolCharacter) => void;
    sendNpc: (npc: ProtocolNpc) => void;
    sendLegacyNpc: (npc: ProtocolNpc) => void;
    sendCharacter: (character: ProtocolCharacter, viewerId?: EntityId) => void;
    sendLegacyCharacter: (character: ProtocolCharacter, viewerId?: EntityId) => void;
    areaCharactersSnapshot: (
        characters: ProtocolCharacter[],
        viewerId: EntityId | undefined,
        client: RuntimeClient,
    ) => void;
    areaNpcsSnapshot: (npcs: ProtocolNpc[], client: RuntimeClient) => void;
    areaItemsSnapshot: (items: AreaItemSnapshot[], client: RuntimeClient) => void;
    areaMetaSnapshot: (snapshot: AreaMetaSnapshot, client: RuntimeClient) => void;
    questState: (payload: QuestStatePayload, client: RuntimeClient) => void;
    questProgressNotice: (payload: QuestProgressNoticePayload, client: RuntimeClient) => void;
    mountState: (payload: unknown, client: RuntimeClient) => void;
    transmogState: (payload: unknown, client: RuntimeClient) => void;
    shopState: (payload: unknown, client: RuntimeClient) => void;
    aggroState: (payload: unknown, client: RuntimeClient) => void;
    bleedState: (remainingMs: number, client: RuntimeClient) => void;
    afflictionState: (payload: AfflictionStatePayload, client: RuntimeClient) => void;
    targetState: (payload: Record<string, unknown> | null, client: RuntimeClient) => void;
    elementalState: (payload: Record<string, unknown>, client: RuntimeClient) => void;
    areaSpellFx: (payload: Record<string, unknown>, client: RuntimeClient) => void;
    dungeonState: (payload: Record<string, unknown>, client: RuntimeClient) => void;
    dungeonMotion: (payload: Record<string, unknown>, client: RuntimeClient) => void;
    storyState: (payload: Record<string, unknown>, client: RuntimeClient) => void;
    missionGuide: (payload: GuiaDeMisiones, client: RuntimeClient) => void;
    dungeonBoss: (payload: Record<string, unknown>, client: RuntimeClient) => void;
    castleState: (payload: unknown, client: RuntimeClient) => void;
    factionWarState: (payload: FactionWarStatePayload, client: RuntimeClient) => void;
    rankedState: (payload: unknown, client: RuntimeClient) => void;
    arenaState: (payload: unknown, client: RuntimeClient) => void;
    gmOnline: (payload: unknown, client: RuntimeClient) => void;
    huntersGameState: (payload: unknown, client: RuntimeClient) => void;
    bossEventState: (payload: unknown, client: RuntimeClient) => void;
    levelUpNotice: (payload: unknown, client: RuntimeClient) => void;
    selfFlagsDelta: (payload: SelfFlagsDeltaPayload, client: RuntimeClient) => void;
    selfVitalsDelta: (payload: SelfVitalsDeltaPayload, client: RuntimeClient) => void;
    selfMapMetaDelta: (payload: SelfMapMetaDeltaPayload, client: RuntimeClient) => void;
    entityVitalsDelta: (
        id: EntityId,
        hp: number,
        maxHp: number,
        mana: number,
        maxMana: number,
        client: RuntimeClient,
    ) => void;
    actMyLevel: (idUser: EntityId, client: RuntimeClient) => void;
    actExp: (exp: number, client: RuntimeClient) => void;
    actGold: (gold: number, client: RuntimeClient) => void;
    actOnline: (usersOnline: number) => void;
    error: (msg: string, client: RuntimeClient) => void;
    putBodyAndHeadDead: (idUser: EntityId, client: RuntimeClient) => void;
    revivirUsuario: (idUser: EntityId, client: RuntimeClient) => void;
    quitarUserInvItem: (idUser: EntityId, idPos: number | string, cant: number, client: RuntimeClient) => void;
    renderItem: (idItem: number, idMap: number, pos: Position, client: RuntimeClient) => void;
    deleteItem: (idMap: number, pos: Position, client: RuntimeClient) => void;
    agregarUserInvItem: (idUser: EntityId, idPos: number | string, client: RuntimeClient) => void;
    blockMap: (idMap: number, pos: Position, block: number | boolean, client: RuntimeClient) => void;
    openTrade: (idUser: EntityId, idNpc: EntityId, client: RuntimeClient) => void;
    openCrafting: (payload: CraftingOpenPayload, client: RuntimeClient) => void;
    openMarket: (payload: MarketPanelOpenPayload, client: RuntimeClient) => void;
    openRetos: (payload: RetosOpenPayload, client: RuntimeClient) => void;
    aprenderSpell: (idUser: EntityId, idPosSpell: number | string) => void;
    closeForce: (idUser: EntityId) => void;
    nameMap: (idUser: EntityId) => void;
    changeBody: (idUser: EntityId, client: RuntimeClient) => void;
    changeNpcBody: (npc: { id: EntityId; idHead?: number; idBody?: number }, client: RuntimeClient) => void;
    navegando: (idUser: EntityId, client: RuntimeClient) => void;
    actColorName: (idUser: EntityId, color: string, client: RuntimeClient) => void;
    openBail: (
        data: {
            kills: number;
            citizensKilled: number;
            fianza: number;
            goldRequired: number;
            goldAvailable: number;
            canPay: boolean;
        },
        client: RuntimeClient,
    ) => void;
    closeBail: (client: RuntimeClient) => void;
    openAdminIntervals: (client: RuntimeClient) => void;
    panelSnapshot: (snapshot: unknown, client: RuntimeClient) => void;
    characterStatsSnapshot: (snapshot: unknown, client: RuntimeClient) => void;
    skillsState: (payload: { skillPts: number; values: number[] }, client: RuntimeClient) => void;
    environmentUpdate: (
        payload: { mapId: number; season: number; dayPhase: number; weather: number; temperatureC: number; music?: string },
        client: RuntimeClient,
    ) => void;
    partyState: (delta: PartyRuntimeStateDelta, client: RuntimeClient) => void;
    clanState: (delta: ClanRuntimeStateDelta, client: RuntimeClient) => void;
    startCastBar: (idUser: EntityId, durationMs: number, client: RuntimeClient) => void;
    stopCastBar: (idUser: EntityId, client: RuntimeClient) => void;
};

function getCharacter(idUser: EntityId) {
    return getCharacterById<ProtocolCharacter>(idUser);
}

function getBuffSecondsRemaining(cooldownStartedAt?: number) {
    if (!cooldownStartedAt || cooldownStartedAt <= 0) {
        return 0;
    }

    const expiresAt = cooldownStartedAt + vars.timing.statusDurations.fuerzaAgilidadBuffMs;
    return Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
}

function getInvisibilitySpellRemainingMs(cooldownStartedAt?: number) {
    if (!cooldownStartedAt || cooldownStartedAt <= 0) {
        return 0;
    }

    const expiresAt = cooldownStartedAt + vars.timing.statusDurations.invisibilitySpellMs;
    return Math.max(0, expiresAt - Date.now());
}

function getNpc(idNpc: EntityId) {
    return vars.npcs[idNpc] as ProtocolNpc;
}

function hasTradeObjects(objs: unknown) {
    if (Array.isArray(objs)) {
        return objs.length > 0;
    }

    return objs && typeof objs === "object"
        ? Object.keys(objs).length > 0
        : false;
}

function getNpcTradeObjects(npc: ProtocolNpc) {
    if (hasTradeObjects(npc.objs)) {
        return npc.objs;
    }

    const templateNpcIndex = Number(npc.templateNpcIndex ?? 0);
    const templateNpc = Number.isFinite(templateNpcIndex) && templateNpcIndex > 0
        ? vars.datNpc?.[templateNpcIndex]
        : undefined;

    return templateNpc?.objs ?? {};
}

function getObject(idItem: number) {
    return vars.datObj[idItem] as DataObject;
}

// Precio de un ítem en la tienda de un NPC: el propio de esa tienda o el del objeto.
function getMerchantItemPrice(entry: { valor?: number }, obj: DataObject): number {
    const shopPrice = Number(entry.valor ?? 0);
    return shopPrice > 0 ? shopPrice : Number(obj.valor ?? 0);
}

function getSpell(idSpell: number) {
    return vars.datSpell[idSpell] as DataSpell;
}

function isRazaEnana(idRaza: number) {
    return idRaza === vars.razas.gnomo || idRaza === vars.razas.enano || idRaza === vars.razas.goblin;
}

function isRazaElfa(idRaza: number) {
    return idRaza === vars.razas.elfo || idRaza === vars.razas.elfoDrow;
}

// InvUsuario.bas: EquiparObjeto solo bloquea en un sentido (si el item exige una raza,
// solo esa raza lo puede usar); no bloquea a esa raza de usar armaduras "normales".
function isArmorBlockedByRace(obj: DataObject, idRaza: number) {
    if (obj.objType !== vars.objType.armaduras) {
        return false;
    }

    return Boolean(
        (obj.razaEnana && !isRazaEnana(idRaza)) ||
            (obj.razaElfa && !isRazaElfa(idRaza)) ||
            (obj.razaVampiro && idRaza !== vars.razas.vampiro) ||
            (obj.razaHumana && idRaza !== vars.razas.humano) ||
            (obj.razaOrca && idRaza !== vars.razas.orco),
    );
}

function isBoatValidForUser(user: ProtocolCharacter, obj: DataObject) {
    const characterSkills = require("./skills");
    const workProfessions = require("./workProfessions");
    const currentSkill = characterSkills.getSkill(user, characterSkills.SKILLS.navegacion);
    const requiredSkill = workProfessions.getRequiredNavegacionSkill(
        Number(obj.minSkill ?? 0),
        Number(user.idClase ?? 0),
    );

    return currentSkill >= requiredSkill;
}

function itemValidUser(idUser: EntityId, idItem: number) {
    const user = getCharacter(idUser);
    const obj = getObject(idItem);

    if (!user) {
        return 1;
    }

    if (obj.objType === vars.objType.barcos) {
        return isBoatValidForUser(user, obj) ? 1 : 0;
    }

    const ignoresClassRestriction =
        Number(user.privileges ?? 0) === 1 || Number(user.privileges ?? 0) === 2;

    if (
        (!ignoresClassRestriction &&
            idItem !== DRAGON_SLAYER_SWORD_ITEM_ID &&
            Array.isArray(obj.clasesNoPermitidas) &&
            obj.clasesNoPermitidas.includes(user.idClase)) ||
        (getRequiredFactionForItem(idItem) !== "none" && user.faction !== getRequiredFactionForItem(idItem)) ||
        isArmorBlockedByRace(obj, user.idRaza)
    ) {
        return 0;
    }

    return 1;
}

// Los anillos de verdad son objType 41 (vars.objType.anillos = 18 son las herramientas).
const RING_OBJ_TYPE = 41;

function dataObj(idItem: number, rarity = 0) {
    try {
        // Con rareza, el detalle muestra los stats ya sumados (itemRarity.ts).
        const effectiveRarity = itemRarity.getItemRarity(idItem, rarity);
        const obj = (effectiveRarity > 0 ? itemRarity.getEffectiveItemData(idItem, effectiveRarity) : null) ?? getObject(idItem);

        if (Number(obj.disfraz ?? 0) > 0) {
            return "Disfraz de cuerpo completo. Ponelo en Transfigurar para cambiar tu aspecto.";
        }

        if (Number(obj.cosmetico ?? 0) === 1) {
            return "Objeto de apariencia. Ponelo en Transfigurar para cambiar tu aspecto.";
        }

        let data = "";
        const itemTier = Number(obj.tier ?? 0);

        switch (obj.objType) {
            case vars.objType.armas:
                data = `Daño: ${obj.minHit}/${obj.maxHit}`;

                if (obj.apu) {
                    data += " | Apuñala";
                }

                if (obj.magicDamageBonus) {
                    data += ` | Ataque mágico: +${obj.magicDamageBonus}`;
                }

                if (obj.magicDamagePercent) {
                    data += ` | Bonus daño mágico: ${obj.magicDamagePercent}%`;
                }
                break;

            case vars.objType.anillos:
            case RING_OBJ_TYPE: {
                const parts: string[] = [];

                if (obj.minDefMag && obj.maxDefMag) {
                    parts.push(`Defensa Mágica: ${obj.minDefMag}/${obj.maxDefMag}`);
                }

                if (obj.resistenciaMagica) {
                    parts.push(`Resistencia mágica: ${obj.resistenciaMagica}%`);
                }

                if (obj.magicDamageBonus) {
                    parts.push(`Ataque mágico: +${obj.magicDamageBonus}`);
                }

                if (obj.magicDamagePercent) {
                    parts.push(`Bonus daño mágico: ${obj.magicDamagePercent}%`);
                }

                data = parts.join(" | ");
                break;
            }

            case vars.objType.armaduras:
            case vars.objType.escudos:
            case vars.objType.cascos:
                data = `Defensa: ${obj.minDef}/${obj.maxDef}`;

                if (obj.minDefMag && obj.maxDefMag) {
                    data += ` | Defensa Mágica: ${obj.minDefMag}/${obj.maxDefMag}`;
                }

                if (obj.resistenciaMagica) {
                    data += ` | Resistencia mágica: ${obj.resistenciaMagica}%`;
                }

                if (obj.magicDamageBonus) {
                    data += ` | Ataque mágico: +${obj.magicDamageBonus}`;
                }

                if (obj.magicDamagePercent) {
                    data += ` | Bonus daño mágico: ${obj.magicDamagePercent}%`;
                }
                break;

            case vars.objType.flechas:
                data = `Daño: ${obj.minHit}/${obj.maxHit}`;
                break;

            case vars.objType.pergaminos: {
                const spell = getSpell(obj.spellIndex ?? 0);
                const requiredLevel = Number(spell.minNivel ?? 0);

                if (spell.minHp && spell.maxHp) {
                    if (spell.subeHp === 1) {
                        data = `Curación: ${spell.minHp}/${spell.maxHp} | `;
                    } else if (spell.subeHp === 2) {
                        data = `Daño: ${spell.minHp}/${spell.maxHp} | `;
                    }
                }

                data += `Maná requerida: ${spell.manaRequired}`;

                if (requiredLevel > 0) {
                    data += ` | Nivel requerido: ${requiredLevel}`;
                }
                break;
            }
        }

        const rewardBonusParts: string[] = [];
        const bonusExpNpcPct = Number(obj.bonusExpNpcPct ?? 0);
        const bonusGoldNpcPct = Number(obj.bonusGoldNpcPct ?? 0);
        const bonusDropNpcPct = Number(obj.bonusDropNpcPct ?? 0);

        if (bonusExpNpcPct > 0) {
            rewardBonusParts.push(`+${bonusExpNpcPct}% de experiencia extra`);
        }
        if (bonusGoldNpcPct > 0) {
            rewardBonusParts.push(`+${bonusGoldNpcPct}% de oro extra`);
        }
        if (bonusDropNpcPct > 0) {
            rewardBonusParts.push(`+${bonusDropNpcPct}% de chance de drop`);
        }

        if (rewardBonusParts.length > 0) {
            data = data
                ? `${data} | ${rewardBonusParts.join(" | ")}`
                : rewardBonusParts.join(" | ");
        }

        if (itemTier > 0) {
            data += data ? ` | Tier: ${itemTier}` : `Tier: ${itemTier}`;
        }

        const extras: string[] = [];
        const tierSet = require("./tierSets").getTierSetForItem(idItem);
        if (tierSet) {
            extras.push(`Set: ${tierSet.name}`);
        }
        if (effectiveRarity > 0) {
            extras.push(`Rareza: ${itemRarity.getRarityName(effectiveRarity)} (+${effectiveRarity})`);
        }
        if (itemRarity.isRarityNoDrop(idItem, effectiveRarity)) {
            extras.push("No se cae");
        }
        if (extras.length > 0) {
            data = data ? `${data} | ${extras.join(" | ")}` : extras.join(" | ");
        }

        return data;
    } catch (err) {
        funct.dumpError(err);
        return "";
    }
}

function writeConsolePayload(
    msg: string,
    color: string | null,
    bold: number | boolean,
    italica: number | boolean,
    channel: ConsoleChannel = "console",
    senderName?: string,
) {
    pkg.setPackageID(pkg.clientPacketID.console);
    pkg.writeString(msg);

    if (color) {
        pkg.writeByte(1);
        pkg.writeString(color);
    } else {
        pkg.writeByte(0);
    }

    pkg.writeByte(bold);
    pkg.writeByte(italica);
    pkg.writeByte(1);
    pkg.writeString(channel);

    if (senderName) {
        pkg.writeByte(1);
        pkg.writeString(senderName);
    } else {
        pkg.writeByte(0);
    }
}

function writeGlobalNoticePayload(msg: string, durationMs: number) {
    pkg.setPackageID(pkg.clientPacketID.globalNotice);
    pkg.writeString(msg);
    pkg.writeInt(durationMs);
}

function writeInmoPayload(idUser: EntityId, movementRestriction: number | boolean) {
    const user = getCharacter(idUser);

    if (!user) {
        return false;
    }

    pkg.writeByte(movementRestriction);
    pkg.writeByte(user.pos.x);
    pkg.writeByte(user.pos.y);
    pkg.writeInt(getMovementRestrictionRemainingMs(user, vars.timing.statusDurations.crowdControlUserMs));
    return true;
}

// Apariencia que ven los clientes: el equipo real con la transfiguración
// aplicada encima (transmog.ts). Todos los paquetes que dibujan al personaje
// pasan por acá.
function getVisibleAppearance(character: ProtocolCharacter) {
    return require("./transmog").getVisibleAppearance(character) as {
        head: number;
        body: number;
        helmet: number;
        weapon: number;
        shield: number;
    };
}

function hasActiveTransmog(idUser: EntityId): boolean {
    const user = getCharacter(idUser);
    const transmog = require("./transmog");
    return Boolean(user && transmog.hasTransmog(user) && !transmog.getTransmogSuppressedReason(user));
}

function writeCharacterPayload(character: ProtocolCharacter, viewerId?: EntityId, includeExtendedVitals = true) {
    const huntersAnonymous = shouldAnonymizeHuntersCharacter(viewerId, character);
    const appearance = getVisibleAppearance(character);

    pkg.writeDouble(character.id);
    pkg.writeString(huntersAnonymous ? "Jugador" : character.nameCharacter);
    pkg.writeByte(character.idClase);
    pkg.writeShort(character.map);
    pkg.writeByte(character.pos.x);
    pkg.writeByte(character.pos.y);
    pkg.writeShort(appearance.head);
    pkg.writeShort(appearance.helmet);
    pkg.writeShort(appearance.weapon);
    pkg.writeShort(appearance.shield);
    pkg.writeShort(appearance.body);
    pkg.writeByte(character.privileges);
    pkg.writeByte(character.heading);
    pkg.writeString(huntersAnonymous ? "#D8C7A1" : character.color);
    pkg.writeString(huntersAnonymous ? "" : require("./story").clanConTitulo(character));
    pkg.writeByte(character.dead ? 1 : 0);
    pkg.writeByte(character.invisibleSpell ? 1 : 0);
    pkg.writeByte(character.hiddenSkill ? 1 : 0);
    pkg.writeByte(!huntersAnonymous && arePartyMembersForViewer(viewerId, character) ? 1 : 0);
    pkg.writeByte(getMovementRestrictionState(character));
    pkg.writeInt(getMovementRestrictionRemainingMs(character, vars.timing.statusDurations.crowdControlUserMs));
    pkg.writeShort(character.hp);
    pkg.writeShort(character.maxHp);

    if (includeExtendedVitals) {
        pkg.writeShort(character.mana);
        pkg.writeShort(character.maxMana);
        pkg.writeByte(character.adminSummonedBot ? 1 : 0);
    }

    pkg.writeByte(!huntersAnonymous && areClanMembersForViewer(viewerId, character) ? 1 : 0);
    // Invisible en pelea PvP: ms que le quedan parpadeando para los demás (0 = invisible del todo).
    pkg.writeInt(getPvpRevealRemainingMs(character));
}

function getPvpRevealRemainingMs(character: ProtocolCharacter): number {
    if (!character.invisibleSpell && !character.hiddenSkill) {
        return 0;
    }

    return Math.max(0, Math.floor(Number(character.pvpCombatUntil ?? 0) - Date.now()));
}

function getNpcQuestStatusForViewer(npc: ProtocolNpc, viewerId?: EntityId): number {
    if (typeof viewerId === "undefined") {
        return 0;
    }

    try {
        const quests = require("./quests") as typeof import("./quests");
        return quests.getNpcQuestStatusForUser(String(viewerId), npc);
    } catch {
        return 0;
    }
}

function writeNpcPayload(npc: ProtocolNpc, viewerId?: EntityId) {
    pkg.writeDouble(npc.id);
    pkg.writeString(npc.nameCharacter);
    pkg.writeByte(npc.idClase);
    pkg.writeShort(npc.map);
    pkg.writeByte(npc.pos.x);
    pkg.writeByte(npc.pos.y);
    pkg.writeShort(npc.idHead);
    pkg.writeShort(npc.idHelmet);
    pkg.writeShort(npc.idWeapon);
    pkg.writeShort(npc.idShield);
    pkg.writeShort(npc.idBody);
    pkg.writeByte(npc.heading);
    pkg.writeString(npc.color);
    pkg.writeString(npc.clan);
    pkg.writeByte(getMovementRestrictionState(npc));
    pkg.writeInt(getMovementRestrictionRemainingMs(npc, vars.timing.statusDurations.crowdControlNpcMs));
    pkg.writeInt(npc.hp);
    pkg.writeInt(npc.maxHp);
    pkg.writeByte(getNpcQuestStatusForViewer(npc, viewerId));
    // Hostil (ataca solo): el cliente lo usa para el color del contorno al pasar el mouse.
    pkg.writeByte(Number((npc as { hostile?: number }).hostile ?? 0) === 1 || Number(npc.movement ?? 0) === 3 ? 1 : 0);
    // Texto que el cliente muestra debajo del cuerpo (la clase de un entrenador: "Mago"); vacío en el resto.
    pkg.writeString(String(npc.etiqueta ?? ""));
}

// El objeto que ve el cliente: en una mazmorra con piel, el dibujo de esa mazmorra (dungeons.ts, skinObject). Se
// carga acá y no arriba porque dungeons.ts usa este módulo.
function shownObject(idItem: number, idMap: number, pos: Position): number {
    return (require("./dungeons") as typeof import("./dungeons")).skinObject(Number(idMap), pos, Number(idItem));
}

function writeAreaItemSnapshot(item: AreaItemSnapshot) {
    pkg.writeInt(shownObject(item.idItem, item.map, item.pos));
    pkg.writeShort(item.map);
    pkg.writeByte(item.pos.x);
    pkg.writeByte(item.pos.y);
}

function writeAreaMetaSnapshot(snapshot: AreaMetaSnapshot) {
    pkg.writeShort(snapshot.map);
    pkg.writeString(snapshot.name);
    pkg.writeShort(snapshot.blockedTiles.length);

    for (const tile of snapshot.blockedTiles) {
        pkg.writeByte(tile.pos.x);
        pkg.writeByte(tile.pos.y);
        pkg.writeByte(tile.blocked);
    }
}

function writeSelfMapMetaDeltaPayload(payload: SelfMapMetaDeltaPayload) {
    let flags = 0;

    if (typeof payload.map === "number") {
        flags |= 1;
    }

    if (typeof payload.name === "string") {
        flags |= 1 << 1;
    }

    if (typeof payload.navegando !== "undefined") {
        flags |= 1 << 2;
    }

    pkg.writeByte(flags);

    if (flags & 1) {
        pkg.writeShort(payload.map ?? 0);
    }

    if (flags & (1 << 1)) {
        pkg.writeString(payload.name ?? "");
    }

    if (flags & (1 << 2)) {
        pkg.writeByte(payload.navegando ?? 0);
    }
}

/**
 * Los paquetes de cambio de equipo llevan el gráfico real porque el cliente
 * deduce de ahí la marca "E" del inventario. Si el personaje tiene una
 * transfiguración activa, detrás va la apariencia visible completa.
 */
function followWithVisibleAppearance(idUser: EntityId, client: RuntimeClient) {
    if (hasActiveTransmog(idUser)) {
        handleServer.changeBody(idUser, client);
    }
}

const handleServer: HandleProtocolApi = {
    changeHeading(idUser, heading, client) {
        pkg.setPackageID(pkg.clientPacketID.changeHeading);
        pkg.writeDouble(idUser);
        pkg.writeByte(heading);
        socket.send(client);
    },

    console(msg, color, bold, italica, client, channel = "console", senderName) {
        writeConsolePayload(msg, color, bold, italica, channel, senderName);
        socket.send(client);

        // Un GM lo está mirando desde /online (gmOnline.ts): la línea va también a su panel.
        if (isFeedWatched(client?.id)) {
            recordFeedLine(client.id, senderName ? `${senderName}: ${msg}` : msg, color);
        }
    },

    consoleToAll(msg, color, bold, italica) {
        writeConsolePayload(msg, color, bold, italica);
        socket.sendAll(pkg.dataSend());
    },

    globalNotice(msg, durationMs, client) {
        writeGlobalNoticePayload(msg, durationMs);
        socket.send(client);
    },

    globalNoticeToAll(msg, durationMs) {
        writeGlobalNoticePayload(msg, durationMs);
        socket.sendAll(pkg.dataSend());
    },

    changeHelmet(idUser, idHelmet, idPos, client) {
        pkg.setPackageID(pkg.clientPacketID.changeHelmet);
        pkg.writeDouble(idUser);
        pkg.writeShort(idHelmet);
        pkg.writeByte(idPos);
        socket.send(client);
        followWithVisibleAppearance(idUser, client);
    },

    changeRopa(idUser, idBody, idPos, client) {
        pkg.setPackageID(pkg.clientPacketID.changeRopa);
        pkg.writeDouble(idUser);
        pkg.writeShort(idBody);
        pkg.writeByte(idPos);
        socket.send(client);
        followWithVisibleAppearance(idUser, client);
    },

    changeWeapon(idUser, idWeapon, idPos, client) {
        pkg.setPackageID(pkg.clientPacketID.changeWeapon);
        pkg.writeDouble(idUser);
        pkg.writeShort(idWeapon);
        pkg.writeByte(idPos);
        socket.send(client);
        followWithVisibleAppearance(idUser, client);
    },

    changeArrow(idUser, idPos, client) {
        pkg.setPackageID(pkg.clientPacketID.changeArrow);
        pkg.writeDouble(idUser);
        pkg.writeByte(idPos);
        socket.send(client);
    },

    changeShield(idUser, idShield, idPos, client) {
        pkg.setPackageID(pkg.clientPacketID.changeShield);
        pkg.writeDouble(idUser);
        pkg.writeShort(idShield);
        pkg.writeByte(idPos);
        socket.send(client);
        followWithVisibleAppearance(idUser, client);
    },

    inmo(idUser, movementRestriction, client) {
        pkg.setPackageID(pkg.clientPacketID.tInmo);
        if (!writeInmoPayload(idUser, movementRestriction)) {
            return;
        }
        socket.send(client);
    },

    legacyInmo(idUser, movementRestriction, client) {
        pkg.setPackageID(pkg.clientPacketID.inmo);
        if (!writeInmoPayload(idUser, movementRestriction)) {
            return;
        }
        socket.send(client);
    },

    actPositionServer(idMap, pos, heading, lastProcessedMoveId, stateVersion, client) {
        pkg.setPackageID(pkg.clientPacketID.actPositionServer);
        pkg.writeShort(idMap);
        pkg.writeByte(pos.x);
        pkg.writeByte(pos.y);
        pkg.writeByte(heading);
        pkg.writeInt(lastProcessedMoveId);
        pkg.writeInt(stateVersion);
        socket.send(client);
    },

    // Mundo continuo: las posiciones de otras entidades viajan con su mapa,
    // porque el que mira puede estar en un mapa vecino. El mapa va al final
    // para que un cliente viejo siga leyendo bien x/y.
    moveEntity(idUser, map, pos, heading, client) {
        pkg.setPackageID(pkg.clientPacketID.moveEntity);
        pkg.writeDouble(idUser);
        pkg.writeByte(pos.x);
        pkg.writeByte(pos.y);
        pkg.writeByte(heading);
        pkg.writeShort(map);
        socket.send(client);
    },

    actPosition(idUser, map, pos, client) {
        pkg.setPackageID(pkg.clientPacketID.actPosition);
        pkg.writeDouble(idUser);
        pkg.writeByte(pos.x);
        pkg.writeByte(pos.y);
        pkg.writeShort(map);
        socket.send(client);
    },

    deleteCharacter(idUser, client) {
        pkg.setPackageID(pkg.clientPacketID.deleteCharacter);
        pkg.writeDouble(idUser);
        socket.send(client);
    },

    dialog(idUser, msg, name, color, consoleFlag, client) {
        pkg.setPackageID(pkg.clientPacketID.dialog);
        pkg.writeDouble(idUser);
        pkg.writeString(msg);

        if (name) {
            pkg.writeByte(1);
            pkg.writeString(name);
        } else {
            pkg.writeByte(0);
        }

        pkg.writeString(color);
        pkg.writeByte(consoleFlag);
        socket.send(client);

        if (isFeedWatched(client?.id) && String(msg ?? "").trim()) {
            recordFeedLine(client.id, name ? `${name}: ${msg}` : msg, color, { id: idUser, text: String(msg) });
        }
    },

    pong(
        client,
        payload: {
            token?: number;
        } = {},
    ) {
        pkg.setPackageID(pkg.clientPacketID.pong);
        pkg.writeInt(payload.token ?? 0);
        socket.send(client);
    },

    animFX(idUser, fxGrh, client) {
        pkg.setPackageID(pkg.clientPacketID.animFX);
        pkg.writeDouble(idUser);
        pkg.writeShort(fxGrh);
        socket.send(client);
    },

    characterSwing(idUser, flags, client) {
        pkg.setPackageID(pkg.clientPacketID.characterSwing);
        pkg.writeDouble(idUser);
        pkg.writeByte(flags);
        socket.send(client);
    },

    createProjectile(startPos, endPos, grhIndex, client) {
        pkg.setPackageID(pkg.clientPacketID.createProjectile);
        pkg.writeByte(startPos.x);
        pkg.writeByte(startPos.y);
        pkg.writeByte(endPos.x);
        pkg.writeByte(endPos.y);
        pkg.writeShort(grhIndex);
        pkg.writeShort(startPos.map);
        pkg.writeShort(endPos.map);
        socket.send(client);
    },

    spellProjectile(startPos, endPos, spellId, client) {
        pkg.setPackageID(pkg.clientPacketID.spellProjectile);
        pkg.writeByte(startPos.x);
        pkg.writeByte(startPos.y);
        pkg.writeByte(endPos.x);
        pkg.writeByte(endPos.y);
        pkg.writeShort(spellId);
        pkg.writeShort(startPos.map);
        pkg.writeShort(endPos.map);
        socket.send(client);
    },

    spellVisual(payload, client) {
        let flags = 0;
        const hasProjectile = payload.startPos && payload.endPos && Number(payload.spellId ?? 0) > 0;
        const hasFx = Number(payload.fxGrh ?? 0) > 0;
        const hasSound = Number(payload.soundId ?? 0) > 0;
        const hasWords = String(payload.msg ?? "").trim().length > 0 && typeof payload.casterId !== "undefined";

        if (hasProjectile) {
            flags |= 1;
        }

        if (hasFx) {
            flags |= 1 << 1;
        }

        if (hasSound) {
            flags |= 1 << 2;
        }

        if (hasWords) {
            flags |= 1 << 3;
        }

        if (!flags) {
            return;
        }

        pkg.setPackageID(pkg.clientPacketID.spellVisual);
        pkg.writeByte(flags);

        if (hasProjectile) {
            pkg.writeByte(payload.startPos!.x);
            pkg.writeByte(payload.startPos!.y);
            pkg.writeByte(payload.endPos!.x);
            pkg.writeByte(payload.endPos!.y);
            pkg.writeShort(payload.spellId!);
        }

        if (hasFx || hasSound) {
            pkg.writeDouble(payload.targetId ?? 0);
        }

        if (hasFx) {
            pkg.writeShort(payload.fxGrh ?? 0);
        }

        if (hasSound) {
            pkg.writeShort(payload.soundId ?? 0);
        }

        if (hasWords) {
            pkg.writeDouble(payload.casterId ?? 0);
            pkg.writeString(payload.msg ?? "");
        }

        // Mapas del proyectil al final, para no desarmar el formato de un cliente viejo.
        if (hasProjectile) {
            pkg.writeShort(payload.startPos!.map);
            pkg.writeShort(payload.endPos!.map);
        }

        socket.send(client);
    },

    playSound(_idUser, idSound, client) {
        pkg.setPackageID(pkg.clientPacketID.playSound);
        pkg.writeDouble(_idUser);
        pkg.writeShort(idSound);
        socket.send(client);
    },

    updateMana(mana, client) {
        pkg.setPackageID(pkg.clientPacketID.tUpdateMana);
        pkg.writeShort(mana);
        socket.send(client);
    },

    legacyUpdateMana(mana, client) {
        pkg.setPackageID(pkg.clientPacketID.updateMana);
        pkg.writeShort(mana);
        socket.send(client);
    },

    updateAgilidad(agilidad, buffSecondsRemaining, client) {
        pkg.setPackageID(pkg.clientPacketID.updateAgilidad);
        pkg.writeByte(agilidad);
        pkg.writeShort(buffSecondsRemaining);
        socket.send(client);
    },

    updateFuerza(fuerza, buffSecondsRemaining, client) {
        pkg.setPackageID(pkg.clientPacketID.updateFuerza);
        pkg.writeByte(fuerza);
        pkg.writeShort(buffSecondsRemaining);
        socket.send(client);
    },

    updateHP(hp, client) {
        pkg.setPackageID(pkg.clientPacketID.tUpdateHP);
        pkg.writeShort(hp);
        socket.send(client);
    },

    legacyUpdateHP(hp, client) {
        pkg.setPackageID(pkg.clientPacketID.updateHP);
        pkg.writeShort(hp);
        socket.send(client);
    },

    updateMaxHP(_idUser, hp, maxHP, client) {
        pkg.setPackageID(pkg.clientPacketID.updateMaxHP);
        pkg.writeShort(hp);
        pkg.writeShort(hp);
        pkg.writeShort(maxHP);
        socket.send(client);
    },

    telepMe(idUser, idMap, pos, heading, stateVersion, lastProcessedMoveId, movementLockMs, client) {
        pkg.setPackageID(pkg.clientPacketID.telepMe);
        pkg.writeDouble(idUser);
        pkg.writeShort(idMap);
        pkg.writeByte(pos.x);
        pkg.writeByte(pos.y);
        pkg.writeByte(heading);
        pkg.writeInt(lastProcessedMoveId);
        pkg.writeInt(stateVersion);
        pkg.writeInt(movementLockMs);
        socket.send(client);
    },

    sendMyCharacter(character) {
        const agilityBuffSecondsRemaining = getBuffSecondsRemaining(character.cooldownAgilidad);
        const strengthBuffSecondsRemaining = getBuffSecondsRemaining(character.cooldownFuerza);
        const invisibilitySpellRemainingMs = character.invisibleSpell
            ? getInvisibilitySpellRemainingMs(character.cooldownInvisibleSpell)
            : 0;
        const huntersAnonymous = shouldAnonymizeHuntersCharacter(character.id, character);
        const appearance = getVisibleAppearance(character);

        pkg.setPackageID(pkg.clientPacketID.getMyCharacter);
        pkg.writeDouble(character.id);
        pkg.writeString(huntersAnonymous ? "Jugador" : character.nameCharacter);
        pkg.writeByte(character.idClase);
        pkg.writeShort(character.map);
        pkg.writeByte(character.pos.x);
        pkg.writeByte(character.pos.y);
        pkg.writeShort(appearance.head);
        pkg.writeShort(appearance.helmet);
        pkg.writeShort(appearance.weapon);
        pkg.writeShort(appearance.shield);
        pkg.writeShort(appearance.body);
        pkg.writeShort(character.hp);
        pkg.writeShort(character.hp);
        pkg.writeShort(character.maxHp);
        pkg.writeShort(character.mana);
        pkg.writeShort(character.mana);
        pkg.writeShort(character.maxMana);
        pkg.writeByte(character.privileges);
        pkg.writeDouble(character.exp);
        pkg.writeDouble(character.expNextLevel);
        pkg.writeByte(character.level);
        pkg.writeInt(balance.clampGold(character.gold));
        pkg.writeByte(character.heading);
        pkg.writeByte(getMovementRestrictionState(character));
        pkg.writeByte(getMovementRestrictionState(character));
        pkg.writeInt(getMovementRestrictionRemainingMs(character, vars.timing.statusDurations.crowdControlUserMs));
        pkg.writeByte(character.zonaSegura);
        pkg.writeByte(character.seguroActivado);
        pkg.writeByte(character.seguroClanActivado);
        pkg.writeString(huntersAnonymous ? "#D8C7A1" : character.color);
        pkg.writeString(huntersAnonymous ? "" : require("./story").clanConTitulo(character));
        pkg.writeByte(character.dead ? 1 : 0);
        pkg.writeByte(character.deadWorldActive ? 1 : 0);
        pkg.writeByte(character.invisibleAdmin ? 1 : 0);
        pkg.writeByte(character.invisibleSpell ? 1 : 0);
        pkg.writeByte(character.hiddenSkill ? 1 : 0);
        pkg.writeByte(character.navegando);
        pkg.writeByte(character.attrAgilidad);
        pkg.writeByte(character.attrFuerza);
        pkg.writeByte(character.attrInteligencia);
        pkg.writeByte(character.attrConstitucion);
        pkg.writeShort(character.minHit);
        pkg.writeShort(character.maxHit);
        pkg.writeShort(agilityBuffSecondsRemaining);
        pkg.writeShort(strengthBuffSecondsRemaining);
        pkg.writeInt(character.stateVersion);
        pkg.writeByte(Object.keys(character.inv).length);

        for (const idPos in character.inv) {
            const item = character.inv[idPos];
            const idItem = item.idItem;
            const obj = getObject(idItem);

            if (!obj) {
                continue;
            }

            pkg.writeByte(idPos);
            pkg.writeInt(idItem);
            pkg.writeString(obj.name);
            pkg.writeByte(item.equipped);
            pkg.writeShort(obj.grhIndex);
            pkg.writeShort(item.cant);
            pkg.writeInt(obj.valor);
            pkg.writeByte(obj.objType);
            pkg.writeByte(itemValidUser(character.id, idItem));
            const rarity = itemRarity.getItemRarity(idItem, item.rarity);
            pkg.writeString(dataObj(idItem, rarity));
            pkg.writeByte(rarity);
        }

        if (character.maxMana > 0) {
            pkg.writeByte(Object.keys(character.spells).length);

            for (const idPos in character.spells) {
                const spell = character.spells[idPos];
                const idSpell = spell.idSpell;
                const datSpell = getSpell(idSpell);

                if (!datSpell) {
                    continue;
                }

                pkg.writeByte(idPos);
                pkg.writeShort(idSpell);
                pkg.writeString(datSpell.name);
                pkg.writeShort(datSpell.manaRequired);
            }
        }

        pkg.writeInt(invisibilitySpellRemainingMs);
        const maxSta = Number(
            character.maxSta ??
                Math.max(20, 20 + Number(character.attrConstitucion ?? 18)),
        );
        const maxHambre = Number(character.maxHambre ?? 100);
        const maxSed = Number(character.maxSed ?? 100);
        pkg.writeShort(Number(character.sta ?? maxSta));
        pkg.writeShort(maxSta);
        pkg.writeShort(Number(character.hambre ?? maxHambre));
        pkg.writeShort(maxHambre);
        pkg.writeShort(Number(character.sed ?? maxSed));
        pkg.writeShort(maxSed);
        pkg.writeInt(Math.max(0, Math.floor(Number(character.puntosCanje ?? 0))));
        pkg.writeInt(Math.max(0, Math.floor(Number(character.puntosDonacion ?? 0))));
    },

    sendNpc(npc) {
        if (!npc) {
            return;
        }

        pkg.setPackageID(pkg.clientPacketID.getNpc);
        writeNpcPayload(npc);
        pkg.writeByte(0);
    },

    sendLegacyNpc(npc) {
        if (!npc) {
            return;
        }

        pkg.setPackageID(pkg.clientPacketID.getNpc);
        writeNpcPayload(npc);
        pkg.writeByte(1);
    },

    sendCharacter(character, viewerId) {
        if (!character) {
            return;
        }

        pkg.setPackageID(pkg.clientPacketID.getCharacter);
        writeCharacterPayload(character, viewerId);
        pkg.writeByte(0);
    },

    sendLegacyCharacter(character, viewerId) {
        if (!character) {
            return;
        }

        pkg.setPackageID(pkg.clientPacketID.getCharacter);
        writeCharacterPayload(character, viewerId, false);
        pkg.writeByte(1);
    },

    areaCharactersSnapshot(characters, viewerId, client) {
        pkg.setPackageID(pkg.clientPacketID.areaCharactersSnapshot);
        pkg.writeShort(characters.length);

        for (const character of characters) {
            writeCharacterPayload(character, viewerId);
            pkg.writeByte(0);
        }

        socket.send(client);
    },

    areaNpcsSnapshot(npcs, client) {
        pkg.setPackageID(pkg.clientPacketID.areaNpcsSnapshot);
        pkg.writeShort(npcs.length);

        for (const npc of npcs) {
            writeNpcPayload(npc, client.id);
            pkg.writeByte(0);
        }

        socket.send(client);
    },

    areaItemsSnapshot(items, client) {
        pkg.setPackageID(pkg.clientPacketID.areaItemsSnapshot);
        pkg.writeShort(items.length);

        for (const item of items) {
            writeAreaItemSnapshot(item);
        }

        socket.send(client);
    },

    areaMetaSnapshot(snapshot, client) {
        pkg.setPackageID(pkg.clientPacketID.areaMetaSnapshot);
        writeAreaMetaSnapshot(snapshot);
        socket.send(client);
    },

    questState(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.questState);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    questProgressNotice(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.questProgressNotice);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    mountState(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.mountState);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    transmogState(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.transmogState);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    shopState(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.shopState);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    // Criaturas que tienen de objetivo al jugador (aggroState.ts).
    aggroState(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.aggroState);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    // Desangrado de la apuñalada: ms que le quedan (0 = terminó). El cliente muestra el cartel con la cuenta.
    bleedState(remainingMs, client) {
        pkg.setPackageID(pkg.clientPacketID.bleedState);
        pkg.writeString(JSON.stringify({ remainingMs: Math.max(0, Math.round(remainingMs)) }));
        socket.send(client);
    },

    // Veneno, ceguera, estupidez y frío del propio personaje, para los íconos de estado del HUD.
    afflictionState(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.afflictionState);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    // El objetivo del marco del HUD (lo último que clickeó el jugador); null lo borra.
    targetState(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.targetState);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    // Efectos del chamán (elementalEffects.ts) de un personaje: escudos, evasión, silencios, lentitud y quemadura.
    elementalState(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.elementalState);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    // Hechizo de área (spellArea.ts): un gráfico sobre cada objetivo alcanzado, ninguno en baldosas vacías, y un solo sonido.
    areaSpellFx(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.areaSpellFx);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    // Mazmorras (dungeons.ts): panel de la piedra, invocación pendiente y si está adentro.
    dungeonState(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.dungeonState);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    // Modo Historia (story.ts): el objetivo, los diálogos, las cinemáticas y las marcas.
    storyState(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.storyState);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    // A cuántos mapas o pasos queda cada misión, y para dónde (missionGuide.ts).
    missionGuide(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.missionGuide);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    // La Carrera y el salto de las mazmorras (dungeonMotion.ts): el cliente anima el movimiento entero.
    dungeonMotion(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.dungeonMotion);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    // El Ciempiés de la Madriguera del Ciempiés (dungeonBoss.ts): la cabeza, el ángulo y la velocidad; el cliente arma el cuerpo.
    dungeonBoss(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.dungeonBoss);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    castleState(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.castleState);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    factionWarState(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.factionWarState);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    arenaState(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.arenaState);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    // Panel /online de los GM (gmOnline.ts). Va troceado como el de estadísticas, pero siempre con índice y total.
    gmOnline(payload, client) {
        const chunks = splitSnapshotIntoChunks(JSON.stringify(payload));

        chunks.forEach((chunk, index) => {
            pkg.setPackageID(pkg.clientPacketID.gmOnline);
            pkg.writeShort(index);
            pkg.writeShort(chunks.length);
            pkg.writeString(chunk);
            socket.send(client);
        });
    },

    rankedState(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.rankedState);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },
    huntersGameState(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.huntersGameState);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    bossEventState(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.bossEventState);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    levelUpNotice(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.levelUpNotice);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    selfFlagsDelta(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.selfFlagsDelta);
        pkg.writeByte(payload.zonaSegura);
        pkg.writeByte(payload.seguroActivado);
        pkg.writeByte(payload.seguroClanActivado);
        socket.send(client);
    },

    selfVitalsDelta(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.selfVitalsDelta);
        pkg.writeShort(payload.hp);
        pkg.writeShort(payload.maxHp);
        pkg.writeShort(payload.mana);
        pkg.writeShort(payload.maxMana);
        pkg.writeShort(payload.sta ?? 0);
        pkg.writeShort(payload.maxSta ?? 0);
        pkg.writeShort(payload.hambre ?? 0);
        pkg.writeShort(payload.maxHambre ?? 100);
        pkg.writeShort(payload.sed ?? 0);
        pkg.writeShort(payload.maxSed ?? 100);
        socket.send(client);
    },

    entityVitalsDelta(id, hp, maxHp, mana, maxMana, client) {
        pkg.setPackageID(pkg.clientPacketID.entityVitalsDelta);
        pkg.writeDouble(id);
        pkg.writeInt(hp);
        pkg.writeInt(maxHp);
        pkg.writeShort(mana);
        pkg.writeShort(maxMana);
        socket.send(client);
    },

    selfMapMetaDelta(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.selfMapMetaDelta);
        writeSelfMapMetaDeltaPayload(payload);
        socket.send(client);
    },

    actMyLevel(idUser, client) {
        const user = getCharacter(idUser);

        if (!user) {
            return;
        }

        pkg.setPackageID(pkg.clientPacketID.actMyLevel);
        pkg.writeDouble(user.exp);
        pkg.writeDouble(user.expNextLevel);
        pkg.writeByte(user.level);
        pkg.writeShort(user.hp);
        pkg.writeShort(user.hp);
        pkg.writeShort(user.maxHp);
        pkg.writeShort(user.mana);
        pkg.writeShort(user.mana);
        pkg.writeShort(user.maxMana);
        socket.send(client);
    },

    actExp(exp, client) {
        pkg.setPackageID(pkg.clientPacketID.actExp);
        pkg.writeDouble(exp);
        socket.send(client);
    },

    actGold(gold, client) {
        pkg.setPackageID(pkg.clientPacketID.actGold);
        pkg.writeInt(balance.clampGold(gold));
        socket.send(client);
    },

    actOnline(usersOnline) {
        pkg.setPackageID(pkg.clientPacketID.actOnline);
        pkg.writeShort(usersOnline);
        socket.sendAll(pkg.dataSend());
    },

    error(msg, client) {
        pkg.setPackageID(pkg.clientPacketID.error);
        pkg.writeString(msg);
        socket.send(client);
        socket.close(client);
    },

    putBodyAndHeadDead(idUser, client) {
        const user = getCharacter(idUser);

        if (!user) {
            return;
        }

        pkg.setPackageID(pkg.clientPacketID.putBodyAndHeadDead);
        pkg.writeDouble(idUser);
        pkg.writeShort(user.idHead);
        pkg.writeShort(user.idHelmet);
        pkg.writeShort(user.idWeapon);
        pkg.writeShort(user.idShield);
        pkg.writeShort(user.idBody);
        socket.send(client);
    },

    revivirUsuario(idUser, client) {
        const user = getCharacter(idUser);

        if (!user) {
            return;
        }

        const appearance = getVisibleAppearance(user);

        pkg.setPackageID(pkg.clientPacketID.revivirUsuario);
        pkg.writeDouble(idUser);
        pkg.writeShort(appearance.head);
        pkg.writeShort(appearance.body);
        socket.send(client);

        if (hasActiveTransmog(idUser)) {
            handleServer.changeBody(idUser, client);
        }
    },

    startCastBar(idUser, durationMs, client) {
        pkg.setPackageID(pkg.clientPacketID.startCastBar);
        pkg.writeDouble(idUser);
        pkg.writeInt(durationMs);
        socket.send(client);
    },

    stopCastBar(idUser, client) {
        pkg.setPackageID(pkg.clientPacketID.stopCastBar);
        pkg.writeDouble(idUser);
        socket.send(client);
    },

    quitarUserInvItem(idUser, idPos, cant, client) {
        pkg.setPackageID(pkg.clientPacketID.quitarUserInvItem);
        pkg.writeDouble(idUser);
        pkg.writeByte(idPos);
        pkg.writeShort(cant);
        socket.send(client);
    },

    renderItem(idItem, idMap, pos, client) {
        pkg.setPackageID(pkg.clientPacketID.renderItem);
        pkg.writeInt(shownObject(idItem, idMap, pos));
        pkg.writeShort(idMap);
        pkg.writeByte(pos.x);
        pkg.writeByte(pos.y);
        socket.send(client);
    },

    deleteItem(idMap, pos, client) {
        pkg.setPackageID(pkg.clientPacketID.deleteItem);
        pkg.writeShort(idMap);
        pkg.writeByte(pos.x);
        pkg.writeByte(pos.y);
        socket.send(client);
    },

    agregarUserInvItem(idUser, idPos, client) {
        pkg.setPackageID(pkg.clientPacketID.agregarUserInvItem);

        const user = getCharacter(idUser);
        if (!user) {
            return;
        }

        const item = user.inv[String(idPos)];

        if (!item) {
            return;
        }

        const idItem = item.idItem;
        const obj = getObject(idItem);

        pkg.writeByte(idPos);
        pkg.writeInt(idItem);
        pkg.writeString(obj.name);
        pkg.writeByte(item.equipped);
        pkg.writeShort(obj.grhIndex);
        pkg.writeShort(item.cant);
        pkg.writeInt(Math.floor(obj.valor / 3));
        pkg.writeByte(obj.objType);
        pkg.writeByte(itemValidUser(idUser, idItem));
        const rarity = itemRarity.getItemRarity(idItem, item.rarity);
        pkg.writeString(dataObj(idItem, rarity));
        pkg.writeByte(rarity);

        socket.send(client);
    },

    blockMap(idMap, pos, block, client) {
        pkg.setPackageID(pkg.clientPacketID.blockMap);
        pkg.writeShort(idMap);
        pkg.writeByte(pos.x);
        pkg.writeByte(pos.y);
        pkg.writeByte(block);
        socket.send(client);
    },

    openTrade(idUser, idNpc, client) {
        const user = getCharacter(idUser);
        const npc = getNpc(idNpc);

        if (!user || !npc) {
            return;
        }

        const isBankTrade = user.tradeMode === "bank" || npc.npcType === vars.npcType.banquero;
        const tradeObjects = (isBankTrade ? (user.tradeBankItems ?? user.bank ?? {}) : getNpcTradeObjects(npc)) as Record<
            string,
            {
                item?: number;
                idItem?: number;
                cant: number;
            }
        >;
        const serializedTradeItems = Object.entries(tradeObjects)
            .map(([indexObj, item]) => {
                const idItem = isBankTrade ? item.idItem : item.item;

                if (typeof idItem !== "number") {
                    return null;
                }

                return {
                    indexObj,
                    item,
                    idItem,
                };
            })
            .filter(
                (
                    entry,
                ): entry is {
                    indexObj: string;
                    item: { item?: number; idItem?: number; cant: number; rarity?: number; valor?: number };
                    idItem: number;
                } => entry !== null,
            );

        pkg.setPackageID(pkg.clientPacketID.openTrade);
        pkg.writeByte(isBankTrade ? 1 : 0);
        pkg.writeByte(serializedTradeItems.length);

        for (const { indexObj, item, idItem } of serializedTradeItems) {
            const objItem = getObject(idItem);

            pkg.writeByte(Number(indexObj));
            pkg.writeShort(objItem.grhIndex);
            pkg.writeString(objItem.name);
            pkg.writeShort(item.cant);
            pkg.writeInt(isBankTrade ? 0 : getMerchantItemPrice(item, objItem));
            pkg.writeByte(itemValidUser(idUser, idItem));
            // Lo que vende un NPC no tiene rareza; lo del banco conserva la suya.
            const rarity = isBankTrade ? itemRarity.getItemRarity(idItem, item.rarity) : 0;
            pkg.writeString(dataObj(idItem, rarity));
            pkg.writeByte(rarity);
        }

        pkg.writeByte(Object.keys(user.inv).length);

        for (const idPos in user.inv) {
            const itemUser = user.inv[idPos];
            const idItem = itemUser.idItem;
            const obj = getObject(idItem);

            pkg.writeShort(obj.grhIndex);
            pkg.writeString(obj.name);
            pkg.writeShort(itemUser.cant);
            pkg.writeInt(Math.floor(obj.valor / 3));
            pkg.writeByte(itemUser.equipped);
            pkg.writeByte(idPos);
            pkg.writeByte(itemValidUser(idUser, idItem));
            const rarity = itemRarity.getItemRarity(idItem, itemUser.rarity);
            pkg.writeString(dataObj(idItem, rarity));
            pkg.writeByte(rarity);
        }

        if (isBankTrade) {
            const bankTab = user.tradeBankTab === "account" ? 1 : user.tradeBankTab === "clan" ? 2 : 0;
            pkg.writeByte(bankTab);
            pkg.writeInt(Math.max(0, Math.floor(Number(user.tradeBankGold ?? 0))));
            pkg.writeByte(user.tradeHasClanVault ? 1 : 0);
            pkg.writeString(user.tradeClanName ?? "");
        }

        socket.send(client);
    },

    openCrafting(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.openCrafting);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    openMarket(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.openMarket);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    openRetos(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.openRetos);
        pkg.writeString(JSON.stringify(payload));
        socket.send(client);
    },

    aprenderSpell(idUser, idPosSpell) {
        const user = getCharacter(idUser);
        const client = getClientById(idUser);

        if (!user || !client) {
            return;
        }

        const spell = user.spells[String(idPosSpell)];

        if (!spell) {
            return;
        }

        const idSpell = spell.idSpell;
        const datSpell = getSpell(idSpell);

        pkg.setPackageID(pkg.clientPacketID.aprenderSpell);
        pkg.writeByte(idPosSpell);
        pkg.writeShort(idSpell);
        pkg.writeString(datSpell.name);
        pkg.writeShort(datSpell.manaRequired);
        socket.send(client);
    },

    closeForce(idUser) {
        const client = getClientById(idUser);

        if (!client) {
            return;
        }

        pkg.setPackageID(pkg.clientPacketID.closeForce);
        socket.send(client);
    },

    nameMap(idUser) {
        const user = getCharacter(idUser);

        if (!user) {
            return;
        }

        const client = getClientById(idUser);

        if (!client) {
            return;
        }

        pkg.setPackageID(pkg.clientPacketID.nameMap);
        pkg.writeString(vars.mapData[user.map].name);
        socket.send(client);
    },

    changeBody(idUser, client) {
        const user = getCharacter(idUser);

        if (!user) {
            return;
        }

        const appearance = getVisibleAppearance(user);

        pkg.setPackageID(pkg.clientPacketID.changeBody);
        pkg.writeDouble(idUser);
        pkg.writeShort(appearance.head);
        pkg.writeShort(appearance.body);
        pkg.writeShort(appearance.helmet);
        pkg.writeShort(appearance.weapon);
        pkg.writeShort(appearance.shield);
        socket.send(client);
    },

    // El cuerpo nuevo de una criatura (la Máscara de Hierro sin máscara, dungeonMaw.ts), con el mismo paquete.
    changeNpcBody(npc, client) {
        pkg.setPackageID(pkg.clientPacketID.changeBody);
        pkg.writeDouble(Number(npc.id));
        pkg.writeShort(Number(npc.idHead ?? 0));
        pkg.writeShort(Number(npc.idBody ?? 0));
        pkg.writeShort(0);
        pkg.writeShort(0);
        pkg.writeShort(0);
        socket.send(client);
    },

    navegando(idUser, client) {
        const user = getCharacter(idUser);

        if (!user) {
            return;
        }

        pkg.setPackageID(pkg.clientPacketID.navegando);
        pkg.writeByte(user.navegando);
        socket.send(client);
    },

    actColorName(idUser, color, client) {
        pkg.setPackageID(pkg.clientPacketID.actColorName);
        pkg.writeDouble(idUser);
        pkg.writeString(color);
        socket.send(client);
    },

    openBail(data, client) {
        pkg.setPackageID(pkg.clientPacketID.openBail);
        pkg.writeInt(data.kills);
        pkg.writeInt(data.citizensKilled);
        pkg.writeInt(data.fianza);
        pkg.writeInt(data.goldRequired);
        pkg.writeInt(data.goldAvailable);
        pkg.writeByte(data.canPay);
        socket.send(client);
    },

    closeBail(client) {
        pkg.setPackageID(pkg.clientPacketID.closeBail);
        socket.send(client);
    },

    openAdminIntervals(client) {
        pkg.setPackageID(pkg.clientPacketID.openAdminIntervals);
        socket.send(client);
    },

    panelSnapshot(snapshot, client) {
        const serializedSnapshot = JSON.stringify(snapshot);
        const chunks = splitSnapshotIntoChunks(serializedSnapshot);

        if (chunks.length === 1) {
            pkg.setPackageID(pkg.clientPacketID.panelSnapshot);
            pkg.writeString(serializedSnapshot);
            socket.send(client);
            return;
        }

        chunks.forEach((chunk, index) => {
            pkg.setPackageID(pkg.clientPacketID.panelSnapshotChunk);
            pkg.writeShort(index);
            pkg.writeShort(chunks.length);
            pkg.writeString(chunk);
            socket.send(client);
        });
    },

    skillsState(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.skillsState);
        pkg.writeShort(Math.max(0, Math.floor(Number(payload?.skillPts) || 0)));

        const values = Array.isArray(payload?.values) ? payload.values : [];

        for (let index = 0; index < 31; index++) {
            pkg.writeByte(Math.max(0, Math.min(200, Math.floor(Number(values[index]) || 0))));
        }

        socket.send(client);
    },

    environmentUpdate(payload, client) {
        pkg.setPackageID(pkg.clientPacketID.environmentUpdate);
        pkg.writeShort(payload.mapId);
        pkg.writeByte(payload.season);
        pkg.writeByte(payload.dayPhase);
        pkg.writeByte(payload.weather);
        // Con signo: en la nieve baja de 0 °C.
        pkg.writeShort(payload.temperatureC, true);
        // La música del mapa (environment.ts, getMusicForMap): va al final para que un cliente viejo la ignore.
        pkg.writeString(payload.music ?? "");
        socket.send(client);
    },

    characterStatsSnapshot(snapshot, client) {
        const serializedSnapshot = JSON.stringify(snapshot);
        const chunks = splitSnapshotIntoChunks(serializedSnapshot);

        if (chunks.length === 1) {
            pkg.setPackageID(pkg.clientPacketID.characterStatsSnapshot);
            pkg.writeString(serializedSnapshot);
            socket.send(client);
            return;
        }

        chunks.forEach((chunk, index) => {
            pkg.setPackageID(pkg.clientPacketID.characterStatsSnapshotChunk);
            pkg.writeShort(index);
            pkg.writeShort(chunks.length);
            pkg.writeString(chunk);
            socket.send(client);
        });
    },

    partyState(delta, client) {
        pkg.setPackageID(pkg.clientPacketID.partyState);
        pkg.writeString(JSON.stringify(delta));
        socket.send(client);
    },

    clanState(delta, client) {
        pkg.setPackageID(pkg.clientPacketID.clanState);
        pkg.writeString(JSON.stringify(delta));
        socket.send(client);
    },
};

module.exports = handleServer;
