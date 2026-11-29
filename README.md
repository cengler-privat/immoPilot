# ImmoPilot

Ultra-cleane, responsive Progressive Web App (PWA) im **Midnight Gold**-Design für **Android (unterwegs/Keller)** und **macOS / MacBook**, optimiert für **GitHub Pages** (`https://cengler-privat.github.io/immoPilot/`).

**Keine externe Datenbank (kein Supabase):** Datenhaltung erfolgt ausschließlich über **Google Sheets** (9 automatisch erstellte Tabellenblätter), **Google Drive** (`/ImmoPilot_Archiv/HAUS/...` & `/WHG-xxx/...`) via **Google Apps Script** sowie lokalen Offline-Cache (`localStorage` + `IndexedDB`).

## Highlights
- **Multi-Source Upload:** Kamera (Android `capture="environment"`), Lokale Datei (Android ohne `image/*`-Zwang), Google Fotos & Google Drive (Google Picker API) + Desktop Drag & Drop.
- **Zentraler KI-Hub:** Natürliche deutsche Befehle (Gemini JSON-Intent + Offline-Fallback), Gemini Vision Beleg- & Foto-OCR, Human-in-the-Loop **Zuordnungs-Karte** und lückenloses `KI_Protokoll` mit **1-Klick-Undo (`↩ Undo`)**.
- **Gesamthaus (`HAUS`) & Objekte:** Zentrale `🏢 Haus-Akte` + `📁 Akte` je Wohnung, strikte Trennung von Wohnungen & Mietern (inkl. historischer Vormieter), Kontakte & Aktivitäten mit `tel:`/`mailto:`-Links.
- **Nebenkostenabrechnung & Anlage V:** HV-OCR mit strikter Trennung **BetrKV umlagefähig vs. Eigentümer**, Wasserverbrauch (`m³` & `€`) ohne Zählerstand-Zwang, Vorjahresvergleich, zeitanteilige Berechnung, helle DIN-A4-Brief-/Druckvorschau (`window.print()`) sowie Anlage-V-Übersicht inkl. CSV-Export.
- **Internes Stromzähler-Modul (exklusiv Eigentümer):** Digital OBIS `1.8.1`/`1.8.2` (inkl. PIN) & Drehstrom Analog, GPS-Erfassung, KI-Zählerfoto-Scan – **niemals** in der Mieterabrechnung.
- **Schwebender `✦ KI-Helfer`:** Live-Bestandszugriff + Fachwissen zu Mietrecht, BetrKV & Anlage V.

## Lokale Entwicklung
```bash
npm install
npm run dev
```

## Build & Deployment
```bash
npm run build
```
Push auf `main` baut und deployt automatisch über `.github/workflows/deploy.yml` auf GitHub Pages (`https://cengler-privat.github.io/immoPilot/`).

## Google Backend & API-Keys
Siehe [`docs/google-apps-script.gs`](docs/google-apps-script.gs) und [`.env.example`](.env.example). Alle Keys lassen sich alternativ direkt in der App unter **Einstellungen** (lokal im Browser) speichern.
