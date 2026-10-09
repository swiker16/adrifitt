export interface Client {
  id: number;
  userId: number;
  username?: string;
  email?: string;
  firstName: string;
  lastName: string;
  phone?: string;
  birthDate?: string;
  /** MUJER | HOMBRE | OTRO (which body measurements the check-ins ask for). */
  sex?: 'MUJER' | 'HOMBRE' | 'OTRO' | null;
  objective?: string;
  notes?: string;
  /** Target weight (kg) set by the trainer; null = none. */
  targetWeightKg?: number | null;
  trainerId?: number;
  photoBase64?: string;
  createdAt: string;
}

export interface CreateClientRequest {
  firstName: string;
  lastName: string;
  phone: string;
  birthDate: string;
  objective: string;
  email: string;
  planId: number;
  trainerId?: number;
  billingPeriod?: import('./plan.model').BillingPeriod;
  /** Special conditions: price per billing period instead of the plan price. */
  customPrice?: number | null;
  customPriceNote?: string | null;
  notes?: string;
}

export interface ClientCreatedResponse {
  client: Client;
  username: string;
  temporaryPassword: string;
}

export interface UpdateClientRequest {
  firstName: string;
  lastName: string;
  phone?: string;
  birthDate?: string;
  objective?: string;
  notes?: string;
  sex?: 'MUJER' | 'HOMBRE' | 'OTRO' | null;
}
