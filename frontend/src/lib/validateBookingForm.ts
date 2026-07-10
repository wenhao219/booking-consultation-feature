export interface BookingFormValues {
  clientName: string;
  clientEmail: string;
  clientPhone?: string;
  slotId: string;
  notes?: string;
}

export type FormErrors = Partial<Record<keyof BookingFormValues, string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateBookingForm(values: BookingFormValues): FormErrors {
  const errors: FormErrors = {};

  if (!values.clientName || values.clientName.trim().length < 2) {
    errors.clientName = 'Please enter your full name';
  }

  if (!values.clientEmail || !EMAIL_RE.test(values.clientEmail)) {
    errors.clientEmail = 'Please enter a valid email address';
  }

  if (!values.clientPhone || values.clientPhone.trim().length < 6 || !/^\d+$/.test(values.clientPhone.trim())) {
    errors.clientPhone = 'Please enter a valid phone number';
  }

  if (!values.slotId) {
    errors.slotId = 'Please choose an available time slot';
  }

  return errors;
}

export function isFormValid(errors: FormErrors): boolean {
  return Object.keys(errors).length === 0;
}
