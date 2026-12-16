# Projecte DWEC – Javascript Vanilla

> Transcripció de l'enunciat original: [Projecte DWEC Javascript Vanilla.pdf](Projecte%20DWEC%20Javascript%20Vanilla.pdf).
> Anàlisi dels requisits i pla de treball: [analisi.md](analisi.md).

## Introducció

El projecte consisteix en un joc com molts dels que estan al domini **.io**. Hi ha molts jocs de competició i estratègia en temps real. Es tracta de jocs addictius per a partides curtes i no necessiten maquinari avançat.

Alguns típics són els de les serps que van menjant altres o conquerint territoris. Alguns exemples són: agar.io, Slither.io, WormsZone.io, encara que alguns més viables són: Splix.io o superhex.io. En alguns llocs estan en la categoria "Grow Games" perquè es tracta de créixer.

No obstant, eixe tipus de joc és massa complicat, així que anem a mesclar la idea multijugador d'aquests jocs amb mecàniques més simples com les del joc **2048** o **ExponenTile**. Però no anem a copiar aquestes mecàniques, sinó a aprofitar el concepte de **tauler matricial amb moviments de números** i després a inventar les nostres pròpies regles.

## Arquitectura

- **Backend en Supabase**: encara que no siga la plataforma més òptima, ens ajudarà amb tota la gestió d'usuaris i té WebSockets especialment dissenyats per a jocs.
- **Frontend en JavaScript Vanilla**, amb alguna biblioteca puntual si cal. **No s'utilitzarà el SDK de Supabase.**
- **Tests amb Vitest.**
- **Allotjat a Vercel**, per exemple.
- **Codi i documentació a GitHub.**

La part més important és establir l'**estructura de dades per al tauler**. Aquesta estructura serà modificada al servidor en temps real, per tant ha de ser molt ràpida i s'ha de poder modificar parcialment.

L'aplicació web tindrà:

- Menús
- Rutes
- Pantalla de login i registre
- Pàgina principal: mostrarà un **rànquing** i les **partides que estan a l'espera de contrincant**
- Pàgina del joc

S'utilitzaran les tecnologies vistes a classe fins al moment.

## Organització del repte

- El projecte estarà a GitHub, **excepte les claus de Supabase**.
- Es farà un `README.md` amb la documentació del projecte.
- La documentació explicarà:
  - L'estructura de la base de dades, en especial la manera de guardar les partides.
  - Les regles del joc.
  - Com s'han testat les funcions del joc.
- Es farà un procés **CI/CD** en el qual no es puja a producció si no es passen els tests localment.
- Els tests seran **unitaris**:
  - La lògica del joc ha d'estar **coberta al 100%** per tests.
  - La comunicació amb el servidor també.
  - La interfície no cal testar-la.

## Avaluació

- L'alumne farà una demostració del joc i la resta d'alumnes de la classe podran jugar en directe. Si funciona satisfactòriament en directe i amb molts usuaris, **la nota mínima serà un 7**.
- S'elaborarà una rúbrica amb els requeriments tècnics, formals i del joc que el professor emplenarà després de la demostració.
- L'alumne ha de ser capaç d'explicar qualsevol part del codi o l'arquitectura de l'aplicació.

### Cal entregar

1. Un enllaç al repositori i a Vercel.
2. Una captura que demostre que passa els tests.
3. Una captura del Coverage.

## Regles del joc

- En línies generals es tracta d'un joc **competitiu o cooperatiu** en què **2 jugadors** intenten obtindre la major puntuació en funció de les regles que nosaltres definim.
- Els dos jugadors juguen al mateix temps i **no hi ha torns: és en temps real**. Això vol dir que un jugador pot guanyar per ser més ràpid.
- Cal que els alumnes creen i implementen les regles al client web i les expliquen.

> **Atenció!** Aquesta manera de programar és per no programar en el backend, però seria més segur que les regles del joc les validara el servidor.
