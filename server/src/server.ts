import type { GameApi } from "./game";
import type { HandleProtocolApi } from "./handleProtocol";
import type { NpcsApi } from "./npcs";
import type { PackageApi, PacketPayload } from "./package";
import type { ProtocolApi } from "./protocol";
import type { SocketApi } from "./socket";
import type {
    RuntimeCharacter,
    RuntimeCharacters,
    RuntimeClient,
    RuntimeConnectionRequest,
    RuntimeNpc,
    RuntimeNpcs,
} from "./types/runtime";
import { getClientById } from "./runtimeRegistry";
import * as safeZone from "./safeZone";

export {};
const config = require("./config");
const LOGOUT_CLOSING_MESSAGE = "[Servidor] Cerrando sesión...";
const UNSAFE_LOGOUT_DELAY_MS = 10000;
const RECENT_PACKET_INTERVAL_LIMIT = 300;
const RECENT_PACKET_PPS_WINDOW_MS = 5000;
const RECENT_PACKET_PPS_WINDOW_60S_MS = 60000;
const JAIL_TICK_MS = 60000;
const ENVIRONMENT_TICK_MS = 60000;
const JAIL_MAP = 66;
const JAIL_RELEASE_X = 75;
const JAIL_RELEASE_Y = 67;
const FLOOR_ITEM_SWEEP_INTERVAL_MS = 60 * 60 * 1000;
const FLOOR_ITEM_SWEEP_WARNING_MS = 60 * 1000;
const FLOOR_ITEM_SWEEP_CHECK_MS = 5000;
const DUPLICATE_IP_IDLE_TIMEOUT_MS = 60 * 1000;

function broadcastNpcSnapshot(game: GameApi, handleProtocol: HandleProtocolApi, npc: RuntimeNpc | undefined): void {
    if (!npc) {
        return;
    }

    game.loopAreaPos(npc.map, npc.pos, (target) => {
        const targetClient = getClientById(target.id);

        if (!targetClient) {
            return;
        }

        handleProtocol.sendNpc(npc as any);
        const socket = require("./socket") as SocketApi;
        socket.send(targetClient);
    });
}

function broadcastCharacterSnapshot(
    game: GameApi,
    handleProtocol: HandleProtocolApi,
    user: RuntimeCharacter | undefined,
): void {
    if (!user) {
        return;
    }

    game.loopAreaPos(user.map, user.pos, (target) => {
        if (target.id === user.id) {
            return;
        }

        const targetClient = getClientById(target.id);

        if (!targetClient) {
            return;
        }

        handleProtocol.sendCharacter(user as any, target.id);
        const socket = require("./socket") as SocketApi;
        socket.send(targetClient);
    });
}

type WSServer = {
    on: (event: "connection", listener: (client: RuntimeClient, request: RuntimeConnectionRequest) => void) => void;
};

type ServerCharacter = RuntimeCharacter & {
    meditar: boolean;
    mana: number;
    maxMana: number;
    cooldownFuerza: number;
    bkAttrFuerza: number;
    attrFuerza: number;
    cooldownAgilidad: number;
    bkAttrAgilidad: number;
    attrAgilidad: number;
    cooldownInvisibleSpell?: number;
    cerrado?: boolean;
    jailMinutes?: number;
};

type ServerNpc = RuntimeNpc & {
    movement: number;
    rute: unknown[];
};

let wsServer: WSServer | null = null;

function isInSafeZone(user: RuntimeCharacter | undefined) {
    if (!user) {
        return false;
    }

    return safeZone.isSafeZonePosition(user.map, user.pos);
}

function handleSocketClosed(ws: RuntimeClient) {
    if (typeof ws.id === "undefined") {
        return;
    }

    const user = (vars.personajes as RuntimeCharacters)[ws.id] as ServerCharacter | undefined;

    if (!user || user.cerrado) {
        socket.closePj(ws);
        return;
    }

    fishing.cancelFishing(ws.id, "La pesca se canceló al desconectarte.");

    if (user.dead || isInSafeZone(user)) {
        socket.closePj(ws);
        return;
    }

    socket.detachClient(ws.id);

    if (user.disconnectOnDeath) {
        return;
    }

    if (!user.logoutRequestedAt || !user.logoutExpiresAt || user.logoutExpiresAt <= Date.now()) {
        user.logoutRequestedAt = Date.now();
        user.logoutExpiresAt = user.logoutRequestedAt + UNSAFE_LOGOUT_DELAY_MS;
    }
}

function getConnectionIp(request: RuntimeConnectionRequest, ws: RuntimeClient): string | undefined {
    const realIp = request.headers?.["x-real-ip"];
    const realIpValue = Array.isArray(realIp) ? realIp[0] : realIp;

    if (realIpValue?.trim()) {
        return realIpValue.trim();
    }

    const cloudflareIp = request.headers?.["cf-connecting-ip"];
    const cloudflareIpValue = Array.isArray(cloudflareIp) ? cloudflareIp[0] : cloudflareIp;

    if (cloudflareIpValue?.trim()) {
        return cloudflareIpValue.trim();
    }

    const forwardedFor = request.headers?.["x-forwarded-for"];
    const forwardedValue = Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor;
    const forwardedIp = forwardedValue?.split(",")[0]?.trim();

    if (forwardedIp) {
        return forwardedIp;
    }

    return request.socket?.remoteAddress ?? ws._socket?.remoteAddress;
}

const http = require("http");
const WebSocketServer = require("ws").Server;
const httpServer = http.createServer(handleHttpRequest);

httpServer.listen(config.port);
wsServer = new WebSocketServer({
    server: httpServer,
}) as WSServer;

