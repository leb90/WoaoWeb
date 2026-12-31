import pool from "./db";
import {
    getGameBalance,
    loadSeedBalanceJson,
    upsertGameBalance,
} from "./repositories/gameBalance";
import { getGameObjectById, upsertGameObject } from "./repositories/gameObjects";
import { getGameNpcById, upsertGameNpc } from "./repositories/gameNpcs";
import { loadSeedNpcsJson, loadSeedObjectsJson } from "./lib/gameData";
import { NAKED_BODIES, oldHeads, STARTER_CLOTHES, updatedHead } from "./lib/oldLooks";

// Cambios de datos que tienen que llegar una sola vez a la base de producción: el deploy no corre importGameData y
// `game_balance` solo se siembra con la tabla vacía. Corren en `migrate` (al arrancar la api) y quedan anotados en
// `data_migrations` para no repetirse, así un cambio posterior desde el panel de admin no se pisa.
type DataMigration = {
    id: string;
    run: () => Promise<void>;
};

const DATA_MIGRATIONS: DataMigration[] = [
    {
        // Gnomo (5) y Goblin (9) ya tienen +4 de inteligencia: pasan a +0 de constitución. Solo se toca ese dato,
        // para no pisar otros ajustes hechos desde el panel. Al entrar, cada personaje toma la constitución nueva y
        // su vida se corre con la diferencia (server/src/login.ts, getHpShiftForConstitutionChange).
        id: "2026-11-17-gnomo-goblin-sin-constitucion",
        run: async () => {
            const current = await getGameBalance();
            const balanceRazas = { ...current.data.balanceRazas };
            for (const raceId of ["5", "9"]) {
                const race = balanceRazas[raceId];
                if (race) balanceRazas[raceId] = { ...race, constitucion: 0 };
            }
            await upsertGameBalance({ ...current.data, balanceRazas });
        },
    },
    {
        id: "2026-11-06-misiones-npc-universal",
        run: async () => {
            const template = loadSeedNpcsJson().find((row) => row.id === 9601);
            if (template && !(await getGameNpcById(9601))) await upsertGameNpc(9601, template.data);
        },
    },
    {
        id: "2026-11-06-materiales-clan",
        run: async () => {
            for (const [id, item, chancePercent] of [
                [739, 1095, 5],
                [754, 1095, 10],
                [761, 1096, 5],
                [726, 1096, 10],
                [585, 1241, 5],
                [726, 1241, 5],
            ]) {
                const current = await getGameNpcById(id);
                if (!current) continue;
                const drop = (current.data.drop ?? []).filter((entry) => entry.item !== item);
                drop.push({ item, cant: 1, chancePercent });
                await upsertGameNpc(id, { ...current.data, drop });
            }
        },
    },
    {
        // Razas espejadas por arquetipo (Alianza ↔ Horda), docs/balance/RAZAS.md. Los personajes toman los atributos
        // nuevos al entrar y la vida se corre con la diferencia de constitución (server/src/login.ts).
        id: "2026-10-29-razas-espejo",
        run: async () => {
            const current = await getGameBalance();
            await upsertGameBalance({
                ...current.data,
                balanceRazas: loadSeedBalanceJson().balanceRazas,
            });
        },
    },
    {
        // El pergamino 200 enseña el hechizo 1, que ya se llamaba "Curar efectos" (cura veneno y quemadura).
        id: "2026-10-29-pergamino-curar-efectos",
        run: async () => {
            const scroll = await getGameObjectById(200).catch(() => null);
            if (!scroll || scroll.data.name !== "Curar veneno") return;
            await upsertGameObject(200, { ...scroll.data, name: "Curar efectos" });
        },
    },
    {
        // Las cabezas de enano (301-315 y 370-373) y las de gnomo (401-411 y 470-476) estaban cruzadas: cada
        // personaje pasa a la cabeza equivalente de su raza, por posición y recortando al largo del rango.
        id: "2026-10-29-cabezas-enano-gnomo",
        run: async () => {
            const remap = [
                // [raza, desde, hasta, nuevo inicio, nuevo fin]
                [4, 401, 411, 301, 315],
                [4, 470, 476, 370, 373],
                [5, 301, 315, 401, 411],
                [5, 370, 373, 470, 476],
            ];
            for (const [race, from, to, start, end] of remap) {
                for (const column of ["id_head", "id_last_head"]) {
                    await pool.query(
                        `UPDATE characters SET ${column} = LEAST($4 + (${column} - $2), $5)
                         WHERE id_raza = $1 AND ${column} BETWEEN $2 AND $3`,
                        [race, from, to, start, end],
                    );
                }
            }
        },
    },
    {
        // Gruta (mazmorra de prueba): el arte de Ezequiel. Las plantillas que ya estaban en la base pasan a los cuerpos
        // nuevos (esqueletos, murciélago, pulga y calamar); las nuevas (9835-9838) y los objetos de la piel entran solos
        // porque faltan.
        id: "2026-10-30-gruta-cuerpos-nuevos",
        run: async () => {
            const seed = new Map(loadSeedNpcsJson().map((row) => [row.id, row.data]));
            for (const id of [9794, 9795, 9799, 9841, 9842, 9843, 9844]) {
                const data = seed.get(id);
                if (data) await upsertGameNpc(id, data);
            }
        },
    },
    {
        // Las mazmorras con su arte propio: las criaturas y los objetos que ya estaban en la base pasan a los dibujos y los
        // nombres nuevos. Los que se agregan (criaturas 9850 en adelante, objetos 1923 en adelante) entran solos.
        id: "2026-12-29-mazmorras-arte-propio",
        run: async () => {
            const npcRanges = [
                [9721, 9743],
                [9760, 9786],
                [9803, 9834],
            ];
            for (const { id, data } of loadSeedNpcsJson()) {
                if (npcRanges.some(([from, to]) => id >= from && id <= to)) await upsertGameNpc(id, data);
            }
            for (const { id, data } of loadSeedObjectsJson()) {
                if (id >= 1832 && id <= 1894) await upsertGameObject(id, data);
            }
        },
    },
    {
        // Los personajes de antes pasan a las caras y los cuerpos nuevos de su raza: a cada uno le toca la cara más
        // parecida a la que tenía. La ropa que no es de principiante se ve igual que siempre.
        id: "2026-12-30-caras-y-cuerpos-nuevos",
        run: async () => {
            const old = oldHeads();
            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                for (let race = 1; race <= 12; race++) {
                    for (const female of [false, true]) {
                        const updated = old.map((head) => updatedHead(head, race, female));
                        for (const column of ["id_head", "id_last_head"]) {
                            await client.query(
                                `UPDATE characters c SET ${column} = faces.updated
                                 FROM unnest($1::int[], $2::int[]) AS faces(old, updated)
                                 WHERE c.${column} = faces.old AND c.id_raza = $3 AND (c.id_genero = 2) = $4`,
                                [old, updated, race, female],
                            );
                        }
                    }
                }
                // Muerto o navegando, el cuerpo que se ve no es el suyo: el propio queda en id_last_body.
                await client.query(
                    `UPDATE characters c
                     SET id_last_body = CASE
                             WHEN looks.starter AND c.navegando THEN looks.naked + 1
                             WHEN c.id_last_body = ANY($1::int[]) THEN looks.naked
                             ELSE c.id_last_body
                         END,
                         id_body = CASE
                             WHEN c.dead OR c.muerto OR c.navegando THEN c.id_body
                             WHEN looks.starter THEN looks.naked + 1
                             WHEN c.id_body = ANY($1::int[]) THEN looks.naked
                             ELSE c.id_body
                         END
                     FROM (
                         SELECT id,
                                750 + ((id_raza - 1) * 2 + CASE WHEN id_genero = 2 THEN 1 ELSE 0 END) * 2 AS naked,
                                EXISTS (
                                    SELECT 1 FROM character_items
                                    WHERE character_id = characters.id AND equipped AND id_item = ANY($2::int[])
                                ) AS starter
                         FROM characters
                         WHERE id_raza BETWEEN 1 AND 12
                           AND (id_head BETWEEN 1000 AND 1235 OR id_last_head BETWEEN 1000 AND 1235)
                     ) looks
                     WHERE looks.id = c.id`,
                    [NAKED_BODIES, STARTER_CLOTHES],
                );
                await client.query("COMMIT");
            } catch (error) {
                await client.query("ROLLBACK");
                throw error;
            } finally {
                client.release();
            }
        },
    },
];

export async function runDataMigrations(): Promise<void> {
    for (const migration of DATA_MIGRATIONS) {
        const applied = await pool.query(
            "SELECT 1 FROM data_migrations WHERE id = $1",
            [migration.id],
        );
        if (applied.rowCount) continue;

        await migration.run();
        await pool.query(
            "INSERT INTO data_migrations (id) VALUES ($1) ON CONFLICT (id) DO NOTHING",
            [migration.id],
        );
        console.log(`Data migration applied: ${migration.id}`);
    }
}
