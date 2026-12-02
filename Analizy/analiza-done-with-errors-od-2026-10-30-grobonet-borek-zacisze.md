# Analiza: `done_with_errors` od 2026-10-30 — Grobonet po Wszystkich Świętych, ewidencja grobów Borku i ogłoszenia Klinów Zacisze

- **Data analizy:** 2026-12-02 (pomiary na żywo ok. 04:33–04:40 UTC)
- **Temat:** Przyczyna statusu `done_with_errors`, który utrzymuje się od około miesiąca, weryfikacja hipotezy o blokadach związanych ze Świętem Zmarłych i ocena, czy da się to naprawić bez obchodzenia zabezpieczeń stron.
- **Stan repozytorium:** gałąź `claude/quirky-euler-sq73fb`, commit `576fe73` („Refresh Nekrolog data”, przebieg z 2026-12-02 04:13 UTC).
- **Aktualizacja 2026-12-02 (uzupełnienie i wdrożenie):** użytkownik zweryfikował w przeglądarce wyszukiwarkę grobów Borku (§9) i polecił wdrożyć R2 w obu wariantach, a pozostałe poprawki — zgodnie z rekomendacjami tej analizy. Wdrożono R1, R2, R3, R4 (wariant A) i R5 (§10). Zmiany w kodzie opisuje sekcja „Zmiany wykonane w kodzie” na końcu dokumentu. Treść §1–§8 opisuje stan z chwili analizy i nie była przepisywana; zdania, które straciły aktualność, mają odsyłacze.
- **Powiązane analizy:** `analiza-done-with-errors-grobonet-salwator-cloudflare.md` (blokada Grobonetu, próg 14 dni, hipoteza o szczycie ruchu przed 1 listopada), `analiza-naprawa-zrodel-i-nowe-zrodla-kapelanka-rakowicki.md` (wdrożenie źródeł parafialnych i ewidencji Borku 2026-10-27, decyzja R8), `analiza-status-done-with-errors-cloudflare-debniki.md` (zasada nieobchodzenia zabezpieczeń).

---

## 1. Oryginalny pełny prompt użytkownika

```text
Zapoznaj się z kodem aplikacji oraz problemami opisanymi w folderze Analizy/

Od ok miesiąca aplikacja zwraca błąd "Status: done_with_errors".
Podejrzewałeś, że ma to związek z jakimiś blokadami nałożonymi przy okazji Święta Zmarłch. Chiciałeś wrócić do tematu błędu w późniejszym terminie.

Więc przygotuj teraz nową analizę dotyczącą tego błędu. Sprawdź co jest przyczyną i czy można to naprawić bez obchodzenia zabezpieczeń stron.
```

---

## 2. Najważniejsze w skrócie

1. **To nie jest jedna świąteczna blokada, tylko trzy niezależne usterki.** Status `done_with_errors` trwa nieprzerwanie od przebiegu **2026-10-30 13:57 UTC**: 63 kolejne przebiegi, ostatni „czysty” przebieg — 2026-10-29 23:12 UTC. Komunikat z 2026-12-02:
   - `Kraków Salwator – Groby (Grobonet): HTTP 403 … trwa 43 dni; przekroczono próg 14 dni` — od 2026-11-03;
   - `Cmentarz Borek Fałęcki – Ewidencja grobów: HTTP 404` — od 2026-10-30 (to ono zapoczątkowało „miesiąc błędów”);
   - `Parafia św. Rafała Kalinowskiego (Kliny Zacisze) – Ogłoszenia: HTTP 404` — od 2026-11-15, na zmianę z „Brak rekordów w N kolejnych przebiegach”.
2. **Hipoteza o przejściowej blokadzie Grobonetu na Wszystkich Świętych nie potwierdziła się.** Dziś, miesiąc po 1 listopada, cała strefa `grobonet.com` nadal odpowiada Cloudflare Managed Challenge (`403`, `cType: 'managed'`), także `robots.txt` i strona główna dostawcy. To trwała decyzja dostawcy. **Bez obchodzenia zabezpieczenia nie da się jej naprawić.** Pozostają: wyłączenie źródła, prośba do dostawcy albo do parafii o dostęp, ręczne sprawdzanie przez człowieka w przeglądarce.
3. **Ewidencja grobów Borku nie jest zablokowana — plik danych zmienił adres.** Serwer `zwycieska.eparafia.pl` działa (ogłoszenia i intencje pogrzebowe z tego samego hosta dają 200), zniknął tylko plik `…/strona_3955/pio_2480.txt`. Stało się to między 2026-10-29 23:12 a 2026-10-30 13:57 UTC, czyli tuż przed 1 listopada. Najpewniej parafia wgrała zaktualizowaną ewidencję cmentarza i system eParafia nadał plikowi nową nazwę. **Da się to naprawić bez obchodzenia czegokolwiek:** trzeba wziąć adres pliku ze strony „Znajdź grób”, tak jak robi to przeglądarka.
4. **Ogłoszenia Klinów Zacisze przeniesiono pod nowy adres.** Wpis `/2026/03/ogloszenia-parafialne/` zwraca 404, a menu strony prowadzi teraz do `/2026/11/ogloszenia-parafialne/`. Istniejący parser na nowej stronie działa bez zmian: rozpoznał 42 nagłówki dat i 4 zmarłych, w tym wpis z 29.11.2026. **Da się to naprawić bez obchodzenia czegokolwiek.**
5. **Obserwacja dodatkowa — hostingowe wyzwanie anty-botowe na stronie Klinów Zacisze.** Przy trzecim kolejnym żądaniu serwer zwrócił stronę „One moment, please...” z kodem **200** (skrypt przeładowujący stronę po 5 s). To wyjaśnia przebiegi z 27–29.11, w których **oba** źródła tej parafii (ogłoszenia i intencje) były „puste” mimo HTTP 200. Tego zabezpieczenia nie obchodzimy. Aplikacja powinna jednak rozpoznawać taką stronę jako blokadę, a nie jako pusty wynik.
6. **Uwaga z przeglądu kodu:** `fetchText` po każdej odpowiedzi 403 ponawia żądanie przez `curl` z nagłówkiem przeglądarki Chrome (`BROWSER_USER_AGENT`). Przy Grobonecie dzieje się to w każdym przebiegu od 44 dni. To podanie się za przeglądarkę po jawnej odmowie dostępu, więc stoi w sprzeczności z przyjętą zasadą nieobchodzenia zabezpieczeń, choć wobec Cloudflare jest nieskuteczne. Rekomendacja R5.

---

## 3. Zakres i metodyka

### 3.1. Zakres