const loadMaps = require("./loadMaps");
const loadObjs = require("./loadObjs");
const loadBalance = require("./loadBalance");
const loadSpells = require("./loadSpells");
const loadCraftingRecipes = require("./loadCraftingRecipes");
const loadSmeltingRecipes = require("./loadSmeltingRecipes");
const funct = require("./functions");
const protocol = require("./protocol") as ProtocolApi;
const game = require("./game") as GameApi;
const fishing = require("./fishing");
const aggroState = require("./aggroState");
const harvesting = require("./harvesting");
const smelting = require("./smelting");
const socket = require("./socket") as SocketApi;
const vars = require("./vars");
const pkg = require("./package") as PackageApi;
const npcs = require("./npcs") as NpcsApi;
const runtimeTiming = require("./runtimeTiming");
const handleProtocol = require("./handleProtocol") as HandleProtocolApi;
const environment = require("./environment");
const summonRoom = require("./summonRoom");
const populationBots = require("./populationBots");
// Costo real medido en el tick del loop principal, para saber si hace falta
// bajar la cantidad de bots en vez de asumirlo a ciegas (ver plan de bots de poblacion).
const populationBotsTickSamplesMs: number[] = [];
setInterval(() => {
    if (populationBotsTickSamplesMs.length === 0 || !populationBots.isPopulationBotsEnabled()) {
        return;
    }
    const sorted = [...populationBotsTickSamplesMs].sort((a, b) => a - b);
    const avg = sorted.reduce((a, b) => a + b, 0) / sorted.length;
    const max = sorted[sorted.length - 1];
    const p95 = sorted[Math.floor(sorted.length * 0.95)];
    console.log(
        `[PERF population-bots] samples=${sorted.length} avgMs=${avg.toFixed(3)} p95Ms=${p95.toFixed(3)} maxMs=${max.toFixed(3)}`,
    );
    populationBotsTickSamplesMs.length = 0;
}, 60000);
const bossEvents = require("./bossEvents");
const woaoProgress = require("./woaoProgress");

function handleCreditDonationPoints(request: any, response: any) {
    if (request.headers.authorization !== vars.tokenAuth) {
        response.statusCode = 401;
        response.setHeader("Content-Type", "application/json; charset=utf-8");
        response.end(JSON.stringify({ error: "Unauthorized" }));
        return;
    }

    let rawBody = "";
    request.on("data", (chunk: Buffer) => {
        rawBody += chunk.toString("utf8");
    });

    request.on("end", () => {
        try {
            const body = JSON.parse(rawBody || "{}") as {
                characterId?: string;
                points?: number;
                message?: string;
            };
            const characterId = String(body.characterId ?? "");
            const points = Math.floor(Number(body.points ?? 0));
            const customMessage = typeof body.message === "string" ? body.message.trim().slice(0, 300) : "";

            if (!characterId || !Number.isFinite(points) || points <= 0) {
                response.statusCode = 400;
                response.setHeader("Content-Type", "application/json; charset=utf-8");
                response.end(JSON.stringify({ error: "characterId y points son requeridos" }));
                return;
            }

            const progress = woaoProgress.getProgress({ _id: characterId });
            progress.puntosDonacion = Number(progress.puntosDonacion ?? 0) + points;
            woaoProgress.saveProgress({ _id: characterId });

            // En memoria los personajes conectados se indexan por un id propio de
            // la sesión, no por el de la DB: hay que buscarlo.
            const onlineId = require("./donationShop").findOnlineIdByCharacterId(characterId);
            const onlineUser = onlineId ? vars.personajes[onlineId] : null;
            const client = onlineId ? vars.clients[onlineId] : null;
            if (onlineUser) {
                onlineUser.puntosDonacion = progress.puntosDonacion;
                if (client) {
                    handleProtocol.console(
                        customMessage || `¡Gracias por tu donación! Recibiste ${points} puntos de donación.`,
                        "#E69500",
                        1,
                        0,
                        client,
                    );
                    handleProtocol.sendMyCharacter(onlineUser);
                    socket.send(client);
                }
            }

            response.statusCode = 200;
            response.setHeader("Content-Type", "application/json; charset=utf-8");
            response.end(JSON.stringify({ ok: true, puntosDonacion: progress.puntosDonacion }));
        } catch (error) {
            response.statusCode = 500;
            response.setHeader("Content-Type", "application/json; charset=utf-8");
            response.end(JSON.stringify({ error: error instanceof Error ? error.message : "Unexpected error" }));
        }
    });
}

function readInternalJson(request: any, response: any, handler: (body: Record<string, unknown>) => { status: number; body: unknown }) {
    if (request.headers.authorization !== vars.tokenAuth) {
        response.statusCode = 401;
        response.setHeader("Content-Type", "application/json; charset=utf-8");
        response.end(JSON.stringify({ error: "Unauthorized" }));
        return;
    }

    let rawBody = "";
    request.on("data", (chunk: Buffer) => {
        rawBody += chunk.toString("utf8");
    });

    request.on("end", () => {
        let result: { status: number; body: unknown };
        try {
            result = handler(JSON.parse(rawBody || "{}") as Record<string, unknown>);
        } catch (error) {
            result = { status: 500, body: { error: error instanceof Error ? error.message : "Unexpected error" } };
        }

        response.statusCode = result.status;
        response.setHeader("Content-Type", "application/json; charset=utf-8");
        response.end(JSON.stringify(result.body));
    });
}

// Tienda de donaciones: cobro de diseños personalizados (lo llama la api al
// recibir el pedido) y entrega de objetos (cuando el staff entrega un diseño).
function handleChargeCustomDesign(request: any, response: any) {
    readInternalJson(request, response, (body) => {
        const characterId = String(body.characterId ?? "");
        const productId = String(body.productId ?? "");

        if (!characterId || !productId) {
            return { status: 400, body: { error: "characterId y productId son requeridos" } };
        }

        return require("./donationShop").chargeCustomDesign(characterId, productId, String(body.requestId ?? ""));
    });
}

function handleDeliverItem(request: any, response: any) {
    readInternalJson(request, response, (body) => {
        const characterId = String(body.characterId ?? "");
        const objIndex = Math.floor(Number(body.objIndex ?? 0));
        const amount = Math.floor(Number(body.amount ?? 1));

        if (!characterId || !Number.isFinite(objIndex) || objIndex <= 0) {
            return { status: 400, body: { error: "characterId y objIndex son requeridos" } };
        }

        // rarity opcional (0-3): para entregar un diseño o un premio con rareza fija.
        const rarity = Math.max(0, Math.min(3, Math.floor(Number(body.rarity ?? 0)) || 0));
        return require("./donationShop").deliverItem(characterId, objIndex, amount, String(body.reason ?? ""), rarity);
    });
}

