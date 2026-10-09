export interface PublicTestimonial {
  id: number;
  authorName: string;
  planName: string | null;
  rating: number;
  content: string;
  /** Featured: the first one on the landing. */
  pinned: boolean;
  createdAt: string;
}

export interface Testimonial extends PublicTestimonial {
  clientId: number;
  visible: boolean;
  /** The trainer has not published or hidden it yet (it is not on the landing until approved). */
  pending: boolean;
  /** Order on the landing chosen by the trainer (1, 2, 3…; 0 = not ordered yet, shown first). */
  position: number;
}

/** "Revisar antes de publicar": new testimonials wait for the trainer (true) or go straight to the web. */
export interface TestimonialSettings {
  requireApproval: boolean;
}

export interface CreateTestimonialRequest {
  rating: number;
  content: string;
}
