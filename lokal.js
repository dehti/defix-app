/* DeFiX Web-App: ersetzt den Python-Server. Alles bleibt auf diesem Gerät (localStorage);
   nur der zu prüfende Text und der API-Key gehen direkt an api.openai.com.
   KI (Prompts, Schemas, Preise) kommt aus ki.js, erzeugt von build.py aus app/prompts.py. */
(() => {
  const DATEN = "defix-daten", KEY = "defix-key", GK = "Groß-/Kleinschreibung";
  const ABSTAENDE = [0, 1, 3, 7, 14, 30];
  const LEER = () => ({ version: 1, naechste: 1, pruefungen: [], fehler: [], uebungen: [], lernplan: {}, erklaerungen: {}, nutzung: [],
    settings: { model: "gpt-4.1-mini", default_mode: "grammar", gross_klein_ignorieren: true, woerterbuch: [] } });

  const zwei = (n) => String(n).padStart(2, "0");
  const tag = (d = new Date()) => `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
  const jetzt = () => { const d = new Date(); return `${tag(d)}T${zwei(d.getHours())}:${zwei(d.getMinutes())}:${zwei(d.getSeconds())}`; };
  const plus = (n, d = new Date()) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); return tag(x); };
  const schl = (a, b) => a.trim().toLowerCase() + "\u0001" + b.trim().toLowerCase();
  const summe = (l, f) => l.reduce((s, x) => s + f(x), 0);

  function laden() {
    const roh = localStorage.getItem(DATEN);
    if (!roh) return LEER();
    const d = JSON.parse(roh), l = LEER();          // kaputte Daten nie still überschreiben: Fehler geht nach oben
    return { ...l, ...d, settings: { ...l.settings, ...d.settings } };
  }
  function sichern(d) {
    try { localStorage.setItem(DATEN, JSON.stringify(d)); }
    catch { throw new Error("Der Speicher ist voll. Mach unter „Mehr“ eine Sicherung."); }
  }

  function gruppen(liste) {
    const m = new Map();
    liste.forEach((f) => {
      const k = schl(f.falsch, f.richtig), g = m.get(k);
      if (g) { g.anzahl++; if (f.zeit > g.zuletzt) g.zuletzt = f.zeit; }
      else m.set(k, { falsch: f.falsch, richtig: f.richtig, kategorie: f.kategorie, regel: f.regel, anzahl: 1, zuletzt: f.zeit });
    });
    return [...m.values()].sort((a, b) => b.anzahl - a.anzahl || b.zuletzt.localeCompare(a.zuletzt));
  }
  function arten(liste) {
    const m = new Map();
    liste.forEach((f) => m.set(f.kategorie, (m.get(f.kategorie) || 0) + 1));
    return [...m].map(([kategorie, anzahl]) => ({ kategorie, anzahl, gesamt: anzahl })).sort((a, b) => b.anzahl - a.anzahl);
  }
  const sichtbar = (d) => d.settings.gross_klein_ignorieren
    ? d.fehler.filter((f) => f.kategorie !== GK && f.falsch.toLowerCase() !== f.richtig.toLowerCase()) : d.fehler;

  function auswahl(d, anzahl, kategorie) {
    const heute = tag();
    const erg = new Map();
    d.uebungen.forEach((u) => { const k = schl(u.falsch, u.richtig), e = erg.get(k) || [0, 0]; e[u.korrekt ? 0 : 1]++; erg.set(k, e); });
    const l = gruppen(sichtbar(d).filter((f) => f.kategorie !== "Stil" && f.falsch.toLowerCase() !== f.richtig.toLowerCase()
      && (!kategorie || f.kategorie === kategorie)));
    l.forEach((k) => {
      const p = d.lernplan[schl(k.falsch, k.richtig)] || { stufe: 0, faellig: heute };
      const [ok, nok] = erg.get(schl(k.falsch, k.richtig)) || [0, 0];
      const alter = (Date.now() - new Date(k.zuletzt)) / 864e5;
      k.faellig = p.faellig <= heute; k.sicher = ok - nok >= 3;
      k.gewicht = k.anzahl * 2 + Math.max(0, 30 - alter) / 10 + nok * 1.5 - ok + Math.random() * 3;
    });
    l.sort((a, b) => b.faellig - a.faellig || a.sicher - b.sicher || b.gewicht - a.gewicht);
    const raus = l.slice(0, anzahl);
    for (let i = raus.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [raus[i], raus[j]] = [raus[j], raus[i]]; }
    return raus;
  }

  function heute(d) {
    const h = tag(), wt = (new Date().getDay() + 6) % 7, montag = plus(-wt), vor = plus(-wt - 7);
    const f = sichtbar(d).filter((x) => x.kategorie !== "Stil"), t = (x) => x.zeit.slice(0, 10);
    const woche = f.filter((x) => t(x) >= montag);
    const aktiv = new Set([...d.pruefungen, ...d.uebungen].map(t));
    let n = aktiv.has(h) ? 0 : -1, serie = 0;
    while (aktiv.has(plus(n))) { serie++; n--; }
    return {
      fehler_heute: f.filter((x) => t(x) === h).length, pruefungen_heute: d.pruefungen.filter((x) => t(x) === h).length,
      geuebt_heute: d.uebungen.filter((x) => t(x) === h).length, serie,
      faellig: auswahl(d, 1e9).filter((k) => k.faellig).length,
      woche: woche.length, vorwoche: f.filter((x) => t(x) >= vor && t(x) < montag).length,
      top_arten: arten(woche).slice(0, 4), top_fehler: gruppen(woche).slice(0, 3),
    };
  }

  function statistik(d, kategorie) {
    const f = sichtbar(d), ab = plus(-29), t = (x) => x.zeit.slice(0, 10);
    const verlauf = Array.from({ length: 30 }, (_, i) => ({ tag: plus(i - 29), pruefungen: 0, fehler: 0 }));
    const nach = new Map(verlauf.map((v) => [v.tag, v]));
    d.pruefungen.forEach((x) => { const v = nach.get(t(x)); if (v) v.pruefungen++; });
    f.forEach((x) => { const v = nach.get(t(x)); if (v) v.fehler++; });
    return {
      gesamt_pruefungen: d.pruefungen.length, gesamt_fehler: f.length,
      fehler_30: f.filter((x) => t(x) >= ab).length, pruefungen_30: d.pruefungen.filter((x) => t(x) >= ab).length,
      geuebt: d.uebungen.length, geuebt_richtig: d.uebungen.filter((u) => u.korrekt).length,
      kategorien: arten(f), wiederholt: gruppen(f.filter((x) => x.kategorie !== "Stil")).filter((x) => x.anzahl > 1).slice(0, 15),
      letzte: f.filter((x) => !kategorie || x.kategorie === kategorie).slice(-100).reverse(), verlauf,
    };
  }

  /* ---------- KI ---------- */
  async function ki(system, text, schema, name) {
    const key = localStorage.getItem(KEY);
    if (!key) throw new Error("Trag zuerst unter „Mehr“ deinen OpenAI-API-Key ein.");
    const modell = laden().settings.model;
    let r;
    try {
      r = await fetch("https://api.openai.com/v1/responses", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
        body: JSON.stringify({ model: modell, store: false,
          input: [{ role: "system", content: system }, { role: "user", content: text }],
          text: { format: { type: "json_schema", name, schema, strict: true } } }),
        signal: AbortSignal.timeout(60000),
      });
    } catch { throw new Error("Keine Verbindung zu OpenAI. Prüfe deine Internetverbindung."); }
    const a = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(
      r.status === 401 ? "Der API-Key ist ungültig. Prüfe ihn unter „Mehr“." :
      r.status === 429 ? "Limit erreicht oder kein Guthaben mehr. Prüfe dein OpenAI-Konto." :
      r.status === 404 ? `Das Modell „${modell}“ ist nicht verfügbar. Wähle ein anderes.` :
      (a.error && a.error.message) || `OpenAI meldet Fehler ${r.status}.`);
    if (a.usage) {
      const d = laden(); d.nutzung.push({ zeit: jetzt(), modell, ein: a.usage.input_tokens || 0, aus: a.usage.output_tokens || 0 });
      try { sichern(d); } catch { /* darf die Korrektur nicht stören */ }
    }
    const roh = (a.output || []).flatMap((o) => o.content || []).filter((c) => c.type === "output_text").map((c) => c.text).join("");
    try { return JSON.parse(roh); } catch { throw new Error("Die KI hat keine brauchbare Antwort geliefert. Versuch es noch einmal."); }
  }

  async function pruefen({ text = "", mode }) {
    text = text.trim();
    if (!text) throw new Error("Füge zuerst einen Text ein.");
    if (text.length > 20000) throw new Error("Der Text ist zu lang (höchstens 20.000 Zeichen).");
    if (!KI.prompts[mode]) mode = "grammar";
    const s = laden().settings, wb = s.woerterbuch, ohne = KI.ohne_fehler.includes(mode);
    const system = KI.prompts[mode] + (ohne ? KI.nur_ergebnis : KI.fehler) + (wb.length ? KI.woerterbuch + wb.join(", ") : "")
      + (!ohne && s.gross_klein_ignorieren ? KI.gross_klein : "");
    const a = await ki(system, text, KI.schema, "korrektur");
    const result = (a.result || "").trim();
    if (!result) throw new Error("Die KI hat keinen Text geliefert. Versuch es noch einmal.");
    if (ohne) return { result, fehler: [] };
    const klein = new Set(wb.map((w) => w.toLowerCase()));
    const fehler = (a.fehler || []).map((f) => ({ ...f, falsch: (f.falsch || "").trim(), richtig: (f.richtig || "").trim() }))
      .filter((f) => f.falsch && f.falsch !== f.richtig && !klein.has(f.falsch.toLowerCase())
        && !(s.gross_klein_ignorieren && f.falsch.toLowerCase() === f.richtig.toLowerCase()));
    const d = laden(), zeit = jetzt();
    d.pruefungen.push({ zeit, modus: mode });
    fehler.forEach((f) => d.fehler.push({ id: d.naechste++, zeit, kategorie: f.kategorie, falsch: f.falsch, richtig: f.richtig, regel: f.regel }));
    try { sichern(d); } catch (e) { setTimeout(() => toast(e.message), 0); }
    return { result, fehler };
  }

  async function erklaeren({ falsch, richtig, kategorie = "", regel = "" }) {
    const k = schl(falsch, richtig), da = laden().erklaerungen[k];
    if (da) return da;
    const e = await ki(KI.erklaer_prompt, `Falsch: ${falsch}\nRichtig: ${richtig}\nFehlerart: ${kategorie}\nKurze Regel: ${regel}`, KI.erklaer_schema, "erklaerung");
    e.beispiele = (e.beispiele || []).filter((b) => b.trim()).slice(0, 2);
    const d = laden(); d.erklaerungen[k] = e; try { sichern(d); } catch { /* nur Zwischenspeicher */ }
    return e;
  }

  function einstellungen(d) {
    const start = tag().slice(0, 7), n = d.nutzung.filter((x) => x.zeit.startsWith(start));
    return { ...d.settings, modelle: KI.modelle, api_key: !!localStorage.getItem(KEY),
      kosten: { anfragen: n.length, unbekannt: [...new Set(n.map((x) => x.modell).filter((m) => !KI.preise[m]))],
        usd: summe(n, (x) => { const p = KI.preise[x.modell]; return p ? (x.ein * p[0] + x.aus * p[1]) / 1e6 : 0; }) } };
  }
  const saubereWoerter = (l) => {
    const g = new Set();
    return l.map((w) => String(w).trim()).filter((w) => w && w.length <= 60 && !g.has(w.toLowerCase()) && g.add(w.toLowerCase())).slice(0, 500);
  };

  window.DEFIX_LOKAL = async (url, opt = {}) => {
    const u = new URL(url, "https://x"), m = opt.method || "GET", b = opt.body ? JSON.parse(opt.body) : {}, p = u.pathname;
    if (p === "/api/check") return pruefen(b);
    if (p === "/api/erklaeren") return erklaeren(b);
    const d = laden();
    if (p === "/api/heute") return heute(d);
    if (p === "/api/stats") return statistik(d, u.searchParams.get("kategorie"));
    if (p === "/api/ueben" && m === "GET") return auswahl(d, Number(u.searchParams.get("anzahl")) || 10, u.searchParams.get("kategorie"));
    if (p === "/api/ueben") {
      const k = schl(b.falsch, b.richtig), alt = d.lernplan[k] ? d.lernplan[k].stufe : 0;
      const stufe = b.korrekt ? Math.min(alt + 1, ABSTAENDE.length - 1) : 0;
      d.uebungen.push({ zeit: jetzt(), falsch: b.falsch, richtig: b.richtig, korrekt: !!b.korrekt });
      d.lernplan[k] = { stufe, faellig: plus(ABSTAENDE[stufe]) };
    } else if (p.startsWith("/api/fehler/")) d.fehler = d.fehler.filter((f) => f.id !== Number(p.split("/").pop()));
    else if (p === "/api/woerterbuch") d.settings.woerterbuch = saubereWoerter([...d.settings.woerterbuch, b.wort]);
    else if (p === "/api/settings" && m === "GET") return einstellungen(d);
    else if (p === "/api/settings") {
      d.settings = { ...d.settings, model: b.model || d.settings.model, gross_klein_ignorieren: !!b.gross_klein_ignorieren, woerterbuch: saubereWoerter(b.woerterbuch || []) };
      const k = document.getElementById("apiKey").value.replace(/^Bearer\s+/i, "").trim();
      if (k) {
        if (!/^sk-[\w-]{20,}$/.test(k)) throw new Error("Das sieht nicht wie ein OpenAI-Key aus (er beginnt mit sk-).");
        localStorage.setItem(KEY, k); document.getElementById("apiKey").value = "";
      }
    } else throw new Error("Unbekannte Funktion: " + p);
    sichern(d);
    return { ok: true };
  };

  /* ---------- Knöpfe, die es nur in der Web-App gibt ---------- */
  document.addEventListener("DOMContentLoaded", () => {
    const $ = (id) => document.getElementById(id);
    $("einfuegen").addEventListener("click", async () => {
      try {
        const t = await navigator.clipboard.readText();
        if (!t.trim()) { toast("Die Zwischenablage ist leer"); return; }
        $("eingabe").value = t; $("eingabe").dispatchEvent(new Event("input"));
      } catch { $("eingabe").focus(); toast("Lange ins Feld tippen und „Einsetzen“ wählen"); }
    });
    $("keyWeg").addEventListener("click", () => {
      if (!localStorage.getItem(KEY)) { toast("Es ist kein Key gespeichert"); return; }
      localStorage.removeItem(KEY); toast("Key von diesem Gerät gelöscht"); ladeEinstellungen();
    });
    $("sichern").addEventListener("click", async () => {
      const inhalt = localStorage.getItem(DATEN) || JSON.stringify(LEER());   // ohne API-Key
      const datei = new File([inhalt], `DeFiX-Sicherung-${tag()}.json`, { type: "application/json" });
      try {
        if (navigator.canShare && navigator.canShare({ files: [datei] })) { await navigator.share({ files: [datei] }); return; }
      } catch (e) { if (e.name === "AbortError") return; }
      const a = document.createElement("a"); a.href = URL.createObjectURL(datei); a.download = datei.name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    });
    let neu = null;
    $("einspielen").addEventListener("change", async (e) => {
      const f = e.target.files[0]; e.target.value = ""; if (!f) return;
      try {
        const d = JSON.parse(await f.text());
        const text = (x, ...k) => x && typeof x === "object" && k.every((n) => typeof x[n] === "string");
        const ok = d && d.version === 1 && Number.isInteger(d.naechste) && Array.isArray(d.fehler) && Array.isArray(d.pruefungen) && Array.isArray(d.uebungen)
          && d.fehler.every((x) => text(x, "zeit", "falsch", "richtig", "kategorie", "regel")) && d.pruefungen.every((x) => text(x, "zeit"))
          && d.uebungen.every((x) => text(x, "zeit", "falsch", "richtig"));
        if (!ok) throw 0;
        neu = d; $("einspielFrage").hidden = false;
        $("einspielText").textContent = `Sicherung mit ${d.fehler.length} Fehlern einspielen? Sie ersetzt die ${laden().fehler.length} Fehler auf diesem Gerät.`;
      } catch { neu = null; $("einspielFrage").hidden = true; toast("Das ist keine DeFiX-Sicherung"); }
    });
    $("einspielJa").addEventListener("click", () => {
      try { sichern(neu); $("einspielFrage").hidden = true; toast("Sicherung eingespielt"); ladeEinstellungen(); } catch (e) { toast(e.message); }
    });
    $("einspielNein").addEventListener("click", () => { neu = null; $("einspielFrage").hidden = true; });
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  });
})();
