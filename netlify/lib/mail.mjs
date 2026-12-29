// Gemeinsamer Mailversand für alle Formulare (Kontakt, Offerte, Landingpages).
// Wird von netlify/functions/anfrage.mjs (direkt aus dem Browser) und als
// Rückfall von netlify/functions/submission-created.mjs benutzt.
// Einstellungen kommen aus den Netlify-Umgebungsvariablen:
//   SMTP_HOST, SMTP_PORT (465 oder 587), SMTP_USER, SMTP_PASS, MAIL_TO (optional)
import nodemailer from "nodemailer";

const LABELS = {
  name: "Name", firma: "Firma", email: "E-Mail", telefon: "Telefon", ort: "Ort",
  thema: "Thema", nachricht: "Nachricht", leistung: "Leistung", beschreibung: "Beschreibung",
  menge: "Menge", termin: "Termin", budget: "Budget", design: "Design",
  kontaktweg: "Kontaktweg", auswahl: "Auswahl", ergaenzung: "Ergänzung", datei1: "Datei 1", datei2: "Datei 2", datei3: "Datei 3",
  kontakt: "Telefon oder E-Mail", quelle: "Landingpage", datei: "Datei",
  "q-fahrzeug": "Fahrzeug", "q-fenster": "Anzahl Fenster", "q-stueck": "Stückzahl",
};
// Diese Felder stehen nicht in der Zusammenfassung für den Kunden
// (interne Hilfsfelder bzw. schon in «Auswahl» enthalten).
const SKIP_CUSTOMER = new Set(["quelle", "leistung", "q-fahrzeug", "q-fenster", "q-stueck"]);
const SKIP = new Set(["bot-field", "ip", "user_agent", "referrer", "datenschutz", "form-name", "mailversand"]);

const EMAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[a-z]{2,}$/i;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function value(v) {
  if (v == null || v === "") return null;
  if (Array.isArray(v)) return v.map(value).filter(Boolean).join(", ") || null;
  if (typeof v === "object") {
    if (v.url) return { url: v.url, name: v.filename || "Datei" };
    if (v.attached) return `${v.name} (im Anhang)`;
    return JSON.stringify(v);
  }
  return String(v);
}

