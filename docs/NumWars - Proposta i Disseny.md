# NumWars.io
**Conquista. Expandeix-te. Domina.**

**Proposta de joc i especificació funcional, tècnica i visual**  
Pablo Ruiz · 2n de DAW · IES Dr. Lluís Simarro (Xàtiva)  
Projecte DWEC — JavaScript Vanilla · Versió 1.2 · 16 de desembre de 2026

> **Canvis de la versió 1.2:**
> - Dos modes de joc: **Duel** (1 vs 1, 2 jugadors, tauler 7 × 7) i **Tots contra tots** (1 vs 1 vs 1 vs 1, 4 jugadors, tauler 9 × 9). Afecta les regles (seccions 1, 3 i 5), el disseny (7 a 10), el model de dades (11) i els tests (13).
>
> **Canvis de la versió 1.1** respecte a la 1.0:
> - Els atacs que no superen la defensa ja no es rebutgen: desgasten el defensor (secció 4.1). Evita que les caselles amb 14-15 d'energia siguen inconquistables.
> - El tauler inicial es genera aleatòriament en cada partida, mantenint la simetria (secció 3).
> - Model de dades simplificat i sincronització concretada: moviments pendents, desfasament de rellotge, tancament de partida i caducitat de sales (seccions 11 i 12).
> - Identificadors de codi en anglès, iguals en JavaScript i en la base de dades (secció 13).
> - Eliminada l'autovaloració final i substituïda per riscos i decisions pendents (secció 14).

NumWars.io és un joc web original d'estratègia competitiva en temps real, per a 2 o 4 jugadors. En un tauler compartit, els participants mouen energia numèrica entre territoris, conquisten caselles i competeixen per dominar el mapa en partides curtes: 90 segons en duel (7 × 7) i 120 segons en tots contra tots (9 × 9).

> Document de proposta: descriu el joc que s'ha de desenvolupar. Els exemples i mockups són conceptuals, no captures d'una aplicació que ja funciona.

## 1. Visió i objectius

### La idea

Cada participant controla una facció de color. Comença amb un únic territori i ha d'expandir-se per un tauler de caselles numerades. Els números representen energia; es poden transferir per reforçar una posició o gastar per conquerir una casella neutral o rival. Tots els jugadors actuen simultàniament. La rapidesa, la planificació i el control del territori determinen la victòria.

### Modes de joc

| | Duel (1 vs 1) | Tots contra tots (1 vs 1 vs 1 vs 1) |
|---|---|---|
| Jugadors | 2 | 4 |
| Faccions | Blau, taronja | Blau, violeta, taronja, rosa |
| Tauler | 7 × 7 (49 caselles) | 9 × 9 (81 caselles) |
| Simetria | Rotació de 180° | Rotació de 90° |
| Duració | 90 segons | 120 segons |
| Final anticipat | Quan un jugador elimina l'altre | Quan només queda un jugador amb territoris |

Les regles de moviment, conquesta, desgast, reforç, regeneració i puntuació són **idèntiques en els dos modes**. Només canvien el tauler, el nombre de jugadors, la duració i com es decideix la classificació final. El **Duel** és el mode principal, el que demana l'enunciat (2 jugadors). **Tots contra tots** és una ampliació: es desenvolupa quan el duel funciona en multijugador.

La mecànica combina la filosofia de partides curtes i competitives dels jocs .io amb un tauler matricial de números, però amb regles pròpies de transferència d'energia i conquesta. No replica les regles de 2048 ni d'un joc concret.

| Característica | Decisió de disseny |
|---|---|
| Gènere | Estratègia competitiva i conquesta numèrica |
| Participants | 2 o 4 jugadors humans, segons el mode |
| Duració | 90 o 120 segons; final anticipat per eliminació |
| Tauler | 7 × 7 o 9 × 9 caselles compartides |
| Controls | Dos clics o tocs: origen i destinació |
| Ritme | Temps real, sense torns |
| Objectiu | Maximitzar la puntuació i dominar territori |
| Plataformes | Ordinador, mòbil i tauleta |

### Per què és una bona proposta per a 2n de DAW?

- La mecànica és fàcil d'aprendre i té profunditat: atacar ara, acumular energia o reforçar una frontera.
- No necessita motors gràfics, física, col·lisions, 3D ni una intel·ligència artificial complexa.
- El tauler es pot representar amb objectes JavaScript i mostrar amb HTML, CSS Grid i CSS.
- Les regles es poden separar en funcions pures i testejar amb Vitest.
- L'estètica competitiva, el tauler que canvia de color i les partides curtes aporten una demostració atractiva.
- El repte més important és el multijugador: consistència de dades, moviments simultanis i temporitzador.

## 2. Compliment de l'enunciat de DWEC

| Requisit de l'enunciat | Aplicació a NumWars |
|---|---|
| Dos jugadors, temps real i sense torns | Mode Duel: tauler compartit i moviments independents simultanis. El mode de 4 jugadors és una ampliació que no substitueix el duel. |
| Tauler matricial amb moviments de números | Matriu 7 × 7 o 9 × 9; transferència i consum d'energia numèrica. |
| Regles pròpies i puntuació | Conquesta, desgast, reforç, regeneració i puntuació final. |
| Frontend JavaScript Vanilla | HTML, CSS, JS modular; sense framework de frontend. |
| Backend Supabase, sense SDK | Auth i base de dades via HTTP amb fetch; Realtime amb WebSocket natiu. |
| Actualització parcial eficient | Una fila per casella; només es modifiquen les files afectades per cada moviment. |
| Login, registre, rutes i menús | Pantalles d'accés, lobby, partida i classificació. |
| Pàgina principal amb rànquing i sales | Lobby amb partides pendents de contrincant i resum del rànquing. |
| Vitest | Tests unitaris de lògica i comunicació, amb objectiu del 100% de cobertura en estes parts. |
| GitHub i README.md | Codi, model de dades, regles, instruccions i proves documentades; sense secrets. |
| CI/CD i allotjament | Tests locals abans de publicar i pipeline que bloqueja desplegament si fallen; Vercel proposat. |
| Demostració i entrega | Enllaços a repositori i Vercel, captura dels tests i de la cobertura. |