- Kod: `scripts/nekrolog_core.mjs` (definicje źródeł, `PARISH_PROFILES`, `parseParishSource`, `parseEparafiaEwidencjaGrobow`, `classifySourceOutcome`, `resolveJobOutcome`), `scripts/fetch.mjs` (`fetchText`, `attemptOnce`, `createHttpSession`), `.github/workflows/*.yml`.
- Dane: `data/job.json`, `data/source_health.json`, `data/source_cache.json` w bieżącym commicie oraz `data/job.json` we **wszystkich 65 commitach od 2026-10-29** (historia repozytorium była płytka — pobrano ją w całości z `origin/main`).
- Wcześniejsze analizy z folderu `Analizy/` (przede wszystkim Grobonet i wdrożenie z 2026-10-27).

### 3.2. Ruch sieciowy wykonany podczas analizy

Wszystkie żądania wysłano z kontenera asystenta, z nagłówkiem aplikacji `nekrolog-refresh-bot/1.0`, bez nagłówków przeglądarki, z odstępem ok. 1 s. Nie obchodzono żadnego zabezpieczenia.

| Godzina (UTC) | Adres | Wynik |
|---|---|---|
| 04:33:04 | `krakowsalwator.grobonet.com/grobonet/start.php` | 403, „Just a moment...”, `cType: 'managed'` |
| 04:33:05 | `krakowsalwator.grobonet.com/robots.txt` | 403, jw. |
| 04:33:06 | `www.grobonet.com/` | 403, jw. |
| 04:33:09 | `www.kalinowski.malopolska.pl/robots.txt` | 200 — `User-agent: *`, blokuje tylko `/wp-admin/` |
| 04:33:13 | `www.kalinowski.malopolska.pl/2026/03/ogloszenia-parafialne/` | **404** („Strona nie została znaleziona”), menu wskazuje `/2026/11/ogloszenia-parafialne/` |
| 04:33:15 | `zwycieska.eparafia.pl/robots.txt` | 200 — patrz §3.3 |
| ok. 04:36 | `www.kalinowski.malopolska.pl/2026/11/ogloszenia-parafialne/` | **200**, 205 KB, pełne ogłoszenia |
| ok. 04:36 | `www.kalinowski.malopolska.pl/wp-sitemap-posts-post-1.xml` | **200, ale strona „One moment, please...”** — hostingowe wyzwanie JS; po nim dalszych żądań do tego hosta nie wysyłano |
| ok. 04:38 | `web.archive.org` (API CDX) | brak połączenia z tego środowiska (proxy zamknęło tunel) |

### 3.3. Czego świadomie nie zrobiono

- **Nie pobierano żadnej strony `zwycieska.eparafia.pl` poza `robots.txt`.** Zarządzany przez Cloudflare `robots.txt` platformy eParafia zawiera `User-agent: Claude-User` / `Disallow: /`, czyli zakaz dla agenta AI działającego w imieniu użytkownika. Asystent wykonujący tę analizę jest takim agentem. Aplikacja (`nekrolog-refresh-bot`, bot uruchamiany według harmonogramu) podlega regule `User-agent: *` / `Allow: /` i może z tego hosta korzystać — tak samo jak w analizie z 2026-10-27 (§12.3 p. 3). Z tego powodu **nowego adresu pliku ewidencji nie ustalono** (§4.2, R2).
- Nie uruchamiano sondy GitHub Actions ani przebiegu odświeżania — workflow uruchomiony przez asystenta byłby ruchem inicjowanym przez agenta AI, także wobec eParafii.
- Nie zmieniano kodu, konfiguracji ani danych aplikacji.

---

## 4. Ustalenia

### 4.1. Oś czasu statusu

Wynik z `data/job.json` w kolejnych commitach (zmiany stanu; liczniki uproszczone):

| Pierwszy przebieg | Status | Błędy źródeł | Ostrzeżenia |
|---|---|---|---|
| 2026-10-26 14:03 | `done` | — | Grobonet (tolerowana blokada) |
| **2026-10-30 13:57** | **`done_with_errors`** | **ewidencja Borku: HTTP 404** | Grobonet |
| 2026-11-03 01:31 | `done_with_errors` | + **Grobonet: przekroczony próg 14 dni** | — |
| 2026-11-15 14:38 | `done_with_errors` | (Zacisze: pierwszy pusty odczyt, HTTP 200) | — |
| 2026-11-15 23:21 | `done_with_errors` | + **Kliny Zacisze – ogłoszenia: HTTP 404** | — |
| 2026-11-27 – 11-29 | `done_with_errors` | Zacisze na zmianę: 404 albo „Brak rekordów w N przebiegach”; 11-29 także Zacisze – intencje „Brak rekordów w 3 przebiegach” | — |
| 2026-12-02 04:13 | `done_with_errors` | Grobonet, Zacisze – ogłoszenia, ewidencja Borku | — |

Jednorazowe zdarzenia w tym okresie, które same się wycofały i **nie są przyczyną** trwałego statusu: Płaszów – intencje HTTP 403 (2026-11-22, jeden przebieg), Wola Duchacka HTTP 500 (2026-11-23, jeden przebieg), ostrzeżenia sieciowe Podwawelskie (2026-11-19) i św. Kingi (2026-11-22).

Mechanizm statusu: `resolveJobOutcome` daje `done_with_errors`, gdy **choć jedno** źródło zgłosi błąd. Wszystkie trzy usterki trzeba więc usunąć albo rozstrzygnąć, zanim status wróci do `done`.

### 4.2. Ewidencja grobów Borku Fałęckiego — plik zmienił adres

**Fakty:**

- Źródło `borek_ewidencja_grobow` pobiera stały adres `data_url` = `https://zwycieska.eparafia.pl/clients/_krakow_mbzwyciezkiej/_upload/strona_3955/pio_2480.txt` z nagłówkiem `If-Modified-Since`.
- Do przebiegu 2026-10-29 23:12 UTC serwer odpowiadał `304 Not Modified` (zapisany `Last-Modified: Mon, 26 Oct 2026 15:39:34 GMT`, 10 366 wpisów). Od przebiegu 2026-10-30 13:57 UTC odpowiada **404**, bez przerwy, w 63 przebiegach.
- W tych samych przebiegach `borek_ogloszenia` i `borek_intencje_pogrzebowe` (ten sam host) dostają 200 i zwracają rekordy (dziś odpowiednio 1 i 158). **Host działa i nie blokuje aplikacji** — 404 dotyczy wyłącznie pliku.
- 404 to odpowiedź „nie ma takiego zasobu”, a nie odmowa dostępu (odmowa to 401/403 albo strona wyzwania).

**Wniosek (wysokie prawdopodobieństwo, niezweryfikowane bezpośrednio — §3.3; *potwierdzony przez użytkownika: nowy plik `pio_2507.txt`, §9*):** parafia wgrała nową wersję ewidencji cmentarza (typowa aktualizacja przed 1 listopada), a system eParafia zapisał ją pod nową nazwą (`pio_NNNN.txt` albo inny katalog `strona_…`). Strona „Znajdź grób” wskazuje już nowy plik, aplikacja ma zaszyty stary adres. **Związek ze Świętem Zmarłych jest więc prawdopodobny, ale to nie blokada, tylko aktualizacja danych.**