// Schickt die Anfrage an WOW PRINT und dem Kunden eine Eingangsbestätigung.
// form: Formularname, data: Felder, attachments: Dateien für nodemailer,
// suspect: true = Spamverdacht (Betreff markiert, keine Kundenbestätigung).
// Gibt true zurück, wenn die Mail an WOW PRINT raus ist.
export async function sendMails({ form = "formular", data = {}, attachments = [], suspect = false }) {
  const env = process.env;
  if (!env.SMTP_HOST || !env.SMTP_PASS) {
    console.log("SMTP nicht eingerichtet – keine Mail verschickt.");
    return false;
  }
  const rows = [];
  for (const [key, raw] of Object.entries(data)) {
    if (SKIP.has(key)) continue;
    const v = value(raw);
    if (!v) continue;
    rows.push([LABELS[key] || key, v, key]);
  }
  const text = rows.map(([k, v]) => `${k}: ${typeof v === "object" ? `${v.name} – ${v.url}` : v}`).join("\n");
  const html = `<table cellpadding="6" style="font-family:Arial,sans-serif;font-size:14px;border-collapse:collapse">${rows
    .map(([k, v]) => `<tr><td style="vertical-align:top;color:#6d6b68"><b>${esc(k)}</b></td><td>${
      typeof v === "object" ? `<a href="${esc(v.url)}">${esc(v.name)}</a>` : esc(v).replace(/\n/g, "<br>")
    }</td></tr>`).join("")}</table>`;

  // Landingpages (Google Ads) heissen lp-sichtschutz, lp-tshirts, ...
  const base = form === "offerte" ? "Neue Offert-Anfrage"
    : form.startsWith("lp-") ? `Neue Offert-Anfrage (Landingpage ${form.slice(3)})`
    : "Neue Kontaktanfrage";
  const title = suspect ? `[Spamverdacht] ${base}` : base;
  const customerMail = [data.email, data.kontakt].map((v) => String(v || "").trim()).find((v) => EMAIL_RE.test(v));
  const port = Number(env.SMTP_PORT || 465);
  const user = env.SMTP_USER || "website@wow-print.ch";
  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST, port, secure: port === 465, auth: { user, pass: env.SMTP_PASS },
  });
  console.log(`Neue Anfrage: Formular ${form}, SMTP ${env.SMTP_HOST}:${port} als ${user}`);
  try {
    await transporter.sendMail({
    from: `"WOW PRINT Website" <${user}>`,
    to: env.MAIL_TO || "website@wow-print.ch",
    replyTo: customerMail,
    subject: `${title}${data.name ? " von " + data.name : ""}`,
    text: `${title} über wow-print.ch\n\n${suspect ? SUSPECT_TEXT + "\n\n" : ""}${text}`,
    html: `<p style="font-family:Arial,sans-serif"><b>${title}</b> über wow-print.ch</p>${suspect ? SUSPECT_HTML : ""}${html}`,
      attachments,
    });
    console.log("Mail an WOW PRINT verschickt.");
  } catch (err) {
    // Genaue Fehlermeldung ins Log, damit man sie in Netlify sieht.
    console.error("MAIL-FEHLER:", err.code || "", err.responseCode || "", err.command || "", err.message);
    return false;
  }

  // Eingangsbestätigung an den Kunden. Ein Fehler hier darf die Anfrage nicht
  // gefährden: die Mail an WOW PRINT ist oben schon raus.
  if (customerMail && !suspect && env.CONFIRM_MAIL !== "off") {
    try {
      const summary = rows.filter(([, , key]) => !SKIP_CUSTOMER.has(key));
      await transporter.sendMail({
        from: `"WOW PRINT" <${user}>`,
        to: customerMail,
        replyTo: env.MAIL_TO || "website@wow-print.ch",
        subject: "Danke für Ihre Anfrage – WOW PRINT",
        ...confirmation(data.name, summary),
      });
    } catch (err) {
      console.log("Bestätigungsmail an Kunden fehlgeschlagen:", err.message);
    }
  }
  return true;
}

const SUSPECT_TEXT = "Hinweis: Diese Anfrage sieht nach Spam aus (z. B. Links im Text). Bitte kurz prüfen, ob es eine echte Anfrage ist. Der Kunde hat keine Bestätigung bekommen.";
const SUSPECT_HTML = `<p style="font-family:Arial,sans-serif;background:#fff3cd;padding:10px;border-radius:6px">${SUSPECT_TEXT}</p>`;


// ---------- Bestätigungsmail an den Kunden ----------
const SITE = "https://wow-print.ch";
const PHONE = "079 937 60 87";
const TEL = "+41799376087";
const WHATSAPP = "https://wa.me/41799376087";
const PINK = "#F5BDBE";