L'enunciat indica que una demostració satisfactòria en directe, amb molts usuaris, permet una nota mínima de 7. La rúbrica definitiva encara no està detallada; no es pot garantir la nota. És prioritari que les partides de dos usuaris funcionen de manera estable. El mode de 4 jugadors només s'ha de mostrar en la demostració si és igual d'estable; convé comentar-lo amb el professor, ja que l'enunciat parla de 2 jugadors.

**Font:** Projecte DWEC Javascript Vanilla.pdf, pàgines 1-2, proporcionat pel professor. El professor demana implementar les regles al client web; la validació autoritativa al servidor és una millora de seguretat que el mateix enunciat assenyala.

## 3. Tauler inicial i controls

### Estructura i distribució

**Mode Duel.** El tauler és una matriu de 7 files i 7 columnes. El jugador blau comença en (0,0) i el taronja en (6,6), cadascun amb 10 punts d'energia. Les 47 caselles restants són neutrals, amb valors de defensa entre 1 i 5. Per evitar que una facció tinga avantatge inicial, la distribució és simètrica per rotació de 180°: la casella (f, c) té la mateixa defensa que la (6 - f, 6 - c).

**Generació:** el tauler es genera aleatòriament en crear cada sala, per evitar que es memoritze una obertura òptima. Només se sorteja una casella de cada parella simètrica (23 parelles neutrals) i la casella central; l'altra meitat es copia per simetria. La funció rep el generador de nombres aleatoris com a paràmetre (amb llavor), de manera que els tests poden obtindre sempre el mateix tauler. El tauler generat es guarda a la base de dades i és el mateix per a tots els jugadors.

**Exemple de tauler equilibrat:**

```text
 B10   2   4   1   3   2   5
   3   5   2   4   1   3   2
   2   1   3   5   2   4   1
   4   2   1   3   1   2   4
   1   4   2   5   3   1   2
   2   3   1   4   2   5   3
   5   2   3   1   4   2  T10
```

B = blau; T = taronja; la resta són territoris neutrals. La casella central pot tindre el mateix valor independentment de la simetria.

### Tauler del mode Tots contra tots (9 × 9)

Amb 4 jugadors el tauler creix a 9 × 9 perquè cada facció tinga un espai semblant al del duel (unes 20 caselles per jugador). Cada jugador comença en una cantonada amb 10 d'energia, en sentit horari: **blau** (0,0), **violeta** (0,8), **taronja** (8,8) i **rosa** (8,0). Així, blau i taronja continuen enfrontats en diagonal com en el duel.

La simetria és per **rotació de 90°**: la casella (f, c) té la mateixa defensa que (c, 8 - f), (8 - f, 8 - c) i (8 - c, f). Cada jugador veu, des de la seua cantonada, exactament el mateix tauler. Es sorteja una casella de cada grup de 4 (19 grups neutrals) i la central; la resta es copia per rotació. Les cantonades formen el grup dels jugadors.

**Exemple de tauler 9 × 9:**

```text
 B10   2   4   1   1   5   1   3 V10
   3   5   1   5   2   1   1   5   2
   1   1   4   4   1   2   4   1   4
   5   1   2   1   5   1   4   5   1
   1   2   1   5   4   5   1   2   1
   1   5   4   1   5   1   2   1   5
   4   1   4   2   1   4   4   1   1
   2   5   1   1   2   5   1   5   3
 R10   3   1   5   1   1   4   2 T10
```

B = blau; V = violeta; T = taronja; R = rosa.

Un tauler 9 × 9 té 81 caselles (81 files a la base de dades per partida). La resta de l'estructura de dades no canvia: un array pla amb índex `row * size + col`, on `size` és 7 o 9 segons el mode.

Cada casella té coordenades, propietari, energia i, si s'activen ampliacions, un tipus especial. Les caselles neutrals no regeneren energia.

### Interacció

1. Clica o toca una casella pròpia per seleccionar-ne l'origen.
2. El joc ressalta les destinacions adjacents vàlides.
3. Selecciona la destinació: una casella pròpia es reforça; una neutral o rival s'ataca (es conquista o es desgasta, secció 4.1).
4. Si el moviment és invàlid, es mostra un motiu breu i no es modifica el tauler.
5. Torna a seleccionar l'origen o prem Esc per cancel·lar. En mòbil, toca de nou la casella.

Només són adjacents les caselles de dalt, baix, esquerra i dreta; no les diagonals. No es pot moure energia des d'una casella aliena. Les coordenades es compten des de zero en el codi.

## 4. Mecàniques: conquesta i reforç

### 4.1 Atacar una casella: conquesta o desgast

Quan la destinació és neutral o enemiga, la casella d'origen conserva 1 punt i ataca amb la resta: **atac = energiaOrigen - 1**. Cal que l'origen tinga almenys 2 punts.

**Conquesta (atac > defensa):** la destinació canvia de propietari i es queda amb l'energia sobrant.

- energiaOrigenNova = 1
- energiaDestinacioNova = atac - defensa

```text
ABANS                          DESPRÉS
[B 10] [N 3]       -->         [B 1] [B 6]

atac 9 > defensa 3: conquesta amb 9 - 3 = 6 punts
```

**Desgast (atac ≤ defensa):** la destinació no canvia de propietari, però perd l'energia de l'atac. Mai baixa de 1.

- energiaOrigenNova = 1
- energiaDestinacioNova = max(1, defensa - atac)

```text
ABANS                          DESPRÉS
[B 15] [T 15]      -->         [B 1] [T 1]

atac 14 ≤ defensa 15: el taronja queda amb max(1, 15 - 14) = 1
```

La mateixa regla s'aplica a caselles neutrals i rivals. Un atac es rebutja, sense gastar energia, si l'origen té 1 punt o si no conquista i la destinació ja té 1 (no tindria cap efecte).

**Per què el desgast?** L'energia màxima és 15 i un origen de 15 només pot atacar amb 14. Si els atacs insuficients es rebutjaren, qualsevol casella amb 14 o 15 seria inconquistable. Com que els territoris regeneren sols fins a 15, a mitja partida la frontera quedaria congelada i l'eliminació seria impossible. Amb el desgast, una defensa forta es pot trencar amb dos atacs seguits o des de dos costats, i això afig decisions tàctiques.

