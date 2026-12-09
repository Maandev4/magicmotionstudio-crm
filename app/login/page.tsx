import { redirect } from "next/navigation";
import { getAdminEmail, getCrmSession, isAuthConfigured } from "@/lib/crm/auth";
import { LoginForm } from "@/components/crm/LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const session = await getCrmSession();
  if (session) {
    redirect("/");
  }
  return <LoginForm defaultEmail={getAdminEmail()} authConfigured={isAuthConfigured()} />;
}
