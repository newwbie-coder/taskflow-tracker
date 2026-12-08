import { Capacitor } from "@capacitor/core";

/** Hosted origin used in invite and password emails. Falls back to the current site in the browser. */
export function publicAppUrl() {
  const configured = String(import.meta.env.VITE_PUBLIC_APP_URL || "")
    .trim()
    .replace(/\/$/, "");
  if (configured) return configured;
  if (Capacitor.isNativePlatform()) {
    throw new Error("Set VITE_PUBLIC_APP_URL to your hosted TaskFlow site before sending invites from the app.");
  }
  return window.location.origin;
}
