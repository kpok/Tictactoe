# Threefold na iPhone’a przez TestFlight

TestFlight jest częścią [Apple Developer Program](https://developer.apple.com/programs/enroll/). Apple podaje **99 USD rocznie**. Cenę w lokalnej walucie zobaczysz przy rejestracji. Do rejestracji i wysyłki nie potrzebujesz iPhone’a. Do poniższej ścieżki podpisu potrzebujesz dostępu do Maca z Xcode 26 lub nowszym, a do instalacji beta potrzebujesz iPhone’a z iOS 16 lub nowszym. Obecny GitHub Actions tworzy niepodpisane archiwum.

## 1. Zarejestruj się u Apple

1. Użyj własnego Apple Account z włączonym uwierzytelnianiem dwuskładnikowym. Wejdź na stronę [Apple Developer Program](https://developer.apple.com/programs/enroll/) i rozpocznij rejestrację.
2. Jako osoba fizyczna lub JDG wybierz **Individual**. Apple może poprosić o potwierdzenie tożsamości. Zaakceptuj umowę, opłać członkostwo i poczekaj na aktywację. Przy późniejszej publicznej publikacji Apple wyświetla imię i nazwisko jako nazwę sprzedawcy.

## 2. Zarejestruj identyfikator i dodaj aplikację

1. W [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/identifiers/list) wybierz **Identifiers → + → App IDs → App**. Utwórz jawny identyfikator `com.kpok.threefold`, zgodny z projektem iOS.
2. W [App Store Connect](https://appstoreconnect.apple.com/) wybierz **Apps → + → New App**. Zaznacz **iOS**, wpisz nazwę **Threefold**, wybierz język, dopasuj **Bundle ID** i podaj własne SKU, np. `threefold-ios`. W razie blokady zaakceptuj wymagane umowy jako Account Holder.
3. Jeśli identyfikator jest zajęty, ustal nowy i użyj go zarówno w projekcie Xcode iOS, jak i w App Store Connect.

## 3. Zbuduj podpisane archiwum w Xcode

1. Na Macu pobierz repo i przejdź do jego katalogu. Wersja offline wymaga tylko tych poleceń:

   ```sh
   npm ci
   npm run ios:sync
   open ios/App/App.xcodeproj
   ```

   Dla wersji online podmień polecenie synchronizacji na `THREEFOLD_API_URL=https://twoja-usluga.onrender.com npm run ios:sync`, używając adresu działającego Rendera z [instrukcji Androida](GOOGLE_PLAY_TESTING.md#render-free-dla-gry-online). W repo używamy Node 24 do buildów mobilnych.

2. W Xcode otwórz **Settings → Accounts** i dodaj swoje konto Apple. Wybierz target **App → Signing & Capabilities**, zaznacz **Automatically manage signing** i wybierz zespół Apple Developer Program. Sprawdź identyfikator. W **General** ustaw wersję i numer buildu. Przy kolejnych uploadach zwiększaj numer buildu.
3. Wybierz cel **Any iOS Device**, a następnie **Product → Archive**. W Organizerze wybierz archiwum i kliknij **Distribute App → TestFlight Internal Only**. Jeśli planujesz udostępnić ten sam build testerom zewnętrznym, wybierz **TestFlight & App Store**. Ten upload udostępnia build w App Store Connect do dalszej dystrybucji. [Instrukcja podpisu i dystrybucji Xcode](https://developer.apple.com/documentation/xcode/distributing-your-app-for-beta-testing-and-releases).
4. Poczekaj, aż build pojawi się na karcie **TestFlight**. Jeśli panel pyta o zgodność eksportową, odpowiedz zgodnie z faktycznym użyciem szyfrowania w paczce.

## 4. Zainstaluj przez TestFlight

- **Wewnętrznie:** w **TestFlight → Internal Testing** utwórz grupę, dodaj build i siebie jako testera. Tester wewnętrzny jest użytkownikiem App Store Connect z odpowiednią rolą. [Apple: testerzy wewnętrzni](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/).
- **Dla znajomych:** utwórz też grupę zewnętrzną, dodaj build i informacje o teście, a pierwszy build prześlij do przeglądu beta. Po zatwierdzeniu udostępnij zaproszenie e-mailem albo linkiem. [Apple: testerzy zewnętrzni](https://developer.apple.com/help/app-store-connect/test-a-beta-version/invite-external-testers).
- Na iPhonie zainstaluj **TestFlight** z App Store, otwórz zaproszenie i zainstaluj Threefold. Sprawdź grę offline i wznowienie partii, a jeśli paczka ma adres Rendera, rozegraj mecz online z Androidem po kodzie pokoju.

## Co robi GitHub Actions

Workflow [iOS · unsigned device archive](https://github.com/kpok/Tictactoe/actions/workflows/ios-build.yml) buduje plik `Threefold-iOS-unsigned.zip` na macOS. To archiwum do weryfikacji kompilacji. Do TestFlight użyj podpisanego archiwum z kroku 3. Automatyczny podpis i upload w GitHub Actions pozostają do skonfigurowania po aktywacji członkostwa Apple.
