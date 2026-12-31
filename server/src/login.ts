import type { EntityId, InventoryItem, RuntimeCharacter, RuntimeClient, SpellSlot } from "./types/runtime";
import type { SocketApi } from "./socket";
import { type CharacterFaction, getFactionColor } from "./factions";
import { ARENA_SKILLS, ARENA_SKILL_VALUE, buildArenaTemplate, getArenaClass } from "./arenaClasses";
import {
    getEquipmentStorageSlotForObjectType,
    normalizeEquipmentStorage,
} from "./equipmentStorage";

export {};
const funct = require("./functions");
const vars = require("./vars");
const game = require("./game");

const itemRarity = require("./itemRarity") as typeof import("./itemRarity");
const raceLooks = require("./raceLooks") as typeof import("./raceLooks");
const itemKinds = require("./itemKinds") as {
    getEquipObjectType: (obj: { objType?: number; subtipo?: number } | null | undefined) => number;
};
const socket = require("./socket") as SocketApi;
const handleProtocol = require("./handleProtocol");
const mapInstanceManager = require("./mapInstanceManager");
const balance = require("./balance");
const safeZone = require("./safeZone");
const _ = require("lodash");

function normalizeFaction(value: unknown): CharacterFaction {
    return value === "armada" || value === "caos" ? value : "none";
}

type LoginAccount = {
    _id: string;
    name: string;
    email?: string;
};

type StoredInventoryItem = {
    idPos: string;
    idItem: number;
    cant: number;
    equipped: number | boolean;
    rarity?: number;
};

type StoredSpellSlot = {
    idPos: string;
    idSpell: number;
};

type StoredBankItem = {
    idPos: string;
    idItem: number;
    cant: number;
    rarity?: number;
};

type StoredCharacter = RuntimeCharacter & {
    _id: string;
    name: string;
    banned: Date | string | null;
    attrFuerza: number;
    attrAgilidad: number;
    posX: number;
    posY: number;
    items: StoredInventoryItem[];
    bankItems: StoredBankItem[];
    spells: StoredSpellSlot[] | Record<string, SpellSlot>;
    inv: Record<string, InventoryItem>;
    bank: Record<string, InventoryItem>;
    dead: number | boolean;
    navegando: number | boolean;
    clanId?: string | null;
    clanName?: string | null;
    clanAlignment?: "citizen" | "criminal" | null;
    clanMinJoinLevel?: number | null;
    clanRole?: "leader" | "co_leader" | "member" | null;
};

function resolveEquipmentStorageSlot(item: InventoryItem) {
    const object = vars.datObj[item.idItem];
    if (!object) {
        return null;
    }

    return getEquipmentStorageSlotForObjectType(
        itemKinds.getEquipObjectType(object),
        vars.objType,
    );
}

// Un personaje guardado con la cara de antes toma la nueva de su raza (y con ella, el cuerpo). La API ya pasó a todos al
// publicarse (dataMigrations.ts): esto es para el que estaba jugando en ese momento y se guardó después.
function updateOldHeads(character: StoredCharacter): void {
    const female = Number(character.idGenero) === vars.genero.mujer;
    character.idHead = raceLooks.updatedHead(Number(character.idHead ?? 0), Number(character.idRaza), female);
    character.idLastHead = raceLooks.updatedHead(Number(character.idLastHead ?? 0), Number(character.idRaza), female);
}

function hydrateEquipmentState(character: StoredCharacter): void {
    character.idItemWeapon = 0;
    character.idItemBody = 0;
    character.idItemShield = 0;
    character.idItemHelmet = 0;
    character.idItemArrow = 0;
    character.idItemRing = 0;

    if (character.dead) {
        return;
    }

    for (const [idPos, inventoryItem] of Object.entries(character.inv)) {
        if (!inventoryItem.equipped) {
            continue;
        }

        const object = vars.datObj[inventoryItem.idItem];
        if (!object) {
            continue;
        }

        const equipType = itemKinds.getEquipObjectType(object);
        if (equipType === vars.objType.armaduras) {
            if (!character.navegando) {
                character.idBody = raceLooks.clothedBody(character, object);
            } else {
                character.idLastBody = raceLooks.clothedBody(character, object);
            }
            character.idItemBody = Number(idPos);
        } else if (equipType === vars.objType.armas) {
            if (!character.navegando) {
                character.idWeapon = object.anim;
            }
            character.idItemWeapon = Number(idPos);
        } else if (equipType === vars.objType.anillos) {
            character.idItemRing = Number(idPos);
        } else if (equipType === vars.objType.escudos) {
            if (!character.navegando) {
                character.idShield = object.anim;
            }
            character.idItemShield = Number(idPos);
        } else if (equipType === vars.objType.cascos) {
            if (!character.navegando) {
                character.idHelmet = object.anim;
            }
            character.idItemHelmet = Number(idPos);
        } else if (equipType === vars.objType.flechas) {
            character.idItemArrow = Number(idPos);
        }
    }
}

const JAIL_MAP = 66;
const JAIL_X = 68;
const JAIL_Y = 47;
const FALLBACK_MAP_ID = 1;
const FALLBACK_POS_X = 50;
const FALLBACK_POS_Y = 50;
const ULLA_MAP_ID = 1;
const ULLA_POS_X = 54;
const ULLA_POS_Y = 59;
const NIX_MAP_ID = 34;
const NIX_POS_X = 50;
const NIX_POS_Y = 50;
const EVENT_MAP_IDS = new Set([
    164, // duelo de torneo
    205, // Blood Castle
    208, // torneo automatico
    211,
    212,
    213,
    214,
    215, // ranked
    260,
    261,
    262,
    263, // Hunters Game
    268,
    269, // Juegos del Hambre
]);
const DRAGON_SLAYER_SWORD_ITEM_ID = 402;
const CLAN_RING_MAP_ID = 273;
const WELCOME_CONSOLE_MESSAGES = [
    "Bienvenido a World of Argentum. Si querés enterarte de las últimas novedades del juego, podés entrar a nuestro Discord.",
    "- Si querés reportar errores o sugerir cambios, escribinos en el Discord.",
    "- Está completamente prohibido el uso de personajes cámara, cheats o cualquier programa externo que modifique el juego, como auto tomar pociones o auto removerse. El uso de los mismos terminará en un ban permanente, sin previo aviso.",
];

function resolveBoatBodyId(currentBodyId: number | undefined, dead: number | boolean) {
    if (dead) {
        return 87;
    }

    return currentBodyId === 85 || currentBodyId === 86 ? currentBodyId : 84;
}

type CharacterLookupResponse = {
    account: LoginAccount;
    character: StoredCharacter;
};

function parseBannedUntil(value: Date | string | null | undefined) {
    if (!value) {
        return null;
    }

    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value;
    }

    const bannedUntil = new Date(value);

    return Number.isNaN(bannedUntil.getTime()) ? null : bannedUntil;
}

