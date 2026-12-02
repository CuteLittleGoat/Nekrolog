// Warstwa okien czasowych, scalania duplikatów, statusu zadania i dopasowania fraz.
// Wcześniej nie miała żadnych testów — a leżały w niej wszystkie defekty krytyczne.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { inWindow, todayLocalMidnight, addDays, toISODate } from '../scripts/date.mjs';
import {
  mergeRequiredSources, mergeDuplicateRows, dedupeKeyForRow, resolveJobOutcome,
  buildFallbackSummaryForHelena, buildMatchHaystack, rowMatchesPhrases, HELENA_GAWIN_PHRASES,
  isIntentionLikeRow, isEligibleDeathRow, isBlockedByAntiBot, isConfirmedEmpty, classifySourceOutcome,
  isTransientNetworkFailure, fetchDetailRows,
  REQUIRED_SOURCES, isIntentionLikeSource, isPriorityHit, deathWindowDate, reuseCachedResult, nextSourceCacheEntry
} from '../scripts/nekrolog_core.mjs';
import { isCzerwonaHelenaRow, selectHits, buildStateKey, buildDiscordMessage, mentionPrefix } from '../scripts/discord_notify.mjs';

const row = (over = {}) => ({ kind: 'death', name: 'Jan Kowalski', note: '', place: '', source_name: 'Źródło', source_id: 's', url: 'https://example.com/1', ...over });

test('okna czasowe: zgony -7..0, pogrzeby 0..+7', () => {
  const today = todayLocalMidnight();
  const iso = (n) => toISODate(addDays(today, n));
  assert.equal(inWindow(iso(0), addDays(today, -7), today), true);
  assert.equal(inWindow(iso(-7), addDays(today, -7), today), true);
  assert.equal(inWindow(iso(-8), addDays(today, -7), today), false);
  assert.equal(inWindow(iso(7), today, addDays(today, 7)), true);
  assert.equal(inWindow(iso(8), today, addDays(today, 7)), false);
  assert.equal(inWindow(null, addDays(today, -7), today), false);
});

test('rekord bez daty nie wpada już bezterminowo do okna zgonów', () => {
  const today = todayLocalMidnight();
  // Dawna reguła brzmiała: inWindow(...) || (!date_death && note) — wpis bez daty,
  // ale z dowolną notatką, kwalifikował się na zawsze.
  assert.equal(inWindow(null, addDays(today, -7), today), false);
});

test('scalanie duplikatów międzyźródłowych zachowuje bogatszy rekord', () => {
  const skromny = row({ name: 'Jan Sadzik', date_death: '2026-08-11', source_name: 'ZCK', url: 'https://zck/1' });
  const pelny = row({ name: 'Jan Sadzik', date_death: '2026-08-11', date_funeral: '2026-08-18', time_funeral: '13:40', place: 'Cmentarz Rakowicki', note: 'x', source_name: 'Karawan', url: 'https://karawan/1' });
  const merged = mergeDuplicateRows([skromny, pelny]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].source_name, 'Karawan');
  assert.equal(merged[0].date_funeral, '2026-08-18');
  assert.deepEqual(merged[0].also_in_sources, ['ZCK']);
});

test('scalanie nie łączy różnych osób ani różnych rodzajów wpisu', () => {
  const a = row({ name: 'Jan Sadzik', date_death: '2026-08-11' });
  const b = row({ name: 'Jan Sadzik', kind: 'funeral', date_funeral: '2026-08-18' });
  const c = row({ name: 'Anna Sadzik', date_death: '2026-08-11' });
  assert.equal(mergeDuplicateRows([a, b, c]).length, 3);
  // Wersaliki, prefiks "Śp." i diakrytyka nie mogą rozbijać tożsamości.
  assert.equal(dedupeKeyForRow(row({ name: 'Jan Sadzik', date_death: '2026-08-11' })), dedupeKeyForRow(row({ name: 'JAN SADZIK', date_death: '2026-08-11' })));
});

