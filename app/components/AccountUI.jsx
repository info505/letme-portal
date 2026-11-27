export function AccountField({ label, name, help, optional, defaultValue = "", ...props }) {
  const helpId = help ? name + "-hint" : undefined;
  return (
    <div className="lmb-account-field">
      <label htmlFor={name}>{label}{optional && <small> (optional)</small>}</label>
      <input id={name} name={name} defaultValue={defaultValue || ""} className="lmb-auth-input"
        aria-describedby={helpId} {...props} />
      {help && <small className="account-hint" id={helpId}>{help}</small>}
    </div>
  );
}

export function AccountStat({ label, value }) {
  return <div className="account-stat"><dt>{label}</dt><dd>{value}</dd></div>;
}

export function AccountNotice({ message, success }) {
  if (!message) return null;
  return <p role={success ? "status" : "alert"} className={success ? "lmb-auth-success" : "lmb-auth-notice"}>{message}</p>;
}
