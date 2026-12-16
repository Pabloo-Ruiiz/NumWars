# NumWars.io
**Conquista. Expandeix-te. Domina.**

**Proposta de joc i especificació funcional, tècnica i visual**  
Pablo Ruiz · 2n de DAW · IES Dr. Lluís Simarro (Xàtiva)  
Projecte DWEC — JavaScript Vanilla · Versió 1.1 · 16 de desembre de 2026

> **Canvis respecte a la versió 1.0** (el PDF adjunt correspon a la 1.0):
> - Els atacs que no superen la defensa ja no es rebutgen: desgasten el defensor (secció 4.1). Evita que les caselles amb 14-15 d'energia siguen inconquistables.
> - El tauler inicial es genera aleatòriament en cada partida, mantenint la simetria (secció 3).
> - Model de dades simplificat i sincronització concretada: moviments pendents, desfasament de rellotge, tancament de partida i caducitat de sales (seccions 11 i 12).
> - Identificadors de codi en anglès, iguals en JavaScript i en la base de dades (secció 13).
> - Eliminada l'autovaloració final i substituïda per riscos i decisions pendents (secció 14).

NumWars.io és un joc web original d'estratègia competitiva per a dos jugadors en temps real. En un tauler compartit de 7 × 7, els participants mouen energia numèrica entre territoris, conquisten caselles i competeixen per dominar el mapa en partides de 90 segons.

> Document de proposta: descriu el joc que s'ha de desenvolupar. Els exemples i mockups són conceptuals, no captures d'una aplicació que ja funciona.

## 1. Visió i objectius

### La idea

Cada participant controla una facció: blava o taronja. Comença amb un únic territori i ha d'expandir-se per un tauler de caselles numerades. Els números representen energia; es poden transferir per reforçar una posició o gastar per conquerir una casella neutral o rival. Els dos jugadors actuen simultàniament. La rapidesa, la planificació i el control del territori determinen la victòria.

La mecànica combina la filosofia de partides curtes i competitives dels jocs .io amb un tauler matricial de números, però amb regles pròpies de transferència d'energia i conquesta. No replica les regles de 2048 ni d'un joc concret.

| Característica | Decisió de disseny |
|---|---|
| Gènere | Estratègia competitiva i conquesta numèrica |
| Participants | 2 jugadors humans |
| Duració | 90 segons; final anticipat per eliminació |
| Tauler | 7 × 7 (49 caselles) compartides |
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
| Dos jugadors, temps real i sense torns | Tauler compartit i moviments independents simultanis. |
| Tauler matricial amb moviments de números | Matriu 7 × 7; transferència i consum d'energia numèrica. |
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

L'enunciat indica que una demostració satisfactòria en directe, amb molts usuaris, permet una nota mínima de 7. La rúbrica definitiva encara no està detallada; no es pot garantir la nota. És prioritari que les partides de dos usuaris funcionen de manera estable.

**Font:** Projecte DWEC Javascript Vanilla.pdf, pàgines 1-2, proporcionat pel professor. El professor demana implementar les regles al client web; la validació autoritativa al servidor és una millora de seguretat que el mateix enunciat assenyala.

## 3. Tauler inicial i controls

### Estructura i distribució

El tauler és una matriu de 7 files i 7 columnes. El jugador blau comença en (0,0) i el taronja en (6,6), cadascun amb 10 punts d'energia. Les 47 caselles restants són neutrals, amb valors de defensa entre 1 i 5. Per evitar que una facció tinga avantatge inicial, la distribució és simètrica per rotació de 180°: la casella (f, c) té la mateixa defensa que la (6 - f, 6 - c).

**Generació:** el tauler es genera aleatòriament en crear cada sala, per evitar que es memoritze una obertura òptima. Només se sorteja una casella de cada parella simètrica (23 parelles neutrals) i la casella central; l'altra meitat es copia per simetria. La funció rep el generador de nombres aleatoris com a paràmetre (amb llavor), de manera que els tests poden obtindre sempre el mateix tauler. El tauler generat es guarda a la base de dades i és el mateix per als dos jugadors.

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

- Una vegada passen els 90 segons, es bloquegen nous moviments i es calcula la puntuació final de tots dos amb el mateix temps de referència. La recàrrega que correspon al segon 90 s’inclou abans de calcular el resultat.
- Si un jugador conquereix l'últim territori rival abans del límit, guanya immediatament.
- Si les puntuacions són iguals al final del temps, la partida queda en empat. No es necessita un desempat addicional.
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

En una partida real els dos jugadors poden actuar entre recàrregues, i una acció pot deixar de ser vàlida si l'altre jugador modifica la destinació just abans.

### Ampliacions opcionals