test('scalanie propaguje flagę trafienia', () => {
  const merged = mergeDuplicateRows([
    row({ name: 'Helena Gawin', date_death: '2026-08-11', priority_hit: true, source_name: 'A' }),
    row({ name: 'Helena Gawin', date_death: '2026-08-11', note: 'więcej treści', place: 'X', priority_hit: false, source_name: 'B' })
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].priority_hit, true);
});

test('status zadania opisuje kondycję odczytu, nie liczbę rekordów', () => {
  // Tydzień bez pogrzebów w oknie to poprawny wynik, a nie awaria.
  assert.equal(resolveJobOutcome({ recentDeaths: 0, upcomingFunerals: 0, sourcesTotal: 8, sourcesHealthy: 8 }).status, 'done');
  assert.equal(resolveJobOutcome({ recentDeaths: 0, upcomingFunerals: 0, sourcesTotal: 8, sourcesHealthy: 8 }).ok, true);
  assert.equal(resolveJobOutcome({ recentDeaths: 5, upcomingFunerals: 5, refreshErrors: ['x: błąd'], sourcesTotal: 8, sourcesHealthy: 7 }).status, 'done_with_errors');
  assert.equal(resolveJobOutcome({ recentDeaths: 0, upcomingFunerals: 0, sourcesTotal: 8, sourcesHealthy: 0 }).status, 'error');
});

test('ten sam zestaw pól przeszukują snapshot, Discord i UI', () => {
  // Trafienie wyłącznie w polu place było oznaczane w snapshocie, ale nie wywoływało alertu.
  const wPolu = row({ name: 'Jan Kowalski', place: 'Helena Gawin', note: '' });
  assert.match(buildMatchHaystack(wPolu), /Helena Gawin/);
  assert.equal(rowMatchesPhrases(wPolu, HELENA_GAWIN_PHRASES), true);
  assert.equal(isCzerwonaHelenaRow(wPolu), true);
});

test('zgłaszane są wszystkie trafienia, nie tylko pierwsze', () => {
  const hits = selectHits([
    row({ name: 'Helena Gawin', source_name: 'A', url: 'https://a/1' }),
    row({ name: 'Ktoś Inny' }),
    row({ name: 'Helena Gawin', source_name: 'B', url: 'https://b/1' }),
    row({ kind: 'intention', name: 'Helena Gawin', source_name: 'C', url: 'https://c/1' })
  ]);
  assert.equal(hits.length, 3);
});

test('klucz deduplikacji uwzględnia daty, więc uzupełnienie terminu jest nowym zdarzeniem', () => {
  const bezTerminu = row({ name: 'Helena Gawin', date_death: '2026-08-11' });
  const zTerminem = row({ name: 'Helena Gawin', date_death: '2026-08-11', date_funeral: '2026-08-18', time_funeral: '13:40' });
  assert.notEqual(buildStateKey(bezTerminu), buildStateKey(zTerminem));
});

test('alert rozróżnia kategorie i niesie szczegóły terminu', () => {
  const intencja = buildDiscordMessage(row({ kind: 'intention', name: 'Helena Gawin', date_intention: '2026-08-20', time_intention: '18:00' }));
  assert.match(intencja, /\[intencja mszalna \(potrzeba\)\]/);
  assert.match(intencja, /Termin intencji: 2026-08-20, godz\. 18:00/);
  const pogrzeb = buildDiscordMessage(row({ kind: 'funeral', name: 'Helena Gawin', date_funeral: '2026-08-18', time_funeral: '13:40' }));
  assert.match(pogrzeb, /\[pogrzeb\]/);
  assert.match(pogrzeb, /Data pogrzebu: 2026-08-18, godz\. 13:40/);
});

