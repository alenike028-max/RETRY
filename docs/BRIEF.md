Ciao Claude, voglio sviluppare insieme a te un videogioco rally chiamato RETRY. Lavora come lead developer, technical artist e UX/UI designer. Rispondimi in italiano. Il codice, i commenti e i commit vanno in inglese.

## 1. Visione
RETRY è un gioco rally realistico e visivamente moderno, con questi elementi:
- Open world: una gara continua e potenzialmente infinita tra boschi, passi di montagna, strade sterrate e asfaltate. Il mondo è generato in modo procedurale, con strade a spline e terreno a chunk.
- Modalità Torneo/Campionato: più tappe, classifica generale, punti, tempi e penalità.
- Modalità Tappa singola e Time Attack, con ghost del tuo miglior tempo.
- Meteo e orario dinamici: pioggia, nebbia, neve, alba e notte. Il meteo e il terreno (asfalto, ghiaia, fango, neve) influenzano la guida.
- Copilota con note di gara vocali o testuali (curva, distanza, pericolo).
- Danni all'auto e usura di gomme, sospensioni e freni.
- Garage con upgrade e personalizzazione (livrea, assetto, cambio).
- Ambiente vivo: pubblico a bordo strada nelle zone consentite, con commissari e bandiere, e poi animali, uccelli, polvere, fango, foglie, scintille, fari che illuminano la nebbia, e gocce di pioggia sul parabrezza.

## 2. Piattaforma e input
- Gioco web, da usare su PC con mouse e tastiera oppure controller (Gamepad API, con supporto Xbox e PlayStation e vibrazione). Non serve il supporto mobile.
- Il gioco deve essere scaricabile e giocabile in locale. Prevedi uno script `npm run dev` e, se sensato, un pacchetto desktop (Tauri o Electron). Il README spiega l'installazione.
- Deploy online su Vercel, collegato alla repo Git.
- Menu di rimappatura comandi, sensibilità, deadzone e force feedback.

## 3. Stack tecnico
Proponimi lo stack migliore e motivalo prima di iniziare. Il mio suggerimento di partenza è TypeScript, Vite, Three.js (oppure Babylon.js, se lo ritieni più adatto), un motore fisico per veicoli (Rapier o Cannon, oppure una fisica custom per le sospensioni e il grip) e Zustand per lo stato. Dimmi onestamente quali sono i limiti del realismo in un browser e come li gestiamo, con LOD, instancing, streaming dei chunk, compressione delle texture (KTX2) e modelli Draco/meshopt.

## 4. Grafica e Blender
- Pipeline: modelli in Blender, esportati in glTF/GLB con materiali PBR.
- Auto: modello dettagliato, con esterno e interno.
- Abitacolo realistico e animato: il volante ruota in base all'input, i pedali, il cambio, il cruscotto (tachimetro, contagiri, spie) e gli specchietti funzionano.
- Pilota: modello del personaggio con braccia e mani che seguono il volante, con rig e animazioni sincronizzate con lo sterzo e il cambio.
- Telecamere: abitacolo, cofano, paraurti, terza persona, TV/elicottero e replay.
- Illuminazione: HDRI, ombre, post-processing (bloom, SSAO, motion blur, depth of field, tone mapping), riflessi e fanghiglia sull'auto.
- Dove non posso creare file binari .blend, fornisci script Python per Blender (bpy), specifiche precise dei modelli e fonti di asset gratuiti con licenza compatibile (Poly Haven, ambientCG, Kenney, Sketchfab CC0).

## 5. Brand, UX e UI
- Logo minimal per RETRY: proponi 2-3 varianti in SVG. Una è solo wordmark, una è un monogramma con R/E/Y, una è un simbolo basato sull'idea di "riprova" (freccia o loop). Dammi anche la palette colori e i font.
- Stile UI moderno, pulito, in stile "automotive HUD". Prevedi schermate di menu principale, selezione modalità, garage, impostazioni, HUD in gara (velocità, marcia, giri, minimappa, tempi, note del copilota), pausa, risultati e classifica.
- Animazioni fluide, responsive su schermi desktop, accessibilità (contrasto, sottotitoli, opzioni daltonici) e localizzazione IT/EN.

## 6. Git e deploy
- Ti condividerò la repo Git. Lavora per commit piccoli, atomici e con messaggi chiari (Conventional Commits).
- Imposta l'autore dei commit con il mio nome ed email: [NOME COGNOME] <[EMAIL]>. Se non puoi eseguire i commit direttamente, dammi i comandi esatti da lanciare, con `git config` già impostato.
- Configura Vercel (vercel.json, build command, output directory, variabili d'ambiente). Se non puoi pubblicare in autonomia, dammi i passi precisi per collegare la repo e fare il deploy.
- Aggiungi un README, una licenza, una cartella docs, un .gitignore e Git LFS per i file pesanti.

## 7. Modo di lavorare
1. Prima di scrivere codice, fammi al massimo 8 domande mirate: auto reali o inventate, ambientazione, budget, livello di realismo (arcade o simulazione), prestazioni minime del PC e così via.
2. Poi presenta un piano a milestone: prototipo di guida, terreno e strada, auto e abitacolo, UI, meteo e pubblico, tornei, ottimizzazione e deploy.
3. Sviluppa una milestone alla volta. Ogni volta che ne chiudi una, spiegami cosa hai fatto e come provarlo, e aspetta il mio ok.
4. Scrivi codice pulito, tipizzato e testato. Evita errori, esegui build e lint prima di ogni commit, e segnalami subito qualsiasi problema o limite.
5. Se hai idee, consigli, dubbi o alternative migliori, dimmelo senza aspettare. Voglio un tuo parere onesto, anche quando è in contrasto con la mia idea.
6. Rispetta le licenze. Non usare marchi, auto o musiche protette senza permesso.

Cominciamo: rispondi con le tue domande iniziali e una proposta di stack.
