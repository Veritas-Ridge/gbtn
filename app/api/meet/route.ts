import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { assertSameOrigin } from "@/lib/esign/request-context";
import { admit, deny, endForAll, hostFrom, knock, MeetingError, remove, roomState, saveLines } from "@/lib/meetings/service";
import { CODE_RE, MAX_NAME } from "@/lib/meetings/types";
import { VideoKeyError } from "@/lib/meetings/video";

// Everything a meeting page asks the server for. Guests have no login, so the
// gate is the meeting code (to knock) and then the pass handed back (for the
// rest). Only knock() looks at a signed-in session, to tell a host from a guest.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Ending a meeting writes its notes after the response. */
export const maxDuration = 300;

const MAX_BODY = 200_000;
const pass = z.object({ person: z.string().uuid(), secret: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
const line = z.object({
  key: z.string().min(1).max(100),
  person: z.string().uuid(),
  at: z.string().datetime({ offset: true }),
  text: z.string().trim().min(1).max(4000),
});

const body = z.discriminatedUnion("op", [
  z.object({ op: z.literal("knock"), code: z.string().regex(CODE_RE), name: z.string().max(MAX_NAME * 2), consent: z.boolean(), pass: pass.optional() }),
  z.object({ op: z.literal("state"), pass, join: z.boolean() }),
  z.object({ op: z.enum(["admit", "deny", "remove"]), pass, person: z.string().uuid() }),
  z.object({ op: z.literal("end"), pass }),
  z.object({ op: z.literal("lines"), pass, lines: z.array(line).min(1).max(40) }),
]);

const say = (error: string, status: number) =>
  NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  if (!assertSameOrigin(req)) return say("Not allowed.", 403);
  const raw = await req.text();
  if (raw.length > MAX_BODY) return say("Too much at once.", 413);
  let input: z.infer<typeof body>;
  try {
    input = body.parse(JSON.parse(raw));
  } catch {
    return say("Reload the page and try again.", 400);
  }

  try {
    return NextResponse.json(await run(input), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof MeetingError) return say(e.message, 409);
    console.error("[meet]", input.op, e instanceof Error ? e.message : "failed");
    if (e instanceof VideoKeyError) return say("Video isn't connected. GBTN needs to check its Twilio API key.", 503);
    return say("That didn't work. Try again.", 500);
  }
}

async function run(input: z.infer<typeof body>): Promise<unknown> {
  switch (input.op) {
    case "knock":
      return knock(await getSession(), input);
    case "state":
      return roomState(input.pass, input.join);
    case "lines": {
      const { meeting } = await hostFrom(input.pass);
      await saveLines(meeting, input.lines);
      return { ok: true };
    }
    case "end": {
      const { meeting } = await hostFrom(input.pass);
      await endForAll(meeting);
      return { ok: true };
    }
    default: {
      const { meeting } = await hostFrom(input.pass);
      await { admit, deny, remove }[input.op](meeting, input.person);
      return { ok: true };
    }
  }
}