test('wzmianki Discord: <@ID> gdy podano identyfikatory, inaczej tekst', () => {
  assert.equal(mentionPrefix('123456789012345678,987654321098765432'), '<@123456789012345678> <@987654321098765432>');
  assert.equal(mentionPrefix(''), '@koza_z_zagrody, @loshumbakos');
  assert.equal(mentionPrefix('nie-id'), '@koza_z_zagrody, @loshumbakos');
});

test('podsumowanie Helenomatu liczone z rekordów, nie stałe', () => {
  const puste = buildFallbackSummaryForHelena([], [], []);
  assert.equal(puste.text, 'Helena Gawin - brak informacji');
  const zTrafieniem = buildFallbackSummaryForHelena(
    [row({ name: 'Helena Gawin', date_death: '2026-08-11', priority_hit: true, url: 'https://a/1' })],
    [row({ kind: 'funeral', name: 'Helena Gawin', date_funeral: '2026-08-18', priority_hit: true, url: 'https://b/1' })],
    []
  );
  assert.match(zTrafieniem.text, /znaleziono 2/);
  assert.equal(zTrafieniem.date_death, '2026-08-11');
  assert.equal(zTrafieniem.date_funeral, '2026-08-18');
  assert.equal(zTrafieniem.urls.length, 2);
});

test('mergeRequiredSources wymusza typ parsera nad zastaną konfiguracją', () => {
  // sources.txt zawierał type: "generic_html" dla wszystkich źródeł; wcześniej taka
  // konfiguracja wygrywała i wyłączała wszystkie dedykowane parsery.
  const merged = mergeRequiredSources([{ id: 'zck_funerals', type: 'generic_html', enabled: true }]);
  assert.equal(merged.find((s) => s.id === 'zck_funerals').type, 'zck_funerals');
  assert.ok(merged.some((s) => s.id === 'debniki_intencje' && s.type === 'debniki_intencje'));
  // Deklarowane OCR/PDF były nieprawdziwe — oba serwisy publikują tekst.
  assert.equal(merged.find((s) => s.id === 'karawan_nekrologi').requires_ocr, false);
  assert.equal(merged.find((s) => s.id === 'gabriel_nekrologi').requires_ocr, false);
});

test('klasyfikacja rodzajów rekordu', () => {
  assert.equal(isEligibleDeathRow(row({ kind: 'death' })), true);
  assert.equal(isEligibleDeathRow(row({ kind: 'intention' })), false);
  assert.equal(isIntentionLikeRow(row({ kind: 'intention' })), true);
  assert.equal(isIntentionLikeRow(row({ kind: 'death' })), false);
});

// ── Rozróżnienie blokady zewnętrznej od regresji parsera ──
// Cloudflare na debniki.sdb.org.pl odrzuca ruch z runnerów GitHub Actions. Bez tego
// rozróżnienia każdy przebieg kończył się statusem done_with_errors z tego samego,
// nienaprawialnego powodu i status przestawał odróżniać awarię od normy.

const blockedParsed = { rows: [], error: 'HTTP 403 (prób: 1)', diagnostics: { http_status: 403, parser_status: 'blocked' } };
const DAY = 86_400_000;

test('HTTP 403 z warstwy anty-botowej jest rozpoznawany jako blokada', () => {
  assert.equal(isBlockedByAntiBot(blockedParsed), true);
  assert.equal(isBlockedByAntiBot({ diagnostics: { parser_status: 'http_error' } }), false);
  assert.equal(isBlockedByAntiBot({ diagnostics: { parser_status: 'parser_broken' } }), false);
  assert.equal(isBlockedByAntiBot({}), false);
});

test('tolerowana blokada daje ostrzeżenie, nie błąd przebiegu', () => {
  const now = Date.parse('2026-08-20T00:00:00Z');
  const out = classifySourceOutcome({
    source: { id: 'debniki_intencje', name: 'Dębniki – Intencje', url: 'https://example.test/', external_block_tolerated: true },
    parsed: blockedParsed,
    health: { blocked_since: '2026-08-18T00:00:00Z' },
    now
  });
  assert.equal(out.kind, 'warning');
  assert.equal(out.entry.blocked_days, 2);
  assert.match(out.entry.error, /blokada anty-botowa/);
});

