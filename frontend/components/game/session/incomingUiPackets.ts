import { handleDungeonBoss } from "../engine/dungeonBoss";
import { handleDungeonPose } from "../engine/dungeonArt";
import { handleRollingRock } from "../engine/dungeonAsh";
import { handleDungeonSeal } from "../engine/dungeonSeal";
import { handleStoryBoss, type StoryBossPayload } from "../engine/storyBosses";
import { rememberEnvironment } from "../rendering/weatherFx";
import { handleGrottoBoss } from "../engine/dungeonGrotto";
import { handleShrineEffect } from "../engine/dungeonShrine";
import { handleShrineBoss } from "../engine/dungeonShrineBosses";
import { handleMawEffect } from "../engine/dungeonMaw";
import { handleMawBoss } from "../engine/dungeonMawBosses";
import { handleTowerEffect } from "../engine/dungeonTower";
import { playDungeonMotion } from "../engine/dungeonMotion";
import type { IncomingPacketHandlerArgs } from "./incomingPacketTypes";
import { receiveGmOnlineChunk } from "../../../lib/gmOnline";

export async function handleIncomingUiPacket({
    packet,
    engine,
    ctx,
}: IncomingPacketHandlerArgs): Promise<boolean> {
    switch (packet.type) {
        case "console":
            if (
                /Comienzas a pescar\.|Has dejado de pescar\.|La pesca se canceló\.|Debes equiparte la caña de pescar/i.test(
                    packet.payload.msg,
                )
            ) {
                ctx.clearTargetingMode();
            }

            ctx.onConsoleMessage?.({
                text: packet.payload.msg,
                color: packet.payload.color,
                source: "console",
                channel: packet.payload.channel ?? "console",
                senderName: packet.payload.senderName,
            });
            ctx.emitStatus({
                connected: true,
                connecting: false,
                worldName: engine?.worldName,
                consoleLine: packet.payload.msg,
            });
            return true;

        case "dialog": {
            if (packet.payload.id > 0) {
                ctx.showDialogBubble(
                    packet.payload.id,
                    packet.payload.msg,
                    packet.payload.color,
                );
            }

            const dialogSpeakerName =
                packet.payload.name?.trim() ||
                (packet.payload.id > 0
                    ? engine?.personajes[
                          packet.payload.id
                      ]?.nameCharacter?.trim()
                    : undefined);
            const dialogSpeakerType =
                packet.payload.id > 0 &&
                engine?.personajes[packet.payload.id]?.isNpc
                    ? "npc"
                    : "user";

            if (packet.payload.writeToConsole) {
                ctx.onConsoleMessage?.({
                    text: dialogSpeakerName
                        ? `[${dialogSpeakerName}]: ${packet.payload.msg}`
                        : packet.payload.msg,
                    color: packet.payload.color,
                    source: "dialog",
                    speakerType: dialogSpeakerType,
                    channel: "console",
                });
            }
            return true;
        }

        case "globalNotice":
            ctx.onGlobalNotice?.({
                text: packet.payload.msg,
                durationMs: packet.payload.durationMs,
            });
            return true;

        case "animFX":
            if (!engine) {
                return true;
            }
            await ctx.renderEntityFX(
                engine,
                packet.payload.id,
                packet.payload.fxGrh,
            );
            return true;

        case "characterSwing":
            engine?.startCharacterSwing?.(
                packet.payload.id,
                packet.payload.flags,
            );
            return true;

        case "spellProjectile": {
            if (!engine) {
                return true;
            }
            const spellProjectileData =
                engine.spellsDB?.[String(packet.payload.spellId)];
            if (!spellProjectileData) {
                return true;
            }
            await ctx.renderSpellProjectileVisual(
                engine,
                {
                    x: packet.payload.startX,
                    y: packet.payload.startY,
                    map: packet.payload.startMap || undefined,
                },
                {
                    x: packet.payload.endX,
                    y: packet.payload.endY,
                    map: packet.payload.endMap || undefined,
                },
                spellProjectileData,
            );
            return true;
        }

        case "spellVisual": {
            if (packet.payload.msg && packet.payload.casterId) {
                ctx.showDialogBubble(
                    packet.payload.casterId,
                    packet.payload.msg,
                    "#E69500",
                );
            }

            if (!engine) {
                return true;
            }

            if (
                typeof packet.payload.spellId === "number" &&
                typeof packet.payload.startX === "number" &&
                typeof packet.payload.startY === "number" &&
                typeof packet.payload.endX === "number" &&
                typeof packet.payload.endY === "number"
            ) {
                const spellProjectileData =
                    engine.spellsDB?.[String(packet.payload.spellId)];
                if (spellProjectileData) {
                    await ctx.renderSpellProjectileVisual(
                        engine,
                        {
                            x: packet.payload.startX,
                            y: packet.payload.startY,
                            map: packet.payload.startMap || undefined,
                        },
                        {
                            x: packet.payload.endX,
                            y: packet.payload.endY,
                            map: packet.payload.endMap || undefined,
                        },
                        spellProjectileData,
                    );
                }
            }

            if (
                typeof packet.payload.targetId === "number" &&
                typeof packet.payload.fxGrh === "number"
            ) {
                await ctx.renderEntityFX(
                    engine,
                    packet.payload.targetId,
                    packet.payload.fxGrh,
                );
            }

            const spellSoundId =
                Number(packet.payload.soundId ?? 0) ||
                Number(
                    engine.spellsDB?.[String(packet.payload.spellId ?? "")]
                        ?.wav ?? 0,
                );
            if (spellSoundId > 0) {
                ctx.soundManagerRef.current?.play({
                    soundId: spellSoundId,
                });
            }

            return true;
        }

        case "createProjectile":
            if (!engine) {
                return true;
            }
            await ctx.renderProjectileVisual(
                engine,
                {
                    x: packet.payload.startX,
                    y: packet.payload.startY,
                    map: packet.payload.startMap || undefined,
                },
                {
                    x: packet.payload.endX,
                    y: packet.payload.endY,
                    map: packet.payload.endMap || undefined,
                },
                packet.payload.grhIndex,
            );
            return true;

        case "playSound":
            if (!engine) {
                return true;
            }
            ctx.soundManagerRef.current?.play({
                soundId: packet.payload.soundId,
            });
            return true;

        case "skillsState":
            ctx.onSkillsState?.(packet.payload);
            return true;

        case "environmentUpdate":
            // Queda guardado aunque el motor todavía no exista (al entrar) o se vuelva a crear (al cambiar de mapa).
            rememberEnvironment(packet.payload);
            if (engine) {
                engine.environmentState = packet.payload;
            }
            ctx.onEnvironmentUpdate?.(packet.payload);
            return true;

        case "questState":
            ctx.mergeHud({ questState: packet.payload });
            return true;

        case "mountState":
            ctx.mergeHud({ mountState: packet.payload });
            return true;

        case "transmogState":
            ctx.mergeHud({ transmogState: packet.payload });
            return true;

        case "aggroState":
            ctx.mergeHud({ aggroState: packet.payload });
            return true;

        case "bleedState": {
            const remainingMs = Number(packet.payload.remainingMs ?? 0);
            ctx.mergeHud({ bleedUntil: remainingMs > 0 ? Date.now() + remainingMs : 0 });
            return true;
        }

        case "targetState":
            ctx.mergeHud({ targetState: packet.payload ?? null });
            return true;

        case "afflictionState": {
            const now = Date.now();
            const until = (ms: number | undefined) => (Number(ms ?? 0) > 0 ? now + Number(ms) : 0);
            ctx.mergeHud({
                afflictions: {
                    venenoDmg: Math.max(0, Number(packet.payload.venenoDmg ?? 0)),
                    cegueraUntil: until(packet.payload.cegueraMs),
                    estupidezUntil: until(packet.payload.estupidezMs),
                    frio: Math.max(0, Number(packet.payload.frio ?? 0)),
                },
            });
            return true;
        }

        case "areaSpellFx": {
            if (!engine) {
                return true;
            }
            await ctx.renderAreaSpellFx?.(engine, packet.payload);
            if (Number(packet.payload.soundId ?? 0) > 0) {
                ctx.soundManagerRef.current?.play({ soundId: Number(packet.payload.soundId) });
            }
            return true;
        }

        case "elementalState": {
            const state = ctx.setElementalState?.(packet.payload);
            if (state && engine?.user?.id === Number(packet.payload.id)) {
                ctx.mergeHud({ elemental: state });
            }
            return true;
        }
        case "shopState":
            ctx.mergeHud({ shopState: packet.payload });
            return true;

        case "dungeonState":
            ctx.mergeHud({ dungeonState: packet.payload, ...(packet.payload.entradas ? { dungeonEntrances: packet.payload.entradas } : {}) });
            return true;

        case "storyState":
            ctx.mergeHud({ storyState: packet.payload });
            return true;

        case "missionGuide":
            ctx.mergeHud({ missionGuide: packet.payload });
            return true;

        case "dungeonMotion":
            if (engine) {
                playDungeonMotion(engine, packet.payload);
            }
            return true;

        case "dungeonBoss":
            if (engine) {
                const tipo = packet.payload.tipo;
                if (tipo === "pose") handleDungeonPose(engine, packet.payload);
                else if (tipo === "sello") handleDungeonSeal(engine, packet.payload);
                else if (tipo === "roca") handleRollingRock(engine, packet.payload);
                else if (tipo === "historia") handleStoryBoss(engine, packet.payload as unknown as StoryBossPayload);
                else if (tipo === "oculto" || tipo === "baldosa" || tipo === "rayo") handleShrineEffect(engine, packet.payload);
                else if (tipo === "bola" || tipo === "rostro" || tipo === "pozo" || tipo === "glotona") handleShrineBoss(engine, packet.payload);
                else if (tipo === "salto" || tipo === "hueso" || tipo === "pez" || tipo === "mascara") handleMawEffect(engine, packet.payload);
                else if (tipo === "osario" || tipo === "arana" || tipo === "anguila") handleMawBoss(engine, packet.payload);
                else if (tipo === "torre" || tipo === "flautista" || tipo === "aguila") handleTowerEffect(engine, packet.payload);
                else if (tipo) handleGrottoBoss(engine, packet.payload);
                else handleDungeonBoss(engine, packet.payload);
            }
            return true;

        case "castleState":
            ctx.mergeHud({ castleState: packet.payload });
            return true;

        case "factionWarState":
            ctx.mergeHud({ factionWarState: packet.payload });
            return true;

        case "arenaState":
            ctx.mergeHud({ arenaState: { ...packet.payload, receivedAt: Date.now() } });
            return true;

        case "gmOnline":
            receiveGmOnlineChunk(packet.payload);
            return true;

        case "rankedState":
            ctx.mergeHud({ rankedState: packet.payload });
            return true;

        case "huntersGameState":
            ctx.mergeHud({ huntersGameState: packet.payload });
            return true;

        case "bossEventState":
            ctx.mergeHud({ bossEventState: packet.payload });
            return true;

        case "questProgressNotice":
            ctx.onQuestProgressNotice?.(packet.payload);
            return true;

        case "levelUpNotice":
            ctx.onLevelUpNotice?.(packet.payload);
            return true;

        case "error":
            ctx.setIsSceneReady(false);
            ctx.emitStatus({
                connected: false,
                connecting: false,
                error: packet.payload.msg,
            });
            return true;

        case "closeForce":
            ctx.setIsSceneReady(false);
            ctx.emitStatus({
                connected: false,
                connecting: false,
                error: "El servidor cerro la sesion.",
            });
            ctx.disconnectSocket();
            return true;

        default:
            return false;
    }
}
