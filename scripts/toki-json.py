# Writes toki.json (the game's page on Toki): python3 scripts/toki-json.py
import json
A=[
("first-landing","🛬","First landing","Erste Landung","The first plane lands at your airfield.","Das erste Flugzeug landet auf deinem Flugplatz."),
("first-contract","🤝","Signed","Unterschrieben","Sign your first contract with an airline.","Schliesse deinen ersten Vertrag mit einer Airline ab."),
("tier-aerodrome","🛩️","Aerodrome","Flugplatz","Grow your grass strip into an aerodrome.","Mach aus deiner Graspiste einen Flugplatz."),
("tier-regional","🏢","Regional airport","Regionalflughafen","Reach the regional airport tier.","Erreiche die Stufe Regionalflughafen."),
("tier-national","🏙️","National airport","Landesflughafen","Reach the national airport tier.","Erreiche die Stufe Landesflughafen."),
("tier-international","🌍","International airport","Internationaler Flughafen","Reach the international airport tier.","Erreiche die Stufe Internationaler Flughafen."),
("tier-major","🌐","Major hub","Grosses Drehkreuz","Reach the major hub tier.","Erreiche die Stufe Grosses Drehkreuz."),
("tier-mega","👑","Mega hub","Mega-Drehkreuz","Reach the highest tier: mega hub.","Erreiche die höchste Stufe: Mega-Drehkreuz."),
("first-jet","✈️","Jet age","Düsenzeitalter","Welcome your first jet.","Empfange deinen ersten Jet."),
("first-widebody","🛫","Wide load","Grossraum","Welcome your first wide-body plane.","Empfange dein erstes Grossraumflugzeug."),
("first-jumbo","🐘","Jumbo","Jumbo","Welcome your first jumbo.","Empfange deinen ersten Jumbo."),
("perfect-day","⏱️","Like clockwork","Wie ein Uhrwerk","A day with 10 or more flights, all on time and none diverted.","Ein Tag mit mindestens 10 Flügen, alle pünktlich und keiner umgeleitet."),
("pax-1000","🧳","A thousand travellers","Tausend Reisende","Handle 1,000 passengers in one day.","Fertige 1000 Passagiere an einem Tag ab."),
("pax-10000","🎒","Ten thousand","Zehntausend","Handle 10,000 passengers in one day.","Fertige 10'000 Passagiere an einem Tag ab."),
("pax-25000","🏟️","A city on the move","Eine Stadt unterwegs","Handle 25,000 passengers in one day.","Fertige 25'000 Passagiere an einem Tag ab."),
("night-owl","🌙","Night owl","Nachteule","Land a plane between 11 pm and 5 am.","Lass ein Flugzeug zwischen 23 und 5 Uhr landen."),
("storm-rider","⛈️","Storm rider","Sturmfest","Get through a stormy day with 5 or more flights and no diversion.","Überstehe einen Gewittertag mit mindestens 5 Flügen ohne Umleitung."),
("full-house","🅿️","Full house","Volles Haus","Have a plane on every stand at the same time (8 stands or more).","Auf jedem Standplatz steht gleichzeitig ein Flugzeug (mindestens 8 Standplätze)."),
("cargo-king","📦","Cargo king","Frachtkönig","Handle 10 cargo flights in one day.","Fertige 10 Frachtflüge an einem Tag ab."),
("happy-crowd","😊","Happy crowd","Zufriedene Menge","A day with 500 or more passengers and 88% satisfaction.","Ein Tag mit mindestens 500 Passagieren und 88% Zufriedenheit."),
("daily-done","📅","Daily flyer","Tagesflieger","Finish a daily challenge.","Schliesse eine Tagesaufgabe ab."),
("daily-gold","🥇","Golden day","Goldener Tag","Score 8,000 points or more in a daily challenge.","Hole mindestens 8000 Punkte in einer Tagesaufgabe."),
("hard-regional","💪","The hard way","Auf die harte Tour","Reach the regional airport tier on hard.","Erreiche die Stufe Regionalflughafen auf Schwer."),
("hard-major","🔥","Iron nerves","Eiserne Nerven","Reach the major hub tier on hard.","Erreiche die Stufe Grosses Drehkreuz auf Schwer."),
("two-runways","🛣️","Parallel","Parallelbetrieb","Run two paved runways.","Betreibe zwei befestigte Pisten."),
("shopping-mile","🛍️","Shopping mile","Einkaufsmeile","Earn $5,000 from shops and cafes in one day.","Verdiene an einem Tag $5000 mit Läden und Cafés."),
("debt-free","💸","Debt free","Schuldenfrei","Pay back loans of $20,000 or more in full.","Zahle Kredite von mindestens $20'000 ganz zurück."),
("no-diversions","🧭","Nobody turned away","Niemand abgewiesen","Seven days in a row without a diverted flight.","Sieben Tage in Folge ohne umgeleiteten Flug."),
]
for a in A:
    assert len(a[2])<=40 and len(a[3])<=40 and len(a[4])<=120 and len(a[5])<=120, a
    assert "ß" not in a[3]+a[5]
