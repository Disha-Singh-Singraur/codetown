import { notFound } from "next/navigation";
import { getMeta } from "@/lib/store";
import TownView from "@/components/town/TownView";

export default async function TownPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const meta = await getMeta(id);
  if (!meta) notFound();
  return <TownView meta={meta} />;
}
