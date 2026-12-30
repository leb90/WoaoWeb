import crypto from "crypto";
import express from "express";
import { z } from "zod";
import config from "./config";
import pool from "./db";
import { initializeQuestWallet, mutateQuestWallet } from "./repositories/questWallets";
import { donateClanQuestPoints, upgradeClan, importClanProgression } from "./repositories/clanProgression";
import { registerEventRun, grantEventReward } from "./repositories/eventRewards";
import { requireAuth } from "./middleware/auth";
import { DONATION_PACKAGES, getDonationPackage } from "./lib/donationPackages";
import { WORLD_CLOSED_MESSAGE } from "./lib/worldAccess";
import {
    createCheckoutPreference,
    getPayment,
    isMercadoPagoConfigured,
    usdToArs,
} from "./lib/mercadopago";
import {
    chargeCustomDesign,
    creditDonationPoints,
} from "./lib/gameServerClient";
import { decodeImageDataUrl, type DecodedImage } from "./lib/imageDataUrl";
import {
    CUSTOM_DESIGN_LIST_FILTERS,
    createAwaitingPaymentCustomDesign,
    deleteAwaitingPaymentCustomDesign,
    deliverCustomDesign,
    getCustomDesignImage,
    listCustomDesigns,
    listCustomDesignsForCharacter,
    markCustomDesignPaid,
    rejectCustomDesign,
    startCustomDesign,
    type CustomDesignListFilter,
    type CustomDesignTransitionResult,
} from "./repositories/customDesigns";
import type { PublicAuthSessionWithSelection } from "./types";
import {
    claimDonationPaymentForCredit,
    createPendingDonationPayment,
    findDonationPaymentByOrderId,
    markDonationPaymentCredited,
    releaseDonationPaymentClaim,
    updateDonationPaymentStatus,
} from "./repositories/donations";
import {
    BUG_REPORT_LIST_FILTERS,
    BUG_REPORT_STATUSES,
    createBugReport,
    createBugReportSchema,
    deleteBugReport,
    listBugReports,
    updateBugReportStatus,
    type BugReportListFilter,
} from "./repositories/bugReports";
import {
    createGmTicket,
    getGmTicket,
    listGmTickets,
    resolveGmTicket,
} from "./repositories/gmTickets";
import {
    confirmPasswordReset,
    consumeGameTicket,
    createCharacterForSession,
    createGameTicket,
    changeCharacterLookForSession,
    deleteCharacterForSession,
    getPasswordResetStatus,
    getPublicSessionByToken,
    loginAccount,
    logoutSession,
    registerAccount,
    requestPasswordReset,
    selectSessionCharacter,
} from "./repositories/auth";
import {
    getCharacterSettingsBySessionToken,
    saveCharacterSettingsBySessionToken,
} from "./repositories/characterSettings";
import {
    acceptClanRequest,
    createClan,
    createClanRequest,
    deleteClan,
    getCharacterClanSummary,
    getClanDetailsForCharacter,
    kickClanMember,
    leaveClan,
    listClansForCharacter,
    rejectClanRequest,
    setClanMemberRole,
    transferClanLeadership,
} from "./repositories/clans";
import {
    awardDueCastleClanPoints,
    captureClanCastle,
    transferClanPointForPvp,
} from "./repositories/clanPoints";
import {
    createArenaGameTicket,
    getArenaOverview,
    saveArenaState,
    saveArenaTrainingResults,
} from "./repositories/arenas";
import {
    banCharacterByName,
    banIpByCharacterName,
    claimCharacterConnection,
    getCharacterByAccountAndEmail,
    jailCharacterByName,
    listCharacterRanking,
    patchCharacter,
    patchCharacterBankItems,
    patchCharacterCraftingRecipes,
    patchCharacterItems,
    patchCharacterSpells,
    patchCharacterStorage,
    releaseCharacterConnection,
    resetAllCharactersConnectedStatus,
    unbanCharacterByName,
    unbanIpByCharacterName,
} from "./repositories/characters";
import {
    getAccountVault,
    getClanVault,
    syncAccountVault,
    syncClanVault,
} from "./repositories/vaults";
import {
    buyMarketListing,
    cancelMarketListing,
    claimMarket,
    createMarketListing,
    getMarketClaims,
    listMarketListings,
} from "./repositories/market";
import {
    buyoutAuction,
    cancelAuctionListing,
    claimAuctionReward,
    createAuctionListing,
    listAuctionHouseState,
    markAuctionMailRead,
    placeAuctionBid,
} from "./repositories/auctionHouse";
import {
    getGameNpcById,
    listGameNpcChangesSince,
    listGameNpcs,
    upsertGameNpc,
} from "./repositories/gameNpcs";
import {
    getGameObjectById,
    listGameObjectChangesSince,
    listGameObjects,
    upsertGameObject,
} from "./repositories/gameObjects";
import {
    getGameBalance,
    listGameBalanceChangesSince,
    upsertGameBalance,
} from "./repositories/gameBalance";
import {
    getGameCraftingRecipeById,
    listGameCraftingRecipeChangesSince,
    deleteGameCraftingRecipe,
    listGameCraftingRecipes,
    upsertGameCraftingRecipe,
} from "./repositories/gameCraftingRecipes";
import {
    getGameSmeltingRecipeById,
    listGameSmeltingRecipeChangesSince,
    listGameSmeltingRecipes,
    upsertGameSmeltingRecipe,
} from "./repositories/gameSmeltingRecipes";
import {
    getRuntimeTimingConfig,
    updateRuntimeTimingValue,
} from "./repositories/runtimeSettings";
import { getPublicWiki } from "./repositories/wiki";
import {
    createUserOnlineStat,
    listUserOnlineStats,
} from "./repositories/userOnlineStats";
import { createChallengeHistory } from "./repositories/challenges";
import {
    completeRankedMatch,
    getOrCreateRankedRating,
    getRankedLeaderboard,
    listRankedRatings,
} from "./repositories/ranked";

const app = express();
const SLOW_REQUEST_LOG_THRESHOLD_MS = 2000;
const SLOW_CHARACTER_SAVE_LOG_THRESHOLD_MS = 1000;

function isAuthorizedGameDataAdmin(session: {
    account: { _id: string; email: string };
}): boolean {
    if (
        config.gameDataAdminAccountId &&
        session.account._id === config.gameDataAdminAccountId
    ) {
        return true;
    }

    return session.account.email.toLowerCase() === config.gameDataAdminEmail;
}

function isCharacterSaveRoute(method: string, path: string): boolean {
    return (
        method === "PUT" &&
        /^\/character_save\/[^/]+(?:\/(?:items|bank|storage|spells|crafting-recipes))?$/.test(
            path,
        )
    );
}

function getBearerToken(request: express.Request): string {
    const authorization = request.header("Authorization") || "";
    return authorization.startsWith("Bearer ")
        ? authorization.slice(7).trim()
        : "";
}

function getGameDataAdminProxyHeader(request: express.Request): string {
    return request.header("x-game-data-admin-token")?.trim() || "";
}

function getRequestIp(request: express.Request): string | null {
    const forwardedFor = request
        .header("x-forwarded-for")
        ?.split(",")[0]
        ?.trim();

    if (forwardedFor) {
        return forwardedFor;
    }

    return request.socket.remoteAddress?.trim() || null;
}

async function getAuthorizedSession(request: express.Request) {
    const token = getBearerToken(request);

    if (!token) {
        return null;
    }

    const session = await getPublicSessionByToken(token);

    if (!session) {
        return null;
    }

    return { token, session };
}

async function requireAdminEmailSession(
    request: express.Request,
    response: express.Response,
): Promise<ReturnType<typeof getAuthorizedSession> | null> {
    if (!config.gameDataAdminAccountId) {
        response
            .status(403)
            .json({ error: "Admin de game-data deshabilitado." });
        return null;
    }

    if (
        !config.gameDataAdminProxyToken ||
        getGameDataAdminProxyHeader(request) !== config.gameDataAdminProxyToken
    ) {
        response.status(403).json({ error: "No autorizado." });
        return null;
    }

    const authorized = await getAuthorizedSession(request);

    if (!authorized) {
        response.status(401).json({ error: "Unauthorized" });
        return null;
    }

    if (!isAuthorizedGameDataAdmin(authorized.session)) {
        response.status(403).json({ error: "No autorizado." });
        return null;
    }

    return authorized;
}

// Se consulta fresco contra la DB en vez de confiar en el payload de sesion:
// privileges puede haber cambiado desde que se emitio el token.
async function isGmAccount(accountId: string): Promise<boolean> {
    const result = await pool.query<{ exists: boolean }>(
        `
            SELECT EXISTS (
                SELECT 1 FROM characters
                WHERE account_id = $1 AND privileges IN (1, 2) AND deleted_at IS NULL
            ) AS exists
        `,
        [accountId],
    );

    return Boolean(result.rows[0]?.exists);
}

async function requireGmSession(
    request: express.Request,
    response: express.Response,
): Promise<ReturnType<typeof getAuthorizedSession> | null> {
    const authorized = await getAuthorizedSession(request);

    if (!authorized) {
        response.status(401).json({ error: "Unauthorized" });
        return null;
    }

    if (!(await isGmAccount(authorized.session.account._id))) {
        response.status(403).json({ error: "No autorizado." });
        return null;
    }

    return authorized;
}

// Nombre con el que firma el staff: el personaje seleccionado o, si no hay,
// el nombre de la cuenta.
function getStaffDisplayName(session: PublicAuthSessionWithSelection): string {
    return (
        session.characters.find(
            (character) => character._id === session.selectedCharacterId,
        )?.name ?? session.account.name
    );
}

