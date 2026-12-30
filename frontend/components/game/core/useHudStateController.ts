import {
    useCallback,
    useEffect,
    useRef,
    type Dispatch,
    type RefObject,
    type SetStateAction,
} from "react";
import {
    getEquipmentKindForPacketObjectType,
    getInventoryItemEquipmentKind,
} from "../../../lib/equipmentKinds";
import { loadObjectsDB } from "../../../utils/gameLoader";
import type { ObjectsDB } from "../../../types/game";
import type {
    BailOffer,
    CraftingState,
    InventoryItem,
    MarketPanelState,
    PlayerHudState,
    RetosState,
    SpellEntry,
    TradeState,
} from "../../../lib/aowProtocol";
import { applyHudToEngine } from "./engineHud";
import type { Engine } from "../engine/Engine";
import {
    CLAN_TAG_HIGHLIGHT_COLOR,
    createCharacterClanTextStyle,
    getHudStatusTextStyle,
    setStyleIfChanged,
    setTextIfChanged,
    setVisibilityIfChanged,
} from "../rendering/textStyles";
import { shouldHighlightClanTag } from "../rendering/visibility";

type UseHudStateControllerOptions = {
    playerHudRef: RefObject<PlayerHudState | null>;
    partyMemberIdsRef: RefObject<Set<string>>;
    engineRef: RefObject<Engine | null>;
    seguroTextRef: RefObject<any>;
    clanSeguroTextRef: RefObject<any>;
    setIsDeadWorldActive: Dispatch<SetStateAction<boolean>>;
    onHudChange?: ((hud: PlayerHudState | null) => void) | undefined;
    onTradeStateChange?: ((tradeState: TradeState | null) => void) | undefined;
    onMarketStateChange?:
        | ((marketState: MarketPanelState | null) => void)
        | undefined;
    onRetosStateChange?: ((retosState: RetosState | null) => void) | undefined;
    onBailStateChange?: ((bailState: BailOffer | null) => void) | undefined;
    onCraftingStateChange?:
        | ((craftingState: CraftingState | null) => void)
        | undefined;
    preloadGraphicIds: (engine: Engine, graphicIds: string[]) => Promise<void>;
    collectSpellGraphicIds: (engine: Engine, spells: SpellEntry[]) => string[];
};

