import type { ElementalEntityState, ElementalStatePayload } from "./elementalState";

export const CLIENT_PACKET_ID = {
    getMyCharacter: 1,
    getCharacter: 2,
    changeRopa: 3,
    actPosition: 4,
    changeHeading: 5,
    deleteCharacter: 6,
    dialog: 7,
    console: 8,
    pong: 9,
    animFX: 10,
    inmo: 11,
    updateHP: 12,
    updateMaxHP: 13,
    updateMana: 14,
    telepMe: 15,
    actOnline: 19,
    consoleOnline: 20,
    actPositionServer: 21,
    actExp: 22,
    actMyLevel: 23,
    actGold: 24,
    actColorName: 25,
    changeHelmet: 26,
    changeWeapon: 27,
    error: 28,
    changeName: 29,
    getNpc: 30,
    changeShield: 31,
    putBodyAndHeadDead: 32,
    revivirUsuario: 33,
    quitarUserInvItem: 34,
    renderItem: 35,
    deleteItem: 36,
    agregarUserInvItem: 37,
    changeArrow: 38,
    blockMap: 39,
    changeObjIndex: 40,
    openTrade: 41,
    aprenderSpell: 42,
    closeForce: 43,
    nameMap: 44,
    changeBody: 45,
    navegando: 46,
    updateAgilidad: 47,
    updateFuerza: 48,
    playSound: 49,
    openBail: 50,
    closeBail: 51,
    openAdminIntervals: 52,
    panelSnapshot: 53,
    panelSnapshotChunk: 54,
    partyState: 55,
    clanState: 56,
    characterStatsSnapshot: 57,
    characterStatsSnapshotChunk: 58,
    startCastBar: 59,
    stopCastBar: 60,
    openCrafting: 61,
    closeTrade: 62,
    openMarket: 63,
    openRetos: 64,
    createProjectile: 65,
    spellProjectile: 66,
    globalNotice: 67,
    batch: 68,
    tInmo: 69,
    tUpdateHP: 70,
    tUpdateMana: 71,
    areaCharactersSnapshot: 72,
    areaNpcsSnapshot: 73,
    areaItemsSnapshot: 74,
    areaMetaSnapshot: 75,
    moveEntity: 76,
    selfFlagsDelta: 77,
    selfVitalsDelta: 78,
    selfMapMetaDelta: 79,
    spellVisual: 80,
    entityVitalsDelta: 81,
    characterSwing: 82,
    skillsState: 83,
    environmentUpdate: 84,
    questState: 85,
    questProgressNotice: 86,
    mountState: 87,
    castleState: 88,
    factionWarState: 89,
    rankedState: 90,
    huntersGameState: 91,
    bossEventState: 92,
    levelUpNotice: 93,
    transmogState: 94,
    shopState: 95,
    aggroState: 96,
    bleedState: 97,
    elementalState: 98,
    areaSpellFx: 99,
    dungeonState: 100,
    dungeonMotion: 101,
    dungeonBoss: 102,
    afflictionState: 103,
    targetState: 104,
    arenaState: 105,
    gmOnline: 106,
    storyState: 107,
    missionGuide: 108,
} as const;

export const CHARACTER_SWING_WEAPON = 1;
export const CHARACTER_SWING_SHIELD = 2;
// El golpe de una criatura con hoja de ataque (engine/creatureAttack.ts).
export const CHARACTER_SWING_BODY = 4;

export type PanelShare = {
    type: string;
    count: number;
    percentage: number;
};

export type PanelRow = {
    name: string;
    onlineMs: number;
    totalPackets: number;
    nonPingPackets: number;
    pingPackets: number;
    css: number;
    odh: number;
    frh: number;
    fph: number;
    rth: number;
    csh: number;
    oaa: number;
    oau: number;
    oan: number;
    avgSessionPpm: number;
    pps5: number;
    pps60: number;
    peakPps1s: number;
    burstSecondsOver10Pps1m: number;
    minRecentPacketIntervalMs: number;
    medianRecentPacketIntervalMs: number;
    p95RecentPacketIntervalMs: number;
    burstUnder10Pct: number;
    burstUnder20Pct: number;
    intervalsSampleSize: number;
    baselineRatioPps60: number;
    topPacketTypes: PanelShare[];
};

export type PanelSnapshot = {
    sampledAt: number;
    baselinePps60: number;
    entries: PanelRow[];
};

export type PanelSnapshotChunk = {
    chunkIndex: number;
    totalChunks: number;
    chunk: string;
};

export type CharacterStatsSnapshot = {
    sampledAt: number;
    skills: {
        tacticasCombate: number;
        defensa: number;
        armas: number;
        proyectiles: number;
        wrestling: number;
        ocultarse: number;
        apunalar: number;
    };
    kills: {
        npcMatados: number;
        ciudadanosMatados: number;
        criminalesMatados: number;
    };
    factions: {
        activeFaction: "none" | "armada" | "caos";
        armada: {
            score: number;
            currentRank: number;
            currentTitle: string | null;
            nextRank: number | null;
            nextTitle: string | null;
            scoreToNextRank: number;
        };
        caos: {
            score: number;
            currentRank: number;
            currentTitle: string | null;
            nextRank: number | null;
            nextTitle: string | null;
            scoreToNextRank: number;
        };
    };
};

export type CharacterStatsSnapshotChunk = {
    chunkIndex: number;
    totalChunks: number;
    chunk: string;
};

export const NUM_SKILLS = 31;
export const MAX_SKILL_POINTS = 200;

export type SkillsState = {
    skillPts: number;
    values: number[];
};

export const SEASON = {
    verano: 0,
    otono: 1,
    invierno: 2,
    primavera: 3,
} as const;

export const DAY_PHASE = {
    manana: 0,
    mediodia: 1,
    tarde: 2,
    noche: 3,
} as const;

export const WEATHER = {
    despejado: 0,
    lluvia: 1,
    tormenta: 2,
    nieve: 3,
    niebla: 4,
} as const;

export type EnvironmentState = {
    mapId: number;
    season: number;
    dayPhase: number;
    weather: number;
    temperatureC: number;
    // La música del mapa (server/src/environment.ts, getMusicForMap; ver lib/worldMusic.ts). "" = sin música.
    music?: string;
};

export const SERVER_PACKET_ID = {
    changeHeading: 175,
    click: 183,
    useItemClick: 197,
    equiparItem: 210,
    connectCharacter: 212,
    position: 176,
    dialog: 221,
    ping: 184,
    attackMele: 229,
    attackRange: 236,
    attackSpell: 243,
    tirarItem: 200,
    agarrarItem: 205,
    buyItem: 214,
    sellItem: 222,
    resyncPosition: 187,
    changeSeguro: 196,
    reorderSpell: 228,
    reorderInventoryItem: 235,
    toggleHiddenSkill: 244,
    useItemU: 203,
    changeClanSeguro: 209,
    craftItem: 246,
    reorderBankItem: 230,
    changeBankTab: 216,
    depositBankGold: 224,
    withdrawBankGold: 237,
    closeTrade: 190,
    marketAction: 239,
    retosAction: 248,
    assignSkill: 249,
} as const;

export interface CharacterSnapshot {
    id: number;
    nameCharacter: string;
    idClase: number;
    map: number;
    pos: { x: number; y: number };
    idHead: number;
    idHelmet: number;
    idWeapon: number;
    idShield: number;
    idBody: number;
    heading: number;
    privileges?: number;
    dead?: boolean;
    deadWorldActive?: boolean;
    invisibleAdmin?: boolean;
    invisibleSpell?: boolean;
    hiddenSkill?: boolean;
    invisibleSpellRemainingMs?: number;
    isPartyMember?: boolean;
    isClanMember?: boolean;
    // Invisible en pelea PvP: ms que le quedan parpadeando (0 = invisible del todo para los enemigos).
    pvpRevealRemainingMs?: number;
    isHostileNpc?: boolean;
    color?: string;
    clan?: string;
    titulo?: string;
    inmovilizado?: number;
    tInmo?: number;
    crowdControlRemainingMs?: number;
    zonaSegura?: number;
    seguroActivado?: boolean;
    seguroClanActivado?: boolean;
    hp?: number;
    tHp?: number;
    maxHp?: number;
    mana?: number;
    tMana?: number;
    maxMana?: number;
    sta?: number;
    maxSta?: number;
    hambre?: number;
    maxHambre?: number;
    sed?: number;
    maxSed?: number;
    adminSummonedBot?: boolean;
    exp?: number;
    expNextLevel?: number;
    level?: number;
    gold?: number;
    puntosCanje?: number;
    puntosDonacion?: number;
    navegando?: number;
    attrAgilidad?: number;
    attrFuerza?: number;
    attrInteligencia?: number;
    attrConstitucion?: number;
    minHit?: number;
    maxHit?: number;
    buffAgilidadSeconds?: number;
    buffFuerzaSeconds?: number;
    stateVersion?: number;
    inventory?: InventoryItem[];
    spells?: SpellEntry[];
    isNpc?: boolean;
    questStatus?: number;
    // Texto debajo del cuerpo de una criatura (la clase de un entrenador: "Mago", "Clérigo"...).
    etiqueta?: string;
    tt?: number;
}

export type QuestObjectiveProgress = {
    index: number;
    name: string;
    current: number;
    amount: number;
    type: "npc" | "item";
};

export type QuestRewardEntry = {
    type: "gold" | "exp" | "points" | "item";
    label: string;
    amount: number;
    index?: number;
};

export type QuestEntryState = {
    id: number;
    name: string;
    desc: string;
    status: "available" | "active" | "ready" | "done" | "locked";
    npcId?: number;
    npcName?: string;
    requiredLevel: number;
    objectives: QuestObjectiveProgress[];
    rewards: QuestRewardEntry[];
    // Se muestra en pantalla (solo en las aceptadas).
    siguiendo?: boolean;
};

export type QuestStatePayload = {
    active: QuestEntryState[];
    offer?: QuestEntryState | null;
    board?: QuestEntryState[] | null;
    openBoard?: boolean;
    completedQuestId?: number;
};

export type MountStateEntry = {
    id: string;
    shortId: string;
    typeId: number;
    name: string;
    speciesName: string;
    level: number;
    exp: number;
    expRequired: number;
    maxLevel: number;
    npcDamage: number;
    vida: number;
    freeStatPoints: number;
    meleeAttack: number;
    meleeDefense: number;
    rangedAttack: number;
    rangedDefense: number;
    magicAttack: number;
    magicDefense: number;
    evasion: number;
    bodyId: number;
    itemId: number;
    active: boolean;
    mounted: boolean;
    perks: Array<{ milestone: number; id: string; label: string }>;
};

export type MountHatchPoolEntry = {
    typeId: number;
    weight: number;
    name: string;
    bodyId: number;
    eggItemId: number;
};

export type TransmogSlotKey = "casco" | "escudo" | "arma" | "cuerpo";

export type AppearanceIds = {
    head: number;
    body: number;
    helmet: number;
    weapon: number;
    shield: number;
};

export type TransmogSlotPayload = {
    idItem: number;
    name: string;
    grhIndex: number;
    graphic: number;
    cosmetic: boolean;
};

export type TransmogCandidatePayload = {
    invSlot: number;
    idItem: number;
    name: string;
    grhIndex: number;
    slot: TransmogSlotKey;
    graphic: number;
    cosmetic: boolean;
    blockedReason: string | null;
};

export type TransmogStatePayload = {
    slots: Record<TransmogSlotKey, TransmogSlotPayload | null>;
    bodyLocked: boolean;
    suppressedReason: string | null;
    appearance: { base: AppearanceIds; preview: AppearanceIds };
    candidates: TransmogCandidatePayload[];
};

export type ShopCategoryPayload = { key: string; name: string; desc?: string };

export type ShopProductPayload = {
    id: string;
    category: string;
    subcategory: string | null;
    kind: "item" | "levelUp" | "customDesign";
    name: string;
    desc: string;
    price: number;
    objIndex: number | null;
    amount: number;
    grhIndex: number;
    transmogSlot: TransmogSlotKey | null;
    graphic: number;
    levels: number | null;
    maxLevel: number | null;
    slot: TransmogSlotKey | null;
    featured: boolean;
    badge: string | null;
    setName: string | null;
    unavailableReason: string | null;
};

// Desangrado de la apuñalada (server/src/game.ts, startBleeding): ms que quedan, 0 = terminó.
export type BleedStatePayload = { remainingMs: number };
// Veneno (daño por golpe, 0 = sano), ceguera y estupidez (ms que faltan) del propio personaje.
// frio: 0 nada, 1 frío sin vestimenta (hambre y sed bajan más rápido), 2 bajo cero (pierde vida).
export type AfflictionStatePayload = { venenoDmg: number; cegueraMs: number; estupidezMs: number; frio?: number };
// Lo último que clickeó el jugador, para el marco del objetivo (server/src/protocol.ts, buildTargetFramePayload).
export type TargetStatePayload =
    | {
          kind: "npc";
          npcRank?: "normal"|"mejorado"|"lider"|"especial"|"legendario";
          id: number;
          name: string;
          hp: number;
          maxHp: number;
          hostile: boolean;
          attackable: boolean;
          paralizado: boolean;
          inmovilizado: boolean;
          body: number;
          head: number;
          owner: string | null;
      }
    | {
          kind: "user";
          id: number;
          name: string;
          clan: string | null;
          level: number;
          className: string;
          standing: string;
          factionRank: string | null;
          color: string;
          rankedLabel: string;
          rankedColor: string;
          newbie: boolean;
          dead: boolean;
          hp: number;
          maxHp: number;
          mana: number;
          maxMana: number;
          body: number;
          head: number;
      };
