# Impianti Franchina

## Accessi e ruoli (deciso dal proprietario, dicembre 2026)

- **admin** vede e fa tutto. Utente e password admin restano quelli attuali: non cambiarli senza richiesta.
- **operatore** consulta soltanto; può scrivere solo note e interventi, e vede solo le società
  abilitate dall'admin (stesso modello dell'app Mezzi).
- Persone, ruoli e società si gestiscono in `/persone` (solo admin).
- I permessi si controllano sul server in ogni pagina, azione e API: nascondere un pulsante non basta.
- Ruolo e stato si leggono dal database a ogni richiesta: una sospensione vale subito.
- L'admin entra anche dalla dashboard del sito Franchina: token firmato con `INTEGRAZIONE_TOKEN`
  (stesso valore nel sito), valido un minuto e una sola volta, verificato in `src/lib/sso.ts`.