export function useHudStateController({
    playerHudRef,
    partyMemberIdsRef,
    engineRef,
    seguroTextRef,
    clanSeguroTextRef,
    setIsDeadWorldActive,
    onHudChange,
    onTradeStateChange,
    onMarketStateChange,
    onRetosStateChange,
    onBailStateChange,
    onCraftingStateChange,
    preloadGraphicIds,
    collectSpellGraphicIds,
}: UseHudStateControllerOptions) {
    const updateSeguroIndicators = useCallback(
        (hud: PlayerHudState | null) => {
            if (seguroTextRef.current) {
                const combatSeguroActive = Boolean(hud?.seguroActivado);
                const nextSeguroText = `Seguro: ${combatSeguroActive ? "ON" : "OFF"}`;
                const nextSeguroStyle = getHudStatusTextStyle(
                    combatSeguroActive ? 0x34c759 : 0xff3b30,
                );

                setTextIfChanged(seguroTextRef.current, nextSeguroText);
                setStyleIfChanged(seguroTextRef.current, nextSeguroStyle);
            }

            if (clanSeguroTextRef.current) {
                const hasClan = Boolean(hud?.clan);
                const clanSeguroActive = Boolean(hud?.seguroClanActivado);
                const nextClanSeguroText = hasClan
                    ? `Clan: ${clanSeguroActive ? "ON" : "OFF"}`
                    : "";
                const nextClanSeguroStyle = getHudStatusTextStyle(
                    clanSeguroActive ? 0x34c759 : 0xff3b30,
                );

                setVisibilityIfChanged(clanSeguroTextRef.current, hasClan);
                setTextIfChanged(clanSeguroTextRef.current, nextClanSeguroText);
                setStyleIfChanged(
                    clanSeguroTextRef.current,
                    nextClanSeguroStyle,
                );
            }
        },
        [clanSeguroTextRef, seguroTextRef],
    );

    const refreshVisibleClanTagStyles = useCallback(
        (
            engine: Engine,
            hud: Pick<PlayerHudState, "zonaSegura"> | null,
        ): void => {
            const playerClanLabel = engine.playerContainer?.children.find(
                (child) => (child as any).isPlayerClan,
            ) as any;

            if (playerClanLabel && engine.user) {
                setStyleIfChanged(
                    playerClanLabel,
                    createCharacterClanTextStyle(
                        shouldHighlightClanTag(
                            engine.user,
                            engine.user.clan,
                            hud,
                        )
                            ? CLAN_TAG_HIGHLIGHT_COLOR
                            : engine.user.color || 0xffffff,
                    ),
                );
            }

            for (const [
                entityId,
                container,
            ] of engine.remoteEntities.entries()) {
                const entity = engine.personajes[entityId];
                if (!entity || !container) {
                    continue;
                }

                const clanLabel = container.children.find(
                    (child) => (child as any).isRemoteClan,
                ) as any;

                if (!clanLabel) {
                    continue;
                }

                setStyleIfChanged(
                    clanLabel,
                    createCharacterClanTextStyle(
                        shouldHighlightClanTag(entity, engine.user?.clan, hud)
                            ? CLAN_TAG_HIGHLIGHT_COLOR
                            : entity.color || 0xffffff,
                    ),
                );
            }
        },
        [],
    );

    const emitHud = useCallback(
        (hud: PlayerHudState | null) => {
            const previousHud = playerHudRef.current;
            const nextHud = hud
                ? {
                      ...hud,
                      ...(!hud.mountState && previousHud?.mountState
                          ? { mountState: previousHud.mountState }
                          : {}),
                      ...(!hud.castleState && previousHud?.castleState
                          ? { castleState: previousHud.castleState }
                          : {}),
                      ...(!hud.factionWarState && previousHud?.factionWarState
                          ? { factionWarState: previousHud.factionWarState }
                          : {}),
                      ...(!hud.arenaState && previousHud?.arenaState
                          ? { arenaState: previousHud.arenaState }
                          : {}),
                      ...(!hud.rankedState && previousHud?.rankedState
                          ? { rankedState: previousHud.rankedState }
                          : {}),
                      ...(!hud.huntersGameState && previousHud?.huntersGameState
                          ? { huntersGameState: previousHud.huntersGameState }
                          : {}),
                      ...(!hud.bossEventState && previousHud?.bossEventState
                          ? { bossEventState: previousHud.bossEventState }
                          : {}),
                      ...(!hud.transmogState && previousHud?.transmogState
                          ? { transmogState: previousHud.transmogState }
                          : {}),
                      ...(!hud.shopState && previousHud?.shopState
                          ? { shopState: previousHud.shopState }
                          : {}),
                      ...(!hud.aggroState && previousHud?.aggroState
                          ? { aggroState: previousHud.aggroState }
                          : {}),
                      ...(!hud.dungeonState && previousHud?.dungeonState
                          ? { dungeonState: previousHud.dungeonState }
                          : {}),
                      ...(!hud.dungeonEntrances && previousHud?.dungeonEntrances
                          ? { dungeonEntrances: previousHud.dungeonEntrances }
                          : {}),
                      ...(!hud.storyState && previousHud?.storyState
                          ? { storyState: previousHud.storyState }
                          : {}),
                      ...(!hud.questState && previousHud?.questState
                          ? { questState: previousHud.questState }
                          : {}),
                      ...(!hud.missionGuide && previousHud?.missionGuide
                          ? { missionGuide: previousHud.missionGuide }
                          : {}),
                      ...(hud.bleedUntil === undefined && previousHud?.bleedUntil
                          ? { bleedUntil: previousHud.bleedUntil }
                          : {}),
                      ...(hud.crowdControlUntil === undefined && previousHud?.crowdControlUntil
                          ? { crowdControlUntil: previousHud.crowdControlUntil }
                          : {}),
                      ...(!hud.afflictions && previousHud?.afflictions
                          ? { afflictions: previousHud.afflictions }
                          : {}),
                      ...(hud.targetState === undefined && previousHud?.targetState
                          ? { targetState: previousHud.targetState }
                          : {}),
                      ...(!hud.elemental && previousHud?.elemental
                          ? { elemental: previousHud.elemental }
                          : {}),
                  }
                : hud;

            playerHudRef.current = nextHud;
            setIsDeadWorldActive(Boolean(nextHud?.deadWorldActive));
            const nextPartyMemberIds = new Set(
                (nextHud?.partyMembers ?? [])
                    .map((member) => String(member.id))
                    .filter(
                        (memberId) => memberId !== String(nextHud?.id ?? ""),
                    ),
            );
            partyMemberIdsRef.current = nextPartyMemberIds;
            if (engineRef.current) {
                engineRef.current.partyMemberIds = nextPartyMemberIds;
                applyHudToEngine(engineRef.current, nextHud);
                if (engineRef.current.user) {
                    engineRef.current.user.zonaSegura = nextHud?.zonaSegura;
                }
                refreshVisibleClanTagStyles(engineRef.current, nextHud);
            }
            updateSeguroIndicators(nextHud);
            onHudChange?.(nextHud);
        },
        [
            engineRef,
            onHudChange,
            partyMemberIdsRef,
            playerHudRef,
            refreshVisibleClanTagStyles,
            setIsDeadWorldActive,
            updateSeguroIndicators,
        ],
    );

    const mergeHud = useCallback(
        (patch: Partial<PlayerHudState>) => {
            const currentHud = playerHudRef.current;
            if (!currentHud) {
                return;
            }

            emitHud({ ...currentHud, ...patch });
        },
        [emitHud, playerHudRef],
    );

    const upsertInventoryItem = useCallback(
        (item: InventoryItem) => {
            const currentHud = playerHudRef.current;
            if (!currentHud) {
                return;
            }

            const nextInventory = currentHud.inventory.filter(
                (entry) => entry.slot !== item.slot,
            );
            nextInventory.push(item);
            nextInventory.sort((left, right) => left.slot - right.slot);
            emitHud({ ...currentHud, inventory: nextInventory });
        },
        [emitHud, playerHudRef],
    );

    const removeInventoryItem = useCallback(
        (slot: number, amount: number) => {
            const currentHud = playerHudRef.current;
            if (!currentHud) {
                return;
            }

            const nextInventory = currentHud.inventory
                .map((entry) => {
                    if (entry.slot !== slot) {
                        return entry;
                    }

                    return {
                        ...entry,
                        amount: Math.max(0, entry.amount - amount),
                    };
                })
                .filter((entry) => entry.amount > 0);

            emitHud({
                ...currentHud,
                inventory: nextInventory,
            });
        },
        [emitHud, playerHudRef],
    );

    const reorderInventoryItems = useCallback(
        (sourceSlot: number, targetSlot: number) => {
            const currentHud = playerHudRef.current;
            if (!currentHud || sourceSlot === targetSlot) {
                return;
            }

            const sourceItem =
                currentHud.inventory.find(
                    (entry) => entry.slot === sourceSlot,
                ) ?? null;

            if (!sourceItem) {
                return;
            }

            const nextInventory = currentHud.inventory.map((entry) => {
                if (entry.slot === sourceSlot) {
                    return { ...entry, slot: targetSlot };
                }

                if (entry.slot === targetSlot) {
                    return { ...entry, slot: sourceSlot };
                }

                return entry;
            });

            nextInventory.sort((left, right) => left.slot - right.slot);
            emitHud({ ...currentHud, inventory: nextInventory });
        },
        [emitHud, playerHudRef],
    );

    const upsertSpell = useCallback(
        (spell: SpellEntry) => {
            const currentHud = playerHudRef.current;
            if (!currentHud) {
                return;
            }

            const nextSpells = currentHud.spells.filter(
                (entry) => entry.slot !== spell.slot,
            );
            nextSpells.push(spell);
            nextSpells.sort((left, right) => left.slot - right.slot);
            emitHud({ ...currentHud, spells: nextSpells });

            const engine = engineRef.current;
            if (engine) {
                preloadGraphicIds(
                    engine,
                    collectSpellGraphicIds(engine, [spell]),
                ).catch((error) => {
                    console.warn(
                        `Failed to preload spell assets for ${spell.name}:`,
                        error,
                    );
                });
            }
        },
        [
            collectSpellGraphicIds,
            emitHud,
            engineRef,
            playerHudRef,
            preloadGraphicIds,
        ],
    );

    // Base de objetos para saber el lugar de equipo real de cada ítem (el
    // inventario trae el objType crudo: un casco "armadura subtipo 1" no es una
    // armadura).
    const objectsDBRef = useRef<ObjectsDB | null>(null);
    useEffect(() => {
        let cancelled = false;
        void loadObjectsDB()
            .then((db) => {
                if (!cancelled) {
                    objectsDBRef.current = db;
                }
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, []);

    const updateEquippedInventoryByType = useCallback(
        (objType: number, equippedSlot: number | null) => {
            const currentHud = playerHudRef.current;
            if (!currentHud) {
                return;
            }

            const targetKind = getEquipmentKindForPacketObjectType(objType);

            emitHud({
                ...currentHud,
                inventory: currentHud.inventory.map((item) => {
                    // El ítem que el server dice que quedó equipado siempre
                    // lleva la marca, aunque no se pueda clasificar.
                    if (equippedSlot !== null && item.slot === equippedSlot) {
                        return { ...item, equipped: true };
                    }

                    const kind = targetKind
                        ? getInventoryItemEquipmentKind(item, objectsDBRef.current)
                        : null;
                    const sameSlot = targetKind
                        ? kind === targetKind
                        : item.objType === objType;

                    return sameSlot ? { ...item, equipped: false } : item;
                }),
            });
        },
        [emitHud, playerHudRef],
    );

    const reorderSpells = useCallback(
        (sourceSlot: number, targetSlot: number) => {
            const currentHud = playerHudRef.current;
            if (!currentHud || sourceSlot === targetSlot) {
                return;
            }

            const sourceSpell =
                currentHud.spells.find((entry) => entry.slot === sourceSlot) ??
                (sourceSlot === 1
                    ? (currentHud.spells.find((entry) => entry.slot < 1) ??
                      null)
                    : null);

            if (!sourceSpell) {
                return;
            }

            const nextSpells = currentHud.spells.map((entry) => {
                const isSource =
                    entry.slot === sourceSlot ||
                    (sourceSlot === 1 && entry.slot < 1);

                if (isSource) {
                    return { ...entry, slot: targetSlot };
                }

                if (entry.slot === targetSlot) {
                    return { ...entry, slot: sourceSlot };
                }

                return entry;
            });

            nextSpells.sort((left, right) => left.slot - right.slot);
            emitHud({ ...currentHud, spells: nextSpells });
        },
        [emitHud, playerHudRef],
    );

    const clearEquippedInventory = useCallback(() => {
        const currentHud = playerHudRef.current;
        if (!currentHud) {
            return;
        }

        emitHud({
            ...currentHud,
            inventory: currentHud.inventory.map((item) => ({
                ...item,
                equipped: false,
            })),
        });
    }, [emitHud, playerHudRef]);

    const emitTradeState = useCallback(
        (tradeState: TradeState | null) => {
            onTradeStateChange?.(tradeState);
        },
        [onTradeStateChange],
    );

    const emitMarketState = useCallback(
        (marketState: MarketPanelState | null) => {
            onMarketStateChange?.(marketState);
        },
        [onMarketStateChange],
    );

    const emitRetosState = useCallback(
        (retosState: RetosState | null) => {
            onRetosStateChange?.(retosState);
        },
        [onRetosStateChange],
    );

    const emitBailState = useCallback(
        (bailState: BailOffer | null) => {
            onBailStateChange?.(bailState);
        },
        [onBailStateChange],
    );

    const emitCraftingState = useCallback(
        (craftingState: CraftingState | null) => {
            onCraftingStateChange?.(craftingState);
        },
        [onCraftingStateChange],
    );

    return {
        clearEquippedInventory,
        emitBailState,
        emitCraftingState,
        emitHud,
        emitMarketState,
        emitRetosState,
        emitTradeState,
        mergeHud,
        refreshVisibleClanTagStyles,
        removeInventoryItem,
        reorderInventoryItems,
        reorderSpells,
        updateEquippedInventoryByType,
        updateSeguroIndicators,
        upsertInventoryItem,
        upsertSpell,
    };
}
