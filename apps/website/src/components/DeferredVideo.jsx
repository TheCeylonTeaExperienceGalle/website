import { useEffect, useRef, useState } from 'react'

export default function DeferredVideo({
  src,
  poster,
  className,
  loadWhenVisible = false,
  ariaLabel,
}) {
  const containerRef = useRef(null)
  const videoRef = useRef(null)
  const [canLoad, setCanLoad] = useState(false)
  const [isPlaying, setIsPlaying] = useState(false)

  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const saveData = navigator.connection?.saveData

    if (reducedMotion || saveData) {
      return undefined
    }

    if (loadWhenVisible && 'IntersectionObserver' in window) {
      const observer = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting) {
            setCanLoad(true)
            observer.disconnect()
          }
        },
        { rootMargin: '300px' },
      )

      if (containerRef.current) {
        observer.observe(containerRef.current)
      }

      return () => observer.disconnect()
    }

    // Above-the-fold video: wait until the page has finished loading, then start when idle,
    // so it never competes with the HTML, CSS, fonts and poster on first paint.
    let idleId
    let timerId
    const activate = () => setCanLoad(true)
    const scheduleActivate = () => {
      if ('requestIdleCallback' in window) {
        idleId = window.requestIdleCallback(activate, { timeout: 2500 })
      } else {
        timerId = window.setTimeout(activate, 1000)
      }
    }

    if (document.readyState === 'complete') {
      scheduleActivate()
    } else {
      window.addEventListener('load', scheduleActivate, { once: true })
    }

    return () => {
      window.removeEventListener('load', scheduleActivate)
      if (idleId && 'cancelIdleCallback' in window) window.cancelIdleCallback(idleId)
      window.clearTimeout(timerId)
    }
  }, [loadWhenVisible])

  useEffect(() => {
    if (!canLoad || !videoRef.current || !('IntersectionObserver' in window)) {
      return undefined
    }

    const video = videoRef.current
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        video.play().catch(() => {})
      } else {
        video.pause()
      }
    })

    observer.observe(video)
    return () => observer.disconnect()
  }, [canLoad])

  const posterSrc = loadWhenVisible && !canLoad ? undefined : poster
  // While the video buffers, the poster behind it stays visible; the video then fades in over it.
  const hideUntilPlaying = canLoad && !isPlaying

  return (
    <div
      ref={containerRef}
      className="h-full w-full"
      style={
        posterSrc
          ? {
              backgroundImage: `url("${posterSrc}")`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }
          : undefined
      }
    >
      <video
        ref={videoRef}
        autoPlay={canLoad}
        loop
        muted
        playsInline
        preload="none"
        poster={posterSrc}
        onPlaying={() => setIsPlaying(true)}
        className={className}
        style={{ opacity: hideUntilPlaying ? 0 : 1, transition: 'opacity 600ms ease' }}
        aria-label={ariaLabel}
      >
        {canLoad && <source src={src} type="video/mp4" />}
        Your browser does not support the video tag.
      </video>
    </div>
  )
}
