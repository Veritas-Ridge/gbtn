// What the page says after a CRM sign in. Pure. A whitelabel app
// can't name HighLevel to the people who use it.

export const CRM_NOTICES: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Your CRM is connected." },
  cancelled: { ok: false, text: "The CRM sign in was cancelled. Nothing changed." },
  expired: { ok: false, text: "That CRM sign in expired or didn't start here. Try Connect again." },
  one_location: { ok: false, text: "Choose one account, not several, then try Connect again." },
  taken: { ok: false, text: "That account is already connected to another workspace, so nothing was changed. Ask whoever set it up to disconnect it." },
  other_location: { ok: false, text: "Your CRM didn't connect. If a different account is connected here, disconnect it first." },
  not_ready: { ok: false, text: "Connecting a CRM isn't switched on for the portal yet." },
  error: { ok: false, text: "Your CRM didn't connect. Try again." },
};
