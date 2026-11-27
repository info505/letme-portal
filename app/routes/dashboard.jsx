import { redirect, useLoaderData } from "react-router";
import { prisma } from "../lib/prisma.server.js";
import { getUserFromRequest } from "../lib/auth.server.js";
import { getLocaleFromRequest, withLang } from "../lib/i18n.js";
import { AccountStat } from "../components/AccountUI.jsx";
import PortalLayout from "../components/PortalLayout.jsx";

export async function loader({ request }) {
  const locale = getLocaleFromRequest(request);
  const sessionUser = await getUserFromRequest(request);

  if (!sessionUser) {
    throw redirect(`/login?lang=${locale}`);
  }

  const user = await prisma.portalUser.findUnique({
    where: { id: sessionUser.id },
    select: {
      id: true,
      companyName: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      isActive: true,
      invoicePurchaseEnabled: true,
      isAdmin: true,
    },
  });

  if (!user) {
    throw redirect(`/login?lang=${locale}`);
  }
  if (!user.isAdmin) {
    const billing = await prisma.billingProfile.findUnique({ where: { userId: user.id } });
    const complete = billing && [billing.companyName, billing.contactName, billing.email,
      billing.phone, billing.street, billing.houseNumber, billing.postalCode,
      billing.city, billing.country, billing.invoiceEmail].every(value => typeof value === "string" && value.trim().length > 0);
    if (!complete) throw redirect(`/rechnungsadresse?lang=${locale}&setup=1`);
  }

  const [recentOrders, totalOrdersCount, openOrdersCount, invoiceCount, openInvoices] =
    await Promise.all([
      prisma.portalOrder.findMany({
        where: { userId: user.id },
        include: { items: true },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),

      prisma.portalOrder.count({
        where: { userId: user.id },
      }),

      prisma.portalOrder.count({
        where: {
          userId: user.id,
          status: {
            in: ["OPEN", "CONFIRMED", "IN_PREPARATION"],
          },
        },
      }),

      prisma.portalInvoice.count({
        where: { userId: user.id },
      }),

      prisma.portalInvoice.findMany({
        where: {
          userId: user.id,
          status: {
            in: ["OFFEN", "UEBERFAELLIG"],
          },
        },
        select: {
          amountGross: true,
        },
      }),
    ]);

  const openInvoiceAmount = openInvoices.reduce((sum, invoice) => {
    return sum + Number(invoice.amountGross || 0);
  }, 0);

  return {
    user,
    locale,
    recentOrders: recentOrders.map((order) => ({
      ...order,
      createdAt: order.createdAt.toISOString(),
      orderedAt: order.orderedAt ? order.orderedAt.toISOString() : null,
      deliveryDate: order.deliveryDate ? order.deliveryDate.toISOString() : null,
      subtotalAmount: order.subtotalAmount ? order.subtotalAmount.toString() : null,
      taxAmount: order.taxAmount ? order.taxAmount.toString() : null,
      totalAmount: order.totalAmount ? order.totalAmount.toString() : null,
      items: order.items.map((item) => ({
        ...item,
        unitPrice: item.unitPrice ? item.unitPrice.toString() : null,
        totalPrice: item.totalPrice ? item.totalPrice.toString() : null,
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),
      })),
    })),
    stats: {
      totalOrdersCount,
      openOrdersCount,
      invoiceCount,
      openInvoiceAmount,
    },
  };
}

export default function DashboardPage() {
  const { user, locale, recentOrders, stats } = useLoaderData();
  const en = locale === "en";
  const name = user.firstName || user.companyName || user.email;
  return <PortalLayout title={en ? `Welcome, ${name}` : `Willkommen, ${name}`} subtitle={user.companyName}>
    <div className="account-stack">
      <dl className="account-stats">
        <AccountStat label={en ? "Orders" : "Bestellungen"} value={stats.totalOrdersCount}/>
        <AccountStat label={en ? "Open orders" : "Offene Bestellungen"} value={stats.openOrdersCount}/>
        <AccountStat label={en ? "Invoices" : "Rechnungen"} value={stats.invoiceCount}/>
        <AccountStat label={en ? "Outstanding amount" : "Offener Betrag"} value={formatMoney(stats.openInvoiceAmount, "EUR", locale)}/>
      </dl>
      <section className="account-panel account-row">
        <h2>{en ? "Invoice purchase" : "Rechnungskauf"}</h2>
        <span className="account-status" data-tone={user.invoicePurchaseEnabled ? "success" : "neutral"}>
          {user.invoicePurchaseEnabled ? (en ? "Approved" : "Freigegeben") : (en ? "Not enabled" : "Nicht freigegeben")}
        </span>
      </section>
      <section className="account-panel">
        <div className="account-row"><h2>{en ? "Recent orders" : "Letzte Bestellungen"}</h2>
          <a className="account-link" href={withLang("/bestellungen", locale)}>{en ? "All orders" : "Alle Bestellungen"}</a></div>
        {recentOrders.length ? <ul className="account-list">{recentOrders.map(order =>
          <li key={order.id} className="account-row">
            <div><a className="account-link" href={withLang(`/bestellungen/${order.id}`, locale)}>{order.orderNumber || (en ? "Order details" : "Bestelldetails")}</a>
              <p className="account-hint">{formatDate(order.orderedAt || order.createdAt, locale)} · {getStatusLabel(order.status, locale)} · {order.items.length} {order.items.length === 1 ? (en ? "item" : "Position") : (en ? "items" : "Positionen")}</p></div>
            <strong>{formatMoney(order.totalAmount, order.currency, locale)}</strong>
          </li>)}</ul> : <p className="account-hint">{en ? "No orders yet." : "Noch keine Bestellungen vorhanden."}</p>}
      </section>
      <nav className="account-shortcuts" aria-label={en ? "Quick links" : "Schnellzugriff"}>
        <a href={withLang("/rechnungen", locale)}>{en ? "View invoices" : "Rechnungen ansehen"} →</a>
        <a href={withLang("/rechnungsadresse", locale)}>{en ? "Edit billing details" : "Rechnungsdaten bearbeiten"} →</a>
      </nav>
    </div>
  </PortalLayout>;
}

function formatDate(value, locale) {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "—";

  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

function formatMoney(value, currency = "EUR", locale = "de") {
  const num =
    typeof value === "object" && value !== null && "toNumber" in value
      ? value.toNumber()
      : Number(value || 0);

  if (Number.isNaN(num)) {
    return new Intl.NumberFormat(locale === "en" ? "en-GB" : "de-DE", {
      style: "currency",
      currency,
    }).format(0);
  }

  return new Intl.NumberFormat(locale === "en" ? "en-GB" : "de-DE", {
    style: "currency",
    currency,
  }).format(num);
}

function getStatusLabel(status, locale) {
  const map = {
    OPEN: locale === "en" ? "Open" : "Offen",
    CONFIRMED: locale === "en" ? "Confirmed" : "Bestätigt",
    IN_PREPARATION: locale === "en" ? "In preparation" : "In Vorbereitung",
    DELIVERED: locale === "en" ? "Delivered" : "Geliefert",
    CANCELLED: locale === "en" ? "Cancelled" : "Storniert",
  };

  return map[status] || status || "—";
}
