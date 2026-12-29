/* Formulare: Beim Absenden zuerst die Mail über die eigene Netlify-Funktion
   verschicken (inkl. Dateien), danach das Formular normal an Netlify Forms
   senden. So kommt die Mail auch, wenn Netlifys Spamfilter die Anfrage
   aussortiert. Klappt der Versand nicht, schickt Netlify die Mail danach selbst
   (verstecktes Feld «mailversand»). */
(function () {
  var FN = '/.netlify/functions/anfrage';
  var MAX = 4.5 * 1024 * 1024;
  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (!f || !f.matches || !f.matches('form[data-netlify]') || e.defaultPrevented || f._wpSent) return;
    var flag = f.querySelector('input[name="mailversand"]');
    if (!flag || !window.fetch || !window.FormData) return;
    e.preventDefault();
    var btn = f.querySelector('[type=submit]');
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }

    var src = new FormData(f), fd = new FormData(), size = 0;
    src.forEach(function (v, k) {
      if (typeof v === 'object' && v && 'size' in v) {
        if (!v.size) return;
        size += v.size;
        if (size > MAX) { fd.append(k, v.name + ' (zu gross für die Mail, siehe Netlify Formulare)'); return; }
      }
      fd.append(k, v);
    });
    fd.set('form-name', f.getAttribute('name'));

    var done = false;
    function go(ok) {
      if (done) return;
      done = true;
      flag.value = ok ? 'ok' : 'fehlt';
      f._wpSent = true;
      if (btn) btn.disabled = false;
      HTMLFormElement.prototype.submit.call(f);
    }
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); go(false); }, 15000);
    fetch(FN, { method: 'POST', body: fd, signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { clearTimeout(timer); go(!!(j && j.ok)); })
      .catch(function () { clearTimeout(timer); go(false); });
  });
})();