function handleHttpRequest(request: any, response: any) {
    if (request.method === "POST" && request.url === "/internal/credit-donation-points") {
        handleCreditDonationPoints(request, response);
        return;
    }

    if (request.method === "POST" && request.url === "/internal/donation-shop/charge-design") {
        handleChargeCustomDesign(request, response);
        return;
    }

    if (request.method === "POST" && request.url === "/internal/deliver-item") {
        handleDeliverItem(request, response);
        return;
    }

    const isSummonRoomDebugEndpoint =
        request.url === "/debug/summon-room" || request.url === "/debug/summon-room/freeze-active-demon";

    if (config.isTestDeployment && isSummonRoomDebugEndpoint && request.method === "OPTIONS") {
        response.statusCode = 204;
        response.setHeader("Access-Control-Allow-Origin", "*");
        response.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
        response.setHeader("Access-Control-Allow-Headers", "Content-Type");
        response.end();
        return;
    }

    if (config.isTestDeployment && request.url === "/debug/summon-room/freeze-active-demon") {
        response.statusCode = 200;
        response.setHeader("Access-Control-Allow-Origin", "*");
        response.setHeader("Content-Type", "application/json; charset=utf-8");
        response.end(JSON.stringify(summonRoom.freezeActiveDemonForDebug()));
        return;
    }

    if (config.isTestDeployment && request.url === "/debug/summon-room") {
        response.statusCode = 200;
        response.setHeader("Access-Control-Allow-Origin", "*");
        response.setHeader("Content-Type", "application/json; charset=utf-8");
        response.end(JSON.stringify(summonRoom.getDebugSnapshot()));
        return;
    }

    // Entrenamiento de la arena: pasar al nivel pedido para probar (arenaTraining.setTrainingLevel).
    //   /debug/arena-bots/nivel?nivel=8&nombre=Cuenta
    if ((config.isTestDeployment || config.nodeEnv !== "production") && request.url?.startsWith("/debug/arena-bots/nivel")) {
        const url = new URL(request.url, "http://localhost");
        const cambiadas = require("./arenaTraining").setTrainingLevel(
            Number(url.searchParams.get("nivel") ?? 1) || 1,
            url.searchParams.get("nombre") ?? undefined,
        );
        response.statusCode = 200;
        response.setHeader("Content-Type", "application/json; charset=utf-8");
        response.end(JSON.stringify({ cambiadas }));
        return;
    }

    // Duelos de bot contra bot del entrenamiento de la arena, para medir la dificultad (arenaTraining.runBotDuel):
    //   /debug/arena-bots/duelo?a=1&na=10&b=3&nb=10&n=4&ms=90000
    if ((config.isTestDeployment || config.nodeEnv !== "production") && request.url?.startsWith("/debug/arena-bots/duelo")) {
        const url = new URL(request.url, "http://localhost");
        const numero = (name: string, fallback: number) => Number(url.searchParams.get(name) ?? fallback) || fallback;
        const veces = Math.min(20, numero("n", 1));
        const opciones = {
            claseA: numero("a", 1),
            nivelA: numero("na", 1),
            claseB: numero("b", 3),
            nivelB: numero("nb", 1),
            maxMs: Math.min(180_000, numero("ms", 90_000)),
        };
        void Promise.all(Array.from({ length: veces }, () => require("./arenaTraining").runBotDuel(opciones)))
            .then((resultados) => {
                response.statusCode = 200;
                response.setHeader("Content-Type", "application/json; charset=utf-8");
                response.end(JSON.stringify({ opciones, resultados }));
            })
            .catch((error) => {
                funct.dumpError(error);
                response.statusCode = 500;
                response.end(String(error));
            });
        return;
    }

    // Las escenas del teaser (teaser.ts), que arma la grabación (teaser/grabar.ts):
    //   /debug/teaser/escena?id=ciudad&jugador=Nombre, /debug/teaser/decir?bot=Nombre&texto=..., /debug/teaser/limpiar
    if (config.nodeEnv !== "production" && request.url?.startsWith("/debug/teaser/")) {
        const url = new URL(request.url, "http://localhost");
        void require("./teaser")
            .handleDebugRequest(url)
            .then((resultado: unknown) => {
                response.statusCode = 200;
                response.setHeader("Content-Type", "application/json; charset=utf-8");
                response.end(JSON.stringify(resultado));
            })
            .catch((error: unknown) => {
                funct.dumpError(error);
                response.statusCode = 500;
                response.end(String(error));
            });
        return;
    }

    if (config.isTestDeployment && request.url?.startsWith("/debug/population-bots")) {
        const url = new URL(request.url, "http://localhost");
        const action = url.searchParams.get("action");

        void (async () => {
            if (action === "spawn") {
                const count = Number(url.searchParams.get("count") ?? "0") || undefined;
                const spawned = await populationBots.spawnPopulationBots(count);
                populationBots.setPopulationBotsEnabled(true);
                response.statusCode = 200;
                response.setHeader("Content-Type", "application/json; charset=utf-8");
                response.end(JSON.stringify({ spawned }));
                return;
            }

            if (action === "attack") {
                const idParam = url.searchParams.get("id");
                const bot = idParam
                    ? (vars.personajes as Record<string, any>)[idParam]
                    : (Object.values(vars.personajes) as any[]).find((c) => c?.populationBot);

                if (!bot) {
                    response.statusCode = 404;
                    response.end(JSON.stringify({ error: "bot not found" }));
                    return;
                }

                const attackerNpc = (Object.values(vars.npcs) as any[]).find(
                    (npc) => npc?.map === bot.map && Number(npc?.hp ?? 0) > 0,
                );

                // Para probar de verdad la defensa hace falta que el "atacante"
                // este en rango - lo acercamos artificialmente solo para este test.
                const savedPos = attackerNpc ? { ...attackerNpc.pos } : null;
                if (attackerNpc) {
                    attackerNpc.pos = { x: bot.pos.x, y: bot.pos.y };
                }

                const before = { hp: bot.hp, mana: bot.mana, attackerNpcHp: attackerNpc?.hp };
                const racialPassives = require("./racialPassives") as typeof import("./racialPassives");
                racialPassives.applyIncomingHit(bot, 15, "melee", true, attackerNpc?.id);

                setTimeout(() => {
                    if (attackerNpc && savedPos) {
                        attackerNpc.pos = savedPos;
                    }
                }, 3000);

                response.statusCode = 200;
                response.setHeader("Content-Type", "application/json; charset=utf-8");
                response.end(
                    JSON.stringify({
                        botId: bot.id,
                        botName: bot.nameCharacter,
                        attackerNpcId: attackerNpc?.id ?? null,
                        attackerNpcName: attackerNpc?.nameCharacter ?? null,
                        before,
                        after: { hp: bot.hp, mana: bot.mana, attackerNpcHp: attackerNpc?.hp },
                    }),
                );
                return;
            }

            if (action === "off") {
                populationBots.setPopulationBotsEnabled(false);
            } else if (action === "on") {
                populationBots.setPopulationBotsEnabled(true);
            } else if (action === "clear") {
                populationBots.despawnAllPopulationBots();
                populationBots.setPopulationBotsEnabled(false);
            }

            const bots = (Object.values(vars.personajes) as any[])
                .filter((character) => character?.populationBot)
                .map((character) => ({
                    id: character.id,
                    name: character.nameCharacter,
                    map: character.map,
                    pos: character.pos,
                    hp: character.hp,
                    maxHp: character.maxHp,
                    dead: Boolean(character.dead),
                    waypoint: character.populationBotWaypoint,
                    lastAttackerId: character.lastAttackerId,
                }));

            response.statusCode = 200;
            response.setHeader("Content-Type", "application/json; charset=utf-8");
            response.end(
                JSON.stringify({
                    enabled: populationBots.isPopulationBotsEnabled(),
                    count: bots.length,
                    bots: action === "status" ? bots : undefined,
                }),
            );
        })();
        return;
    }

    response.statusCode = 404;
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.end(JSON.stringify({ error: "Not found" }));
}

