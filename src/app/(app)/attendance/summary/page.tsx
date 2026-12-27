import { redirect } from "next/navigation";

/** Now the batches on the Overview; old links keep working. */
export default function BatchSummaryPage() {
  redirect("/attendance");
}
