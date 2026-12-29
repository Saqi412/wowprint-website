// Wird direkt vom Browser beim Absenden eines Formulars aufgerufen, bevor das
// Formular normal an Netlify Forms geht. So kommt die Mail auch dann, wenn
// Netlifys Spamfilter die Anfrage aussortiert. Verdächtige Anfragen (Links,
// fremde Schriftzeichen) kommen mit «[Spamverdacht]» im Betreff und ohne
// Bestätigung an den Kunden. Ausgefülltes Honeypot-Feld = Bot: keine Mail.
import { sendMails } from "../lib/mail.mjs";

const FORMS = /^(kontakt|offerte|lp-[a-z0-9-]+)$/;
const MAX_ATTACH = 4.5 * 1024 * 1024;
const json = (statusCode, obj) => ({ statusCode, headers: { "content-type": "application/json" }, body: JSON.stringify(obj) });

export const handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { ok: false });
  let fd;
  try {
    const body = event.isBase64Encoded ? Buffer.from(event.body || "", "base64") : event.body || "";
    const ct = event.headers["content-type"] || event.headers["Content-Type"] || "";
    fd = await new Request("https://wow-print.ch/", { method: "POST", headers: { "content-type": ct }, body }).formData();
  } catch (err) {
    console.log("Formular nicht lesbar:", err.message);
    return json(400, { ok: false });
  }
  const form = String(fd.get("form-name") || "");
  if (!FORMS.test(form)) return json(400, { ok: false });
  if (String(fd.get("bot-field") || "").trim()) {
    console.log(`Formular ${form}: Honeypot ausgefüllt, keine Mail.`);
    return json(200, { ok: true });
  }

  const data = {};
  const attachments = [];
  let size = 0;
  for (const [key, val] of fd.entries()) {
    if (typeof val === "string") {
      data[key] = data[key] ? `${data[key]}, ${val}` : val;
    } else if (val && val.size > 0) {
      size += val.size;
      if (size > MAX_ATTACH) { data[key] = `${val.name} (zu gross für die Mail, siehe Netlify Formulare)`; continue; }
      attachments.push({ filename: val.name, content: Buffer.from(await val.arrayBuffer()), contentType: val.type || undefined });
      data[key] = { name: val.name, attached: true };
    }
  }

  const text = Object.entries(data).filter(([, v]) => typeof v === "string").map(([, v]) => v).join(" ");
  const suspect = /https?:\/\/|www\.|\[url|<a\s/i.test(text) || /[\u0400-\u04FF\u0600-\u06FF\u3040-\u30FF\u4E00-\u9FFF]/.test(text);

  const ok = await sendMails({ form, data, attachments, suspect });
  return json(ok ? 200 : 502, { ok });
};
