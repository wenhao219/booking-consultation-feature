const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:3001/api';

export interface Slot {
  id: string;
  consultantId: string;
  startTime: string;
  endTime: string;
  status: 'available' | 'booked' | 'blocked';
}

export interface Booking {
  id: string;
  slotId: string;
  clientName: string;
  clientEmail: string;
  clientPhone?: string;
  status: 'pending' | 'confirmed' | 'cancelled' | 'completed';
  notes?: string;
}

export interface BookSlotInput {
  slotId: string;
  clientName: string;
  clientEmail: string;
  clientPhone?: string;
  notes?: string;
}

export class BookingApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = 'BookingApiError';
  }
}

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const message = Array.isArray(body.message)
      ? body.message.join(', ')
      : body.message || 'Something went wrong talking to the booking service';
    throw new BookingApiError(message, res.status);
  }
  if (res.status === 204) {
    return undefined as unknown as T;
  }
  return res.json();
}

export async function getAvailableSlots(consultantId: string): Promise<Slot[]> {
  const res = await fetch(`${API_BASE}/slots?consultantId=${encodeURIComponent(consultantId)}`);
  return handleResponse<Slot[]>(res);
}

export async function bookSlot(input: BookSlotInput): Promise<Booking> {
  const res = await fetch(`${API_BASE}/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slotId: input.slotId,
      clientName: input.clientName,
      clientEmail: input.clientEmail,
      clientPhone: input.clientPhone || undefined,
      notes: input.notes || undefined,
    }),
  });
  return handleResponse<Booking>(res);
}

export async function cancelBooking(id: string): Promise<Booking> {
  const res = await fetch(`${API_BASE}/bookings/${id}/cancel`, { method: 'PATCH' });
  return handleResponse<Booking>(res);
}