// Hechizo de área: centro de la cruz, forma (aoe), efecto y sonido.
// Mazmorras (server/src/dungeons.ts): panel de la piedra de invocación (cuando se la toca), invocación pendiente
// del líder y la mazmorra en la que está el jugador.
export type DungeonStonePanel = {
    dungeonId: string;
    nombre: string;
    descripcion: string;
    nivelMinimo: number;
    maxJugadores: number;
    enParty: boolean;
    esLider: boolean;
    miembrosParty: number;
    puedeSolo: boolean;
    puedeGrupo: boolean;
    motivo: string | null;
    // Las mazmorras de la serie (server/src/dungeonSerie.ts): en orden, cada una destraba la siguiente.
    serie?: {
        orden: number;
        estado: DungeonEntrance["estado"];
        // Hasta qué nivel sube la primera vez, y hasta cuál llegan todas.
        sube: number;
        nivelTope: number;
        nivel: number;
        motivoGrupo: string | null;
        // Su grupo ya está adentro: entra con ellos.
        sumarse: boolean;
        miembros: Array<{ nombre: string; nivel: number; vos: boolean; listo: boolean; motivo: string | null }>;
        // La pelea final de la Historia.
        final: boolean;
    };
};
// Una entrada en el mundo (server/src/dungeonEntrances.ts), como la ve este personaje.
export type DungeonEntrance = {
    id: string;
    orden: number;
    nombre: string;
    descripcion: string;
    donde: string;
    map: number;
    x: number;
    y: number;
    // Lo que tapa la fachada, en baldosas.
    huella: { x1: number; y1: number; x2: number; y2: number };
    nivel: number;
    sube: number;
    premio: string | null;
    estado: "cerrada" | "abierta" | "completada";
    motivo: string | null;
    seguida: boolean;
};
export type DungeonStatePayload = {
    panelSeq: number;
    panel: DungeonStonePanel | null;
    // aDonde: el nombre con su artículo ("a la Gruta del Abisal").
    invitacion: { dungeonId: string; nombre: string; aDonde?: string; de: string; expiraEnMs: number } | null;
    enMazmorra: {
        dungeonId: string;
        nombre: string;
        jugadores: number;
        grupo: boolean;
        // Llaves chicas y llave del jefe que lleva el jugador (se gastan al abrir), y las que lleva otro del grupo.
        llaves: number;
        llaveJefe: boolean;
        llavesDeOtros: Array<{ nombre: string; cantidad: number }>;
        llaveJefeDe: string | null;
        // Del grupo: mapa y brújula. patas: el jugador tiene las Patas de rana (quedan para siempre).
        mapa: boolean;
        brujula: boolean;
        patas: boolean;
        // Inventario de mazmorra: los ítems que tiene (para siempre) y cuál se usa con un clic.
        items?: Array<{ id: string; nombre: string; accion: "carrera" | "salto" | null }>;
        // Qué ítem usa cada una de las dos teclas de objeto (la A y la B de Zelda).
        botones?: { uno: string | null; dos: string | null };
        // La colección de la serie: las mazmorras con la caracola secreta encontrada y los trofeos.
        coleccion?: { caracolas: string[]; trofeos: string[] };
        minimapa: DungeonMinimapState | null;
        // Todos los pisos, para el mapa grande.
        plano?: Array<DungeonMinimapState & { nombre: string; actual: boolean }>;
        // Los tres temas que suenan en bucle y el de la pelea con un jefe o un minijefe.
        musica?: { pistas: string[]; combate?: string } | null;
        combate?: boolean;
        // Hay criaturas cerca en la sala.
        pelea?: boolean;
        // El pico de piedra (los búhos hablan) y las salas a oscuras del piso: luz de 0 a 1 y las antorchas encendidas.
        pico?: boolean;
        oscuras?: DungeonDarkRoom[];
    } | null;
    // Las entradas del mundo; null adentro de una mazmorra (quedan las que ya se tenían, en PlayerHudState).
    entradas?: DungeonEntrance[] | null;
    // Texto de una losa (o de un búho, con su título) que se acaba de leer (seq cambia en cada lectura).
    losa: { seq: number; texto: string; titulo?: string | null } | null;
};
export type DungeonDarkRoom = { x1: number; y1: number; x2: number; y2: number; luz: number; antorchas: Array<{ x: number; y: number }> };
// La Carrera y el salto de las mazmorras (server/src/dungeonMotion.ts): el movimiento entero, para animarlo. Con
// los mismos datos llegan el Polvo de Fuego, el Gancho y la Pulsera (server/src/dungeonTools.ts).
export type DungeonMotionPayload = {
    id: number;
    tipo: "carga" | "carrera" | "salto" | "empujon" | "fuego" | "gancho" | "levanta" | "tira" | "suelta" | "bomba" | "escudo" | "rebote" | "polvo" | "roca" | "rocaFin" | "mareado";
    heading?: number;
    ms: number;
    path?: Array<{ x: number; y: number }>;
    golpe?: "pared" | "criatura" | "obstaculo" | "antorcha" | "hielo" | "engancha" | null;
    salto?: { to: { x: number; y: number }; ms: number } | null;
    to?: { x: number; y: number };
    // Gancho: lo que tarda cada baldosa del arrastre. Pulsera: el objeto que se lleva y de dónde se levantó. Bomba:
    // de dónde la tiraron (la del Cíclope vuela en arco). Tiro: si cae entera (la botella del Genio, sin pared).
    pullMs?: number;
    obj?: number;
    from?: { x: number; y: number };
    entera?: boolean;
    // Bomba: una Serpiente Glotona se la tragó (no explota).
    comida?: boolean;
};
// Modo Historia (server/src/story.ts): el objetivo, el diálogo o la cinemática que espera respuesta y las marcas del mapa.
export type StoryLine = { quien: string; vos: boolean; retrato: { cuerpo: number; cabeza: number }; texto: string };
// Cómo se llega a lo que pide una misión (server/src/missionGuide.ts).
export type MissionWayPayload = {
    // Cuántos mapas hay que cruzar (0: es en este; null: no se llega caminando ni navegando).
    mapas: number | null;
    barco?: true;
    lugar: string;
    map: number;
    // El mapa donde estaba el jugador al calcularlo, y a qué baldosa de ese mapa ir: el lugar o la salida.
    desde: number;
    x: number;
    y: number;
    npc?: string;
    que: string;
    // Todavía no está ahí: cuándo o cómo aparece.
    nota?: string;
};
export type MissionGuidePayload = {
    historia: MissionWayPayload | null;
    misiones: Record<string, MissionWayPayload>;
    // La entrada de mazmorra que eligió seguir.
    mazmorra?: MissionWayPayload | null;
};

export type StoryStatePayload = {
    // Muestra el objetivo en pantalla.
    activa: boolean;
    // Está en su copia (una pelea, una mazmorra, Xin) y no en el mundo con los demás.
    adentro: boolean;
    empezada: boolean;
    terminada: boolean;
    acto: number;
    actoNombre: string;
    objetivo: string;
    avance: { hechos: number; total: number } | null;
    anclas: Array<{ id: string; nombre: string; tiene: boolean }>;
    anclasEntregadas: boolean;
    lugar: { id: string; nombre: string; ambiente: "noche" | "grieta" | "reverso" | "arena" | null; pueblo: boolean } | null;
    donde: string;
    // En el mundo: el mapa donde sigue la Historia (0: en una copia, se entra con el botón).
    sigue: { map: number } | null;
    // Quien lleva hasta el principio, si está en este mapa.
    oferta: { map: number; donde: string; objetivo: string } | null;
    marcas: Array<{ map: number; x: number; y: number; tipo: "hablar" | "ir" | "pelear"; npc?: string }>;
    // Personajes de las ciudades que este jugador no ve todavía (o ya no).
    ocultos: string[];
    cinematicasVistas: string[];
    dialogo: { seq: number; lineas: StoryLine[]; opciones: Array<{ id: string; texto: string }> } | null;
    cinematica: { seq: number; id: string } | null;
    tarjeta: { seq: number; acto: number; nombre: string; bajada: string } | null;
};

// El Ciempiés de la Madriguera del Ciempiés (server/src/dungeonBoss.ts): la cabeza (en baldosas, con decimales), la
// dirección (0-15, de a 22,5°), la velocidad (baldosas por segundo) y a qué distancia van las partes; fin al morir.
export type DungeonBossPayload = {
    id: number;
    x?: number;
    y?: number;
    a?: number;
    v?: number;
    s?: number[];
    fin?: boolean;
    // Gruta del Genio (server/src/dungeonGrotto.ts): la botella del Genio (dónde está, si salta, si el Genio está
    // adentro, si está aturdida, tiembla, la llevan o se rompió), el humo y las bolas de fuego.
    tipo?: "botella" | "humo" | "fuego" | "oculto" | "baldosa" | "rayo" | "bola" | "rostro" | "pozo" | "glotona" | "salto" | "hueso" | "pez" | "mascara" | "osario" | "arana" | "anguila" | "torre" | "flautista" | "aguila" | "historia" | "pose" | "sello" | "roca";
    // La roca de la Montaña de Ceniza (server/src/dungeonAsh.ts) se deshace sin ruido: nadie llegó a moverla.
    callada?: boolean;
    // Sello de un jefe en grupo (server/src/dungeonGroup.ts): cuántos le pegaron y cuántos hacen falta.
    van?: number;
    total?: number;
    dentro?: boolean;
    estado?: string;
    tiembla?: boolean;
    cargada?: boolean;
    rota?: boolean;
    salto?: { desde: { x: number; y: number }; hasta: { x: number; y: number }; ms: number };
    desde?: { x: number; y: number };
    hasta?: { x: number; y: number };
    ms?: number;
    // Santuario de las Máscaras (server/src/dungeonShrine.ts): las criaturas escondidas, las baldosas voladoras ("sube" o
    // "vuela"), el rayo del ojo (con su aviso) y el fuego recto de los lanzallamas y los hechiceros ("magia").
    oculto?: boolean;
    fase?: "sube" | "vuela";
    aviso?: boolean;
    recto?: boolean;
    color?: "magia";
    // La vasija que tira el Rostro de Piedra vuela como una baldosa, con el dibujo de su objeto.
    obj?: number;
    // Los jefes del Santuario (server/src/dungeonShrineBosses.ts): la bola del Machacador (`alto`: la tira él, desde
    // arriba de su cabeza), la cara del Rostro de Piedra (`sync`: la repetición de cada segundo), las fases de sus pozos
    // (en ms) y lo que le pasa a una Serpiente Glotona en `estado`.
    alto?: boolean;
    sync?: boolean;
    fases?: { aviso: number; abre: number; abierto: number; cierra: number };
    // Fosas de la Anguila (server/src/dungeonMaw.ts): el salto de un esqueleto, el hueso, el pez y la máscara arrancada.
    puesta?: boolean;
    // Los jefes de las Fosas (server/src/dungeonMawBosses.ts): de la Anguila, los agujeros, el pozo, la cola (centro,
    // ángulo y velocidad en radianes por ms, con la hora del server `t`), la cabeza, cuándo se rompe el piso y dónde
    // explota.
    // Torre de la Tormenta (server/src/dungeonTower.ts y dungeonTowerBosses.ts): qué pasa (`estado`), si el Águila vuela
    // alto (`alto`, el mismo campo de la bola del Machacador), hacia dónde sopla el viento y si la pluma vuelve rebotada.
    dir?: number;
    rebote?: boolean;
    agujeros?: Array<{ x: number; y: number; dir: number }>;
    pozo?: Array<{ x: number; y: number }>;
    cola?: { cx: number; cy: number; angulo: number; vel: number };
    cabeza?: {
        estado: string;
        x: number;
        y: number;
        dir: { x: number; y: number };
        corazon: { x: number; y: number };
        cuerpo: Array<{ x: number; y: number }>;
        agujero: { x: number; y: number };
    } | null;
    rompe?: number;
    explota?: { x: number; y: number };
    t?: number;
};
// Salas visitadas (con el mapa, todas) y, con la brújula, los cofres y la puerta del jefe.
export type DungeonMinimapState = {
    mapa: number;
    limites?: { x1: number; y1: number; x2: number; y2: number };
    salas: Array<{ x1: number; y1: number; x2: number; y2: number; visitada: boolean }>;
    cofres: Array<{ x: number; y: number; abierto: boolean }>;
    jefe: Array<{ x: number; y: number }>;
};

// tiles: dónde dibujar el efecto: la baldosa de cada objetivo alcanzado (vacía si no alcanzó a nadie).
export type AreaSpellFxPayload = {
    map: number;
    x: number;
    y: number;
    aoe: number;
    fxGrh: number;
    soundId: number;
    tiles?: Array<{ x: number; y: number }>;
};

// Criaturas que tienen de objetivo al jugador (server/src/aggroState.ts).
export type AggroEntry = {
    id: number;
    name: string;
    hp: number;
    maxHp: number;
    body: number;
    head: number;
    // Es un jefe de mundo (server/src/worldBosses.ts): tiene su propia música.
    jefeDeMundo?: true;
};

export type AggroStatePayload = {
    npcs: AggroEntry[];
    total: number;
};

export type ShopStatePayload = {
    points: number;
    categories: ShopCategoryPayload[];
    products: ShopProductPayload[];
    appearance: { base: AppearanceIds; preview: AppearanceIds };
    level: number;
    pendingDeliveries: number;
    lastResult: { ok: boolean; message: string; productId?: string; at: number } | null;
};

