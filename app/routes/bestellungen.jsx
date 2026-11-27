import { useState } from "react";
import { redirect, useLoaderData } from "react-router";
import { prisma } from "../lib/prisma.server.js";
import { accountIdentity, getUserFromRequest } from "../lib/auth.server.js";
import { getLocaleFromRequest } from "../lib/i18n.js";
import { AccountStat } from "../components/AccountUI.jsx";
import { shopRepeatUrl } from "../lib/shop-link.js";
import PortalLayout from "../components/PortalLayout.jsx";

export async function loader({ request }) {
  const locale = getLocaleFromRequest(request);
  const sessionUser = await getUserFromRequest(request);

  if (!sessionUser) {
    throw redirect(`/login?lang=${locale}`);
  }

  const url = new URL(request.url);
  const detailId = url.searchParams.get("detail") || "";

  const ordersRaw = await prisma.portalOrder.findMany({
    where: { userId: sessionUser.id },
    include: { items: true },
    orderBy: { createdAt: "desc" },
  });

  const orders = ordersRaw.map((order) => ({
    id: order.id,
    orderNumber: order.orderNumber,
    companyName: order.companyName,
    billingCompanyName: order.billingCompanyName,
    status: order.status,
    currency: order.currency || "EUR",
    totalAmount: order.totalAmount ? order.totalAmount.toString() : "0",
    createdAt: order.createdAt ? order.createdAt.toISOString() : null,
    deliveryDate: order.deliveryDate ? order.deliveryDate.toISOString() : null,
    items: (order.items || []).map((item) => ({
      id: item.id,
      title: item.title || item.productTitle || item.name || "Position",
      quantity: item.quantity || 1,
      unitPrice: item.unitPrice ? item.unitPrice.toString() : "0",
      totalPrice: item.totalPrice ? item.totalPrice.toString() : "0",
      shopifyVariantId: item.shopifyVariantId,
    })),
  }));

  return { user: accountIdentity(sessionUser), locale, orders, detailId };
}

export default function BestellungenPage() {
  const { locale, orders, detailId } = useLoaderData();
  const [openOrderId, setOpenOrderId] = useState(detailId || "");

  const activeOrders = orders.filter((order) =>
    ["OPEN", "CONFIRMED", "IN_PREPARATION"].includes(order.status)
  );

  const deliveredOrders = orders.filter((order) => order.status === "DELIVERED");

  const totalAmount = orders.reduce((sum, order) => {
    return sum + Number(order.totalAmount || 0);
  }, 0);

  function toggleDetails(orderId) {
    setOpenOrderId((current) => (current === orderId ? "" : orderId));
  }

  const en = locale === "en";
  return <PortalLayout title={en ? "Orders" : "Bestellungen"} subtitle={en ? "Your company orders and delivery dates." : "Deine Firmenbestellungen und Liefertermine."}>
    <div className="account-stack">
      <dl className="account-stats">
        <AccountStat label={en ? "Orders" : "Bestellungen"} value={orders.length}/>
        <AccountStat label={en ? "Active" : "Aktiv"} value={activeOrders.length}/>
        <AccountStat label={en ? "Delivered" : "Geliefert"} value={deliveredOrders.length}/>
        <AccountStat label={en ? "Total" : "Gesamtwert"} value={formatMoney(totalAmount,"EUR",locale)}/>
      </dl>
      <section className="account-panel"><h2>{en ? "Order history" : "Bestellverlauf"}</h2>
        {orders.length === 0 ? <p className="account-hint">{en ? "No orders yet." : "Noch keine Bestellungen vorhanden."}</p> :
          <ul className="account-list">{orders.map(order => <li key={order.id}>
            <div className="account-row"><strong>{order.orderNumber || "—"}</strong>
              <span className="account-status">{getStatusLabel(order.status, en)}</span></div>
            <p className="account-hint">{decodeText(order.billingCompanyName || order.companyName)} · {formatDate(order.createdAt, locale)}</p>
            <div className="account-row"><span>{en ? "Delivery" : "Lieferung"} · {formatDate(order.deliveryDate, locale)}</span>
              <strong>{formatMoney(order.totalAmount, order.currency, locale)}</strong></div>
            <div className="account-order-actions">
              <button type="button" className="account-secondary" aria-expanded={openOrderId === order.id}
                aria-controls={`order-${order.id}`} onClick={() => toggleDetails(order.id)}>
                {openOrderId === order.id ? (en ? "Close" : "Schließen") : (en ? "Order details" : "Bestelldetails")}
              </button>
              <a className="lmb-primary-action" href={shopRepeatUrl(order.id, locale)}>{en ? "Order again" : "Erneut bestellen"}</a>
            </div>
            <div id={`order-${order.id}`} hidden={openOrderId !== order.id}>
              <h3>{en ? "Items" : "Positionen"} ({order.items.length})</h3>
              {order.items.length ? <ul className="account-list">{order.items.map(item =>
                <li className="account-row" key={item.id}><span>{item.quantity} × {decodeText(item.title)}</span>
                  <strong>{formatMoney(item.totalPrice, order.currency, locale)}</strong></li>)}</ul> :
                <p className="account-hint">{en ? "No items recorded." : "Keine Positionen gespeichert."}</p>}
            </div>
          </li>)}</ul>}
      </section>
    </div>
  </PortalLayout>;
}

function decodeText(value) {
  if (!value) return "";

  return String(value)
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
}

function formatDate(value, locale = "de") {
  if (!value) return "—";

  try {
    return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "de-DE", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(new Date(value));
  } catch {
    return "—";
  }
}

function formatMoney(value, currency = "EUR", locale = "de") {
  const amount = Number(value || 0);

  try {
    return new Intl.NumberFormat(locale === "en" ? "en-GB" : "de-DE", {
      style: "currency",
      currency: currency || "EUR",
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency || "EUR"}`;
  }
}

function getStatusLabel(status, en) {
  const map = {
    OPEN: "Offen",
    CONFIRMED: "Bestätigt",
    IN_PREPARATION: "In Vorbereitung",
    DELIVERED: "Geliefert",
    CANCELLED: "Storniert",
  };

  const english = { OPEN: "Open", CONFIRMED: "Confirmed", IN_PREPARATION: "In preparation", DELIVERED: "Delivered", CANCELLED: "Cancelled" };
  return (en ? english : map)[status] || status || "—";
}
