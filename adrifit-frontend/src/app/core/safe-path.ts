/**
 * The current path without the secret tokens of the public links (questionnaire, activation, password
 * reset): it goes into error reports and server logs, where a token would let anyone open that link.
 */
export function safePath(path: string = location.pathname): string {
  return path.replace(/^\/(cuestionario|activar|restablecer)\/[^/?#]+/, '/$1/…');
}
