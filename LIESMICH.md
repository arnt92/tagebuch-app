# Symptomtagebuch

Eigenständige Web-App für iPhone und Computer. Sie braucht weder Claude noch einen eigenen Server.

## Ausprobieren
`index.html` doppelklicken. Für die Nutzung auf dem iPhone muss der Ordner über https erreichbar sein, zum Beispiel mit GitHub Pages.

## Wo liegen die Daten?
- Im Browser des jeweiligen Geräts, nicht in diesem Ordner.
- Freiwillig zusätzlich verschlüsselt in einem privaten GitHub-Repository (Einrichtung unter „Mehr“).
- Als Datei über „Sicherung erstellen“ (unverschlüsselt).

Das Repository für die Daten muss ein anderes sein als das für die App. Sicherungen und Berichte gehören nicht in diesen Ordner.

## Aufbau
- `core.js`: Datenmodell, Verschlüsselung, Abgleich, PDF
- `app.js`: Oberfläche
- `style.css`: Gestaltung
- `sw.js`: Offline-Nutzung. Kommt eine Datei hinzu, hier in `FILES` eintragen.

- `ocr/`: Texterkennung Tesseract.js 7.0.0 mit deutschem Sprachmodell (Apache-2.0). Sie läuft auf dem Gerät, Fotos werden nicht hochgeladen. Bei einem Update den Namen `OCR` in `sw.js` hochzählen.

Es gibt keinen Bauschritt.
