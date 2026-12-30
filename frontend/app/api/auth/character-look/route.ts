import { NextResponse } from "next/server";
import { forwardSessionJsonRequest } from "../shared";

export async function POST(request: Request) {
    const body = (await request.json().catch(() => null)) as { characterId?: unknown; headId?: unknown } | null;
    const characterId = typeof body?.characterId === "string" ? body.characterId.trim() : "";
    const headId = Number(body?.headId);

    if (!characterId || !Number.isInteger(headId)) {
        return NextResponse.json({ error: "characterId y headId son requeridos" }, { status: 400 });
    }

    return forwardSessionJsonRequest(
        `/auth/characters/${encodeURIComponent(characterId)}/look`,
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ headId }),
        },
        request,
    );
}
