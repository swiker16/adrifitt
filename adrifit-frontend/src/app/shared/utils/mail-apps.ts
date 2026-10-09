import { InstallPlatform } from '../../core/services/install.service';

/** "Abrir Gmail" / "Abrir Outlook" (recuperar contraseña). */
export interface MailApp {
  kind: 'gmail' | 'outlook';
  name: 'Gmail' | 'Outlook';
  /** Web address, or on Android an intent that opens the app (and that web address without it). */
  href: string;
  /** Web addresses open in a new tab so this page (and its countdown) stays; intents do not. */
  newTab: boolean;
}

const GMAIL_DOMAIN = /^(gmail|googlemail)\.com$/;
/** Personal Microsoft accounts: outlook.com/.es, hotmail.com/.es/.co.uk, live.com, msn.com… */
const OUTLOOK_DOMAIN = /^(outlook|hotmail|live|msn)\.(com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/;
/** Subject of the e-mail (backend PasswordResetService): Gmail opens a search for it, spam included. */
const RESET_SUBJECT = 'Restablece tu contraseña';

const ANDROID_PACKAGE = { gmail: 'com.google.android.gm', outlook: 'com.microsoft.office.outlook' } as const;

/**
 * Mail apps to offer after asking for the link: the provider of the e-mail address (Gmail or Outlook),
 * both when only the username is known (`email` null), none for any other provider.
 */
export function mailApps(email: string | null, platform: InstallPlatform): MailApp[] {
  const domain = email === null ? null : email.trim().toLowerCase().split('@').pop() ?? '';
  const kinds: MailApp['kind'][] =
    domain === null ? ['gmail', 'outlook']
      : GMAIL_DOMAIN.test(domain) ? ['gmail']
        : OUTLOOK_DOMAIN.test(domain) ? ['outlook']
          : [];
  return kinds.map((kind) => {
    const web = kind === 'gmail' ? gmailWeb(email) : 'https://outlook.live.com/mail/0/';
    return platform === 'android'
      ? { kind, name: kind === 'gmail' ? 'Gmail' : 'Outlook', href: androidIntent(ANDROID_PACKAGE[kind], web), newTab: false }
      : { kind, name: kind === 'gmail' ? 'Gmail' : 'Outlook', href: web, newTab: true };
  });
}

/** The account of that address (/u/<email>/, the first one when unknown) searching the e-mail anywhere. */
function gmailWeb(email: string | null): string {
  const account = email ? encodeURIComponent(email.trim()) : '0';
  const search = encodeURIComponent(`in:anywhere "${RESET_SUBJECT}"`).replace(/%20/g, '+');
  return `https://mail.google.com/mail/u/${account}/#search/${search}`;
}

/** Opens the installed app; without it (or if the browser refuses) the web address. */
function androidIntent(pkg: string, fallback: string): string {
  return 'intent:#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;'
    + `package=${pkg};S.browser_fallback_url=${encodeURIComponent(fallback)};end`;
}
