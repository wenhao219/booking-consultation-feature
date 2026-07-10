import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Booking Consultation',
  description: 'Book a consultation with one of our specialists.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