**Wada w kodzie:** adres pliku jest zaszyty w definicji źródła (`REQUIRED_SOURCES` i `config/sources.json`), choć analiza z 2026-10-27 opisała go jako plik, który „pobiera wyszukiwarka «Znajdź grób»”. Strona wyszukiwarki (`url`/`list_url`) nie jest w ogóle odczytywana, więc każda ponowna publikacja pliku psuje źródło.

**Skutek dla monitoringu:** sekcja grobów pokazuje dziś `graves_total: 1` (tylko obserwowany grób Adama Gawina z lokalizatora ZCK). Dziewięć wpisów „Gawin” z Borku jest niewidocznych, a nowy pochówek na tym cmentarzu nie zostałby wykryty. Zapisany stan w `data/source_cache.json` jest nienaruszony — błąd odczytu go nie nadpisuje.

**Czy da się naprawić bez obchodzenia zabezpieczeń: tak.** Odczyt adresu pliku ze strony „Znajdź grób” to dokładnie to, co robi przeglądarka każdego odwiedzającego. Robot aplikacji jest dopuszczony przez `robots.txt` (`User-agent: *` / `Allow: /`; katalog `/clients/` nie jest wyłączony).

### 4.3. Kliny Zacisze — ogłoszenia pod nowym adresem

**Fakty:**

- Źródło `zacisze_ogloszenia` czyta stały adres wpisu WordPress `/2026/03/ogloszenia-parafialne/`. Strona przez cały rok była jednym wpisem z marca, uzupełnianym co tydzień nowym blokiem „Kraków DD.MM.RRRR”.
- 2026-11-15 14:38 UTC wpis odpowiedział jeszcze 200, ale bez rozpoznawalnej treści (`empty`). Od 2026-11-15 23:21 odpowiada 404. Dziś (04:33 UTC) — 404 „Strona nie została znaleziona”.
- Menu na każdej stronie parafii (także na stronie 404) prowadzi teraz do `https://www.kalinowski.malopolska.pl/2026/11/ogloszenia-parafialne/`. Wpis ma 205 KB i zawiera bloki od „Kraków 29.11.2026” wstecz (22.11, 08.11, 01.11, 25.10, …).
- **Test parsera na pobranej stronie** (lokalnie, `parishRowsFromDocument` z istniejącym profilem `zacisze_ogloszenia`, data odniesienia 2026-12-02): `structure = 42` (rozpoznane nagłówki dat), zmarli: Krzysztof Maj (ogłoszenie 29.11.2026), Paweł Jasiński (01.11.2026), Irena Szczepańska (11.10.2026), Zbigniew Krajanowski (03.10.2026). Parser działa bez zmian — trzeba zmienić tylko adres.

**Wniosek:** parafia utworzyła nowy wpis z ogłoszeniami (permalink z datą listopada), a stary usunęła. Brak związku ze Świętem Zmarłych i z jakimkolwiek zabezpieczeniem. Taka zmiana może się powtórzyć przy każdym „odświeżeniu” wpisu przez parafię.

**Czy da się naprawić bez obchodzenia zabezpieczeń: tak** — nowy adres jest jawnie podlinkowany w menu strony.

### 4.4. Kliny Zacisze — hostingowe wyzwanie anty-botowe (zabezpieczenie)

**Fakty:**

- Trzecie z kolejnych żądań asystenta do `kalinowski.malopolska.pl` (mapa witryny WordPress) dostało zamiast treści stronę **„One moment, please...”** z animacją i skryptem `window.location.reload()` po 5 s, z kodem **HTTP 200**. To mechanizm weryfikacji odwiedzającego po stronie serwera lub hostingu — zabezpieczenie, którego nie obchodzimy.
- W przebiegach 2026-11-27 02:05, 2026-11-28 01:50, 2026-11-28 16:04 i 2026-11-29 00:20 UTC **oba** źródła tej parafii (`zacisze_ogloszenia` i `zacisze_intencje`, która normalnie zwraca ok. 50 intencji) dostały HTTP 200 i zero rekordów. W pozostałych przebiegach intencje działały, a ogłoszenia dawały 404. Taki wzór pasuje do strony wyzwania z kodem 200.
- Aplikacja traktuje taką odpowiedź jak zwykłą stronę: parser nic w niej nie znajduje, rośnie licznik `empty_streak`, a po trzech przebiegach pojawia się błąd „Brak rekordów w N kolejnych przebiegach — prawdopodobna zmiana struktury strony” (tak było 2026-11-29 dla intencji). **Diagnoza w komunikacie jest wtedy myląca:** to nie zmiana struktury, tylko blokada.

**Wniosek:** to zabezpieczenie włącza się okresowo (prawdopodobnie przy kilku żądaniach w krótkim czasie albo przy podwyższonym ruchu). Aplikacja wysyła do tego hosta 2 żądania na przebieg z odstępem ok. 10 s, co zwykle przechodzi. **Obejścia nie należy budować.** Należy natomiast (a) rozpoznawać stronę wyzwania jako `blocked`, (b) nie zwiększać liczby żądań do tego hosta — patrz R3.

**Brak bezpośredniego dowodu:** aplikacja nie zapisuje tytułu ani rozmiaru strony przy pustym wyniku, więc rozpoznanie przebiegów 27–29.11 jako wyzwania jest wnioskiem z wzoru, a nie z zapisu odpowiedzi.

### 4.5. Grobonet (Salwator) — blokada trwała, hipoteza świąteczna obalona

**Fakty:**

- Blokada od 2026-10-19 22:50 UTC (`blocked_since`). Tolerancja 14 dni minęła 2026-11-02, od przebiegu 2026-11-03 01:31 UTC źródło jest błędem przebiegu — zgodnie z projektem (analiza Grobonetu, wariant A).
- Dziś: `krakowsalwator.grobonet.com/grobonet/start.php`, `…/robots.txt` i `www.grobonet.com/` — wszystkie **403, Cloudflare Managed Challenge (`cType: 'managed'`)**. Obraz identyczny z 2026-10-25 i 2026-10-27. Ostatni udany odczyt: 2026-10-19 14:31 UTC.
- Blokada obejmuje całą strefę dostawcy (wszystkie cmentarze na platformie), nie tylko ten projekt.

**Weryfikacja hipotezy z analizy Grobonetu (§3.5 i §10.4 tamtej analizy):** zakładano, że wyzwanie włączono awaryjnie na czas szczytu ruchu przed 1 listopada i że zniknie po świętach. Kontrola w zaplanowanym oknie (2026-11-08 – 11-15) w danych nie wykazała zmiany. Dziś, **31 dni po 1 listopada i 44 dni od początku blokady**, wyzwanie nadal działa. **Hipoteza nie potwierdziła się** — trzeba przyjąć, że to stała polityka dostawcy.