export type MountStatePayload = {
    maxOwned: number | null;
    mounts: MountStateEntry[];
    hatchPool: MountHatchPoolEntry[];
};

export type QuestProgressNoticePayload = {
    questName: string;
    objectiveName: string;
    current: number;
    amount: number;
    completed: boolean;
    message: string;
};

export interface InventoryItem {
    slot: number;
    idItem: number;
    name: string;
    equipped: boolean;
    grhIndex: number;
    amount: number;
    value: number;
    objType: number;
    validForUser: boolean;
    details: string;
    // 0 Normal, 1 Mejorado, 2 Épico, 3 Legendario (lib/itemRarity.ts).
    rarity: number;
}

export interface SpellEntry {
    slot: number;
    idSpell: number;
    name: string;
    manaRequired: number;
}

export interface TradeItem {
    slot: number;
    name: string;
    grhIndex: number;
    amount: number;
    value: number;
    validForUser: boolean;
    details: string;
    equipped?: boolean;
    rarity: number;
}

export interface TradeState {
    mode: "merchant" | "bank";
    merchantItems: TradeItem[];
    playerItems: TradeItem[];
    bankTab?: "character" | "account" | "clan";
    vaultGold?: number;
    hasClanVault?: boolean;
    clanName?: string | null;
}

export interface PartyHudMember {
    id: number | string;
    nameCharacter: string;
    map: number;
    pos: { x: number; y: number };
    online: boolean;
    isLeader: boolean;
}

export interface ClanHudMember {
    id: number | string;
    nameCharacter: string;
    map: number;
    pos: { x: number; y: number };
    online: boolean;
}

export interface PartyHudStateDelta {
    upsert: PartyHudMember[];
    remove: Array<number | string>;
}

export interface ClanHudStateDelta {
    upsert: ClanHudMember[];
    remove: Array<number | string>;
}

export interface BailOffer {
    kills: number;
    citizensKilled: number;
    fianza: number;
    goldRequired: number;
    goldAvailable: number;
    canPay: boolean;
}

export interface CraftingMaterial {
    itemId: number;
    name: string;
    grhIndex: number;
    amount: number;
    owned: number;
}

export interface CraftingRecipe {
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
    materials: CraftingMaterial[];
}

export interface CraftingState {
    profession: "carpentry" | "blacksmith" | "tailoring" | "global";
    mode?: "tool" | "npc";
    title: string;
    goldAvailable?: number;
    recipes: CraftingRecipe[];
}

export interface MarketListingEntry {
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
}

export interface MarketListingGroupEntry {
    itemId: number;
    itemName: string;
    itemGrhIndex: number;
    totalListings: number;
    totalQuantity: number;
    minUnitPrice: number;
    listings: MarketListingEntry[];
}

export interface MarketClaimEntry {
    id: string;
    claimType: "gold" | "item";
    goldAmount: number;
    itemName: string | null;
    itemGrhIndex: number | null;
    itemQuantity: number | null;
    createdAt: string;
}

export type MarketPriceSort = "recent" | "asc" | "desc";

export interface MarketState {
    npcName: string;
    publicationFeeBps: number;
    defaultDurationHours: number;
    maxDurationHours: number;
    hasMoreListings: boolean;
    listingGroups: MarketListingGroupEntry[];
    myListings: MarketListingEntry[];
    claims: MarketClaimEntry[];
}

export type AuctionStatus =
    | "ACTIVE"
    | "SOLD_BY_BID"
    | "SOLD_BY_BUYOUT"
    | "EXPIRED"
    | "CANCELLED";

export interface AuctionListingEntry {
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
    status: AuctionStatus;
    version: number;
    createdAt: string;
    itemName: string;
    itemGrhIndex: number;
    itemObjType: number | null;
    itemLevel: number;
    itemRarity: "Comun" | "Raro" | "Epico";
    minimumBid: number;
    isMine: boolean;
    isWinning: boolean;
}

export interface AuctionClaimEntry {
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
    itemName: string | null;
    itemGrhIndex: number | null;
}

export interface AuctionMailEntry {
    id: string;
    recipientCharacterId: string;
    category:
        | "AUCTION_SOLD"
        | "AUCTION_EXPIRED"
        | "AUCTION_WON"
        | "AUCTION_OUTBID"
        | "AUCTION_BID_RECEIVED"
        | "SYSTEM";
    subject: string;
    body: string;
    claimId: string | null;
    createdAt: string;
    readAt: string | null;
    deletedAt: string | null;
}

export interface AuctionHouseState {
    kind: "auctionHouse";
    npcName: string;
    gold: number;
    listings: AuctionListingEntry[];
    myAuctions: AuctionListingEntry[];
    myBids: AuctionListingEntry[];
    claims: AuctionClaimEntry[];
    mails: AuctionMailEntry[];
    totalListings: number;
    unreadMailCount: number;
    config: {
        minDurationHours: number;
        maxDurationHours: number;
        minBidIncrementPercent: number;
        saleFeePercent: number;
        maxActiveListingsPerCharacter: number;
    };
}

export type MarketPanelState = MarketState | AuctionHouseState;

export interface RetoEntry {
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
    participants: Array<{
        id: string;
        persistedId: string;
        name: string;
        level: number;
        className: string;
        raceName: string;
    }>;
}

export interface RetosState {
    challenges: RetoEntry[];
}

export interface PlayerHudState {
    id?: number;
    nameCharacter: string;
    clan?: string;
    map: number;
    pos: { x: number; y: number };
    idHead?: number;
    idBody?: number;
    idHelmet?: number;
    idWeapon?: number;
    idShield?: number;
    privileges?: number;
    navegando?: boolean;
    dead?: boolean;
    deadWorldActive?: boolean;
    color?: string;
    inmovilizado?: boolean;
    paralizado?: boolean;
    zonaSegura?: number;
    seguroActivado?: boolean;
    seguroClanActivado?: boolean;
    invisibleSpell?: boolean;
    invisibleSpellRemainingMs?: number;
    invisibleSpellUpdatedAt?: number;
    hiddenSkill?: boolean;
    idClase?: number;
    level?: number;
    exp?: number;
    expNextLevel?: number;
    hp?: number;
    maxHp?: number;
    mana?: number;
    maxMana?: number;
    sta?: number;
    maxSta?: number;
    hambre?: number;
    maxHambre?: number;
    sed?: number;
    maxSed?: number;
    attrAgilidad?: number;
    attrFuerza?: number;
    attrInteligencia?: number;
    attrConstitucion?: number;
    minHit?: number;
    maxHit?: number;
    buffAgilidadSeconds?: number;
    buffFuerzaSeconds?: number;
    buffAgilidadUpdatedAt?: number;
    buffFuerzaUpdatedAt?: number;
    gold?: number;
    puntosCanje?: number;
    puntosDonacion?: number;
    inventory: InventoryItem[];
    spells: SpellEntry[];
    questState?: QuestStatePayload;
    mountState?: MountStatePayload;
    transmogState?: TransmogStatePayload;
    shopState?: ShopStatePayload;
    aggroState?: AggroStatePayload;
    dungeonState?: DungeonStatePayload;
    dungeonEntrances?: DungeonEntrance[];
    storyState?: StoryStatePayload;
    missionGuide?: MissionGuidePayload;
    // Hasta cuándo dura el desangrado (Date.now() del cliente; 0 o ausente = no sangra).
    bleedUntil?: number;
    // Hasta cuándo dura la parálisis o la inmovilización, según el server (Date.now() del cliente; 0 = sin dato).
    crowdControlUntil?: number;
    // Veneno, ceguera, estupidez y frío (paquete afflictionState), con los vencimientos en Date.now() del cliente.
    afflictions?: { venenoDmg: number; cegueraUntil: number; estupidezUntil: number; frio: number };
    // Lo último que clickeó (paquete targetState); null = sin objetivo.
    targetState?: TargetStatePayload | null;
    // Efectos del chamán sobre el propio personaje (escudos, evasión, silencios, lentitud, quemadura).
    elemental?: ElementalEntityState;
    castleState?: CastleStatePayload;
    factionWarState?: FactionWarStatePayload;
    // Modo Arena (todos contra todos): Top 3 y puesto propio; receivedAt es Date.now() del cliente al llegar.
    arenaState?: ArenaStatePayload & { receivedAt: number };
    rankedState?: RankedStatePayload;
    huntersGameState?: HuntersGameStatePayload;
    bossEventState?: BossEventStatePayload;
    partyMembers: PartyHudMember[];
    clanMembers: ClanHudMember[];
}

export type ChatChannel =
    | "console"
    | "local"
    | "global"
    | "party"
    | "clan"
    | "whisper"
    | "gmbot";

export const OBJECT_TYPE = {
    arboles: 4,
    armas: 2,
    armaduras: 3,
    lenia: 14,
    metales: 23,
    pociones: 11,
    anillos: 18,
    escudos: 16,
    cascos: 17,
    gemas: 29,
    lingotes: 36,
    instrumentosMusicales: 26,
    barcos: 31,
    flechas: 32,
    recetas: 46,
} as const;

export interface ConsolePacket {
    msg: string;
    color?: string;
    bold: number;
    italica: number;
    channel?: Exclude<ChatChannel, "local">;
    senderName?: string;
}

export interface DialogPacket {
    id: number;
    msg: string;
    name?: string;
    color: string;
    writeToConsole: number;
}

export interface GlobalNoticePacket {
    msg: string;
    durationMs: number;
}

export interface AnimFXPacket {
    id: number;
    fxGrh: number;
}

// Mundo continuo: origen y destino de un proyectil llevan su mapa porque
// pueden estar en mapas vecinos distintos.
export interface CreateProjectilePacket {
    startMap: number;
    startX: number;
    startY: number;
    endMap: number;
    endX: number;
    endY: number;
    grhIndex: number;
}

export interface SpellProjectilePacket {
    startMap: number;
    startX: number;
    startY: number;
    endMap: number;
    endX: number;
    endY: number;
    spellId: number;
}

export interface SpellVisualPacket {
    startMap?: number;
    startX?: number;
    startY?: number;
    endMap?: number;
    endX?: number;
    endY?: number;
    spellId?: number;
    targetId?: number;
    fxGrh?: number;
    soundId?: number;
    casterId?: number;
    msg?: string;
}

export interface AreaItemSnapshot {
    idItem: number;
    map: number;
    x: number;
    y: number;
}

export interface AreaBlockedTileSnapshot {
    x: number;
    y: number;
    blocked: number;
}

export interface AreaMetaSnapshot {
    map: number;
    name: string;
    blockedTiles: AreaBlockedTileSnapshot[];
}

export interface CastleStatePayload {
    underAttack: Record<string, boolean>;
}

export type RankedMode = "RANKED_1V1" | "RANKED_2V2";

export type RankedRankPayload = {
    tier: string;
    tierLabel: string;
    division: number | null;
    divisionLabel: string | null;
    label: string;
    minElo: number;
    maxElo: number | null;
    divisionMinElo: number;
    divisionMaxElo: number | null;
    nextDivisionMinElo: number | null;
    progress: {
        current: number;
        required: number;
        ratio: number;
    };
};

export type RankedModeState = {
    elo: number;
    wins: number;
    losses: number;
    matchesPlayed: number;
    winStreak: number;
    bestWinStreak: number;
    highestElo: number;
    rank: RankedRankPayload;
};

export type RankedLeaderboardEntryPayload = {
    position: number;
    characterId: string;
    characterName: string;
    clanName: string | null;
    elo: number;
    wins: number;
    losses: number;
    matchesPlayed: number;
    winStreak: number;
    bestWinStreak: number;
    highestElo: number;
    winrate: number;
    rank: RankedRankPayload;
};

export type RankedLeaderboardPayload = {
    page: number;
    pageSize: number;
    total: number;
    entries: RankedLeaderboardEntryPayload[];
    selfEntry: RankedLeaderboardEntryPayload | null;
};

export type RankedStatePayload = {
    modes: Record<RankedMode, RankedModeState>;
    leaderboards?: Partial<Record<RankedMode, RankedLeaderboardPayload>>;
    queue: {
        status: "NONE" | "QUEUED" | "MATCH_FOUND" | "IN_MATCH";
        mode: RankedMode | null;
        enqueuedAt: number | null;
        searchRange: {
            minElo: number;
            maxElo: number;
            eloRange: number;
        } | null;
    };
    match: {
        id: string;
        mode: RankedMode;
        arenaMapId: number;
        scoreA: number;
        scoreB: number;
        team: "A" | "B";
        opponentName: string;
        lockedUntil: number | null;
    } | null;
    confirmation: {
        id: string;
        kind: "PARTY_QUEUE" | "MATCH_FOUND";
        mode: RankedMode;
        title: string;
        description: string;
        expiresAt: number;
        accepted: boolean;
        acceptedCount: number;
        requiredCount: number;
        participants: Array<{
            id: string;
            name: string;
            accepted: boolean;
        }>;
    } | null;
};

const DEFAULT_RANKED_RANK: RankedRankPayload = {
    tier: "BRONCE",
    tierLabel: "Bronce",
    division: 5,
    divisionLabel: "V",
    label: "Bronce V",
    minElo: 0,
    maxElo: 499,
    divisionMinElo: 0,
    divisionMaxElo: 99,
    nextDivisionMinElo: 100,
    progress: {
        current: 0,
        required: 100,
        ratio: 0,
    },
};

