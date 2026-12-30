import {
    AnimatedSprite,
    Container,
    Graphics,
    Sprite,
    Text,
    TextStyle,
    Texture,
} from "pixi.js";
import type { RefObject } from "react";
import type { BodyData, HelmetData, GraphicData } from "../../../types/game";
import type {
    CharacterSnapshot,
    PlayerHudState,
} from "../../../lib/aowProtocol";
import { TILE_SIZE } from "../../../lib/viewport";
import {
    getCharacterCrowdControlProgress,
    type Engine,
    type Character,
} from "../engine/Engine";
import {
    getBodySpritePosition,
    getDebugPositionLabelPosition,
    getEquipmentLayerZIndex,
    getEquipmentSpritePosition,
    getHeadSpritePosition,
    getHelmetSpritePosition,
    getNameLabelPosition,
    type BodyRenderMetrics,
} from "./characterLayout";
import {
    CLAN_TAG_HIGHLIGHT_COLOR,
    createCharacterClanTextStyle,
    createCharacterNameTextStyle,
    setStyleIfChanged,
    setTextIfChanged,
    setVisibilityIfChanged,
} from "./textStyles";
import {
    getCharacterClanLabel,
    getCharacterNameLabel,
    getCharacterRenderAlpha,
    shouldHighlightClanTag,
    shouldHideRemoteCharacterName,
} from "./visibility";
import { getRowZIndex, Z_INDEX_LAYERS } from "./mapLayers";
import { getMapRowLayerContainer } from "./rowLayerContainers";
import { syncEquipmentAura } from "./equipmentAuras";
import { getWarpedBodyTextures, isSmallRaceBodyId, resolveWarpRaceBodyId, setLayoutBodyData } from "./armorWarp";
import { rememberBreathBase } from "./breathing";

export function shouldRenderHead(
    engine: Engine,
    entity: Pick<Character, "idHead" | "idBody" | "isNpc" | "nameCharacter">,
): boolean {
    if (!entity.idHead || entity.idHead <= 0) {
        return false;
    }

    if (!entity.isNpc || !engine.npcsDB) {
        return true;
    }

    const matchingNpc = Object.values(engine.npcsDB).find(
        (npc) =>
            npc.name === entity.nameCharacter &&
            npc.idBody === entity.idBody &&
            npc.idHead === 0,
    );

    return !matchingNpc;
}

export function ensureCharacterBodyReady(
    engine: Engine,
    entity: Character,
    preloadGraphicIds: (engine: Engine, graphicIds: string[]) => Promise<void>,
): Promise<void> {
    if (!engine.bodiesDB || !engine.graphicsDB || engine.isDestroyed) {
        return Promise.resolve();
    }

    const bodyData = engine.bodiesDB[entity.idBody.toString()];
    if (!bodyData) {
        return Promise.resolve();
    }

    // Con hoja de ataque (engine/creatureAttack.ts), sus texturas bajan junto con las de caminar.
    const attackBody = engine.bodiesDB[String((bodyData as { ataque?: number }).ataque ?? 0)];
    const graphicIds = [bodyData, ...(attackBody ? [attackBody] : [])]
        .flatMap((body) => [body["1"], body["2"], body["3"], body["4"]])
        .filter((graphicId) => Number.isFinite(graphicId) && graphicId > 0)
        .map((graphicId) => String(graphicId));

    if (
        graphicIds.length === 0 ||
        graphicIds.every(
            (graphicId) =>
                engine.textureCache.has(graphicId) ||
                engine.animatedTextureCache.has(graphicId),
        )
    ) {
        return Promise.resolve();
    }

    return preloadGraphicIds(engine, graphicIds).then(() => {
        if (engine.isDestroyed) {
            return;
        }

        engine.requestCharacterRerender?.(entity.id);
    });
}

function assignNakedBodyIfMissing(
    entity: Character,
    resolveNakedBodyIdFromHeadId: (headId: number) => number | null,
): void {
    if (entity.idBody > 0) {
        return;
    }

    const nakedBodyId = resolveNakedBodyIdFromHeadId(entity.idHead);
    if (nakedBodyId) {
        entity.idBody = nakedBodyId;
    }
}

export function resolveBodyRenderState(
    engine: Engine,
    entity: Character,
    resolveNakedBodyIdFromHeadId: (headId: number) => number | null,
) {
    if (!engine.bodiesDB) {
        return null;
    }

    const actualBodyData = engine.bodiesDB[entity.idBody.toString()];
    const actualBodyGraphicId =
        actualBodyData?.[
            entity.heading.toString() as keyof typeof actualBodyData
        ];
    const hasActualBodyReady = Boolean(
        actualBodyGraphicId &&
        (engine.textureCache.has(actualBodyGraphicId.toString()) ||
            engine.animatedTextureCache.has(actualBodyGraphicId.toString())),
    );

    if (actualBodyData && hasActualBodyReady) {
        return {
            bodyData: actualBodyData,
            isFallback: false,
        };
    }

    const nakedBodyId = resolveNakedBodyIdFromHeadId(entity.idHead);
    const fallbackBodyData = nakedBodyId
        ? engine.bodiesDB[nakedBodyId.toString()]
        : null;

    if (fallbackBodyData) {
        return {
            bodyData: fallbackBodyData,
            isFallback: true,
        };
    }

    if (actualBodyData) {
        return {
            bodyData: actualBodyData,
            isFallback: false,
        };
    }

    return null;
}

type CharacterRendererDeps = {
    canUseEngineContainer: (
        engine: Engine,
        container: Container | null | undefined,
    ) => boolean;
    loadCharacterTextures: (
        engine: Engine,
        graphicId: number,
        graphicData: GraphicData,
    ) => Promise<Texture[] | null>;
    loadSingleTexture: (
        engine: Engine,
        graphicId: number,
        graphicData: GraphicData,
    ) => Promise<Texture | null>;
    resolveNakedBodyIdFromHeadId: (headId: number) => number | null;
    preloadGraphicIds: (engine: Engine, graphicIds: string[]) => Promise<void>;
    collectCharacterGraphicIds: (
        engine: Engine,
        snapshot: CharacterSnapshot,
        options?: { includeBody?: boolean },
    ) => string[];
    syncEntityFX: (engine: Engine, entityId: number) => Promise<void>;
    syncDialogBubble: (engine: Engine, entityId: number) => void;
    removeDialogBubbleFromContainer: (
        container: Container | null | undefined,
    ) => void;
    removeDialogBubbleFromOverlay: (engine: Engine, entityId: number) => void;
    unregisterContainerCullEntries: (
        engine: Engine,
        container: Container,
    ) => void;
    destroyDisplayObjectSafely: (
        displayObject: any,
        options?: { children?: boolean },
    ) => void;
    createDebugPositionLabel: (text: string) => Text;
    formatCharacterAnimationDebugLabel: (character: Character) => string;
    shouldHideRemoteCharacterBody: (
        entity: Character,
        localCharacterId: number | undefined,
        partyMemberIds: Set<string>,
    ) => boolean;
    playerHudRef: RefObject<PlayerHudState | null>;
    partyMemberIdsRef: RefObject<Set<string>>;
};

type CharacterDisplayStorageKey =
    | "bodySprite"
    | "headSprite"
    | "helmetSprite"
    | "weaponSprite"
    | "shieldSprite"
    | "nameLabel"
    | "clanLabel"
    | "questMarker"
    | "debugPositionLabel"
    | "crowdControlBarBg"
    | "crowdControlBarFill"
    | "healthBarBg"
    | "healthBarFill"
    | "botHealthBarBg"
    | "botHealthBarFill"
    | "botHealthLabel"
    | "botManaBarBg"
    | "botManaBarFill"
    | "botManaLabel";