test('blokada bez flagi tolerancji pozostaje błędem', () => {
  const out = classifySourceOutcome({
    source: { id: 'x', name: 'X', url: 'https://example.test/' },
    parsed: blockedParsed,
    health: {}
  });
  assert.equal(out.kind, 'error');
});

test('blokada dłuższa niż próg wraca do rangi błędu', () => {
  const now = Date.parse('2026-09-10T00:00:00Z');
  const out = classifySourceOutcome({
    source: { id: 'debniki_intencje', name: 'Dębniki – Intencje', url: 'https://example.test/', external_block_tolerated: true },
    parsed: blockedParsed,
    health: { blocked_since: '2026-08-18T00:00:00Z' },
    toleranceDays: 14,
    now
  });
  assert.equal(out.kind, 'error');
  assert.match(out.entry.error, /przekroczono próg 14 dni/);
});

test('tolerancja blokady nie tłumi regresji parsera ani błędów HTTP', () => {
  // Źródło oflagowane jako tolerowane, ale awaria jest innej natury — musi być błędem.
  const zepsuty = classifySourceOutcome({
    source: { id: 'debniki_intencje', name: 'Dębniki – Intencje', external_block_tolerated: true },
    parsed: { rows: [], error: 'nie znaleziono linków szczegółów', diagnostics: { http_status: 200, parser_status: 'parser_broken' } },
    health: {}
  });
  assert.equal(zepsuty.kind, 'error');

  const serwer = classifySourceOutcome({
    source: { id: 'debniki_intencje', name: 'Dębniki – Intencje', external_block_tolerated: true },
    parsed: { rows: [], error: 'HTTP 500 (prób: 3)', diagnostics: { http_status: 500, parser_status: 'http_error' } },
    health: {}
  });
  assert.equal(serwer.kind, 'error');

  // Ciche zamilknięcie źródła nadal eskaluje po progu pustych przebiegów.
  const cisza = classifySourceOutcome({
    source: { id: 'debniki_intencje', name: 'Dębniki – Intencje', external_block_tolerated: true },
    parsed: { rows: [], error: null, diagnostics: { http_status: 200, parser_status: 'empty' } },
    health: { empty_streak: 3, known_empty: false }
  });
  assert.equal(cisza.kind, 'error');
});

test('przebieg bez uwag nie produkuje wpisu', () => {
  const out = classifySourceOutcome({
    source: { id: 'zck_funerals', name: 'ZCK' },
    parsed: { rows: [{}], error: null, diagnostics: { parser_status: 'ok' } },
    health: { empty_streak: 0 }
  });
  assert.equal(out.kind, 'ok');
  assert.equal(out.entry, null);
});

test('status przebiegu ignoruje ostrzeżenia, reaguje na błędy', () => {
  // Siedem sprawnych źródeł i jedna znana blokada to poprawny przebieg.
  assert.equal(resolveJobOutcome({ refreshErrors: [], sourcesTotal: 8, sourcesHealthy: 7 }).status, 'done');
  assert.equal(resolveJobOutcome({ refreshErrors: ['x: błąd'], sourcesTotal: 8, sourcesHealthy: 7 }).status, 'done_with_errors');
});

test('źródła bez dostępu i bez wartości danych są wyłączone w definicji', () => {
  const byId = Object.fromEntries(REQUIRED_SOURCES.map((s) => [s.id, s]));
  // debniki_sdb nie zwróciło ani jednego rekordu w całej historii, także przy HTTP 200.
  assert.equal(byId.debniki_sdb.enabled, false);
  assert.equal(byId.facebook_parafia_debniki.enabled, false);
  // debniki_intencje wyłączone decyzją operacyjną — host trwale blokuje ruch z CI,
  // a dostęp nie jest odzyskiwany. Flaga tolerancji zostaje na wypadek powrotu.
  assert.equal(byId.debniki_intencje.enabled, false);
  assert.equal(byId.debniki_intencje.external_block_tolerated, true);
});