const DEFAULT_RANKED_STATE: RankedStatePayload = {
    modes: {
        RANKED_1V1: {
            elo: 0,
            wins: 0,
            losses: 0,
            matchesPlayed: 0,
            winStreak: 0,
            bestWinStreak: 0,
            highestElo: 0,
            rank: DEFAULT_RANKED_RANK,
        },
        RANKED_2V2: {
            elo: 0,
            wins: 0,
            losses: 0,
            matchesPlayed: 0,
            winStreak: 0,
            bestWinStreak: 0,
            highestElo: 0,
            rank: DEFAULT_RANKED_RANK,
        },
    },
    queue: {
        status: "NONE",
        mode: null,
        enqueuedAt: null,
        searchRange: null,
    },
    match: null,
    confirmation: null,
};

export interface ArenaStatePayload {
    jugadores: number;
    top: Array<{ nombre: string; idClase: number; puntos: number; kills: number }>;
    yo: {
        puesto: number;
        puntos: number;
        kills: number;
        muertes: number;
        racha: number;
        mejorPuntaje: number;
    } | null;
    /** Milisegundos que faltaban para revivir cuando salió el paquete (0 si está vivo). */
    reviveEn: number;
    /** Mientras está muerto: quién lo mató (null si murió solo) y cuántos puntos perdió. */
    muerte?: { asesino: string | null; perdidos: number } | null;
    /** Accesos rápidos de mobile de la clase (ids de hechizos e items), para ponerlos al entrar. */
    accesos?: { hechizos: number[]; items: number[] } | null;
    /** Entrenamiento contra el bot (server/src/arenaTraining.ts); en el todos contra todos no viene. */
    entrenamiento?: ArenaTrainingState | null;
}

export interface ArenaTrainingState {
    /** Nivel del bot en la ronda actual (o en la próxima, entre rondas). */
    nivel: number;
    puntaje: number;
    /** El mejor puntaje de la cuenta (o el de esta racha, si es mayor). */
    record: number;
    /** A cuántos niveles les ganó en esta racha. */
    ganados: number;
    idClaseBot: number;
    estado: "preparando" | "peleando" | "entreRondas" | "perdiste";
    /** Milisegundos hasta que arranca la ronda cuando salió el paquete (cuenta regresiva). */
    empiezaEn: number;
    ultimo: { tipo: "victoria" | "derrota"; nivel: number; puntos: number } | null;
}

export interface FactionWarStatePayload {
    active: boolean;
    map: number;
    remainingSeconds: number;
    hordeKills: number;
    allianceKills: number;
}

export type HuntersGamePhase =
    | "CLOSED"
    | "REGISTRATION"
    | "PREPARING"
    | "ACTIVE"
    | "FINISHING"
    | "REWARDING"
    | "CLEANUP"
    | "COMPLETED"
    | "ABORTED";

export type HuntersGameKillFeedEntry = {
    id: string;
    killerName: string;
    victimName: string;
    at: number;
};

export interface HuntersGameStatePayload {
    active: boolean;
    phase: HuntersGamePhase;
    matchId: string | null;
    aliveCount: number;
    totalPlayers: number;
    maxPlayers: number;
    isFull: boolean;
    kills: number;
    zoneSecondsRemaining: number;
    safePhaseActive: boolean;
    safePhaseSecondsRemaining: number;
    pvpEnabled: boolean;
    statusLabel: string;
    nextPhaseAt: number | null;
    killFeed: HuntersGameKillFeedEntry[];
}

export interface BossEventStateEntry {
    key: string;
    label: string;
    active: boolean;
    nextSpawnAt: number | null;
    map: number;
}

// Los jefes de mundo (server/src/worldBosses.ts): viven en los dungeons de siempre, donde están todos juntos.
export interface WorldBossDungeon {
    id: string;
    nombre: string;
    // Adónde viaja el comando /dungeon, si se puede.
    viaje: string | null;
    jefes: Array<{ clave: string; nombre: string; nivel: number; mapa: number; vivo: boolean; vuelve: number | null }>;
}

export interface BossEventStatePayload {
    events: BossEventStateEntry[];
    dungeons?: WorldBossDungeon[];
}

export interface LevelUpNoticePayload {
    level: number;
    hp: number;
    mana: number;
    hit: number;
    skillPoints: number;
}

const DEFAULT_BOSS_EVENT_STATE: BossEventStatePayload = {
    events: [],
};

const DEFAULT_HUNTERS_GAME_STATE: HuntersGameStatePayload = {
    active: false,
    phase: "CLOSED",
    matchId: null,
    aliveCount: 0,
    totalPlayers: 0,
    maxPlayers: 20,
    isFull: false,
    kills: 0,
    zoneSecondsRemaining: 0,
    safePhaseActive: false,
    safePhaseSecondsRemaining: 0,
    pvpEnabled: false,
    statusLabel: "CLOSED",
    nextPhaseAt: null,
    killFeed: [],
};

export interface SelfFlagsDelta {
    zonaSegura: number;
    seguroActivado: boolean;
    seguroClanActivado: boolean;
}

export interface SelfVitalsDelta {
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
}

export interface SelfMapMetaDelta {
    map?: number;
    name?: string;
    navegando?: number;
}

export interface EntityVitalsDelta {
    id: number;
    hp: number;
    maxHp: number;
    mana: number;
    maxMana: number;
}

export type ParsedServerPacket =
    | { type: "getMyCharacter"; payload: CharacterSnapshot }
    | { type: "getCharacter"; payload: CharacterSnapshot }
    | { type: "getNpc"; payload: CharacterSnapshot }
    | { type: "areaCharactersSnapshot"; payload: CharacterSnapshot[] }
    | { type: "areaNpcsSnapshot"; payload: CharacterSnapshot[] }
    | { type: "areaItemsSnapshot"; payload: AreaItemSnapshot[] }
    | { type: "areaMetaSnapshot"; payload: AreaMetaSnapshot }
    | { type: "selfFlagsDelta"; payload: SelfFlagsDelta }
    | { type: "selfVitalsDelta"; payload: SelfVitalsDelta }
    | { type: "selfMapMetaDelta"; payload: SelfMapMetaDelta }
    | { type: "entityVitalsDelta"; payload: EntityVitalsDelta }
    | {
          type: "changeRopa";
          payload: { id: number; body: number; slot: number };
      }
    | {
          type: "putBodyAndHeadDead";
          payload: {
              id: number;
              head: number;
              helmet: number;
              weapon: number;
              shield: number;
              body: number;
          };
      }
    | {
          type: "revivirUsuario";
          payload: { id: number; head: number; body: number };
      }
    | {
          type: "actPosition";
          payload: { id: number; map: number; x: number; y: number };
      }
    | {
          type: "actPositionServer";
          payload: {
              map: number;
              x: number;
              y: number;
              heading: number;
              lastProcessedMoveId: number;
              stateVersion: number;
          };
      }
    | {
          type: "moveEntity";
          payload: {
              id: number;
              map: number;
              x: number;
              y: number;
              heading: number;
          };
      }
    | { type: "changeHeading"; payload: { id: number; heading: number } }
    | { type: "deleteCharacter"; payload: { id: number } }
    | {
          type: "telepMe";
          payload: {
              id: number;
              map: number;
              x: number;
              y: number;
              heading: number;
              lastProcessedMoveId: number;
              stateVersion: number;
              movementLockMs: number;
          };
      }
    | { type: "actOnline"; payload: { usersOnline: number } }
    | { type: "nameMap"; payload: { name: string } }
    | {
          type: "inmo";
          payload: {
              inmovilizado: number;
              x: number;
              y: number;
              remainingMs?: number;
          };
      }
    | {
          type: "tInmo";
          payload: {
              tInmo: number;
              x: number;
              y: number;
              remainingMs?: number;
          };
      }
    | { type: "console"; payload: ConsolePacket }
    | { type: "dialog"; payload: DialogPacket }
    | { type: "globalNotice"; payload: GlobalNoticePacket }
    | { type: "animFX"; payload: AnimFXPacket }
    | { type: "characterSwing"; payload: { id: number; flags: number } }
    | { type: "createProjectile"; payload: CreateProjectilePacket }
    | { type: "spellProjectile"; payload: SpellProjectilePacket }
    | { type: "spellVisual"; payload: SpellVisualPacket }
    | { type: "playSound"; payload: { id: number; soundId: number } }
    | { type: "updateHP"; payload: { hp: number } }
    | { type: "tUpdateHP"; payload: { tHp: number } }
    | {
          type: "updateMaxHP";
          payload: { hp: number; tHp: number; maxHp: number };
      }
    | { type: "updateMana"; payload: { mana: number } }
    | { type: "tUpdateMana"; payload: { tMana: number } }
    | { type: "actExp"; payload: { exp: number } }
    | {
          type: "actMyLevel";
          payload: {
              exp: number;
              expNextLevel: number;
              level: number;
              hp: number;
              tHp: number;
              maxHp: number;
              mana: number;
              tMana: number;
              maxMana: number;
          };
      }
    | { type: "actGold"; payload: { gold: number } }
    | { type: "actColorName"; payload: { id: number; color: string } }
    | {
          type: "changeHelmet";
          payload: { id: number; helmet: number; slot: number };
      }
    | {
          type: "changeWeapon";
          payload: { id: number; weapon: number; slot: number };
      }
    | {
          type: "quitarUserInvItem";
          payload: { id: number; slot: number; amount: number };
      }
    | { type: "agregarUserInvItem"; payload: InventoryItem }
    | {
          type: "renderItem";
          payload: { idItem: number; map: number; x: number; y: number };
      }
    | { type: "deleteItem"; payload: { map: number; x: number; y: number } }
    | {
          type: "blockMap";
          payload: { map: number; x: number; y: number; blocked: number };
      }
    | {
          type: "changeBody";
          payload: {
              id: number;
              head: number;
              body: number;
              helmet: number;
              weapon: number;
              shield: number;
          };
      }
    | {
          type: "changeShield";
          payload: { id: number; shield: number; slot: number };
      }
    | { type: "changeArrow"; payload: { id: number; slot: number } }
    | { type: "openTrade"; payload: TradeState }
    | { type: "closeTrade"; payload: null }
    | { type: "aprenderSpell"; payload: SpellEntry }
    | { type: "navegando"; payload: { navegando: number } }
    | {
          type: "updateAgilidad";
          payload: { agilidad: number; buffSecondsRemaining: number };
      }
    | {
          type: "updateFuerza";
          payload: { fuerza: number; buffSecondsRemaining: number };
      }
    | { type: "openBail"; payload: BailOffer }
    | { type: "openCrafting"; payload: CraftingState }
    | { type: "openMarket"; payload: MarketPanelState }
    | { type: "openRetos"; payload: RetosState }
    | { type: "closeBail"; payload: null }
    | { type: "openAdminIntervals"; payload: null }
    | { type: "panelSnapshot"; payload: PanelSnapshot }
    | { type: "panelSnapshotChunk"; payload: PanelSnapshotChunk }
    | { type: "characterStatsSnapshot"; payload: CharacterStatsSnapshot }
    | {
          type: "characterStatsSnapshotChunk";
          payload: CharacterStatsSnapshotChunk;
      }
    | { type: "skillsState"; payload: SkillsState }
    | { type: "environmentUpdate"; payload: EnvironmentState }
    | { type: "questState"; payload: QuestStatePayload }
    | { type: "questProgressNotice"; payload: QuestProgressNoticePayload }
    | { type: "mountState"; payload: MountStatePayload }
    | { type: "transmogState"; payload: TransmogStatePayload }
    | { type: "shopState"; payload: ShopStatePayload }
    | { type: "aggroState"; payload: AggroStatePayload }
    | { type: "bleedState"; payload: BleedStatePayload }
    | { type: "afflictionState"; payload: AfflictionStatePayload }
    | { type: "targetState"; payload: TargetStatePayload | null }
    | { type: "elementalState"; payload: ElementalStatePayload }
    | { type: "areaSpellFx"; payload: AreaSpellFxPayload }
    | { type: "dungeonState"; payload: DungeonStatePayload }
    | { type: "storyState"; payload: StoryStatePayload }
    | { type: "missionGuide"; payload: MissionGuidePayload }
    | { type: "dungeonMotion"; payload: DungeonMotionPayload }
    | { type: "dungeonBoss"; payload: DungeonBossPayload }
    | { type: "castleState"; payload: CastleStatePayload }
    | { type: "factionWarState"; payload: FactionWarStatePayload }
    | { type: "arenaState"; payload: ArenaStatePayload }
    // Panel /online de los GM (lib/gmOnline.ts): JSON troceado.
    | { type: "gmOnline"; payload: { chunkIndex: number; totalChunks: number; chunk: string } }
    | { type: "rankedState"; payload: RankedStatePayload }
    | { type: "huntersGameState"; payload: HuntersGameStatePayload }
    | { type: "bossEventState"; payload: BossEventStatePayload }
    | { type: "levelUpNotice"; payload: LevelUpNoticePayload }
    | { type: "partyState"; payload: PartyHudStateDelta }
    | { type: "clanState"; payload: ClanHudStateDelta }
    | { type: "startCastBar"; payload: { id: number; durationMs: number } }
    | { type: "stopCastBar"; payload: { id: number } }
    | { type: "error"; payload: { msg: string } }
    | { type: "closeForce" }
    | {
          type: "pong";
          payload: {
              token: number;
          };
      }
    | { type: "unknown"; payload: { packetId: number } };

function parseInventoryItem(reader: PacketReader): InventoryItem {
    return {
        slot: reader.getByte(),
        idItem: reader.getInt(),
        name: reader.getString(),
        equipped: reader.getByte() === 1,
        grhIndex: reader.getShort(),
        amount: reader.getShort(),
        value: reader.getInt(),
        objType: reader.getByte(),
        validForUser: reader.getByte() === 1,
        details: reader.getString(),
        rarity: reader.getByte(),
    };
}

