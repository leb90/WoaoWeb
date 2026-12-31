export {};
import { buildNpcRespawnKey, getNpcRespawnCooldown, initializeNpcRespawnCooldowns } from "./npcRespawnCooldowns";
import { loadAllMapNpcPlacements, replaceAllMapNpcPlacements } from "./mapNpcStorage";
import { assignNaturalNpcRank } from "./npcRanks";
const { loadDefaultNpcsData } = require("./npcData");
const game = require("./game");
const vars = require("./vars");
const npcs = require("./npcs");
const login = require("./login");

const _ = require("lodash");

class LoadNpcs {
    constructor() {}

    async initialize() {
        await this.load();

        console.log("NPCS Cargados.");
    }

    load() {
        return new Promise(async (resolve: any, reject: any) => {
            try {
                vars.datNpc = loadDefaultNpcsData();
                vars.gameDataVersions.npcs = 0;
                console.log(`[GAME DATA] NPC templates cargados desde fuente configurada: ${Object.keys(vars.datNpc).length}.`);
            } catch (error) {
                reject(error);
                return;
            }

            const cooldownKeys = initializeNpcRespawnCooldowns((npc: any) => {
                this.createNpcInMap(npc, true, false, true);
            });

            const npcsInMap = loadAllMapNpcPlacements();

            const dungeons = require("./dungeons");

            npcsInMap.map((npc: any) => {
                if (cooldownKeys.has(buildNpcRespawnKey(npc))) {
                    return;
                }

                // Las criaturas de las mazmorras aparecen en cada corrida, no en el mapa base.
                if (dungeons.isDungeonBaseMap(Number(npc.mapNum))) {
                    return;
                }

                this.createNpcInMap(npc, true, false, true);
            });

            resolve(true);
        });
    }

