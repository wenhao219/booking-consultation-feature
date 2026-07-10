import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import BookingForm from './BookingForm';
import * as bookingApi from '@/lib/bookingApi';

// Keep the real BookingApiError class so `instanceof` checks inside
// BookingForm still work - only stub the network-calling functions.
jest.mock('@/lib/bookingApi', () => {
  const actual = jest.requireActual('@/lib/bookingApi');
  return {
    ...actual,
    getAvailableSlots: jest.fn(),
    bookSlot: jest.fn(),
  };
});

const mockedGetSlots = bookingApi.getAvailableSlots as jest.Mock;
const mockedBookSlot = bookingApi.bookSlot as jest.Mock;

const SAMPLE_SLOTS = [
  { id: 'slot-1', consultantId: 'consultant-1', startTime: '2099-01-01T02:00:00.000Z', endTime: '2099-01-01T03:00:00.000Z', status: 'available' },
  { id: 'slot-2', consultantId: 'consultant-1', startTime: '2099-01-01T03:00:00.000Z', endTime: '2099-01-01T04:00:00.000Z', status: 'available' },
];

async function fillValidForm() {
  await screen.findByLabelText('Available times');
  fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Wen Hou' } });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'wen@example.com' } });
  fireEvent.change(screen.getByLabelText('Available times'), { target: { value: 'slot-1' } });
}

describe('BookingForm', () => {
  beforeEach(() => {
    mockedGetSlots.mockReset();
    mockedBookSlot.mockReset();
    mockedGetSlots.mockResolvedValue(SAMPLE_SLOTS);
  });

  it('loads and displays available slots on mount', async () => {
    render(<BookingForm />);
    await waitFor(() => expect(mockedGetSlots).toHaveBeenCalledWith('consultant-1'));
    expect(await screen.findByLabelText('Available times')).toBeInTheDocument();
  });

  it('shows a friendly message when no slots are available', async () => {
    mockedGetSlots.mockResolvedValue([]);
    render(<BookingForm />);
    expect(await screen.findByText(/no slots available/i)).toBeInTheDocument();
  });

  it('shows validation errors when submitted empty', async () => {
    render(<BookingForm />);
    await screen.findByLabelText('Available times');

    fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }));

    expect(await screen.findByText('Please enter your full name')).toBeInTheDocument();
    expect(await screen.findByText('Please choose an available time slot')).toBeInTheDocument();
    expect(mockedBookSlot).not.toHaveBeenCalled();
  });

  it('submits successfully with a chosen slot', async () => {
    mockedBookSlot.mockResolvedValue({ id: 'booking-123' });
    const onBooked = jest.fn();

    render(<BookingForm onBooked={onBooked} />);
    await fillValidForm();

    fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }));

    await waitFor(() => expect(mockedBookSlot).toHaveBeenCalledWith(
      expect.objectContaining({ slotId: 'slot-1', clientEmail: 'wen@example.com' }),
    ));
    await waitFor(() => expect(onBooked).toHaveBeenCalledWith('booking-123'));
    expect(await screen.findByRole('status')).toHaveTextContent(/you're booked with/i);
  });

  it('shows a friendly message and refreshes slots on a scheduling conflict (409)', async () => {
    mockedBookSlot.mockRejectedValue(new bookingApi.BookingApiError('conflict', 409));

    render(<BookingForm />);
    await fillValidForm();

    fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/slot was just taken/i);
    // Once for the initial mount, once more after the 409 forces a refresh.
    await waitFor(() => expect(mockedGetSlots).toHaveBeenCalledTimes(2));
  });
});