function parseSpellEntry(reader: PacketReader): SpellEntry {
    return {
        slot: reader.getByte(),
        idSpell: reader.getShort(),
        name: reader.getString(),
        manaRequired: reader.getShort(),
    };
}

function parseMerchantTradeItem(reader: PacketReader): TradeItem {
    return {
        slot: reader.getByte(),
        grhIndex: reader.getShort(),
        name: reader.getString(),
        amount: reader.getShort(),
        value: reader.getInt(),
        validForUser: reader.getByte() === 1,
        details: reader.getString(),
        rarity: reader.getByte(),
    };
}

function parsePlayerTradeItem(reader: PacketReader): TradeItem {
    return {
        grhIndex: reader.getShort(),
        name: reader.getString(),
        amount: reader.getShort(),
        value: reader.getInt(),
        equipped: reader.getByte() === 1,
        slot: reader.getByte(),
        validForUser: reader.getByte() === 1,
        details: reader.getString(),
        rarity: reader.getByte(),
    };
}

export class PacketWriter {
    private bytes: number[] = [];
    private encoder = new TextEncoder();

    constructor(packetId: number) {
        this.writeByte(packetId);
    }

    writeByte(value: number | boolean): void {
        const normalized =
            typeof value === "boolean" ? (value ? 1 : 0) : value || 0;
        this.bytes.push(normalized & 0xff);
    }

    writeShort(value: number): void {
        const normalized = value || 0;
        this.bytes.push(normalized & 0xff, (normalized >> 8) & 0xff);
    }

    writeInt(value: number): void {
        const normalized = value || 0;
        this.bytes.push(
            normalized & 0xff,
            (normalized >> 8) & 0xff,
            (normalized >> 16) & 0xff,
            (normalized >> 24) & 0xff,
        );
    }

    writeDouble(value: number): void {
        const buffer = new ArrayBuffer(8);
        const view = new DataView(buffer);
        view.setFloat64(0, value || 0, true);

        for (let index = 0; index < 8; index++) {
            this.bytes.push(view.getUint8(index));
        }
    }

    writeString(value: string): void {
        const normalized = value || "";
        const encoded = this.encoder.encode(normalized);
        this.writeShort(Array.from(normalized).length);
        for (const byte of encoded) {
            this.bytes.push(byte);
        }
    }

    toArrayBuffer(): ArrayBuffer {
        return Uint8Array.from(this.bytes).buffer;
    }
}

class PacketReader {
    private view: DataView;
    private offset = 0;
    private decoder = new TextDecoder();

    constructor(buffer: ArrayBuffer) {
        this.view = new DataView(buffer);
    }

    canReadBytes(length: number): boolean {
        return this.offset + length <= this.view.byteLength;
    }

    getByte(): number {
        const value = this.view.getUint8(this.offset);
        this.offset += 1;
        return value;
    }

    getShort(): number {
        const value = this.view.getUint16(this.offset, true);
        this.offset += 2;
        return value;
    }

    getInt(): number {
        const value = this.view.getUint32(this.offset, true);
        this.offset += 4;
        return value;
    }

    getDouble(): number {
        const value = this.view.getFloat64(this.offset, true);
        this.offset += 8;
        return value;
    }

    getString(): string {
        const charLength = this.getShort();
        const byteLength = this.getUtf8ByteLength(charLength);

        const bytes = new Uint8Array(
            this.view.buffer,
            this.view.byteOffset + this.offset,
            byteLength,
        );
        this.offset += byteLength;
        return decodeHtmlEntities(this.decoder.decode(bytes));
    }

    getBytes(length: number): ArrayBuffer {
        if (length < 0 || !this.canReadBytes(length)) {
            throw new RangeError(`Cannot read ${length} bytes from packet.`);
        }

        const bytes = new Uint8Array(
            this.view.buffer,
            this.view.byteOffset + this.offset,
            length,
        );
        this.offset += length;
        return bytes.slice().buffer;
    }

    private getUtf8ByteLength(charLength: number): number {
        let byteLength = 0;
        let charactersRead = 0;

        while (charactersRead < charLength) {
            const currentByte = this.view.getUint8(this.offset + byteLength);

            if ((currentByte & 0x80) === 0) {
                byteLength += 1;
            } else if ((currentByte & 0xe0) === 0xc0) {
                byteLength += 2;
            } else if ((currentByte & 0xf0) === 0xe0) {
                byteLength += 3;
            } else if ((currentByte & 0xf8) === 0xf0) {
                byteLength += 4;
            } else {
                throw new RangeError(
                    `Invalid UTF-8 leading byte: ${currentByte}`,
                );
            }

            charactersRead += 1;
        }

        return byteLength;
    }
}

function decodeHtmlEntities(value: string): string {
    const normalized = value.replace(
        /&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+)(?![a-zA-Z0-9]);?/g,
        "&$1;",
    );

    if (typeof document !== "undefined") {
        const textarea = document.createElement("textarea");
        textarea.innerHTML = normalized;
        return textarea.value;
    }

    return normalized.replace(
        /&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/g,
        (entity, rawCode: string) => {
            const code = rawCode.toLowerCase();

            if (code.startsWith("#x")) {
                const parsed = Number.parseInt(code.slice(2), 16);
                return Number.isNaN(parsed)
                    ? entity
                    : String.fromCodePoint(parsed);
            }

            if (code.startsWith("#")) {
                const parsed = Number.parseInt(code.slice(1), 10);
                return Number.isNaN(parsed)
                    ? entity
                    : String.fromCodePoint(parsed);
            }

            const namedEntities: Record<string, string> = {
                lt: "<",
                gt: ">",
                amp: "&",
                quot: '"',
                apos: "'",
                nbsp: " ",
            };

            return namedEntities[code] ?? entity;
        },
    );
}

function parseCharacter(
    reader: PacketReader,
    isOwnCharacter: boolean,
): CharacterSnapshot {
    const snapshot: CharacterSnapshot = {
        id: reader.getDouble(),
        nameCharacter: reader.getString(),
        idClase: reader.getByte(),
        map: reader.getShort(),
        pos: { x: reader.getByte(), y: reader.getByte() },
        idHead: reader.getShort(),
        idHelmet: reader.getShort(),
        idWeapon: reader.getShort(),
        idShield: reader.getShort(),
        idBody: reader.getShort(),
        heading: 2,
    };

    if (isOwnCharacter) {
        snapshot.hp = reader.getShort();
        snapshot.tHp = reader.canReadBytes(2) ? reader.getShort() : snapshot.hp;
        snapshot.maxHp = reader.getShort();
        snapshot.mana = reader.getShort();
        snapshot.tMana = reader.canReadBytes(2)
            ? reader.getShort()
            : snapshot.mana;
        snapshot.maxMana = reader.getShort();
        snapshot.privileges = reader.getByte();
        snapshot.exp = reader.getDouble();
        snapshot.expNextLevel = reader.getDouble();
        snapshot.level = reader.getByte();
        snapshot.gold = reader.getInt();
        snapshot.heading = reader.getByte();
        snapshot.inmovilizado = reader.getByte();
        snapshot.tInmo = reader.canReadBytes(1)
            ? reader.getByte()
            : snapshot.inmovilizado;
        snapshot.crowdControlRemainingMs = reader.canReadBytes(4)
            ? reader.getInt()
            : undefined;
        snapshot.zonaSegura = reader.getByte();
        snapshot.seguroActivado = reader.getByte() === 1;
        snapshot.seguroClanActivado = reader.getByte() === 1;
        snapshot.color = reader.getString();
        [snapshot.clan, snapshot.titulo] = reader.getString().split("\n");
        snapshot.dead = reader.getByte() === 1;
        snapshot.deadWorldActive = reader.getByte() === 1;
        snapshot.invisibleAdmin = reader.getByte() === 1;
        snapshot.invisibleSpell = reader.getByte() === 1;
        snapshot.hiddenSkill = reader.getByte() === 1;
        snapshot.navegando = reader.getByte();
        snapshot.attrAgilidad = reader.getByte();
        snapshot.attrFuerza = reader.getByte();
        snapshot.attrInteligencia = reader.getByte();
        snapshot.attrConstitucion = reader.getByte();
        snapshot.minHit = reader.getShort();
        snapshot.maxHit = reader.getShort();
        snapshot.buffAgilidadSeconds = reader.getShort();
        snapshot.buffFuerzaSeconds = reader.getShort();
        snapshot.stateVersion = reader.getInt();
        snapshot.inventory = [];
        snapshot.spells = [];

        const inventoryCount = reader.getByte();
        for (let index = 0; index < inventoryCount; index++) {
            snapshot.inventory.push(parseInventoryItem(reader));
        }

        if ((snapshot.maxMana || 0) > 0) {
            const spellsCount = reader.getByte();
            for (let index = 0; index < spellsCount; index++) {
                snapshot.spells.push(parseSpellEntry(reader));
            }
        }

        snapshot.invisibleSpellRemainingMs = reader.canReadBytes(4)
            ? reader.getInt()
            : undefined;
        if (reader.canReadBytes(12)) {
            snapshot.sta = reader.getShort();
            snapshot.maxSta = reader.getShort();
            snapshot.hambre = reader.getShort();
            snapshot.maxHambre = reader.getShort();
            snapshot.sed = reader.getShort();
            snapshot.maxSed = reader.getShort();
        }
        snapshot.puntosCanje = reader.canReadBytes(4)
            ? reader.getInt()
            : undefined;
        snapshot.puntosDonacion = reader.canReadBytes(4)
            ? reader.getInt()
            : undefined;
    } else {
        snapshot.privileges = reader.getByte();
        snapshot.heading = reader.getByte();
        snapshot.color = reader.getString();
        [snapshot.clan, snapshot.titulo] = reader.getString().split("\n");
        snapshot.dead = reader.getByte() === 1;
        snapshot.invisibleSpell = reader.getByte() === 1;
        snapshot.hiddenSkill = reader.getByte() === 1;
        snapshot.isPartyMember = reader.getByte() === 1;
        snapshot.inmovilizado = reader.canReadBytes(1) ? reader.getByte() : 0;
        snapshot.crowdControlRemainingMs = reader.canReadBytes(4)
            ? reader.getInt()
            : undefined;
        snapshot.hp = reader.getShort();
        snapshot.maxHp = reader.getShort();
        if (reader.canReadBytes(5)) {
            snapshot.mana = reader.getShort();
            snapshot.maxMana = reader.getShort();
            snapshot.adminSummonedBot = reader.getByte() === 1;
        }

        if (reader.canReadBytes(2)) {
            snapshot.isClanMember = reader.getByte() === 1;
        }

        snapshot.pvpRevealRemainingMs = reader.canReadBytes(5) ? reader.getInt() : 0;
        snapshot.tt = reader.canReadBytes(1) ? reader.getByte() : 0;
    }

    return snapshot;
}

function parseNpc(reader: PacketReader): CharacterSnapshot {
    const snapshot: CharacterSnapshot = {
        id: reader.getDouble(),
        nameCharacter: reader.getString(),
        idClase: reader.getByte(),
        map: reader.getShort(),
        pos: { x: reader.getByte(), y: reader.getByte() },
        idHead: reader.getShort(),
        idHelmet: reader.getShort(),
        idWeapon: reader.getShort(),
        idShield: reader.getShort(),
        idBody: reader.getShort(),
        heading: reader.getByte(),
        color: reader.getString(),
        clan: reader.getString(),
        inmovilizado: reader.getByte(),
        crowdControlRemainingMs: reader.getInt(),
        hp: reader.getInt(),
        maxHp: reader.getInt(),
        isNpc: true,
    };

    if (reader.canReadBytes(1)) {
        snapshot.questStatus = reader.getByte();
    }
    if (reader.canReadBytes(2)) {
        snapshot.isHostileNpc = reader.getByte() === 1;
    }
    if (reader.canReadBytes(3)) {
        snapshot.etiqueta = reader.getString();
    }
    snapshot.tt = reader.canReadBytes(1) ? reader.getByte() : 0;
    return snapshot;
}

function parseCharacterSnapshotArray(
    reader: PacketReader,
): CharacterSnapshot[] {
    const count = reader.getShort();
    const snapshots: CharacterSnapshot[] = [];

    for (let index = 0; index < count; index++) {
        snapshots.push(parseCharacter(reader, false));
    }

    return snapshots;
}

function parseNpcSnapshotArray(reader: PacketReader): CharacterSnapshot[] {
    const count = reader.getShort();
    const snapshots: CharacterSnapshot[] = [];

    for (let index = 0; index < count; index++) {
        snapshots.push(parseNpc(reader));
    }

    return snapshots;
}

function parseAreaItemSnapshotArray(reader: PacketReader): AreaItemSnapshot[] {
    const count = reader.getShort();
    const snapshots: AreaItemSnapshot[] = [];

    for (let index = 0; index < count; index++) {
        snapshots.push({
            idItem: reader.getInt(),
            map: reader.getShort(),
            x: reader.getByte(),
            y: reader.getByte(),
        });
    }

    return snapshots;
}

function parseAreaMetaSnapshot(reader: PacketReader): AreaMetaSnapshot {
    const map = reader.getShort();
    const name = reader.getString();
    const blockedCount = reader.getShort();
    const blockedTiles: AreaBlockedTileSnapshot[] = [];

    for (let index = 0; index < blockedCount; index++) {
        blockedTiles.push({
            x: reader.getByte(),
            y: reader.getByte(),
            blocked: reader.getByte(),
        });
    }

    return { map, name, blockedTiles };
}

