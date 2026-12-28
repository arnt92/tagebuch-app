# Symptomtagebuch: Hinweise für Claude und Codex

Gemeinsame Arbeitsgrundlage. Vor jeder Aufgabe lesen, danach „Stand“ und „Offene Punkte“ aktualisieren.
Antworten, Texte in der App, Kommentare und Commit-Nachrichten auf Deutsch.

## Dieses Repository ist öffentlich

- Niemals Tagebucheinträge, Sicherungen, Berichte, Fotos, echte Medikamentenlisten, Passwörter oder
  Zugangsschlüssel einchecken, auch nicht als Testdaten oder hier in dieser Datei.
- Testdaten sind immer erfunden.
- Die Daten liegen in einem getrennten, privaten Repository. Darauf wird beim Programmieren nicht zugegriffen.

## Aufbau

| Datei | Inhalt |
|---|---|
| `core.js` | Datenmodell, Zusammenführen, Packungstext, Verschlüsselung, GitHub-Abgleich, PDF; ohne Bezug zur Oberfläche |
| `app.js` | Oberfläche |
| `style.css` | Gestaltung |
| `sw.js` | Offline-Nutzung |
| `ocr/` | mitgelieferte Texterkennung (Tesseract.js), nicht von Hand ändern |

Reines HTML, CSS und JavaScript: kein Bauschritt, keine Abhängigkeiten zur Laufzeit.

## Regeln

- **Daten dürfen nie verloren gehen.** Bereits gespeicherte Stände müssen lesbar bleiben. Neue Felder in
  `Core.clean` aufnehmen, sonst fallen sie beim Laden weg.
- Beim Abgleich gewinnt je Tag der zuletzt geänderte Stand. `at`, `metricsAt` und `medsAt` bei Änderungen
  richtig setzen.
- Das Format der verschlüsselten Datei nur mit einem Weg für alte Dateien ändern.
- Eingaben vor dem Einsetzen in HTML mit `esc()` behandeln.
- Die Content-Security-Policy in `index.html` nicht lockern: keine fremden Server, kein Inline-Skript,
  kein Inline-Stil.
- Beim Lesen von Packungen nichts raten. Unsichere Mengen bleiben leer oder werden markiert.
- Neue Dateien in `sw.js` unter `FILES` eintragen. Bei Änderungen in `ocr/` den Namen `OCR` hochzählen.
- Die App muss auf dem iPhone in Safari und offline funktionieren.

## Prüfen

```sh
for f in core.js app.js sw.js; do node --check "$f"; done
python3 -m http.server 8000   # Vorschau im Browser
```

Automatische Tests gibt es noch nicht. Nach Änderungen die betroffene Funktion in der Vorschau ausprobieren
und ehrlich dazuschreiben, was nicht geprüft wurde.

## Zusammenarbeit

- Nie direkt auf `main` arbeiten, sondern je Aufgabe in einem eigenen Branch. Zusammengeführt wird erst nach
  Zustimmung des Besitzers.
- Zu einer Zeit ändert nur einer den Code. Der andere prüft und meldet Befunde mit Datei und Zeile.
- Befunde nicht ungeprüft übernehmen, sondern am Code nachvollziehen.

## Stand

- Einträge, Verlauf, Medikamente mit Erfassung per Foto, PDF-Bericht, Sicherung und verschlüsselter Abgleich
  sind vorhanden.
- Codespace mit Claude Code und Codex ist vorbereitet (`.devcontainer/`). Claude lässt Codeänderungen von Codex
  prüfen (Ablauf in `CLAUDE.md`).

## Offene Punkte

- Automatische Tests für `core.js` (Laden alter Stände, Zusammenführen, Ver- und Entschlüsseln)
