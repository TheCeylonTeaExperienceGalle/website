import { useEffect, useState } from 'react'

// Only appears if a page chunk takes noticeably long, so fast loads never flash a full-screen loader.
const SHOW_DELAY_MS = 250

export default function Loading() {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), SHOW_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [])

  return (
    <div
      className={`tea-loader fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-[#1A3D1A] ${
        visible ? 'tea-loader--visible' : ''
      }`}
      role="status"
      aria-live="polite"
    >
      <div className="relative flex h-[120px] w-[120px] items-center justify-center">
        <div
          className="tea-loader-ring absolute inset-0 rounded-full"
          style={{ border: '1.5px solid rgba(184,150,12,0.18)', borderTopColor: '#B8960C' }}
        />
        <img
          src="/logo.webp"
          alt=""
          width="84"
          height="84"
          className="h-[84px] w-[84px] object-contain"
          decoding="async"
        />
      </div>
      <p className="mt-6 font-sans text-[11px] font-bold uppercase tracking-[0.22em] text-[#B8960C]">
        Brewing Excellence…
      </p>
      <span className="sr-only">Loading</span>

      <style>{`
        .tea-loader {
          opacity: 0;
          pointer-events: none;
          transition: opacity 200ms ease;
        }
        .tea-loader--visible {
          opacity: 1;
          pointer-events: auto;
        }
        @keyframes tea-loader-spin {
          to { transform: rotate(360deg); }
        }
        .tea-loader-ring { animation: tea-loader-spin 1s linear infinite; }
        @media (prefers-reduced-motion: reduce) {
          .tea-loader-ring { animation-duration: 3s; }
        }
      `}</style>
    </div>
  )
}