function parseSelfMapMetaDelta(reader: PacketReader): SelfMapMetaDelta {
    const flags = reader.getByte();
    const payload: SelfMapMetaDelta = {};

    if (flags & 1) {
        payload.map = reader.getShort();
    }

    if (flags & (1 << 1)) {
        payload.name = reader.getString();
    }

    if (flags & (1 << 2)) {
        payload.navegando = reader.getByte();
    }

    return payload;
}

function parseServerPacketById(
    packetId: number,
    reader: PacketReader,
): ParsedServerPacket {

    switch (packetId) {
        case CLIENT_PACKET_ID.getMyCharacter:
            return {
                type: "getMyCharacter",
                payload: parseCharacter(reader, true),
            };
        case CLIENT_PACKET_ID.getCharacter:
            return {
                type: "getCharacter",
                payload: parseCharacter(reader, false),
            };
        case CLIENT_PACKET_ID.getNpc:
            return { type: "getNpc", payload: parseNpc(reader) };
        case CLIENT_PACKET_ID.areaCharactersSnapshot:
            return {
                type: "areaCharactersSnapshot",
                payload: parseCharacterSnapshotArray(reader),
            };
        case CLIENT_PACKET_ID.areaNpcsSnapshot:
            return {
                type: "areaNpcsSnapshot",
                payload: parseNpcSnapshotArray(reader),
            };
        case CLIENT_PACKET_ID.areaItemsSnapshot:
            return {
                type: "areaItemsSnapshot",
                payload: parseAreaItemSnapshotArray(reader),
            };
        case CLIENT_PACKET_ID.areaMetaSnapshot:
            return {
                type: "areaMetaSnapshot",
                payload: parseAreaMetaSnapshot(reader),
            };
        case CLIENT_PACKET_ID.selfFlagsDelta:
            return {
                type: "selfFlagsDelta",
                payload: {
                    zonaSegura: reader.getByte(),
                    seguroActivado: reader.getByte() === 1,
                    seguroClanActivado: reader.getByte() === 1,
                },
            };
        case CLIENT_PACKET_ID.selfVitalsDelta:
            return {
                type: "selfVitalsDelta",
                payload: {
                    hp: reader.getShort(),
                    maxHp: reader.getShort(),
                    mana: reader.getShort(),
                    maxMana: reader.getShort(),
                    sta: reader.canReadBytes(2) ? reader.getShort() : undefined,
                    maxSta: reader.canReadBytes(2) ? reader.getShort() : undefined,
                    hambre: reader.canReadBytes(2) ? reader.getShort() : undefined,
                    maxHambre: reader.canReadBytes(2)
                        ? reader.getShort()
                        : undefined,
                    sed: reader.canReadBytes(2) ? reader.getShort() : undefined,
                    maxSed: reader.canReadBytes(2) ? reader.getShort() : undefined,
                },
            };
        case CLIENT_PACKET_ID.selfMapMetaDelta:
            return {
                type: "selfMapMetaDelta",
                payload: parseSelfMapMetaDelta(reader),
            };
        case CLIENT_PACKET_ID.entityVitalsDelta:
            return {
                type: "entityVitalsDelta",
                payload: {
                    id: reader.getDouble(),
                    hp: reader.getInt(),
                    maxHp: reader.getInt(),
                    mana: reader.canReadBytes(4) ? reader.getShort() : 0,
                    maxMana: reader.canReadBytes(2) ? reader.getShort() : 0,
                },
            };
        case CLIENT_PACKET_ID.changeRopa:
            return {
                type: "changeRopa",
                payload: {
                    id: reader.getDouble(),
                    body: reader.getShort(),
                    slot: reader.getByte(),
                },
            };
        case CLIENT_PACKET_ID.putBodyAndHeadDead:
            return {
                type: "putBodyAndHeadDead",
                payload: {
                    id: reader.getDouble(),
                    head: reader.getShort(),
                    helmet: reader.getShort(),
                    weapon: reader.getShort(),
                    shield: reader.getShort(),
                    body: reader.getShort(),
                },
            };
        case CLIENT_PACKET_ID.revivirUsuario:
            return {
                type: "revivirUsuario",
                payload: {
                    id: reader.getDouble(),
                    head: reader.getShort(),
                    body: reader.getShort(),
                },
            };
        case CLIENT_PACKET_ID.actPosition: {
            // Mundo continuo: el mapa de la entidad viaja al final (opcional).
            const id = reader.getDouble();
            const x = reader.getByte();
            const y = reader.getByte();
            const map = reader.canReadBytes(2) ? reader.getShort() : 0;
            return { type: "actPosition", payload: { id, map, x, y } };
        }
        case CLIENT_PACKET_ID.actPositionServer:
            return {
                type: "actPositionServer",
                payload: {
                    map: reader.getShort(),
                    x: reader.getByte(),
                    y: reader.getByte(),
                    heading: reader.getByte(),
                    lastProcessedMoveId: reader.getInt(),
                    stateVersion: reader.getInt(),
                },
            };
        case CLIENT_PACKET_ID.moveEntity: {
            const id = reader.getDouble();
            const x = reader.getByte();
            const y = reader.getByte();
            const heading = reader.getByte();
            const map = reader.canReadBytes(2) ? reader.getShort() : 0;
            return { type: "moveEntity", payload: { id, map, x, y, heading } };
        }
        case CLIENT_PACKET_ID.changeHeading:
            return {
                type: "changeHeading",
                payload: { id: reader.getDouble(), heading: reader.getByte() },
            };
        case CLIENT_PACKET_ID.deleteCharacter:
            return {
                type: "deleteCharacter",
                payload: { id: reader.getDouble() },
            };
        case CLIENT_PACKET_ID.telepMe:
            return {
                type: "telepMe",
                payload: {
                    id: reader.getDouble(),
                    map: reader.getShort(),
                    x: reader.getByte(),
                    y: reader.getByte(),
                    heading: reader.getByte(),
                    lastProcessedMoveId: reader.getInt(),
                    stateVersion: reader.getInt(),
                    movementLockMs: reader.canReadBytes(4)
                        ? reader.getInt()
                        : 0,
                },
            };
        case CLIENT_PACKET_ID.actOnline:
            return {
                type: "actOnline",
                payload: { usersOnline: reader.getShort() },
            };
        case CLIENT_PACKET_ID.nameMap:
            return { type: "nameMap", payload: { name: reader.getString() } };
        case CLIENT_PACKET_ID.inmo:
            return {
                type: "inmo",
                payload: {
                    inmovilizado: reader.getByte(),
                    x: reader.getByte(),
                    y: reader.getByte(),
                    remainingMs: reader.canReadBytes(4)
                        ? reader.getInt()
                        : undefined,
                },
            };
        case CLIENT_PACKET_ID.tInmo:
            return {
                type: "tInmo",
                payload: {
                    tInmo: reader.getByte(),
                    x: reader.getByte(),
                    y: reader.getByte(),
                    remainingMs: reader.canReadBytes(4)
                        ? reader.getInt()
                        : undefined,
                },
            };
        case CLIENT_PACKET_ID.updateHP:
            return { type: "updateHP", payload: { hp: reader.getShort() } };
        case CLIENT_PACKET_ID.tUpdateHP:
            return {
                type: "tUpdateHP",
                payload: { tHp: reader.getShort() },
            };
        case CLIENT_PACKET_ID.updateMaxHP:
            return {
                type: "updateMaxHP",
                payload: {
                    hp: reader.getShort(),
                    tHp: reader.getShort(),
                    maxHp: reader.getShort(),
                },
            };
        case CLIENT_PACKET_ID.updateMana:
            return { type: "updateMana", payload: { mana: reader.getShort() } };
        case CLIENT_PACKET_ID.tUpdateMana:
            return {
                type: "tUpdateMana",
                payload: { tMana: reader.getShort() },
            };
        case CLIENT_PACKET_ID.actExp:
            return { type: "actExp", payload: { exp: reader.getDouble() } };
        case CLIENT_PACKET_ID.actMyLevel:
            return {
                type: "actMyLevel",
                payload: {
                    exp: reader.getDouble(),
                    expNextLevel: reader.getDouble(),
                    level: reader.getByte(),
                    hp: reader.getShort(),
                    tHp: reader.getShort(),
                    maxHp: reader.getShort(),
                    mana: reader.getShort(),
                    tMana: reader.getShort(),
                    maxMana: reader.getShort(),
                },
            };
        case CLIENT_PACKET_ID.actGold:
            return { type: "actGold", payload: { gold: reader.getInt() } };
        case CLIENT_PACKET_ID.actColorName:
            return {
                type: "actColorName",
                payload: {
                    id: reader.getDouble(),
                    color: reader.getString(),
                },
            };
        case CLIENT_PACKET_ID.changeHelmet:
            return {
                type: "changeHelmet",
                payload: {
                    id: reader.getDouble(),
                    helmet: reader.getShort(),
                    slot: reader.getByte(),
                },
            };
        case CLIENT_PACKET_ID.changeWeapon:
            return {
                type: "changeWeapon",
                payload: {
                    id: reader.getDouble(),
                    weapon: reader.getShort(),
                    slot: reader.getByte(),
                },
            };
        case CLIENT_PACKET_ID.console: {
            const msg = reader.getString();
            const hasColor = reader.getByte();
            const color = hasColor ? reader.getString() : undefined;
            const bold = reader.getByte();
            const italica = reader.getByte();
            const hasChannel = reader.canReadBytes(1) ? reader.getByte() : 0;
            const channel = hasChannel
                ? (reader.getString() as ConsolePacket["channel"])
                : undefined;
            const hasSenderName = reader.canReadBytes(1) ? reader.getByte() : 0;
            const senderName = hasSenderName ? reader.getString() : undefined;
            return {
                type: "console",
                payload: {
                    msg,
                    color,
                    bold,
                    italica,
                    channel,
                    senderName,
                },
            };
        }
        case CLIENT_PACKET_ID.dialog: {
            const id = reader.getDouble();
            const msg = reader.getString();
            const hasName = reader.getByte();
            const name = hasName ? reader.getString() : undefined;
            return {
                type: "dialog",
                payload: {
                    id,
                    msg,
                    name,
                    color: reader.getString(),
                    writeToConsole: reader.getByte(),
                },
            };
        }
        case CLIENT_PACKET_ID.globalNotice:
            return {
                type: "globalNotice",
                payload: {
                    msg: reader.getString(),
                    durationMs: reader.getInt(),
                },
            };
        case CLIENT_PACKET_ID.animFX:
            return {
                type: "animFX",
                payload: {
                    id: reader.getDouble(),
                    fxGrh: reader.getShort(),
                },
            };
        case CLIENT_PACKET_ID.characterSwing:
            return {
                type: "characterSwing",
                payload: {
                    id: reader.getDouble(),
                    flags: reader.getByte(),
                },
            };
        case CLIENT_PACKET_ID.createProjectile: {
            const startX = reader.getByte();
            const startY = reader.getByte();
            const endX = reader.getByte();
            const endY = reader.getByte();
            const grhIndex = reader.getShort();
            const startMap = reader.canReadBytes(2) ? reader.getShort() : 0;
            const endMap = reader.canReadBytes(2) ? reader.getShort() : 0;
            return {
                type: "createProjectile",
                payload: { startMap, startX, startY, endMap, endX, endY, grhIndex },
            };
        }
        case CLIENT_PACKET_ID.spellProjectile: {
            const startX = reader.getByte();
            const startY = reader.getByte();
            const endX = reader.getByte();
            const endY = reader.getByte();
            const spellId = reader.getShort();
            const startMap = reader.canReadBytes(2) ? reader.getShort() : 0;
            const endMap = reader.canReadBytes(2) ? reader.getShort() : 0;
            return {
                type: "spellProjectile",
                payload: { startMap, startX, startY, endMap, endX, endY, spellId },
            };
        }
        case CLIENT_PACKET_ID.spellVisual: {
            const flags = reader.getByte();
            const hasProjectile = (flags & 1) !== 0;
            const hasFx = (flags & (1 << 1)) !== 0;
            const hasSound = (flags & (1 << 2)) !== 0;
            const hasWords = (flags & (1 << 3)) !== 0;
            const hasTargetId = hasFx || hasSound;
            const payload: SpellVisualPacket = {};

            if (hasProjectile) {
                payload.startX = reader.getByte();
                payload.startY = reader.getByte();
                payload.endX = reader.getByte();
                payload.endY = reader.getByte();
                payload.spellId = reader.getShort();
            }

            if (hasTargetId) {
                payload.targetId = reader.getDouble();
            }

            if (hasFx) {
                payload.fxGrh = reader.getShort();
            }

            if (hasSound) {
                payload.soundId = reader.getShort();
            }

            if (hasWords) {
                payload.casterId = reader.getDouble();
                payload.msg = reader.getString();
            }

            if (hasProjectile && reader.canReadBytes(4)) {
                payload.startMap = reader.getShort();
                payload.endMap = reader.getShort();
            }

            return {
                type: "spellVisual",
                payload,
            };
        }
        case CLIENT_PACKET_ID.playSound:
            return {
                type: "playSound",
                payload: {
                    id: reader.getDouble(),
                    soundId: reader.getShort(),
                },
            };
        case CLIENT_PACKET_ID.quitarUserInvItem:
            return {
                type: "quitarUserInvItem",
                payload: {
                    id: reader.getDouble(),
                    slot: reader.getByte(),
                    amount: reader.getShort(),
                },
            };
        case CLIENT_PACKET_ID.agregarUserInvItem:
            return {
                type: "agregarUserInvItem",
                payload: parseInventoryItem(reader),
            };
        case CLIENT_PACKET_ID.renderItem:
            return {
                type: "renderItem",
                payload: {
                    idItem: reader.getInt(),
                    map: reader.getShort(),
                    x: reader.getByte(),
                    y: reader.getByte(),
                },
            };
        case CLIENT_PACKET_ID.deleteItem:
            return {
                type: "deleteItem",
                payload: {
                    map: reader.getShort(),
                    x: reader.getByte(),
                    y: reader.getByte(),
                },
            };
        case CLIENT_PACKET_ID.blockMap:
            return {
                type: "blockMap",
                payload: {
                    map: reader.getShort(),
                    x: reader.getByte(),
                    y: reader.getByte(),
                    blocked: reader.getByte(),
                },
            };
        case CLIENT_PACKET_ID.changeBody:
            return {
                type: "changeBody",
                payload: {
                    id: reader.getDouble(),
                    head: reader.getShort(),
                    body: reader.getShort(),
                    helmet: reader.getShort(),
                    weapon: reader.getShort(),
                    shield: reader.getShort(),
                },
            };
        case CLIENT_PACKET_ID.changeShield:
            return {
                type: "changeShield",
                payload: {
                    id: reader.getDouble(),
                    shield: reader.getShort(),
                    slot: reader.getByte(),
                },
            };
        case CLIENT_PACKET_ID.changeArrow:
            return {
                type: "changeArrow",
                payload: {
                    id: reader.getDouble(),
                    slot: reader.getByte(),
                },
            };
        case CLIENT_PACKET_ID.openTrade: {
            const mode = reader.getByte() === 1 ? "bank" : "merchant";
            const merchantItems: TradeItem[] = [];
            const merchantCount = reader.getByte();

            for (let index = 0; index < merchantCount; index++) {
                merchantItems.push(parseMerchantTradeItem(reader));
            }

            const playerItems: TradeItem[] = [];
            const playerCount = reader.getByte();

            for (let index = 0; index < playerCount; index++) {
                playerItems.push(parsePlayerTradeItem(reader));
            }

            const bankTab =
                mode === "bank"
                    ? ((["character", "account", "clan"] as const)[
                          Math.max(0, Math.min(2, reader.getByte()))
                      ] ?? "character")
                    : undefined;
            const vaultGold = mode === "bank" ? reader.getInt() : undefined;
            const hasClanVault =
                mode === "bank" ? reader.getByte() === 1 : undefined;
            const clanName = mode === "bank" ? reader.getString() : undefined;

            return {
                type: "openTrade",
                payload: {
                    mode,
                    merchantItems,
                    playerItems,
                    bankTab,
                    vaultGold,
                    hasClanVault,
                    clanName,
                },
            };
        }
        case CLIENT_PACKET_ID.aprenderSpell:
            return { type: "aprenderSpell", payload: parseSpellEntry(reader) };
        case CLIENT_PACKET_ID.navegando:
            return {
                type: "navegando",
                payload: { navegando: reader.getByte() },
            };
        case CLIENT_PACKET_ID.updateAgilidad:
            return {
                type: "updateAgilidad",
                payload: {
                    agilidad: reader.getByte(),
                    buffSecondsRemaining: reader.getShort(),
                },
            };
        case CLIENT_PACKET_ID.updateFuerza:
            return {
                type: "updateFuerza",
                payload: {
                    fuerza: reader.getByte(),
                    buffSecondsRemaining: reader.getShort(),
                },
            };
        case CLIENT_PACKET_ID.openBail:
            return {
                type: "openBail",
                payload: {
                    kills: reader.getInt(),
                    citizensKilled: reader.getInt(),
                    fianza: reader.getInt(),
                    goldRequired: reader.getInt(),
                    goldAvailable: reader.getInt(),
                    canPay: reader.getByte() === 1,
                },
            };
        case CLIENT_PACKET_ID.openCrafting: {
            const rawState = reader.getString();
            return {
                type: "openCrafting",
                payload: JSON.parse(rawState) as CraftingState,
            };
        }
        case CLIENT_PACKET_ID.openMarket: {
            const rawState = reader.getString();
            return {
                type: "openMarket",
                payload: JSON.parse(rawState) as MarketPanelState,
            };
        }
        case CLIENT_PACKET_ID.openRetos: {
            const rawState = reader.getString();
            return {
                type: "openRetos",
                payload: JSON.parse(rawState) as RetosState,
            };
        }
        case CLIENT_PACKET_ID.closeTrade:
            return { type: "closeTrade", payload: null };
        case CLIENT_PACKET_ID.closeBail:
            return { type: "closeBail", payload: null };
        case CLIENT_PACKET_ID.openAdminIntervals:
            return { type: "openAdminIntervals", payload: null };
        case CLIENT_PACKET_ID.panelSnapshot: {
            const rawSnapshot = reader.getString();

            try {
                return {
                    type: "panelSnapshot",
                    payload: JSON.parse(rawSnapshot) as PanelSnapshot,
                };
            } catch {
                return { type: "unknown", payload: { packetId } };
            }
        }
        case CLIENT_PACKET_ID.panelSnapshotChunk:
            return {
                type: "panelSnapshotChunk",
                payload: {
                    chunkIndex: reader.getShort(),
                    totalChunks: reader.getShort(),
                    chunk: reader.getString(),
                },
            };

        case CLIENT_PACKET_ID.skillsState: {
            const skillPts = reader.getShort();
            const values: number[] = [];

            for (let index = 0; index < NUM_SKILLS; index++) {
                values.push(reader.canReadBytes(1) ? reader.getByte() : 0);
            }

            return {
                type: "skillsState",
                payload: { skillPts, values },
            };
        }

        case CLIENT_PACKET_ID.environmentUpdate: {
            const mapId = reader.getShort();
            const season = reader.getByte();
            const dayPhase = reader.getByte();
            const weather = reader.getByte();
            // Con signo: en la nieve baja de 0 °C.
            const temperatureC = (reader.getShort() << 16) >> 16;
            const music = reader.canReadBytes(2) ? reader.getString() : "";

            return {
                type: "environmentUpdate",
                payload: { mapId, season, dayPhase, weather, temperatureC, music },
            };
        }

        case CLIENT_PACKET_ID.questState: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "questState",
                    payload: JSON.parse(rawPayload) as QuestStatePayload,
                };
            } catch {
                return {
                    type: "questState",
                    payload: { active: [], offer: null },
                };
            }
        }

        case CLIENT_PACKET_ID.questProgressNotice: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "questProgressNotice",
                    payload: JSON.parse(rawPayload) as QuestProgressNoticePayload,
                };
            } catch {
                return {
                    type: "questProgressNotice",
                    payload: {
                        questName: "",
                        objectiveName: "",
                        current: 0,
                        amount: 0,
                        completed: false,
                        message: "",
                    },
                };
            }
        }

        case CLIENT_PACKET_ID.mountState: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "mountState",
                    payload: JSON.parse(rawPayload) as MountStatePayload,
                };
            } catch {
                return {
                    type: "mountState",
                    payload: { maxOwned: null, mounts: [], hatchPool: [] },
                };
            }
        }

        case CLIENT_PACKET_ID.transmogState: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "transmogState",
                    payload: JSON.parse(rawPayload) as TransmogStatePayload,
                };
            } catch {
                return { type: "unknown", payload: { packetId } };
            }
        }

        case CLIENT_PACKET_ID.shopState: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "shopState",
                    payload: JSON.parse(rawPayload) as ShopStatePayload,
                };
            } catch {
                return { type: "unknown", payload: { packetId } };
            }
        }

        case CLIENT_PACKET_ID.aggroState: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "aggroState",
                    payload: JSON.parse(rawPayload) as AggroStatePayload,
                };
            } catch {
                return { type: "unknown", payload: { packetId } };
            }
        }

        case CLIENT_PACKET_ID.bleedState: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "bleedState",
                    payload: JSON.parse(rawPayload) as BleedStatePayload,
                };
            } catch {
                return { type: "unknown", payload: { packetId } };
            }
        }

        case CLIENT_PACKET_ID.afflictionState: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "afflictionState",
                    payload: JSON.parse(rawPayload) as AfflictionStatePayload,
                };
            } catch {
                return { type: "unknown", payload: { packetId } };
            }
        }

        case CLIENT_PACKET_ID.targetState: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "targetState",
                    payload: JSON.parse(rawPayload) as TargetStatePayload | null,
                };
            } catch {
                return { type: "unknown", payload: { packetId } };
            }
        }

        case CLIENT_PACKET_ID.dungeonState: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "dungeonState",
                    payload: JSON.parse(rawPayload) as DungeonStatePayload,
                };
            } catch {
                return { type: "unknown", payload: { packetId } };
            }
        }
        case CLIENT_PACKET_ID.storyState: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "storyState",
                    payload: JSON.parse(rawPayload) as StoryStatePayload,
                };
            } catch {
                return { type: "unknown", payload: { packetId } };
            }
        }
        case CLIENT_PACKET_ID.missionGuide: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "missionGuide",
                    payload: JSON.parse(rawPayload) as MissionGuidePayload,
                };
            } catch {
                return { type: "unknown", payload: { packetId } };
            }
        }
        case CLIENT_PACKET_ID.dungeonMotion: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "dungeonMotion",
                    payload: JSON.parse(rawPayload) as DungeonMotionPayload,
                };
            } catch {
                return { type: "unknown", payload: { packetId } };
            }
        }
        case CLIENT_PACKET_ID.dungeonBoss: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "dungeonBoss",
                    payload: JSON.parse(rawPayload) as DungeonBossPayload,
                };
            } catch {
                return { type: "unknown", payload: { packetId } };
            }
        }

        case CLIENT_PACKET_ID.areaSpellFx: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "areaSpellFx",
                    payload: JSON.parse(rawPayload) as AreaSpellFxPayload,
                };
            } catch {
                return { type: "unknown", payload: { packetId } };
            }
        }

        case CLIENT_PACKET_ID.elementalState: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "elementalState",
                    payload: JSON.parse(rawPayload) as ElementalStatePayload,
                };
            } catch {
                return { type: "unknown", payload: { packetId } };
            }
        }

        case CLIENT_PACKET_ID.castleState: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "castleState",
                    payload: JSON.parse(rawPayload) as CastleStatePayload,
                };
            } catch {
                return {
                    type: "castleState",
                    payload: { underAttack: {} },
                };
            }
        }

        case CLIENT_PACKET_ID.factionWarState: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "factionWarState",
                    payload: JSON.parse(rawPayload) as FactionWarStatePayload,
                };
            } catch {
                return {
                    type: "factionWarState",
                    payload: {
                        active: false,
                        map: 0,
                        remainingSeconds: 0,
                        hordeKills: 0,
                        allianceKills: 0,
                    },
                };
            }
        }

        case CLIENT_PACKET_ID.arenaState: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "arenaState",
                    payload: JSON.parse(rawPayload) as ArenaStatePayload,
                };
            } catch {
                return {
                    type: "arenaState",
                    payload: { jugadores: 0, top: [], yo: null, reviveEn: 0 },
                };
            }
        }

        case CLIENT_PACKET_ID.rankedState: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "rankedState",
                    payload: JSON.parse(rawPayload) as RankedStatePayload,
                };
            } catch {
                return {
                    type: "rankedState",
                    payload: DEFAULT_RANKED_STATE,
                };
            }
        }

        case CLIENT_PACKET_ID.huntersGameState: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "huntersGameState",
                    payload: JSON.parse(rawPayload) as HuntersGameStatePayload,
                };
            } catch {
                return {
                    type: "huntersGameState",
                    payload: DEFAULT_HUNTERS_GAME_STATE,
                };
            }
        }

        case CLIENT_PACKET_ID.bossEventState: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "bossEventState",
                    payload: JSON.parse(rawPayload) as BossEventStatePayload,
                };
            } catch {
                return {
                    type: "bossEventState",
                    payload: DEFAULT_BOSS_EVENT_STATE,
                };
            }
        }

        case CLIENT_PACKET_ID.levelUpNotice: {
            const rawPayload = reader.getString();

            try {
                return {
                    type: "levelUpNotice",
                    payload: JSON.parse(rawPayload) as LevelUpNoticePayload,
                };
            } catch {
                return { type: "unknown", payload: { packetId } };
            }
        }

        case CLIENT_PACKET_ID.characterStatsSnapshot: {
            const rawSnapshot = reader.getString();
            return {
                type: "characterStatsSnapshot",
                payload: JSON.parse(rawSnapshot) as CharacterStatsSnapshot,
            };
        }

        case CLIENT_PACKET_ID.gmOnline:
            return {
                type: "gmOnline",
                payload: {
                    chunkIndex: reader.getShort(),
                    totalChunks: reader.getShort(),
                    chunk: reader.getString(),
                },
            };
        case CLIENT_PACKET_ID.characterStatsSnapshotChunk:
            return {
                type: "characterStatsSnapshotChunk",
                payload: {
                    chunkIndex: reader.getShort(),
                    totalChunks: reader.getShort(),
                    chunk: reader.getString(),
                },
            };
        case CLIENT_PACKET_ID.partyState: {
            const rawMembers = reader.getString();

            try {
                return {
                    type: "partyState",
                    payload: JSON.parse(rawMembers) as PartyHudStateDelta,
                };
            } catch {
                return { type: "unknown", payload: { packetId } };
            }
        }
        case CLIENT_PACKET_ID.clanState: {
            const rawMembers = reader.getString();

            try {
                return {
                    type: "clanState",
                    payload: JSON.parse(rawMembers) as ClanHudStateDelta,
                };
            } catch {
                return { type: "unknown", payload: { packetId } };
            }
        }
        case CLIENT_PACKET_ID.startCastBar:
            return {
                type: "startCastBar",
                payload: {
                    id: reader.getDouble(),
                    durationMs: reader.getInt(),
                },
            };
        case CLIENT_PACKET_ID.stopCastBar:
            return {
                type: "stopCastBar",
                payload: { id: reader.getDouble() },
            };
        case CLIENT_PACKET_ID.error:
            return { type: "error", payload: { msg: reader.getString() } };
        case CLIENT_PACKET_ID.closeForce:
            return { type: "closeForce" };
        case CLIENT_PACKET_ID.pong:
            return {
                type: "pong",
                payload: {
                    token: reader.canReadBytes(4) ? reader.getInt() : 0,
                },
            };
        default:
            return { type: "unknown", payload: { packetId } };
    }
}

