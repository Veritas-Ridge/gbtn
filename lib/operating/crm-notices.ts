// What the page says after a HighLevel sign in. Pure.

export const CRM_NOTICES: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "HighLevel is connected." },
  cancelled: { ok: false, text: "HighLevel sign in was cancelled. Nothing changed." },
  expired: { ok: false, text: "That HighLevel sign in expired or didn't start here. Try Connect again." },
  one_location: { ok: false, text: "Choose one location, not the whole agency, then try Connect again." },
  taken: { ok: false, text: "That location is already connected to another workspace, so nothing was changed. Ask whoever set it up to disconnect it." },
  other_location: { ok: false, text: "HighLevel didn't connect. If a different location is connected here, disconnect it first." },
  not_ready: { ok: false, text: "HighLevel isn't switched on for the portal yet." },
  error: { ok: false, text: "HighLevel didn't connect. Try again." },
};
