import { mailApps } from './mail-apps';

describe('mailApps', () => {
  it('offers only the provider of the address', () => {
    expect(mailApps('laura.martin@gmail.com', 'ios').map((a) => a.name)).toEqual(['Gmail']);
    expect(mailApps('Laura@GoogleMail.com', 'desktop').map((a) => a.name)).toEqual(['Gmail']);
    for (const email of ['a@hotmail.com', 'a@hotmail.es', 'a@outlook.es', 'a@live.com', 'a@msn.com', 'a@hotmail.co.uk']) {
      expect(mailApps(email, 'ios').map((a) => a.name)).withContext(email).toEqual(['Outlook']);
    }
  });

  it('offers none for other providers and both when only the username is known', () => {
    expect(mailApps('a@yahoo.es', 'ios')).toEqual([]);
    expect(mailApps('a@icloud.com', 'android')).toEqual([]);
    expect(mailApps('a@gmail.com.example.org', 'ios')).toEqual([]);
    expect(mailApps(null, 'desktop').map((a) => a.name)).toEqual(['Gmail', 'Outlook']);
  });

  it('opens the web in a new tab, with Gmail on that account searching the e-mail', () => {
    const [gmail] = mailApps('laura.martin@gmail.com', 'desktop');
    expect(gmail.newTab).toBeTrue();
    expect(gmail.href).toBe(
      'https://mail.google.com/mail/u/laura.martin%40gmail.com/#search/in%3Aanywhere+%22Restablece+tu+contrase%C3%B1a%22'
    );
    expect(mailApps(null, 'ios')[0].href).toContain('/mail/u/0/');
    expect(mailApps('a@outlook.com', 'ios')[0].href).toBe('https://outlook.live.com/mail/0/');
  });

  it('opens the app on Android, with the web as fallback', () => {
    const [outlook] = mailApps('a@hotmail.com', 'android');
    expect(outlook.newTab).toBeFalse();
    expect(outlook.href).toMatch(/^intent:#Intent;.*package=com\.microsoft\.office\.outlook;/);
    expect(outlook.href).toContain('S.browser_fallback_url=' + encodeURIComponent('https://outlook.live.com/mail/0/'));
    expect(mailApps('a@gmail.com', 'android')[0].href).toContain('package=com.google.android.gm;');
  });
});