const PACKET_TYPE_NAMES: Record<number, string> = {
    [pkg.serverPacketID.changeHeading]: "heading",
    [pkg.serverPacketID.click]: "click",
    [pkg.serverPacketID.useItemClick]: "useItemClick",
    [pkg.serverPacketID.equiparItem]: "equipItem",
    [pkg.serverPacketID.connectCharacter]: "connect",
    [pkg.serverPacketID.position]: "move",
    [pkg.serverPacketID.dialog]: "dialog",
    [pkg.serverPacketID.attackMele]: "melee",
    [pkg.serverPacketID.attackRange]: "range",
    [pkg.serverPacketID.attackSpell]: "spell",
    [pkg.serverPacketID.tirarItem]: "dropItem",
    [pkg.serverPacketID.agarrarItem]: "pickItem",
    [pkg.serverPacketID.buyItem]: "buyItem",
    [pkg.serverPacketID.sellItem]: "sellItem",
    [pkg.serverPacketID.resyncPosition]: "resync",
    [pkg.serverPacketID.changeSeguro]: "seguro",
    [pkg.serverPacketID.reorderSpell]: "reorderSpell",
    [pkg.serverPacketID.reorderInventoryItem]: "reorderInventory",
    [pkg.serverPacketID.toggleHiddenSkill]: "hiddenSkill",
    [pkg.serverPacketID.useItemU]: "useItemU",
    [pkg.serverPacketID.changeClanSeguro]: "clanSeguro",
    [pkg.serverPacketID.reorderBankItem]: "reorderBank",
    [pkg.serverPacketID.marketAction]: "marketAction",
    [pkg.serverPacketID.retosAction]: "retosAction",
};
let nextPlayerStatusTickAt = Date.now() + vars.timing.playerStatusTickMs;
let nextFloorItemSweepAt = Date.now() + FLOOR_ITEM_SWEEP_INTERVAL_MS;
let floorItemSweepWarningSent = false;

type DynamicScheduler = {
    reschedule: () => void;
};

const dynamicSchedulers: DynamicScheduler[] = [];

function createDynamicScheduler(getDelayMs: () => number, callback: () => void | Promise<void>) {
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const scheduleNext = () => {
        timeoutId = setTimeout(run, Math.max(1, Number(getDelayMs()) || 1));
    };

    const run = () => {
        Promise.resolve(callback())
            .catch((err) => {
                funct.dumpError(err);
            })
            .finally(() => {
                scheduleNext();
            });
    };

    const scheduler: DynamicScheduler = {
        reschedule() {
            if (timeoutId !== null) {
                clearTimeout(timeoutId);
            }

            scheduleNext();
        },
    };

    scheduler.reschedule();
    dynamicSchedulers.push(scheduler);
    return scheduler;
}

function rescheduleDynamicSchedulers() {
    nextPlayerStatusTickAt = Date.now() + vars.timing.playerStatusTickMs;

    for (const scheduler of dynamicSchedulers) {
        scheduler.reschedule();
    }
}

runtimeTiming.onRuntimeTimingChange(() => {
    rescheduleDynamicSchedulers();
});

function countActiveWorkerUsers() {
    let fishingUsers = 0;
    let miningUsers = 0;
    let woodcuttingUsers = 0;

    for (const idUser in vars.personajes as RuntimeCharacters) {
        const user = (vars.personajes as RuntimeCharacters)[idUser] as ServerCharacter | undefined;
        const client = vars.clients[idUser] as RuntimeClient | undefined;

        if (!user || user.cerrado || !client || socket.state(client) !== client.OPEN) {
            continue;
        }

        if (user.fishing?.active) {
            fishingUsers++;
        }

        if (user.harvesting?.active) {
            if (user.harvesting.skill === "mining") {
                miningUsers++;
            }

            if (user.harvesting.skill === "woodcutting") {
                woodcuttingUsers++;
            }
        }
    }

    return {
        fishingUsers,
        miningUsers,
        woodcuttingUsers,
    };
}

async function saveOnlineStatsSnapshot() {
    try {
        const pveUsers = Math.max(0, Number(vars.usuariosOnline) || 0);
        const pvpUsers = Math.max(0, Number(vars.usuariosOnlinePvP) || 0);
        const totalUsers = pveUsers + pvpUsers;
        const { fishingUsers, miningUsers, woodcuttingUsers } = countActiveWorkerUsers();

        await funct.fetchUrl("/internal/user-online-stats", {
            method: "POST",
            body: JSON.stringify({
                sampledAt: new Date().toISOString(),
                totalUsers,
                pveUsers,
                pvpUsers,
                fishingUsers,
                miningUsers,
                woodcuttingUsers,
            }),
            headers: {
                "Content-Type": "application/json",
                Authorization: vars.tokenAuth,
            },
        });
    } catch (err) {
        funct.dumpError(err);
    }
}

async function processFloorItemSweepTick(now: number) {
    if (!floorItemSweepWarningSent && now >= nextFloorItemSweepAt - FLOOR_ITEM_SWEEP_WARNING_MS) {
        floorItemSweepWarningSent = true;
        handleProtocol.consoleToAll("[Servidor] En 1 minuto se limpiaran los items del piso.", "#E69500", 1, 0);
    }

    if (now < nextFloorItemSweepAt) {
        return;
    }

    await game.cleanupDroppedFloorItems();

    do {
        nextFloorItemSweepAt += FLOOR_ITEM_SWEEP_INTERVAL_MS;
    } while (nextFloorItemSweepAt <= now);

    floorItemSweepWarningSent = false;
}

