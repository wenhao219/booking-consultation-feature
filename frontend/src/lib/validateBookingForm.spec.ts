import { validateBookingForm, isFormValid, BookingFormValues } from './validateBookingForm';

function baseValues(overrides: Partial<BookingFormValues> = {}): BookingFormValues {
  return {
    clientName: 'Wen Hou',
    clientEmail: 'wen@example.com',
    clientPhone: '+65 8888 1234',
    slotId: 'slot-1',
    notes: '',
    ...overrides,
  };
}

describe('validateBookingForm', () => {
  it('passes for a fully valid form', () => {
    const errors = validateBookingForm(baseValues());
    expect(isFormValid(errors)).toBe(true);
  });

  it('flags a missing or too-short name', () => {
    const errors = validateBookingForm(baseValues({ clientName: 'A' }));
    expect(errors.clientName).toBeDefined();
  });

  it('flags an invalid email', () => {
    const errors = validateBookingForm(baseValues({ clientEmail: 'not-an-email' }));
    expect(errors.clientEmail).toBeDefined();
  });

  it('flags a missing slot selection', () => {
    const errors = validateBookingForm(baseValues({ slotId: '' }));
    expect(errors.slotId).toBeDefined();
  });
});
