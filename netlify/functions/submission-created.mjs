// Wird von Netlify bei jeder neuen, NICHT als Spam markierten Formular-Anfrage
// aufgerufen. Normalerweise hat der Browser die Mail schon über
// netlify/functions/anfrage.mjs verschickt (Feld «mailversand» = ok). Dann
// passiert hier nichts. Sonst (kein JavaScript, Fehler, Zeitüberschreitung)
// wird die Mail hier verschickt, mit Links zu den hochgeladenen Dateien.
import { sendMails } from "../lib/mail.mjs";

export const handler = async (event) => {
  const { payload } = JSON.parse(event.body || "{}");
  const form = payload?.form_name || "formular";
  const data = payload?.data || {};
  if (data.mailversand === "ok") {
    console.log(`Formular ${form}: Mail wurde schon vom Browser aus verschickt.`);
    return { statusCode: 200, body: "already sent" };
  }
  const ok = await sendMails({ form, data });
  return ok ? { statusCode: 200, body: "ok" } : { statusCode: 500, body: "mail failed" };
};
