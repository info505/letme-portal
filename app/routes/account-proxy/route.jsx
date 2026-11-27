import { redirectDocument } from "react-router";
import { getLocaleFromRequest, withLang } from "../../lib/i18n.js";

const portal = "https://konto.letmebowl-catering.de";

export function loader({ request }) {
  return redirectDocument(portal + withLang("/register", getLocaleFromRequest(request) === "en" ? "en" : "de"));
}

// Old Shopify forms may still be open when the customer follows the account link.
export async function action({ request }) {
  const form = await request.formData();
  const path = form.get("intent") === "login" ? "/login" : "/register";
  return redirectDocument(portal + withLang(path, getLocaleFromRequest(request) === "en" ? "en" : "de"), 303);
}