async function ensurePgStatStatements(): Promise<void> {
    try {
        await pool.query("CREATE EXTENSION IF NOT EXISTS pg_stat_statements");
        await pool.query("SELECT 1 FROM pg_stat_statements LIMIT 1");
        console.log("pg_stat_statements ready");
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.warn(
            `[API] pg_stat_statements no pudo habilitarse automaticamente: ${message}`,
        );
    }
}

async function start(): Promise<void> {
    try {
        await pool.query("SELECT 1");
        console.log("PostgreSQL connected successfully");
        await ensurePgStatStatements();

        app.listen(config.port, () => {
            console.log(`API listening on port ${config.port}`);
        });
    } catch (error) {
        console.error("Failed to connect to PostgreSQL", error);
        process.exit(1);
    }
}

app.use(express.json({ limit: "2mb" }));
app.use((request, response, next) => {
    const startedAt = Date.now();

    response.on("finish", () => {
        const durationMs = Date.now() - startedAt;
        const isCharacterSave = isCharacterSaveRoute(
            request.method,
            request.path,
        );

        if (
            isCharacterSave &&
            durationMs >= SLOW_CHARACTER_SAVE_LOG_THRESHOLD_MS
        ) {
            console.warn(
                `[API][character-save][slow] ${request.method} ${request.originalUrl} -> ${response.statusCode} in ${durationMs}ms | pool total=${pool.totalCount} idle=${pool.idleCount} waiting=${pool.waitingCount}`,
            );
            return;
        }

        if (durationMs < SLOW_REQUEST_LOG_THRESHOLD_MS) {
            return;
        }

        console.warn(
            `[API][slow] ${request.method} ${request.originalUrl} -> ${response.statusCode} in ${durationMs}ms | pool total=${pool.totalCount} idle=${pool.idleCount} waiting=${pool.waitingCount}`,
        );
    });

    next();
});

app.use((request, response, next) => {
    const origin = request.headers.origin;

    if (config.corsOrigin === "*" && origin) {
        response.header("Access-Control-Allow-Origin", origin);
    } else if (config.corsOrigin !== "*") {
        response.header("Access-Control-Allow-Origin", config.corsOrigin);
    }

    response.header(
        "Access-Control-Allow-Headers",
        "Content-Type, Authorization",
    );
    response.header("Access-Control-Allow-Methods", "GET,POST,PUT,OPTIONS");

    if (request.method === "OPTIONS") {
        response.sendStatus(204);
        return;
    }

    next();
});

app.get("/health", async (_request, response) => {
    await pool.query("SELECT 1");
    response.json({ ok: true });
});

