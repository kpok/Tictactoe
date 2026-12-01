import en from './locales/en.js';
import pl from './locales/pl.js';
import tl from './locales/tl.js';
import es from './locales/es.js';
import pt from './locales/pt.js';
import fr from './locales/fr.js';
import de from './locales/de.js';
import it from './locales/it.js';
import ru from './locales/ru.js';
import ar from './locales/ar.js';
import hi from './locales/hi.js';
import zhCN from './locales/zh-CN.js';
import ja from './locales/ja.js';
import ko from './locales/ko.js';
import id from './locales/id.js';
import bn from './locales/bn.js';

export const LANGUAGES = Object.freeze([
  { code: 'pl', name: 'Polski', short: 'PL' },
  { code: 'en', name: 'English', short: 'EN' },
  { code: 'tl', name: 'Tagalog', short: 'TL' },
  { code: 'es', name: 'Español', short: 'ES' },
  { code: 'pt', name: 'Português', short: 'PT' },
  { code: 'fr', name: 'Français', short: 'FR' },
  { code: 'de', name: 'Deutsch', short: 'DE' },
  { code: 'it', name: 'Italiano', short: 'IT' },
  { code: 'ru', name: 'Русский', short: 'RU' },
  { code: 'ar', name: 'العربية', short: 'AR', direction: 'rtl' },
  { code: 'hi', name: 'हिन्दी', short: 'HI' },
  { code: 'zh-CN', name: '简体中文', short: 'ZH' },
  { code: 'ja', name: '日本語', short: 'JA' },
  { code: 'ko', name: '한국어', short: 'KO' },
  { code: 'id', name: 'Bahasa Indonesia', short: 'ID' },
  { code: 'bn', name: 'বাংলা', short: 'BN' }
]);
export const MESSAGES = Object.freeze({ pl, en, tl, es, pt, fr, de, it, ru, ar, hi, 'zh-CN': zhCN, ja, ko, id, bn });
/** Canonical BCP-47 language keys; Filipino browser preferences also select Tagalog. */
export function normalizeLanguage(value) {
  if (typeof value !== 'string') return null;
  const tag = value.trim().replaceAll('_', '-').toLowerCase();
  const exact = LANGUAGES.find(language => language.code.toLowerCase() === tag);
  if (exact) return exact.code;
  const base = tag.split('-')[0];
  if (base === 'fil') return 'tl';
  if (base === 'zh') return 'zh-CN';
  return LANGUAGES.find(language => language.code === base)?.code || null;
}
export function languageFromPreferences(preferences = []) {
  for (const value of Array.isArray(preferences) ? preferences : []) {
    const language = normalizeLanguage(value);
    if (language) return language;
  }
  return 'en';
}
const roomConnectionMessages = {
  en: {
    roomRateLimited: 'Too many requests. Try again in a moment.',
    closeOnlineRoom: 'Leave game',
    leaveRoomConfirm: 'Leave this room?',
    leaveRoomFailed: 'Could not leave the room. Check your connection and try again.',
    roomClosed: 'You left the room.',
    roomEnded: 'The room was closed or expired.',
    roomExpiryWarning: 'Room closes soon. Minutes remaining: {minutes}. Make a move to keep playing.',
    roomChat: 'Room chat',
    chatRules: 'Harassment, threats, discriminatory or sexual content, and sharing personal information are prohibited. Play with people you trust. These rules apply to chat and nicknames. An installation reference is used for temporary suspensions.',
    chat_suspended: 'Chat is suspended for this installation. You can play without chat or a custom nickname.',
    installation_required: 'Chat requires local storage to identify this installation.',
    chatAccept: 'I accept the chat rules',
    chatBlockPlayer: 'Block player',
    chatReportMessage: 'Report chat',
    chatReportName: 'Report nickname',
    chatBlockConfirm: 'Block chat and hide nicknames for the rest of this room?',
    chatReportConfirm: 'Send a moderation report without message text or nicknames?',
    chatReported: 'Report sent.',
    chatReportRateLimited: 'Too many report attempts. Try again shortly.',
    chatSafetyFailed: 'Could not complete this action. Try again.',
    chatPlayerBlocked: 'Chat is blocked in this room.',
    chatPrivacy: 'The server filters messages and relays them to the other player without saving chat history. A random installation reference is used to enforce temporary chat suspensions. Reports send that reference, the category, room code and player seat to the operator for moderation. They do not include messages or nicknames.',
    chat_terms_required: 'Accept the chat rules before using chat or a nickname.',
    roomNickname: 'Nickname (optional)',
    chatMessage: 'Message',
    chatSend: 'Send',
    chatMute: 'Mute chat',
    chatUnmute: 'Unmute chat',
    chatSlowDown: 'Wait a moment before sending another message.',
    chatUnavailable: 'Message not sent. The other player may be offline or have muted chat.',
    name_blocked: 'That nickname contains blocked language. Choose another nickname.',
    chat_blocked: 'Your message contains blocked language. Edit it and try again.',
    moderation_unavailable: 'Custom nicknames and chat are temporarily unavailable. You can play without a nickname.',
    opponentLeft: 'The other player left the room.',
    roomConnecting: 'Connecting to the game server…',
    roomServerStarting: 'Waiting for the server. It may be starting up. This can take about a minute.',
    roomConnectionTimeout: 'The server did not respond. Check your connection and try again.',
  },
  pl: {
    roomRateLimited: 'Zbyt wiele żądań do serwera. Spróbuj ponownie za chwilę.',
    closeOnlineRoom: 'Wyjdź z gry',
    leaveRoomConfirm: 'Opuścić pokój?',
    leaveRoomFailed: 'Nie udało się opuścić pokoju. Sprawdź połączenie i spróbuj ponownie.',
    roomClosed: 'Pokój został opuszczony.',
    roomEnded: 'Pokój został zamknięty lub wygasł.',
    roomExpiryWarning: 'Pokój wkrótce wygaśnie. Pozostało minut: {minutes}. Wykonaj ruch, aby grać dalej.',
    roomChat: 'Czat w pokoju',
    chatRules: 'Nie nękaj, nie groź, nie publikuj treści dyskryminujących, seksualnych ani danych osobowych. Graj z osobami, którym ufasz. Zasady dotyczą czatu i pseudonimów. Identyfikator instalacji pozwala egzekwować czasowe zawieszenia.',
    chat_suspended: 'Czat jest czasowo zawieszony na tej instalacji. Możesz grać bez czatu i własnego pseudonimu.',
    installation_required: 'Czat wymaga pamięci lokalnej do identyfikacji instalacji.',
    chatAccept: 'Akceptuję zasady czatu',
    chatBlockPlayer: 'Zablokuj gracza',
    chatReportMessage: 'Zgłoś czat',
    chatReportName: 'Zgłoś pseudonim',
    chatBlockConfirm: 'Zablokować czat i ukryć pseudonimy do końca tej gry w pokoju?',
    chatReportConfirm: 'Wysłać zgłoszenie bez treści wiadomości i pseudonimów?',
    chatReported: 'Zgłoszenie wysłane.',
    chatReportRateLimited: 'Za dużo prób zgłoszenia. Spróbuj ponownie za chwilę.',
    chatSafetyFailed: 'Nie udało się wykonać tej czynności. Spróbuj ponownie.',
    chatPlayerBlocked: 'Czat w tym pokoju jest zablokowany.',
    chatPrivacy: 'Serwer filtruje i przekazuje wiadomości drugiemu graczowi bez zapisywania historii. Losowy identyfikator instalacji służy do egzekwowania czasowej blokady czatu. Zgłoszenia przekazują operatorowi identyfikator, kategorię, kod pokoju i oznaczenie gracza w celu moderacji. Nie zawierają wiadomości ani pseudonimów.',
    chat_terms_required: 'Zaakceptuj zasady czatu przed użyciem czatu lub pseudonimu.',
    roomNickname: 'Pseudonim (opcjonalnie)',
    chatMessage: 'Wiadomość',
    chatSend: 'Wyślij',
    chatMute: 'Wycisz czat',
    chatUnmute: 'Włącz czat',
    chatSlowDown: 'Odczekaj chwilę przed wysłaniem kolejnej wiadomości.',
    chatUnavailable: 'Wiadomość nie została wysłana. Drugi gracz może być offline albo mieć wyciszony czat.',
    name_blocked: 'Pseudonim zawiera niedozwolone słowa. Wybierz inny.',
    chat_blocked: 'Wiadomość zawiera niedozwolone słowa. Zmień jej treść i spróbuj ponownie.',
    moderation_unavailable: 'Własne pseudonimy i czat są chwilowo niedostępne. Możesz grać bez pseudonimu.',
    opponentLeft: 'Drugi gracz opuścił pokój.',
    roomConnecting: 'Łączenie z serwerem gry…',
    roomServerStarting: 'Czekamy na serwer. Może się właśnie uruchamiać. To może potrwać około minuty.',
    roomConnectionTimeout: 'Serwer nie odpowiedział. Sprawdź połączenie i spróbuj ponownie.',
  },
};

export function hasMessage(key) {
  return Object.hasOwn(en, key) || Object.hasOwn(roomConnectionMessages.en, key);
}
export function message(language, key) {
  const code = normalizeLanguage(language) || 'en';
  if (Object.hasOwn(roomConnectionMessages.en, key)) {
    return (roomConnectionMessages[code] ?? roomConnectionMessages.en)[key];
  }
  if (!hasMessage(key)) return key;
  return Object.hasOwn(MESSAGES[code], key) ? MESSAGES[code][key] : en[key];
}
export function directionFor(language) {
  return LANGUAGES.find(item => item.code === normalizeLanguage(language))?.direction || 'ltr';
}
