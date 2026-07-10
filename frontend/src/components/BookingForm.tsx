'use client';

import { useEffect, useMemo, useState } from 'react';
import { Fraunces, IBM_Plex_Sans } from 'next/font/google';
import styles from './BookingForm.module.css';
import { validateBookingForm, isFormValid, BookingFormValues, FormErrors } from '@/lib/validateBookingForm';
import { bookSlot, getAvailableSlots, BookingApiError, Slot } from '@/lib/bookingApi';

const fraunces = Fraunces({ subsets: ['latin'], weight: ['500', '600'], variable: '--font-fraunces' });
const plexSans = IBM_Plex_Sans({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-plex' });

const CONSULTANT_ID = 'consultant-1';
const CONSULTANT_NAME = 'Dr. Tan Wei Ling';

const EMPTY_VALUES: BookingFormValues = {
  clientName: '',
  clientEmail: '',
  clientPhone: '',
  slotId: '',
  notes: '',
};

function dayLabel(date: Date): string {
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

function timeLabel(date: Date): string {
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** Groups slots into same-day buckets, in chronological order, for the chip grid. */
function groupSlotsByDay(slots: Slot[]): { label: string; slots: Slot[] }[] {
  const groups = new Map<string, Slot[]>();
  for (const slot of slots) {
    const date = new Date(slot.startTime);
    const key = date.toDateString();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(slot);
  }
  return Array.from(groups.entries()).map(([key, daySlots]) => ({
    label: dayLabel(new Date(key)),
    slots: daySlots,
  }));
}

interface BookingFormProps {
  onBooked?: (bookingId: string) => void;
}

export default function BookingForm({ onBooked }: BookingFormProps) {
  const [values, setValues] = useState<BookingFormValues>(EMPTY_VALUES);
  const [errors, setErrors] = useState<FormErrors>({});
  const [slots, setSlots] = useState<Slot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(true);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  async function loadSlots() {
    setSlotsLoading(true);
    setSlotsError(null);
    try {
      setSlots(await getAvailableSlots(CONSULTANT_ID));
    } catch {
      setSlotsError("Couldn't load available times. Please refresh and try again.");
    } finally {
      setSlotsLoading(false);
    }
  }

  useEffect(() => {
    loadSlots();
  }, []);

  const dayGroups = useMemo(() => groupSlotsByDay(slots), [slots]);
  const selectedSlot = useMemo(() => slots.find((s) => s.id === values.slotId) ?? null, [slots, values.slotId]);

  function updateField<K extends keyof BookingFormValues>(field: K, value: BookingFormValues[K]) {
    setValues((prev) => ({ ...prev, [field]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setApiError(null);
    setSuccessMessage(null);

    const validationErrors = validateBookingForm(values);
    setErrors(validationErrors);
    if (!isFormValid(validationErrors)) return;

    setSubmitting(true);
    try {
      const booking = await bookSlot(values);
      setSuccessMessage(
        `You're booked with ${CONSULTANT_NAME}. We'll send a confirmation to ${values.clientEmail}.`,
      );
      setValues(EMPTY_VALUES);
      onBooked?.(booking.id);
      loadSlots();
    } catch (err) {
      if (err instanceof BookingApiError && err.status === 409) {
        setApiError('That slot was just taken - please pick a different time.');
        loadSlots();
      } else if (err instanceof BookingApiError) {
        setApiError(err.message);
      } else {
        setApiError('Something went wrong. Please try again in a moment.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className={`${styles.wrapper} ${fraunces.variable} ${plexSans.variable}`}
    >
      <div className={styles.header}>
        <p className={styles.eyebrow}>Consultation</p>
        <h2 className={styles.title}>Book your time</h2>
        <p className={styles.subtitle}>with {CONSULTANT_NAME} - pick whatever works, we'll hold it for you.</p>
      </div>

      <div className={styles.section}>
        <label className={styles.label} htmlFor="clientName">Full name</label>
        <input
          id="clientName"
          className={styles.input}
          placeholder="As it appears on your NRIC"
          value={values.clientName}
          onChange={(e) => updateField('clientName', e.target.value)}
        />
        {errors.clientName && <span className={styles.fieldError}>{errors.clientName}</span>}
      </div>

      <div className={styles.section}>
        <label className={styles.label} htmlFor="clientEmail">Email</label>
        <input
          id="clientEmail"
          type="email"
          className={styles.input}
          placeholder="you@example.com"
          value={values.clientEmail}
          onChange={(e) => updateField('clientEmail', e.target.value)}
        />
        {errors.clientEmail && <span className={styles.fieldError}>{errors.clientEmail}</span>}
      </div>

      <div className={styles.section}>
        <label className={styles.label} htmlFor="clientPhone">Phone (optional)</label>
        <input
          id="clientPhone"
          className={styles.input}
          placeholder="+65 8888 1234"
          value={values.clientPhone}
          onChange={(e) => updateField('clientPhone', e.target.value)}
        />
        {errors.clientPhone && <span className={styles.fieldError}>{errors.clientPhone}</span>}
      </div>

      <div className={styles.section}>
        <span className={styles.label} id="slot-picker-label">Available times</span>

        {slotsLoading && <p className={styles.loadingState}>Loading available times...</p>}
        {slotsError && <p className={styles.formError} role="alert">{slotsError}</p>}
        {!slotsLoading && !slotsError && slots.length === 0 && (
          <p className={styles.emptyState}>No slots available right now - please check back soon.</p>
        )}

        {!slotsLoading && dayGroups.length > 0 && (
          <div role="group" aria-labelledby="slot-picker-label">
            {dayGroups.map((group) => (
              <div key={group.label} className={styles.dayGroup}>
                <p className={styles.dayLabel}>{group.label}</p>
                <div className={styles.chipGrid}>
                  {group.slots.map((slot) => {
                    const isSelected = slot.id === values.slotId;
                    return (
                      <button
                        key={slot.id}
                        type="button"
                        aria-pressed={isSelected}
                        className={`${styles.chip} ${isSelected ? styles.chipSelected : ''}`}
                        onClick={() => updateField('slotId', slot.id)}
                      >
                        {timeLabel(new Date(slot.startTime))}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
        {errors.slotId && <span className={styles.fieldError}>{errors.slotId}</span>}
      </div>

      {selectedSlot && (
        <div className={styles.ticket}>
          <p className={styles.ticketEyebrow}>Your slot</p>
          <p className={styles.ticketTime}>
            {dayLabel(new Date(selectedSlot.startTime))} &middot; {timeLabel(new Date(selectedSlot.startTime))}
          </p>
          <div className={styles.ticketPerforation} />
          <p className={styles.ticketMeta}>with {CONSULTANT_NAME}</p>
        </div>
      )}

      <div className={styles.section}>
        <label className={styles.label} htmlFor="notes">Anything we should know beforehand? (optional)</label>
        <textarea
          id="notes"
          className={styles.textarea}
          placeholder="Symptoms, concerns, or context for the consultation"
          value={values.notes}
          onChange={(e) => updateField('notes', e.target.value)}
        />
      </div>

      {apiError && <p className={styles.formError} role="alert">{apiError}</p>}
      {successMessage && <p className={styles.formSuccess} role="status">{successMessage}</p>}

      <button type="submit" className={styles.submit} disabled={submitting || slotsLoading}>
        {submitting ? 'Booking...' : 'Confirm booking'}
      </button>
    </form>
  );
} 