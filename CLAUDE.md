@AGENTS.md

## Prüfung durch Codex (nur für Claude)

Nach jeder Aufgabe, bei der sich Programmcode geändert hat, lässt du Codex prüfen, ohne dass der Besitzer
danach fragen muss. Reine Textänderungen und Fragen brauchen keine Prüfung.

1. Erst selbst prüfen (siehe „Prüfen“ in `AGENTS.md`), dann Codex starten. Das kann einige Minuten dauern:
   - noch nicht eingecheckt: `codex review --uncommitted`
   - schon eingecheckt: `codex review --base main`
2. Jeden Befund am Code nachvollziehen. Berechtigte Fehler beheben, unberechtigte kurz begründen.
3. Nach Korrekturen höchstens einmal erneut prüfen lassen, damit das Codex-Kontingent reicht.
4. Dem Besitzer in einfachen Worten berichten: was Codex gefunden hat, was behoben ist, was offen bleibt.

Fehlt Codex, ist es nicht angemeldet (`codex login status`) oder ist das Kontingent aufgebraucht: deutlich
sagen, dass die Prüfung **nicht** stattgefunden hat. Nie nach Passwörtern oder Schlüsseln im Chat fragen.