### 4.2 Reforçar un territori propi

Quan la destinació també és del jugador, es transfereix automàticament la màxima energia que càpia en la destinació, mantenint almenys 1 punt en l'origen i sense passar del màxim de 15.

**Transferència:** quantitat = min(energiaOrigen - 1, 15 - energiaDestinacio).

```text
ABANS                          DESPRÉS
[B 8] [B 4]        -->         [B 1] [B 11]

7 punts transferits. L'energia total es conserva.
```

Si l'origen té 8 i la destinació 13, només passen 2 punts: origen 6, destinació 15. Si la destinació està al màxim o l'origen no té energia disponible, el moviment es rebutja.

### Decisions estratègiques

- Expandir-se ràpidament dona més territoris i futures fonts d'energia.
- Reforçar una frontera crea una casella d'atac més potent.
- Esperar pot permetre superar una defensa difícil d'un sol colp, però el rival continua jugant i regenerant.
- Desgastar una casella forta obliga el rival a reforçar-la o a perdre-la amb el següent atac.
- Un atac deixa l'origen amb poca energia: expandir-se sense protegir-lo pot crear vulnerabilitats.

## 5. Regeneració, temps i puntuació

### Regeneració automàtica

Cada 3 segons des de l'inici de la partida, tots els territoris que tinguen propietari recuperen 1 punt d'energia, amb un màxim de 15 per casella. No hi ha recàrrega manual en la partida real. Les caselles neutrals no canvien. Un territori nou participa en el següent instant de recàrrega global.

Per reduir escriptures periòdiques al servidor, es pot calcular l'energia efectiva a partir de l'últim tick aplicat a cada casella i del temps compartit. Esta implementació manté la mateixa regla de joc; s'ha de testejar especialment bé.

### Puntuació

**Punts = (nombre de territoris propis × 5) + suma de la seua energia.**

| Exemple | Blau | Taronja |
|---|---:|---:|
| Territoris | 5 | 4 |
| Energia acumulada | 21 | 24 |
| Puntuació | 5 × 5 + 21 = 46 | 4 × 5 + 24 = 44 |

En l'exemple guanya el blau per 2 punts. La puntuació es calcula a partir de l'estat del tauler; no cal incrementar un comptador manualment per cada moviment.

### Final de la partida

**Duel:**

- Una vegada passen els 90 segons, es bloquegen nous moviments i es calcula la puntuació final de tots dos amb el mateix temps de referència. La recàrrega que correspon al segon 90 s’inclou abans de calcular el resultat.
- Si un jugador conquereix l'últim territori rival abans del límit, guanya immediatament.
- Si les puntuacions són iguals al final del temps, la partida queda en empat. No es necessita un desempat addicional.

**Tots contra tots:**

- Un jugador que perd tots els seus territoris queda **eliminat**: ja no pot moure, però pot continuar mirant la partida. Es guarda l'instant de l'eliminació.
- Si només queda un jugador amb territoris, la partida acaba i aquest jugador guanya.
- Als 120 segons es calcula la puntuació de tots amb el mateix temps de referència, incloent-hi la recàrrega del segon 120.
- **Classificació final (posicions 1 a 4):** primer els jugadors que no han estat eliminats, ordenats per punts; després els eliminats, de l'últim eliminat al primer. Si dos jugadors no eliminats tenen els mateixos punts, comparteixen posició.
- Guanya qui queda en la posició 1. Si la posició 1 és compartida, és un empat per als jugadors empatats.

**En els dos modes:**

- El resultat s'ha de registrar una única vegada. Una desconnexió temporal no ha de provocar automàticament una derrota: es permet reconnectar mentre quede temps.

La duració, els valors numèrics i l'empat són decisions de la proposta, que es poden ajustar després de proves de jugabilitat.

## 6. Exemple de partida i ampliacions

### Una seqüència de joc

| Moment | Acció | Conseqüència |
|---|---|---|
| 0 s | Comença la partida | Cada facció té 1 territori amb 10 d'energia i 15 punts. |
| Abans de 3 s | Blau ataca a la dreta, defensa 2 | Blau passa a tindre territoris de valor 1 i 7: 18 punts. |
| 3 s | Recàrrega global | Els seus territoris passen de 1 i 7 a 2 i 8: 20 punts. |
| Després | Blau pot reforçar, atacar o esperar | El taronja juga simultàniament i s'expandeix des de l'altra cantonada. |
| 90 s | Final del temps (si no hi ha eliminació) | Es comparen les puntuacions i es guarda el resultat. |

En una partida real tots els jugadors poden actuar entre recàrregues, i una acció pot deixar de ser vàlida si un altre jugador modifica la destinació just abans.

**Estratègia pròpia del mode Tots contra tots:** cada jugador té dos veïns propers (els de les cantonades del costat) i un de lluny (el de la cantonada oposada). Atacar un veí debilita els dos i afavoreix els altres jugadors, de manera que expandir-se cap al centre, defensar fronteres o aprofitar que dos rivals es desgasten entre ells són decisions noves que no existeixen en el duel.

### Ampliacions opcionals

| Casella | Efecte proposat |
|---|---|
| Generador d'energia | Recupera 2 punts per tick en lloc d'1 (màxim 15). |
| Fortalesa | Suma 3 punts a la defensa efectiva quan reben un atac. |
| Cristall de poder | Afig 5 punts a la puntuació del propietari mentre el controla. |
| Trampa | La conquesta té un cost extra de 2 punts d'energia. |

Les caselles especials han d'estar visibles, identificades amb icona i text accessible, i distribuir-se simètricament. Els números dels efectes són propostes ajustables. Recomanació: implementar primer el joc base i, si sobra temps, afegir només el generador. No incloure les altres en la primera versió.

### Mode entrenament opcional

Una partida local amb rivals estàtics i botó de recàrrega manual serveix per explicar i provar les regles. Es pot triar el mode (1 rival en 7 × 7 o 3 rivals en 9 × 9). No substitueix el multijugador real, que regenera automàticament.

