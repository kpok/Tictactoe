# Threefold · jednorazowa konfiguracja testów mobilnych

Przejdź przez trzy etapy w tej kolejności. Sekcje o pierwszym wydaniu pokażą Ci też, jak pobrać paczkę i zainstalować grę na urządzeniu.

1. [Render Free](#1-render-free) — wspólny serwer gry online dla Androida i iPhone’a.
2. [Android i Google Play Internal Testing](#2-android-i-google-play-internal-testing) — konto, upload key, sekrety, podpisany AAB i instalacja z Google Play.
3. [iPhone i TestFlight](#3-iphone-i-testflight) — konto Apple, App Store Connect, podpis w Xcode i instalacja przez TestFlight.

## Mapa ustawień GitHuba

| Nazwa | Gdzie dodać | Kiedy potrzebna |
|---|---|---|
| `RENDER_API_KEY` | Secret środowiska `render-internal` | Wdrożenie serwera z Actions |
| `RENDER_SERVICE_ID` | Variable środowiska `render-internal` | Identyfikacja usługi przy wdrożeniu |
| `THREEFOLD_API_URL` | Repository variable w Actions | Publiczny adres HTTPS serwera do gry online |
| `ANDROID_UPLOAD_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | Secrets środowiska `google-play-internal` | Podpisanie AAB |
| `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` | Secret środowiska `google-play-internal` | Automatyczny upload AAB przy `publish=true` |
| `ADMOB_APP_ID`, `ADS_PRIVACY_URL` | Repository variables w Actions | Sprawdzenie własnej konfiguracji reklam testowych i zgody UMP |

Pierwszy upload iOS wykonujesz w Xcode, więc na tym etapie **nie dodajesz sekretów Apple do GitHuba**.

## 1. Render Free

1. Zaloguj się na [Render Dashboard](https://dashboard.render.com/). Wybierz **New → Blueprint**, połącz konto GitHub, wybierz `kpok/Tictactoe` i gałąź `main`. Render odczyta `render.yaml`. Przed zatwierdzeniem sprawdź, czy widzisz jedną usługę Web Service `threefold` na planie **Free**, w regionie Frankfurt, z wyłączonym Auto-Deploy. Zatwierdzenie tworzy usługę i uruchamia pierwszy deploy. [Dokumentacja Blueprint](https://render.com/docs/infrastructure-as-code).
2. Gdy usługa będzie **Live**, skopiuj jej adres HTTPS z nagłówka panelu, np. `https://twoja-usluga.onrender.com`. Otwórz ten adres oraz `/health`, gdzie odpowiedź powinna zawierać `{"ok":true}`. W panelu usługi skopiuj też **Service ID** zaczynające się od `srv-`. Zobaczysz je również w adresie dashboardu tej usługi.
3. W Render **Account Settings → API Keys** wybierz **Create API key** i nadaj kluczowi nazwę, np. `threefold-github-actions`. Klucz musi mieć dostęp do wybranej usługi, aktualizacji jej zmiennej środowiskowej oraz uruchomienia i odczytu wdrożenia. W GitHub użyj dokładnych nazw z tabeli. [Dokumentacja kluczy Render](https://render.com/docs/api-keys).


| Nazwa | Miejsce w GitHub | Wartość |
|---|---|---|
| `RENDER_API_KEY` | **Settings → Environments → render-internal → Environment secrets** | Klucz API Rendera |
| `RENDER_SERVICE_ID` | **render-internal → Environment variables** | Identyfikator `srv-…` |
| `THREEFOLD_API_URL` | **Settings → Secrets and variables → Actions → Variables → Repository variables** | Publiczny adres HTTPS, bez `/health` ani innej ścieżki |

W środowisku `render-internal` ustaw **Deployment branches and tags → Selected branches and tags** i dodaj gałąź `main`. Dane podpisu Androida i opcjonalny `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` nadal dodajesz do `google-play-internal` według B–C i G. Poczekaj na zakończenie jednego wydania przed uruchomieniem kolejnego.

Przy ręcznym uruchomieniu z `deploy_render=true` job pobiera publiczne słowniki z bieżących rewizji wskazanych gałęzi i waliduje scalony JSON, aktualizuje tylko `CHAT_BLOCKED_TERMS` i wdraża wybrany commit. Po wdrożeniu tworzy i zamyka pokój testowy, żeby potwierdzić załadowanie słownika. Przy błędzie publikacja jest zablokowana. Jeżeli zapis zmiennej się udał, a wdrożenie zawiodło, sprawdź wskazany deploy w Renderze przed wznowieniem. Poprzedni zestaw można odtworzyć z rewizji źródeł zapisanych w logu udanego wdrożenia i przywrócić ręcznie na Renderze.

**Punkt kontrolny.** Otwórz grę w dwóch przeglądarkach, utwórz pokój i dołącz po kodzie. Render Free może się wybudzać około minuty. Restart serwera usuwa pokoje z pamięci. [Limity Render Free](https://render.com/docs/free).

## 2. Android i Google Play Internal Testing

Wykonaj A–F przy pierwszym wydaniu. W kroku D ustaw `deploy_render=true`, żeby przetestować Androida z serwerem z etapu 1. Dla pierwszego uploadu zachowaj `publish=false`. Po udanym ręcznym wydaniu możesz użyć G do automatyzacji kolejnych uploadów.

### Próbne sprawdzenie konfiguracji

W **Actions → Release configuration · Dry run** wybierz **Run workflow** z gałęzi `main`. Raport w logach pokazuje wyłącznie nazwy sprawdzeń i wynik PASS, FAIL lub SKIP. Workflow sprawdza odczyt docelowej usługi Render i wykonuje jedną operację TTL w Redisie. Lokalnie weryfikuje alias, oba hasła i dostęp do klucza Androida, a także format opcjonalnych ustawień reklam i JSON konta usługowego Google Play.

Dry run sprawdza format ustawień Make. Potwierdzenie klucza Make i odbioru e-maila wymaga rzeczywistego zgłoszenia testowego. Uprawnienia Rendera do zapisu, dopasowanie klucza uploadowego do Play Console i uprawnienia konta usługowego do publikacji wymagają osobnej weryfikacji. Workflow nie tworzy wdrożeń ani paczek i nie publikuje w Google Play.

### Czat i pseudonimy przed wydaniem

Tekst czatu i własne pseudonimy startują wyłączone. Gra online z kodem pokoju używa domyślnych nazw. Przed aktywacją czatu wykonaj poniższe kroki.

1. Ustal faktyczną grupę docelową w **Play Console → App content → Target audience and content**. Jeśli obejmuje dzieci, pozostaw funkcję wyłączoną do czasu wdrożenia wymaganego zarządzania przez dorosłego oraz działania dorosłego przed umożliwieniem wymiany danych osobowych. Checkbox z zasadami w grze wymaga akceptacji zasad i nie potwierdza wieku. [Google Play Families](https://support.google.com/googleplay/android-developer/answer/9893335).
2. W Make utwórz scenariusz **Webhooks → Custom webhook → Gmail → Send an email**. W webhooku włącz **API Key authentication** i ustaw losowy klucz. Połącz Gmail i ustaw stałego odbiorcę w scenariuszu. W treści e-maila zmapuj pola `id`, `category`, `room`, `reportedSeat` i opcjonalne `reportedInstallation`. Odpowiedź HTTP 2xx potwierdza przyjęcie przez Make. Sprawdź dostarczenie w skrzynce i ustaw alert o błędach scenariusza. Po błędzie lub timeout Make może dostać ten sam `id` ponownie, dlatego deduplikuj po nim. [Dokumentacja Make](https://apps.make.com/gateway).
3. Na GitHubie w **Settings → Environments → render-internal → Environment secrets** dodaj `CHAT_REPORT_WEBHOOK_URL` z adresem Make oraz `CHAT_REPORT_WEBHOOK_API_KEY` z kluczem. Utwórz bazę Upstash Redis i dodaj `CHAT_SUSPENSIONS_REDIS_URL` z adresem REST oraz `CHAT_SUSPENSIONS_REDIS_READ_TOKEN` z tokenem **Readonly Token**. Użyj osobnych baz dla testów i produkcji, jeśli korzystają z odrębnych usług Render. [Upstash Redis REST](https://upstash.com/docs/redis/features/restapi). Ręczny workflow **Google Play · Internal Testing** z `deploy_render=true` i `enable_chat=true` zapisze te wartości na Renderze i zweryfikuje aktywację czatu oraz możliwość odczytu z Redis. Webhook nie trafia do paczki Androida ani do logów. Wybranie deployu Rendera z `enable_chat=false` wyłącza czat i własne pseudonimy na wskazanym serwerze.
4. Najpierw uruchom workflow z `publish=false` i sprawdź na dwóch urządzeniach działanie czatu, blokady w pokoju oraz odbiór maila. Zgłoszenie obejmuje kategorię, kod pokoju i oznaczenie zgłoszonego gracza i, jeśli gracz włączył czat, skrót jego losowego identyfikatora instalacji. Raport nie zawiera wiadomości, pseudonimów ani IP. Serwer przyjmuje jedno udane zgłoszenie od gracza w pokoju, a wysyłkę ogranicza do 10 prób na minutę na usługę. Po nieudanej próbie tego samego zgłoszenia trzeba odczekać 30 sekund. Ustal, kto obsługuje zgłoszenia i jak reaguje na nadużycia.
5. Uzupełnij publiczną politykę prywatności o przetwarzanie wiadomości i pseudonimów, odbiorców (w tym Make i dostawcę poczty) oraz faktyczny okres przechowywania zgłoszeń. Opisz też lokalny identyfikator instalacji oraz okres przechowywania zawieszenia w Redis. Klucz zawieszenia wygasa automatycznie. Przed przejściem na Closed Testing lub Production uzupełnij odpowiedzi w **Data safety** i **Content rating** zgodnie z konfiguracją faktycznie udostępnianą użytkownikom. [Data safety](https://support.google.com/googleplay/android-developer/answer/10787469) · [Zasady UGC](https://support.google.com/googleplay/android-developer/answer/18265346).
6. Do publicznego wydania użyj tego samego zatwierdzonego AAB i promuj przetestowane wydanie w Play Console po uzyskaniu dostępu do Production. Workflow może automatycznie wysłać AAB na Internal Testing. Promocja do Production pozostaje osobną decyzją w Play Console. Sprawdź też, czy skonfigurowany Render obsłuży ruch publiczny i czy sposób blokowania oraz obsługi zgłoszeń spełnia wymagania dla Twojej grupy docelowej.

#### Nakładanie i cofanie zawieszenia

Po ocenie zgłoszenia użyj wartości `reportedInstallation` z maila. Na prywatnym komputerze ustaw w środowisku `CHAT_SUSPENSIONS_REDIS_URL` i `CHAT_SUSPENSIONS_ADMIN_TOKEN`. Token administracyjny musi mieć prawo zapisu i pozostaje wyłącznie u operatora.

```sh
read -r REPORTED_INSTALLATION
node scripts/chat-suspension.js suspend "$REPORTED_INSTALLATION" 1440
node scripts/chat-suspension.js lift "$REPORTED_INSTALLATION"
```

Pierwsze polecenie zawiesza wysyłanie wiadomości i używanie własnego pseudonimu w nowych pokojach na 24 godziny. Drugie cofa zawieszenie. Gracz nadal może wejść do pokoju bez akceptacji czatu. Zawieszenie działa także po restarcie Rendera. Wyczyszczenie danych aplikacji lub reinstalacja mogą wygenerować nowy identyfikator. Przed wysłaniem AAB przetestuj zawieszenie, wejście do nowego pokoju bez czatu i cofnięcie zawieszenia, używając testowej instalacji.


### 0. Co może być publiczne, a czego nie udostępniać

| Element | Gdzie go trzymać | Czy może trafić do repo/issue/logu? |
|---|---|---|
| Kod, workflow, ta instrukcja, nazwy sekretów | Repo | Tak, bez rzeczywistych wartości sekretów |
| `com.kpok.threefold`, nazwa gry, versionCode | Repo/Console | Tak |
| Publiczny certyfikat i jego SHA-256 | Console / lokalnie | To nie klucz prywatny; certyfikat może zawierać dane wydawcy |
| AdMob App ID i identyfikator jednostki reklamowej | Konfiguracja aplikacji | Nie są hasłami; nie aktywuj reklam w ramach tej instrukcji |
| Keystore `.jks` / `.keystore` z prywatnym kluczem | Prywatny folder poza checkoutem + zaszyfrowana kopia | **Nie** |
| Hasła keystore/klucza | Menedżer haseł i GitHub Environment secrets | **Nie** |
| Keystore zakodowany base64 | Wyłącznie odpowiedni GitHub secret / chwilowo lokalny schowek | **Nie. Base64 nie jest szyfrowaniem** |
| JSON klucza konta usługowego Google, jego `private_key` | Prywatny folder / GitHub Environment secret | **Nie** |
| Token GitHub PAT, hasła kont Google, kody odzyskiwania | Menedżer haseł | **Nie; pipeline ich nie potrzebuje** |
| APK/AAB i logi/artefakty tego repo | GitHub Actions | **Traktuj jako publicznie dostępne**; nie mogą zawierać sekretów |
| E-maile testerów, dokumenty tożsamości, dane rozliczeń | Play Console / prywatnie | **Nie** |

Nie wklejaj sekretów do czatu, commit message, README, issues, PR, screenshotów, `workflow_dispatch` inputs, YAML ani poleceń z jawnymi hasłami. GitHub maskuje część sekretów, ale to nie gwarantuje ochrony po przekształceniu, podziale czy zapisaniu w artefakcie. Retencja artefaktu 1 dzień nie czyni go prywatnym.

`.gitignore` blokuje część typowych nazw, ale nie zastępuje kontroli: plik `credentials.json` o innej nazwie może zostać dodany. Ignorowanie nie usuwa pliku, który już był śledzony. Wszystkie klucze twórz **poza folderem repo**. Nie kopiuj kluczy z `daily_logic`.

### A. Przygotuj konto i aplikację Google Play

1. Zaloguj się do [Play Console](https://play.google.com/console) na swoim koncie właściciela. Dokończ wymagane przez Google sprawdzenie konta, urządzenia i danych. Dokumenty przesyłaj tylko w Console.
2. Wybierz **Create app / Utwórz aplikację**. Ustaw nazwę `Threefold`, język domyślny, typ **Game / Gra**, model cenowy zgodny z planem i wymagane oświadczenia.
3. Pakiet naszej gry to **`com.kpok.threefold`**. Zostanie odczytany z pierwszej paczki. Jeśli ten pakiet jest już zajęty albo przypisany do innej aplikacji/konta, zatrzymaj się; nie podpisuj losowo zmienionego pakietu. Zmiana identyfikatora oznacza osobną tożsamość aplikacji.
4. Znajdź **Test and release → Testing → Internal testing**. Sprawdzaj nazwę ścieżki również tuż przed końcowym zatwierdzeniem.
5. Uzupełniaj pozycje wymagane przez aktualny ekran Console: kontakt, dostęp do aplikacji, klasyfikację treści, odbiorców, prywatność i dane. Internal test może być dostępny przed pełnym ukończeniem konfiguracji; nie oznacza to gotowości do produkcji.

**Paczka Internal Testing używa reklam TESTOWYCH Google, bez zarobków.** CI jawnie wymusza `adsMode=test`; debug APK pozostaje bez reklam. Dzieci i nieznany wiek nadal są bez reklam. Przed testem reklam na telefonie wykonaj [konfigurację Internal Testing w ADS.md](ADS.md#internal-testing--reklamy-testowe): publiczne repository variables `ADMOB_APP_ID` i `ADS_PRIVACY_URL` oraz komunikaty UMP w AdMob. Sample App ID pozwala budować bez konta, ale nie gwarantuje emisji ani poprawnego UMP. Gra zawiera SDK AdMob/UMP, dlatego deklaracje oceniaj dla faktycznej paczki i zachowania SDK; tryb testowy nie oznacza automatycznie „brak danych”. Nie deklaruj odbiorców wyłącznie dorosłych — planujemy również dzieci. Nie promuj tej paczki z testową jednostką do produkcji.

### B. Zabezpiecz GitHub przed dodaniem sekretów

1. Sprawdź [instrukcję bezpieczeństwa Actions](WORKFLOW_SECURITY_PL.md). W **Settings → Actions → General** ustaw zatwierdzanie workflowów dla **wszystkich zewnętrznych współtwórców**, token domyślnie tylko do odczytu i brak pozwolenia na tworzenie/zatwierdzanie PR-ów przez Actions. Nie wyłączaj całego Actions.
2. Zweryfikuj, kto/aplikacja ma prawo zapisu do `main`. Osoba mogąca zmienić zaufany workflow może również napisać kod wykradający sekrety. Warunki `if` i CODEOWNERS same nie zastępują kontroli dostępu i reguł gałęzi.
3. Otwórz [Settings → Environments](https://github.com/kpok/Tictactoe/settings/environments). Utwórz środowisko o **dokładnej nazwie `google-play-internal`**.
4. **Przed dodaniem sekretów** ustaw **Deployment branches and tags → Selected branches and tags**. Dodaj regułę typu **Branch** o dokładnej nazwie **`main`**. Usuń szerokie wzorce; tag o nazwie `main` nie jest gałęzią.
5. Jeśli plan konta udostępnia **Required reviewers**, wskaż siebie. W jednoosobowym projekcie nie włączaj zakazu samodzielnego zatwierdzania własnego deploymentu, jeśli uniemożliwi to jego obsługę. Zachowaj inne celowo ustawione zabezpieczenia.
6. Sekrety dodawaj w tym środowisku przez **Environment secrets → Add secret**. Nie jako Variables, nie do plików i nie do ogólnych Repository secrets.

| Dokładna nazwa Environment secret | Wartość |
|---|---|
| `ANDROID_UPLOAD_KEYSTORE_BASE64` | Base64 całego pliku upload keystore |
| `ANDROID_KEYSTORE_PASSWORD` | Hasło magazynu keystore |
| `ANDROID_KEY_ALIAS` | W tej instrukcji `threefold-upload` |
| `ANDROID_KEY_PASSWORD` | Hasło wpisu prywatnego klucza |
| `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` | Pełny oryginalny JSON; **dopiero w etapie G** |

Na pierwsze podpisanie wystarczą **cztery pierwsze sekrety**. Przy `publish=false` konto usługowe nie jest wymagane. Nie dodawaj administracyjnego PAT do repo ani sekretów workflowa.

### C. Utwórz upload key lokalnie — Windows / PowerShell

Jeżeli ta aplikacja ma już zarejestrowany upload key, **użyj istniejącego**. Nie generuj nowego przy każdym wydaniu. Reset klucza to osobna procedura w Play Console.

Dla nowej aplikacji:

1. Zainstaluj JDK (np. używane w projekcie JDK21) lub użyj narzędzi JDK z Android Studio. Sprawdź w PowerShell: `keytool -help`.
2. Otwórz zwykły PowerShell. Poniższe polecenia zapisują klucz poza checkoutem, w lokalnym profilu użytkownika. Nie używają jawnych haseł:

```powershell
$keyDirectory = Join-Path $env:LOCALAPPDATA 'ThreefoldSigning'
New-Item -ItemType Directory -Force -Path $keyDirectory | Out-Null
$keyPath = Join-Path $keyDirectory 'threefold-upload.jks'
if (Test-Path $keyPath) { throw 'Keystore already exists. Do not overwrite it.' }
keytool -genkeypair -storetype JKS -keystore "$keyPath" -alias threefold-upload -keyalg RSA -keysize 2048 -validity 10000
```

3. Keytool interaktywnie zapyta o hasło magazynu, dane certyfikatu i hasło klucza. Zapisz hasła w menedżerze haseł. Przy wspólnym haśle wpisz tę samą wartość do obu sekretów hasłowych. Podano jawny format **JKS**, żeby uniknąć różnic obsługi dwóch haseł w PKCS12.
4. Dane certyfikatu podpisu będą możliwe do odczytania z podpisanej paczki. Nie traktuj ich jak poufnego formularza; nie umieszczaj niepotrzebnych prywatnych informacji. Podawaj dane zgodne z wymaganiami narzędzia i Twoją tożsamością wydawcy.
5. Wykonaj zaszyfrowaną kopię `threefold-upload.jks` poza tym komputerem. Upewnij się, że znasz hasło i możesz odczytać kopię. Sam folder LocalAppData nie zapewnia kopii zapasowej ani ochrony przed dostępem innego procesu na komputerze.
6. Zweryfikuj wpis; hasło ponownie zostanie odczytane interaktywnie:

```powershell
keytool -list -v -keystore "$keyPath" -alias threefold-upload
```

7. Aby ustawić `ANDROID_UPLOAD_KEYSTORE_BASE64`, skopiuj base64 bez tworzenia pliku tekstowego i bez wyświetlania wartości w terminalu:

```powershell
Set-Clipboard -Value ([Convert]::ToBase64String([IO.File]::ReadAllBytes($keyPath)))
```

8. Wklej zawartość tylko do pola wartości odpowiedniego **Environment secret** na GitHubie. Zapisz. Nie wklejaj jej tutaj do rozmowy.
9. Wyczyść bieżący schowek:

```powershell
Set-Clipboard -Value ''
```

Jeśli używasz historii/synchronizacji schowka, wyłącz je przed operacją lub usuń również poufny wpis z historii Windows/menedżera schowka. Samo zastąpienie bieżącej zawartości nie czyści historii. Uzupełnij pozostałe trzy sekrety.

Na Linux/macOS również użyj `keytool` w prywatnym folderze poza repo. Jeżeli tworzysz pomocniczy plik base64, traktuj go jak prywatny klucz, ogranicz dostęp i usuń po dodaniu sekretu; zachowaj właściwy keystore i jego zaszyfrowaną kopię.

**Upload key a app signing key:** nasz klucz służy do podpisania wysyłanego AAB. Dla nowej aplikacji w Play App Signing możesz pozwolić Google wygenerować klucz podpisujący APK dostarczane testerom. To odrębne role. Pipeline potrzebuje upload key, nie prywatnego klucza podpisującego zarządzanego przez Google.

### D. Zbuduj pierwsze podpisane AAB, bez uploadu

1. Otwórz [Actions → Google Play · Internal Testing](https://github.com/kpok/Tictactoe/actions/workflows/google-play-internal.yml).
2. Kliknij **Run workflow**. Upewnij się, że jesteś `kpok` i wybierasz gałąź **`main`**.
3. Ustaw:

| Pole | Pierwsza próba |
|---|---|
| `version_code` | `1`, **wyłącznie jeśli nigdy nie wysłałeś paczki z tym lub wyższym kodem** |
| `deploy_render` | **true** dla gry online po konfiguracji Rendera. **false** dla paczki offline. |
| `publish` | **false / niezaznaczone** |
| `release_status` | **draft** |

4. Uruchom. Przebieg ma przejść: walidacja → pełne CI dla tego samego SHA (Node, Playwright, build Androida, emulator, walidacja release i aktualizacji) → opcjonalny deploy na Render i kontrola `/health` → `sign-and-publish`. Klucz Rendera i dane podpisu trafiają do oddzielnych zadań i środowisk.
5. Jeżeli pojawi się **Review deployments**, sprawdź commit i wyniki, potem zatwierdź `google-play-internal`. Nie zatwierdzaj niespodziewanego uruchomienia.
6. Z zielonego runu pobierz artefakt **`threefold-signed-aab-1`** (numer odpowiada wejściu). Rozpakuj ZIP **poza repo**. W środku jest **`threefold.aab`**.
7. Do Play nie wysyłaj `app-debug.apk`, instrumentation APK ani `app-release-unsigned.aab`. Podpisany plik jest właściwym artefaktem.
8. Opcjonalnie lokalnie sprawdź podpis:

```powershell
jarsigner -verify -verbose -certs 'C:\SCIEZKA-POZA-REPO\threefold.aab'
```

Dla poprawnej paczki narzędzie powinno potwierdzić podpis; ostrzeżenie o certyfikacie self-signed może wystąpić przy własnym upload key. Nie ignoruj błędów naruszenia integralności czy braku podpisu. Fingerprint upload certificate możesz porównać przez `keytool -printcert -jarfile` z wynikiem `keytool -list`. Po aktywacji App Signing certyfikat APK zainstalowanego z Play może być inny niż upload certificate — to spodziewane.

Pipeline dodatkowo odczytuje manifest rzeczywistego AAB i sprawdza certyfikat podpisu względem Twojego upload key. Próba aktualizacji używa osobnego jednorazowego klucza CI — nie pobieraj z niej paczek do Play.

Pipeline sprawdza SHA źródeł i hash **niepodpisanego** artefaktu przed podpisaniem. Podpisanie zmienia plik, więc hash końcowego AAB nie będzie równy hash niepodpisanego AAB.

**Zatrzymanie kontrolne:** na tym etapie nic nie zostało wysłane do Google Play. Nazwa joba `sign-and-publish` nie oznacza uploadu, gdy `publish=false`. Podpisany AAB jest jednak publicznym artefaktem GitHuba (retencja 1 dzień).

### E. Pierwszy upload ręcznie, tylko Internal Testing

1. W Play Console wybierz **właściwą aplikację** i **Internal testing**.
2. Przejdź do wydań i wybierz utworzenie nowego wydania. Skonfiguruj **Play App Signing** zgodnie z ekranem Console; dla nowej aplikacji możesz wybrać klucz podpisu generowany przez Google.
3. Wgraj **`threefold.aab`** pobrane z etapu D. Sprawdź wykryty pakiet **`com.kpok.threefold`**, versionCode i versionName. VersionName bierze się z `package.json`; nie wpisuje się go jako wejścia workflowa.
4. Uzupełnij nazwę wydania i opis zmian, np. „Pierwszy test: AI, lokalne PvP, języki i zapis gry”. Nazwa/opis mogą być widoczne testerom.
5. Napraw błędy wskazane przez Console. Nie zmieniaj deklaracji odbiorców lub danych tylko po to, żeby ominąć walidację. Google może poprosić o dalsze ustawienia lub weryfikację.
6. Na ekranie podsumowania sprawdź jeszcze raz **Internal testing / Testy wewnętrzne**. Zatwierdź udostępnienie na tej ścieżce zgodnie z aktualnym interfejsem.
7. **Nie wybieraj Production, Promote to production, open testing ani innej ścieżki.** Gdy ekran mówi o produkcji, wycofaj się i sprawdź lokalizację.

Pierwszy ręczny upload rejestruje pakiet dla używanej przez nas akcji API. Nie próbujemy tworzyć aplikacji samym API. Uruchomienie CI ponownie z `publish=false` nie zużywa kodu wersji w Play; upload do Play już tak.

### F. Dodaj testerów i zainstaluj grę przez Play

1. W sekcji testerów Internal testing utwórz listę e-mail albo użyj właściwej grupy Google. Dodaj swoje konto Google z telefonu oraz wybranych testerów. Nie commituj listy e-maili.
2. Zapisz listę/wybór testerów. Skopiuj link do dołączenia do testu i przekaż go prywatnie właściwym osobom.
3. Tester otwiera link, będąc zalogowany na **konto dodane do listy**, akceptuje udział i przechodzi do instalacji przez Google Play. Sam link nie zastępuje przypisania konta do testu. Publikacja/link mogą wymagać czasu na przetworzenie.
4. Jeśli wcześniej masz debug APK z GitHuba z tym samym pakietem, instalacja wersji Play może kolidować z innym podpisem. Zapisz potrzebne wyniki gry i odinstaluj debugową wersję przed instalacją Play — odinstalowanie usuwa lokalne dane.
5. Sprawdź pierwszy start, AI, lokalne PvP, limit3 znaków/FIFO, języki, zapis/wznowienie po zamknięciu aplikacji, Wstecz i układ ekranu. Włącz tryb samolotowy i sprawdź lokalną grę. Przy kolejnym wydaniu sprawdź aktualizację **bez odinstalowania** i zachowanie danych.
6. W „Reklamy i wiek” potwierdź status „Reklamy testowe”. Reklama może się nie załadować lub nie wypełnić, co nie blokuje gry. Dla osób poniżej 18 lat i o nieznanym wieku potwierdź brak żądań reklam, zgodnie z bramką Families. Jeśli paczka była budowana z `deploy_render=true`, włącz **Online** i rozegraj mecz z drugim telefonem lub przeglądarką, dołączając po kodzie.

### G. Opcjonalnie: kolejne wydania automatycznie przez API

Ten etap nie jest potrzebny do pierwszego ręcznego testu. Nie dodawaj długowiecznego klucza „na zapas”.

1. W [Google Cloud Console](https://console.cloud.google.com) wybierz lub utwórz projekt i włącz **Google Play Android Developer API** (`androidpublisher.googleapis.com`). Samo włączenie API nie nadaje praw do aplikacji.
2. W **IAM & Admin → Service Accounts** utwórz dedykowane konto, np. `threefold-internal-publisher`. Nie przyznawaj projektu Cloud roli Owner/Editor.
3. W Play Console → **Users and permissions → Invite new users** dodaj adres e-mail tego konta usługowego. W **App permissions** wybierz wyłącznie Threefold. Nie nadawaj dostępu do wszystkich obecnych/przyszłych aplikacji.
4. Nadaj minimalnie odczyt informacji aplikacji i **Release to testing tracks**. Zarządzanie testerami nadaj tylko gdy potrzebne, a edycję draft app tylko gdy wymaga tego stan aplikacji/API. **Nie nadawaj Admin, produkcyjnych wydań, finansów ani rozliczeń.** Uprawnienie testowych wydań obejmuje ścieżki testowe — nie jest samo w sobie ograniczeniem tylko do internal; dodatkowo nasz YAML ustawia na sztywno `tracks: internal`.
5. Na koncie usługowym → **Keys → Add key → Create new key → JSON** wygeneruj klucz. Jeśli polityka Cloud zabrania tworzenia kluczy, zatrzymaj się; nie osłabiaj jej automatycznie. Obecny pipeline używa JSON; WIF/OIDC wymagałby osobnej zmiany.
6. Pobrany JSON przenieś do prywatnego folderu poza repo. Wklej **całą oryginalną zawartość JSON**, nie base64, do Environment secret **`GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`** w `google-play-internal`. Usuń zbędne kopie z Downloads/schowka; zachowaj klucz zgodnie ze swoją bezpieczną procedurą lub usuń lokalną kopię po skutecznym ustawieniu. Nie wysyłaj pliku na GitHub jako załącznika.
7. Uruchom workflow na `main` z **nowym, większym `version_code`**, np. `2` po uploadzie `1`, i **`publish=true`**.
8. Wybierz `release_status` świadomie:

| Status | Efekt na ścieżce internal |
|---|---|
| `draft` | Upload i zapis wydania roboczego; nie udostępnia go jeszcze testerom |
| `completed` | Udostępnia wydanie testerom, o ile pozwala stan aplikacji/Console; **nie oznacza produkcji** |

Gdy aplikacja ma stan draft, zacznij od `draft`; później dokończ ją w Console. Wgrany kod wersji nie nadaje się do ponownego nowego uploadu tylko dlatego, że wydanie pozostaje draft. Do kolejnego uploadu używaj wartości większej od najwyższej użytej w Play. Zakres pipeline’u: `1..2100000000`.

9. Po zielonym runie potwierdź w Console **pakiet, versionCode, ścieżkę internal i status**. Nie traktuj samego zielonego builda albo zielonego draftu jako potwierdzenia dostępności dla testerów.
10. Zaktualizuj grę przez Play i wykonaj test z etapu F. Nie ponawiaj w ciemno uploadu z tym samym versionCode po timeoutcie — najpierw sprawdź, czy Google już go przyjęło.

### H. Kontrola przed każdym commitem i wydaniem

W folderze repo, przed zatwierdzeniem:

```sh
git status --short
git diff --cached --name-only
git diff --cached --stat
```

Sprawdź listę plików, a następnie lokalnie ich rzeczywistą zawartość. Nie publikuj wyników zawierających sekrety. Używaj `git add` z konkretnymi plikami zamiast bezmyślnego `git add .`. Nie używaj `git add -f` dla kluczy. Pobierane paczki, klucze i JSON-y przechowuj poza checkoutem.

Lista przed wydaniem:

- [ ] Wybrany `main` i znany/przejrzany commit; testy dla wydawanego SHA przeszły.
- [ ] `google-play-internal` ograniczone do gałęzi main; sekrety tylko w Environment secrets.
- [ ] Upload key znany, backup sprawdzony, hasła zapisane prywatnie.
- [ ] Żaden klucz/hasło/JSON nie jest śledzony, w commicie, artefakcie ani w logach.
- [ ] Pierwszy build: `publish=false`; dopiero świadomy upload API: `publish=true`.
- [ ] Właściwy podpisany AAB, pakiet `com.kpok.threefold`, poprawny versionCode.
- [ ] Ekran Google Play wskazuje **Internal testing**, nie produkcję.
- [ ] Tester używa właściwego konta Google; lista i link są zapisane.
- [ ] Deklaracje odpowiadają paczce; Internal Testing wskazuje profil reklam testowych, bez przychodu; profilu testowego nie promuj do produkcji.

### I. Błędy i przypadkowe ujawnienie

| Problem | Co zrobić |
|---|---|
| Joby skipped | Sprawdź konto `kpok`, main i osobę ponawiającą run; inny aktor nie jest dopuszczony |
| Waiting for review / środowisko blokuje | Sprawdź reviewerów oraz regułę **Branch main**, nie znosząc ochrony tylko dla obejścia błędu |
| Actions unavailable / action is not allowed | [Diagnostyka repo](WORKFLOW_SECURITY_PL.md); nie dodawaj PAT ani sekretów do listy dozwolonych akcji |
| Missing environment secret | Dodaj dokładną nazwę w odpowiednim środowisku; nie drukuj wartości |
| Błędne hasło / alias | Sprawdź interaktywnie przez keytool lokalnie; nie dopisuj haseł do YAML |
| Package not found | Ręczny pierwszy upload i zgodność pakietu/konta Play |
| 403 od Play API | Sprawdź włączenie API i uprawnienia konta do **tej aplikacji**; uwzględnij propagację. Nie nadawaj automatycznie Admin |
| Zajęty versionCode | Nowy wyższy kod; sprawdź też uploady do innych ścieżek |
| Draft app wymaga draft | Wybierz draft lub dokończ konfigurację Console |
| Testy czerwone | Nie pomijaj testów; podpisywanie/upload są blokowane |
| Tester nie widzi gry | Sprawdź konto Google, zapis listy, rollout internal i czas przetwarzania |
| APK debug koliduje z Play | Różne podpisy; odinstaluj debug po zabezpieczeniu potrzebnych danych |

**Jeśli sekret trafił do publicznego repo, traktuj go jako ujawniony nawet po usunięciu pliku.**

1. Zatrzymaj publikowanie i nie przesyłaj ponownie sekretu w zgłoszeniu problemu.
2. Dla klucza konta usługowego wyłącz/usuń ujawniony klucz w Google Cloud, sprawdź aktywność i uprawnienia, utwórz nowy tylko w razie potrzeby, zaktualizuj secret.
3. Dla upload keystore zgłoś/resetuj upload key przez procedurę Play App Signing; sama zmiana hasła lokalnego pliku nie unieważnia skradzionej kopii. Zaktualizuj pipeline i backup po rejestracji nowego certyfikatu.
4. Usuń niebezpieczne artefakty/logi/kopie i dopiero po unieważnieniu poświadczeń oczyść historię Git zgodnie z procedurą incydentu. Sam `.gitignore`, nowy commit lub przepisanie historii nie usuwa cudzych kopii.
5. Sprawdź uruchomienia Actions i zmiany w Play/Cloud. Nie obracaj bez potrzeby właściwego app signing key — to inna operacja niż reset upload key.

### Źródła i zakres weryfikacji

Instrukcja odzwierciedla kod pipeline’u i oficjalne źródła sprawdzone 2026-10-27:

- [Konfiguracja testów i testerów](https://support.google.com/googleplay/android-developer/answer/9845334)
- [Play App Signing i upload key](https://support.google.com/googleplay/android-developer/answer/9842756)
- [Podpisywanie Android](https://developer.android.com/studio/publish/app-signing)
- [Google Play Developer API i konto usługowe](https://developers.google.com/android-publisher/getting_started)
- [Uprawnienia do konkretnej aplikacji](https://developers.google.com/android-publisher/api-ref/rest/v3/grants)
- [Akcja uploadu — dokładna przypięta wersja](https://github.com/r0adkll/upload-google-play/tree/e738b9dd8f2476ea806d921b64aacd24f34515a5)

Nie odczytano Twoich sekretów, nie sprawdzono zawartości Twojego konta Play, nie wygenerowano klucza i nie wykonano podpisania/uploadu w ramach przygotowania instrukcji. Gotowy workflow nie jest dowodem udanego wydania. Rzeczywisty wynik wymaga wykonania powyższych kroków przez właściciela.

## 3. iPhone i TestFlight

TestFlight jest częścią [Apple Developer Program](https://developer.apple.com/programs/enroll/). Apple podaje **99 USD rocznie**. Cenę w lokalnej walucie zobaczysz przy rejestracji. Do rejestracji i wysyłki nie potrzebujesz iPhone’a. Do poniższej ścieżki podpisu potrzebujesz dostępu do Maca z Xcode 26 lub nowszym, a do instalacji beta potrzebujesz iPhone’a z iOS 16 lub nowszym. Obecny GitHub Actions tworzy niepodpisane archiwum.

### 1. Zarejestruj się u Apple

1. Użyj własnego Apple Account z włączonym uwierzytelnianiem dwuskładnikowym. Wejdź na stronę [Apple Developer Program](https://developer.apple.com/programs/enroll/) i rozpocznij rejestrację.
2. Jako osoba fizyczna lub JDG wybierz **Individual**. Apple może poprosić o potwierdzenie tożsamości. Zaakceptuj umowę, opłać członkostwo i poczekaj na aktywację. Przy późniejszej publicznej publikacji Apple wyświetla imię i nazwisko jako nazwę sprzedawcy.

### 2. Zarejestruj identyfikator i dodaj aplikację

1. W [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/identifiers/list) wybierz **Identifiers → + → App IDs → App**. Utwórz jawny identyfikator `com.kpok.threefold`, zgodny z projektem iOS.
2. W [App Store Connect](https://appstoreconnect.apple.com/) wybierz **Apps → + → New App**. Zaznacz **iOS**, wpisz nazwę **Threefold**, wybierz język, dopasuj **Bundle ID** i podaj własne SKU, np. `threefold-ios`. W razie blokady zaakceptuj wymagane umowy jako Account Holder.
3. Jeśli identyfikator jest zajęty, ustal nowy i użyj go zarówno w projekcie Xcode iOS, jak i w App Store Connect.

### 3. Zbuduj podpisane archiwum w Xcode

1. Na Macu pobierz repo i przejdź do jego katalogu. Wersja offline wymaga tylko tych poleceń:

   ```sh
   npm ci
   npm run ios:sync
   open ios/App/App.xcodeproj
   ```

   Dla wersji online podmień polecenie synchronizacji na `THREEFOLD_API_URL=https://twoja-usluga.onrender.com npm run ios:sync`, używając adresu działającego Rendera z [etapu Render Free](#1-render-free). W repo używamy Node 24 do buildów mobilnych.

2. W Xcode otwórz **Settings → Accounts** i dodaj swoje konto Apple. Wybierz target **App → Signing & Capabilities**, zaznacz **Automatically manage signing** i wybierz zespół Apple Developer Program. Sprawdź identyfikator. W **General** ustaw wersję i numer buildu. Przy kolejnych uploadach zwiększaj numer buildu.
3. Wybierz cel **Any iOS Device**, a następnie **Product → Archive**. W Organizerze wybierz archiwum i kliknij **Distribute App → TestFlight Internal Only**. Jeśli planujesz udostępnić ten sam build testerom zewnętrznym, wybierz **TestFlight & App Store**. Ten upload udostępnia build w App Store Connect do dalszej dystrybucji. [Instrukcja podpisu i dystrybucji Xcode](https://developer.apple.com/documentation/xcode/distributing-your-app-for-beta-testing-and-releases).
4. Poczekaj, aż build pojawi się na karcie **TestFlight**. Jeśli panel pyta o zgodność eksportową, odpowiedz zgodnie z faktycznym użyciem szyfrowania w paczce.

### 4. Zainstaluj przez TestFlight

- **Wewnętrznie:** w **TestFlight → Internal Testing** utwórz grupę, dodaj build i siebie jako testera. Tester wewnętrzny jest użytkownikiem App Store Connect z odpowiednią rolą. [Apple: testerzy wewnętrzni](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/).
- **Dla znajomych:** utwórz też grupę zewnętrzną, dodaj build i informacje o teście, a pierwszy build prześlij do przeglądu beta. Po zatwierdzeniu udostępnij zaproszenie e-mailem albo linkiem. [Apple: testerzy zewnętrzni](https://developer.apple.com/help/app-store-connect/test-a-beta-version/invite-external-testers).
- Na iPhonie zainstaluj **TestFlight** z App Store, otwórz zaproszenie i zainstaluj Threefold. Sprawdź grę offline i wznowienie partii, a jeśli paczka ma adres Rendera, rozegraj mecz online z Androidem po kodzie pokoju.

#### Co robi GitHub Actions

Workflow [iOS · unsigned device archive](https://github.com/kpok/Tictactoe/actions/workflows/ios-build.yml) buduje plik `Threefold-iOS-unsigned.zip` na macOS. To archiwum do weryfikacji kompilacji. Do TestFlight użyj podpisanego archiwum z kroku 3. Automatyczny podpis i upload w GitHub Actions pozostają do skonfigurowania po aktywacji członkostwa Apple.
