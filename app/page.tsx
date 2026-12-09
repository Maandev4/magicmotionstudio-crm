import { redirect } from "next/navigation";
import { getCrmSession } from "@/lib/crm/auth";
import { CrmApp } from "@/components/crm/CrmApp";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await getCrmSession();
  if (!session) {
    redirect("/login");
  }
  return <CrmApp initialEmail={session.email} />;
}