export function parseServerPacket(buffer: ArrayBuffer): ParsedServerPacket {
    if (buffer.byteLength === 0) {
        return { type: "unknown", payload: { packetId: -1 } };
    }

    const reader = new PacketReader(buffer);
    const packetId = reader.getByte();
    return parseServerPacketById(packetId, reader);
}

export function parseServerFrame(buffer: ArrayBuffer): ParsedServerPacket[] {
    if (buffer.byteLength === 0) {
        return [{ type: "unknown", payload: { packetId: -1 } }];
    }

    const reader = new PacketReader(buffer);
    const packetId = reader.getByte();

    if (packetId !== CLIENT_PACKET_ID.batch) {
        return [parseServerPacketById(packetId, reader)];
    }

    const packetCount = reader.getShort();
    const packets: ParsedServerPacket[] = [];

    for (let index = 0; index < packetCount; index++) {
        if (!reader.canReadBytes(2)) {
            return [{ type: "unknown", payload: { packetId } }];
        }

        const frameLength = reader.getShort();

        if (frameLength <= 0 || !reader.canReadBytes(frameLength)) {
            return [{ type: "unknown", payload: { packetId } }];
        }

        const frameBuffer = reader.getBytes(frameLength);
        packets.push(parseServerPacket(frameBuffer));
    }

    return packets;
}