## 7. Identitat visual i sistema de disseny

### Direcció artística: arena digital

Estètica gaming elegant i moderna, amb fons blau marí fosc, superfícies netes, tipografia geomètrica i accents competitius de contrast elevat per a cada facció (dos en duel, quatre en tots contra tots). Evitar el neó excessiu, els gradients invasius i els efectes que dificulten llegir els números. El tauler és el protagonista.

| Token | Valor | Ús |
|---|---|---|
| Fons principal | #0B1220 | Pàgina i espai de joc |
| Superfície | #121D2E | Targetes, panells i barra |
| Vora | #26364B | Separadors i contorns |
| Text principal | #F1F5F9 | Títols, números, etiquetes |
| Text secundari | #A8B6CB | Informació complementària |
| Blau jugador 1 | #3B82F6 | Vores i identificació de la facció |
| Blau de casella | #1D4ED8 | Fons de territori blau amb text blanc |
| Taronja jugador 2 | #FB923C | Vores i identificació de la facció |
| Taronja de casella | #C2410C | Fons de territori taronja amb text blanc |
| Violeta jugador 3 | #A78BFA | Vores i identificació de la facció (només 4 jugadors) |
| Violeta de casella | #6D28D9 | Fons de territori violeta amb text blanc |
| Rosa jugador 4 | #F472B6 | Vores i identificació de la facció (només 4 jugadors) |
| Rosa de casella | #BE185D | Fons de territori rosa amb text blanc |
| Neutral | #26364B | Caselles sense propietari |
| Correcte | #34D399 | Estat connectat i moviments correctes |
| Error | #F87171 | Errors i moviments impossibles |
| Especial | #FBBF24 | Generadors i indicadors opcionals |

Els quatre colors de facció s'han triat perquè es distingisquen entre ells i del verd de «correcte» i el groc d'«especial». Com que el color no és suficient per a tothom, cada casella porta també la inicial de la facció: B, V, T, R (N per a neutral).

### Tipografia, espaiat i components

- Marca i titulars: Space Grotesk, 600-700; alternativa system-ui. Text UI: Inter, 400-600; alternativa Arial/sans-serif. Números tabulars i de pes 700 per no moure la disposició quan canvien.
- Sistema d'espaiat de 4/8 px; marges generals 24-32 px en escriptori i 16 px en mòbil. Radi de targeta 12 px; caselles 8 px.
- Contingut centrat amb amplària màxima aproximada de 1200 px. Graella de 12 columnes en escriptori, una columna en mòbil; columnes laterals iguals i eixos d'alineació comuns.
- Botó principal blau, text blanc i focus visible; botó secundari amb vora. Mateixa altura, alineació i separació per a components equivalents.
- Caselles quadrades i homogènies. Selecció amb contorn blanc de 2-3 px; destí vàlid amb contorn o indicador, mai només amb color.
- Animacions de canvi de propietari i puntuació de 120-200 ms; sense bloquejar entrades. Respectar prefers-reduced-motion. No dependre d'imatges pesades o vídeos de fons.

## 8. Pantalles: accés i lobby

### Login i registre

A la ruta `/login` es mostra una targeta centrada amb marca, correu, contrasenya, botó d'inici de sessió i enllaç al registre. A `/registre` s'afigen el nom visible i confirmació de contrasenya. El fons pot incorporar un patró geomètric subtil de la matriu; el formulari manté el focus visual.

```text
+------------------------------------------------+
|                    NUMWARS                     |
|                                                |
|             +--------------------+             |
|             |  Inicia sessió     |             |
|             |  Correu            |             |
|             |  [_______________] |             |
|             |  Contrasenya       |             |
|             |  [_______________] |             |
|             |  [   Entrar   ]    |             |
|             |  Crear un compte   |             |
|             +--------------------+             |
+------------------------------------------------+
```

**Registre:** mateixa targeta visual, amb nom visible, correu, contrasenya, confirmació de contrasenya, botó «Crear compte» i enllaç «Inicia sessió».

### Pàgina principal / lobby

A la ruta `/`, després de l'autenticació, apareixen el menú (Jugar, Rànquing, perfil i eixir), dos botons per crear partida (**Duel 1 vs 1** i **Tots contra tots**), sales amb estat «Esperant rivals» i un resum del rànquing global.

- En crear sala, l'amfitrió ocupa el primer lloc i espera que s'òmpliga: 2 jugadors en duel, 4 en tots contra tots. Cada sala mostra el mode i l'ocupació (1/2, 3/4…).
- En unir-se, el jugador ocupa el següent lloc lliure. Si dos jugadors intenten ocupar el mateix lloc alhora, la base de dades només n'accepta un (restricció única) i l'altre ho torna a intentar amb el següent lloc.
- Qui ocupa l'últim lloc tanca la sala a tercers (el `PATCH` només s'aplica si `status = waiting`) i fixa `starts_at` uns 5 segons després, amb un compte enrere visible per a tots.
- Mentre la sala està en espera, qualsevol jugador pot eixir-ne i alliberar el seu lloc. Les sales en espera de més de 10 minuts es consideren abandonades i no es mostren al lobby.

```text
+------------------------------------------------------------+
| NUMWARS       Jugar   Rànquing            Pablo | Eixir   |
|                                                            |
| Juga ara            [ + Duel 1 vs 1 ] [ + Tots contra tots ]|
| +---------------------------------+ +--------------------+ |
| | Sales disponibles               | | Rànquing  [1v1|4J] | |
| | Àlex      Duel     1/2 [Unir-se]| | 1. Marta      12   | |
| | Maria     4 jug.   3/4 [Unir-se]| | 2. Àlex        9   | |
| | Joan      4 jug.   1/4 [Unir-se]| | 3. Pablo       7   | |
| | [Actualitzar]                   | | [Veure rànquing]  | |
| +---------------------------------+ +--------------------+ |
+------------------------------------------------------------+
```

Les sales plenes deixen d'estar disponibles. Mostrar càrrega, absència de sales, error de xarxa i confirmacions sense recarregar la pàgina. En mòbil, sales i rànquing s'apilen amb botons còmodament accessibles.

