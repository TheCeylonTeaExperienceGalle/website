import { useEffect, useState } from 'react'

const PRODUCTION_BOOKING_URL = 'https://tcte-booking-engine.vercel.app/book'

const configuredBookingUrl = import.meta.env.VITE_BOOKING_URL
const bookingUrl =
  (typeof configuredBookingUrl === 'string' ? configuredBookingUrl.trim() : '') ||
  PRODUCTION_BOOKING_URL

export default function Nav({ navigate, currentPage }) {
  const [menuOpen, setMenuOpen] = useState(false)

  const links = [
    { label: 'Home', key: 'home' },
    { label: 'About', key: 'about' },
    { label: 'Services', key: 'services' },
    { label: 'Gallery', key: 'gallery' },
    { label: 'Journal', key: 'blog' },
    { label: 'Contact', key: 'contact' },
  ]

  useEffect(() => {
    const handleEscape = (event) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }

    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [])

  return (
    <>
      <a
        href="#main-content"
        className="fixed left-4 top-3 z-[100] -translate-y-24 bg-[#1A3D1A] px-4 py-3 text-sm font-bold text-white transition-transform focus:translate-y-0"
      >
        Skip to main content
      </a>
      <nav aria-label="Primary navigation" className="flex justify-between items-center px-4 lg:px-8 py-4 bg-[#F9F6F0] border-b border-gray-200 sticky top-0 z-50">
        <button
          type="button"
          className="text-2xl font-serif font-bold text-[#2D6A2D] cursor-pointer flex items-center"
          onClick={() => navigate('home')}
          aria-label="Go to The Ceylon Tea Experience home page"
        >
          <img
            src={`${import.meta.env.BASE_URL}logo.webp`}
            alt="The Ceylon Tea Experience"
            width="256"
            height="256"
            className="h-44 w-auto object-contain -my-16"
          />
        </button>

        {/* Desktop Links */}
        <ul className="hidden md:flex gap-4 lg:gap-8 text-xs font-sans font-bold uppercase tracking-wider text-gray-600">
          {links.map((l) => (
            <li key={l.key}>
              {l.key === 'blog' ? (
                <a
                  href="/blog"
                  aria-current={currentPage === l.key ? 'page' : undefined}
                  className={`normal-case cursor-pointer hover:text-[#2D6A2D] transition ${
                    currentPage === l.key ? 'text-[#2D6A2D] border-b-2 border-[#2D6A2D] pb-1' : ''
                  }`}
                >
                  {l.label}
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate(l.key)}
                  aria-current={currentPage === l.key ? 'page' : undefined}
                  className={`cursor-pointer hover:text-[#2D6A2D] transition ${
                    currentPage === l.key ? 'text-[#2D6A2D] border-b-2 border-[#2D6A2D] pb-1' : ''
                  }`}
                >
                  {l.label}
                </button>
              )}
            </li>
          ))}
        </ul>

        <div className="hidden md:flex items-center gap-4">
          <a
            href={bookingUrl}
            className="bg-[#2D6A2D] text-white px-4 lg:px-6 py-3 text-xs font-bold uppercase tracking-wider hover:bg-[#1A3D1A] transition cursor-pointer rounded-sm shadow-md"
          >
            Book Now
          </a>
        </div>

        {/* Mobile Hamburger */}
        <button
          className="md:hidden text-[#1A3D1A] text-2xl"
          onClick={() => setMenuOpen(!menuOpen)}
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={menuOpen}
          aria-controls="mobile-navigation"
        >
          {menuOpen ? '✕' : '☰'}
        </button>

        {/* Mobile Menu */}
        {menuOpen && (
          <div id="mobile-navigation" className="absolute top-[100%] left-0 right-0 bg-[#F9F6F0] border-b border-gray-200 md:hidden z-50 shadow-lg">
            {links.map((l) => (
              l.key === 'blog' ? (
                <a
                  key={l.key}
                  href="/blog"
                  onClick={() => setMenuOpen(false)}
                  aria-current={currentPage === l.key ? 'page' : undefined}
                  className="block w-full px-8 py-4 text-left text-xs font-sans font-bold normal-case tracking-wider text-gray-600 hover:text-[#2D6A2D] hover:bg-gray-50 cursor-pointer border-b border-gray-100"
                >
                  {l.label}
                </a>
              ) : (
                <button
                  type="button"
                  key={l.key}
                  onClick={() => { navigate(l.key); setMenuOpen(false) }}
                  aria-current={currentPage === l.key ? 'page' : undefined}
                  className="block w-full px-8 py-4 text-left text-xs font-sans font-bold uppercase tracking-wider text-gray-600 hover:text-[#2D6A2D] hover:bg-gray-50 cursor-pointer border-b border-gray-100"
                >
                  {l.label}
                </button>
              )
            ))}
            <div className="px-8 py-6">
              <a
                href={bookingUrl}
                className="block w-full bg-[#2D6A2D] py-3 text-center text-xs font-bold uppercase tracking-wider text-white rounded-sm shadow-md"
              >
                Book Now
              </a>
            </div>
          </div>
        )}
      </nav>
    </>
  )
}
