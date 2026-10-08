export interface PublicTestimonial {
  id: number;
  authorName: string;
  planName: string | null;
  rating: number;
  content: string;
  createdAt: string;
}

export interface Testimonial extends PublicTestimonial {
  clientId: number;
  visible: boolean;
  /** The trainer has not published or hidden it yet (it is not on the landing until approved). */
  pending: boolean;
}

export interface CreateTestimonialRequest {
  rating: number;
  content: string;
}