type CharacterDisplayContainer = Container & {
    bodySprite?: AnimatedSprite;
    headSprite?: Sprite;
    helmetSprite?: Sprite;
    weaponSprite?: AnimatedSprite;
    shieldSprite?: AnimatedSprite;
    nameLabel?: Text;
    clanLabel?: Text;
    questMarker?: Text;
    debugPositionLabel?: Text;
    crowdControlBarBg?: Graphics;
    crowdControlBarFill?: Graphics;
    healthBarBg?: Graphics;
    healthBarFill?: Graphics;
    botHealthBarBg?: Graphics;
    botHealthBarFill?: Graphics;
    botHealthLabel?: Text;
    botManaBarBg?: Graphics;
    botManaBarFill?: Graphics;
    botManaLabel?: Text;
    bodyMetrics?: BodyRenderMetrics;
};

const BOT_RESOURCE_LABEL_STYLE = new TextStyle({
    fontFamily: "Verdana",
    fontSize: 9,
    lineHeight: 9,
    fontWeight: "700",
    fill: 0xffffff,
    stroke: { color: 0x000000, width: 2 },
    align: "center",
});

const QUEST_MARKER_STYLE = new TextStyle({
    fontFamily: "Verdana",
    fontSize: 22,
    lineHeight: 22,
    fontWeight: "900",
    fill: 0xfacc15,
    stroke: { color: 0x1c1917, width: 4 },
    dropShadow: {
        color: 0x000000,
        blur: 3,
        alpha: 0.35,
        distance: 1,
    },
    align: "center",
});

const QUEST_MARKER_IN_PROGRESS_STYLE = new TextStyle({
    fontFamily: "Verdana",
    fontSize: 22,
    lineHeight: 22,
    fontWeight: "900",
    fill: 0xa8a29e,
    stroke: { color: 0x1c1917, width: 4 },
    dropShadow: {
        color: 0x000000,
        blur: 3,
        alpha: 0.35,
        distance: 1,
    },
    align: "center",
});

function getCharacterStatusBarLayout(
    bodyMetrics: BodyRenderMetrics,
    entity: Character,
    options: {
        showClanLabel?: boolean;
    },
) {
    const barWidth = 50;
    const barHeight = 6;
    const centerX = entity.isNpc
        ? TILE_SIZE / 2
        : bodyMetrics.x + bodyMetrics.width / 2;
    const barX = Math.round(centerX - barWidth / 2);
    const nameplateY = getNameLabelPosition(bodyMetrics).y;
    const baseBarY = entity.isNpc
        ? Math.round(bodyMetrics.y + bodyMetrics.height + 4)
        : Math.round(nameplateY + (options.showClanLabel ? 30 : 17));

    return {
        barWidth,
        barHeight,
        barX,
        baseBarY,
    };
}

function shouldShowCrowdControlBar(
    entity: Character,
    options: {
        hideBody: boolean;
        showNameplate?: boolean;
    },
): boolean {
    return Boolean(
        !options.hideBody &&
        !entity.dead &&
        (entity.inmovilizado || entity.paralizado),
    );
}

function drawStyledStatusBar(
    background: Graphics,
    fill: Graphics,
    options: {
        x: number;
        y: number;
        width: number;
        height: number;
        progress: number;
        trackColor: number;
        fillColor: number;
    },
) {
    const fillPadding = 1;
    const innerWidth = Math.max(0, options.width - fillPadding * 2);
    const innerHeight = Math.max(0, options.height - fillPadding * 2);
    const fillWidth = Math.round(innerWidth * options.progress);

    background.scale.set(1, 1);
    fill.scale.set(1, 1);

    background.clear();
    background
        .roundRect(0, 0, options.width, options.height, 4)
        .fill({ color: 0x08111f, alpha: 0.96 })
        .stroke({ color: 0x000000, alpha: 0.5, width: 1 });
    background
        .roundRect(fillPadding, fillPadding, innerWidth, innerHeight, 3)
        .fill({ color: options.trackColor, alpha: 0.9 });
    background.position.set(options.x, options.y);

    fill.clear();

    if (fillWidth > 0) {
        fill.roundRect(
            fillPadding,
            fillPadding,
            fillWidth,
            innerHeight,
            3,
        ).fill({
            color: options.fillColor,
            alpha: 0.98,
        });

        if (fillWidth > 4 && innerHeight > 2) {
            fill.roundRect(
                fillPadding + 1,
                fillPadding + 1,
                fillWidth - 2,
                1,
                1,
            ).fill({
                color: 0xffffff,
                alpha: 0.18,
            });
        }
    }

    fill.position.set(options.x, options.y);
}

function ensureGraphicsCharacterChild(
    container: CharacterDisplayContainer,
    key: CharacterDisplayStorageKey,
    tag: string,
): Graphics {
    let graphic = getStoredCharacterChild<Graphics>(container, key, tag);

    if (!graphic) {
        graphic = new Graphics();
        (graphic as any)[tag] = true;
        container.addChild(graphic);
        (container as any)[key] = graphic;
    } else if (graphic.parent !== container) {
        container.addChild(graphic);
    }

    graphic.visible = true;
    graphic.alpha = 1;
    return graphic;
}

function ensureCrowdControlBar(
    container: CharacterDisplayContainer,
    bodyMetrics: BodyRenderMetrics,
    entity: Character,
    options: {
        hideBody: boolean;
        showNameplate?: boolean;
        showClanLabel?: boolean;
    },
    destroyDisplayObjectSafely: CharacterRendererDeps["destroyDisplayObjectSafely"],
): void {
    const progress = getCharacterCrowdControlProgress(entity, Date.now());
    const shouldShow =
        shouldShowCrowdControlBar(entity, options) && progress > 0;

    if (!shouldShow) {
        removeStoredCharacterChild(
            container,
            "crowdControlBarBg",
            "isCrowdControlBarBg",
            destroyDisplayObjectSafely,
        );
        removeStoredCharacterChild(
            container,
            "crowdControlBarFill",
            "isCrowdControlBarFill",
            destroyDisplayObjectSafely,
        );
        return;
    }

    const { barWidth, barHeight, barX, baseBarY } = getCharacterStatusBarLayout(
        bodyMetrics,
        entity,
        options,
    );

    const background = ensureGraphicsCharacterChild(
        container,
        "crowdControlBarBg",
        "isCrowdControlBarBg",
    );
    background.zIndex = 0.55;

    const fill = ensureGraphicsCharacterChild(
        container,
        "crowdControlBarFill",
        "isCrowdControlBarFill",
    );
    drawStyledStatusBar(background, fill, {
        x: barX,
        y: baseBarY,
        width: barWidth,
        height: barHeight,
        progress,
        trackColor: 0x3a2a06,
        fillColor: 0xfacc15,
    });
    fill.zIndex = 0.56;
}

function ensureHealthBar(
    container: CharacterDisplayContainer,
    bodyMetrics: BodyRenderMetrics,
    entity: Character,
    options: {
        hideBody: boolean;
        showNameplate?: boolean;
        showClanLabel?: boolean;
        showHealthBar: boolean;
    },
    destroyDisplayObjectSafely: CharacterRendererDeps["destroyDisplayObjectSafely"],
): void {
    const maxHp = Number(entity.maxHp ?? 0);
    const currentHp = Number(entity.hp ?? entity.tHp ?? 0);
    const progress =
        maxHp > 0 ? Math.max(0, Math.min(1, currentHp / maxHp)) : 0;
    const shouldShow =
        options.showHealthBar &&
        entity.isNpc &&
        !options.hideBody &&
        !entity.dead &&
        maxHp > 0;

    if (!shouldShow) {
        removeStoredCharacterChild(
            container,
            "healthBarBg",
            "isHealthBarBg",
            destroyDisplayObjectSafely,
        );
        removeStoredCharacterChild(
            container,
            "healthBarFill",
            "isHealthBarFill",
            destroyDisplayObjectSafely,
        );
        return;
    }

    const { barWidth, barHeight, barX, baseBarY } = getCharacterStatusBarLayout(
        bodyMetrics,
        entity,
        options,
    );
    const barY =
        baseBarY +
        (shouldShowCrowdControlBar(entity, options) ? barHeight + 3 : 0);
    const fillColor = 0xef4444;

    const background = ensureGraphicsCharacterChild(
        container,
        "healthBarBg",
        "isHealthBarBg",
    );
    background.zIndex = 0.53;

    const fill = ensureGraphicsCharacterChild(
        container,
        "healthBarFill",
        "isHealthBarFill",
    );
    drawStyledStatusBar(background, fill, {
        x: barX,
        y: barY,
        width: barWidth,
        height: barHeight,
        progress,
        trackColor: 0x3f0f17,
        fillColor,
    });
    fill.zIndex = 0.54;
}