function sendWelcomeConsoleMessage(client: RuntimeClient) {
    for (const message of WELCOME_CONSOLE_MESSAGES) {
        handleProtocol.console(message, "#8be9fd", 1, 0, client);
    }
}

type MapLevelRestrictedCharacter = {
    level?: number;
    privileges?: number;
    inv?: Record<string, InventoryItem>;
    items?: StoredInventoryItem[];
    map: number;
    pos?: { x: number; y: number };
    posX?: number;
    posY?: number;
};

function hasDragonSlayerSwordInInventory(
    user: Pick<MapLevelRestrictedCharacter, "privileges" | "inv" | "items"> | undefined,
): boolean {
    if (Number(user?.privileges ?? 0) === 1) {
        return false;
    }

    if (Object.values(user?.inv ?? {}).some((item) => Number(item?.idItem ?? 0) === DRAGON_SLAYER_SWORD_ITEM_ID)) {
        return true;
    }

    return (user?.items ?? []).some((item) => Number(item?.idItem ?? 0) === DRAGON_SLAYER_SWORD_ITEM_ID);
}

function getMapEntryDeniedMessage(
    user: Pick<MapLevelRestrictedCharacter, "level" | "privileges" | "inv" | "items"> | undefined,
    mapId: number,
): string {
    if (Number(user?.privileges ?? 0) === 1) {
        return "";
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

function isLoginEventMap(mapId: number): boolean {
    if (EVENT_MAP_IDS.has(mapId)) {
        return true;
    }

    const huntersGame = require("./huntersGame") as typeof import("./huntersGame");
    return huntersGame.isArenaMap(mapId);
}

function relocateFromEventMapIfNeeded(user: StoredCharacter | undefined): string {
    if (!user || !isLoginEventMap(Number(user.map ?? 0))) {
        return "";
    }

    user.map = NIX_MAP_ID;
    user.posX = NIX_POS_X;
    user.posY = NIX_POS_Y;
    user.pos = { x: NIX_POS_X, y: NIX_POS_Y };
    user.zonaSegura = safeZone.getSafeZoneFlag(user.map, user.pos);
    user.huntersGame = false;
    user.huntersGameMatchId = null;
    user.huntersGameQueued = false;
    user.hungerGames = false;
    user.bloodCastle = false;
    user.rankedArena = false;
    user.rankedMatchId = null;

    if (user.dead) {
        user.dead = false;
        user.deadWorldActive = false;
        user.hp = Number(user.maxHp ?? user.hp ?? 1);
        user.mana = Number(user.maxMana ?? user.mana ?? 0);

        if (Number(user.idHead) === 500 && Number(user.idLastHead) > 0) {
            user.idHead = user.idLastHead;
        }

        if (Number(user.idBody) === 8) {
            user.idBody = 0;
        }
    }

    return "Estabas en un mapa de evento. Te enviamos a Nix.";
}

function relocateCharacterToUllaIfMapLevelDenied(user: MapLevelRestrictedCharacter | undefined): string {
    if (!user) {
        return "";
    }

    const deniedMessage = getMapEntryDeniedMessage(user, user.map);

    if (!deniedMessage) {
        return "";
    }

    // Quedó en la zona de principiantes después de dejar de ser newbie: sale por Nix, igual que al subir de nivel.
    const mapMaxLevel = Number(vars.mapData[user.map]?.maxLevel ?? 0);
    if (mapMaxLevel > 0 && Number(user.level ?? 0) > mapMaxLevel) {
        user.map = NIX_MAP_ID;
        user.posX = NIX_POS_X;
        user.posY = NIX_POS_Y;
        user.pos = { x: NIX_POS_X, y: NIX_POS_Y };
        return "Dejaste de ser newbie: te llevamos a Nix para que sigas tu aventura.";
    }

    user.map = ULLA_MAP_ID;
    user.posX = ULLA_POS_X;
    user.posY = ULLA_POS_Y;
    user.pos = { x: ULLA_POS_X, y: ULLA_POS_Y };

    return deniedMessage;
}

type ArenaTicketResponse = {
    mode: "arena";
    account: LoginAccount & {
        email: string;
    };
    arena: {
        idClase: number;
        /** Entrenamiento contra el bot: la clase del bot y el mejor puntaje de la cuenta. */
        idClaseBot?: number | null;
        recordEntrenamiento?: number;
    };
};

type PvPCharacterTemplate = {
    idClase: number;
    idHead: number;
    idHelmet: number;
    idWeapon: number;
    idShield: number;
    idBody: number;
    hp: number;
    mana: number;
    hit: number;
    idRaza: number;
    inv: Record<string, InventoryItem>;
    spells: Record<string, SpellSlot>;
    idItemWeapon?: number;
    idItemBody?: number;
    idItemShield?: number;
    idItemHelmet?: number;
    idItemArrow?: number;
    idItemRing?: number;
};

const PVP_TEMPLATE_LEVEL = balance.MAX_LEVEL;
const LOAD_BOT_HASTE_SPELL_ID = 18;
const LOAD_BOT_HASTE_SLOT = 10;
const LOAD_BOT_MIN_MANA = 2000;

type PvPConnectOptions = {
    spawn?: {
        mapId: number;
        x: number;
        y: number;
    };
    markAsBot?: boolean;
    adminSummonedBot?: {
        ownerId: EntityId;
        level: number;
    };
    pvpChar?: boolean;
    /** Modo Arena (todos contra todos): plantilla por clase y lugar al azar del mapa de la arena. */
    arena?: boolean;
    /** Entrenamiento contra el bot (arenaTraining.ts): copia privada de la arena; el bot lleva `esBot`. */
    entrenamiento?: { map: number; idClaseBot: number; record?: number; esBot?: boolean; jugadorId?: string };
    /** Bot del teaser (teaser.ts): la plantilla por clase de la arena, pero en el mundo y en el lugar de `spawn`. */
    teaserBot?: boolean;
};

export type LoginApi = {
    disconnectAllCharacters: (account: LoginAccount) => Promise<void>;
    connect: (ws: RuntimeClient, ticket: string, typeGame: number, idChar: number) => Promise<void>;
    connectCharacterPvP: (
        ws: RuntimeClient,
        nameCharacter: string,
        idAccount: string,
        idChar: number,
        options?: PvPConnectOptions,
    ) => Promise<void>;
    createId: () => number;
};

const login = {} as LoginApi;

Login.call(login);

function ensureCharacterHasValidMapPosition(user: RuntimeCharacter | StoredCharacter | undefined) {
    if (!user) {
        return;
    }

    if (vars.mapData[user.map]?.[user.pos.y]?.[user.pos.x]) {
        return;
    }

    user.map = FALLBACK_MAP_ID;
    user.posX = FALLBACK_POS_X;
    user.posY = FALLBACK_POS_Y;
    user.pos = { x: FALLBACK_POS_X, y: FALLBACK_POS_Y };
    user.challengeMatchId = null;
    user.challengeTeam = null;
    user.challengeLockedUntil = 0;
    user.inmovilizado = 0;
    user.paralizado = 0;
}

function isLocalConnectionIp(ip?: string): boolean {
    const normalized = String(ip || "")
        .trim()
        .toLowerCase();

    return (
        normalized === "127.0.0.1" ||
        normalized === "::1" ||
        normalized === "::ffff:127.0.0.1" ||
        normalized === "localhost"
    );
}

function relocateCharacterIfNeeded(ws: RuntimeClient) {
    const user = vars.personajes[ws.id!];

    if (!user) {
        return;
    }

    ensureCharacterHasValidMapPosition(user);

    const isOccupied = Boolean(vars.mapData[user.map]?.[user.pos.y]?.[user.pos.x]?.id);
    const isLegal = game.legalPos(user.pos.x, user.pos.y, user.map, Boolean(user.navegando));

    if (!isOccupied && isLegal) {
        return;
    }

    const pos = game.getFreeSpace(ws, user.map, user.pos.x, user.pos.y, "login.relocateCharacterIfNeeded");

    if (!pos) {
        return;
    }

    user.pos.y = pos.y;
    user.pos.x = pos.x;
}

function emitLoginWarpSound(ws: RuntimeClient) {
    const user = vars.personajes[ws.id!];

    if (!user) {
        return;
    }

    game.loopAreaPos(user.map, user.pos, function (target: RuntimeCharacter) {
        handleProtocol.playSound(ws.id!, vars.arSounds.SND_WARP, vars.clients[target.id]);
    });
}

function relocateToJailIfNeeded(character: StoredCharacter) {
    if (Number(character.jailMinutes ?? 0) <= 0) {
        return;
    }

    character.map = JAIL_MAP;
    character.posX = JAIL_X;
    character.posY = JAIL_Y;
    character.pos = { x: JAIL_X, y: JAIL_Y };
}

async function claimPersistedCharacterConnection(characterId: string): Promise<boolean> {
    try {
        await funct.fetchUrl(`/internal/characters/${encodeURIComponent(characterId)}/connect`, {
            method: "POST",
            headers: {
                Authorization: vars.tokenAuth,
            },
        });

        return true;
    } catch (error) {
        if (error instanceof Error && error.message === "Character already connected") {
            return false;
        }

        throw error;
    }
}

function isPersistedCharacterOnline(characterId: string): boolean {
    return Object.values(vars.personajes).some((personaje) => {
        const runtime = personaje as RuntimeCharacter | undefined;
        return Boolean(
            runtime &&
                !runtime.cerrado &&
                !runtime.pvpChar &&
                runtime._id === characterId,
        );
    });
}

async function releasePersistedCharacterConnection(characterId?: string): Promise<void> {
    if (!characterId) {
        return;
    }

    try {
        await funct.fetchUrl(`/internal/characters/${encodeURIComponent(characterId)}/disconnect`, {
            method: "POST",
            headers: {
                Authorization: vars.tokenAuth,
            },
        });
    } catch (error) {
        funct.dumpError(error);
    }
}

function Login(this: LoginApi) {
    this.disconnectAllCharacters = async function (account: LoginAccount) {
        const disconnections: Promise<void>[] = [];

        for (let i in vars.personajes) {
            if (vars.personajes[i].idAccount == account._id) {
                disconnections.push(game.closeForce(i));
            }
        }

        await Promise.all(disconnections);
    };

    this.connect = async function (ws: RuntimeClient, ticket: string, typeGame: number, idChar: number) {
        let claimedCharacterId: string | null = null;

        try {
            if (typeGame === 3) {
                const botPayload = JSON.parse(ticket || "{}") as {
                    kind?: string;
                    secret?: string;
                    name?: string;
                    templateId?: number;
                    mapId?: number;
                    x?: number;
                    y?: number;
                };
                const botTemplateId = Number(botPayload.templateId ?? idChar);
                const spawnMapId = Number(botPayload.mapId ?? 0);
                const spawnX = Number(botPayload.x ?? 0);
                const spawnY = Number(botPayload.y ?? 0);

                if (
                    botPayload.kind !== "loadbot" ||
                    botPayload.secret !== vars.tokenAuth ||
                    !isLocalConnectionIp(socket.getIp(ws))
                ) {
                    handleProtocol.error("Conexion de bot invalida.", ws);
                    ws.close();
                    return;
                }

                await this.connectCharacterPvP(
                    ws,
                    String(botPayload.name || `LoadBot-${Date.now()}`),
                    `bot:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`,
                    botTemplateId,
                    {
                        spawn:
                            spawnMapId > 0 && spawnX > 0 && spawnY > 0
                                ? {
                                      mapId: spawnMapId,
                                      x: spawnX,
                                      y: spawnY,
                                  }
                                : undefined,
                        markAsBot: true,
                    },
                );
                return;
            }

            if (ticket) {
                const result = (await funct.fetchUrl(`/game-ticket/consume`, {
                    method: "POST",
                    headers: {
                        Authorization: vars.tokenAuth,
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        ticket,
                        clientIp: socket.getIp(ws),
                    }),
                })) as CharacterLookupResponse;

                const arenaResult = result as unknown as ArenaTicketResponse;
                const { account, character } = result as CharacterLookupResponse;

                if (!account || !account._id || (typeGame == 1 && (!character || !character._id))) {
                    ws.close();
                    return;
                }

                if (typeGame == 2) {
                    // Arena: todos contra todos con el nombre de la cuenta y la clase elegida en /arenas.
                    const idClase = Number(arenaResult.arena?.idClase ?? 0);

                    if (arenaResult.mode !== "arena" || !getArenaClass(idClase)) {
                        handleProtocol.error("Elegí una clase en /arenas para entrar.", ws);
                        ws.close();
                        return;
                    }

                    await login.disconnectAllCharacters(account);

                    const idClaseBot = Number(arenaResult.arena?.idClaseBot ?? 0);
                    if (idClaseBot) {
                        if (!getArenaClass(idClaseBot)) {
                            handleProtocol.error("Elegí la clase del bot en /arenas para entrenar.", ws);
                            ws.close();
                            return;
                        }
                        const arenaTraining = require("./arenaTraining") as typeof import("./arenaTraining");
                        const reserva = arenaTraining.reserveInstance();
                        if (!reserva) {
                            handleProtocol.error("Las salas de entrenamiento están todas ocupadas. Probá en un rato.", ws);
                            ws.close();
                            return;
                        }
                        try {
                            return await this.connectCharacterPvP(ws, account.name, account._id, idClase, {
                                arena: true,
                                spawn: { mapId: reserva.map, x: reserva.x, y: reserva.y },
                                entrenamiento: {
                                    map: reserva.map,
                                    idClaseBot,
                                    record: Number(arenaResult.arena?.recordEntrenamiento ?? 0),
                                },
                            });
                        } catch (error) {
                            arenaTraining.releaseInstance(reserva.map);
                            throw error;
                        }
                    }

                    return await this.connectCharacterPvP(ws, account.name, account._id, idClase, { arena: true });
                }

                await login.disconnectAllCharacters(account);
                await game.waitForCharacterPersistence(character._id);

                if (!isPersistedCharacterOnline(character._id)) {
                    await releasePersistedCharacterConnection(character._id);
                }

                const claimedConnection = await claimPersistedCharacterConnection(character._id);

                if (!claimedConnection) {
                    handleProtocol.error("Tu personaje ya se está conectando o ya está conectado.", ws);
                    ws.close();
                    return;
                }

                claimedCharacterId = character._id;
                await game.waitForCharacterPersistence(character._id);

                const refreshedCharacterLookup = (await funct.fetchUrl(
                    `/character?idAccount=${encodeURIComponent(account._id)}&idCharacter=${encodeURIComponent(character._id)}&email=${encodeURIComponent(account.email ?? "")}`,
                    {
                        method: "GET",
                        headers: {
                            Authorization: vars.tokenAuth,
                        },
                    },
                )) as CharacterLookupResponse;

                const persistedCharacter = refreshedCharacterLookup?.character;

                if (!persistedCharacter?._id) {
                    await releasePersistedCharacterConnection(claimedCharacterId);
                    claimedCharacterId = null;
                    ws.close();
                    return;
                }

                const date = new Date();

                const personaje = _.cloneDeep(persistedCharacter) as StoredCharacter;

                personaje.banned = parseBannedUntil(personaje.banned);

                if (personaje.banned && personaje.banned > date) {
                    await releasePersistedCharacterConnection(claimedCharacterId);
                    claimedCharacterId = null;
                    handleProtocol.error("Tu personaje se encuentra baneado.", ws);
                    return;
                }

                ws.id = login.createId();

                personaje.id = String(ws.id);
                personaje.nameCharacter = personaje.name;
                personaje.faction = normalizeFaction(personaje.faction);
                personaje.transmog = require("./transmog").normalizeTransmog(personaje.transmog);
                personaje.factionScoreArmada = Number(personaje.factionScoreArmada ?? 0);
                personaje.factionScoreCaos = Number(personaje.factionScoreCaos ?? 0);
                personaje.factionRankArmada = Number(personaje.factionRankArmada ?? 0);
                personaje.factionRankCaos = Number(personaje.factionRankCaos ?? 0);
                personaje.factionRewardsArmada = Number(personaje.factionRewardsArmada ?? 0);
                personaje.factionRewardsCaos = Number(personaje.factionRewardsCaos ?? 0);
                personaje.factionTreachery = Number(personaje.factionTreachery ?? 0);
                personaje.clanId = personaje.clanId ?? null;
                personaje.clanAlignment = personaje.clanAlignment ?? null;
                personaje.clanMinJoinLevel = personaje.clanMinJoinLevel ?? null;
                personaje.clanRole = personaje.clanRole ?? null;
                personaje.clan = personaje.clanName ? `<${personaje.clanName}>` : "";

                if (!personaje.posX) {
                    personaje.posX = 50;
                }

                if (!personaje.posY) {
                    personaje.posY = 50;
                }

                if (!personaje.map) {
                    personaje.map = 1;
                }

                // Mazmorras: vuelve a su corrida si sigue viva; si no, aparece junto a la piedra.
                const dungeonLocation = require("./dungeons").resolveLoginLocation(personaje);
                if (dungeonLocation) {
                    personaje.map = dungeonLocation.map;
                    personaje.posX = dungeonLocation.x;
                    personaje.posY = dungeonLocation.y;
                }

                if (mapInstanceManager.isInstanceMap(personaje.map) && !require("./dungeons").isDungeonInstanceMap(personaje.map)) {
                    const instanceReady = mapInstanceManager.ensureInstance(personaje.map);

                    if (!instanceReady) {
                        await releasePersistedCharacterConnection(claimedCharacterId);
                        claimedCharacterId = null;
                        handleProtocol.error("No se pudo inicializar la instancia del mapa.", ws);
                        return;
                    }
                }

                personaje.pos = {
                    x: personaje.posX,
                    y: personaje.posY,
                };

                const isWaterSpawn = game.hayAgua(personaje.map, personaje.pos);

                if (personaje.navegando && isWaterSpawn) {
                    personaje.idBody = resolveBoatBodyId(personaje.idBody, personaje.dead);
                    personaje.idHead = 0;
                    personaje.idWeapon = 0;
                    personaje.idHelmet = 0;
                    personaje.idShield = 0;
                } else if (!personaje.navegando && isWaterSpawn) {
                    console.log(
                        `[login] Usuario en agua sin navegar: ${personaje.nameCharacter} en ${personaje.map}@${personaje.pos.x},${personaje.pos.y}`,
                    );
                }

                personaje.heading = 2;
                personaje.pendingMoveQueue = [];
                personaje.pendingMoveTimerId = null;
                personaje.lastProcessedMoveId = 0;
                personaje.stateVersion = 0;
                personaje.ignoreMovementUntil = 0;
                personaje.nextWalkAt = 0;
                personaje.pvpMapChangeBlockedUntil = 0;
                personaje.pvpCombatUntil = 0;

                personaje.moveOffsetX = 0;
                personaje.moveOffsetY = 0;

                personaje.nextDialogAt = 0;
                personaje.nextMeleeAt = 0;
                personaje.nextRangeAt = 0;
                personaje.nextSpellAt = 0;
                personaje.nextSpellAfterMeleeAt = 0;
                personaje.nextMeleeAfterSpellAt = 0;
                personaje.nextUseItemAt = 0;
                personaje.nextUseItemAfterMeleeAt = 0;
                personaje.nextResyncPositionAt = 0;

                const raceBalance =
                    typeof personaje.idRaza !== "undefined" ? vars.balanceRazas[personaje.idRaza] : null;
                const baseAttrFuerza = raceBalance ? 18 + raceBalance.fuerza : personaje.attrFuerza;
                const baseAttrAgilidad = raceBalance ? 18 + raceBalance.agilidad : personaje.attrAgilidad;
                const baseAttrInteligencia = raceBalance ? 18 + raceBalance.inteligencia : personaje.attrInteligencia;
                const baseAttrConstitucion = raceBalance ? 18 + raceBalance.constitucion : personaje.attrConstitucion;
                // La constitución que se guardó es con la que se tiraron sus niveles de vida hasta ahora.
                const previousAttrConstitucion = Number(personaje.attrConstitucion ?? 0);

                personaje.cooldownFuerza = 0;
                personaje.cooldownAgilidad = 0;
                personaje.cooldownInvisibleSpell = 0;
                personaje.invisibleSpell = false;

                personaje.attrFuerza = baseAttrFuerza;
                personaje.attrAgilidad = baseAttrAgilidad;
                personaje.attrInteligencia = baseAttrInteligencia;
                personaje.attrConstitucion = baseAttrConstitucion;
                personaje.bkAttrFuerza = baseAttrFuerza;
                personaje.bkAttrAgilidad = baseAttrAgilidad;

                personaje.level = balance.clampLevel(personaje.level || 1);
                personaje.expNextLevel = balance.getLegacyExpNextLevelForLevel(personaje.level);
                const storedMaxHp = Number(personaje.maxHp ?? 0);
                personaje.maxHp = storedMaxHp > 0
                    ? Math.floor(storedMaxHp)
                    : balance.getMaxHpForLevel(
                          personaje.idClase,
                          personaje.attrConstitucion,
                          personaje.level,
                      );
                // Si la tabla de razas le cambió la constitución, la vida guardada se corre lo mismo que el promedio
                // (una sola vez: al guardar ya queda la constitución nueva).
                if (storedMaxHp > 0 && previousAttrConstitucion > 0 && previousAttrConstitucion !== baseAttrConstitucion) {
                    const hpShift = balance.getHpShiftForConstitutionChange(
                        personaje.idClase,
                        previousAttrConstitucion,
                        baseAttrConstitucion,
                        personaje.level,
                    );
                    personaje.maxHp = Math.max(1, personaje.maxHp + hpShift);
                    if (!personaje.dead && personaje.hp != null) {
                        personaje.hp = Math.max(1, Number(personaje.hp) + hpShift);
                    }
                }
                personaje.maxMana = balance.getMaxManaForLevel(
                    personaje.idClase,
                    personaje.attrInteligencia,
                    personaje.level,
                );
                personaje.minHit = balance.getMinHitForLevel(personaje.idClase, personaje.level);
                personaje.maxHit = balance.getMaxHitForLevel(personaje.idClase, personaje.level);
                const normalizedMaxHp = personaje.maxHp ?? 1;
                const normalizedMaxMana = personaje.maxMana ?? 0;
                // La vida y el maná guardados pueden traer el bono del equipo: el recorte definitivo va después de
                // sumarlo (refreshEquipmentVitals, más abajo). Sin dato, se entra con todo lleno.
                const persistedHp = personaje.dead ? 0 : Math.max(Number(personaje.hp ?? Infinity), 0);
                const persistedMana = Math.max(Number(personaje.mana ?? Infinity), 0);
                personaje.hp = Math.min(persistedHp, normalizedMaxHp);
                personaje.mana = Math.min(persistedMana, normalizedMaxMana);
                personaje.maxHambre = 100;
                personaje.maxSed = 100;
                personaje.maxSta = balance.getMaxStaForLevel(
                    personaje.attrConstitucion,
                    personaje.level,
                );
                const normalizedMaxSta = personaje.maxSta ?? 0;
                personaje.hambre =
                    personaje.hambre == null ? 100 : Math.max(0, Math.min(100, Number(personaje.hambre)));
                personaje.sed =
                    personaje.sed == null ? 100 : Math.max(0, Math.min(100, Number(personaje.sed)));
                personaje.sta =
                    personaje.sta == null
                        ? normalizedMaxSta
                        : Math.max(0, Math.min(normalizedMaxSta, Number(personaje.sta)));

                personaje.seguroActivado = true;
                personaje.seguroClanActivado = Boolean(personaje.clanId);
                personaje.partyId = null;
                personaje.partyLeaderId = null;
                personaje.partyInvitationFrom = null;
                personaje.partyInvitationExpiresAt = 0;
                personaje.logoutRequestedAt = 0;
                personaje.logoutExpiresAt = 0;
                personaje.disconnectOnDeath = false;
                personaje.deadWorldActive = Boolean(personaje.dead);
                personaje.deadWorldTransitionEndsAt = 0;
                personaje.deadWorldTimeoutId = null;

                personaje.cerrado = false;

                personaje.meditar = false;

                personaje.inmovilizado = 0;

                personaje.fxId = 0;
                personaje.frameFxCounter = 0;

                personaje.zonaSegura = safeZone.getSafeZoneFlag(personaje.map, personaje.pos);

                personaje.spell = {
                    lanzados: 0,
                    tiempoTotal: 0,
                    startTimer: 0,
                };

                personaje.hit = {
                    hits: 0,
                    tiempoTotal: 0,
                    startTimer: 0,
                };

                personaje.walk = {
                    pasos: 0,
                    tiempoTotal: 0,
                    startTimer: 0,
                };

                personaje.useObj = {
                    startTimer: 0,
                    usos: 0,
                    tiempoTotal: 0,
                    adv: 0,
                };


                personaje.inv = {};
                personaje.bank = {};

                personaje.items.map((item) => {
                    const idPos = item.idPos;
                    // Rareza guardada, normalizada: los sets de tier quedan siempre legendarios.
                    const rarity = itemRarity.getItemRarity(item.idItem, item.rarity);

                    personaje.inv[idPos] = {
                        idItem: item.idItem,
                        cant: item.cant,
                        equipped: Boolean(item.equipped),
                        ...(rarity > 0 ? { rarity } : {}),
                    };

                    const obj = vars.datObj[item.idItem];

                    if (!obj) {
                        delete personaje.inv[idPos];
                    }
                });

                const normalizedEquipment = normalizeEquipmentStorage(
                    personaje.inv,
                    resolveEquipmentStorageSlot,
                );
                personaje.inv = normalizedEquipment.inventory;
                updateOldHeads(personaje);
                hydrateEquipmentState(personaje);

                (personaje.bankItems ?? []).map((item) => {
                    const idPos = item.idPos;
                    const rarity = itemRarity.getItemRarity(item.idItem, item.rarity);

                    personaje.bank[idPos] = {
                        idItem: item.idItem,
                        cant: item.cant,
                        equipped: 0,
                        ...(rarity > 0 ? { rarity } : {}),
                    };
                });

                personaje.pasosGenerales = 0;

                const spells: Record<string, { idSpell: number }> = {};

                (personaje.spells as StoredSpellSlot[]).map((spell) => {
                    // Hechizos que se sacaron del juego (por ejemplo Detectar invisibilidad) salen del libro.
                    if (!vars.datSpell[spell.idSpell]) {
                        return;
                    }

                    spells[spell.idPos] = {
                        idSpell: spell.idSpell,
                    };
                });

                if (spells["0"] && !spells["1"]) {
                    spells["1"] = spells["0"];
                    delete spells["0"];
                }

                personaje.spells = spells;
                personaje.learnedCraftingRecipes = Array.from(
                    new Set(
                        (Array.isArray(personaje.learnedCraftingRecipes) ? personaje.learnedCraftingRecipes : [])
                            .map((recipeId) => Math.floor(Number(recipeId) || 0))
                            .filter((recipeId) => recipeId > 0),
                    ),
                );

                const classCannotUseMagic =
                    personaje.idClase === vars.clases.guerrero || personaje.idClase === vars.clases.cazador;

                if (classCannotUseMagic) {
                    personaje.mana = 0;
                    personaje.maxMana = 0;
                    personaje.spells = {};
                }

                // Vida y maná con el equipo (set de tier y +maná de los ítems), sobre la base guardada.
                game.refreshEquipmentVitals(personaje, false);
                personaje.hp = Math.min(persistedHp, Number(personaje.maxHp ?? 0));
                personaje.mana = Math.min(persistedMana, Number(personaje.maxMana ?? 0));

                personaje.gold = balance.clampGold(personaje.gold || 0);
                relocateToJailIfNeeded(personaje);
                ensureCharacterHasValidMapPosition(personaje);
                const eventMapMessage =
                    relocateFromEventMapIfNeeded(personaje) ||
                    require("./factionWars").relocateFromWarMapIfNeeded(personaje);
                const fortressDeniedMessage = require("./clanCastles").relocateFromFortressIfNeeded(personaje);
                const mapLevelDeniedMessage =
                    eventMapMessage || fortressDeniedMessage || relocateCharacterToUllaIfMapLevelDenied(personaje);

                personaje.connected = true;
                personaje.invisibleAdmin = personaje.privileges === 1;
                personaje.summons = [];
                personaje.summonTargetNpcId = 0;
                require("./woaoProgress").hydrateUser(personaje);
                await require("./questWallet").hydrateQuestWallet(personaje);
                await require("./clanProgression").hydrateClanProgression(personaje);
                require("./skills").ensureSkills(personaje);
                vars.personajes[ws.id] = personaje;

                // Sin cuerpo, o sin ropa y con un cuerpo de los de antes: se le pone el de su raza. El que está
                // navegando lo lleva guardado para cuando baje del barco.
                if (
                    !personaje.idBody ||
                    (!personaje.idItemBody && !personaje.dead && !personaje.navegando && raceLooks.isOldNakedBody(Number(personaje.idBody)))
                ) {
                    personaje.idBody = game.bodyNaked(personaje.id);
                }
                if (raceLooks.isOldNakedBody(Number(personaje.idLastBody))) {
                    personaje.idLastBody = game.bodyNaked(personaje.id);
                }

                vars.clients[ws.id] = ws;
                ws.connectedAt = Date.now();
                ws.packetCount = 0;
                ws.packetCountNonPing = 0;
                ws.recentPacketIntervalsMs = [];
                ws.recentPacketTimestamps = [];
                ws.recentPacketTimestamps60s = [];
                ws.packetTypeCounts = {};
                ws.lastPacketAt = 0;
                ws.lastPacketIntervalMs = 0;
                ws.minPacketIntervalMs = 0;

                relocateCharacterIfNeeded(ws);

                vars.mapData[vars.personajes[ws.id].map][vars.personajes[ws.id].pos.y][
                    vars.personajes[ws.id].pos.x
                ].id = ws.id;

                personaje.ip = socket.getIp(ws);

                const bodyPersonaje = {
                    ip: personaje.ip,
                    connected: true,
                    skills: personaje.skills,
                    skillPts: personaje.skillPts,
                    ...(classCannotUseMagic
                        ? {
                              mana: 0,
                              maxMana: 0,
                              spells: [],
                          }
                        : {}),
                    ...(normalizedEquipment.changed
                        ? {
                              items: Object.entries(personaje.inv).map(
                                  ([idPos, item]) => ({
                                      idPos: Number(idPos),
                                      idItem: item.idItem,
                                      cant: item.cant,
                                      equipped: Boolean(item.equipped),
                                      rarity: itemRarity.getItemRarity(item.idItem, item.rarity),
                                  }),
                              ),
                          }
                        : {}),
                    updatedAt: new Date(),
                };

                await funct.fetchUrl(`/character_save/${personaje._id}`, {
                    method: "PUT",
                    body: JSON.stringify(bodyPersonaje),
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: vars.tokenAuth,
                    },
                });

                const personajeWS = vars.personajes[ws.id];

                if (personajeWS.privileges == 1 || personajeWS.privileges == 2) {
                    personajeWS.color = "#419900";
                    personajeWS.clan = "<Woao Staff>";
                } else {
                    personajeWS.color =
                        getFactionColor(personajeWS.faction) ?? (personajeWS.criminal ? "red" : "#3333ff");
                }

                socket.withFlushGroup(ws, () => {
                    handleProtocol.sendMyCharacter(personajeWS);
                    socket.send(ws);
                    require("./clanCastles").sendCastleState(ws);
                    require("./mounts").sendMountState(String(ws.id));
                    require("./transmogActions").sendTransmogState(String(ws.id));
                    require("./donationShop").deliverPendingItems(String(ws.id));
                    require("./quests").sendQuestState(String(ws.id), null);
                    void require("./rankedArena").sendRankedState(String(ws.id));
                    require("./bossEvents").sendState(ws);
                    require("./dungeons").sendLoginState(String(ws.id));
                    require("./story").onLogin(String(ws.id));
                    sendWelcomeConsoleMessage(ws);
                    require("./skills").sendSkillsState(personajeWS);
                    const initialEnvironment = require("./environment").getEnvironmentForMap(personajeWS.map);
                    personajeWS.lastSentEnvironmentSignature = `${initialEnvironment.mapId}:${initialEnvironment.season}:${initialEnvironment.dayPhase}:${initialEnvironment.weather}:${initialEnvironment.temperatureC}`;
                    handleProtocol.environmentUpdate(initialEnvironment, ws);

                    if (Number(personajeWS.skillPts) > 0) {
                        handleProtocol.console(
                            `Tienes ${personajeWS.skillPts} skillpoints para asignar.`,
                            "white",
                            1,
                            0,
                            ws,
                        );
                    }

                    handleProtocol.console(
                        `WOAO> Canje ${personajeWS.puntosCanje ?? 0} | ELO ${personajeWS.elo ?? 300} | /woao`,
                        "#E69500",
                        1,
                        0,
                        ws,
                    );
                    require("./diaEspecial").announceTo(String(ws.id));

                    if (mapLevelDeniedMessage) {
                        handleProtocol.console(mapLevelDeniedMessage, "white", 1, 0, ws);
                    }

                    if (Number(personajeWS.jailMinutes ?? 0) > 0) {
                        const jailReason = personajeWS.jailReason?.trim();
                        const jailReasonSuffix = jailReason ? ` Motivo: ${jailReason}.` : "";

                        handleProtocol.console(
                            `Sigues en la carcel por ${personajeWS.jailMinutes} minuto${personajeWS.jailMinutes === 1 ? "" : "s"}.${jailReasonSuffix}`,
                            "white",
                            1,
                            0,
                            ws,
                        );
                    }

                    game.setNewAreas(ws);
                });

                funct.sendTelegramMessage(
                    `[Servidor] Usuario ${personajeWS.nameCharacter} conectado en mapa ${vars.personajes[ws.id].map}.`,
                );

                vars.usuariosOnline++;

                funct.sendTelegramMessage(`[Servidor] Usuarios online: ${vars.usuariosOnline}`);

                funct.logOnlineRecord();

                handleProtocol.actOnline(vars.usuariosOnline);
                emitLoginWarpSound(ws);
                funct.logCharacterActivity({
                    observedAt: new Date().toISOString(),
                    accountId: personajeWS.idAccount ?? null,
                    characterId: personajeWS._id ?? null,
                    characterName: personajeWS.nameCharacter,
                    clientIp: socket.getIp(ws) ?? null,
                    category: "session",
                    action: "character_connect",
                    goldDelta: 0,
                    details: {
                        map: personajeWS.map,
                        posX: personajeWS.pos.x,
                        posY: personajeWS.pos.y,
                    },
                });
                claimedCharacterId = null;
            }
        } catch (err) {
            await releasePersistedCharacterConnection(claimedCharacterId ?? undefined);

            if (err instanceof Error && err.message === "Game ticket invalido") {
                ws.close();
                return;
            }

            if (
                err instanceof Error &&
                (err.message === "Tu IP se encuentra baneada." ||
                    err.message === "Tu personaje tiene un ban de IP activo.")
            ) {
                handleProtocol.error(err.message, ws);
                return;
            }

            if (
                typeGame == 2 &&
                err instanceof Error &&
                (err.message === "Sala no encontrada" ||
                    err.message === "Primero debes unirte a la sala" ||
                    err.message === "La sala alcanzo su capacidad maxima")
            ) {
                handleProtocol.error(err.message, ws);
                return;
            }

            funct.dumpError(err);
            ws.close();
        }
    };

    this.connectCharacterPvP = async (
        ws: RuntimeClient,
        nameCharacter: string,
        idAccount: string,
        idChar: number,
        options?: PvPConnectOptions,
    ) => {
        // En la arena, idChar es la clase (arenaClasses.ts); los bots usan las plantillas viejas de vars.
        const isArena = Boolean(options?.arena);
        const isTeaserBot = Boolean(options?.teaserBot);
        const usesClassTemplate = isArena || isTeaserBot;
        const arena = require("./arena") as typeof import("./arena");
        const character = (
            usesClassTemplate ? buildArenaTemplate(idChar) : _.cloneDeep(vars.charactersPvP[idChar])
        ) as
            | PvPCharacterTemplate | undefined | null;

        if (!character) {
            throw new Error(`Plantilla PvP invalida: ${idChar}`);
        }

        const isAdminSummonedBot = Boolean(options?.adminSummonedBot);
        const targetLevel = Math.max(
            1,
            Math.min(
                balance.MAX_LEVEL,
                Math.floor(Number(options?.adminSummonedBot?.level ?? PVP_TEMPLATE_LEVEL) || PVP_TEMPLATE_LEVEL),
            ),
        );
        const entrenamiento = options?.entrenamiento;
        const isSyntheticBot = Boolean(options?.markAsBot || isAdminSummonedBot || entrenamiento?.esBot || isTeaserBot);
        const isPvpCharacter = options?.pvpChar ?? true;

        const baseAttrFuerza = 18 + vars.balanceRazas[character.idRaza].fuerza;
        const baseAttrAgilidad = 18 + vars.balanceRazas[character.idRaza].agilidad;
        const baseAttrInteligencia = 18 + vars.balanceRazas[character.idRaza].inteligencia;
        const baseAttrConstitucion = 18 + vars.balanceRazas[character.idRaza].constitucion;
        const maxHp = balance.getMaxHpForLevel(character.idClase, baseAttrConstitucion, targetLevel);
        const baseMaxMana = balance.getMaxManaForLevel(character.idClase, baseAttrInteligencia, targetLevel);
        const maxMana = options?.markAsBot ? Math.max(baseMaxMana, LOAD_BOT_MIN_MANA) : baseMaxMana;
        const minHit = balance.getMinHitForLevel(character.idClase, targetLevel);
        const maxHit = balance.getMaxHitForLevel(character.idClase, targetLevel);

        // El entrenamiento va en su propia copia de la arena, con el lugar que le dio arenaTraining.
        const arenaSpawn = isArena && !entrenamiento ? arena.pickSpawn() : null;
        const mapId = arenaSpawn ? arena.ensureArenaMap() : options?.spawn?.mapId || 272;
        const spawnX = arenaSpawn?.x || options?.spawn?.x || 77;
        const spawnY = arenaSpawn?.y || options?.spawn?.y || 48;

        ws.id = login.createId();

        if (options?.markAsBot) {
            if (!character.spells || typeof character.spells !== "object") {
                character.spells = {};
            }

            character.spells[LOAD_BOT_HASTE_SLOT] = {
                idSpell: LOAD_BOT_HASTE_SPELL_ID,
            };
        }

        const initialStrength = isAdminSummonedBot ? baseAttrFuerza * 2 : baseAttrFuerza;
        const initialAgility = isAdminSummonedBot ? baseAttrAgilidad * 2 : baseAttrAgilidad;
        const initialBuffStartedAt = isAdminSummonedBot ? Date.now() : 0;

        const newCharacter = {
            idAccount: idAccount,
            arenaFfa: isArena,
            arenaEntrenamiento: entrenamiento ?? null,
            pvpChar: isPvpCharacter,
            botLoad: isSyntheticBot,
            adminSummonedBot: isAdminSummonedBot,
            adminSummonedBotOwnerId: options?.adminSummonedBot?.ownerId,
            nameCharacter: nameCharacter,
            spawnMap: mapId,
            spawnPos: { x: spawnX, y: spawnY },
            idClase: character.idClase,
            map: mapId,
            posX: spawnX,
            posY: spawnY,
            gold: 0,
            idHead: character.idHead,
            idLastHead: 0,
            idLastBody: 0,
            idLastHelmet: 0,
            idLastWeapon: 0,
            idLastShield: 0,
            idHelmet: character.idHelmet,
            idWeapon: character.idWeapon,
            idShield: character.idShield,
            idBody: character.idBody,
            spellsAcertados: 0,
            spellsErrados: 0,
            hp: maxHp,
            maxHp,
            mana: maxMana,
            maxMana,
            sta: balance.getMaxStaForLevel(baseAttrConstitucion, targetLevel),
            maxSta: balance.getMaxStaForLevel(baseAttrConstitucion, targetLevel),
            hambre: 100,
            maxHambre: 100,
            sed: 100,
            maxSed: 100,
            idRaza: character.idRaza,
            idGenero: 1,
            muerto: 0,
            minHit,
            maxHit,
            attrFuerza: initialStrength,
            attrAgilidad: initialAgility,
            attrInteligencia: baseAttrInteligencia,
            attrConstitucion: baseAttrConstitucion,
            privileges: 0,
            countKilled: 0,
            countDie: 0,
            exp: 1,
            expNextLevel: balance.getLegacyExpNextLevelForLevel(targetLevel),
            level: targetLevel,
            ip: socket.getIp(ws),
            banned: null,
            dead: 0,
            criminal: 0,
            faction: "none",
            navegando: 0,
            npcMatados: 0,
            ciudadanosMatados: 0,
            criminalesMatados: 0,
            fianza: 0,
            puntosCanje: 0,
            puntosDonacion: 0,
            elo: 300,
            pClan: 0,
            homeMap: ULLA_MAP_ID,
            homeX: ULLA_POS_X,
            homeY: ULLA_POS_Y,
            factionTreachery: 0,
            factionScoreArmada: 0,
            factionScoreCaos: 0,
            factionRankArmada: 0,
            factionRankCaos: 0,
            factionRewardsArmada: 0,
            factionRewardsCaos: 0,
            connected: true,
            id: ws.id,
            pos: { x: spawnX, y: spawnY },
            heading: 2,
            pendingMoveQueue: [],
            pendingMoveTimerId: null,
            lastProcessedMoveId: 0,
            stateVersion: 0,
            ignoreMovementUntil: 0,
            nextWalkAt: 0,
            moveOffsetX: 0,
            moveOffsetY: 0,
            nextDialogAt: 0,
            nextMeleeAt: 0,
            nextRangeAt: 0,
            nextSpellAt: 0,
            nextSpellAfterMeleeAt: 0,
            nextMeleeAfterSpellAt: 0,
            nextUseItemAt: 0,
            nextUseItemAfterMeleeAt: 0,
            nextResyncPositionAt: 0,
            cooldownFuerza: initialBuffStartedAt,
            cooldownAgilidad: initialBuffStartedAt,
            cooldownInvisibleSpell: 0,
            invisibleSpell: false,
            hiddenSkill: false,
            hiddenSkillStartedAt: 0,
            hiddenSkillExpiresAt: 0,
            hiddenSkillCooldownUntil: 0,
            bkAttrFuerza: baseAttrFuerza,
            bkAttrAgilidad: baseAttrAgilidad,
            seguroActivado: true,
            seguroClanActivado: false,
            partyId: null,
            partyLeaderId: null,
            partyInvitationFrom: null,
            partyInvitationExpiresAt: 0,
            logoutRequestedAt: 0,
            logoutExpiresAt: 0,
            pvpMapChangeBlockedUntil: 0,
            disconnectOnDeath: false,
            cerrado: false,
            meditar: false,
            inmovilizado: 0,
            paralizado: 0,
            fxId: 0,
            frameFxCounter: 0,
            zonaSegura: 0,
            color: getFactionColor("none") ?? "#3333ff",
            clan: "",
            spell: { lanzados: 0, tiempoTotal: 0, startTimer: 0 },
            hit: { hits: 0, tiempoTotal: 0, startTimer: 0 },
            walk: { pasos: 0, tiempoTotal: 0, startTimer: 0 },
            useObj: { startTimer: 0, usos: 0, tiempoTotal: 0, adv: 0 },
            inv: character.inv,
            pasosGenerales: 0,
            spells: character.spells,
            summons: [],
            summonTargetNpcId: 0,
            idItemWeapon: character.idItemWeapon || 0,
            idItemBody: character.idItemBody || 0,
            idItemShield: character.idItemShield || 0,
            idItemHelmet: character.idItemHelmet || 0,
            idItemArrow: character.idItemArrow || 0,
            idItemRing: character.idItemRing || 0,
        };

        const normalizedEquipment = normalizeEquipmentStorage(
            newCharacter.inv,
            resolveEquipmentStorageSlot,
        );
        newCharacter.inv = normalizedEquipment.inventory;
        hydrateEquipmentState(newCharacter as unknown as StoredCharacter);

        require("./woaoProgress").hydrateUser(newCharacter);
        await require("./questWallet").hydrateQuestWallet(newCharacter);
        await require("./clanProgression").hydrateClanProgression(newCharacter);
        const skills = require("./skills");
        const skillValues = skills.ensureSkills(newCharacter) as number[];

        if (usesClassTemplate) {
            // Entrenado como un nivel 50 y con el bono del set sumado a la vida y al maná, igual que el login normal.
            for (const name of ARENA_SKILLS) {
                skillValues[skills.SKILLS[name] - 1] = ARENA_SKILL_VALUE;
            }
            // Sin puntos para repartir: el "+" del nivel no tiene sentido en la arena.
            Object.assign(newCharacter, { skillPts: 0 });
            game.refreshEquipmentVitals(newCharacter, false);
            newCharacter.hp = newCharacter.maxHp;
            newCharacter.mana = newCharacter.maxMana;
        }

        vars.personajes[ws.id] = newCharacter;

        vars.clients[ws.id] = ws;
        ws.bot = isSyntheticBot;
        ws.connectedAt = Date.now();
        ws.packetCount = 0;
        ws.packetCountNonPing = 0;
        ws.recentPacketIntervalsMs = [];
        ws.recentPacketTimestamps = [];
        ws.recentPacketTimestamps60s = [];
        ws.packetTypeCounts = {};
        ws.lastPacketAt = 0;
        ws.lastPacketIntervalMs = 0;
        ws.minPacketIntervalMs = 0;

        const fortressDeniedMessage = isAdminSummonedBot
            ? ""
            : require("./clanCastles").relocateFromFortressIfNeeded(newCharacter);
        const mapLevelDeniedMessage = isAdminSummonedBot
            ? ""
            : fortressDeniedMessage || relocateCharacterToUllaIfMapLevelDenied(newCharacter);

        relocateCharacterIfNeeded(ws);

        vars.mapData[vars.personajes[ws.id].map][vars.personajes[ws.id].pos.y][vars.personajes[ws.id].pos.x].id = ws.id;

        socket.withFlushGroup(ws, () => {
            handleProtocol.sendMyCharacter(newCharacter);
            socket.send(ws);
            require("./clanCastles").sendCastleState(ws);
            require("./quests").sendQuestState(String(ws.id), null);
            void require("./rankedArena").sendRankedState(String(ws.id));
            require("./bossEvents").sendState(ws);
            sendWelcomeConsoleMessage(ws);
            handleProtocol.console(
                `WOAO> Canje ${newCharacter.puntosCanje ?? 0} | ELO ${newCharacter.elo ?? 300} | /woao`,
                "#E69500",
                1,
                0,
                ws,
            );
            require("./diaEspecial").announceTo(String(ws.id));

            if (mapLevelDeniedMessage) {
                handleProtocol.console(mapLevelDeniedMessage, "white", 1, 0, ws);
            }

            game.setNewAreas(ws);
        });
        emitLoginWarpSound(ws);

        if (!isSyntheticBot) {
            funct.sendTelegramMessage(
                `[Servidor-PVP] Usuario ${newCharacter.nameCharacter} conectado en mapa ${vars.personajes[ws.id].map}.`,
            );

            vars.usuariosOnlinePvP++;

            funct.sendTelegramMessage(`[Servidor-PVP] Usuarios online: ${vars.usuariosOnlinePvP}`);
        }

        if (isArena) {
            arena.onConnected(ws.id);
            arena.sendState(ws.id);
        }

        funct.logOnlineRecord();
    };

    this.createId = function () {
        let unica = true;
        let id = 0;

        while (unica) {
            id = new Date().getTime();

            if (!vars.personajes[id] && !vars.npcs[id]) {
                unica = false;
            }
        }

        return id;
    };
}

module.exports = login;