**Czy da się naprawić bez obchodzenia zabezpieczeń: nie.** Managed Challenge wymaga wykonania JavaScriptu i weryfikacji przeglądarki. Każdy automat, który by je przechodził (przeglądarka sterowana skryptem, usługi rozwiązujące wyzwania, proxy rezydencjalne, podrabianie odcisku TLS), to obejście zabezpieczenia — wykluczone decyzją z analiz Dębnik i Grobonetu. Legalne drogi są tylko poza kodem: zgoda dostawcy lub parafii albo ręczny odczyt przez człowieka.

**Skutek utraty źródła:** baza Salwatora miała 12 historycznych grobów osób o nazwisku Gawin (stan z 2026-10-19). Źródło miało sens wyłącznie jako wykrywacz nowego pochówku na tym cmentarzu. Grób Adama Gawina jest na Cmentarzu Rakowickim (komunalnym), obserwowanym przez lokalizator ZCK, który działa.

### 4.6. Ponawianie z nagłówkiem przeglądarki po 403 (`scripts/fetch.mjs`)

`attemptOnce` po odpowiedzi 403 (i po statusach przejściowych) wywołuje `fetchViaCurl(url, timeoutMs, true)`, który wysyła `User-Agent: Mozilla/5.0 … Chrome/124.0`, `Accept-Language`, `Referer` i `Upgrade-Insecure-Requests`. Przy Grobonecie dzieje się to w każdym przebiegu od 2026-10-19.

- Dziś jest to nieskuteczne: Cloudflare ocenia reputację IP i wykonanie JavaScriptu, nie nagłówki (potwierdzone w analizach Dębnik i Grobonetu).
- Mimo to jest to **przedstawianie się jako przeglądarka po jawnej odmowie dostępu robotowi** — formalnie próba ominięcia zabezpieczenia, sprzeczna z zasadą przyjętą w projekcie i z zasadą sesji HTTP („sesja nie podszywa się pod nic”). Przy innym, słabszym zabezpieczeniu mogłaby po cichu zadziałać, a projekt nie zauważyłby, że obchodzi blokadę.
- Ten mechanizm **nie jest przyczyną** obecnego błędu. Ujawnił się przy przeglądzie kodu pod kątem pytania „czy naprawić bez obchodzenia zabezpieczeń”.

---

## 5. Wnioski

1. **Przyczyną trwającego od 2026-10-30 statusu `done_with_errors` są trzy niezależne usterki** — dwie zmiany adresów po stronie parafii i jedna trwała blokada dostawcy.
2. **Ze Świętem Zmarłych związane są dwie z nich, ale inaczej, niż zakładano:**
   - Grobonet — blokada zaczęła się przed świętami, ale **nie była przejściowa**. Hipoteza obalona.
   - Borek — najpewniej aktualizacja ewidencji cmentarza przed 1 listopada, która zmieniła adres pliku. To nie blokada.
   - Kliny Zacisze — zmiana adresu 2026-11-15, bez związku ze świętami.
3. **Dwie z trzech usterek (Borek, Zacisze) da się w pełni usunąć bez obchodzenia czegokolwiek.** Wystarczy czytać adres ze strony, na której właściciel go publikuje (menu WordPress, strona „Znajdź grób”), zamiast trzymać go na sztywno w konfiguracji.
4. **Grobonetu nie da się naprawić bez obchodzenia zabezpieczeń.** Status wróci do `done` dopiero po decyzji: wyłączenie źródła albo legalne uzyskanie dostępu poza kodem.
5. **Na stronie Klinów Zacisze okresowo działa hostingowe wyzwanie z kodem 200.** Aplikacja błędnie raportuje je jako „prawdopodobną zmianę struktury strony”.
6. **`fetchText` po 403 przedstawia się jako przeglądarka.** Warto to usunąć, żeby projekt był spójny z własną zasadą nieobchodzenia zabezpieczeń.

---

## 6. Rekomendacje

Kolejność według stosunku korzyści do kosztu. Po wdrożeniu R1, R2 i R4 (wariant A) status wraca do `done`.

### R1. Kliny Zacisze — nowy adres i samonaprawa z menu *(priorytet 1, mała zmiana)*

- **Natychmiast:** w `REQUIRED_SOURCES` **i** w `config/sources.json` (zapisana konfiguracja wygrywa przy scalaniu) zmienić `url`/`list_url` źródła `zacisze_ogloszenia` na `https://www.kalinowski.malopolska.pl/2026/11/ogloszenia-parafialne/`. Poprawić także adres w sondzie (`.github/workflows/debniki-probe.yml`) i w `Instrukcja_odczytu_zrodel_Nekrolog.md`.
- **Trwale:** gdy zapisany adres zwraca 404, odczytać z tej samej odpowiedzi 404 (strona błędu ma pełne menu) link pasujący do `/\/(\d{4})\/(\d{2})\/ogloszenia-parafialne\/?$/`, wybrać najnowszy według `RRRR/MM` i pobrać go. Nowy adres zapisać w stanie źródła (`data/source_cache.json`), żeby kolejne przebiegi szły od razu pod niego. W zwykłym przebiegu nie przybywa ani jedno żądanie, a przy przeniesieniu — jedno.
- **Nie** przestawiać źródła na tryb `latest_link` ze strony głównej — to stałe dodatkowe żądanie do hosta, który ma wyzwanie anty-botowe (R3).
- Test: zrzut strony 404 z menu (przycięty) i zrzut nowego wpisu (zanonimizowany, jak pozostałe zrzuty parafialne).

### R2. Ewidencja grobów Borku — adres pliku ze strony „Znajdź grób” *(priorytet 1)*

- *(Wykonane przez użytkownika — §9; wdrożone — §10.)*
- **Natychmiast (wymaga człowieka):** użytkownik otwiera w przeglądarce `https://zwycieska.eparafia.pl/znajdz-grob`, wyszukuje dowolne nazwisko i w narzędziach deweloperskich (F12 → Sieć/Network, filtr `txt` albo `_upload`) odczytuje nowy adres pliku. Wpisuje go jako `data_url` w `REQUIRED_SOURCES` i `config/sources.json` (oraz w sondzie). Asystent nie może tego zrobić sam — §3.3.
- **Trwale:** gdy `data_url` zwraca 404, pobrać stronę `list_url` (`/znajdz-grob`), znaleźć w niej adres pliku (wzorzec `/_upload/[^"']+\.txt`, ewentualnie adres w skrypcie inicjującym wyszukiwarkę), zapisać go w stanie źródła i ponowić zapytanie — **bez** `If-Modified-Since`, bo to nowy plik. Zwykły przebieg nadal kończy się jednym zapytaniem warunkowym (304).
- **Weryfikacja przed wdrożeniem trwałego wariantu** *(rozstrzygnięta — adres jest wprost w HTML, §9)*: struktury strony „Znajdź grób” nie da się sprawdzić z kontenera asystenta (zakaz `Claude-User`). Jeśli adres pliku nie występuje w HTML, tylko jest składany przez JavaScript, wariant trwały wymaga zrzutu strony dostarczonego przez użytkownika albo pozostaje przy wariancie ręcznym.
- **Przy pierwszym odczycie nowego pliku** zachować listę `first_seen`. Klucz wpisu to kwatera + grób + imię i nazwisko + rok zgonu, więc przy przenumerowaniu grobów w nowej wersji ewidencji dotychczasowe wpisy „Gawin” pojawią się w sekcji grobów jako „nowe od dziś”. Na Discord nie trafią — alarm wywołują tylko trafienia fraz („Helena Gawin” i odmiany), a takiego wpisu w ewidencji Borku nie ma. Warto jednak jednorazowo przejrzeć pierwszy wynik albo przy zmianie pliku potraktować go jako nową listę bazową.

