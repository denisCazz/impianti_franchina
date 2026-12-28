# Impianti Franchina

## Accessi e ruoli (deciso dal proprietario, dicembre 2026)

- **admin** vede e fa tutto. Utente e password admin restano quelli attuali: non cambiarli senza richiesta.
- L'admin principale entra con password e codice a 6 cifre del telefono (`ADMIN_TOTP`, stesso valore in tutte le app, `src/lib/codice.ts`);
  la sua sessione dura 7 giorni. Tutti gli altri entrano come prima, senza codice. Dalla dashboard del sito il codice non si ripete.
- **operatore** consulta soltanto; può scrivere solo note e interventi, e vede solo le società
  abilitate dall'admin (stesso modello dell'app Mezzi).
- Persone, ruoli e società si gestiscono in `/persone` (solo admin).
- L'admin sceglie in Accessi i moduli che ogni operatore vede (`users.moduli`, elenco in `src/lib/ruoli.ts`). NULL = tutti.
  I dati di un modulo negato non escono dal server, file compresi. La scheda di base si vede sempre.
- I permessi si controllano sul server in ogni pagina, azione e API: nascondere un pulsante non basta.
- Ruolo e stato si leggono dal database a ogni richiesta: una sospensione vale subito.
- L'admin entra anche dalla dashboard del sito Franchina: token firmato con `INTEGRAZIONE_TOKEN`
  (stesso valore nel sito), valido un minuto e una sola volta, verificato in `src/lib/sso.ts`.
  Il token può contenere la pagina da aprire (`vai`): solo un percorso di questa app.
- La dashboard del sito legge numeri e manutenzioni e verifiche in scadenza da `/api/integrazioni/riepilogo`
  (sola lettura, stesso token). Il formato è uguale in tutte le app: se cambia, cambiarlo anche in `sito-franchina/riepilogo.js`.

## Assistente (messaggi e vocali)

- La chat sta nel repo `assistente-gestionale`, uguale per tutte le app. Qui ci sono solo gli strumenti
  sugli impianti (`src/lib/assistente.ts`), chiamati dal servizio con `ASSISTENTE_TOKEN`.
- È riservato agli admin. Chi aggiunge un campo o una sezione all'impianto aggiorna anche gli strumenti.

## Accesso unico (repo `accessi-franchina`)

- Le persone collegate (`users.accessi_id`) si gestiscono in Accessi: nome, ruolo, società e sospensione arrivano
  da lì (`src/lib/accessi.ts`, `/api/accessi`, protetto da `ACCESSI_TOKEN`). In `/persone` si possono solo scollegare.
- I permessi si controllano sempre qui, a ogni richiesta. Accessi non vede e non modifica l'admin principale.
- Gli account si collegano, non si ricreano. Il login locale resta finché tutti entrano da Accessi.
