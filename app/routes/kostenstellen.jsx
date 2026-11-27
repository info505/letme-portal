import {
  Form,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
} from "react-router";
import { accountIdentity, getUserFromRequest } from "../lib/auth.server.js";
import { getLocaleFromRequest, dict } from "../lib/i18n.js";
import { prisma } from "../lib/db.server.js";
import { AccountField, AccountNotice } from "../components/AccountUI.jsx";
import PortalLayout from "../components/PortalLayout.jsx";

export async function loader({ request }) {
  const locale = getLocaleFromRequest(request);
  const user = await getUserFromRequest(request);

  if (!user) {
    throw redirect(`/login?lang=${locale}`);
  }

  const costCenters = await prisma.costCenter.findMany({
    where: { userId: user.id },
    orderBy: [{ isActive: "desc" }, { createdAt: "desc" }],
  });

  return { user: accountIdentity(user), locale, costCenters };
}

export async function action({ request }) {
  const locale = getLocaleFromRequest(request);
  const user = await getUserFromRequest(request);

  if (!user) {
    throw redirect(`/login?lang=${locale}`);
  }

  const t = dict[locale] || dict.de;
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "");

  if (intent === "create") {
    const name = String(formData.get("name") || "").trim();
    const code = String(formData.get("code") || "").trim();
    const description = String(formData.get("description") || "").trim();
    const isActive = String(formData.get("isActive") || "") === "on";

    if (!name) {
      return {
        error: t.costCenterNameRequired,
      };
    }

    if (isActive) {
      await prisma.costCenter.updateMany({
        where: {
          userId: user.id,
          isActive: true,
        },
        data: {
          isActive: false,
        },
      });
    }

    await prisma.costCenter.create({
      data: {
        userId: user.id,
        name,
        code: code || null,
        description: description || null,
        isActive,
      },
    });

    return {
      success: t.costCenterCreated,
    };
  }

  if (intent === "setActive") {
    const id = String(formData.get("id") || "");

    if (!id) {
      return {
        error: t.generalError,
      };
    }

    const existing = await prisma.costCenter.findFirst({
      where: {
        id,
        userId: user.id,
      },
    });

    if (!existing) {
      return {
        error: t.generalError,
      };
    }

    await prisma.costCenter.updateMany({
      where: {
        userId: user.id,
        isActive: true,
      },
      data: {
        isActive: false,
      },
    });

    await prisma.costCenter.update({
      where: { id },
      data: {
        isActive: true,
      },
    });

    return {
      success:
        locale === "en"
          ? "Active cost center has been updated."
          : "Aktive Kostenstelle wurde aktualisiert.",
    };
  }

  if (intent === "delete") {
    const id = String(formData.get("id") || "");

    if (!id) {
      return {
        error: t.generalError,
      };
    }

    const existing = await prisma.costCenter.findFirst({
      where: {
        id,
        userId: user.id,
      },
    });

    if (!existing) {
      return {
        error: t.generalError,
      };
    }

    await prisma.costCenter.delete({
      where: { id },
    });

    return {
      success: t.costCenterDeleted,
    };
  }

  return {
    error: t.generalError,
  };
}

export default function KostenstellenPage() {
  const { locale, costCenters } = useLoaderData();
  const actionData = useActionData();
  const navigation = useNavigation();
  const t = dict[locale] || dict.de;

  const isSubmitting = navigation.state === "submitting";

  const en = locale === "en";
  return <PortalLayout title={t.costCentersNav} subtitle={en ? "Manage how your company allocates orders internally." : "Verwalte die interne Zuordnung deiner Firmenbestellungen."}>
    <div className="account-stack">
      <AccountNotice message={actionData?.error || actionData?.success} success={!actionData?.error}/>
      <section className="account-panel"><h2>{en ? "Saved cost centers" : "Gespeicherte Kostenstellen"}</h2>
        {costCenters.length ? <ul className="account-list">{costCenters.map(item =>
          <li key={item.id}>
            <div className="account-row"><strong>{item.name}</strong>
              {item.isActive && <span className="account-status" data-tone="success">{en ? "Active" : "Aktiv"}</span>}</div>
            <p className="account-hint">{item.code && <>{item.code} · </>}{en ? "Created on" : "Erstellt am"} {new Intl.DateTimeFormat(en ? "en-GB" : "de-DE").format(new Date(item.createdAt))}</p>
            {item.description && <p>{item.description}</p>}
            <Form method="post" className="account-actions"><input type="hidden" name="id" value={item.id}/>
              {!item.isActive && <button className="account-secondary" name="intent" value="setActive">{en ? "Set active" : "Als aktiv setzen"}</button>}
              <button className="account-link account-delete" name="intent" value="delete" onClick={event => {
                if (!window.confirm(en ? "Delete this cost center?" : "Diese Kostenstelle löschen?")) event.preventDefault();
              }}>{t.delete}</button>
            </Form>
          </li>)}</ul> : <p className="account-hint">{t.noCostCenters}</p>}
      </section>
      <section className="account-panel"><h2>{t.addCostCenter}</h2>
        <Form method="post" className="account-editor">
          <input type="hidden" name="intent" value="create"/>
          <div className="lmb-account-fields">
            <AccountField name="name" label={t.costCenterName} placeholder={t.costCenterNamePlaceholder} required/>
            <AccountField name="code" label="Code" optional placeholder={t.costCenterCodePlaceholder}/>
          </div>
          <label className="lmb-account-field">{en ? "Description" : "Beschreibung"}<textarea name="description" rows={3}/></label>
          <label className="account-check"><input type="checkbox" name="isActive"/>{en ? "Use as active cost center" : "Als aktive Kostenstelle verwenden"}</label>
          <div className="account-actions"><button className="lmb-primary-action" disabled={isSubmitting}>{isSubmitting ? t.saving : t.save}</button></div>
        </Form>
      </section>
    </div>
  </PortalLayout>;
}