### R3. Rozpoznawanie stron wyzwań z kodem 200 jako blokady *(priorytet 2)*

- Wspólna funkcja `looksLikeChallengePage(html)` z jawnymi znacznikami: `<title>One moment, please...</title>`, `<title>Just a moment...</title>`, `cType: '`, `/cdn-cgi/challenge-platform/`, `sgcaptcha`. Trafienie → `parser_status: 'blocked'` (tak samo jak 403), a nie `empty`.
- Skutek: zamiast mylącego „prawdopodobna zmiana struktury strony” pojawi się prawdziwa przyczyna. Pojedyncza blokada nie nabija licznika pustych przebiegów. Źródło **nie** dostaje flagi `external_block_tolerated` — powtarzające się blokady mają być widoczne jako błąd.
- Przy wyniku pustym zapisywać w diagnostyce tytuł strony i rozmiar odpowiedzi — przyszłe analizy nie będą musiały wnioskować z wzoru (§4.4).
- Utrzymać obecny rytm: 2 żądania do `kalinowski.malopolska.pl` na przebieg, rozdzielone innymi źródłami. **Nie** dodawać ponowień przy stronie wyzwania i **nie** rozwiązywać wyzwania.

### R4. Grobonet — decyzja *(priorytet 1, decyzja użytkownika)*

Warunek z decyzji R8 („jeśli blokada się utrzyma — ustalić przyczynę i ewentualnie wyłączyć źródło”) jest spełniony: przyczyna to stała polityka Cloudflare u dostawcy, która trwa 44 dni i przetrwała okres świąteczny.

| Wariant | Opis | Skutek dla statusu | Ocena |
|---|---|---|---|
| **A. Wyłączyć (zalecany)** | `enabled: false` w `REQUIRED_SOURCES` i `config/sources.json`, z komentarzem o dacie i przyczynie; flaga `external_block_tolerated` i definicja zostają, żeby powrót był zmianą jednego pola | `done` po R1 i R2 | uczciwy obraz stanu; utrata niewielka (§4.5) |
| B. Prośba o dostęp | e-mail do dostawcy Grobonet lub do parafii Najświętszego Salwatora: niekomercyjny monitoring jednego nazwiska, 1–2 zapytania na dobę, jawny User-Agent; prośba o dopuszczenie robota albo o okresowy eksport | do czasu odpowiedzi — jak A | legalne, wynik niepewny; można łączyć z A |
| C. Ręczna kontrola | użytkownik raz w miesiącu sprawdza w przeglądarce wyszukiwarkę Salwatora („Gawin”, „Dereń”) — człowiek przechodzi wyzwanie legalnie | — | można łączyć z A |
| D. Dłuższa tolerancja | podnieść próg (np. do 60 dni) | `done` do ok. 2026-12-18, potem znowu błąd | **odradzany** — przesłanki przejściowości już nie ma, to tylko odsunięcie problemu |

Wariant A trzeba odnotować w README (§ o tolerowanych blokadach) i w opisie źródła w interfejsie. Sonda (`debniki-probe.yml`) może dalej zawierać Grobonet, żeby ręczne uruchomienie pokazało ewentualne zdjęcie blokady.

### R5. Usunąć podawanie się za przeglądarkę po 403 *(priorytet 2)*

- W `attemptOnce` przy statusie **403** nie wywoływać `fetchViaCurl(..., true)`. Odpowiedź 403 zwracać od razu jako ostateczną (parsery i tak oznaczą ją `blocked`).
- Przy statusach przejściowych (5xx, 429) i błędach sieci zostawić ewentualne awaryjne `curl` **z nagłówkiem bota** — tam chodzi o inną bibliotekę sieciową, a nie o inną tożsamość. Rozważyć usunięcie `BROWSER_USER_AGENT` w ogóle.
- Zaktualizować README (opis `scripts/fetch.mjs`) i dopisać test w `tests/fetch.test.mjs`, że po 403 nie następuje żadne ponowienie (obecne testy sprawdzają tylko, że 403 nie jest statusem przejściowym).
- Zmiana nie wpłynie na żadne działające dziś źródło: Grobonet (jedyne źródło z trwałym 403) i tak nie przechodzi. Trzeba tylko sprawdzić w historii `data/job.json`, czy któreś źródło nie dostawało 200 wyłącznie z drogi „przeglądarkowej” — w diagnostyce brak takiego znacznika, więc przed zmianą warto dodać jednorazowo logowanie, która droga dała 200.

### R6. Odporność na zmiany adresów — zasada ogólna *(priorytet 3)*

Dwie z trzech usterek to sztywno zapisane adresy, które właściciel strony zmienia przy zwykłej pracy redakcyjnej. Przy kolejnych źródłach (i przy przeglądzie istniejących: `kliny_borkowskie_ogloszenia`, `podwawelskie_*`, `jozef_ogloszenia`) preferować adres strony stałej (menu, strona kategorii, strona wyszukiwarki), a dokument docelowy odczytywać z niej albo odnajdywać dopiero po 404 — jak w R1.

---

## 7. Ryzyka