function trackClientActivity(ws: RuntimeClient, packageID: number) {
    const now = Date.now();
    const isPingPacket = packageID === pkg.serverPacketID.ping;

    ws.packetCount = Number(ws.packetCount ?? 0) + 1;

    if (isPingPacket) {
        return;
    }

    const previousPacketAt = Number(ws.lastPacketAt ?? 0);
    const recentPacketTimestamps = Array.isArray(ws.recentPacketTimestamps) ? ws.recentPacketTimestamps : [];
    const recentPacketTimestamps60s = Array.isArray(ws.recentPacketTimestamps60s) ? ws.recentPacketTimestamps60s : [];
    const packetTypeCounts =
        typeof ws.packetTypeCounts === "object" && ws.packetTypeCounts !== null ? ws.packetTypeCounts : {};
    const packetTypeName = PACKET_TYPE_NAMES[packageID] ?? `packet-${packageID}`;

    ws.packetCountNonPing = Number(ws.packetCountNonPing ?? 0) + 1;
    recentPacketTimestamps.push(now);
    recentPacketTimestamps60s.push(now);
    packetTypeCounts[packetTypeName] = Number(packetTypeCounts[packetTypeName] ?? 0) + 1;

    while (recentPacketTimestamps.length > 0 && now - recentPacketTimestamps[0] > RECENT_PACKET_PPS_WINDOW_MS) {
        recentPacketTimestamps.shift();
    }

    ws.recentPacketTimestamps = recentPacketTimestamps;

    while (
        recentPacketTimestamps60s.length > 0 &&
        now - recentPacketTimestamps60s[0] > RECENT_PACKET_PPS_WINDOW_60S_MS
    ) {
        recentPacketTimestamps60s.shift();
    }

    ws.recentPacketTimestamps60s = recentPacketTimestamps60s;
    ws.packetTypeCounts = packetTypeCounts;

    if (previousPacketAt > 0) {
        const intervalMs = Math.max(0, now - previousPacketAt);
        const recentPacketIntervalsMs = Array.isArray(ws.recentPacketIntervalsMs) ? ws.recentPacketIntervalsMs : [];

        recentPacketIntervalsMs.push(intervalMs);

        while (recentPacketIntervalsMs.length > RECENT_PACKET_INTERVAL_LIMIT) {
            recentPacketIntervalsMs.shift();
        }

        ws.recentPacketIntervalsMs = recentPacketIntervalsMs;

        ws.lastPacketIntervalMs = intervalMs;
        ws.minPacketIntervalMs =
            typeof ws.minPacketIntervalMs === "number" ? Math.min(ws.minPacketIntervalMs, intervalMs) : intervalMs;
    }

    ws.lastPacketAt = now;
    ws.lastActivityAt = now;
}

(async () => {
    const startInitialize = Date.now();

    await runtimeTiming.loadRuntimeTimingConfig();

    if (config.resetConnectedCharactersOnStartup) {
        const resetCharactersResponse = (await funct.fetchUrl("/internal/characters/reset-connected", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: vars.tokenAuth,
            },
        })) as { updated: number };

        console.log(
            `[Servidor] Personajes marcados como desconectados al iniciar: ${resetCharactersResponse.updated}.`,
        );
    }

    const LoadMaps = new loadMaps();
    const LoadObjs = new loadObjs();
    const LoadBalance = new loadBalance();
    const LoadSpells = new loadSpells();
    const LoadCraftingRecipes = new loadCraftingRecipes();
    const LoadSmeltingRecipes = new loadSmeltingRecipes();

    await Promise.all([
        LoadMaps.initialize(),
        LoadObjs.initialize(),
        LoadBalance.initialize(),
        LoadSpells.initialize(),
        LoadCraftingRecipes.initialize(),
        LoadSmeltingRecipes.initialize(),
    ]);

    const craftingValidation = require("./craftingRecipes").validateCraftingRecipesAgainstObjects(vars.datObj);
    if (craftingValidation.length > 0) {
        console.warn(`[Crafting] ${craftingValidation.length} referencias invalidas detectadas.`);
        for (const problem of craftingValidation.slice(0, 20)) {
            console.warn(`[Crafting] ${problem}`);
        }
    }

    require("./quests").initialize();
    require("./questWallet").initializeQuestRewards();
    require("./eventRewards").initializeEventRewards();
    require("./mounts").initialize();
    require("./bloodCastle").initialize();
    require("./huntersGame").initialize();
    require("./tournamentAuto").initialize();
    require("./rankedArena").initialize();
    require("./cityConquest").initialize();
    require("./clanMeta").initialize();
    require("./clanCastles").initialize();
    require("./factionWars").initialize();
    require("./arena").initialize();
    require("./diaEspecial").initialize();
    require("./bossEvents").initialize();
    require("./mountEggDrops").initialize();

    vars.serverReady = true;
    const endInitialize = Date.now() - startInitialize;
    const textInitializeServer = `[Servidor] Iniciado en ${endInitialize}ms.`;

    funct.sendTelegramMessage(textInitializeServer);

    console.log(textInitializeServer);
})();

wsServer?.on("connection", function (ws: RuntimeClient, request: RuntimeConnectionRequest) {
    ws.clientIp = getConnectionIp(request, ws);

    ws.on("message", function (data: unknown) {
        try {
            if (!require("./serverStartupGate").acceptGameMessage(ws, vars.serverReady)) {
                return;
            }

            pkg.setData(data as PacketPayload);
            const packageID = pkg.getPackageID();

            trackClientActivity(ws, packageID);

            protocol.handleData(ws, packageID);
        } catch (err) {
            funct.dumpError(err);
        }
    });

    ws.on("close", function () {
        try {
            handleSocketClosed(ws);
        } catch (err) {
            funct.dumpError(err);
        }
    });
});

// Ceguera y estupidez duran 10 s desde que entraron (se apagan en processPlayerStatusTick).
const AFFLICTION_DURATION_MS = 10000;

/**
 * Veneno, ceguera y estupidez del personaje para los íconos de estado del HUD: se manda solo cuando
 * alguno se prende o se apaga, así cubre todos los caminos que los aplican o los curan.
 */
