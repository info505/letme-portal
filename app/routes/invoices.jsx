// Keep saved links to the original invoices address working.
import { redirect } from "react-router";
export function loader({ request }) {
  return redirect("/rechnungen" + new URL(request.url).search);
}