## 9. Pantalla de partida i responsive

### Escriptori (`/partida/:id`)

La pantalla té una barra superior discreta, una àrea de puntuació en tres blocs simètrics (blau, rellotge, taronja), la matriu centrada i dos panells laterals del mateix ample. Les instruccions i l'estat apareixen en una zona inferior estable, sense tapar el joc.

```text
+------------------------------------------------------------------+
| NUMWARS             Partida en directe             Eixir         |
| BLAU                 TEMPS RESTANT                TARONJA        |
| 18 pts                   01:29                    15 pts         |
| 2 territoris                                       1 territori  |
| +-----------+ +------------------------------+ +---------------+ |
| | Tu        | | B1 B7  4  1  3  2  5        | | Rival         | |
| | Energia   | |  3  5  2  4  1  3  2        | | Energia       | |
| | Territoris| |  2  1  3  5  2  4  1        | | Territoris    | |
| | Ajuda     | |  4  2  1  3  1  2  4        | | Estat rival   | |
| |           | |  1  4  2  5  3  1  2        | |               | |
| |           | |  2  3  1  4  2  5  3        | |               | |
| |           | |  5  2  3  1  4  2 T10       | |               | |
| +-----------+ +------------------------------+ +---------------+ |
|           Selecciona una casella pròpia i una adjacent.          |
+------------------------------------------------------------------+
```

El tauler representa l’exemple després de la primera conquesta blava, abans de la primera recàrrega. El color i una marca B/T/N indiquen propietat; la casella seleccionada i els moviments possibles es veuen clarament.

**Mode Tots contra tots:** la mateixa estructura, amb el tauler 9 × 9 al centre. Els marcadors superiors mostren els quatre jugadors al voltant del rellotge, cadascun del seu color. El panell dret es converteix en una **classificació en directe** ordenada per punts, en què els jugadors eliminats apareixen ratllats al final.

```text
+------------------------------------------------------------------+
| NUMWARS             Partida en directe             Eixir         |
| BLAU 24   VIOLETA 19      01:52      TARONJA 21   ROSA 15       |
| +-----------+ +------------------------------+ +---------------+ |
| | Tu        | |                              | | Classificació | |
| | Energia   | |        MATRIU 9 x 9          | | 1. Blau    24 | |
| | Territoris| |   (cada facció en una        | | 2. Taronja 21 | |
| | Ajuda     | |    cantonada)                | | 3. Violeta 19 | |
| |           | |                              | | 4. Rosa    15 | |
| +-----------+ +------------------------------+ +---------------+ |
|           Selecciona una casella pròpia i una adjacent.          |
+------------------------------------------------------------------+
```

**Estats de casella:** neutral i sense seleccionar; territori propi; territori rival (amb el color i la inicial de cada facció); origen seleccionat amb contorn blanc; destinació vàlida amb contorn verd i indicador distintiu. Les destinacions invàlides es mantenen visibles però no es ressalten.

### Mòbil

```text
+---------------------------+
| NUMWARS            Eixir  |
| BLAU    01:29    TARONJA  |
| 18 pts             15 pts |
| +-----------------------+ |
| |  MATRIU 7 x 7 / 9 x 9 | |
| |  Caselles quadrades   | |
| |  i tàctils            | |
| +-----------------------+ |
| Selecciona una casella.   |
| [Ajuda]      Connectat    |
+---------------------------+
```

En el mode de 4 jugadors, els marcadors es mostren en una graella de 2 × 2 compacta sobre el tauler.

Per a pantalles estretes, ocultar panells no essencials i passar el seu contingut a una zona inferior. La matriu manté la relació quadrada, 7 o 9 columnes i marges mínims; no s'ha de desplaçar horitzontalment. Objectiu de controls d'almenys 44 × 44 px quan l'amplària ho permeta (en mòbils molt estrets, aprofitar tota l'amplària i reduir el gap). Amb 9 columnes, en un mòbil de 375 px cada casella fa uns 38 px: cal reduir la mida del número i el gap perquè el tauler càpia sense desplaçament. Evitar zoom al tocar repetidament i conservar l'accessibilitat.

| Amplària | Distribució |
|---|---|
| 1024 px o més | Tauler central prominent i dos panells laterals del mateix ample. |
| 640-1023 px | Marcadors dalt i tauler centrat; panells d'informació sota la matriu si no caben. |
| Menys de 640 px | Una sola columna, marcadors compactes, tauler a tota l'amplària disponible i ajuda plegable. |

Utilitzar CSS Grid, `aspect-ratio: 1`, `minmax(0, 1fr)`, media queries i gestió de focus amb teclat. Indicar errors breument, sense finestres que bloquegen la partida.

## 10. Rànquing i experiència d'usuari

### Rànquing global (`/ranking`)

Hi ha **un rànquing per mode**, amb dues pestanyes («Duel 1 vs 1» i «Tots contra tots»), perquè guanyar un duel i guanyar contra tres rivals no són comparables. Cadascun conté posició, nom d'usuari, victòries, derrotes, empats i partides disputades. Ordre proposat: nombre de victòries descendent i, en cas d'igualtat, millor proporció de victòries; si persistix l'empat, mateix lloc o ordre per nom. El lobby mostra una versió resumida de la pestanya triada.

En tots contra tots, **victòria** és acabar en posició 1 en solitari, **empat** és compartir la posició 1 i **derrota** és qualsevol altra posició.

```text
+-----------------------------------------------------------+
| NUMWARS           Jugar   Rànquing         Perfil         |
| Rànquing global      [ Duel 1 vs 1 ] [ Tots contra tots ] |
| #   Jugador     Victòries   Derrotes   Empats   Partides  |
| 1   Marta          12           2        1         15    |
| 2   Àlex            9           3        0         12    |
| 3   Pablo           7           2        1         10    |
| ...                                                      |
+-----------------------------------------------------------+
```

### Resultat de partida

Després del final, es mostra un panell simètric de victòria, derrota o empat amb els punts finals, territoris, energia i botons «Tornar al lobby» i «Nova partida» (crea una nova sala). L'historial és una ampliació opcional. No s'han de modificar resultats una vegada tancats.

