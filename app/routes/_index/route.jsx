import { redirect } from "react-router";
import { getUserFromRequest } from "../../lib/auth.server.js";

export async function loader({ request }) {
  const user = await getUserFromRequest(request);

  const lang = new URL(request.url).searchParams.get("lang") === "en" ? "en" : "de";
  if (!user) {
    throw redirect(`/login?lang=${lang}`);
  }

  // ADMIN → direkt ins Admin Panel
  if (user.isAdmin) {
    throw redirect("/admin/customers");
  }

  throw redirect(`/dashboard?lang=${lang}`);
}

export default function App() {
  return null;
}