export function inspectServerFramePacketIds(buffer: ArrayBuffer): number[] {
    if (buffer.byteLength === 0) {
        return [-1];
    }

    const reader = new PacketReader(buffer);
    const packetId = reader.getByte();

    if (packetId !== CLIENT_PACKET_ID.batch) {
        return [packetId];
    }

    const packetCount = reader.getShort();
    const packetIds: number[] = [];

    for (let index = 0; index < packetCount; index++) {
        if (!reader.canReadBytes(2)) {
            return [packetId];
        }

        const frameLength = reader.getShort();

        if (frameLength <= 0 || !reader.canReadBytes(frameLength)) {
            return [packetId];
        }

        const frameBuffer = reader.getBytes(frameLength);

        if (frameBuffer.byteLength === 0) {
            packetIds.push(-1);
            continue;
        }

        packetIds.push(new DataView(frameBuffer).getUint8(0));
    }

    return packetIds;
}

export async function normalizeSocketMessageData(
    data: Blob | ArrayBuffer | ArrayBufferView,
): Promise<ArrayBuffer> {
    if (data instanceof ArrayBuffer) {
        return data;
    }

    if (data instanceof Blob) {
        return await data.arrayBuffer();
    }

    const view = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    return view.slice().buffer;
}

export function createConnectCharacterPacket(params: {
    ticket: string;
    typeGame?: number;
    idChar?: number;
}): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.connectCharacter);
    writer.writeString(params.ticket.trim());
    writer.writeByte(params.typeGame ?? 1);
    writer.writeByte(params.idChar ?? 0);
    return writer.toArrayBuffer();
}

export function createPositionPacket(
    heading: number,
    moveId: number,
): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.position);
    writer.writeByte(heading);
    writer.writeInt(moveId);
    return writer.toArrayBuffer();
}

export function createResyncPositionPacket(): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.resyncPosition);
    return writer.toArrayBuffer();
}

// Mundo continuo: el tile clickeado puede pertenecer a un mapa vecino, así
// que el mapa viaja al final (el server lo lee solo si está presente).
export function createClickPacket(
    x: number,
    y: number,
    button = 0,
    map = 0,
): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.click);
    writer.writeByte(x);
    writer.writeByte(y);
    writer.writeByte(button);
    if (map > 0) {
        writer.writeShort(map);
    }
    return writer.toArrayBuffer();
}

export function createChangeHeadingPacket(heading: number): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.changeHeading);
    writer.writeByte(heading);
    return writer.toArrayBuffer();
}

export function createPingPacket(token = 0): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.ping);
    writer.writeInt(token);
    return writer.toArrayBuffer();
}

export function createChangeSeguroPacket(): ArrayBuffer {
    return new PacketWriter(SERVER_PACKET_ID.changeSeguro).toArrayBuffer();
}

export function createChangeClanSeguroPacket(): ArrayBuffer {
    return new PacketWriter(SERVER_PACKET_ID.changeClanSeguro).toArrayBuffer();
}

export function createDialogPacket(message: string): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.dialog);
    writer.writeString(message);
    return writer.toArrayBuffer();
}

export function createEquipItemPacket(slot: number): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.equiparItem);
    writer.writeInt(slot);
    return writer.toArrayBuffer();
}

export function createUseItemClickPacket(slot: number): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.useItemClick);
    writer.writeInt(slot);
    return writer.toArrayBuffer();
}

export function createUseItemUPacket(slot: number): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.useItemU);
    writer.writeInt(slot);
    return writer.toArrayBuffer();
}

export function createDropItemPacket(
    slot: number,
    amount: number,
): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.tirarItem);
    writer.writeInt(slot);
    writer.writeShort(amount);
    return writer.toArrayBuffer();
}

export function createPickupItemPacket(): ArrayBuffer {
    return new PacketWriter(SERVER_PACKET_ID.agarrarItem).toArrayBuffer();
}

export function createBuyItemPacket(slot: number, amount: number): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.buyItem);
    writer.writeByte(slot);
    writer.writeShort(amount);
    return writer.toArrayBuffer();
}

export function createSellItemPacket(
    slot: number,
    amount: number,
): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.sellItem);
    writer.writeByte(slot);
    writer.writeShort(amount);
    return writer.toArrayBuffer();
}

export function createAttackMeleePacket(): ArrayBuffer {
    return new PacketWriter(SERVER_PACKET_ID.attackMele).toArrayBuffer();
}

// `targetId`: a quién apuntó el jugador (apuntado asistido, server/src/targetAssist.ts). Va al final y
// obliga a mandar el mapa; un server viejo lo ignora.
export function createAttackRangePacket(
    x: number,
    y: number,
    map = 0,
    targetId: number | null = null,
): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.attackRange);
    writer.writeByte(x);
    writer.writeByte(y);
    if (map > 0) {
        writer.writeShort(map);
        if (targetId && targetId > 0) {
            writer.writeDouble(targetId);
        }
    }
    return writer.toArrayBuffer();
}

export function createAttackSpellPacket(
    spellSlot: number,
    x: number,
    y: number,
    preferSelfIfEmpty = false,
    map = 0,
    targetId: number | null = null,
): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.attackSpell);
    writer.writeByte(spellSlot);
    writer.writeByte(x);
    writer.writeByte(y);
    writer.writeByte(preferSelfIfEmpty ? 1 : 0);
    if (map > 0) {
        writer.writeShort(map);
        if (targetId && targetId > 0) {
            writer.writeDouble(targetId);
        }
    }
    return writer.toArrayBuffer();
}

export function createReorderSpellPacket(
    sourceSlot: number,
    targetSlot: number,
): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.reorderSpell);
    writer.writeByte(sourceSlot);
    writer.writeByte(targetSlot);
    return writer.toArrayBuffer();
}

export function createReorderInventoryItemPacket(
    sourceSlot: number,
    targetSlot: number,
): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.reorderInventoryItem);
    writer.writeByte(sourceSlot);
    writer.writeByte(targetSlot);
    return writer.toArrayBuffer();
}

export function createReorderBankItemPacket(
    sourceSlot: number,
    targetSlot: number,
): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.reorderBankItem);
    writer.writeByte(sourceSlot);
    writer.writeByte(targetSlot);
    return writer.toArrayBuffer();
}

export function createChangeBankTabPacket(
    tab: "character" | "account" | "clan",
): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.changeBankTab);
    writer.writeByte(tab === "account" ? 1 : tab === "clan" ? 2 : 0);
    return writer.toArrayBuffer();
}

export function createDepositBankGoldPacket(amount: number): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.depositBankGold);
    writer.writeInt(amount);
    return writer.toArrayBuffer();
}

export function createWithdrawBankGoldPacket(amount: number): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.withdrawBankGold);
    writer.writeInt(amount);
    return writer.toArrayBuffer();
}

export function createCloseTradePacket(): ArrayBuffer {
    return new PacketWriter(SERVER_PACKET_ID.closeTrade).toArrayBuffer();
}

export function createMarketActionPacket(
    action:
        | "refresh"
        | "create"
        | "buy"
        | "cancel"
        | "claim"
        | "auctionCreate"
        | "auctionBid"
        | "auctionBuyout"
        | "auctionCancel"
        | "auctionClaim"
        | "auctionMailRead",
    payload: Record<string, unknown> = {},
): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.marketAction);
    writer.writeString(JSON.stringify({ action, ...payload }));
    return writer.toArrayBuffer();
}

export function createRetosActionPacket(
    action: "refresh" | "create" | "join" | "cancel",
    payload: Record<string, unknown> = {},
): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.retosAction);
    writer.writeString(JSON.stringify({ action, ...payload }));
    return writer.toArrayBuffer();
}

export function createAssignSkillPacket(skillId: number): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.assignSkill);
    writer.writeByte(skillId);
    return writer.toArrayBuffer();
}

export function createToggleHiddenSkillPacket(): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.toggleHiddenSkill);
    return writer.toArrayBuffer();
}

export function createCraftItemPacket(
    profession: "carpentry" | "blacksmith" | "tailoring",
    itemId: number,
    amount: number,
): ArrayBuffer {
    const writer = new PacketWriter(SERVER_PACKET_ID.craftItem);
    writer.writeByte(
        profession === "blacksmith" ? 1 : profession === "tailoring" ? 2 : 0,
    );
    writer.writeInt(itemId);
    writer.writeShort(amount);
    return writer.toArrayBuffer();
}

export function toPlayerHudState(snapshot: CharacterSnapshot): PlayerHudState {
    const now = Date.now();

    return {
        nameCharacter: snapshot.nameCharacter,
        id: snapshot.id,
        clan: snapshot.clan,
        map: snapshot.map,
        pos: snapshot.pos,
        idHead: snapshot.idHead,
        idBody: snapshot.idBody,
        idHelmet: snapshot.idHelmet,
        idWeapon: snapshot.idWeapon,
        idShield: snapshot.idShield,
        privileges: snapshot.privileges,
        idClase: snapshot.idClase,
        color: snapshot.color,
        navegando: Boolean(snapshot.navegando),
        dead: snapshot.dead,
        deadWorldActive: snapshot.deadWorldActive,
        inmovilizado: (snapshot.tInmo ?? snapshot.inmovilizado) === 1,
        paralizado: (snapshot.tInmo ?? snapshot.inmovilizado) === 2,
        zonaSegura: snapshot.zonaSegura,
        seguroActivado: snapshot.seguroActivado,
        seguroClanActivado: snapshot.seguroClanActivado,
        invisibleSpell: snapshot.invisibleSpell,
        invisibleSpellRemainingMs: snapshot.invisibleSpellRemainingMs,
        invisibleSpellUpdatedAt:
            snapshot.invisibleSpell &&
            snapshot.invisibleSpellRemainingMs !== undefined
                ? now
                : 0,
        hiddenSkill: snapshot.hiddenSkill,
        level: snapshot.level,
        exp: snapshot.exp,
        expNextLevel: snapshot.expNextLevel,
        hp: snapshot.tHp ?? snapshot.hp,
        maxHp: snapshot.maxHp,
        mana: snapshot.tMana ?? snapshot.mana,
        maxMana: snapshot.maxMana,
        sta: snapshot.sta,
        maxSta: snapshot.maxSta,
        hambre: snapshot.hambre,
        maxHambre: snapshot.maxHambre,
        sed: snapshot.sed,
        maxSed: snapshot.maxSed,
        attrAgilidad: snapshot.attrAgilidad,
        attrFuerza: snapshot.attrFuerza,
        attrInteligencia: snapshot.attrInteligencia,
        attrConstitucion: snapshot.attrConstitucion,
        minHit: snapshot.minHit,
        maxHit: snapshot.maxHit,
        buffAgilidadSeconds: snapshot.buffAgilidadSeconds,
        buffFuerzaSeconds: snapshot.buffFuerzaSeconds,
        buffAgilidadUpdatedAt: snapshot.buffAgilidadSeconds ? now : 0,
        buffFuerzaUpdatedAt: snapshot.buffFuerzaSeconds ? now : 0,
        gold: snapshot.gold,
        puntosCanje: snapshot.puntosCanje,
        puntosDonacion: snapshot.puntosDonacion,
        inventory: snapshot.inventory ?? [],
        spells: snapshot.spells ?? [],
        partyMembers: [],
        clanMembers: [],
    };
}
