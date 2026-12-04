import type { Transporter } from "nodemailer";
import { env } from "../config/env";
import { logger } from "./logger";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** One-click unsubscribe URL (sets List-Unsubscribe headers). */
  unsubscribeUrl?: string;
}

/** Recent messages, kept in memory when no SMTP server is configured (dev console mode, tests). */
export const outbox: Mail[] = [];
const OUTBOX_LIMIT = 50;

let transport: Transporter | null = null;

async function getTransport(): Promise<Transporter> {
  if (transport) return transport;
  const nodemailer = await import("nodemailer");
  transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS ?? "" } } : {}),
  });
  return transport;
}

export function mailConfigured(): boolean {
  return Boolean(env.SMTP_HOST);
}

/** Sends via SMTP when configured; otherwise logs the message (and keeps it in `outbox`). */
export async function sendMail(mail: Mail): Promise<void> {
  if (!env.SMTP_HOST) {
    outbox.push(mail);
    if (outbox.length > OUTBOX_LIMIT) outbox.shift();
    if (env.NODE_ENV !== "test") {
      logger.info(`Email (console mode, set SMTP_HOST to send) → ${mail.to}: ${mail.subject}\n${mail.text}\n`);
    }
    return;
  }
  const t = await getTransport();
  await t.sendMail({
    from: env.MAIL_FROM,
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    ...(mail.unsubscribeUrl
      ? { headers: { "List-Unsubscribe": `<${mail.unsubscribeUrl}>` } }
      : {}),
  });
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export const appUrl = (path: string) => new URL(path, env.APP_URL).toString();

/** Minimal, client-safe email layout. */
export function layout(title: string, bodyHtml: string, footerHtml = ""): string {
  return `<!doctype html><html><body style="margin:0;background:#f6f6f4;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#16171a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e4e4e0;border-radius:8px">
<tr><td style="padding:28px 28px 8px"><div style="font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:#6b6d73">Interval</div>
<h1 style="margin:10px 0 0;font-size:22px;line-height:1.25">${escapeHtml(title)}</h1></td></tr>
<tr><td style="padding:12px 28px 28px;font-size:15px;line-height:1.55">${bodyHtml}</td></tr>
</table>
<div style="max-width:560px;padding:16px 8px;font-size:12px;color:#8a8c92;line-height:1.5">${footerHtml}</div>
</td></tr></table></body></html>`;
}