function ensureQuestMarker(
    container: CharacterDisplayContainer,
    bodyMetrics: BodyRenderMetrics,
    entity: Character,
    options: {
        hideBody: boolean;
    },
    destroyDisplayObjectSafely: CharacterRendererDeps["destroyDisplayObjectSafely"],
): void {
    const status = Number(entity.questStatus ?? 0);
    const shouldShow = Boolean(entity.isNpc && !options.hideBody && !entity.dead && status > 0);

    if (!shouldShow) {
        removeStoredCharacterChild(
            container,
            "questMarker",
            "isQuestMarker",
            destroyDisplayObjectSafely,
        );
        return;
    }

    const marker = ensureTextCharacterChild(
        container,
        "questMarker",
        "isQuestMarker",
        () => {
            const label = new Text({
                text: "",
                style: QUEST_MARKER_STYLE,
            });
            label.anchor.set(0.5, 1);
            return label;
        },
    );
    setTextIfChanged(marker, status === 1 ? "!" : "?");
    setStyleIfChanged(
        marker,
        status === 2 ? QUEST_MARKER_IN_PROGRESS_STYLE : QUEST_MARKER_STYLE,
    );
    marker.x = Math.round(TILE_SIZE / 2);
    marker.y = Math.round(bodyMetrics.y - 8);
    marker.zIndex = 0.82;
    setVisibilityIfChanged(marker, true);
}

// Texto dorado debajo del cuerpo de una criatura que lo tiene (los entrenadores de clase: "Mago", "Clérigo"...).
// Va en la capa de los globos de chat, encima del mapa, para que no lo tapen cercas, árboles ni techos de las filas
// de abajo; se reacomoda en cada cuadro (entityOverlays.updateActiveDialogBubblePositions) y se borra cuando la
// criatura se va (removeNpcLabelFromOverlay).
type NpcOverlayLabel = Text & { npcLabelEntityId?: number; npcLabelOffsetX?: number; npcLabelOffsetY?: number };

function findNpcLabel(engine: Engine, entityId: number): NpcOverlayLabel | undefined {
    return engine.dialogOverlayContainer?.children.find(
        (child) => (child as NpcOverlayLabel).npcLabelEntityId === entityId,
    ) as NpcOverlayLabel | undefined;
}

export function removeNpcLabelFromOverlay(engine: Engine, entityId: number): void {
    const label = findNpcLabel(engine, entityId);
    if (!label) return;
    label.parent?.removeChild(label);
    label.destroy();
}

function ensureNpcLabel(
    engine: Engine,
    container: CharacterDisplayContainer,
    bodyMetrics: BodyRenderMetrics,
    entity: Character,
    hideBody: boolean,
): void {
    const overlay = engine.dialogOverlayContainer;
    const text = entity.isNpc ? String(entity.etiqueta ?? "").trim() : "";

    if (!overlay || !text || hideBody || entity.dead) {
        removeNpcLabelFromOverlay(engine, entity.id);
        return;
    }

    let label = findNpcLabel(engine, entity.id);
    if (!label) {
        label = new Text({
            text,
            style: createCharacterClanTextStyle(CLAN_TAG_HIGHLIGHT_COLOR),
        }) as NpcOverlayLabel;
        label.anchor.set(0.5, 0);
        label.npcLabelEntityId = entity.id;
        // Debajo de los globos de chat de la misma capa.
        label.zIndex = -1;
        overlay.addChild(label);
    }
    setTextIfChanged(label, text);
    const position = getNameLabelPosition(bodyMetrics);
    label.npcLabelOffsetX = position.x;
    label.npcLabelOffsetY = position.y;
    label.x = Math.round(container.x + position.x);
    label.y = Math.round(container.y + position.y);
    setVisibilityIfChanged(label, true);
}

function ensureAdminSummonedBotVitals(
    container: CharacterDisplayContainer,
    bodyMetrics: BodyRenderMetrics,
    entity: Character,
    options: {
        hideBody: boolean;
    },
    destroyDisplayObjectSafely: CharacterRendererDeps["destroyDisplayObjectSafely"],
): void {
    const shouldShow = Boolean(
        entity.adminSummonedBot && !options.hideBody && !entity.dead,
    );

    if (!shouldShow) {
        removeStoredCharacterChild(
            container,
            "botHealthBarBg",
            "isBotHealthBarBg",
            destroyDisplayObjectSafely,
        );
        removeStoredCharacterChild(
            container,
            "botHealthBarFill",
            "isBotHealthBarFill",
            destroyDisplayObjectSafely,
        );
        removeStoredCharacterChild(
            container,
            "botHealthLabel",
            "isBotHealthLabel",
            destroyDisplayObjectSafely,
        );
        removeStoredCharacterChild(
            container,
            "botManaBarBg",
            "isBotManaBarBg",
            destroyDisplayObjectSafely,
        );
        removeStoredCharacterChild(
            container,
            "botManaBarFill",
            "isBotManaBarFill",
            destroyDisplayObjectSafely,
        );
        removeStoredCharacterChild(
            container,
            "botManaLabel",
            "isBotManaLabel",
            destroyDisplayObjectSafely,
        );
        return;
    }

    const barWidth = 58;
    const barHeight = 8;
    const { barX, baseBarY } = getCharacterStatusBarLayout(
        bodyMetrics,
        entity,
        {
            showClanLabel: Boolean(getCharacterClanLabel(entity)),
        },
    );
    const firstBarY = baseBarY;
    const secondBarY = firstBarY + barHeight + 4;
    const currentHp = Number(entity.hp ?? entity.tHp ?? 0);
    const maxHp = Number(entity.maxHp ?? 0);
    const currentMana = Number(entity.mana ?? entity.tMana ?? 0);
    const maxMana = Number(entity.maxMana ?? 0);
    const hpProgress =
        maxHp > 0 ? Math.max(0, Math.min(1, currentHp / maxHp)) : 0;
    const manaProgress =
        maxMana > 0 ? Math.max(0, Math.min(1, currentMana / maxMana)) : 0;

    const healthBackground = ensureGraphicsCharacterChild(
        container,
        "botHealthBarBg",
        "isBotHealthBarBg",
    );
    const healthFill = ensureGraphicsCharacterChild(
        container,
        "botHealthBarFill",
        "isBotHealthBarFill",
    );
    drawStyledStatusBar(healthBackground, healthFill, {
        x: barX,
        y: firstBarY,
        width: barWidth,
        height: barHeight,
        progress: hpProgress,
        trackColor: 0x3f0f17,
        fillColor: 0xef4444,
    });
    healthBackground.zIndex = 0.53;
    healthFill.zIndex = 0.54;

    const healthLabel = ensureTextCharacterChild(
        container,
        "botHealthLabel",
        "isBotHealthLabel",
        () => new Text({ text: "", style: BOT_RESOURCE_LABEL_STYLE }),
    );
    setTextIfChanged(healthLabel, `${currentHp}/${maxHp}`);
    healthLabel.style = BOT_RESOURCE_LABEL_STYLE;
    healthLabel.x = Math.round(barX + (barWidth - healthLabel.width) / 2);
    healthLabel.y = Math.round(firstBarY - 1);
    healthLabel.zIndex = 0.55;

    const manaBackground = ensureGraphicsCharacterChild(
        container,
        "botManaBarBg",
        "isBotManaBarBg",
    );
    const manaFill = ensureGraphicsCharacterChild(
        container,
        "botManaBarFill",
        "isBotManaBarFill",
    );
    drawStyledStatusBar(manaBackground, manaFill, {
        x: barX,
        y: secondBarY,
        width: barWidth,
        height: barHeight,
        progress: manaProgress,
        trackColor: 0x172554,
        fillColor: 0x3b82f6,
    });
    manaBackground.zIndex = 0.56;
    manaFill.zIndex = 0.57;

    const manaLabel = ensureTextCharacterChild(
        container,
        "botManaLabel",
        "isBotManaLabel",
        () => new Text({ text: "", style: BOT_RESOURCE_LABEL_STYLE }),
    );
    setTextIfChanged(manaLabel, `${currentMana}/${maxMana}`);
    manaLabel.style = BOT_RESOURCE_LABEL_STYLE;
    manaLabel.x = Math.round(barX + (barWidth - manaLabel.width) / 2);
    manaLabel.y = Math.round(secondBarY - 1);
    manaLabel.zIndex = 0.58;
}