| Casella | Efecte proposat |
|---|---|
| Generador d'energia | Recupera 2 punts per tick en lloc d'1 (màxim 15). |
| Fortalesa | Suma 3 punts a la defensa efectiva quan reben un atac. |
| Cristall de poder | Afig 5 punts a la puntuació del propietari mentre el controla. |
| Trampa | La conquesta té un cost extra de 2 punts d'energia. |

Les caselles especials han d'estar visibles, identificades amb icona i text accessible, i distribuir-se simètricament. Els números dels efectes són propostes ajustables. Recomanació: implementar primer el joc base i, si sobra temps, afegir només el generador. No incloure les altres en la primera versió.

### Mode entrenament opcional

Una partida local amb rival estàtic i botó de recàrrega manual serveix per explicar i provar les regles. No substitueix el multijugador real, que regenera automàticament.

## 7. Identitat visual i sistema de disseny

### Direcció artística: arena digital

Estètica gaming elegant i moderna, amb fons blau marí fosc, superfícies netes, tipografia geomètrica i dos accents competitius de contrast elevat. Evitar el neó excessiu, els gradients invasius i els efectes que dificulten llegir els números. El tauler és el protagonista.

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
| Neutral | #26364B | Caselles sense propietari |
| Correcte | #34D399 | Estat connectat i moviments correctes |
| Error | #F87171 | Errors i moviments impossibles |
| Especial | #FBBF24 | Generadors i indicadors opcionals |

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

A la ruta `/`, després de l'autenticació, apareixen el menú (Jugar, Rànquing, perfil i eixir), un botó destacat per crear partida, sales amb estat «Esperant rival» i un resum del rànquing global. En crear sala, l'amfitrió espera fins que se li unisca un rival. En unir-se, la partida es tanca a tercers (el `PATCH` només s'aplica si `status = waiting`) i es fixa `starts_at` uns 5 segons després, amb un compte enrere visible per als dos. Les sales en espera de més de 10 minuts es consideren abandonades i no es mostren al lobby.

```text
+------------------------------------------------------------+
| NUMWARS       Jugar   Rànquing            Pablo | Eixir   |
|                                                            |
| Juga ara                                [ + Crear partida ]|
| +---------------------------------+ +--------------------+ |
| | Sales disponibles               | | Rànquing global    | |
| | Partida d'Àlex  1/2   [Unir-se] | | 1. Marta      12   | |
| | Partida de Maria 1/2  [Unir-se] | | 2. Àlex        9   | |
| |                                 | | 3. Pablo       7   | |
| | [Actualitzar]                   | | [Veure rànquing]  | |
| +---------------------------------+ +--------------------+ |
+------------------------------------------------------------+
```

Les sales que ja tenen dos jugadors deixen d'estar disponibles. Mostrar càrrega, absència de sales, error de xarxa i confirmacions sense recarregar la pàgina. En mòbil, sales i rànquing s'apilen amb botons còmodament accessibles.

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

**Estats de casella:** neutral i sense seleccionar; territori propi; territori rival; origen seleccionat amb contorn blanc; destinació vàlida amb contorn verd i indicador distintiu. Les destinacions invàlides es mantenen visibles però no es ressalten.

### Mòbil

```text
+---------------------------+
| NUMWARS            Eixir  |
| BLAU    01:29    TARONJA  |
| 18 pts             15 pts |
| +-----------------------+ |
| |  MATRIU 7 x 7         | |
| |  Caselles quadrades   | |
| |  i tàctils            | |
| +-----------------------+ |
| Selecciona una casella.   |
| [Ajuda]      Connectat    |
+---------------------------+
```

Per a pantalles estretes, ocultar panells no essencials i passar el seu contingut a una zona inferior. La matriu manté la relació quadrada, 7 columnes i marges mínims; no s'ha de desplaçar horitzontalment. Objectiu de controls d'almenys 44 × 44 px quan l'amplària ho permeta (en mòbils molt estrets, aprofitar tota l'amplària i reduir el gap). Evitar zoom al tocar repetidament i conservar l'accessibilitat.

| Amplària | Distribució |
|---|---|
| 1024 px o més | Tauler central prominent i dos panells laterals del mateix ample. |
| 640-1023 px | Marcadors dalt i tauler centrat; panells d'informació sota la matriu si no caben. |
| Menys de 640 px | Una sola columna, marcadors compactes, tauler a tota l'amplària disponible i ajuda plegable. |

Utilitzar CSS Grid, `aspect-ratio: 1`, `minmax(0, 1fr)`, media queries i gestió de focus amb teclat. Indicar errors breument, sense finestres que bloquegen la partida.

## 10. Rànquing i experiència d'usuari

### Rànquing global (`/ranking`)

El rànquing complet conté posició, nom d'usuari, victòries, derrotes, empats i partides disputades. Ordre proposat: nombre de victòries descendent i, en cas d'igualtat, millor proporció de victòries; si persistix l'empat, mateix lloc o ordre per nom. El lobby mostra una versió resumida.

