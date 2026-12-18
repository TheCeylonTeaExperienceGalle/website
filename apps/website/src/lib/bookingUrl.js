const PRODUCTION_BOOKING_URL = 'https://tcte-booking-engine.vercel.app/book'

const configuredBookingUrl = import.meta.env.VITE_BOOKING_URL

export const bookingUrl =
  (typeof configuredBookingUrl === 'string' ? configuredBookingUrl.trim() : '') ||
  PRODUCTION_BOOKING_URL
