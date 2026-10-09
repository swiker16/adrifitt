/** A client who has a template (routine or diet) active right now, as a library card shows it. */
export interface AssignedClient {
  clientId: number;
  /** "LM" (first letters of the first and last name). */
  initials: string;
}