desc="""Build an airport that works. Hub is an airport builder seen from above: you lay out runways, taxiways and stands tile by tile, put together a terminal from modules (check-in, security, gates, baggage claim, shops) and connect it to the road. Then you sign contracts with airlines and watch what you built come alive: planes land, taxi, get fuel and bags, passengers walk through your terminal as tiny people, queue, shop and board.

Every choice shows: a single taxiway jams, a short security line saves the morning rush, a second runway doubles your traffic. Day and night, rain, fog, snow and storms keep you busy, and airlines get moody when their flights are late.

Three ways to play: Career (from a grass strip to a mega hub over seven tiers, on relaxed, normal or hard), Sandbox (unlimited money, everything unlocked) and the Daily challenge (the same map and offers for everyone, three days to get the best score). Made for phones and big screens, in English and German."""
desc_de="""Bau einen Flughafen, der funktioniert. Hub ist ein Aufbauspiel von oben: Du legst Pisten, Rollwege und Standplätze Feld für Feld an, setzt ein Terminal aus Modulen zusammen (Check-in, Kontrolle, Gates, Gepäckausgabe, Läden) und schliesst es an die Strasse an. Dann holst du Airlines mit Verträgen und siehst zu, wie alles lebendig wird: Flugzeuge landen, rollen und tanken, Passagiere laufen als winzige Figuren durchs Terminal, stehen an, kaufen ein und steigen ein.

Jede Entscheidung zeigt sich: Ein einzelner Rollweg staut sich, eine zweite Piste verdoppelt den Verkehr. Tag und Nacht, Regen, Nebel, Schnee und Gewitter halten dich auf Trab, und Airlines werden launisch, wenn ihre Flüge zu spät sind.

Drei Spielarten: Karriere (von der Graspiste zum Mega-Drehkreuz in sieben Stufen; entspannt, normal oder schwer), Sandkasten (unbegrenzt Geld, alles frei) und die Tagesaufgabe (gleiche Karte für alle, drei Tage für die beste Punktzahl). Für Handy und grosse Bildschirme, deutsch und englisch."""
controls="""Mouse: drag to move the map, wheel to zoom. Pick something in Build and click to place it; drag to draw runways, taxiways, roads and floors. Right-click or Esc cancels, R rotates, B is the bulldozer, Ctrl+Z undoes, Space pauses, 1 to 3 set the speed.
Touch: drag to move, pinch to zoom. Tap or drag to plan, then tap Build to confirm. Tap planes and buildings to see what they are doing."""
controls_de="""Maus: Ziehen bewegt die Karte, das Mausrad zoomt. Wähle etwas unter Bauen und klicke zum Platzieren; ziehe für Pisten, Rollwege, Strassen und Böden. Rechtsklick oder Esc bricht ab, R dreht, B ist der Abrissbagger, Strg+Z macht rückgängig, Leertaste pausiert, 1 bis 3 stellen das Tempo ein.
Touch: Ziehen bewegt, zwei Finger zoomen. Tippe oder ziehe zum Planen und bestätige mit „Bauen“. Tippe Flugzeuge und Gebäude an, um zu sehen, was sie tun."""
assert len(desc)<=1000 and len(desc_de)<=1000, (len(desc),len(desc_de))
assert len(controls)<=500 and len(controls_de)<=500, (len(controls),len(controls_de))
assert "ß" not in desc_de+controls_de
j={
 "title":"Hub","slug":"hub","description":desc,"description_de":desc_de,"controls":controls,"controls_de":controls_de,
 "category":"strategy","engine":"TypeScript","version":"1.0",
 "update_title":"Hub opens",
 "notes":"- Build your own airport from a grass strip to a mega hub\n- Career on three difficulties, sandbox and a daily challenge\n- Day and night, weather, airlines with contracts, passengers you can watch\n- 28 achievements and five high-score lists",
 "score_order":"high","score_format":"points","folder":"dist",
 "cover_image":"toki/cover.jpg",
 "screenshots":["toki/shot-1.jpg","toki/shot-2.jpg","toki/shot-3.jpg","toki/shot-4.jpg"],
 "achievements":[{"id":a[0],"name":a[2],"name_de":a[3],"description":a[4],"description_de":a[5],"icon":a[1]} for a in A],
 "boards":[
  {"id":"","name":"Airport score","name_de":"Flughafen-Punkte"},
  {"id":"daily","name":"Daily challenge","name_de":"Tagesaufgabe","score_order":"high","score_format":"points","day_list":True},
  {"id":"hard","name":"Hard career","name_de":"Karriere auf Schwer","score_order":"high","score_format":"points"},
  {"id":"pax-day","name":"Passengers in one day","name_de":"Passagiere an einem Tag","score_order":"high","score_format":"points"},
  {"id":"flights-day","name":"Flights in one day","name_de":"Flüge an einem Tag","score_order":"high","score_format":"points"},
 ]}
open("toki.json","w").write(json.dumps(j,ensure_ascii=False,indent=2)+"\n")
print(len(desc),len(desc_de),len(controls),len(controls_de),len(A))