function sendAfflictionStateIfChanged(idUser: string, user: ServerCharacter, now: number) {
    const venenoDmg = user.dead ? 0 : Math.max(0, Number(user.envenenado ?? 0));
    const remaining = (flag: unknown, since: unknown) =>
        !user.dead && Number(flag ?? 0) > 0
            ? Math.max(0, AFFLICTION_DURATION_MS - (now - Number(since ?? 0)))
            : 0;
    const cegueraMs = remaining(user.ceguera, user.cooldownCeguera);
    const estupidezMs = remaining(user.estupidez, user.cooldownEstupidez);
    const frio = user.dead ? 0 : Number(user.coldExposure ?? 0);
    const signature = `${venenoDmg}|${Number(user.cooldownCeguera ?? 0) * Number(cegueraMs > 0)}|${
        Number(user.cooldownEstupidez ?? 0) * Number(estupidezMs > 0)
    }|${frio}`;

    if (user.afflictionStateSent === signature) {
        return;
    }

    // Al entrar sano no hace falta avisar nada.
    if (user.afflictionStateSent === undefined && signature === "0|0|0|0") {
        user.afflictionStateSent = signature;
        return;
    }

    const client = getClientById(idUser);
    if (!client) {
        return;
    }

    user.afflictionStateSent = signature;
    handleProtocol.afflictionState({ venenoDmg, cegueraMs, estupidezMs, frio }, client);
}

function processPlayerStatusTick(now: number) {
    for (const idUser in vars.personajes as RuntimeCharacters) {
        const user = (vars.personajes as RuntimeCharacters)[idUser] as ServerCharacter | undefined;

        if (!user) {
            continue;
        }

        // Vida y maná con equipo: cubre ítems que se pierden o desequipan por otros caminos.
        game.refreshEquipmentVitals(user);

        if (Number(user.envenenado ?? 0) > 0 && !user.dead) {
            const lastPoisonTick = Number(user.cooldownVeneno ?? 0);
            if (lastPoisonTick <= 0 || now - lastPoisonTick >= 3000) {
                user.cooldownVeneno = now;
                user.hp = Math.max(0, Number(user.hp ?? 0) - Number(user.envenenado));
                const poisonClient = getClientById(idUser);
                if (poisonClient) {
                    handleProtocol.console(
                        "Estás envenenado, si no te curas morirás.",
                        "red",
                        1,
                        0,
                        poisonClient,
                    );
                    handleProtocol.updateHP(user.hp, poisonClient);
                }
                if (user.hp <= 0) {
                    user.envenenado = 0;
                    user.cooldownVeneno = 0;
                    game.putBodyAndHeadDead(idUser);
                    void game.tirarItemsUser(idUser);
                }
            }
        }

        if (Number(user.ceguera ?? 0) > 0 && now - Number(user.cooldownCeguera ?? 0) >= 10000) {
            user.ceguera = 0;
            user.cooldownCeguera = 0;
        }

        if (Number(user.estupidez ?? 0) > 0 && now - Number(user.cooldownEstupidez ?? 0) >= 10000) {
            user.estupidez = 0;
            user.cooldownEstupidez = 0;
        }

        sendAfflictionStateIfChanged(idUser, user, now);

        if (Number(user.protec ?? 0) > 0 && now - Number(user.cooldownProtec ?? 0) >= Number(user.protec) * 10000) {
            user.protec = 0;
            user.cooldownProtec = 0;
        }

        if (Number(user.cooldownMorph ?? 0) > 0 && now - Number(user.cooldownMorph ?? 0) >= 60000) {
            if (Number(user.morphBody ?? 0) > 0 && !user.dead && !user.mounted && !user.navegando) {
                user.idBody = user.morphBody;
                game.loopAreaPos(user.map, user.pos, (target: { id?: string | number }) => {
                    const targetClient = getClientById(target.id);
                    if (targetClient) {
                        handleProtocol.changeBody(idUser, targetClient);
                    }
                });
            }
            user.morphBody = 0;
            user.cooldownMorph = 0;
        }

        if (user.meditar && user.mana < user.maxMana) {
            game.meditar(idUser);
        }

        if (user.cooldownFuerza > 0 && now - user.cooldownFuerza > vars.timing.statusDurations.fuerzaAgilidadBuffMs) {
            user.attrFuerza = user.bkAttrFuerza;
            user.cooldownFuerza = 0;
            const client = getClientById(idUser);

            if (client) {
                handleProtocol.updateFuerza(user.attrFuerza, 0, client);
            }
        }

        if (
            user.cooldownAgilidad > 0 &&
            now - user.cooldownAgilidad > vars.timing.statusDurations.fuerzaAgilidadBuffMs
        ) {
            user.attrAgilidad = user.bkAttrAgilidad;
            user.cooldownAgilidad = 0;
            const client = getClientById(idUser);

            if (client) {
                handleProtocol.updateAgilidad(user.attrAgilidad, 0, client);
            }
        }

        if (
            user.invisibleSpell &&
            (user.cooldownInvisibleSpell ?? 0) > 0 &&
            now - (user.cooldownInvisibleSpell ?? 0) > vars.timing.statusDurations.invisibilitySpellMs
        ) {
            game.setSpellInvisibility(idUser, false);
        }

        if (user.hiddenSkill && (user.hiddenSkillExpiresAt ?? 0) > 0 && now >= (user.hiddenSkillExpiresAt ?? 0)) {
            game.setHiddenSkill(idUser, false);
        }

        const statusClient = getClientById(idUser);
        game.tickSurvivalVitals(user, now, statusClient);
    }
}