test('Grobonet Salwator: blokada Cloudflare jest ostrzeżeniem tylko do progu tolerancji', () => {
  // Od 2026-10-19 cała strefa grobonet.com odpowiada 403 (Cloudflare Managed Challenge).
  // Flaga musi przetrwać scalanie z konfiguracją, w której zapisano jeszcze false.
  const merged = mergeRequiredSources([{ id: 'salwator_grobonet', type: 'grobonet_groby', external_block_tolerated: false }]);
  const source = merged.find((s) => s.id === 'salwator_grobonet');
  assert.equal(source.external_block_tolerated, true);

  const parsed = { rows: [], error: 'HTTP 403 (prób: 1)', diagnostics: { http_status: 403, parser_status: 'blocked' } };
  const health = { blocked_since: '2026-10-19T22:50:50.823Z' };
  const at = (iso) => classifySourceOutcome({ source, parsed, health, toleranceDays: 14, now: Date.parse(iso) }).kind;
  assert.equal(at('2026-10-25T08:00:00Z'), 'warning');
  assert.equal(at('2026-11-02T12:00:00Z'), 'warning');
  // Po 14 dniach blokada wraca do rangi błędu i wymaga decyzji.
  assert.equal(at('2026-11-02T23:00:00Z'), 'error');
});

test('Grobonet Salwator wyłączony po przekroczeniu progu — blokada przetrwała Wszystkich Świętych', () => {
  // 2026-12-02: 44 dni Cloudflare Managed Challenge na całej strefie grobonet.com.
  // Zabezpieczeń nie obchodzimy; definicja i flaga tolerancji zostają na wypadek powrotu.
  const byId = Object.fromEntries(REQUIRED_SOURCES.map((s) => [s.id, s]));
  assert.equal(byId.salwator_grobonet.enabled, false);
  assert.equal(byId.salwator_grobonet.external_block_tolerated, true);
});

test('kategoria intention ma znów dostawców — parafie zamiast zablokowanych Dębnik', () => {
  // Od wyłączenia Dębnik sekcja "potrzeby" nie miała zasilania. Intencje publikują
  // parafie do 5 km od ul. Kapelanka; Dębniki pozostają wyłączone (Cloudflare).
  const intencje = REQUIRED_SOURCES.filter((s) => s.enabled !== false && isIntentionLikeSource(s));
  assert.ok(intencje.length >= 5);
  assert.ok(!intencje.some((s) => s.type === 'debniki_intencje'));
});

test('źródła wykluczone świadomie nie wracają do konfiguracji', () => {
  // Polska Press (Dziennik Polski, Gazeta Krakowska, nekrologi.net) zakazuje automatycznego
  // pobierania bez pisemnej zgody, Agora (wyborcza.pl) zastrzega eksplorację tekstu i danych,
  // a eCmentarze i MB Saletyńska stoją za Cloudflare wobec runnerów. Zabezpieczeń nie
  // obchodzimy — patrz README, sekcja o ograniczeniach.
  const excluded = /dziennikpolski24|gazetakrakowska|nekrologi\.net|wyborcza\.pl|ecemetery|saletyni/i;
  for (const s of REQUIRED_SOURCES) {
    for (const key of ['url', 'list_url', 'feed_url', 'api_url', 'data_url', 'base_url']) {
      assert.doesNotMatch(String(s[key] || ''), excluded, `${s.id}.${key}`);
    }
  }
});

