import { getMeta } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const meta = await getMeta(id);
  if (!meta) return Response.json({ error: "Project not found" }, { status: 404 });
  return Response.json({ meta });
}