function getStoredCharacterChild<
    T extends AnimatedSprite | Sprite | Text | Graphics,
>(
    container: CharacterDisplayContainer,
    key: CharacterDisplayStorageKey,
    tag: string,
): T | undefined {
    const storedChild = container[key] as T | undefined;

    if (storedChild && !storedChild.destroyed) {
        return storedChild;
    }

    const child = container.children.find((candidate) =>
        Boolean((candidate as any)[tag]),
    ) as T | undefined;

    if (child) {
        (container as any)[key] = child;
    }

    return child;
}

function removeStoredCharacterChild(
    container: CharacterDisplayContainer,
    key: CharacterDisplayStorageKey,
    tag: string,
    destroyDisplayObjectSafely: CharacterRendererDeps["destroyDisplayObjectSafely"],
): void {
    const child = getStoredCharacterChild(container, key, tag);

    if (!child) {
        return;
    }

    if (child.parent === container) {
        container.removeChild(child);
    }

    destroyDisplayObjectSafely(child as any);
    delete (container as any)[key];
}

function characterTexturesMatch(
    currentTextures: AnimatedSprite["textures"],
    nextTextures: Texture[],
): boolean {
    if (currentTextures.length !== nextTextures.length) {
        return false;
    }

    return nextTextures.every((texture, index) => {
        const currentTexture = currentTextures[index];
        return (
            currentTexture === texture ||
            (currentTexture instanceof Texture && currentTexture === texture)
        );
    });
}

function ensureAnimatedCharacterChild(
    container: CharacterDisplayContainer,
    key: CharacterDisplayStorageKey,
    tag: string,
    textures: Texture[],
): AnimatedSprite {
    let sprite = getStoredCharacterChild<AnimatedSprite>(container, key, tag);

    if (!sprite) {
        sprite = new AnimatedSprite({
            textures,
            autoUpdate: true,
            autoPlay: false,
        });
        sprite.loop = true;
        sprite.gotoAndStop(0);
        (sprite as any)[tag] = true;
        container.addChild(sprite);
        (container as any)[key] = sprite;
        sprite.alpha = 1;
        sprite.visible = true;
        return sprite;
    }

    if (sprite.parent !== container) {
        container.addChild(sprite);
    }

    if (!characterTexturesMatch(sprite.textures, textures)) {
        const wasPlaying = sprite.playing;
        sprite.textures = textures;
        if (wasPlaying && textures.length > 1) {
            sprite.gotoAndPlay(0);
        } else {
            sprite.gotoAndStop(0);
        }
    }

    sprite.alpha = 1;
    sprite.visible = true;
    return sprite;
}

function attachWalkFrameMs(
    sprite: AnimatedSprite,
    graphicData?: GraphicData,
): void {
    const speed = Number(graphicData?.speed);
    (sprite as { walkFrameMs?: number }).walkFrameMs =
        Number.isFinite(speed) && speed >= 20 ? speed : 1000 / 18;
}

// Armadura adaptada a la silueta de la raza (rendering/armorWarp.ts). Devuelve los cuadros deformados
// y el cuerpo de la raza, que manda en la ubicación de cabeza / casco y en la velocidad de animación.
async function resolveArmorWarp(
    engine: Engine,
    entity: Character,
    direction: string,
    bodyGraphicId: number,
    bodyTextures: Texture[],
    deps: Pick<
        CharacterRendererDeps,
        "loadCharacterTextures" | "resolveNakedBodyIdFromHeadId"
    >,
): Promise<{ textures: Texture[]; bodyData: BodyData; graphicData: GraphicData } | null> {
    const raceBodyId = resolveWarpRaceBodyId(
        entity,
        engine.objectsDB,
        deps.resolveNakedBodyIdFromHeadId,
        engine.bodiesDB,
    );
    const raceBodyData = raceBodyId
        ? engine.bodiesDB?.[raceBodyId.toString()]
        : undefined;
    const raceGraphicId = raceBodyData?.[direction as "1" | "2" | "3" | "4"];
    const raceGraphicData = raceGraphicId
        ? engine.graphicsDB?.[raceGraphicId.toString()]
        : undefined;
    if (!raceBodyData || !raceGraphicId || !raceGraphicData) return null;

    let raceTextures = engine.animatedTextureCache.get(raceGraphicId.toString());
    if (!raceTextures) {
        const loadedTextures = await deps.loadCharacterTextures(
            engine,
            raceGraphicId,
            raceGraphicData,
        );
        if (!loadedTextures) return null;
        raceTextures = loadedTextures;
        engine.animatedTextureCache.set(raceGraphicId.toString(), loadedTextures);
    }
    const fitHeight = isSmallRaceBodyId(raceBodyId);
    const textures = getWarpedBodyTextures(
        `${bodyGraphicId}>${raceGraphicId}${fitHeight ? ":fit" : ""}`,
        bodyTextures,
        raceTextures,
        fitHeight,
    );
    return textures
        ? { textures, bodyData: raceBodyData, graphicData: raceGraphicData }
        : null;
}

function ensureSpriteCharacterChild(
    container: CharacterDisplayContainer,
    key: CharacterDisplayStorageKey,
    tag: string,
    texture: Texture,
): Sprite {
    let sprite = getStoredCharacterChild<Sprite>(container, key, tag);

    if (!sprite) {
        sprite = new Sprite(texture);
        (sprite as any)[tag] = true;
        container.addChild(sprite);
        (container as any)[key] = sprite;
    } else {
        sprite.texture = texture;
        if (sprite.parent !== container) {
            container.addChild(sprite);
        }
    }

    sprite.alpha = 1;
    sprite.visible = true;
    return sprite;
}

function ensureTextCharacterChild(
    container: CharacterDisplayContainer,
    key: CharacterDisplayStorageKey,
    tag: string,
    createLabel: () => Text,
): Text {
    let label = getStoredCharacterChild<Text>(container, key, tag);

    if (!label) {
        label = createLabel();
        (label as any)[tag] = true;
        container.addChild(label);
        (container as any)[key] = label;
    } else if (label.parent !== container) {
        container.addChild(label);
    }

    return label;
}