| Ryzyko | Prawdopodobieństwo | Skutek | Ograniczenie |
|---|---|---|---|
| Nowy plik ewidencji Borku ma inną strukturę (pola, kodowanie) | niskie–średnie | `parser_broken` po zmianie adresu | błąd jest jawny (`parseEwidencjaGrobowJson` rzuca wyjątek); poprawka parsera na zrzucie |
| Przenumerowanie grobów w nowej ewidencji → stare wpisy „Gawin” jako nowe | średnie | sekcja grobów pokazuje 9 „nowych” wpisów z historycznymi latami zgonu (bez alarmu Discord — nie pasują do fraz) | wpisy z rokiem zgonu sprzed ponad roku pasujące do fraz są już pomijane; pierwszy wynik przejrzeć (R2) |
| Strona „Znajdź grób” składa adres pliku w JavaScripcie | nieznane | trwały wariant R2 niewykonalny bez zrzutu strony | wariant ręczny R2; zrzut od użytkownika |
| Częstsze wyzwanie na `kalinowski.malopolska.pl` | średnie | okresowo puste źródła Zacisze | R3 (poprawna klasyfikacja), bez dodatkowych żądań (R1) |
| Parafia znów przeniesie wpis ogłoszeń | średnie | ponowny 404 | samonaprawa z menu (R1) |
| Utrata nowego pochówku na Salwatorze po wyłączeniu Grobonetu | niskie | brak wykrycia na tym jednym cmentarzu | R4 B i C; grób Adama Gawina jest na Rakowickim (ZCK) |
| Usunięcie drogi „przeglądarkowej” wyłączy źródło, które po cichu z niej korzystało | niskie | nowe 403 w diagnostyce | jednorazowe logowanie drogi przed zmianą (R5) |
| Ocena prawna obejścia (dla porządku) | — | — | żadna rekomendacja nie obchodzi zabezpieczeń; R5 usuwa jedyny element kodu, który formalnie na to wygląda |

---

## 8. Następne kroki

1. **Decyzja użytkownika** w sprawie Grobonetu (R4: A, ewentualnie z B lub C) i zakresu wdrożenia (R1–R6).
2. **Użytkownik:** odczytać w przeglądarce nowy adres pliku ewidencji Borku (R2, krok „natychmiast”) i przekazać go do wdrożenia.
3. Wdrożenie R1 + R2 + R4 — po nim pierwszy przebieg produkcyjny powinien dać `done`. Sprawdzić w `data/job.json`: `zacisze_ogloszenia` → `ok`; `borek_ewidencja_grobow` → `200`, `total_records` ok. 10 tys.; brak błędów.
4. R3 i R5 jako osobna, mniejsza zmiana (klasyfikacja blokad i porządek w `fetch.mjs`), z testami.
5. Po wdrożeniu dopisać do tego pliku sekcję „Zmiany wykonane w kodzie” (`AGENTS.md` §4).
6. Ewentualnie za ok. 1–2 miesiące: ręczne uruchomienie sondy, żeby sprawdzić Grobonet, Dębniki i MB Saletyńskiej (wszystkie za Cloudflare).

---

## 9. Uzupełnienie R2 — weryfikacja wyszukiwarki grobów przez użytkownika (2026-12-02)

### 9.1. Pełny prompt użytkownika (uzupełnienie)