function confirmation(name, summary) {
  const hello = name ? `Guten Tag ${String(name).trim()}` : "Guten Tag";
  const show = (v) => (typeof v === "object" ? v.name : v);

  const text = `${hello}

Vielen Dank für Ihre Anfrage bei WOW PRINT. Sie ist gut bei uns angekommen.
Wir schauen sie uns an und melden uns innert 2 Arbeitstagen bei Ihnen.

Ihre Angaben:
${summary.map(([k, v]) => `${k}: ${show(v)}`).join("\n")}

Fragen in der Zwischenzeit?
Telefon: ${PHONE}
WhatsApp: ${WHATSAPP}
E-Mail: info@wow-print.ch

Freundliche Grüsse
WOW PRINT
Löwengartenstrasse 6, 9400 Rorschach
Mo–Fr 09:00–12:00, 14:00–17:00
${SITE}

Diese Bestätigung wurde automatisch verschickt. Sie können direkt auf diese Mail antworten.`;

  const font = "font-family:Arial,Helvetica,sans-serif;";
  const rowsHtml = summary.map(([k, v]) => `<tr>
<td style="${font}font-size:13px;color:#6d6b68;padding:6px 12px 6px 0;vertical-align:top;white-space:nowrap">${esc(k)}</td>
<td style="${font}font-size:14px;color:#0a0a0b;padding:6px 0;vertical-align:top">${esc(show(v)).replace(/\n/g, "<br>")}</td></tr>`).join("");
  const btn = (href, label, bg, fg) => `<a href="${href}" style="${font}display:inline-block;background:${bg};color:${fg};text-decoration:none;font-weight:bold;font-size:14px;padding:12px 20px;border-radius:999px;margin:0 8px 8px 0">${label}</a>`;

  const html = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Danke für Ihre Anfrage</title></head>
<body style="margin:0;padding:0;background:#f7f4f0">
<div style="display:none;max-height:0;overflow:hidden">Ihre Anfrage ist angekommen. Wir melden uns innert 2 Arbeitstagen.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f4f0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:${PINK};padding:28px 32px">
<a href="${SITE}"><img src="${SITE}/assets/img/mail-logo.png" width="220" alt="WOW PRINT" style="display:block;border:0;width:220px;height:auto"></a>
</td></tr>
<tr><td style="padding:32px 32px 8px">
<h1 style="${font}font-size:28px;line-height:1.15;margin:0 0 16px;color:#0a0a0b;text-transform:uppercase;letter-spacing:-0.5px">Danke für Ihre Anfrage.</h1>
<p style="${font}font-size:16px;line-height:1.55;margin:0 0 12px;color:#0a0a0b">${esc(hello)}</p>
<p style="${font}font-size:16px;line-height:1.55;margin:0 0 12px;color:#0a0a0b">Ihre Anfrage ist gut bei uns angekommen. Wir schauen sie uns an und melden uns <b>innert 2&nbsp;Arbeitstagen</b> bei Ihnen.</p>
</td></tr>
${summary.length ? `<tr><td style="padding:8px 32px 8px">
<p style="${font}font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:#0a0a0b;margin:16px 0 4px">Ihre Angaben</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="border-top:1px solid #eee;width:100%">${rowsHtml}</table>
</td></tr>` : ""}
<tr><td style="padding:24px 32px 8px">
<p style="${font}font-size:16px;line-height:1.55;margin:0 0 14px;color:#0a0a0b">Fragen in der Zwischenzeit? Wir sind gerne für Sie da.</p>
${btn(`tel:${TEL}`, `Anrufen: ${PHONE}`, "#0a0a0b", "#ffffff")}${btn(WHATSAPP, "WhatsApp", PINK, "#0a0a0b")}
</td></tr>
<tr><td style="padding:16px 32px 32px">
<p style="${font}font-size:16px;line-height:1.55;margin:0;color:#0a0a0b">Freundliche Grüsse<br><b>WOW PRINT</b></p>
</td></tr>
<tr><td style="background:#0a0a0b;padding:20px 32px">
<p style="${font}font-size:12px;line-height:1.6;margin:0;color:#cfcac4">WOW PRINT · Löwengartenstrasse 6 · 9400 Rorschach<br>Mo–Fr 09:00–12:00, 14:00–17:00 · <a href="tel:${TEL}" style="color:${PINK};text-decoration:none">${PHONE}</a> · <a href="mailto:info@wow-print.ch" style="color:${PINK};text-decoration:none">info@wow-print.ch</a><br><a href="${SITE}" style="color:${PINK};text-decoration:none">wow-print.ch</a> · <a href="https://www.instagram.com/wow_print_ch/" style="color:${PINK};text-decoration:none">Instagram</a></p>
</td></tr>
</table>
<p style="${font}font-size:11px;color:#8a8580;margin:12px 0 0">Diese Bestätigung wurde automatisch verschickt. Sie können direkt auf diese Mail antworten.</p>
</td></tr></table></body></html>`;
  return { text, html };
}