test('trafienie: frazy albo rekord zgłaszany zawsze (nowa osoba w obserwowanym grobie)', () => {
  assert.equal(isPriorityHit(row({ name: 'Helena Gawin' }), HELENA_GAWIN_PHRASES), true);
  assert.equal(isPriorityHit(row({ name: 'Maria Kowalska' }), HELENA_GAWIN_PHRASES), false);
  assert.equal(isPriorityHit(row({ kind: 'grave', name: 'Maria Kowalska', force_match: true }), HELENA_GAWIN_PHRASES), true);
});

test('wzmianka bez daty zgonu wchodzi do okna datą ogłoszenia', () => {
  assert.equal(deathWindowDate(row({ date_death: '2026-10-20', date_reported: '2026-10-25' })), '2026-10-20');
  assert.equal(deathWindowDate(row({ date_death: null, date_reported: '2026-10-25' })), '2026-10-25');
  assert.equal(deathWindowDate(row({ date_death: null })), null);
});

test('źródło odpytywane raz na dobę korzysta w przebiegu pośrednim z zapisanego wyniku', () => {
  const source = { id: 'zck_lokalizator', min_interval_hours: 20 };
  const parsed = { rows: [row({ kind: 'grave', name: 'Adam Gawin' })], error: null, diagnostics: { parser_status: 'ok', queries: 25 } };
  const at = new Date('2026-10-27T07:05:00Z');
  const entry = nextSourceCacheEntry(source, null, parsed, at);
  assert.equal(entry.fetched_at, '2026-10-27T07:05:00.000Z');

  // Przebieg wieczorny (12 h później): wynik z pamięci, bez nowych zapytań.
  const evening = reuseCachedResult(source, entry, Date.parse('2026-10-27T19:05:00Z'));
  assert.equal(evening.rows[0].name, 'Adam Gawin');
  assert.equal(evening.diagnostics.cached, true);
  assert.equal(evening.diagnostics.queries, 25);
  // Wynik z pamięci nie odświeża znacznika czasu.
  assert.equal(nextSourceCacheEntry(source, entry, evening), entry);
  // Następny ranek (24 h): odczyt na nowo.
  assert.equal(reuseCachedResult(source, entry, Date.parse('2026-10-28T07:05:00Z')), null);
  // Źródło bez min_interval_hours nigdy nie korzysta z zapisanego wyniku.
  assert.equal(reuseCachedResult({ id: 'x' }, entry, Date.parse('2026-10-27T08:00:00Z')), null);
});

test('stan źródła przetrwa nieudany odczyt', () => {
  const source = { id: 'dabie_odeszli' };
  const ok = nextSourceCacheEntry(source, null, { rows: [], error: null, state: { first_seen: { 'jan kowalski': 'baseline' } } });
  assert.deepEqual(ok, { state: { first_seen: { 'jan kowalski': 'baseline' } } });
  // Błąd odczytu nie może wyzerować pierwszych odczytów — kolejny przebieg uznałby
  // wtedy całą listę za nową i wypełnił nią okno 7 dni.
  assert.deepEqual(nextSourceCacheEntry(source, ok, { rows: [], error: 'HTTP 500', state: { first_seen: {} } }), ok);
  assert.equal(nextSourceCacheEntry(source, null, { rows: [], error: null }), null);
});

test('adresy w config/sources.json zgadzają się z definicjami źródeł', async () => {
  // Przy scalaniu adres z zapisanej konfiguracji wygrywa z definicją w kodzie. Zmiana
  // adresu tylko w REQUIRED_SOURCES nic więc nie zmienia: przebieg dalej odpytuje stary
  // host. Tak po przeniesieniu parafii św. Jadwigi na jadwiga.eparafia.pl (2026-10).
  const cfg = JSON.parse(await readFile(new URL('../config/sources.json', import.meta.url), 'utf8'));
  const stored = Object.fromEntries(cfg.sources.map((s) => [s.id, s]));
  for (const def of REQUIRED_SOURCES) {
    for (const key of ['url', 'list_url', 'base_url', 'feed_url', 'api_url', 'data_url']) {
      assert.equal(stored[def.id]?.[key] ?? null, def[key] ?? null, `${def.id}.${key}`);
    }
  }
});