app.get("/runtime-config", async (_request, response) => {
    try {
        const timing = await getRuntimeTimingConfig();
        response.json({
            timing: {
                walkStepMs: timing.walkStepMs,
                actionCooldowns: timing.actionCooldowns,
                visualEffects: timing.visualEffects,
            },
        });
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.get("/ranking", async (request, response) => {
    try {
        const sort = request.query.sort === "kills" ? "kills" : "level";
        const rawClassId =
            typeof request.query.classId === "string"
                ? Number.parseInt(request.query.classId, 10)
                : Number.NaN;
        const classId =
            Number.isInteger(rawClassId) && rawClassId > 0
                ? rawClassId
                : undefined;
        const result = await listCharacterRanking({ sort, classId });
        response.json(result);
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.get("/wiki", async (_request, response) => {
    try {
        const wiki = await getPublicWiki();
        response.setHeader(
            "Cache-Control",
            "public, max-age=300, stale-while-revalidate=3600",
        );
        response.json(wiki);
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.get("/runtime-config/admin", async (_request, response) => {
    try {
        const timing = await getRuntimeTimingConfig();
        response.json({ timing });
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.get("/internal/runtime-config", requireAuth, async (_request, response) => {
    try {
        const timing = await getRuntimeTimingConfig();
        response.json({ timing });
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.put(
    "/internal/runtime-config/timing",
    requireAuth,
    async (request, response) => {
        try {
            const path =
                typeof request.body?.path === "string"
                    ? request.body.path.trim()
                    : "";

            if (!path) {
                response.status(400).json({ error: "path es requerido" });
                return;
            }

            const timing = await updateRuntimeTimingValue(
                path,
                request.body?.value,
            );
            response.json({ timing });
        } catch (error) {
            const message =
                error instanceof Error ? error.message : "Unexpected error";
            response
                .status(message === "Intervalo invalido" ? 400 : 500)
                .json({ error: message });
        }
    },
);

app.get("/admin/game-data/objects", async (request, response) => {
    try {
        const authorized = await requireAdminEmailSession(request, response);
        if (!authorized) {
            return;
        }

        response.json(await listGameObjects(request.query));
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.get("/admin/game-data/objects/:id", async (request, response) => {
    try {
        const authorized = await requireAdminEmailSession(request, response);
        if (!authorized) {
            return;
        }

        const rawId = Array.isArray(request.params.id)
            ? request.params.id[0]
            : request.params.id;
        const id = Number.parseInt(rawId, 10);
        if (!Number.isInteger(id) || id <= 0) {
            response.status(400).json({ error: "id invalido" });
            return;
        }

        response.json(await getGameObjectById(id));
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unexpected error";
        response
            .status(message === "Game object not found" ? 404 : 500)
            .json({ error: message });
    }
});

app.put("/admin/game-data/objects/:id", async (request, response) => {
    try {
        const authorized = await requireAdminEmailSession(request, response);
        if (!authorized) {
            return;
        }

        const rawId = Array.isArray(request.params.id)
            ? request.params.id[0]
            : request.params.id;
        const id = Number.parseInt(rawId, 10);
        if (!Number.isInteger(id) || id <= 0) {
            response.status(400).json({ error: "id invalido" });
            return;
        }

        response.json(
            await upsertGameObject(
                id,
                request.body,
                authorized.session.account._id,
            ),
        );
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unexpected error";
        response.status(400).json({ error: message });
    }
});

app.get("/admin/game-data/npcs", async (request, response) => {
    try {
        const authorized = await requireAdminEmailSession(request, response);
        if (!authorized) {
            return;
        }

        response.json(await listGameNpcs(request.query));
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.get("/admin/game-data/npcs/:id", async (request, response) => {
    try {
        const authorized = await requireAdminEmailSession(request, response);
        if (!authorized) {
            return;
        }

        const rawId = Array.isArray(request.params.id)
            ? request.params.id[0]
            : request.params.id;
        const id = Number.parseInt(rawId, 10);
        if (!Number.isInteger(id) || id <= 0) {
            response.status(400).json({ error: "id invalido" });
            return;
        }

        response.json(await getGameNpcById(id));
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unexpected error";
        response
            .status(message === "Game npc not found" ? 404 : 500)
            .json({ error: message });
    }
});

app.put("/admin/game-data/npcs/:id", async (request, response) => {
    try {
        const authorized = await requireAdminEmailSession(request, response);
        if (!authorized) {
            return;
        }

        const rawId = Array.isArray(request.params.id)
            ? request.params.id[0]
            : request.params.id;
        const id = Number.parseInt(rawId, 10);
        if (!Number.isInteger(id) || id <= 0) {
            response.status(400).json({ error: "id invalido" });
            return;
        }

        response.json(
            await upsertGameNpc(
                id,
                request.body,
                authorized.session.account._id,
            ),
        );
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unexpected error";
        response.status(400).json({ error: message });
    }
});

app.get("/admin/game-data/crafting-recipes", async (request, response) => {
    try {
        const authorized = await requireAdminEmailSession(request, response);
        if (!authorized) return;
        response.json(await listGameCraftingRecipes(request.query));
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.get("/admin/game-data/crafting-recipes/:id", async (request, response) => {
    try {
        const authorized = await requireAdminEmailSession(request, response);
        if (!authorized) return;
        const rawId = Array.isArray(request.params.id)
            ? request.params.id[0]
            : request.params.id;
        const id = Number.parseInt(rawId, 10);
        if (!Number.isInteger(id) || id <= 0)
            return void response.status(400).json({ error: "id invalido" });
        response.json(await getGameCraftingRecipeById(id));
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unexpected error";
        response
            .status(message === "Game crafting recipe not found" ? 404 : 500)
            .json({ error: message });
    }
});

app.put("/admin/game-data/crafting-recipes/:id", async (request, response) => {
    try {
        const authorized = await requireAdminEmailSession(request, response);
        if (!authorized) return;
        const rawId = Array.isArray(request.params.id)
            ? request.params.id[0]
            : request.params.id;
        const id = Number.parseInt(rawId, 10);
        if (!Number.isInteger(id) || id <= 0)
            return void response.status(400).json({ error: "id invalido" });
        response.json(
            await upsertGameCraftingRecipe(
                id,
                request.body,
                authorized.session.account._id,
            ),
        );
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unexpected error";
        response.status(400).json({ error: message });
    }
});

app.delete(
    "/admin/game-data/crafting-recipes/:id",
    async (request, response) => {
        try {
            const authorized = await requireAdminEmailSession(
                request,
                response,
            );
            if (!authorized) return;
            const rawId = Array.isArray(request.params.id)
                ? request.params.id[0]
                : request.params.id;
            const id = Number.parseInt(rawId, 10);
            if (!Number.isInteger(id) || id <= 0)
                return void response.status(400).json({ error: "id invalido" });
            response.json(
                await deleteGameCraftingRecipe(
                    id,
                    authorized.session.account._id,
                ),
            );
        } catch (error) {
            const message =
                error instanceof Error ? error.message : "Unexpected error";
            response
                .status(
                    message === "Game crafting recipe not found" ? 404 : 400,
                )
                .json({ error: message });
        }
    },
);

app.get("/admin/game-data/smelting-recipes", async (_request, response) => {
    try {
        const authorized = await requireAdminEmailSession(_request, response);
        if (!authorized) return;
        response.json(await listGameSmeltingRecipes());
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.get("/admin/game-data/smelting-recipes/:id", async (request, response) => {
    try {
        const authorized = await requireAdminEmailSession(request, response);
        if (!authorized) return;
        const rawId = Array.isArray(request.params.id)
            ? request.params.id[0]
            : request.params.id;
        const id = Number.parseInt(rawId, 10);
        if (!Number.isInteger(id) || id <= 0)
            return void response.status(400).json({ error: "id invalido" });
        response.json(await getGameSmeltingRecipeById(id));
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unexpected error";
        response
            .status(message === "Game smelting recipe not found" ? 404 : 500)
            .json({ error: message });
    }
});

app.put("/admin/game-data/smelting-recipes/:id", async (request, response) => {
    try {
        const authorized = await requireAdminEmailSession(request, response);
        if (!authorized) return;
        const rawId = Array.isArray(request.params.id)
            ? request.params.id[0]
            : request.params.id;
        const id = Number.parseInt(rawId, 10);
        if (!Number.isInteger(id) || id <= 0)
            return void response.status(400).json({ error: "id invalido" });
        response.json(
            await upsertGameSmeltingRecipe(
                id,
                request.body,
                authorized.session.account._id,
            ),
        );
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unexpected error";
        response.status(400).json({ error: message });
    }
});

app.get("/admin/game-data/balance", async (request, response) => {
    try {
        const authorized = await requireAdminEmailSession(request, response);
        if (!authorized) return;
        response.json(await getGameBalance());
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unexpected error";
        response
            .status(message === "Game balance not found" ? 404 : 500)
            .json({ error: message });
    }
});

app.put("/admin/game-data/balance", async (request, response) => {
    try {
        const authorized = await requireAdminEmailSession(request, response);
        if (!authorized) return;
        response.json(
            await upsertGameBalance(
                request.body,
                authorized.session.account._id,
            ),
        );
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unexpected error";
        response.status(400).json({ error: message });
    }
});

app.get(
    "/internal/game-data/objects",
    requireAuth,
    async (request, response) => {
        try {
            response.json(await listGameObjects(request.query));
        } catch (error) {
            response.status(500).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.get(
    "/internal/game-data/objects/changes",
    requireAuth,
    async (request, response) => {
        try {
            const sinceValue = Array.isArray(request.query.sinceVersion)
                ? request.query.sinceVersion[0]
                : request.query.sinceVersion;
            const sinceVersion =
                typeof sinceValue === "string"
                    ? Number.parseInt(sinceValue, 10)
                    : 0;
            response.json(
                await listGameObjectChangesSince(
                    Number.isFinite(sinceVersion)
                        ? Math.max(0, sinceVersion)
                        : 0,
                ),
            );
        } catch (error) {
            response.status(500).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.get(
    "/internal/game-data/objects/:id",
    requireAuth,
    async (request, response) => {
        try {
            const rawId = Array.isArray(request.params.id)
                ? request.params.id[0]
                : request.params.id;
            const id = Number.parseInt(rawId, 10);
            if (!Number.isInteger(id) || id <= 0) {
                response.status(400).json({ error: "id invalido" });
                return;
            }

            response.json(await getGameObjectById(id));
        } catch (error) {
            const message =
                error instanceof Error ? error.message : "Unexpected error";
            response
                .status(message === "Game object not found" ? 404 : 500)
                .json({ error: message });
        }
    },
);

app.put(
    "/internal/game-data/objects/:id",
    requireAuth,
    async (request, response) => {
        try {
            const rawId = Array.isArray(request.params.id)
                ? request.params.id[0]
                : request.params.id;
            const id = Number.parseInt(rawId, 10);
            if (!Number.isInteger(id) || id <= 0) {
                response.status(400).json({ error: "id invalido" });
                return;
            }

            response.json(await upsertGameObject(id, request.body));
        } catch (error) {
            const message =
                error instanceof Error ? error.message : "Unexpected error";
            response.status(400).json({ error: message });
        }
    },
);

app.get("/internal/game-data/npcs", requireAuth, async (request, response) => {
    try {
        response.json(await listGameNpcs(request.query));
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.get(
    "/internal/game-data/npcs/changes",
    requireAuth,
    async (request, response) => {
        try {
            const sinceValue = Array.isArray(request.query.sinceVersion)
                ? request.query.sinceVersion[0]
                : request.query.sinceVersion;
            const sinceVersion =
                typeof sinceValue === "string"
                    ? Number.parseInt(sinceValue, 10)
                    : 0;
            response.json(
                await listGameNpcChangesSince(
                    Number.isFinite(sinceVersion)
                        ? Math.max(0, sinceVersion)
                        : 0,
                ),
            );
        } catch (error) {
            response.status(500).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.get(
    "/internal/game-data/npcs/:id",
    requireAuth,
    async (request, response) => {
        try {
            const rawId = Array.isArray(request.params.id)
                ? request.params.id[0]
                : request.params.id;
            const id = Number.parseInt(rawId, 10);
            if (!Number.isInteger(id) || id <= 0) {
                response.status(400).json({ error: "id invalido" });
                return;
            }

            response.json(await getGameNpcById(id));
        } catch (error) {
            const message =
                error instanceof Error ? error.message : "Unexpected error";
            response
                .status(message === "Game npc not found" ? 404 : 500)
                .json({ error: message });
        }
    },
);

app.put(
    "/internal/game-data/npcs/:id",
    requireAuth,
    async (request, response) => {
        try {
            const rawId = Array.isArray(request.params.id)
                ? request.params.id[0]
                : request.params.id;
            const id = Number.parseInt(rawId, 10);
            if (!Number.isInteger(id) || id <= 0) {
                response.status(400).json({ error: "id invalido" });
                return;
            }

            response.json(await upsertGameNpc(id, request.body));
        } catch (error) {
            const message =
                error instanceof Error ? error.message : "Unexpected error";
            response.status(400).json({ error: message });
        }
    },
);

app.get(
    "/internal/game-data/crafting-recipes",
    requireAuth,
    async (request, response) => {
        try {
            response.json(await listGameCraftingRecipes(request.query));
        } catch (error) {
            response.status(500).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.get(
    "/internal/game-data/crafting-recipes/changes",
    requireAuth,
    async (request, response) => {
        try {
            const sinceValue = Array.isArray(request.query.sinceVersion)
                ? request.query.sinceVersion[0]
                : request.query.sinceVersion;
            const sinceVersion =
                typeof sinceValue === "string"
                    ? Number.parseInt(sinceValue, 10)
                    : 0;
            response.json(
                await listGameCraftingRecipeChangesSince(
                    Number.isFinite(sinceVersion)
                        ? Math.max(0, sinceVersion)
                        : 0,
                ),
            );
        } catch (error) {
            response.status(500).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.get(
    "/internal/game-data/balance",
    requireAuth,
    async (_request, response) => {
        try {
            response.json(await getGameBalance());
        } catch (error) {
            const message =
                error instanceof Error ? error.message : "Unexpected error";
            response
                .status(message === "Game balance not found" ? 404 : 500)
                .json({ error: message });
        }
    },
);

app.get(
    "/internal/game-data/balance/changes",
    requireAuth,
    async (request, response) => {
        try {
            const sinceValue = Array.isArray(request.query.sinceVersion)
                ? request.query.sinceVersion[0]
                : request.query.sinceVersion;
            const sinceVersion =
                typeof sinceValue === "string"
                    ? Number.parseInt(sinceValue, 10)
                    : 0;
            response.json(
                await listGameBalanceChangesSince(
                    Number.isFinite(sinceVersion)
                        ? Math.max(0, sinceVersion)
                        : 0,
                ),
            );
        } catch (error) {
            response.status(500).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.put(
    "/internal/game-data/balance",
    requireAuth,
    async (request, response) => {
        try {
            response.json(await upsertGameBalance(request.body));
        } catch (error) {
            const message =
                error instanceof Error ? error.message : "Unexpected error";
            response.status(400).json({ error: message });
        }
    },
);

app.get(
    "/internal/game-data/crafting-recipes/:id",
    requireAuth,
    async (request, response) => {
        try {
            const rawId = Array.isArray(request.params.id)
                ? request.params.id[0]
                : request.params.id;
            const id = Number.parseInt(rawId, 10);
            if (!Number.isInteger(id) || id <= 0)
                return void response.status(400).json({ error: "id invalido" });
            response.json(await getGameCraftingRecipeById(id));
        } catch (error) {
            const message =
                error instanceof Error ? error.message : "Unexpected error";
            response
                .status(
                    message === "Game crafting recipe not found" ? 404 : 500,
                )
                .json({ error: message });
        }
    },
);

app.put(
    "/internal/game-data/crafting-recipes/:id",
    requireAuth,
    async (request, response) => {
        try {
            const rawId = Array.isArray(request.params.id)
                ? request.params.id[0]
                : request.params.id;
            const id = Number.parseInt(rawId, 10);
            if (!Number.isInteger(id) || id <= 0)
                return void response.status(400).json({ error: "id invalido" });
            response.json(await upsertGameCraftingRecipe(id, request.body));
        } catch (error) {
            const message =
                error instanceof Error ? error.message : "Unexpected error";
            response.status(400).json({ error: message });
        }
    },
);

app.delete(
    "/internal/game-data/crafting-recipes/:id",
    requireAuth,
    async (request, response) => {
        try {
            const rawId = Array.isArray(request.params.id)
                ? request.params.id[0]
                : request.params.id;
            const id = Number.parseInt(rawId, 10);
            if (!Number.isInteger(id) || id <= 0)
                return void response.status(400).json({ error: "id invalido" });
            response.json(await deleteGameCraftingRecipe(id));
        } catch (error) {
            const message =
                error instanceof Error ? error.message : "Unexpected error";
            response
                .status(
                    message === "Game crafting recipe not found" ? 404 : 400,
                )
                .json({ error: message });
        }
    },
);

app.get(
    "/internal/game-data/smelting-recipes",
    requireAuth,
    async (_request, response) => {
        try {
            response.json(await listGameSmeltingRecipes());
        } catch (error) {
            response.status(500).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.get(
    "/internal/game-data/smelting-recipes/changes",
    requireAuth,
    async (request, response) => {
        try {
            const sinceValue = Array.isArray(request.query.sinceVersion)
                ? request.query.sinceVersion[0]
                : request.query.sinceVersion;
            const sinceVersion =
                typeof sinceValue === "string"
                    ? Number.parseInt(sinceValue, 10)
                    : 0;
            response.json(
                await listGameSmeltingRecipeChangesSince(
                    Number.isFinite(sinceVersion)
                        ? Math.max(0, sinceVersion)
                        : 0,
                ),
            );
        } catch (error) {
            response.status(500).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.get(
    "/internal/game-data/smelting-recipes/:id",
    requireAuth,
    async (request, response) => {
        try {
            const rawId = Array.isArray(request.params.id)
                ? request.params.id[0]
                : request.params.id;
            const id = Number.parseInt(rawId, 10);
            if (!Number.isInteger(id) || id <= 0)
                return void response.status(400).json({ error: "id invalido" });
            response.json(await getGameSmeltingRecipeById(id));
        } catch (error) {
            const message =
                error instanceof Error ? error.message : "Unexpected error";
            response
                .status(
                    message === "Game smelting recipe not found" ? 404 : 500,
                )
                .json({ error: message });
        }
    },
);

app.put(
    "/internal/game-data/smelting-recipes/:id",
    requireAuth,
    async (request, response) => {
        try {
            const rawId = Array.isArray(request.params.id)
                ? request.params.id[0]
                : request.params.id;
            const id = Number.parseInt(rawId, 10);
            if (!Number.isInteger(id) || id <= 0)
                return void response.status(400).json({ error: "id invalido" });
            response.json(await upsertGameSmeltingRecipe(id, request.body));
        } catch (error) {
            const message =
                error instanceof Error ? error.message : "Unexpected error";
            response.status(400).json({ error: message });
        }
    },
);

app.post("/auth/register", async (request, response) => {
    try {
        const result = await registerAccount(request.body);
        response.status(201).json(result);
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unexpected error";
        const status = message.includes("Ya existe") ? 409 : 400;
        response.status(status).json({ error: message });
    }
});

app.post("/auth/login", async (request, response) => {
    try {
        const result = await loginAccount(request.body);
        response.json(result);
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unexpected error";
        const status = message === "Credenciales invalidas" ? 401 : 400;
        response.status(status).json({ error: message });
    }
});

app.post("/auth/password-reset/request", async (request, response) => {
    try {
        const result = await requestPasswordReset(
            request.body,
            getRequestIp(request),
        );
        response.json(result);
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.get("/auth/password-reset/:token", async (request, response) => {
    try {
        const token =
            typeof request.params.token === "string"
                ? request.params.token.trim()
                : "";

        if (!token) {
            response.status(400).json({ error: "Token invalido" });
            return;
        }

        const result = await getPasswordResetStatus(token);
        response.json(result);
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.post("/auth/password-reset/confirm", async (request, response) => {
    try {
        const result = await confirmPasswordReset(request.body);
        response.json(result);
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unexpected error";
        const status = message === "TOKEN_INVALIDO" ? 400 : 400;
        response.status(status).json({
            error:
                message === "TOKEN_INVALIDO"
                    ? "El link de recuperacion es invalido o ya vencio"
                    : message,
        });
    }
});

const handleAuthSession = async (
    request: express.Request,
    response: express.Response,
) => {
    try {
        const token = getBearerToken(request);

        if (!token) {
            response.status(401).json({ error: "Unauthorized" });
            return;
        }

        const session = await getPublicSessionByToken(token);

        if (!session) {
            response.status(401).json({ error: "Unauthorized" });
            return;
        }

        response.json(session);
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
};

app.get("/auth/session", handleAuthSession);
app.get("/auth/me", handleAuthSession);

app.post("/auth/logout", async (request, response) => {
    try {
        const token = getBearerToken(request);

        if (token) {
            await logoutSession(token);
        }

        response.json({ ok: true });
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.post("/auth/select-character", async (request, response) => {
    try {
        const token = getBearerToken(request);

        if (!token) {
            response.status(401).json({ error: "Unauthorized" });
            return;
        }

        const characterId =
            typeof request.body?.characterId === "string"
                ? request.body.characterId.trim()
                : "";

        if (!characterId) {
            response.status(400).json({ error: "characterId es requerido" });
            return;
        }

        const session = await selectSessionCharacter(token, characterId);

        if (!session) {
            response.status(401).json({ error: "Unauthorized" });
            return;
        }

        response.json(session);
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unexpected error";
        const status =
            message === "Personaje invalido"
                ? 400
                : message === "Tu personaje se encuentra baneado." ||
                    message === "Tu personaje tiene un ban de IP activo." ||
                    message === WORLD_CLOSED_MESSAGE
                  ? 403
                  : 500;
        response.status(status).json({ error: message });
    }
});

app.post("/auth/create-character", async (request, response) => {
    try {
        const authorization = request.header("Authorization") || "";
        const token = authorization.startsWith("Bearer ")
            ? authorization.slice(7).trim()
            : "";

        if (!token) {
            response.status(401).json({ error: "Unauthorized" });
            return;
        }

        const session = await createCharacterForSession(token, request.body);

        if (!session) {
            response.status(401).json({ error: "Unauthorized" });
            return;
        }

        response.status(201).json(session);
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unexpected error";
        const status =
            message === WORLD_CLOSED_MESSAGE
                ? 403
                : message === "Ese nombre de personaje ya esta en uso"
                  ? 409
                  : 400;
        response.status(status).json({ error: message });
    }
});

app.delete("/auth/characters/:characterId", async (request, response) => {
    try {
        const token = getBearerToken(request);

        if (!token) {
            response.status(401).json({ error: "Unauthorized" });
            return;
        }

        const characterId =
            typeof request.params.characterId === "string"
                ? request.params.characterId.trim()
                : "";

        if (!characterId) {
            response.status(400).json({ error: "characterId es requerido" });
            return;
        }

        const session = await deleteCharacterForSession(token, characterId);

        if (!session) {
            response.status(401).json({ error: "Unauthorized" });
            return;
        }

        response.json(session);
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unexpected error";
        const status =
            message === "Personaje invalido"
                ? 400
                : message === "No se puede borrar un personaje conectado"
                  ? 409
                  : message === "No se puede borrar un personaje baneado"
                    ? 403
                    : 500;
        response.status(status).json({ error: message });
    }
});

app.post("/auth/characters/:characterId/look", async (request, response) => {
    try {
        const token = getBearerToken(request);
        const session = token
            ? await changeCharacterLookForSession(token, String(request.params.characterId ?? ""), request.body)
            : null;

        if (!session) {
            response.status(401).json({ error: "Unauthorized" });
            return;
        }

        response.json(session);
    } catch (error) {
        const message = error instanceof Error ? error.message : "Unexpected error";
        const status = message.includes("conectado") ? 409 : message === "Personaje invalido" || message.startsWith("Esa cara") ? 400 : 500;
        response.status(status).json({ error: message });
    }
});

app.post("/auth/game-ticket", async (request, response) => {
    try {
        const authorization = request.header("Authorization") || "";
        const token = authorization.startsWith("Bearer ")
            ? authorization.slice(7).trim()
            : "";

        if (!token) {
            response.status(401).json({ error: "Unauthorized" });
            return;
        }

        const gameTicket = await createGameTicket(token);

        if (!gameTicket) {
            response
                .status(400)
                .json({ error: "No hay un personaje seleccionado" });
            return;
        }

        response.json(gameTicket);
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unexpected error";
        const status =
            message === "Tu personaje se encuentra baneado." ||
            message === "Tu personaje tiene un ban de IP activo." ||
            message === WORLD_CLOSED_MESSAGE
                ? 403
                : 500;
        response.status(status).json({ error: message });
    }
});

app.get("/auth/character-settings", async (request, response) => {
    try {
        const token = getBearerToken(request);

        if (!token) {
            response.status(401).json({ error: "Unauthorized" });
            return;
        }

        const settings = await getCharacterSettingsBySessionToken(token);

        if (!settings) {
            response
                .status(400)
                .json({ error: "No hay un personaje seleccionado" });
            return;
        }

        response.json(settings);
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.put("/auth/character-settings", async (request, response) => {
    try {
        const token = getBearerToken(request);

        if (!token) {
            response.status(401).json({ error: "Unauthorized" });
            return;
        }

        const settings = await saveCharacterSettingsBySessionToken(
            token,
            request.body,
        );

        if (!settings) {
            response
                .status(400)
                .json({ error: "No hay un personaje seleccionado" });
            return;
        }

        response.json(settings);
    } catch (error) {
        const status =
            error instanceof Error && error.name === "ZodError" ? 400 : 500;
        response.status(status).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.get("/auth/clans", async (request, response) => {
    try {
        const authorized = await getAuthorizedSession(request);

        if (!authorized) {
            response.status(401).json({ error: "Unauthorized" });
            return;
        }

        const characterId =
            authorized.session.selectedCharacterId?.trim() || "";

        if (!characterId) {
            response.status(409).json({
                error: "No hay un personaje seleccionado en la sesion.",
            });
            return;
        }

        response.json(
            await listClansForCharacter(
                authorized.session.account._id,
                characterId,
            ),
        );
    } catch (error) {
        response.status(400).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.get("/auth/clans/:clanId", async (request, response) => {
    try {
        const authorized = await getAuthorizedSession(request);

        if (!authorized) {
            response.status(401).json({ error: "Unauthorized" });
            return;
        }

        const characterId =
            authorized.session.selectedCharacterId?.trim() || "";
        const clanId = Array.isArray(request.params.clanId)
            ? request.params.clanId[0]
            : request.params.clanId;

        if (!characterId || !clanId) {
            response.status(characterId ? 400 : 409).json({
                error: characterId
                    ? "clanId es requerido"
                    : "No hay un personaje seleccionado en la sesion.",
            });
            return;
        }

        response.json(
            await getClanDetailsForCharacter(
                authorized.session.account._id,
                characterId,
                clanId,
            ),
        );
    } catch (error) {
        response.status(400).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

// Arena: todos contra todos. Cualquiera ve quién está y el ranking; para entrar hace falta la sesión.
app.get("/arenas", async (_request, response) => {
    try {
        response.json(await getArenaOverview());
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.post("/arenas/ticket", async (request, response) => {
    try {
        const authorization = request.header("Authorization") || "";
        const token = authorization.startsWith("Bearer ")
            ? authorization.slice(7).trim()
            : "";

        if (!token) {
            response.status(401).json({ error: "Unauthorized" });
            return;
        }

        const result = await createArenaGameTicket(token, request.body);

        if (!result) {
            response.status(401).json({ error: "Unauthorized" });
            return;
        }

        response.json(result);
    } catch (error) {
        response.status(400).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.post("/game-ticket/consume", requireAuth, async (request, response) => {
    try {
        const ticket =
            typeof request.body?.ticket === "string"
                ? request.body.ticket.trim()
                : "";
        const clientIp =
            typeof request.body?.clientIp === "string"
                ? request.body.clientIp.trim()
                : "";

        if (!ticket) {
            response.status(400).json({ error: "ticket es requerido" });
            return;
        }

        const result = await consumeGameTicket(ticket, clientIp);

        if (!result) {
            response.status(404).json({ error: "Game ticket invalido" });
            return;
        }

        response.json(result);
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Unexpected error";
        const status =
            message === "Tu IP se encuentra baneada." ||
            message === "Tu personaje tiene un ban de IP activo."
                ? 403
                : 500;
        response.status(status).json({ error: message });
    }
});

app.post(
    "/internal/moderation/ban-character",
    requireAuth,
    async (request, response) => {
        try {
            const result = await banCharacterByName(request.body);

            if (!result) {
                response.status(404).json({ error: "Character not found" });
                return;
            }

            response.json(result);
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post(
    "/internal/moderation/ban-ip",
    requireAuth,
    async (request, response) => {
        try {
            const result = await banIpByCharacterName(request.body);

            if (!result) {
                response.status(404).json({ error: "Character not found" });
                return;
            }

            response.json(result);
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post(
    "/internal/moderation/unban-character",
    requireAuth,
    async (request, response) => {
        try {
            const result = await unbanCharacterByName(request.body);

            if (!result) {
                response.status(404).json({ error: "Character not found" });
                return;
            }

            response.json(result);
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post(
    "/internal/moderation/unban-ip",
    requireAuth,
    async (request, response) => {
        try {
            const result = await unbanIpByCharacterName(request.body);

            if (!result) {
                response.status(404).json({ error: "Character not found" });
                return;
            }

            response.json(result);
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post(
    "/internal/moderation/jail-character",
    requireAuth,
    async (request, response) => {
        try {
            const result = await jailCharacterByName(request.body);

            if (!result) {
                response.status(404).json({ error: "Character not found" });
                return;
            }

            response.json(result);
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post("/internal/arenas/entrenamiento", requireAuth, async (request, response) => {
    try {
        await saveArenaTrainingResults(request.body);
        response.json({ ok: true });
    } catch (error) {
        response.status(400).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.post("/internal/arenas/estado", requireAuth, async (request, response) => {
    try {
        await saveArenaState(request.body);
        response.json({ ok: true });
    } catch (error) {
        response.status(400).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.get("/character", requireAuth, async (request, response) => {
    try {
        const result = await getCharacterByAccountAndEmail(request.query);

        if (!result) {
            response.status(404).json({
                account: {},
                character: {},
            });
            return;
        }

        response.json(result);
    } catch (error) {
        const statusCode =
            error instanceof Error && error.name === "ZodError" ? 400 : 500;
        response.status(statusCode).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.put("/character_save/:id", requireAuth, async (request, response) => {
    try {
        const characterId = Array.isArray(request.params.id)
            ? request.params.id[0]
            : request.params.id;

        const result = await patchCharacter(characterId ?? "", request.body);

        if (!result) {
            response.status(404).json({ error: "Character not found" });
            return;
        }

        response.json(result);
    } catch (error) {
        response.status(400).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.put("/character_save/:id/items", requireAuth, async (request, response) => {
    try {
        const characterId = Array.isArray(request.params.id)
            ? request.params.id[0]
            : request.params.id;
        const result = await patchCharacterItems(
            characterId ?? "",
            request.body?.items ?? [],
        );

        if (!result) {
            response.status(404).json({ error: "Character not found" });
            return;
        }

        response.json(result);
    } catch (error) {
        response.status(400).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.put("/character_save/:id/bank", requireAuth, async (request, response) => {
    try {
        const characterId = Array.isArray(request.params.id)
            ? request.params.id[0]
            : request.params.id;
        const result = await patchCharacterBankItems(
            characterId ?? "",
            request.body?.bankItems ?? [],
        );

        if (!result) {
            response.status(404).json({ error: "Character not found" });
            return;
        }

        response.json(result);
    } catch (error) {
        response.status(400).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.put(
    "/character_save/:id/storage",
    requireAuth,
    async (request, response) => {
        try {
            const characterId = Array.isArray(request.params.id)
                ? request.params.id[0]
                : request.params.id;
            const result = await patchCharacterStorage(
                characterId ?? "",
                request.body ?? {},
            );

            if (!result) {
                response.status(404).json({ error: "Character not found" });
                return;
            }

            response.json(result);
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.put(
    "/character_save/:id/spells",
    requireAuth,
    async (request, response) => {
        try {
            const characterId = Array.isArray(request.params.id)
                ? request.params.id[0]
                : request.params.id;
            const result = await patchCharacterSpells(
                characterId ?? "",
                request.body?.spells ?? [],
            );

            if (!result) {
                response.status(404).json({ error: "Character not found" });
                return;
            }

            response.json(result);
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.put(
    "/character_save/:id/crafting-recipes",
    requireAuth,
    async (request, response) => {
        try {
            const characterId = Array.isArray(request.params.id)
                ? request.params.id[0]
                : request.params.id;
            const result = await patchCharacterCraftingRecipes(
                characterId ?? "",
                request.body?.learnedCraftingRecipes ?? [],
            );

            if (!result) {
                response.status(404).json({ error: "Character not found" });
                return;
            }

            response.json(result);
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post(
    "/internal/characters/:characterId/connect",
    requireAuth,
    async (request, response) => {
        try {
            const characterId = Array.isArray(request.params.characterId)
                ? request.params.characterId[0]
                : request.params.characterId;
            const result = await claimCharacterConnection(characterId ?? "");

            if (!result.ok) {
                const status =
                    result.reason === "already_connected" ? 409 : 404;
                const error =
                    result.reason === "already_connected"
                        ? "Character already connected"
                        : "Character not found";
                response.status(status).json({ error });
                return;
            }

            response.json(result);
        } catch (error) {
            response.status(500).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post(
    "/internal/characters/:characterId/disconnect",
    requireAuth,
    async (request, response) => {
        try {
            const characterId = Array.isArray(request.params.characterId)
                ? request.params.characterId[0]
                : request.params.characterId;
            const result = await releaseCharacterConnection(characterId ?? "");

            if (!result) {
                response.status(404).json({ error: "Character not found" });
                return;
            }

            response.json(result);
        } catch (error) {
            response.status(500).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post(
    "/internal/characters/reset-connected",
    requireAuth,
    async (_request, response) => {
        try {
            const updatedCharacters = await resetAllCharactersConnectedStatus();

            response.json({
                ok: true,
                updated: updatedCharacters,
                updatedCharacters,
            });
        } catch (error) {
            response.status(500).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.get(
    "/internal/vaults/account/:accountId",
    requireAuth,
    async (request, response) => {
        try {
            const accountId = Array.isArray(request.params.accountId)
                ? request.params.accountId[0]
                : request.params.accountId;
            response.json(await getAccountVault(accountId ?? ""));
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.put(
    "/internal/vaults/account/:accountId",
    requireAuth,
    async (request, response) => {
        try {
            const accountId = Array.isArray(request.params.accountId)
                ? request.params.accountId[0]
                : request.params.accountId;
            response.json(
                await syncAccountVault(accountId ?? "", request.body ?? {}),
            );
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.get(
    "/internal/vaults/clan/:clanId",
    requireAuth,
    async (request, response) => {
        try {
            const clanId = Array.isArray(request.params.clanId)
                ? request.params.clanId[0]
                : request.params.clanId;
            response.json(await getClanVault(clanId ?? ""));
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.put(
    "/internal/vaults/clan/:clanId",
    requireAuth,
    async (request, response) => {
        try {
            const clanId = Array.isArray(request.params.clanId)
                ? request.params.clanId[0]
                : request.params.clanId;
            response.json(
                await syncClanVault(clanId ?? "", request.body ?? {}),
            );
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.get("/internal/market/listings", requireAuth, async (request, response) => {
    try {
        response.json(
            await listMarketListings({
                search:
                    typeof request.query.search === "string"
                        ? request.query.search
                        : undefined,
                sellerCharacterId:
                    typeof request.query.sellerCharacterId === "string"
                        ? request.query.sellerCharacterId
                        : undefined,
                limit:
                    typeof request.query.limit === "string"
                        ? Number.parseInt(request.query.limit, 10)
                        : undefined,
                sortPrice:
                    request.query.sortPrice === "desc"
                        ? "desc"
                        : request.query.sortPrice === "asc"
                          ? "asc"
                          : request.query.sortPrice === "recent"
                            ? "recent"
                            : undefined,
                includeInactive:
                    typeof request.query.includeInactive === "string"
                        ? request.query.includeInactive === "true"
                        : undefined,
            }),
        );
    } catch (error) {
        response.status(400).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.post(
    "/internal/market/listings",
    requireAuth,
    async (request, response) => {
        try {
            response
                .status(201)
                .json(await createMarketListing(request.body ?? {}));
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post("/internal/market/buy", requireAuth, async (request, response) => {
    try {
        response.json(await buyMarketListing(request.body ?? {}));
    } catch (error) {
        response.status(400).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.post(
    "/internal/market/listings/:listingId/cancel",
    requireAuth,
    async (request, response) => {
        try {
            const listingId = Array.isArray(request.params.listingId)
                ? request.params.listingId[0]
                : request.params.listingId;
            response.json(
                await cancelMarketListing({
                    sellerCharacterId: request.body?.sellerCharacterId,
                    listingId: listingId ?? "",
                }),
            );
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.get(
    "/internal/market/claims/:characterId",
    requireAuth,
    async (request, response) => {
        try {
            const characterId = Array.isArray(request.params.characterId)
                ? request.params.characterId[0]
                : request.params.characterId;
            response.json(await getMarketClaims(characterId ?? ""));
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post(
    "/internal/market/claims/:characterId/claim",
    requireAuth,
    async (request, response) => {
        try {
            const characterId = Array.isArray(request.params.characterId)
                ? request.params.characterId[0]
                : request.params.characterId;
            response.json(
                await claimMarket({
                    characterId: characterId ?? "",
                    characterGold: request.body?.characterGold,
                    characterItems: request.body?.characterItems ?? [],
                }),
            );
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.get("/internal/auction-house/state", requireAuth, async (request, response) => {
    try {
        response.json(
            await listAuctionHouseState({
                characterId:
                    typeof request.query.characterId === "string"
                        ? request.query.characterId
                        : undefined,
                search:
                    typeof request.query.search === "string"
                        ? request.query.search
                        : undefined,
                category:
                    typeof request.query.category === "string"
                        ? request.query.category
                        : undefined,
                minLevel:
                    typeof request.query.minLevel === "string"
                        ? Number.parseInt(request.query.minLevel, 10)
                        : undefined,
                maxLevel:
                    typeof request.query.maxLevel === "string"
                        ? Number.parseInt(request.query.maxLevel, 10)
                        : undefined,
                buyoutOnly:
                    typeof request.query.buyoutOnly === "string"
                        ? request.query.buyoutOnly === "true"
                        : undefined,
                page:
                    typeof request.query.page === "string"
                        ? Number.parseInt(request.query.page, 10)
                        : undefined,
                pageSize:
                    typeof request.query.pageSize === "string"
                        ? Number.parseInt(request.query.pageSize, 10)
                        : undefined,
            }),
        );
    } catch (error) {
        response.status(400).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.post("/internal/auction-house/listings", requireAuth, async (request, response) => {
    try {
        response.status(201).json(await createAuctionListing(request.body ?? {}));
    } catch (error) {
        response.status(400).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.post("/internal/auction-house/bids", requireAuth, async (request, response) => {
    try {
        response.json(await placeAuctionBid(request.body ?? {}));
    } catch (error) {
        response.status(400).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.post("/internal/auction-house/buyout", requireAuth, async (request, response) => {
    try {
        response.json(await buyoutAuction(request.body ?? {}));
    } catch (error) {
        response.status(400).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.post(
    "/internal/auction-house/listings/:auctionId/cancel",
    requireAuth,
    async (request, response) => {
        try {
            const auctionId = Array.isArray(request.params.auctionId)
                ? request.params.auctionId[0]
                : request.params.auctionId;
            response.json(
                await cancelAuctionListing({
                    sellerCharacterId: request.body?.sellerCharacterId,
                    auctionId: auctionId ?? "",
                }),
            );
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post(
    "/internal/auction-house/claims/:claimId/claim",
    requireAuth,
    async (request, response) => {
        try {
            const claimId = Array.isArray(request.params.claimId)
                ? request.params.claimId[0]
                : request.params.claimId;
            response.json(
                await claimAuctionReward({
                    characterId: request.body?.characterId,
                    claimId: claimId ?? "",
                    characterGold: request.body?.characterGold,
                    characterItems: request.body?.characterItems ?? [],
                }),
            );
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post(
    "/internal/auction-house/mail/:mailId/read",
    requireAuth,
    async (request, response) => {
        try {
            const mailId = Array.isArray(request.params.mailId)
                ? request.params.mailId[0]
                : request.params.mailId;
            response.json(
                await markAuctionMailRead(
                    String(request.body?.characterId ?? ""),
                    mailId ?? "",
                ),
            );
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.get(
    "/internal/clans/character/:characterId/summary",
    requireAuth,
    async (request, response) => {
        try {
            const characterId = Array.isArray(request.params.characterId)
                ? request.params.characterId[0]
                : request.params.characterId;
            response.json(await getCharacterClanSummary(characterId ?? ""));
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

for (const [route, handler] of [
    ["/internal/quest-wallets/initialize", initializeQuestWallet],
    ["/internal/quest-wallets/mutate", mutateQuestWallet],
    ["/internal/events/register-rewards", registerEventRun],
    ["/internal/events/grant-reward", grantEventReward],
    ["/internal/clans/donate-quest", donateClanQuestPoints],
    ["/internal/clans/upgrade", upgradeClan],
    ["/internal/clans/import-progression", importClanProgression],
] as Array<[string, (payload: unknown) => Promise<unknown>]>) {
    app.post(route, requireAuth, async (request, response) => {
        try {
            response.json(await handler(request.body));
        } catch (error) {
            response.status(400).json({ error: error instanceof Error ? error.message : "Operación inválida" });
        }
    });
}

app.post("/internal/clans", requireAuth, async (request, response) => {
    try {
        response.status(201).json(await createClan(request.body));
    } catch (error) {
        response.status(400).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.post("/internal/clans/requests", requireAuth, async (request, response) => {
    try {
        response.status(201).json(await createClanRequest(request.body));
    } catch (error) {
        response.status(400).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.post(
    "/internal/clans/requests/:requestId/accept",
    requireAuth,
    async (request, response) => {
        try {
            const requestId = Array.isArray(request.params.requestId)
                ? request.params.requestId[0]
                : request.params.requestId;
            response.json(
                await acceptClanRequest({ ...request.body, requestId }),
            );
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post("/internal/clans/delete", requireAuth, async (request, response) => {
    try {
        response.json(await deleteClan(request.body));
    } catch (error) {
        response.status(400).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.post(
    "/internal/clans/member-role",
    requireAuth,
    async (request, response) => {
        try {
            response.json(await setClanMemberRole(request.body));
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post(
    "/internal/clans/transfer-leadership",
    requireAuth,
    async (request, response) => {
        try {
            response.json(await transferClanLeadership(request.body));
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post(
    "/internal/clans/requests/:requestId/reject",
    requireAuth,
    async (request, response) => {
        try {
            const requestId = Array.isArray(request.params.requestId)
                ? request.params.requestId[0]
                : request.params.requestId;
            response.json(
                await rejectClanRequest({ ...request.body, requestId }),
            );
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post("/internal/clans/leave", requireAuth, async (request, response) => {
    try {
        response.json(await leaveClan(request.body));
    } catch (error) {
        response.status(400).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.post("/internal/clans/kick", requireAuth, async (request, response) => {
    try {
        response.json(await kickClanMember(request.body));
    } catch (error) {
        response.status(400).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.post(
    "/internal/clan-points/pvp-kill",
    requireAuth,
    async (request, response) => {
        try {
            response.json(await transferClanPointForPvp(request.body));
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post(
    "/internal/clan-points/castle-capture",
    requireAuth,
    async (request, response) => {
        try {
            response.json(await captureClanCastle(request.body));
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post(
    "/internal/clan-points/castle-awards/run",
    requireAuth,
    async (_request, response) => {
        try {
            response.json(await awardDueCastleClanPoints());
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post(
    "/internal/challenges/history",
    requireAuth,
    async (request, response) => {
        try {
            const result = await createChallengeHistory(request.body);
            response.status(201).json(result);
        } catch (error) {
            const status =
                error instanceof Error && error.name === "ZodError" ? 400 : 500;
            response.status(status).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.get(
    "/internal/ranked/ratings/:characterId",
    requireAuth,
    async (request, response) => {
        try {
            const characterId = Array.isArray(request.params.characterId)
                ? request.params.characterId[0]
                : request.params.characterId;
            const mode = String(request.query.mode ?? "RANKED_1V1");
            response.json(await getOrCreateRankedRating(characterId, mode));
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post(
    "/internal/ranked/ratings/batch",
    requireAuth,
    async (request, response) => {
        try {
            response.json(
                await listRankedRatings(
                    Array.isArray(request.body?.characterIds)
                        ? request.body.characterIds
                        : [],
                    String(request.body?.mode ?? "RANKED_1V1"),
                ),
            );
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post(
    "/internal/ranked/matches/complete",
    requireAuth,
    async (request, response) => {
        try {
            response.status(201).json(await completeRankedMatch(request.body));
        } catch (error) {
            const status =
                error instanceof Error && error.name === "ZodError" ? 400 : 500;
            response.status(status).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.get(
    "/internal/ranked/leaderboard",
    requireAuth,
    async (request, response) => {
        try {
            response.json(
                await getRankedLeaderboard(
                    String(request.query.mode ?? "RANKED_1V1"),
                    Number(request.query.page ?? 1),
                    Number(request.query.pageSize ?? 20),
                    String(request.query.characterId ?? "").trim() || undefined,
                ),
            );
        } catch (error) {
            response.status(400).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.post(
    "/internal/user-online-stats",
    requireAuth,
    async (request, response) => {
        try {
            const result = await createUserOnlineStat(request.body);
            response.status(201).json(result);
        } catch (error) {
            const status =
                error instanceof Error && error.name === "ZodError" ? 400 : 500;
            response.status(status).json({
                error:
                    error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.get("/user-online-stats", async (request, response) => {
    try {
        const hoursParam =
            typeof request.query.hours === "string"
                ? Number(request.query.hours)
                : 24;
        const result = await listUserOnlineStats(hoursParam);
        response.json(result);
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.get("/donations/packages", (_request, response) => {
    const available = isMercadoPagoConfigured();

    response.json({
        available,
        packages: DONATION_PACKAGES.map((pkg) => ({
            ...pkg,
            ars: available ? usdToArs(pkg.usd) : null,
        })),
    });
});

app.post("/donations/create-checkout", async (request, response) => {
    try {
        const authorized = await getAuthorizedSession(request);

        if (!authorized) {
            response.status(401).json({ error: "Unauthorized" });
            return;
        }

        const { session } = authorized;

        if (!session.selectedCharacterId) {
            response
                .status(400)
                .json({ error: "Seleccioná un personaje antes de donar." });
            return;
        }

        const donationPackage = getDonationPackage(
            String(request.body?.packageId ?? ""),
        );

        if (!donationPackage) {
            response.status(400).json({ error: "Paquete de donación inválido." });
            return;
        }

        if (!isMercadoPagoConfigured()) {
            response
                .status(503)
                .json({ error: "Las donaciones no están disponibles en este momento." });
            return;
        }

        const orderId = crypto.randomUUID();
        const priceArs = usdToArs(donationPackage.usd);

        await createPendingDonationPayment({
            characterId: session.selectedCharacterId,
            accountId: session.account._id,
            provider: "mercadopago",
            orderId,
            packageId: donationPackage.id,
            priceAmount: priceArs,
            priceCurrency: "ars",
            points: donationPackage.points,
        });

        const preference = await createCheckoutPreference({
            orderId,
            title: `World of AO - ${donationPackage.points} puntos de donación`,
            unitPriceArs: priceArs,
            notificationUrl: `${config.apiPublicUrl}/donations/mercadopago-webhook`,
            successUrl: `${config.siteUrl}/donaciones?status=success`,
            pendingUrl: `${config.siteUrl}/donaciones?status=pending`,
            failureUrl: `${config.siteUrl}/donaciones?status=cancel`,
        });

        response.json({ checkoutUrl: preference.initPoint });
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.post("/donations/mercadopago-webhook", async (request, response) => {
    try {
        const type = String(
            request.body?.type ?? request.query.type ?? request.query.topic ?? "",
        );
        const paymentId = String(
            request.body?.data?.id ??
                request.query["data.id"] ??
                request.query.id ??
                "",
        );

        if (type !== "payment" || !paymentId) {
            response.status(200).json({ ok: true });
            return;
        }

        const payment = await getPayment(paymentId);
        const orderId = String(payment?.external_reference ?? "");
        const paymentRecord = orderId
            ? await findDonationPaymentByOrderId(orderId)
            : null;

        if (!payment || !paymentRecord || paymentRecord.provider !== "mercadopago") {
            response.status(200).json({ ok: true });
            return;
        }

        if (paymentRecord.credited) {
            response.status(200).json({ ok: true });
            return;
        }

        if (payment.status !== "approved") {
            await updateDonationPaymentStatus({
                orderId,
                providerPaymentId: String(payment.id),
                status: payment.status,
                rawPayload: payment,
            });
            response.status(200).json({ ok: true });
            return;
        }

        if (
            payment.currency_id !== "ARS" ||
            Number(payment.transaction_amount) < Number(paymentRecord.price_amount) * 0.99
        ) {
            await updateDonationPaymentStatus({
                orderId,
                providerPaymentId: String(payment.id),
                status: "amount_mismatch",
                rawPayload: payment,
            });
            response.status(200).json({ ok: true });
            return;
        }

        const claimed = await claimDonationPaymentForCredit(orderId);

        if (!claimed) {
            response.status(200).json({ ok: true });
            return;
        }

        try {
            await creditDonationPoints({
                characterId: claimed.character_id,
                points: claimed.points,
                orderId,
            });
        } catch (error) {
            await releaseDonationPaymentClaim(orderId);
            throw error;
        }

        await markDonationPaymentCredited({
            orderId,
            providerPaymentId: String(payment.id),
            status: "approved",
            payAmount: Number(payment.transaction_amount),
            payCurrency: payment.currency_id,
            rawPayload: payment,
        });

        response.status(200).json({ ok: true });
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.post("/internal/gm-tickets", requireAuth, async (request, response) => {
    try {
        const result = await createGmTicket(request.body);
        response.status(201).json(result);
    } catch (error) {
        const status =
            error instanceof Error && error.name === "ZodError" ? 400 : 500;
        response.status(status).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.get("/internal/gm-tickets", requireAuth, async (request, response) => {
    try {
        const status =
            typeof request.query.status === "string"
                ? request.query.status
                : undefined;
        response.json(await listGmTickets(status));
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.get("/internal/gm-tickets/:id", requireAuth, async (request, response) => {
    try {
        const rawId = Array.isArray(request.params.id)
            ? request.params.id[0]
            : request.params.id;
        const ticket = await getGmTicket(rawId);

        if (!ticket) {
            response.status(404).json({ error: "Ticket no encontrado" });
            return;
        }

        response.json(ticket);
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.patch(
    "/internal/gm-tickets/:id/resolve",
    requireAuth,
    async (request, response) => {
        try {
            const resolvedBy = String(request.body?.resolvedBy ?? "").trim();
            const note =
                typeof request.body?.note === "string"
                    ? request.body.note.trim()
                    : null;

            if (!resolvedBy) {
                response.status(400).json({ error: "resolvedBy es requerido" });
                return;
            }

            const rawId = Array.isArray(request.params.id)
                ? request.params.id[0]
                : request.params.id;
            const ticket = await resolveGmTicket(rawId, resolvedBy, note);

            if (!ticket) {
                response
                    .status(404)
                    .json({ error: "Ticket no encontrado o ya resuelto" });
                return;
            }

            response.json(ticket);
        } catch (error) {
            response.status(500).json({
                error: error instanceof Error ? error.message : "Unexpected error",
            });
        }
    },
);

app.get("/gm-tickets", async (request, response) => {
    const authorized = await requireGmSession(request, response);
    if (!authorized) {
        return;
    }

    try {
        const status =
            typeof request.query.status === "string"
                ? request.query.status
                : undefined;
        response.json(await listGmTickets(status));
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.patch("/gm-tickets/:id/resolve", async (request, response) => {
    const authorized = await requireGmSession(request, response);
    if (!authorized) {
        return;
    }

    try {
        const note =
            typeof request.body?.note === "string"
                ? request.body.note.trim()
                : null;
        const resolvedByName =
            authorized.session.characters.find(
                (character) => character._id === authorized.session.selectedCharacterId,
            )?.name ?? authorized.session.account.name;

        const rawId = Array.isArray(request.params.id)
            ? request.params.id[0]
            : request.params.id;
        const ticket = await resolveGmTicket(rawId, resolvedByName, note);

        if (!ticket) {
            response
                .status(404)
                .json({ error: "Ticket no encontrado o ya resuelto" });
            return;
        }

        response.json(ticket);
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

// ---------------------------------------------------------------------------
// Diseños personalizados (tienda de donaciones)
// ---------------------------------------------------------------------------

const CUSTOM_DESIGN_IMAGE_MAX_BYTES = 1024 * 1024;

const createCustomDesignSchema = z.object({
    productId: z
        .string({ error: "Elegí un producto." })
        .trim()
        .min(1, "Elegí un producto.")
        .max(64, "Producto inválido."),
    title: z
        .string({ error: "El título es obligatorio." })
        .trim()
        .min(3, "El título debe tener entre 3 y 60 caracteres.")
        .max(60, "El título debe tener entre 3 y 60 caracteres."),
    description: z
        .string({ error: "La descripción es obligatoria." })
        .trim()
        .min(10, "La descripción debe tener entre 10 y 1000 caracteres.")
        .max(1000, "La descripción debe tener entre 10 y 1000 caracteres."),
    image: z.string({ error: "Imagen inválida." }).nullable().optional(),
});

const gmCustomDesignPatchSchema = z.object({
    action: z.enum(["in_progress", "deliver", "reject"], {
        error: "Acción inválida.",
    }),
    objIndex: z.preprocess(
        (value) => (value === null || value === "" ? undefined : value),
        z.coerce
            .number({ error: "El número de objeto tiene que ser un entero mayor a 0." })
            .int("El número de objeto tiene que ser un entero mayor a 0.")
            .positive("El número de objeto tiene que ser un entero mayor a 0.")
            .optional(),
    ),
    note: z
        .string({ error: "Nota inválida." })
        .trim()
        .max(500, "La nota no puede superar los 500 caracteres.")
        .nullable()
        .optional(),
});

function getRouteId(request: express.Request): string {
    const rawId = request.params.id;
    return String(Array.isArray(rawId) ? rawId[0] : (rawId ?? ""));
}

function getFirstIssueMessage(error: z.ZodError): string {
    return error.issues[0]?.message ?? "Datos inválidos.";
}

app.post("/custom-designs", async (request, response) => {
    try {
        const authorized = await getAuthorizedSession(request);

        if (!authorized) {
            response.status(401).json({ error: "Unauthorized" });
            return;
        }

        const { session } = authorized;
        const character = session.characters.find(
            (candidate) => candidate._id === session.selectedCharacterId,
        );

        if (!session.selectedCharacterId || !character) {
            response
                .status(400)
                .json({ error: "Seleccioná un personaje antes de pedir un diseño." });
            return;
        }

        const parsed = createCustomDesignSchema.safeParse(request.body ?? {});

        if (!parsed.success) {
            response.status(400).json({ error: getFirstIssueMessage(parsed.error) });
            return;
        }

        let image: DecodedImage | null = null;

        if (parsed.data.image && parsed.data.image.trim()) {
            const decoded = decodeImageDataUrl(
                parsed.data.image,
                CUSTOM_DESIGN_IMAGE_MAX_BYTES,
            );

            if (!decoded.ok) {
                response.status(400).json({ error: decoded.error });
                return;
            }

            image = decoded.image;
        }

        // Primero se crea la fila (sin cobrar) para tener un id que mandarle
        // al game server; si el cobro falla se borra.
        const pendingRequest = await createAwaitingPaymentCustomDesign({
            characterId: session.selectedCharacterId,
            accountId: session.account._id,
            characterName: character.name,
            productId: parsed.data.productId,
            title: parsed.data.title,
            description: parsed.data.description,
            image,
        });

        const charge = await chargeCustomDesign({
            characterId: session.selectedCharacterId,
            productId: parsed.data.productId,
            requestId: pendingRequest.id,
        }).catch(async (error: unknown) => {
            await deleteAwaitingPaymentCustomDesign(pendingRequest.id).catch(
                () => undefined,
            );
            throw error;
        });

        if (!charge.ok) {
            if (charge.charged) {
                // El game server cobro pero no entendimos la respuesta: la
                // fila queda en 'awaiting_payment' para conciliar a mano.
                console.error(
                    `[API][custom-designs] Pedido ${pendingRequest.id} cobrado sin confirmar; queda en awaiting_payment`,
                );
            } else {
                await deleteAwaitingPaymentCustomDesign(pendingRequest.id);
            }

            response.status(charge.status).json({ error: charge.error });
            return;
        }

        const paidRequest = await markCustomDesignPaid({
            id: pendingRequest.id,
            points: charge.points,
            slot: charge.slot,
        });

        if (!paidRequest) {
            console.error(
                `[API][custom-designs] Pedido ${pendingRequest.id} cobrado (${charge.points} pts) pero no se pudo pasar a pending`,
            );
            response.status(500).json({
                error: "No pudimos confirmar tu pedido. Avisale al staff para que lo revise.",
            });
            return;
        }

        response.status(201).json({
            ...paidRequest,
            productName: charge.productName,
            balance: charge.balance,
        });
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.get("/custom-designs/mine", async (request, response) => {
    try {
        const authorized = await getAuthorizedSession(request);

        if (!authorized) {
            response.status(401).json({ error: "Unauthorized" });
            return;
        }

        const { selectedCharacterId } = authorized.session;

        if (!selectedCharacterId) {
            response.status(400).json({ error: "Seleccioná un personaje." });
            return;
        }

        response.json(await listCustomDesignsForCharacter(selectedCharacterId));
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

// Imagen de referencia de un pedido. La puede ver la cuenta que lo hizo o el
// staff (la pagina /gm/disenos la usa tal cual).
app.get("/custom-designs/:id/image", async (request, response) => {
    try {
        const authorized = await getAuthorizedSession(request);

        if (!authorized) {
            response.status(401).json({ error: "Unauthorized" });
            return;
        }

        const image = await getCustomDesignImage(getRouteId(request));

        if (!image) {
            response.status(404).json({ error: "Imagen no encontrada." });
            return;
        }

        const accountId = authorized.session.account._id;

        if (image.accountId !== accountId && !(await isGmAccount(accountId))) {
            response.status(403).json({ error: "No autorizado." });
            return;
        }

        response.setHeader("Content-Type", image.mime);
        response.setHeader("Content-Length", String(image.data.length));
        response.setHeader("Cache-Control", "private, max-age=3600");
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("Content-Security-Policy", "default-src 'none'");
        response.end(image.data);
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.get("/gm/custom-designs", async (request, response) => {
    const authorized = await requireGmSession(request, response);
    if (!authorized) {
        return;
    }

    try {
        const rawStatus =
            typeof request.query.status === "string" && request.query.status
                ? request.query.status
                : "open";

        if (!(CUSTOM_DESIGN_LIST_FILTERS as readonly string[]).includes(rawStatus)) {
            response.status(400).json({ error: "Estado inválido." });
            return;
        }

        response.json(await listCustomDesigns(rawStatus as CustomDesignListFilter));
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.patch("/gm/custom-designs/:id", async (request, response) => {
    const authorized = await requireGmSession(request, response);
    if (!authorized) {
        return;
    }

    try {
        const parsed = gmCustomDesignPatchSchema.safeParse(request.body ?? {});

        if (!parsed.success) {
            response.status(400).json({ error: getFirstIssueMessage(parsed.error) });
            return;
        }

        const id = getRouteId(request);
        const handledBy = getStaffDisplayName(authorized.session);
        const note = parsed.data.note?.trim() || null;
        let result: CustomDesignTransitionResult;

        if (parsed.data.action === "in_progress") {
            result = await startCustomDesign({ id, handledBy, note });
        } else if (parsed.data.action === "deliver") {
            if (!parsed.data.objIndex) {
                response
                    .status(400)
                    .json({ error: "Indicá el número de objeto a entregar." });
                return;
            }

            result = await deliverCustomDesign({
                id,
                objIndex: parsed.data.objIndex,
                note,
                handledBy,
            });
        } else {
            if (!note) {
                response.status(400).json({ error: "Indicá el motivo del rechazo." });
                return;
            }

            result = await rejectCustomDesign({ id, note, handledBy });
        }

        if (!result.ok) {
            response.status(result.status).json({ error: result.error });
            return;
        }

        response.json(result.request);
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

// ---------------------------------------------------------------------------
// Reportes de bugs: el jugador los manda desde el juego y los GM los ven en /bugs
// ---------------------------------------------------------------------------

app.post("/bug-reports", async (request, response) => {
    try {
        const authorized = await getAuthorizedSession(request);

        if (!authorized) {
            response.status(401).json({ error: "Tu sesión venció. Volvé a entrar para reportar." });
            return;
        }

        const parsed = createBugReportSchema.safeParse(request.body ?? {});

        if (!parsed.success) {
            response.status(400).json({ error: getFirstIssueMessage(parsed.error) });
            return;
        }

        const { session } = authorized;
        const character = session.characters.find(
            (candidate) => candidate._id === session.selectedCharacterId,
        );
        const result = await createBugReport({
            accountId: session.account._id,
            characterId: character?._id ?? null,
            reporterName: character?.name ?? session.account.name,
            input: parsed.data,
        });

        if (!result.ok) {
            response.status(result.status).json({ error: result.error });
            return;
        }

        response.status(201).json({ id: result.report.id });
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

const gmBugReportPatchSchema = z.object({
    status: z.enum(BUG_REPORT_STATUSES, { error: "Estado inválido." }),
});

app.get("/gm/bug-reports", async (request, response) => {
    const authorized = await requireGmSession(request, response);
    if (!authorized) {
        return;
    }

    try {
        const rawStatus =
            typeof request.query.status === "string" && request.query.status
                ? request.query.status
                : "pending";

        if (!(BUG_REPORT_LIST_FILTERS as readonly string[]).includes(rawStatus)) {
            response.status(400).json({ error: "Estado inválido." });
            return;
        }

        response.json(await listBugReports(rawStatus as BugReportListFilter));
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.patch("/gm/bug-reports/:id", async (request, response) => {
    const authorized = await requireGmSession(request, response);
    if (!authorized) {
        return;
    }

    try {
        const parsed = gmBugReportPatchSchema.safeParse(request.body ?? {});

        if (!parsed.success) {
            response.status(400).json({ error: getFirstIssueMessage(parsed.error) });
            return;
        }

        const report = await updateBugReportStatus(
            getRouteId(request),
            parsed.data.status,
            getStaffDisplayName(authorized.session),
        );

        if (!report) {
            response.status(404).json({ error: "El reporte ya no existe." });
            return;
        }

        response.json(report);
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

app.delete("/gm/bug-reports/:id", async (request, response) => {
    const authorized = await requireGmSession(request, response);
    if (!authorized) {
        return;
    }

    try {
        if (!(await deleteBugReport(getRouteId(request)))) {
            response.status(404).json({ error: "El reporte ya no existe." });
            return;
        }

        response.json({ ok: true });
    } catch (error) {
        response.status(500).json({
            error: error instanceof Error ? error.message : "Unexpected error",
        });
    }
});

void start();