    createNpcInMap(
        npc: any,
        skipRespawnCooldownCheck = false,
        forceRandomSpawn = false,
        preserveInitialPosition = false,
    ) {
        const { x, y, mapNum, npcIndex } = npc;

        if (!vars.mapData[mapNum]) return;

        if (!skipRespawnCooldownCheck && getNpcRespawnCooldown({ mapNum, x, y, npcIndex })) {
            return;
        }

        let tmpNPC = _.cloneDeep(npcs.createNpc());

        tmpNPC.id = login.createId();
        tmpNPC.templateNpcIndex = Number(npcIndex);
        tmpNPC.spawnMapNum = Number(mapNum);
        tmpNPC.spawnOrigin = {
            x: parseInt(x),
            y: parseInt(y),
        };
        tmpNPC.map = mapNum;

        const datNpc = vars.datNpc[npcIndex];

        if (!datNpc) {
            console.warn(`[NPCS] Se omitio el NPC ${npcIndex} en ${mapNum}@${x},${y}: no existe el template.`);
            return;
        }

        tmpNPC.pos.x = parseInt(x);
        tmpNPC.pos.y = parseInt(y);
        tmpNPC.nameCharacter = datNpc.name;
        tmpNPC.color = "white";
        tmpNPC.isNpc = true;
        tmpNPC.idBody = datNpc.idBody;
        tmpNPC.idHead = datNpc.idHead;
        // Equipo que se ve puesto (los entrenadores de clase) y texto debajo del cuerpo.
        tmpNPC.idWeapon = Number(datNpc.idWeapon ?? 0);
        tmpNPC.idShield = Number(datNpc.idShield ?? 0);
        tmpNPC.idHelmet = Number(datNpc.idHelmet ?? 0);
        if (datNpc.etiqueta) tmpNPC.etiqueta = String(datNpc.etiqueta);
        tmpNPC.movement = Number.isInteger(Number(npc.movement)) ? Number(npc.movement) : datNpc.movement;
        tmpNPC.npcType = parseInt(datNpc.npcType);
        tmpNPC.hostile = Number(datNpc.hostile ?? 0);
        tmpNPC.attackable = Number(datNpc.attackable ?? 1);
        tmpNPC.exp = datNpc.exp;
        if (datNpc.gold) tmpNPC.gold = datNpc.gold;
        tmpNPC.hp = datNpc.hp;
        tmpNPC.maxHp = datNpc.maxHp;
        tmpNPC.minHit = datNpc.minHit;
        tmpNPC.maxHit = datNpc.maxHit;
        tmpNPC.def = datNpc.def;
        tmpNPC.defM = datNpc.defM ?? datNpc.magicDef ?? 0;
        tmpNPC.magicDef = datNpc.magicDef ?? datNpc.defM ?? 0;
        tmpNPC.magicResistance = datNpc.magicResistance ?? 0;
        tmpNPC.poderAtaque = datNpc.poderAtaque;
        tmpNPC.poderEvasion = datNpc.poderEvasion;
        tmpNPC.snd1 = datNpc.snd1 ?? 0;
        tmpNPC.snd2 = datNpc.snd2 ?? 0;
        tmpNPC.soundClose = datNpc.soundClose ?? 0;
        tmpNPC.spellCastIntervalMs = datNpc.spellCastIntervalMs ?? 0;
        tmpNPC.spellRange = datNpc.spellRange ?? 0;
        tmpNPC.spells = Array.isArray(datNpc.spells)
            ? datNpc.spells
                  .filter((spell: any) => Number(spell?.idSpell ?? 0) > 0)
                  .map((spell: any) => ({
                      idSpell: Number(spell.idSpell),
                      cooldownSeconds: Math.max(0, Number(spell.cooldownSeconds ?? 0)),
                      lastUsedAt: 0,
                  }))
            : [];
        if (datNpc.drop) tmpNPC.drop = datNpc.drop;
        if (datNpc.objs) tmpNPC.objs = datNpc.objs;
        tmpNPC.comercia = Number(datNpc.comercia ?? 0);
        tmpNPC.aguaValida = datNpc.aguaValida;
        tmpNPC.tierraInvalida = datNpc.tierraInvalida ?? 0;
        if (datNpc.desc) tmpNPC.desc = datNpc.desc;
        if (datNpc.questNumber) tmpNPC.questNumber = Number(datNpc.questNumber);

        if (forceRandomSpawn) {
            const respawnPos = game.respawnNpc(mapNum, Boolean(tmpNPC.aguaValida), Boolean(tmpNPC.tierraInvalida));
            tmpNPC.pos.x = respawnPos.posNewX;
            tmpNPC.pos.y = respawnPos.posNewY;
        } else if (
            !preserveInitialPosition &&
            !game.validInitialNpcSpawn(
                tmpNPC.pos,
                mapNum,
                Boolean(tmpNPC.aguaValida),
                Number(tmpNPC.movement ?? 0),
                Boolean(tmpNPC.tierraInvalida),
            )
        ) {
            const respawnPos = game.respawnNpc(mapNum, Boolean(tmpNPC.aguaValida), Boolean(tmpNPC.tierraInvalida));
            tmpNPC.pos.x = respawnPos.posNewX;
            tmpNPC.pos.y = respawnPos.posNewY;
        }
        tmpNPC.pos = require("./dungeonEntrances").lugarParaNacer(Number(mapNum), tmpNPC.pos, (pos: { x: number; y: number }) =>
            game.validPosRespawnNpc(pos, mapNum, Boolean(tmpNPC.aguaValida), Boolean(tmpNPC.tierraInvalida)),
        );

        const clan = vars.clanNpc[tmpNPC.npcType];

        if (clan) {
            tmpNPC.clan = clan;
        }

        assignNaturalNpcRank(tmpNPC, datNpc);
        require("./worldBosses").marcar(tmpNPC);
        vars.npcs[tmpNPC.id] = tmpNPC;
        vars.npcs[tmpNPC.id].cooldownAtaque = +Date.now() + 4000;
        vars.areaNpc[tmpNPC.id] = [];

        const tile = vars.mapData[mapNum]?.[tmpNPC.pos.y]?.[tmpNPC.pos.x];
        if (!tile) {
            console.warn(
                `[NPCS] Se omitio el NPC ${npcIndex} en ${mapNum}@${tmpNPC.pos.x},${tmpNPC.pos.y}: tile inexistente.`,
            );
            delete vars.npcs[tmpNPC.id];
            delete vars.areaNpc[tmpNPC.id];
            return;
        }

        tile.id = tmpNPC.id;
    }

    createJsonNpcsInMap() {
        return new Promise((resolve: any) => {
            const arNpcInMap: Array<{ mapNum: number; y: number; x: number; npcIndex: number }> = [];

            for (let mapNum = 1; mapNum < 291; mapNum++) {
                for (let mapaY = 1; mapaY <= 100; mapaY++) {
                    for (let mapaX = 1; mapaX <= 100; mapaX++) {
                        if (!vars.mapa[mapNum]) break;

                        const npcIndex = vars.mapa[mapNum][mapaY][mapaX].npcIndex;

                        if (npcIndex) {
                            arNpcInMap.push({
                                mapNum: mapNum,
                                y: mapaY,
                                x: mapaX,
                                npcIndex: npcIndex,
                            });
                        }
                    }
                }
            }

            replaceAllMapNpcPlacements(arNpcInMap);

            resolve(true);
        });
    }
}

module.exports = LoadNpcs;
