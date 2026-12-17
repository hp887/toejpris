# Tøjpris

En personlig app (PWA), der følger priserne på dit favorit-tøj på tværs af webshops og viser:

- **laveste pris lige nu** og hvilken butik der har den
- **laveste pris set** og hvornår
- **prisudvikling** over tid (graf pr. butik og ændring over 30 dage)
- **favoritmærker**, hvor dine fulgte produkter fra mærket vises billigste først

Den virker på mobilen og kan lægges på hjemmeskærmen ("Føj til hjemmeskærm" i Safari eller Chrome).

## Sådan virker den

Du indsætter et link til et produkt. Serveren henter siden, læser prisen fra de strukturerede data, som butikkerne selv lægger på siden til Google (schema.org JSON-LD eller meta-tags), og gemmer den. Samme vare i en anden butik tilføjes som endnu et link på produktet. Priserne tjekkes automatisk hver 12. time, én side ad gangen med pauser imellem.

Testet 17. december 2026 (fra en almindelig browser):

| Butik | Hvor prisen findes |
|---|---|
| Zalando | JSON-LD `ProductGroup` med en pris pr. størrelse |
| ASOS | Indlejret JSON (`productPrice.current.value`); JSON-LD har ingen pris |
| Trendhim | JSON-LD `Product` |
| Boozt | JSON-LD `Product` og `og:price:amount` |
| Miinto | `product:price:amount` meta-tag |
| Revolve | JSON-LD `Product` (valuta afhænger af land) |

Det er **ikke** testet, om butikkerne blokerer forespørgsler fra en server. Kør `npm run check -- <link>` for at se, om et bestemt link virker fra din maskine.

> **Bemærk:** Appen er tænkt som et personligt værktøj med få produkter og lav frekvens. Automatisk hentning af priser strider sandsynligvis mod flere butikkers vilkår. Gør den ikke offentlig, og brug butikkernes affiliate-produktfeeds, hvis den skal bruges af andre.

## Kom i gang

Kræver Node.js 22.13 eller nyere. Ingen andre afhængigheder.

```bash
npm start            # starter på http://localhost:3000
npm test             # kører testene
npm run check -- https://www.boozt.com/dk/da/...   # tjek om en side kan læses
```

### Indstillinger (miljøvariabler)

| Variabel | Standard | Betydning |
|---|---|---|
| `PORT` | `3000` | Port |
| `DB_FILE` | `./data/toejpris.db` | SQLite-databasen |
| `REFRESH_HOURS` | `12` | Hvor ofte priserne tjekkes |
| `FETCH_DELAY_MS` | `4000` | Pause mellem forespørgsler (plus tilfældigt tillæg) |
| `APP_PASSWORD` | tom | Sæt den, hvis appen ligger på nettet. Så kræves login (brugernavn er ligegyldigt) |

### Brug på mobilen

Serveren skal køre et sted, som telefonen kan nå:

- **Hjemme:** Kør den på din computer og åbn `http://<computerens-ip>:3000` på telefonen på samme wifi. Bemærk: "Føj til hjemmeskærm" som rigtig app kræver https.
- **Overalt:** Læg den på en lille server med disk (fx Fly.io, Railway eller en Raspberry Pi bag Tailscale) og sæt `APP_PASSWORD`.

## Opbygning

```
server.js          HTTP-server, API og planlagt opdatering
src/extract.js     finder pris, navn, mærke og billede i HTML
src/fetcher.js     henter produktsiden
src/db.js          SQLite (node:sqlite): produkter, butikstilbud, prishistorik, mærker
src/shops.js       kendte butikker og deres farver
public/            PWA'en (HTML, CSS, JS, service worker, manifest)
test/              tests (node --test)
```

## Næste skridt

- Affiliate-produktfeeds (Awin, CJ, impact.com, Adtraction m.fl.), så mærke-favoritter kan finde nye produkter, og samme vare kan matches på tværs af butikker via EAN.
- Besked ved prisfald (web push).