function processCrowdControlTick(now: number) {
    for (const idUser in vars.personajes as RuntimeCharacters) {
        const user = (vars.personajes as RuntimeCharacters)[idUser] as ServerCharacter | undefined;

        if (!user) {
            continue;
        }

        if (Number(user.challengeLockedUntil ?? 0) > now) {
            if (!user.inmovilizado || user.paralizado) {
                user.inmovilizado = 1;
                user.paralizado = 0;
                user.cooldownParalizado = now;

                const challengeClient = getClientById(idUser);

                if (challengeClient) {
                    handleProtocol.inmo(idUser, 1, challengeClient);
                }
                broadcastCharacterSnapshot(game, handleProtocol, user);
            }

            continue;
        }

        const cooldownParalizado = user?.cooldownParalizado;

        if (typeof cooldownParalizado !== "number" || (!user.inmovilizado && !user.paralizado)) {
            continue;
        }

        if (now - cooldownParalizado < vars.timing.statusDurations.crowdControlUserMs) {
            continue;
        }

        user.inmovilizado = 0;
        user.paralizado = 0;
        user.cooldownParalizado = 0;

        const client = getClientById(idUser);

        if (client) {
            handleProtocol.inmo(idUser, 0, client);
        }
        broadcastCharacterSnapshot(game, handleProtocol, user);
    }

    for (const idNpc in vars.npcs as RuntimeNpcs) {
        const npc = (vars.npcs as RuntimeNpcs)[idNpc] as ServerNpc | undefined;

        const cooldownParalizado = npc?.cooldownParalizado;

        if (!npc || typeof cooldownParalizado !== "number" || (!npc.inmovilizado && !npc.paralizado)) {
            continue;
        }

        if (require("./npcPowers").tryBreakParalysis(npc)) {
            broadcastNpcSnapshot(game, handleProtocol, npc);
            continue;
        }

        if (now - cooldownParalizado < vars.timing.statusDurations.crowdControlNpcMs) {
            continue;
        }

        npc.inmovilizado = 0;
        npc.paralizado = 0;
        npc.cooldownParalizado = 0;
        broadcastNpcSnapshot(game, handleProtocol, npc);
    }
}

function processActionCooldownTick(now: number) {
    for (const idUser in vars.personajes as RuntimeCharacters) {
        const user = (vars.personajes as RuntimeCharacters)[idUser] as ServerCharacter | undefined;

        if (!user) {
            continue;
        }

        const nextDialogAt = user.nextDialogAt ?? 0;
        const nextMeleeAt = user.nextMeleeAt ?? 0;
        const nextRangeAt = user.nextRangeAt ?? 0;
        const nextSpellAt = user.nextSpellAt ?? 0;
        const nextSpellAfterMeleeAt = user.nextSpellAfterMeleeAt ?? 0;
        const nextMeleeAfterSpellAt = user.nextMeleeAfterSpellAt ?? 0;
        const nextUseItemAt = user.nextUseItemAt ?? 0;
        const nextUseItemAfterMeleeAt = user.nextUseItemAfterMeleeAt ?? 0;

        if (nextDialogAt > 0 && now >= nextDialogAt) {
            user.nextDialogAt = 0;
        }

        if (nextMeleeAt > 0 && now >= nextMeleeAt) {
            user.nextMeleeAt = 0;
        }

        if (nextRangeAt > 0 && now >= nextRangeAt) {
            user.nextRangeAt = 0;
        }

        if (nextSpellAt > 0 && now >= nextSpellAt) {
            user.nextSpellAt = 0;
        }

        if (nextSpellAfterMeleeAt > 0 && now >= nextSpellAfterMeleeAt) {
            user.nextSpellAfterMeleeAt = 0;
        }

        if (nextMeleeAfterSpellAt > 0 && now >= nextMeleeAfterSpellAt) {
            user.nextMeleeAfterSpellAt = 0;
        }

        if (nextUseItemAt > 0 && now >= nextUseItemAt) {
            user.nextUseItemAt = 0;
        }

        if (nextUseItemAfterMeleeAt > 0 && now >= nextUseItemAfterMeleeAt) {
            user.nextUseItemAfterMeleeAt = 0;
        }
    }
}

function processIdleCharactersTick(now: number) {
    const idleCharacterTimeoutMs = vars.timing.idleCharacterTimeoutMs as number;

    if (idleCharacterTimeoutMs <= 0) {
        return;
    }

    const penalizedClientIds = getDuplicateIpIdlePenalizedClientIds();

    for (const idUser in vars.clients) {
        const client = vars.clients[idUser] as RuntimeClient | undefined;
        const user = (vars.personajes as RuntimeCharacters)[idUser] as ServerCharacter | undefined;

        if (!client || !user || user.cerrado) {
            continue;
        }

        if (user.adminSummonedBot) {
            client.lastActivityAt = now;
            continue;
        }

        if (user.fishing?.active || user.harvesting?.active || user.smelting?.active) {
            client.lastActivityAt = now;
            continue;
        }

        if (typeof client.lastActivityAt !== "number") {
            client.lastActivityAt = now;
            continue;
        }

        const isDuplicateIpScout = penalizedClientIds.has(idUser);
        const effectiveIdleTimeoutMs = isDuplicateIpScout ? DUPLICATE_IP_IDLE_TIMEOUT_MS : idleCharacterTimeoutMs;
        const idleReferenceAt = isDuplicateIpScout
            ? getScoutIdleReferenceAt(client, user)
            : Number(client.lastActivityAt ?? now);

        if (now - idleReferenceAt < effectiveIdleTimeoutMs) {
            continue;
        }

        handleProtocol.console("Desconectado por inactividad.", "white", 0, 0, client);

        funct.sendTelegramMessage(`[Servidor] Usuario ${user.nameCharacter} desconectado por inactividad.`);

        game.closeForce(idUser);
    }
}

function getScoutIdleReferenceAt(client: RuntimeClient, user: ServerCharacter): number {
    const lastMovedAt = Number(user.lastMovementActivityAt ?? 0);
    const lastCombatActivityAt = Number(user.lastCombatActivityAt ?? 0);

    if (lastCombatActivityAt > 0 && lastCombatActivityAt > lastMovedAt) {
        return lastCombatActivityAt;
    }

    if (lastMovedAt > 0) {
        return lastMovedAt;
    }

    return Number(client.connectedAt ?? Date.now());
}

function getDuplicateIpIdlePenalizedClientIds(): Set<string> {
    const penalizedClientIds = new Set<string>();
    const clientsByIp = new Map<
        string,
        {
            idUser: string;
            connectedAt: number;
            miningActive: boolean;
        }[]
    >();

    for (const idUser in vars.clients) {
        const client = vars.clients[idUser] as RuntimeClient | undefined;
        const user = (vars.personajes as RuntimeCharacters)[idUser] as ServerCharacter | undefined;

        if (!client || !user || user.cerrado) {
            continue;
        }

        const clientIp = socket.getIp(client);

        if (!clientIp) {
            continue;
        }

        const clientsForIp = clientsByIp.get(clientIp) ?? [];

        clientsForIp.push({
            idUser,
            connectedAt: Number(client.connectedAt ?? 0),
            miningActive: Boolean(user.harvesting?.active && user.harvesting?.skill === "mining"),
        });
        clientsByIp.set(clientIp, clientsForIp);
    }

    for (const clientsForIp of clientsByIp.values()) {
        if (clientsForIp.length < 2) {
            continue;
        }

        const hasActiveMiner = clientsForIp.some((entry) => entry.miningActive);

        if (!hasActiveMiner) {
            continue;
        }

        for (const entry of clientsForIp) {
            if (!entry.miningActive) {
                penalizedClientIds.add(entry.idUser);
            }
        }
    }

    return penalizedClientIds;
}