```text
+------------------------------------------------+
|                    VICTÒRIA                    |
|            BLAU                  TARONJA        |
|            46 pts                44 pts         |
|            5 territoris           4 territoris  |
|            21 energia            24 energia     |
|         [Tornar al lobby] [Nova partida]        |
+------------------------------------------------+
```

En el mode Tots contra tots, el panell mostra la **classificació de l'1 al 4**: posició, facció, punts, territoris i energia, amb els eliminats al final i l'indicació «Eliminat». El títol és «Victòria», «Empat» o «Posició N» segons el resultat de cada jugador. «Nova partida» crea una sala del mateix mode.

```text
+------------------------------------------------+
|                   POSICIÓ 2                    |
|   1. Taronja   52 pts   7 territoris           |
|   2. Blau      47 pts   6 territoris   (tu)    |
|   3. Violeta   31 pts   4 territoris           |
|   4. Rosa      —        Eliminat               |
|         [Tornar al lobby] [Nova partida]        |
+------------------------------------------------+
```


### Accessibilitat i usabilitat

- Propietat indicada amb color i marca o etiqueta textual, perquè no depenga únicament del color.
- Contrast de text suficient, focus visible, formularis amb labels i errors associats al camp.
- Navegació per teclat: fletxes per recórrer la matriu, Enter/Espai per seleccionar i Esc per cancel·lar.
- No anunciar cada recàrrega a lectors de pantalla; anunciar errors, canvis importants i resultat amb una regió aria-live adequada.
- Fons i textures decoratius lleugers, càrrega inicial ràpida, adaptació sense desbordaments i navegació coherent entre pàgines.

## 11. Arquitectura tècnica i model de dades

### Tecnologies

Els clients (2 o 4, segons el mode) són aplicacions web HTML, CSS i JavaScript Vanilla amb mòduls ES. Amb `fetch` fan peticions HTTP a Supabase Auth i a l'API de dades. El WebSocket natiu rep notificacions de Realtime segons el protocol documentat de Supabase; no s'utilitza supabase-js. PostgreSQL emmagatzema sales, resultats, usuaris i caselles.

```text
      Client blau              Client taronja
      HTML/CSS/JS              HTML/CSS/JS
          |                          |
          +------ HTTP + WebSocket--+
                      |
                  SUPABASE
      +----------+----------+------------+
      | Auth     | Realtime | PostgreSQL |
      | comptes  | canvis   | partides   |
      +----------+----------+------------+
```

El client conté regles de joc i validació local, com demana l'enunciat. Vercel allotja el frontend; Supabase allotja les dades. GitHub guarda el projecte i les proves.

### Decisió pendent: atomicitat dels moviments

Un moviment modifica dues caselles. Amb l'API REST, dos `PATCH` són dues peticions independents: si la segona falla o el rival modifica una casella entremig, el tauler queda inconsistent. Hi ha dues opcions:

| Opció | Avantatges | Inconvenients |
|---|---|---|
| **A. Funció PostgreSQL `apply_move` cridada per RPC HTTP** (recomanada) | Les dues caselles es bloquegen i s'actualitzen en una sola transacció. | És lògica al servidor, que l'enunciat volia evitar. La funció SQL no compta en la cobertura de Vitest. |
| **B. Només REST amb control de versió** | Tot el codi és JavaScript i es pot testejar. | No és atòmic: cal compensar manualment si el segon `PATCH` falla. |

**Cal consultar-ho amb el professor abans d'implementar el multijugador.** Si s'accepta l'opció A, la funció SQL no reimplementa les regles: rep l'estat final de les dues caselles calculat pel client, comprova les versions i els permisos, i l'aplica de manera atòmica. Així les regles continuen només al client (i testejades amb Vitest), com demana l'enunciat.

### Model proposat

| Taula | Camps principals |
|---|---|
| profiles | id (referència a auth.users), username, created_at |
| games | id, mode (`duel`/`ffa`), board_size (7/9), max_players (2/4), host_id, status (`waiting`/`playing`/`finished`), created_at, starts_at, ends_at |
| game_players | game_id, user_id, seat (0-3), color (`blue`/`purple`/`orange`/`pink`), joined_at, eliminated_at, final_position, final_score |
| cells | game_id, row_index, col_index, owner (`neutral`/`blue`/`purple`/`orange`/`pink`), energy, last_tick, version |

**Per què una taula `game_players`?** Amb dos modes, els jugadors ja no caben en columnes fixes (`player_blue`, `player_orange`). Una fila per jugador i partida funciona igual per a 2 que per a 4 i guarda el resultat individual de cadascun.

- `game_players`: clau primària (game_id, user_id) i restricció única (game_id, seat). El seient determina el color i la cantonada d'inici: 0 blau, 1 violeta, 2 taronja, 3 rosa. En duel només s'usen els seients 0 (blau) i 2 (taronja), per mantindre blau contra taronja en cantonades oposades.
- `cells`: clau primària composta (game_id, row_index, col_index). Una partida té 49 o 81 files, que s'insereixen amb una sola petició en crear la sala. Les coordenades estan entre 0 i `board_size - 1`, l'energia entre 1 i 15 i el propietari és vàlid.
- Índexs per game_id, per estat de partida i per user_id a game_players.
- RLS: només els jugadors que apareixen a `game_players` d'una partida en poden modificar les caselles.
- El rànquing és una vista calculada a partir de `game_players` de les partides `finished`, agrupada per mode (victòria = posició 1 en solitari, empat = posició 1 compartida). No cal una taula d'estadístiques.

Respecte a la versió 1.0 s'han eliminat les taules `moves` i `results`, els camps `ready_*` i el camp `version` de games: el control de versió per casella ja evita aplicar dos vegades el mateix moviment. El camp `type` de cells s'afegirà només si s'implementen les caselles especials.

## 12. Sincronització i consistència

### Estat JavaScript

El tauler del client és un **array pla** de `size × size` caselles (49 en duel, 81 en tots contra tots). La casella (fila, columna) està a l'índex `row * size + col`. Accedir-hi o modificar-la és O(1), no cal cap mapa intern i és fàcil de copiar i testejar. El tauler guarda la seua mida i la llista de jugadors de la partida.