export async function renderRemoteCharacter(
    engine: Engine,
    entity: Character | null | undefined,
    deps: CharacterRendererDeps,
): Promise<void> {
    if (
        !entity ||
        !deps.canUseEngineContainer(engine, engine.mapContainer) ||
        !engine.bodiesDB ||
        !engine.headsDB ||
        !engine.graphicsDB ||
        entity.tthoney ||
        entity.id === engine.user?.id
    ) {
        return;
    }

    const renderRequestId =
        (engine.remoteEntityRenderRequestIds.get(entity.id) ?? 0) + 1;
    engine.remoteEntityRenderRequestIds.set(entity.id, renderRequestId);
    const isStaleRender = () =>
        engine.remoteEntityRenderRequestIds.get(entity.id) !== renderRequestId;

    const previousContainer = engine.remoteEntities.get(entity.id) as
        | CharacterDisplayContainer
        | undefined;

    assignNakedBodyIfMissing(entity, deps.resolveNakedBodyIdFromHeadId);

    const bodyRenderState = resolveBodyRenderState(
        engine,
        entity,
        deps.resolveNakedBodyIdFromHeadId,
    );
    const bodyData = bodyRenderState?.bodyData;
    if (!bodyData) return;

    const shouldAbortRender = () =>
        engine.isDestroyed ||
        isStaleRender() ||
        !deps.canUseEngineContainer(engine, engine.mapContainer);

    const direction = entity.heading.toString();

    const weaponData = entity.idWeapon
        ? engine.weaponsDB?.[entity.idWeapon.toString()]
        : undefined;
    const shieldData = entity.idShield
        ? engine.shieldsDB?.[entity.idShield.toString()]
        : undefined;
    const helmetData = entity.idHelmet
        ? engine.helmetsDB?.[entity.idHelmet.toString()]
        : undefined;

    if (bodyRenderState?.isFallback) {
        void ensureCharacterBodyReady(
            engine,
            entity,
            deps.preloadGraphicIds,
        ).catch((error) => {
            console.warn(
                `Failed to load body ${entity.idBody} in background:`,
                error,
            );
        });
    }

    const bodyGraphicId = bodyData[direction as "1" | "2" | "3" | "4"];
    const bodyGraphicData = engine.graphicsDB[bodyGraphicId.toString()];
    if (!bodyGraphicData) return;

    let weaponTextures: Texture[] | undefined;
    let shieldTextures: Texture[] | undefined;
    let headTexture: Texture | undefined;
    let helmetTexture: Texture | undefined;

    let bodyTextures = engine.animatedTextureCache.get(
        bodyGraphicId.toString(),
    );
    if (!bodyTextures) {
        const loadedTextures = await deps.loadCharacterTextures(
            engine,
            bodyGraphicId,
            bodyGraphicData,
        );
        if (shouldAbortRender()) return;
        if (loadedTextures) {
            bodyTextures = loadedTextures;
            engine.animatedTextureCache.set(
                bodyGraphicId.toString(),
                loadedTextures,
            );
        }
    }
    if (shouldAbortRender()) return;
    if (!bodyTextures || bodyTextures.length === 0) return;

    let layoutBodyData = bodyData;
    let walkGraphicData = bodyGraphicData;
    if (!bodyRenderState?.isFallback) {
        const warp = await resolveArmorWarp(
            engine,
            entity,
            direction,
            bodyGraphicId,
            bodyTextures,
            deps,
        );
        if (shouldAbortRender()) return;
        if (warp) {
            bodyTextures = warp.textures;
            layoutBodyData = warp.bodyData;
            walkGraphicData = warp.graphicData;
        }
    }

    if (weaponData) {
        const weaponGraphicId =
            weaponData[direction as "1" | "2" | "3" | "4"];
        const weaponGraphicData = engine.graphicsDB[weaponGraphicId.toString()];
        if (weaponGraphicData) {
            weaponTextures = engine.animatedTextureCache.get(
                weaponGraphicId.toString(),
            );
            if (!weaponTextures) {
                const loadedTextures = await deps.loadCharacterTextures(
                    engine,
                    weaponGraphicId,
                    weaponGraphicData,
                );
                if (shouldAbortRender()) return;
                if (loadedTextures) {
                    weaponTextures = loadedTextures;
                    engine.animatedTextureCache.set(
                        weaponGraphicId.toString(),
                        loadedTextures,
                    );
                }
            }

            if (shouldAbortRender()) return;
        }
    }

    if (shieldData) {
        const shieldGraphicId =
            shieldData[direction as "1" | "2" | "3" | "4"];
        const shieldGraphicData = engine.graphicsDB[shieldGraphicId.toString()];
        if (shieldGraphicData) {
            shieldTextures = engine.animatedTextureCache.get(
                shieldGraphicId.toString(),
            );
            if (!shieldTextures) {
                const loadedTextures = await deps.loadCharacterTextures(
                    engine,
                    shieldGraphicId,
                    shieldGraphicData,
                );
                if (shouldAbortRender()) return;
                if (loadedTextures) {
                    shieldTextures = loadedTextures;
                    engine.animatedTextureCache.set(
                        shieldGraphicId.toString(),
                        loadedTextures,
                    );
                }
            }

            if (shouldAbortRender()) return;
        }
    }

    const headData = shouldRenderHead(engine, entity)
        ? engine.headsDB[entity.idHead.toString()]
        : undefined;
    if (headData && entity.idHead > 0) {
        const headGraphicId = headData[direction as keyof typeof headData];
        if (headGraphicId > 0) {
            headTexture = engine.textureCache.get(headGraphicId.toString());
            if (!headTexture) {
                const headGraphicData =
                    engine.graphicsDB[headGraphicId.toString()];
                if (headGraphicData) {
                    const loadedTexture = await deps.loadSingleTexture(
                        engine,
                        headGraphicId,
                        headGraphicData,
                    );
                    if (shouldAbortRender()) return;
                    if (loadedTexture) {
                        headTexture = loadedTexture;
                        engine.textureCache.set(
                            headGraphicId.toString(),
                            loadedTexture,
                        );
                    }
                }
            }

            if (shouldAbortRender()) return;
        }
    }

    if (helmetData && (entity.idHelmet ?? 0) > 0) {
        const helmetGraphicId = helmetData[direction as keyof HelmetData];
        if (helmetGraphicId > 0) {
            helmetTexture = engine.textureCache.get(helmetGraphicId.toString());
            if (!helmetTexture) {
                const helmetGraphicData =
                    engine.graphicsDB[helmetGraphicId.toString()];
                if (helmetGraphicData) {
                    const loadedTexture = await deps.loadSingleTexture(
                        engine,
                        helmetGraphicId,
                        helmetGraphicData,
                    );
                    if (shouldAbortRender()) return;
                    if (loadedTexture) {
                        helmetTexture = loadedTexture;
                        engine.textureCache.set(
                            helmetGraphicId.toString(),
                            loadedTexture,
                        );
                    }
                }
            }

            if (shouldAbortRender()) return;
        }
    }

    if (shouldAbortRender()) {
        return;
    }

    const container = (previousContainer ??
        new Container()) as CharacterDisplayContainer;
    if (!previousContainer) {
        container.sortableChildren = true;
    }

    container.alpha = getCharacterRenderAlpha(entity, engine.runtimeTiming, {
        localPartyMemberIds: deps.partyMemberIdsRef.current,
        localClanTag: engine.user?.clan,
        isAdminViewer: deps.playerHudRef.current?.privileges === 1,
    });
    container.x = Math.round(
        engine.tileToWorldX(entity.pos.x, entity.map) + entity.moveOffsetX,
    );
    container.y = Math.round(
        engine.tileToWorldY(entity.pos.y, entity.map) + entity.moveOffsetY,
    );
    container.zIndex = getRowZIndex(
        entity.pos.y - (entity.addtoUserPos?.y ?? 0),
        Z_INDEX_LAYERS.CHARACTER,
    );

    const bodySprite = ensureAnimatedCharacterChild(
        container,
        "bodySprite",
        "isRemoteBody",
        bodyTextures,
    );
    attachWalkFrameMs(bodySprite, walkGraphicData);
    setLayoutBodyData(container, entity.idBody, layoutBodyData);
    const bodyPosition = getBodySpritePosition(bodyTextures[0], layoutBodyData);
    bodySprite.x = bodyPosition.x;
    bodySprite.y = bodyPosition.y;
    bodySprite.zIndex = 0.2;
    const bodyMetrics: BodyRenderMetrics = {
        x: bodySprite.x,
        y: bodySprite.y,
        width: bodyTextures[0].width,
        height: bodyTextures[0].height,
    };
    (bodySprite as any).renderMetrics = bodyMetrics;
    container.bodyMetrics = bodyMetrics;

    const hideBody = deps.shouldHideRemoteCharacterBody(
        entity,
        engine.user?.id,
        deps.partyMemberIdsRef.current,
    );
    bodySprite.visible = !hideBody;

    if (weaponTextures && weaponTextures.length > 0) {
        const weaponSprite = ensureAnimatedCharacterChild(
            container,
            "weaponSprite",
            "isRemoteWeapon",
            weaponTextures,
        );
        const weaponPosition = getEquipmentSpritePosition(
            "weapon",
            weaponTextures[0],
            layoutBodyData.headOffsetY,
            weaponData,
        );
        weaponSprite.x = Math.round(weaponPosition.x);
        weaponSprite.y = Math.round(weaponPosition.y);
        rememberBreathBase(weaponSprite);
        weaponSprite.zIndex = getEquipmentLayerZIndex(entity.heading).weapon;
        weaponSprite.visible = !hideBody;
    } else {
        removeStoredCharacterChild(
            container,
            "weaponSprite",
            "isRemoteWeapon",
            deps.destroyDisplayObjectSafely,
        );
    }

    if (shieldTextures && shieldTextures.length > 0) {
        const shieldSprite = ensureAnimatedCharacterChild(
            container,
            "shieldSprite",
            "isRemoteShield",
            shieldTextures,
        );
        const shieldPosition = getEquipmentSpritePosition(
            "shield",
            shieldTextures[0],
            layoutBodyData.headOffsetY,
            shieldData,
        );
        shieldSprite.x = Math.round(shieldPosition.x);
        shieldSprite.y = Math.round(shieldPosition.y);
        rememberBreathBase(shieldSprite);
        shieldSprite.zIndex = getEquipmentLayerZIndex(entity.heading).shield;
        shieldSprite.visible = !hideBody;
    } else {
        removeStoredCharacterChild(
            container,
            "shieldSprite",
            "isRemoteShield",
            deps.destroyDisplayObjectSafely,
        );
    }

    if (headTexture) {
        const headSprite = ensureSpriteCharacterChild(
            container,
            "headSprite",
            "isRemoteHead",
            headTexture,
        );
        const headPosition = getHeadSpritePosition(
            bodyMetrics,
            layoutBodyData,
            headTexture,
        );
        headSprite.x = Math.round(headPosition.x);
        headSprite.y = Math.round(headPosition.y);
        headSprite.zIndex = 0.25;
        headSprite.visible = !hideBody;
    } else {
        removeStoredCharacterChild(
            container,
            "headSprite",
            "isRemoteHead",
            deps.destroyDisplayObjectSafely,
        );
    }

    if (helmetTexture && helmetData) {
        const helmetSprite = ensureSpriteCharacterChild(
            container,
            "helmetSprite",
            "isRemoteHelmet",
            helmetTexture,
        );
        const helmetPosition = getHelmetSpritePosition(
            bodyMetrics,
            layoutBodyData,
            helmetTexture,
            helmetData,
            headTexture ?? helmetTexture,
        );
        helmetSprite.x = Math.round(helmetPosition.x);
        helmetSprite.y = Math.round(helmetPosition.y);
        helmetSprite.zIndex = 0.3;
        helmetSprite.visible = !hideBody;
    } else {
        removeStoredCharacterChild(
            container,
            "helmetSprite",
            "isRemoteHelmet",
            deps.destroyDisplayObjectSafely,
        );
    }

    const shouldShowRemoteName =
        !hideBody &&
        !shouldHideRemoteCharacterName(
            entity,
            deps.partyMemberIdsRef.current,
            engine.user?.clan,
            deps.playerHudRef.current?.privileges === 1,
        );

    const clanLabelText = !entity.isNpc ? getCharacterClanLabel(entity) : null;

    if (!entity.isNpc) {
        const labelPosition = getNameLabelPosition(bodyMetrics);
        const nameLabel = ensureTextCharacterChild(
            container,
            "nameLabel",
            "isRemoteName",
            () => {
                const label = new Text({
                    text: getCharacterNameLabel(entity),
                    style: createCharacterNameTextStyle(
                        entity.color || 0xffffff,
                    ),
                });
                label.anchor.set(0.5, 0);
                return label;
            },
        );
        setTextIfChanged(nameLabel, getCharacterNameLabel(entity));
        nameLabel.style = createCharacterNameTextStyle(
            entity.color || 0xffffff,
        );
        nameLabel.x = Math.round(labelPosition.x);
        nameLabel.y = Math.round(labelPosition.y);
        nameLabel.zIndex = 0.6;
        setVisibilityIfChanged(nameLabel, shouldShowRemoteName);

        if (clanLabelText) {
            const clanLabel = ensureTextCharacterChild(
                container,
                "clanLabel",
                "isRemoteClan",
                () => {
                    const label = new Text({
                        text: clanLabelText,
                        style: createCharacterClanTextStyle(
                            entity.color || 0xffffff,
                        ),
                    });
                    label.anchor.set(0.5, 0);
                    return label;
                },
            );
            setTextIfChanged(clanLabel, clanLabelText);
            setStyleIfChanged(
                clanLabel,
                createCharacterClanTextStyle(
                    shouldHighlightClanTag(
                        entity,
                        engine.user?.clan,
                        deps.playerHudRef.current,
                    )
                        ? CLAN_TAG_HIGHLIGHT_COLOR
                        : entity.color || 0xffffff,
                ),
            );
            clanLabel.x = Math.round(labelPosition.x);
            clanLabel.y = Math.round(labelPosition.y + 13);
            clanLabel.zIndex = 0.6;
            setVisibilityIfChanged(clanLabel, shouldShowRemoteName);
        } else {
            removeStoredCharacterChild(
                container,
                "clanLabel",
                "isRemoteClan",
                deps.destroyDisplayObjectSafely,
            );
        }
    } else {
        removeStoredCharacterChild(
            container,
            "nameLabel",
            "isRemoteName",
            deps.destroyDisplayObjectSafely,
        );
        removeStoredCharacterChild(
            container,
            "clanLabel",
            "isRemoteClan",
            deps.destroyDisplayObjectSafely,
        );
    }

    ensureNpcLabel(engine, container, bodyMetrics, entity, hideBody);

    ensureCrowdControlBar(
        container,
        bodyMetrics,
        entity,
        {
            hideBody,
            showNameplate: entity.isNpc ? Boolean(entity.etiqueta) : true,
            showClanLabel: entity.isNpc ? undefined : Boolean(clanLabelText),
        },
        deps.destroyDisplayObjectSafely,
    );
    ensureAdminSummonedBotVitals(
        container,
        bodyMetrics,
        entity,
        {
            hideBody,
        },
        deps.destroyDisplayObjectSafely,
    );
    ensureQuestMarker(
        container,
        bodyMetrics,
        entity,
        {
            hideBody,
        },
        deps.destroyDisplayObjectSafely,
    );
    ensureHealthBar(
        container,
        bodyMetrics,
        entity,
        {
            hideBody,
            showNameplate: entity.isNpc ? Boolean(entity.etiqueta && !hideBody) : shouldShowRemoteName,
            showClanLabel: entity.isNpc
                ? undefined
                : Boolean(clanLabelText && shouldShowRemoteName),
            // Los que se dibujan muy por debajo de su baldosa (el Abisal) la dejarían suelta: la suya es la de arriba de la pantalla.
            showHealthBar:
                !entity.adminSummonedBot &&
                Number(layoutBodyData?.baja ?? 0) < 100 &&
                (engine.healthBarEntityIds.has(entity.id) ||
                    engine.hoveredEntityId === entity.id),
        },
        deps.destroyDisplayObjectSafely,
    );

    const debugPositionLabel = ensureTextCharacterChild(
        container,
        "debugPositionLabel",
        "isDebugPosition",
        () => deps.createDebugPositionLabel("") as Text,
    );
    const debugLabelPosition = getDebugPositionLabelPosition(bodyMetrics);
    debugPositionLabel.x = Math.round(debugLabelPosition.x);
    debugPositionLabel.y = Math.round(debugLabelPosition.y);
    debugPositionLabel.zIndex = 0.7;
    setVisibilityIfChanged(debugPositionLabel, engine.isDebugMode && !hideBody);
    if (engine.isDebugMode && !hideBody) {
        setTextIfChanged(
            debugPositionLabel,
            deps.formatCharacterAnimationDebugLabel(entity),
        );
    }

    const characterLayerContainer = getMapRowLayerContainer(
        engine,
        engine.getWorldRow(entity.pos.y - (entity.addtoUserPos?.y ?? 0), entity.map),
        "character",
    );
    if (!characterLayerContainer) {
        return;
    }

    deps.removeDialogBubbleFromContainer(container);
    deps.removeDialogBubbleFromOverlay(engine, entity.id);
    if (container.parent !== characterLayerContainer) {
        characterLayerContainer.addChild(container);
    }
    engine.remoteEntities.set(entity.id, container);
    syncEquipmentAura(
        container,
        {
            body: entity.idBody,
            helmet: entity.idHelmet ?? 0,
            weapon: entity.idWeapon ?? 0,
            shield: entity.idShield ?? 0,
        },
        bodyMetrics,
        !hideBody && !entity.dead,
    );
    await deps.syncEntityFX(engine, entity.id);
    deps.syncDialogBubble(engine, entity.id);
}

