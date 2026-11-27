import { getUserFromRequest } from "../lib/auth.server.js";
import { prisma } from "../lib/prisma.server.js";

const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };

export async function loader({ request }) {
  const user = await getUserFromRequest(request);
  if (!user) return Response.json({ ok: false }, { status: 401, headers });
  const id = new URL(request.url).searchParams.get("order") || "";
  const order = /^[a-zA-Z0-9_-]{1,100}$/.test(id) && await prisma.portalOrder.findFirst({
    where: { id, userId: user.id },
    select: {
      orderNumber: true, deliveryType: true, orderType: true,
      deliveryStreet: true, deliveryPostalCode: true, deliveryCity: true, deliveryCountry: true,
      items: { orderBy: { id: "asc" }, select: {
        title: true, quantity: true, notes: true, shopifyVariantId: true,
        shopifyHandle: true, sku: true, variantTitle: true,
      } },
    },
  });
  if (!order) return Response.json({ ok: false }, { status: 404, headers });
  return Response.json(order, { headers });
}