```javascript
// board = { size: 7 | 9, players: ["blue", "orange"] | ["blue", "purple", "orange", "pink"], cells }
// board.cells[row * board.size + col]
{
  owner: "blue",   // "neutral" | "blue" | "purple" | "orange" | "pink"
  energy: 10,
  lastTick: 0,
  version: 0
}
```

Els noms coincideixen amb les columnes de la taula `cells` (en camelCase al JavaScript). El tauler es descarrega en entrar i s'actualitzen només les caselles rebudes pel canal de la partida; només es tornen a pintar les caselles canviades.

### Flux d'un moviment

1. El jugador selecciona origen i destinació; el client calcula l'energia efectiva i valida les regles.
2. **Aplicació optimista:** el client aplica el resultat al seu tauler immediatament i marca el moviment com a pendent. Així el joc respon sense esperar la xarxa, que és clau en un joc on guanya el més ràpid.
3. Envia al servidor l'estat final de les dues caselles i la versió esperada de cadascuna. Si el jugador encadena moviments sobre una casella amb un moviment pendent, usa la versió que tindrà després d'aquell (versió + 1), per no rebutjar els seus propis moviments ràpids.
4. El servidor aplica els dos canvis junts només si les versions coincideixen (vegeu la secció 11). Si no coincideixen, un rival ha modificat la casella abans: el moviment es rebutja, el client desfà el canvi optimista i recupera l'estat oficial d'aquelles caselles.
5. Realtime notifica els canvis de files; cada client actualitza la seua matriu. No es publica un tauler sencer per moviment. Les dues files d'un moviment arriben com a dos esdeveniments: s'apliquen per versió i, si falta un, es recupera l'estat.
6. Si es perd connexió o apareix un salt de versió, es torna a descarregar l'estat oficial. Un missatge amb una versió igual o anterior a la que ja es té s'ignora.

**Canal Realtime:** opció principal *Postgres Changes* sobre `cells` filtrat per `game_id`, perquè notifica l'estat oficial ja guardat. Si la latència és massa alta a les proves, alternativa *Broadcast*, en què el client que ha fet el moviment l'envia al canal després de la confirmació del servidor.

**Rellotge compartit:** els ticks es calculen a partir de `starts_at`, però el rellotge de cada ordinador pot anar desfasat. En carregar la partida, el client calcula el desfasament amb la capçalera `Date` d'una resposta de Supabase (`offset = horaServidor - horaLocal`) i l'aplica a tots els càlculs de temps.

**Eliminacions (tots contra tots):** el client que fa el moviment que deixa un jugador sense territoris envia un `PATCH` a la seua fila de `game_players` amb el filtre `eliminated_at = null`, de manera que l'instant d'eliminació només es guarda una vegada.

**Tancament de la partida:** no hi ha cap procés al servidor que la tanque en acabar el temps. Qualsevol client, en arribar a `ends_at` (o quan només queda un jugador), envia un `PATCH` a games amb el filtre `status = playing`, que fixa `status = finished`. Com que el filtre només coincideix la primera vegada, només un client guanya aquesta «carrera», i és ell qui escriu `final_position` i `final_score` a cada fila de `game_players`. La classificació es calcula amb una funció pura a partir del tauler i de les eliminacions, així que si es repeteix el càlcul (per exemple, perquè el client es desconnecta a mitges i un altre la torna a tancar) dona exactament el mateix resultat. Si cap client estava connectat, la partida es tanca la pròxima vegada que algú la carregue.

La recàrrega es basa en un rellotge compartit: tick = floor((ara - starts_at) / 3000), limitat al temps de la partida. Per a una casella pròpia, energia efectiva = min(15, energia + max(0, tick - last_tick)); una neutral no regenera. Abans d'actualitzar una casella es materialitza la seua energia a l'instant del moviment i es guarda last_tick. Un territori acabat de conquistar usa el tick actual. En finalitzar per temps s'usa ends_at.

### Seguretat i robustesa