export async function renderLocalPlayer(
    engine: Engine,
    deps: Omit<CharacterRendererDeps, "collectCharacterGraphicIds">,
): Promise<void> {
    if (
        !deps.canUseEngineContainer(engine, engine.playerContainer) ||
        !engine.user ||
        !engine.bodiesDB ||
        !engine.headsDB ||
        !engine.graphicsDB ||
        !engine.app
    ) {
        return;
    }

    const direction = engine.user.heading.toString();
    const renderRequestId = ((engine as any).playerRenderRequestId ?? 0) + 1;
    (engine as any).playerRenderRequestId = renderRequestId;
    (engine.playerContainer as any).lastDirection = direction;

    const isStaleRender = () =>
        (engine as any).playerRenderRequestId !== renderRequestId ||
        !deps.canUseEngineContainer(engine, engine.playerContainer);

    assignNakedBodyIfMissing(engine.user, deps.resolveNakedBodyIdFromHeadId);

    const bodyRenderState = resolveBodyRenderState(
        engine,
        engine.user,
        deps.resolveNakedBodyIdFromHeadId,
    );
    const bodyData = bodyRenderState?.bodyData;
    const headData = shouldRenderHead(engine, engine.user)
        ? engine.headsDB[engine.user.idHead.toString()]
        : undefined;
    const weaponData = engine.user.idWeapon
        ? engine.weaponsDB?.[engine.user.idWeapon.toString()]
        : undefined;
    const shieldData = engine.user.idShield
        ? engine.shieldsDB?.[engine.user.idShield.toString()]
        : undefined;
    const helmetData = engine.user.idHelmet
        ? engine.helmetsDB?.[engine.user.idHelmet.toString()]
        : undefined;

    if (!bodyData) {
        console.warn(`Body ${engine.user.idBody} not found`);
        return;
    }

    if (bodyRenderState?.isFallback) {
        void ensureCharacterBodyReady(
            engine,
            engine.user,
            deps.preloadGraphicIds,
        ).catch((error) => {
            console.warn("Failed to load local body in background:", error);
        });
    }

    const bodyGraphicId = bodyData[direction as "1" | "2" | "3" | "4"];
    const bodyGraphicData = engine.graphicsDB[bodyGraphicId.toString()];

    if (!bodyGraphicData) {
        console.warn(
            `Body graphic data not found for direction ${direction}, bodyGraphicId: ${bodyGraphicId}`,
        );
        return;
    }

    let bodyTextures = engine.animatedTextureCache.get(
        bodyGraphicId.toString(),
    );
    if (!bodyTextures) {
        const loadedTextures = await deps.loadCharacterTextures(
            engine,
            bodyGraphicId,
            bodyGraphicData,
        );
        if (isStaleRender()) return;
        if (loadedTextures) {
            bodyTextures = loadedTextures;
            engine.animatedTextureCache.set(
                bodyGraphicId.toString(),
                bodyTextures,
            );
        }
    }

    if (!bodyTextures || bodyTextures.length === 0) {
        console.warn(
            `No body textures found for bodyGraphicId: ${bodyGraphicId}`,
        );
        return;
    }

    if (isStaleRender()) {
        return;
    }

    let layoutBodyData = bodyData;
    let walkGraphicData = bodyGraphicData;
    if (!bodyRenderState?.isFallback) {
        const warp = await resolveArmorWarp(
            engine,
            engine.user,
            direction,
            bodyGraphicId,
            bodyTextures,
            deps,
        );
        if (isStaleRender()) return;
        if (warp) {
            bodyTextures = warp.textures;
            layoutBodyData = warp.bodyData;
            walkGraphicData = warp.graphicData;
        }
    }

    let weaponTextures: Texture[] | undefined;
    let shieldTextures: Texture[] | undefined;
    let headTexture: Texture | undefined;
    let helmetTexture: Texture | undefined;

    if (weaponData) {
        const weaponGraphicId =
            weaponData[direction as "1" | "2" | "3" | "4"];
        const weaponGraphicData = engine.graphicsDB[weaponGraphicId.toString()];

        if (weaponGraphicData) {
            weaponTextures = engine.animatedTextureCache.get(
                weaponGraphicId.toString(),
            );
            if (!weaponTextures) {
                const loadedTextures = await deps.loadCharacterTextures(
                    engine,
                    weaponGraphicId,
                    weaponGraphicData,
                );
                if (isStaleRender()) return;
                if (loadedTextures) {
                    weaponTextures = loadedTextures;
                    engine.animatedTextureCache.set(
                        weaponGraphicId.toString(),
                        loadedTextures,
                    );
                }
            }
        }
    }

    if (shieldData) {
        const shieldGraphicId =
            shieldData[direction as "1" | "2" | "3" | "4"];
        const shieldGraphicData = engine.graphicsDB[shieldGraphicId.toString()];

        if (shieldGraphicData) {
            shieldTextures = engine.animatedTextureCache.get(
                shieldGraphicId.toString(),
            );
            if (!shieldTextures) {
                const loadedTextures = await deps.loadCharacterTextures(
                    engine,
                    shieldGraphicId,
                    shieldGraphicData,
                );
                if (isStaleRender()) return;
                if (loadedTextures) {
                    shieldTextures = loadedTextures;
                    engine.animatedTextureCache.set(
                        shieldGraphicId.toString(),
                        loadedTextures,
                    );
                }
            }
        }
    }

    if (headData && engine.user.idHead > 0) {
        const headGraphicId = headData[direction as keyof typeof headData];
        if (headGraphicId > 0) {
            headTexture = engine.textureCache.get(headGraphicId.toString());
            if (!headTexture) {
                const headGraphicData =
                    engine.graphicsDB[headGraphicId.toString()];
                if (headGraphicData) {
                    const loadedTexture = await deps.loadSingleTexture(
                        engine,
                        headGraphicId,
                        headGraphicData,
                    );
                    if (isStaleRender()) return;
                    if (loadedTexture) {
                        headTexture = loadedTexture;
                        engine.textureCache.set(
                            headGraphicId.toString(),
                            headTexture,
                        );
                    }
                }
            }
        }
    }

    if (helmetData && (engine.user.idHelmet ?? 0) > 0) {
        const helmetGraphicId = helmetData[direction as keyof HelmetData];
        if (helmetGraphicId > 0) {
            helmetTexture = engine.textureCache.get(helmetGraphicId.toString());
            if (!helmetTexture) {
                const helmetGraphicData =
                    engine.graphicsDB[helmetGraphicId.toString()];
                if (helmetGraphicData) {
                    const loadedTexture = await deps.loadSingleTexture(
                        engine,
                        helmetGraphicId,
                        helmetGraphicData,
                    );
                    if (isStaleRender()) return;
                    if (loadedTexture) {
                        helmetTexture = loadedTexture;
                        engine.textureCache.set(
                            helmetGraphicId.toString(),
                            helmetTexture,
                        );
                    }
                }
            }
        }
    }

    if (isStaleRender()) {
        return;
    }

    const playerContainer = engine.playerContainer;
    if (!playerContainer) {
        return;
    }

    const container = playerContainer as CharacterDisplayContainer;
    const bodySprite = ensureAnimatedCharacterChild(
        container,
        "bodySprite",
        "isPlayerBody",
        bodyTextures,
    );
    attachWalkFrameMs(bodySprite, walkGraphicData);
    setLayoutBodyData(container, engine.user.idBody, layoutBodyData);
    const bodyPosition = getBodySpritePosition(bodyTextures[0], layoutBodyData);
    bodySprite.x = bodyPosition.x;
    bodySprite.y = bodyPosition.y;
    bodySprite.zIndex = 0.2;
    bodySprite.alpha = 1;
    bodySprite.visible = true;
    (bodySprite as any).bodyOffsetX = -bodyPosition.x;
    (bodySprite as any).bodyOffsetY = -bodyPosition.y;
    const bodyMetrics: BodyRenderMetrics = {
        x: bodySprite.x,
        y: bodySprite.y,
        width: bodyTextures[0].width,
        height: bodyTextures[0].height,
    };
    (bodySprite as any).renderMetrics = bodyMetrics;
    container.bodyMetrics = bodyMetrics;

    if (weaponTextures && weaponTextures.length > 0) {
        const weaponSprite = ensureAnimatedCharacterChild(
            container,
            "weaponSprite",
            "isPlayerWeapon",
            weaponTextures,
        );
        const weaponPosition = getEquipmentSpritePosition(
            "weapon",
            weaponTextures[0],
            layoutBodyData.headOffsetY,
            weaponData,
        );
        weaponSprite.x = Math.round(weaponPosition.x);
        weaponSprite.y = Math.round(weaponPosition.y);
        rememberBreathBase(weaponSprite);
        weaponSprite.zIndex = getEquipmentLayerZIndex(engine.user.heading).weapon;
    } else {
        removeStoredCharacterChild(
            container,
            "weaponSprite",
            "isPlayerWeapon",
            deps.destroyDisplayObjectSafely,
        );
    }

    if (shieldTextures && shieldTextures.length > 0) {
        const shieldSprite = ensureAnimatedCharacterChild(
            container,
            "shieldSprite",
            "isPlayerShield",
            shieldTextures,
        );
        const shieldPosition = getEquipmentSpritePosition(
            "shield",
            shieldTextures[0],
            layoutBodyData.headOffsetY,
            shieldData,
        );
        shieldSprite.x = Math.round(shieldPosition.x);
        shieldSprite.y = Math.round(shieldPosition.y);
        rememberBreathBase(shieldSprite);
        shieldSprite.zIndex = getEquipmentLayerZIndex(engine.user.heading).shield;
    } else {
        removeStoredCharacterChild(
            container,
            "shieldSprite",
            "isPlayerShield",
            deps.destroyDisplayObjectSafely,
        );
    }

    if (headTexture) {
        const headSprite = ensureSpriteCharacterChild(
            container,
            "headSprite",
            "isPlayerHead",
            headTexture,
        );
        const headPosition = getHeadSpritePosition(
            bodyMetrics,
            layoutBodyData,
            headTexture,
        );
        headSprite.x = Math.round(headPosition.x);
        headSprite.y = Math.round(headPosition.y);
        headSprite.zIndex = 0.25;
    } else {
        removeStoredCharacterChild(
            container,
            "headSprite",
            "isPlayerHead",
            deps.destroyDisplayObjectSafely,
        );
    }

    if (helmetTexture && helmetData) {
        const helmetSprite = ensureSpriteCharacterChild(
            container,
            "helmetSprite",
            "isPlayerHelmet",
            helmetTexture,
        );
        const helmetPosition = getHelmetSpritePosition(
            bodyMetrics,
            layoutBodyData,
            helmetTexture,
            helmetData,
            headTexture ?? helmetTexture,
        );
        helmetSprite.x = Math.round(helmetPosition.x);
        helmetSprite.y = Math.round(helmetPosition.y);
        helmetSprite.zIndex = 0.3;
    } else {
        removeStoredCharacterChild(
            container,
            "helmetSprite",
            "isPlayerHelmet",
            deps.destroyDisplayObjectSafely,
        );
    }

    const namePosition = getNameLabelPosition(bodyMetrics);
    const nameLabel = ensureTextCharacterChild(
        container,
        "nameLabel",
        "isPlayerName",
        () => {
            const label = new Text({
                text: getCharacterNameLabel(engine.user),
                style: createCharacterNameTextStyle(
                    engine.user!.color || 0xffffff,
                ),
            });
            label.anchor.set(0.5, 0);
            return label;
        },
    );
    setTextIfChanged(nameLabel, getCharacterNameLabel(engine.user));
    nameLabel.style = createCharacterNameTextStyle(
        engine.user.color || 0xffffff,
    );
    nameLabel.x = Math.round(namePosition.x);
    nameLabel.y = Math.round(namePosition.y);
    nameLabel.zIndex = 0.6;
    setVisibilityIfChanged(nameLabel, true);

    const playerClanLabelText = getCharacterClanLabel(engine.user);
    if (playerClanLabelText) {
        const clanLabel = ensureTextCharacterChild(
            container,
            "clanLabel",
            "isPlayerClan",
            () => {
                const label = new Text({
                    text: playerClanLabelText,
                    style: createCharacterClanTextStyle(
                        engine.user!.color || 0xffffff,
                    ),
                });
                label.anchor.set(0.5, 0);
                return label;
            },
        );
        setTextIfChanged(clanLabel, playerClanLabelText);
        setStyleIfChanged(
            clanLabel,
            createCharacterClanTextStyle(
                shouldHighlightClanTag(
                    engine.user,
                    engine.user?.clan,
                    deps.playerHudRef.current,
                )
                    ? CLAN_TAG_HIGHLIGHT_COLOR
                    : engine.user.color || 0xffffff,
            ),
        );
        clanLabel.x = Math.round(namePosition.x);
        clanLabel.y = Math.round(namePosition.y + 13);
        clanLabel.zIndex = 0.6;
        setVisibilityIfChanged(clanLabel, true);
    } else {
        removeStoredCharacterChild(
            container,
            "clanLabel",
            "isPlayerClan",
            deps.destroyDisplayObjectSafely,
        );
    }

    ensureCrowdControlBar(
        container,
        bodyMetrics,
        engine.user,
        {
            hideBody: false,
            showNameplate: true,
            showClanLabel: Boolean(playerClanLabelText),
        },
        deps.destroyDisplayObjectSafely,
    );

    const debugPositionLabel = ensureTextCharacterChild(
        container,
        "debugPositionLabel",
        "isDebugPosition",
        () => deps.createDebugPositionLabel("") as Text,
    );
    const debugLabelPosition = getDebugPositionLabelPosition(bodyMetrics);
    debugPositionLabel.x = Math.round(debugLabelPosition.x);
    debugPositionLabel.y = Math.round(debugLabelPosition.y);
    debugPositionLabel.zIndex = 0.7;
    setVisibilityIfChanged(debugPositionLabel, engine.isDebugMode);
    if (engine.isDebugMode) {
        setTextIfChanged(
            debugPositionLabel,
            deps.formatCharacterAnimationDebugLabel(engine.user),
        );
    }

    deps.removeDialogBubbleFromContainer(container);

    playerContainer.alpha = getCharacterRenderAlpha(
        engine.user,
        engine.runtimeTiming,
        { isLocalCharacter: true, localClanTag: engine.user?.clan },
    );

    syncEquipmentAura(
        container,
        {
            body: engine.user.idBody,
            helmet: engine.user.idHelmet ?? 0,
            weapon: engine.user.idWeapon ?? 0,
            shield: engine.user.idShield ?? 0,
        },
        bodyMetrics,
        !engine.user.dead,
    );
    await deps.syncEntityFX(engine, engine.user.id);
    deps.syncDialogBubble(engine, engine.user.id);

    (playerContainer as any).bodySprite = bodySprite;
    (playerContainer as any).lastDirection = direction;
    engine.updatePlayerSprite();
}