test('mergeRequiredSources wymusza flagę tolerancji nad zastaną konfiguracją', () => {
  const merged = mergeRequiredSources([
    { id: 'debniki_intencje', type: 'debniki_intencje', external_block_tolerated: false },
    { id: 'zck_funerals', type: 'zck_funerals', external_block_tolerated: true }
  ]);
  const byId = Object.fromEntries(merged.map((s) => [s.id, s]));
  assert.equal(byId.debniki_intencje.external_block_tolerated, true);
  assert.equal(byId.zck_funerals.external_block_tolerated, false);
});

test('potwierdzony brak danych nie degraduje statusu mimo serii pustych przebiegów', () => {
  const parsed = { rows: [], error: null, diagnostics: { http_status: 200, parser_status: 'empty_confirmed' } };
  assert.equal(isConfirmedEmpty(parsed), true);
  // Nawet gdyby licznik zdążył urosnąć, potwierdzony brak danych nie jest błędem.
  const out = classifySourceOutcome({
    source: { id: 'zck_funerals', name: 'ZCK' },
    parsed,
    health: { empty_streak: 5, known_empty: false }
  });
  assert.equal(out.kind, 'ok');
});

test('cisza bez potwierdzenia nadal eskaluje po progu', () => {
  // Zero rekordów bez komunikatu źródła to podejrzenie zmiany struktury strony.
  const out = classifySourceOutcome({
    source: { id: 'zck_funerals', name: 'ZCK' },
    parsed: { rows: [], error: null, diagnostics: { http_status: 200, parser_status: 'empty' } },
    health: { empty_streak: 3, known_empty: false }
  });
  assert.equal(out.kind, 'error');
  assert.match(out.entry.error, /Brak rekordów w 3 kolejnych przebiegach/);
});

// ── Awaria sieciowa: rozróżnienie przejściowej od trwałej ──
// 2026-08-28 pojedyncze przeterminowanie połączenia do gabriel24.pl zdegradowało cały
// przebieg do done_with_errors, choć w następnym przebiegu źródło odpowiadało normalnie.
// Bez tolerancji status przestaje odróżniać mrugnięcie sieci od utraty źródła.

const timeoutParsed = {
  rows: [],
  error: 'fetch: The operation was aborted. (prób: 3)',
  diagnostics: { http_status: 0, parser_status: 'http_error' }
};

test('brak odpowiedzi HTTP jest rozpoznawany jako awaria przejściowa, błąd serwera nie', () => {
  assert.equal(isTransientNetworkFailure(timeoutParsed), true);
  assert.equal(isTransientNetworkFailure({ diagnostics: { parser_status: 'timeout_budget' } }), true);
  // Serwer odpowiedział i powiedział coś konkretnego — to nie jest stan sieci.
  assert.equal(isTransientNetworkFailure({ diagnostics: { http_status: 500, parser_status: 'http_error' } }), false);
  assert.equal(isTransientNetworkFailure({ diagnostics: { http_status: 403, parser_status: 'blocked' } }), false);
  assert.equal(isTransientNetworkFailure({ diagnostics: { http_status: 200, parser_status: 'parser_broken' } }), false);
  assert.equal(isTransientNetworkFailure({}), false);
});

test('pierwsza awaria sieciowa daje ostrzeżenie, nie degraduje statusu przebiegu', () => {
  const out = classifySourceOutcome({
    source: { id: 'gabriel_nekrologi', name: 'Gabriel24', url: 'https://example.test/' },
    parsed: timeoutParsed,
    health: { fail_streak: 1 },
    networkFailAlert: 2
  });
  assert.equal(out.kind, 'warning');
  assert.equal(out.entry.fail_streak, 1);
  assert.match(out.entry.error, /przejściowe niepowodzenie odczytu/);
});