- Autenticació amb access token; RLS i autoritzacions per restringir dades a participants. El lobby només exposa dades públiques necessàries.
- No publicar service_role, contrasenyes, tokens o secrets en GitHub ni en el frontend. La clau pública/anon (si s'utilitza) no és un secret d'administració: depén de les polítiques RLS i de l'autenticació. Incloure un fitxer d'exemple sense valors reals.
- No confiar en puntuacions calculades pel navegador per al registre definitiu. La validació local respecta l'enunciat; si només es valida al client, hi haurà risc de manipulació. Recomanable verificar també els moviments i el final al servidor, si el professor ho permet.
- Reconnexió, control de conflictes, peticions repetides i bloqueig de moviments fora de temps. La coordinació simultània és la part tècnica més delicada.

## 13. Funcions i estratègia de tests

Tots els identificadors de codi (funcions, variables, taules i columnes) estan en anglès, per coherència entre el JavaScript i la base de dades. La documentació continua en valencià.

| Funció | Responsabilitat |
|---|---|
| createBoard(mode, rng) | Crear el tauler del mode (7 × 7 o 9 × 9) amb els jugadors a les seues cantonades i defenses simètriques (180° o 90°), amb un generador injectable. |
| getModeConfig(mode) | Retornar la configuració de cada mode: mida, jugadors, colors, cantonades i duració. |
| isAdjacent() | Comprovar distància Manhattan igual a 1. |
| validateMove() | Validar propietat, coordenades, energia, cap i estat de la partida. |
| attackCell() | Resoldre un atac: conquesta o desgast. |
| transferEnergy() | Reforçar sense sobrepassar 15 ni deixar l'origen buit. |
| effectiveEnergy() | Calcular la regeneració segons el tick actual i el límit de 15. |
| calculateScore() | Sumar 5 per territori i l'energia de cada jugador de la partida (2 o 4). |
| rankPlayers() | Classificació final de l'1 al 4: no eliminats per punts, després eliminats per ordre invers d'eliminació, amb posicions compartides. |
| determineWinner() | Gestionar temps, eliminació (un o diversos jugadors), últim supervivent i empat. |
| applyRemoteChange() | Aplicar canvis rebuts per Realtime, per versió, i detectar salts. |

### Casos de prova obligatoris

- Tauler: en els dos modes, dimensions (7 × 7 i 9 × 9), posicions inicials i colors correctes, defenses 1-5, simetria (180° en duel i 90° en 4 jugadors) i mateix tauler amb la mateixa llavor.
- Moviment: adjacent vàlid, diagonal, coordenades fora de límit (també les vores del 9 × 9), origen neutral o rival, atac a qualsevol dels tres rivals en mode 4 jugadors.
- Conquesta: èxit, atac a rival; origen queda amb 1 i destí amb el sobrant.
- Desgast: atac igual a la defensa (destí a 1), atac inferior, 15 contra 15, rebuig si el destí ja té 1 o l'origen té 1.
- Transferència: normal, límit 15, origen 1, destí ple i conservació d'energia.
- Regeneració: tick, límit 15, neutral, diversos ticks i canvi de propietari.
- Puntuació i final (duel): càlcul exacte, empat, eliminació, 90 segons i resultat únic.
- Puntuació i final (4 jugadors): puntuació dels quatre, un jugador eliminat que continua la partida, diverses eliminacions, últim supervivent, 120 segons, classificació amb eliminats al final, posició compartida i empat en la posició 1.
- Sales: ocupar el seient lliure, conflicte quan dos jugadors volen el mateix seient, sala plena, inici quan s'ocupa l'últim seient.
- Comunicació amb servidor: peticions fetch correctes, errors HTTP, autenticació, missatges WebSocket, reconnexió, duplicats, conflictes simultanis, moviments pendents encadenats, càlcul del desfasament de rellotge i tancament únic de la partida.
- Cobertura: 100% de la lògica del joc i de la comunicació amb el servidor, incloses branques, línies, funcions i sentències. La interfície no necessita tests unitaris segons el PDF.

Amb Vitest, substituir fetch i WebSocket per dobles de prova; simular rellotge per provar els ticks. Afegir proves manuals d'integració amb dos navegadors (quatre per al mode Tots contra tots), connexions lentes i diferents sales en paral·lel. El 100% és un objectiu a demostrar amb l'informe, no un resultat ja aconseguit.

## 14. Pla de desenvolupament i entrega

| Fase | Treball i resultat esperat |
|---|---|
| 1. Documentació | Regles definitives, model de dades, guió de desenvolupament i guia d'estils. |
| 2. Joc local | Matriu, selecció, conquesta, reforç, recàrrega i final sense servidor. |
| 3. Tests | Funcions pures, casos límit i cobertura de lògica. |
| 4. Supabase | Esquema, RLS, login, registre i API HTTP sense SDK. |
| 5. Multijugador | Sales, inici compartit, WebSocket, actualitzacions parcials i conflictes. |
| 6. Rànquing | Resultat únic, classificació i pantalla final. |
| 6b. Mode 4 jugadors | Sales de 4, tauler 9 × 9, eliminacions, classificació i rànquing propi. Només amb el duel ja estable. |
| 7. Disseny | Mockups aplicats a la interfície real, animacions, responsive i accessibilitat. |
| 8. Desplegament | README, tests de comunicació, CI/CD, Vercel, captures i demostració. |

### Criteris d'acceptació de la versió principal

- Dos usuaris poden registrar-se, iniciar sessió, crear una sala i unir-s'hi; un tercer no ocupa una sala plena.
- Els dos veuen el mateix tauler i poden actuar sense torns; una acció invàlida no altera les dades.
- Recàrrega automàtica, duració de la partida (90 s en duel), eliminació, empat i càlcul de punts funcionen.
- Les actualitzacions són parcials i la reconnexió recupera l'estat oficial.
- El rànquing reflectix resultats una sola vegada i el lobby mostra sales esperant rival.
- Disseny usable i simètric en ordinador, mòbil i tauleta.
- Tests i cobertura complixen l'enunciat; CI/CD bloqueja errors, repositori documentat i sense claus secretes.
- La demostració es prova abans de classe amb diversos participants i connexions independents. Es lliuren els enllaços a GitHub i Vercel, la captura dels tests i la del Coverage.
- Mode Tots contra tots (ampliació): quatre usuaris completen una partida, els eliminats veuen la resta de la partida, la classificació final és correcta i es reflectix al rànquing de 4 jugadors una sola vegada.

### Riscos i decisions pendents

| Risc o decisió | Com es gestiona |
|---|---|
| Atomicitat dels moviments (funció RPC o només REST) | Consultar-ho amb el professor abans de la fase 5 (secció 11). |
| Protocol Realtime sense SDK | Implementar-lo i testejar-lo aïlladament (unir-se al canal, heartbeat, reconnexió) abans d'integrar-lo amb el joc. |
| Latència i moviments simultanis | Aplicació optimista amb versions i recuperació de l'estat oficial (secció 12). |
| Equilibri de les regles (90 s, regeneració, desgast) | Proves de jugabilitat amb el mode entrenament i ajust dels valors numèrics. |
| Validació només al client | Limitació coneguda que assenyala el mateix enunciat; es documentarà al README. |
| Estabilitat amb molts usuaris en la demostració | Provar abans de classe amb diverses sales en paral·lel i connexions independents. |
| Mode de 4 jugadors fora de l'enunciat (2 jugadors) | Presentar-lo com a ampliació; el duel és el mode principal. Comentar-ho amb el professor. |
| Sales de 4 que tarden a omplir-se | Caducitat de 10 minuts i possibilitat d'eixir de la sala mentre espera. |
| Aliances informals o dos jugadors contra un en 4 jugadors | És part del gènere; partides curtes de 120 s limiten l'efecte. |
| Més moviments per segon amb 4 jugadors | Provar la latència de Realtime amb 4 clients i, si cal, passar a Broadcast (secció 12). |

Prioritat: fer funcionar primer NumWars en mode Duel amb les mecàniques base, validar-lo en multijugador i polir l'experiència visual. Després, el mode Tots contra tots. Afegir caselles especials només si tot l'anterior és estable.