```text
Uzupełnienie analizy z 2026-12-02 — rekomendacja R2.
Samodzielnie zweryfikowałem działanie wyszukiwarki grobów Borku Fałęckiego w przeglądarce Chrome.
Potwierdzone informacje:

* Wyszukiwarka działa prawidłowo.
* Nowy plik ewidencji to `pio_2507.txt`.
* Żądanie XHR zwraca HTTP 200.
* Rozmiar transferu wynosi 162 kB.
* Pełny adres nowego pliku:

https://zwycieska.eparafia.pl/clients/_krakow_mbzwyciezkiej/_upload/strona_3955/pio_2507.txt

* Adres pliku znajduje się bezpośrednio w kodzie źródłowym HTML strony https://zwycieska.eparafia.pl/znajdz-grob.
* Plik jest pobierany za pomocą następującej instrukcji JavaScript:


```
$.getJSON("https://zwycieska.eparafia.pl/clients/_krakow_mbzwyciezkiej/_upload/strona_3955/pio_2507.txt", function(data) {
```

Dane są następnie filtrowane po stronie przeglądarki, m.in. z wykorzystaniem pól `data[i].Nazwisko` oraz `data[i].Imie`.
Decyzja dotycząca R2:
Można wdrożyć zarówno wariant natychmiastowy, jak i wariant trwały.
W wariancie trwałym aplikacja powinna po otrzymaniu HTTP 404 pobierać stronę `list_url` i odczytywać aktualny adres ewidencji bezpośrednio z instrukcji `$.getJSON()` zapisanej w HTML. Nie ma potrzeby wykonywania JavaScript ani korzystania z automatyzacji przeglądarki.
Należy zweryfikować adres i poprawność struktury nowego pliku przed zapisaniem go w stanie źródła. Pierwsze pobranie nowego pliku powinno odbywać się bez nagłówka `If-Modified-Since`.
Zachowaj dotychczasowe zasady nieobchodzenia zabezpieczeń, istniejące dane historyczne oraz mechanizm `first_seen`.
Uzupełnij wcześniejszą analizę o powyższe ustalenia i uwzględnij je przy przygotowywaniu implementacji R2.
```

Kolejna wiadomość użytkownika, wysłana w trakcie wdrożenia (pełna treść):

```text
Resztę poprawek zrób zgodnie z własną rekomendacją.
```

### 9.2. Co ustalenia zmieniają

1. **Hipoteza z §4.2 potwierdzona.** Stary plik `pio_2480.txt` zastąpiono plikiem `pio_2507.txt` w tym samym katalogu (`strona_3955`). Serwer odpowiada 200, a wyszukiwarka działa. To aktualizacja danych, nie blokada.
2. **Wariant trwały R2 jest wykonalny bez wykonywania JavaScriptu.** Adres pliku jest literałem w instrukcji `$.getJSON("…", function(data) {` w HTML strony `list_url`. Wystarczy wyrażenie regularne na tekście strony — tak samo czyta go przeglądarka przed uruchomieniem skryptu. Ryzyko z §7 („adres składany przez JavaScript”) nie występuje.
3. **Struktura pliku do sprawdzenia:** wyszukiwarka filtruje po polach `Nazwisko` i `Imie` — to minimalny kontrakt pliku. Pozostałe pola (`IdGrobu`, `NrKwatery`, `NrGrobu`, `RokZgonu`) są opcjonalne dla walidacji, bo nie potwierdzono ich w nowym pliku. Ich brak da puste kwatery w opisie, a nie błąd.
4. **Rozmiar transferu 162 kB** wobec ok. 1,2 MB starego pliku: najpewniej transfer skompresowany (gzip/brotli) — tekst JSON kompresuje się kilkukrotnie. Nie da się tego rozstrzygnąć z kontenera asystenta. Dlatego diagnostyka pierwszego przebiegu pokazuje `total_records` nowego pliku obok `previous_total_records` (10 366). Wyraźny spadek liczby wpisów to sygnał do ręcznego sprawdzenia, a nie automatyczny błąd — parafia mogła ewidencję legalnie zmienić.
5. **Asystent nadal nie pobierał żadnej strony eParafii** (zakaz `Claude-User`, §3.3). Zrzut testowy strony „Znajdź grób” jest **odtworzony** na podstawie instrukcji przepisanej przez użytkownika i jest tak opisany w samym pliku zrzutu i w README.

---

## 10. Wdrożenie (2026-12-02)

### 10.1. Zakres

| Rek. | Stan | Zakres |
|---|---|---|
| R1 | wdrożone | Kliny Zacisze: adres `/2026/11/ogloszenia-parafialne/` w definicji i konfiguracji. Przy 404 nowy adres z menu strony błędu (najnowszy `/RRRR/MM/ogloszenia-parafialne/` tego samego hosta), zapisany w stanie źródła po udanym odczycie. W zwykłym przebiegu — jedno żądanie, jak dotąd. |
| R2 | wdrożone (oba warianty) | Natychmiastowy: `data_url` → `pio_2507.txt` (definicja, konfiguracja, sonda). Trwały: przy 404 strona `list_url`, adres z `$.getJSON()`, weryfikacja adresu i struktury, pobranie bez `If-Modified-Since`, zapis adresu w stanie dopiero po sukcesie. `first_seen` i dane historyczne zachowane (§10.3). |
| R3 | wdrożone | Rozpoznawanie stron weryfikacji z kodem 200 w `fetchText` i w sesji HTTP. Wynik: `parser_status: "blocked"`, `challenge: true`. Pierwsze wystąpienie — ostrzeżenie, seria — błąd. Bez ponowień i bez prób rozwiązania wyzwania. |
| R4 | wdrożone — wariant A | Grobonet wyłączony (`enabled: false` w definicji i konfiguracji), flaga `external_block_tolerated` i definicja zachowane. Warianty B (prośba o dostęp) i C (ręczna kontrola) pozostają do decyzji użytkownika poza kodem. |
| R5 | wdrożone | Usunięto podawanie się za przeglądarkę: brak `BROWSER_USER_AGENT`, 403 jest odpowiedzią ostateczną, awaryjne `curl` tylko przy statusach przejściowych i z nagłówkiem bota. Instrukcja odświeżania zrzutów w README używa nagłówka bota. |
| R6 | zasada | Zastosowana w R1 i R2 (odnajdywanie adresu po 404). Przegląd pozostałych źródeł pod tym kątem — bez zmian w kodzie. |

### 10.2. Zasady zachowane

- **Żadne zabezpieczenie nie jest obchodzone.** Nowe żądania to: strona wyszukiwarki Borku (tylko po 404 pliku) i nowy adres Zacisze (tylko po 404). Oba adresy właściciel publikuje jawnie na swojej stronie, oba są dopuszczone przez `robots.txt` dla `User-agent: *`. Strona weryfikacji anty-botowej kończy odczyt.
- **Stan źródła nie zmienia się przy błędzie.** Odnaleziony adres (`data_url`, `relocated_url`) trafia do `data/source_cache.json` wyłącznie z udanego odczytu — mechanizm `nextSourceCacheEntry` bez zmian.
- **Ręczna konfiguracja wygrywa ze stanem.** Stan pamięta, z jakiego adresu konfiguracji odnalazł nowy (`configured_data_url`, `relocated_from`); po ręcznej zmianie adresu w konfiguracji zapisany stan jest ignorowany.

### 10.3. Ciągłość danych ewidencji Borku

Zapisany w produkcji stan (`data/source_cache.json`, plik `pio_2480.txt`, `Last-Modified: Mon, 26 Oct 2026 15:39:34 GMT`, 10 366 wpisów, 9 wpisów „Gawin” z listą bazową `first_seen`) nie ma pola `data_url`. Pierwszy przebieg po wdrożeniu:

1. pyta o `pio_2507.txt` (adres z konfiguracji) **bez** `If-Modified-Since` — data dotyczyła starego pliku;
2. sprawdza strukturę i zapisuje stan z `data_url`, `configured_data_url` i `Last-Modified` nowego pliku;
3. zachowuje `first_seen`: wpisy obecne w starej i nowej wersji pliku (ten sam klucz: kwatera, grób, imię i nazwisko, rok zgonu) nie dostają daty „nowy wpis”. Wpisy nowe względem listy bazowej dostają datę pierwszego odczytu.

Symulacja offline na produkcyjnym stanie i wycinku pliku (bez żądań sieciowych): jedno żądanie do `pio_2507.txt` bez warunku, 9 rekordów, 0 „nowych”, `first_seen` bez zmian.

Jeżeli nowa wersja pliku przenumerowała groby, wpisy „Gawin” pojawią się w sekcji grobów jako „nowe od 2026-12-0x”. Nie wywołają alarmu Discord, bo nie pasują do fraz (§6 R2). Warto przejrzeć pierwszy przebieg.

### 10.4. Testy i weryfikacja

- `npm test`: **126/126** (przed zmianą 110). Nowe testy: 12 w `tests/refresh.parafie.test.mjs` (Kliny Zacisze, strona weryfikacji, ewidencja Borku), 3 w `tests/fetch.test.mjs`, 1 w `tests/refresh.snapshot.test.mjs` (zmieniono też 1 istniejący).
- `fetchText` na lokalnym serwerze HTTP: `403` → jedno żądanie, bez ponowienia pod innym nagłówkiem; strona „One moment, please...” z kodem 200 → `ok: false`, `challenge: true`, jedno żądanie; zwykła strona → 200. Każde żądanie z nagłówkiem `nekrolog-refresh-bot/1.0`.
- Parser Zacisze na prawdziwej stronie `/2026/11/ogloszenia-parafialne/` (pobranej w §3.2, bez nowych żądań): `ok`, 4 zmarłych (ogłoszenia z 29.11, 01.11, 11.10, 03.10).
- Nie uruchamiano przebiegu odświeżania ani sondy i nie wysyłano żadnych nowych żądań sieciowych (§3.3 nadal obowiązuje). Działanie na żywo potwierdzi pierwszy przebieg produkcyjny.

### 10.5. Następne kroki po wdrożeniu

1. Po pierwszym przebiegu produkcyjnym sprawdzić w `data/job.json`: `status: "done"`; `borek_ewidencja_grobow` — `http_status: 200`, `total_records` porównać z `previous_total_records` (10 366); `zacisze_ogloszenia` — `parser_status: "ok"`; brak `salwator_grobonet` w diagnostyce.
2. Przejrzeć sekcję grobów (czy wpisy „Gawin” z Borku nie są oznaczone jako nowe).
3. Grobonet: decyzja o wariantach B i C (poza kodem).
4. Jeśli pojawi się ostrzeżenie „strona weryfikacji anty-botowej zamiast treści” dla Klinów Zacisze — to oczekiwane; błąd dopiero przy serii.

---

## Zmiany wykonane w kodzie

### `scripts/fetch.mjs`
- Usunięto `BROWSER_USER_AGENT` i gałąź `fetchViaCurl(..., true)` z nagłówkami Chrome, `Accept-Language`, `Referer` i `Upgrade-Insecure-Requests`; usunięto ten eksport.
- `attemptOnce`: odpowiedź 403 jest zwracana od razu. Awaryjne `curl` (z nagłówkiem bota) tylko przy statusie przejściowym i przy błędzie innym niż zerwanie połączenia.
- Nowe: `looksLikeChallengePage(text)` (tytuły „One moment, please...”, „Just a moment...”, „Attention Required! | Cloudflare”, znaczniki `window._cf_chl_opt` i `/.well-known/sgcaptcha/`; celowo **bez** `/cdn-cgi/challenge-platform/`, który Cloudflare wstrzykuje do zwykłych stron) i `markChallenge(result)`. `fetchText` i `createHttpSession().request` zwracają dla takiej strony `ok: false`, prawdziwy status (200), `challenge: true`, komunikat „strona weryfikacji anty-botowej (…)” i nie ponawiają żądania.

### `scripts/nekrolog_core.mjs`
- Nowe `failureStatus(r)` i `failureDiagnostics(r)`: 403 **lub** `challenge` → `parser_status: "blocked"` (z `challenge: true` w diagnostyce), inaczej `http_error`. Zastąpiły 13 wystąpień `r.status===403?'blocked':'http_error'`.
- Nowe `isIntermittentChallenge(parsed)`. `isTransientNetworkFailure` obejmuje teraz stronę weryfikacji: pierwsze wystąpienie — ostrzeżenie, od `NETWORK_FAIL_ALERT` kolejnych — błąd (licznik `fail_streak`). Komunikat w `classifySourceOutcome` mówi wprost „strona weryfikacji anty-botowej zamiast treści”.
- `salwator_grobonet`: `enabled: false`, komentarz z datą i uzasadnieniem; `external_block_tolerated: true` bez zmian.
- `zacisze_ogloszenia`: adres `/2026/11/ogloszenia-parafialne/`; profil w `PARISH_PROFILES` dostał `relocate: /^\/(\d{4})\/(\d{2})\/ogloszenia-parafialne\/?$/`.
- Nowe `parishListUrl(source,state)` i `parishRelocationCandidate(html,source,profile,failedUrl)`. `fetchParishDocuments` przyjmuje `state`, przy 404 dla profilu z `relocate` szuka nowego adresu w menu strony błędu (ten sam host, najnowszy rok-miesiąc, inny niż niedostępny) i pobiera go. Przekazuje też znacznik `challenge`.
- `parseParishSource`: stan łączy `first_seen` (bez zmian w działaniu) z `relocated_url`/`relocated_from`/`relocated_at`. Diagnostyka: `relocated`, `document_url`, `challenge`.
- `borek_ewidencja_grobow`: `data_url` → `…/strona_3955/pio_2507.txt`, komentarz o zmianie pliku.
- Blok ewidencji Borku przepisany:
  - `parseEwidencjaGrobowJson`: odrzuca listę pustą i plik, w którym ponad 1% wpisów nie ma pól `Nazwisko` i `Imie`;
  - nowe `EWIDENCJA_GETJSON`, `isAllowedEwidencjaUrl` (HTTPS, ten sam host co `list_url`, ścieżka `/clients/…/_upload/….txt`, bez parametrów), `ewidencjaDataUrlsFromPage`, `ewidencjaDataUrl`;
  - `parseEparafiaEwidencjaGrobow`: `If-Modified-Since` tylko dla pliku, z którego pochodzą zapisane wpisy (`state.data_url`); przy 404 — strona `list_url`, dokładnie jeden poprawny adres z `$.getJSON()`, różny od niedostępnego, pobranie bez `If-Modified-Since`, walidacja struktury, potem stan z `data_url`, `configured_data_url`, `discovered_at`, `discovered_from`. `Last-Modified` nowego pliku nie dziedziczy daty starego. `first_seen` i reguła wpisów historycznych bez zmian. Diagnostyka: `data_url`, `data_url_discovered`, `previous_data_url`, `previous_total_records`.
- Eksport nowych funkcji na potrzeby testów.

### `config/sources.json`
- `salwator_grobonet.enabled: false`; `zacisze_ogloszenia.url`/`list_url` → `/2026/11/…`; `borek_ewidencja_grobow.data_url` → `pio_2507.txt`. Zapisana konfiguracja wygrywa przy scalaniu, więc zmiana jest konieczna obok definicji.

### `.github/workflows/debniki-probe.yml`
- Sonda: adres pliku ewidencji Borku (`pio_2507.txt`) i ogłoszeń Klinów Zacisze (`/2026/11/…`).

### `app.js`
- Sekcja Log: diagnostyka pokazuje stronę weryfikacji, nowy adres z menu i nowy plik ewidencji. Nagłówek listy ostrzeżeń obejmuje też pojedyncze niepowodzenia odczytu.

### Testy i zrzuty
- `tests/fetch.test.mjs`: brak tożsamości przeglądarki w module (strażnik na treść pliku), rozpoznawanie stron weryfikacji (także brak fałszywego trafienia na `/cdn-cgi/challenge-platform/`), sesja bez ponowień przy stronie weryfikacji.
- `tests/refresh.parafie.test.mjs`: przeniesienie wpisu Zacisze (odczyt z menu, stan, kolejny przebieg jednym żądaniem, pierwszeństwo konfiguracji, brak kandydata), wybór najnowszego wpisu tego samego hosta, strona weryfikacji (blokada, ostrzeżenie, błąd przy serii; 403 od razu błędem), ewidencja Borku (definicja i adres ze strony, odnalezienie po 404 bez `If-Modified-Since` z zachowaniem `first_seen`, kolejny przebieg z 304, nowy wpis z datą pierwszego odczytu, odrzucanie niedozwolonych adresów bez żądania, odrzucanie złej struktury bez zmiany stanu, ten sam lub kilka adresów, pierwszeństwo konfiguracji).
- `tests/refresh.snapshot.test.mjs`: test Grobonetu nie wymaga już `enabled: true`; nowy test wyłączenia z zachowaniem flagi.
- Nowe zrzuty: `tests/fixtures/zacisze_404_menu_2026-12-02.html` (przycięta prawdziwa strona 404: tytuł i linki menu), `tests/fixtures/borek_znajdz_grob_fragment_2026-12-02.html` (fragment **odtworzony** z instrukcji podanej przez użytkownika, opisany w komentarzu).

### Dokumentacja
- `README.md`: opis `scripts/fetch.mjs` (bez nagłówków przeglądarki, strony weryfikacji), tabela źródeł i akapit o Grobonecie (wyłączony), akapit o ewidencji Borku (adres z `$.getJSON()`, walidacja, `first_seen`), akapit o awaryjnym `curl`, pola diagnostyki, sekcja „Błąd a ostrzeżenie” (flaga tolerancji, strona weryfikacji, wyjątki od 404), źródła wykluczone, opis nowych zrzutów i nagłówek bota w instrukcji odświeżania zrzutów.
- `Instrukcja_odczytu_zrodel_Nekrolog.md`: stan `salwator_grobonet` (wyłączone), wiersze `zacisze_ogloszenia` i `borek_ewidencja_grobow`.