test('seria awarii sieciowych eskaluje do błędu', () => {
  const out = classifySourceOutcome({
    source: { id: 'gabriel_nekrologi', name: 'Gabriel24', url: 'https://example.test/' },
    parsed: timeoutParsed,
    health: { fail_streak: 2 },
    networkFailAlert: 2
  });
  assert.equal(out.kind, 'error');
  assert.match(out.entry.error, /2 nieudane odczyty z rzędu/);
});

test('nieudany odczyt liczy się jako awaria nawet bez zapisanego licznika', () => {
  // health bez fail_streak (pierwszy przebieg, brak pliku kondycji) nie może dać
  // streak 0, bo odczyt właśnie się nie powiódł — inaczej próg 1 eskalowałby od razu.
  const out = classifySourceOutcome({
    source: { id: 'x', name: 'X' },
    parsed: timeoutParsed,
    health: {},
    networkFailAlert: 2
  });
  assert.equal(out.kind, 'warning');
  assert.equal(out.entry.fail_streak, 1);
});

test('tolerancja awarii sieciowej nie obejmuje regresji parsera', () => {
  const out = classifySourceOutcome({
    source: { id: 'x', name: 'X' },
    parsed: { rows: [], error: 'zero poprawnych rekordów', diagnostics: { http_status: 200, parser_status: 'parser_broken' } },
    health: { fail_streak: 1 },
    networkFailAlert: 2
  });
  assert.equal(out.kind, 'error');
});

// ── Budżet czasu na pętlę stron szczegółowych ──
// Pętla jest sekwencyjna, a max_detail_pages sięga 50. Bez budżetu jedno powolne
// źródło przekraczało timeout-minutes: 20 workflow, a wtedy nie zapisuje się nic:
// ani dane, ani status, ani heartbeat.

test('budżet czasu przerywa pętlę stron szczegółowych i zwraca rekordy zebrane do tej pory', async () => {
  const links = Array.from({ length: 10 }, (_, i) => ({ url: `https://example.test/${i}` }));
  const wolny = async (url) => { await new Promise((r) => setTimeout(r, 30)); return { ok: true, status: 200, text: url }; };
  const out = await fetchDetailRows({ detail_budget_ms: 100 }, links, (text) => ({ url: text }), wolny);
  assert.equal(out.truncated, true);
  assert.ok(out.visited > 0, 'budżet musi pozwolić na co najmniej jedną stronę');
  assert.ok(out.visited < links.length, 'pętla musi przerwać przed końcem listy');
  assert.equal(out.rows.length, out.visited, 'rekordy zebrane przed przerwaniem nie są tracone');
});

test('budżet niewyczerpany przepuszcza całą listę bez flagi częściowości', async () => {
  const links = Array.from({ length: 3 }, (_, i) => ({ url: `https://example.test/${i}` }));
  const szybki = async (url) => ({ ok: true, status: 200, text: url });
  const out = await fetchDetailRows({ detail_budget_ms: 5000 }, links, (text) => ({ url: text }), szybki);
  assert.equal(out.truncated, false);
  assert.equal(out.visited, 3);
  assert.equal(out.rows.length, 3);
});

test('strona szczegółów nieosiągalna nie przerywa pętli', async () => {
  const links = Array.from({ length: 3 }, (_, i) => ({ url: `https://example.test/${i}` }));
  const co_drugi = async (url) => (url.endsWith('1') ? { ok: false, status: 0, text: '' } : { ok: true, status: 200, text: url });
  const out = await fetchDetailRows({ detail_budget_ms: 5000 }, links, (text) => ({ url: text }), co_drugi);
  assert.equal(out.truncated, false);
  assert.equal(out.visited, 3);
  assert.equal(out.rows.length, 2);
});