```text
+-----------------------------------------------------------+
| NUMWARS           Jugar   Rànquing         Perfil         |
| Rànquing global                                          |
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


### Accessibilitat i usabilitat

- Propietat indicada amb color i marca o etiqueta textual, perquè no depenga únicament del color.
- Contrast de text suficient, focus visible, formularis amb labels i errors associats al camp.
- Navegació per teclat: fletxes per recórrer la matriu, Enter/Espai per seleccionar i Esc per cancel·lar.
- No anunciar cada recàrrega a lectors de pantalla; anunciar errors, canvis importants i resultat amb una regió aria-live adequada.
- Fons i textures decoratius lleugers, càrrega inicial ràpida, adaptació sense desbordaments i navegació coherent entre pàgines.

## 11. Arquitectura tècnica i model de dades

### Tecnologies

Els dos clients són aplicacions web HTML, CSS i JavaScript Vanilla amb mòduls ES. Amb `fetch` fan peticions HTTP a Supabase Auth i a l'API de dades. El WebSocket natiu rep notificacions de Realtime segons el protocol documentat de Supabase; no s'utilitza supabase-js. PostgreSQL emmagatzema sales, resultats, usuaris i caselles.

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
| games | id, player_blue, player_orange, status (`waiting`/`playing`/`finished`), created_at, starts_at, ends_at, winner_id, blue_score, orange_score |
| cells | game_id, row_index, col_index, owner (`neutral`/`blue`/`orange`), energy, last_tick, version |

Clau primària composta en cells: (game_id, row_index, col_index). Una partida té 49 files, que s'insereixen amb una sola petició en crear la sala. Índex per game_id i per estat de partida. Les coordenades estan entre 0 i 6, l'energia entre 1 i 15, el propietari és vàlid i només es permeten jugadors autoritzats (RLS). El rànquing es calcula a partir de les partides `finished`; no cal una taula d'estadístiques.

Respecte a la versió 1.0 s'han eliminat les taules `moves` i `results`, els camps `ready_*` i el camp `version` de games: el control de versió per casella ja evita aplicar dos vegades el mateix moviment, i el resultat es guarda a la mateixa fila de games. El camp `type` de cells s'afegirà només si s'implementen les caselles especials.

## 12. Sincronització i consistència

### Estat JavaScript

El tauler del client és un **array pla de 49 caselles**. La casella (fila, columna) està a l'índex `row * 7 + col`. Accedir-hi o modificar-la és O(1), no cal cap mapa intern i és fàcil de copiar i testejar.

```javascript
// board.cells[row * 7 + col]
{
  owner: "blue",   // "neutral" | "blue" | "orange"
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
4. El servidor aplica els dos canvis junts només si les versions coincideixen (vegeu la secció 11). Si no coincideixen, el rival ha modificat la casella abans: el moviment es rebutja, el client desfà el canvi optimista i recupera l'estat oficial d'aquelles caselles.
5. Realtime notifica els canvis de files; cada client actualitza la seua matriu. No es publica un tauler sencer per moviment. Les dues files d'un moviment arriben com a dos esdeveniments: s'apliquen per versió i, si falta un, es recupera l'estat.
6. Si es perd connexió o apareix un salt de versió, es torna a descarregar l'estat oficial. Un missatge amb una versió igual o anterior a la que ja es té s'ignora.

**Canal Realtime:** opció principal *Postgres Changes* sobre `cells` filtrat per `game_id`, perquè notifica l'estat oficial ja guardat. Si la latència és massa alta a les proves, alternativa *Broadcast*, en què el client que ha fet el moviment l'envia al canal després de la confirmació del servidor.

**Rellotge compartit:** els ticks es calculen a partir de `starts_at`, però el rellotge de cada ordinador pot anar desfasat. En carregar la partida, el client calcula el desfasament amb la capçalera `Date` d'una resposta de Supabase (`offset = horaServidor - horaLocal`) i l'aplica a tots els càlculs de temps.

**Tancament de la partida:** no hi ha cap procés al servidor que la tanque als 90 segons. Qualsevol dels dos clients, en arribar a `ends_at`, envia un `PATCH` a games amb el filtre `status = playing`, que fixa `status = finished`, les puntuacions i el guanyador. Com que el filtre només coincideix la primera vegada, el resultat es registra una única vegada encara que ho envien els dos. Si cap client estava connectat, la partida es tanca la pròxima vegada que algú la carregue.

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
| createBoard(rng) | Crear 49 caselles i sortejar defenses simètriques amb un generador injectable. |
| isAdjacent() | Comprovar distància Manhattan igual a 1. |
| validateMove() | Validar propietat, coordenades, energia, cap i estat de la partida. |
| attackCell() | Resoldre un atac: conquesta o desgast. |
| transferEnergy() | Reforçar sense sobrepassar 15 ni deixar l'origen buit. |
| effectiveEnergy() | Calcular la regeneració segons el tick actual i el límit de 15. |
| calculateScore() | Sumar 5 per territori i l'energia de cada jugador. |
| determineWinner() | Gestionar temps, eliminació i empat. |
| applyRemoteChange() | Aplicar canvis rebuts per Realtime, per versió, i detectar salts. |

### Casos de prova obligatoris

- Tauler: dimensions 7 × 7, posicions inicials correctes, defenses 1-5, simetria i mateix tauler amb la mateixa llavor.
- Moviment: adjacent vàlid, diagonal, coordenades fora de límit, origen neutral o rival.
- Conquesta: èxit, atac a rival; origen queda amb 1 i destí amb el sobrant.
- Desgast: atac igual a la defensa (destí a 1), atac inferior, 15 contra 15, rebuig si el destí ja té 1 o l'origen té 1.
- Transferència: normal, límit 15, origen 1, destí ple i conservació d'energia.
- Regeneració: tick, límit 15, neutral, diversos ticks i canvi de propietari.
- Puntuació i final: càlcul exacte, empat, eliminació, 90 segons i resultat únic.
- Comunicació amb servidor: peticions fetch correctes, errors HTTP, autenticació, missatges WebSocket, reconnexió, duplicats, conflictes simultanis, moviments pendents encadenats, càlcul del desfasament de rellotge i tancament únic de la partida.
- Cobertura: 100% de la lògica del joc i de la comunicació amb el servidor, incloses branques, línies, funcions i sentències. La interfície no necessita tests unitaris segons el PDF.

Amb Vitest, substituir fetch i WebSocket per dobles de prova; simular rellotge per provar els ticks. Afegir proves manuals d'integració amb dos navegadors, connexions lentes i diferents sales en paral·lel. El 100% és un objectiu a demostrar amb l'informe, no un resultat ja aconseguit.

## 14. Pla de desenvolupament i entrega

| Fase | Treball i resultat esperat |
|---|---|
| 1. Documentació | Regles definitives, model de dades, guió de desenvolupament i guia d'estils. |
| 2. Joc local | Matriu, selecció, conquesta, reforç, recàrrega i final sense servidor. |
| 3. Tests | Funcions pures, casos límit i cobertura de lògica. |
| 4. Supabase | Esquema, RLS, login, registre i API HTTP sense SDK. |
| 5. Multijugador | Sales, inici compartit, WebSocket, actualitzacions parcials i conflictes. |
| 6. Rànquing | Resultat únic, classificació i pantalla final. |
| 7. Disseny | Mockups aplicats a la interfície real, animacions, responsive i accessibilitat. |
| 8. Desplegament | README, tests de comunicació, CI/CD, Vercel, captures i demostració. |

### Criteris d'acceptació de la versió principal

- Dos usuaris poden registrar-se, iniciar sessió, crear una sala i unir-s'hi; un tercer no ocupa una sala plena.
- Els dos veuen el mateix tauler i poden actuar sense torns; una acció invàlida no altera les dades.
- Recàrrega automàtica, 90 segons, eliminació, empat i càlcul de punts funcionen.
- Les actualitzacions són parcials i la reconnexió recupera l'estat oficial.
- El rànquing reflectix resultats una sola vegada i el lobby mostra sales esperant rival.
- Disseny usable i simètric en ordinador, mòbil i tauleta.
- Tests i cobertura complixen l'enunciat; CI/CD bloqueja errors, repositori documentat i sense claus secretes.
- La demostració es prova abans de classe amb diversos participants i connexions independents. Es lliuren els enllaços a GitHub i Vercel, la captura dels tests i la del Coverage.

### Riscos i decisions pendents

| Risc o decisió | Com es gestiona |
|---|---|
| Atomicitat dels moviments (funció RPC o només REST) | Consultar-ho amb el professor abans de la fase 5 (secció 11). |
| Protocol Realtime sense SDK | Implementar-lo i testejar-lo aïlladament (unir-se al canal, heartbeat, reconnexió) abans d'integrar-lo amb el joc. |
| Latència i moviments simultanis | Aplicació optimista amb versions i recuperació de l'estat oficial (secció 12). |
| Equilibri de les regles (90 s, regeneració, desgast) | Proves de jugabilitat amb el mode entrenament i ajust dels valors numèrics. |
| Validació només al client | Limitació coneguda que assenyala el mateix enunciat; es documentarà al README. |
| Estabilitat amb molts usuaris en la demostració | Provar abans de classe amb diverses sales en paral·lel i connexions independents. |

Prioritat: fer funcionar primer NumWars amb les mecàniques base, validar-lo en multijugador i polir l'experiència visual. Afegir caselles especials només si la versió principal és estable.
