# 🎤 EMS Quiz Challenge

Web app multiplayer per quiz a squadre in stile game show, pensata per un meeting aziendale di circa 50 persone suddivise in 5-6 squadre, **con uno smartphone per squadra**.

| Schermo | URL | Chi lo usa |
|---|---|---|
| **Schermo principale** | `/host` | Proiettore / maxischermo (PC del conduttore) |
| **Regia (pannello admin)** | `/admin` | Conduttore, su laptop o tablet |
| **Squadre** | `/` (via QR code) | Uno smartphone per squadra |

## Funzionalità

- **Accesso tramite QR code**: lo schermo principale mostra un QR generale (si sceglie la squadra dalla lista). Dalla regia puoi anche stampare i **cartellini con il QR personale** di ogni squadra, che la fa entrare direttamente.
- **Un telefono per squadra**: una squadra già collegata non può essere presa da un altro telefono. Se un telefono si blocca o si ricarica la pagina, rientra da solo. Il conduttore può scollegare un telefono dalla scheda *Squadre*.
- **Due tipi di domanda**
  - **Scelta multipla** (2-4 risposte, anche Vero/Falso): tutte le squadre rispondono dal telefono. Con il **bonus velocità** attivo si guadagna fino al +50% dei punti rispondendo prima.
  - **Buzzer**: vince la prenotazione la squadra più veloce, che risponde a voce. Il conduttore preme ✓ o ✗. In caso di errore tocca alla squadra successiva in coda, oppure il buzzer si riapre. È prevista una penalità facoltativa per le risposte sbagliate.
- **Countdown** sincronizzato su tutti gli schermi, con pausa, +10 s e chiusura anticipata. La domanda si chiude da sola quando hanno risposto tutte le squadre.
- **Grafica game show**: luci di scena, effetti sonori sintetizzati (non servono file audio), animazioni, schermata "HA PRENOTATO!" a tutto schermo, coriandoli.
- **Classifica live** con barre animate e **podio finale** con fanfara.
- **Domande personalizzabili** dalla regia: crea, modifica, duplica, riordina ed elimina. Puoi importare ed esportare in **JSON** o importare da **CSV/Excel** (vedi `domande-modello.csv`).
- **Correzione manuale dei punteggi** (±10, ±50 o valore libero).
- **Squadre modificabili**: nome e colore. Se lo permetti, anche le squadre possono rinominarsi dalla lobby.
- **Salvataggio automatico** di domande, squadre e punteggi nella cartella `data/`.
- **Scorciatoie da tastiera** in regia: `N` prossima domanda · `Spazio` avvia/pausa · `R` rivela · `C` corretta · `X` sbagliata · `L` classifica.
- Funziona **anche senza Internet** in rete locale: i font sono inclusi e non ci sono dipendenze da CDN.

---

## Avvio rapido in locale

