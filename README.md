# Impianti aziendali · Franchina

Registro degli impianti delle aziende Franchina (biogas, fotovoltaico, elettrici, termici,
stoccaggio ed essiccazione, irrigazione…), nato come copia dell'app Mezzi.

Per ogni impianto: scheda tecnica (matricola, costruttore, modello, potenza, ubicazione,
ditta manutentrice, contratto), scadenze di manutenzione, verifica periodica e certificazioni,
note, interventi, documenti, foto e fatture con estrazione automatica.

## Avvio

Copia `.env.example` in `.env` e compila le variabili (database Postgres dedicato: le tabelle
si creano da sole al primo avvio), poi:

```
npm install
npm run dev     # http://localhost:3016
```

In produzione: `Dockerfile` (Next.js standalone, porta 3000, upload in `/data/uploads`).