function processPendingLogoutTick(now: number) {
    for (const idUser in vars.personajes as RuntimeCharacters) {
        const user = (vars.personajes as RuntimeCharacters)[idUser] as ServerCharacter | undefined;

        if (!user || user.cerrado) {
            continue;
        }

        if (!user.logoutExpiresAt || user.logoutExpiresAt > now) {
            continue;
        }

        user.logoutRequestedAt = 0;
        user.logoutExpiresAt = 0;

        const client = vars.clients[idUser] as RuntimeClient | undefined;

        if (client) {
            handleProtocol.console(LOGOUT_CLOSING_MESSAGE, "#E69500", 0, 0, client);
        }

        game.closeForce(idUser);
    }
}

async function processJailTick() {
    for (const idUser in vars.personajes as RuntimeCharacters) {
        const user = (vars.personajes as RuntimeCharacters)[idUser] as ServerCharacter | undefined;

        if (!user || user.cerrado || Number(user.jailMinutes ?? 0) <= 0 || user.dead) {
            continue;
        }

        const client = getClientById(idUser);

        if (!client || socket.state(client) !== client.OPEN) {
            continue;
        }

        user.jailMinutes = Math.max(0, Number(user.jailMinutes ?? 0) - 1);

        if (user.jailMinutes <= 0) {
            user.jailReason = null;
            game.forceDismount(idUser);
            game.telep(client, JAIL_MAP, JAIL_RELEASE_X, JAIL_RELEASE_Y, "jail.release");
            handleProtocol.console("Has sido liberado.", "#E69500", 1, 0, client);
        } else {
            handleProtocol.console(
                `Te restan ${user.jailMinutes} minuto${user.jailMinutes === 1 ? "" : "s"} de carcel.`,
                "white",
                0,
                0,
                client,
            );
        }

        await game.persistCharacterSnapshot(user, { connected: true });
    }
}

function processEnvironmentTick() {
    environment.tickEnvironment();
    sendEnvironmentUpdates();
}

// El clima, la estación y el momento del día de cada jugador, solo si cambió desde lo último que se le mandó. Corre en
// el chequeo de estados (cada 500 ms) para que al cambiar de mapa, o al fijarlo un GM, llegue enseguida.
function sendEnvironmentUpdates() {
    for (const idUser in vars.personajes as RuntimeCharacters) {
        const user = (vars.personajes as RuntimeCharacters)[idUser] as ServerCharacter | undefined;

        if (!user || !user.map) {
            continue;
        }

        const client = getClientById(idUser);

        if (!client || socket.state(client) !== client.OPEN) {
            continue;
        }

        const payload = environment.getEnvironmentForMap(user.map);
        require("./worldBosses").alCambiarDeMapa(user);
        const signature = `${payload.mapId}:${payload.season}:${payload.dayPhase}:${payload.weather}:${payload.temperatureC}`;

        // No mandamos el paquete si para este jugador no cambió nada desde la
        // última vez (mismo mapa, mismo clima/hora/temperatura): casi nunca hay
        // novedad, así que esto evita tráfico de más.
        if (user.lastSentEnvironmentSignature === signature) {
            continue;
        }

        user.lastSentEnvironmentSignature = signature;
        handleProtocol.environmentUpdate(payload, client);
    }
}

//Limpio los personajes cerrados
createDynamicScheduler(
    () => vars.timing.cleanupClosedCharactersMs,
    function () {
        for (const idUser in vars.personajes as RuntimeCharacters) {
            const user = (vars.personajes as RuntimeCharacters)[idUser] as ServerCharacter | undefined;

            if (user?.cerrado) {
                delete vars.personajes[idUser];
            }
        }
    },
);

//TaskManager 60 ticks por segundo

createDynamicScheduler(
    () => vars.timing.gameplayTickMs,
    function () {
        const now = Date.now();

        processCrowdControlTick(now);
        processActionCooldownTick(now);
        game.processAdminSummonedBotTick(now);
        game.processBleedTick(now);
        game.processElementalTick(now);
        const populationBotsTickStart = process.hrtime.bigint();
        populationBots.processPopulationBotTick(now);
        populationBotsTickSamplesMs.push(Number(process.hrtime.bigint() - populationBotsTickStart) / 1e6);
        require("./arenaTraining").tick(now);
        require("./trainingDummies").tick(now);
        require("./teaser").tick(now);

        if (now >= nextPlayerStatusTickAt) {
            processPlayerStatusTick(now);
            sendEnvironmentUpdates();
            protocol.refreshTargetFrames();
            nextPlayerStatusTickAt = now + vars.timing.playerStatusTickMs;
        }

        fishing.processTick(now);
        harvesting.processTick(now);
        smelting.processTick(now);
        summonRoom.tickSummonRoom();
        npcs.processPendingMovements();
        aggroState.tickAggroState(now);
        protocol.processPendingMovements();
        processPendingLogoutTick(now);
    },
);

createDynamicScheduler(
    () => 1000,
    function () {
        bossEvents.tick();
    },
);

createDynamicScheduler(
    () => vars.timing.worldSaveMs,
    function () {
        game.worldSave(() => {});
    },
);

createDynamicScheduler(
    () => vars.timing.idleCharacterSweepMs,
    function () {
        processIdleCharactersTick(Date.now());
    },
);

createDynamicScheduler(
    () => vars.timing.onlineStatsSnapshotMs,
    function () {
        void saveOnlineStatsSnapshot();
    },
);

createDynamicScheduler(
    () => JAIL_TICK_MS,
    function () {
        return processJailTick();
    },
);

createDynamicScheduler(
    () => ENVIRONMENT_TICK_MS,
    function () {
        processEnvironmentTick();
    },
);

createDynamicScheduler(
    () => FLOOR_ITEM_SWEEP_CHECK_MS,
    function () {
        return processFloorItemSweepTick(Date.now());
    },
);

void saveOnlineStatsSnapshot();