Requisiti: **Node.js 18 o superiore** ([nodejs.org](https://nodejs.org)).

```bash
cd ems-quiz
npm install
npm start
```

All'avvio il terminale mostra gli indirizzi:

```
Schermo principale: http://localhost:3000/host
Pannello admin:     http://localhost:3000/admin  (password: ems2026)
Squadre (LAN):      http://192.168.x.x:3000/
```

> ⚠️ **Cambia la password**: avvia con `ADMIN_PASSWORD=LaTuaPassword npm start` (macOS/Linux) oppure `set ADMIN_PASSWORD=LaTuaPassword && npm start` (Windows cmd).

---

## Pubblicazione

Puoi scegliere tra tre soluzioni. Per un evento aziendale consigliamo la **A** (cloud), perché non dipende dal Wi-Fi della sala.

### A) Cloud su Render.com (consigliata)

Render supporta i WebSocket e offre HTTPS automatico.

1. Crea un repository GitHub (anche privato) e carica il contenuto della cartella `ems-quiz`. Non serve caricare `node_modules`, perché è già escluso da `.gitignore`.
2. Su [render.com](https://render.com) scegli **New → Web Service** e collega il repository.
3. Impostazioni:
   - **Runtime**: Node
   - **Build command**: `npm ci --omit=dev`
   - **Start command**: `node server.js`
   - **Environment variables**: `ADMIN_PASSWORD` = la tua password
4. Fai il deploy e otterrai un indirizzo tipo `https://ems-quiz-challenge.onrender.com`.
   - Schermo: `https://…onrender.com/host`
   - Regia: `https://…onrender.com/admin`

In alternativa puoi usare **New → Blueprint**: il file `render.yaml` incluso configura tutto. La password viene generata automaticamente e la trovi in *Environment*.

**Note importanti sul piano gratuito**
- Il servizio va **in sospensione dopo un periodo di inattività**, e il primo accesso successivo può richiedere circa un minuto. Apri `/host` e `/admin` **almeno 10 minuti prima** dell'evento e tienili aperti.
- Il disco **non è persistente**: dopo un riavvio o un nuovo deploy le domande modificate dalla regia tornano a quelle di esempio. Hai due soluzioni:
  - **Esporta le domande in JSON** dalla regia e salvale come `questions.sample.json` nel repository. Diventeranno le domande predefinite a ogni avvio. *Questa è la soluzione consigliata.*
  - In alternativa, passa a un piano a pagamento e aggiungi un **Persistent Disk** montato, per esempio, su `/var/data`, impostando `DATA_DIR=/var/data`.

### B) Cloud su Railway / Fly.io / qualsiasi host Docker

- **Railway** ([railway.app](https://railway.app)): *New Project → Deploy from GitHub repo*. Railway rileva Node in automatico. Aggiungi la variabile `ADMIN_PASSWORD` e, in *Settings → Networking*, genera un dominio pubblico.
- **Docker** (VPS aziendale, Fly.io, Azure, ecc.):
  ```bash
  docker build -t ems-quiz .
  docker run -d -p 80:3000 -e ADMIN_PASSWORD=LaTuaPassword -v ems-data:/app/data ems-quiz
  ```
  Se il server sta dietro un proxy HTTPS, imposta `PUBLIC_URL=https://quiz.tuodominio.it` così il QR code punta all'indirizzo giusto.

### C) In sala, su un laptop (rete locale)

1. Collega il laptop del conduttore e i telefoni **alla stessa rete Wi-Fi** e avvia `npm start`.
2. Collega il laptop al proiettore e apri `http://localhost:3000/host` a schermo intero. Il QR mostrato punta già all'indirizzo di rete del laptop.
3. Apri la regia in un'altra finestra o su un tablet.

> ⚠️ Molte reti Wi-Fi aziendali o per ospiti **isolano i dispositivi** (client isolation), quindi i telefoni non riescono a raggiungere il laptop. Se il QR non funziona hai due alternative:
> - usare un **router o hotspot dedicato**;
> - esporre il laptop su Internet con un tunnel gratuito:
>   ```bash
>   cloudflared tunnel --url http://localhost:3000
>   ```
>   In questo caso riavvia il server con `PUBLIC_URL=<indirizzo https fornito>`, così il QR usa quell'indirizzo.
>
> Inoltre, il firewall di Windows/macOS deve consentire le connessioni in ingresso a Node.js.

### Variabili d'ambiente

| Variabile | Default | Descrizione |
|---|---|---|
| `ADMIN_PASSWORD` | `ems2026` | Password della regia. **Da cambiare.** |
| `PORT` | `3000` | Porta HTTP (Render/Railway la impostano da soli) |
| `PUBLIC_URL` | rilevato in automatico | URL pubblico usato nei QR code |
| `DATA_DIR` | `./data` | Cartella dei salvataggi (domande, squadre, punteggi) |

---

## Come si conduce il gioco

1. **Prima dell'evento**: apri `/admin` e vai su **Domande** per caricare le domande (editor, JSON o CSV). In **Squadre** imposta i nomi e i colori. Se vuoi, stampa i cartellini con il QR. In **Impostazioni** scegli bonus velocità e penalità.
2. **In sala**: proietta `/host` e clicca sullo schermo una volta per attivare l'audio, poi premi *Schermo intero*. Le squadre inquadrano il QR e le card si illuminano quando sono pronte.
3. **Per ogni domanda** (scheda *Regia*):
   - **⏭ Domanda N (anteprima)**: mostra la domanda così puoi leggerla ad alta voce. Poi premi **▶ Avvia countdown**. In alternativa usa **⚡ subito** per lanciare la domanda senza anteprima.
   - **Scelta multipla**: quando tutti hanno risposto o il tempo scade, premi **👁 Rivela soluzione**. I punti vengono assegnati in automatico.
   - **Buzzer**: quando una squadra prenota, ascolta la risposta e premi **✓ Corretta** o **✗ Sbagliata**.
4. Usa **📊 Classifica** tra una domanda e l'altra e, alla fine, **🏆 Podio finale**.
5. Per ricominciare: *Impostazioni → Nuova partita*.

**Consiglio**: fai una prova generale il giorno prima con 2-3 telefoni sulla stessa rete o URL che userai all'evento.

## Formato CSV

Il separatore può essere `;` o `,`. Puoi salvarlo direttamente da Excel come "CSV".

```
tipo;categoria;domanda;A;B;C;D;corretta;punti;tempo
multipla;Energia;Che cosa misura il kWh?;Potenza;Tensione;Energia;Corrente;C;100;20
buzzer;Buzzer!;Come si chiama l'unità di misura della potenza?;;;;;Watt;150;25
```

- `tipo`: `multipla` oppure `buzzer`.
- `corretta`: la lettera `A`-`D` per le domande a scelta multipla, il testo della risposta per il buzzer.

## Struttura del progetto

```
server.js               Server Node (Express + Socket.IO): stato di gioco, timer, punteggi
questions.sample.json   Domande predefinite (sostituiscile con le tue)
domande-modello.csv     Modello per l'import da Excel
public/
  index.html, js/team.js    App per lo smartphone delle squadre
  host.html,  js/host.js    Schermo principale (proiettore)
  admin.html, js/admin.js   Regia
  js/common.js              Suoni, coriandoli, sincronizzazione orologio
  css/style.css, fonts/     Stile game show e font inclusi (licenza OFL)
```
