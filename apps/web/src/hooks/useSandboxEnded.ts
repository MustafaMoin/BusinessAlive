import { useEffect, useState } from 'react'

/** Set when the API answers 410 SANDBOX_EXPIRED (or the countdown reaches zero). Module-level so late mounts see it. */
let ended = false
const EVENT = 'ba:sandbox-ended'

export function markSandboxEnded() {
  if (ended) return
  ended = true
  window.dispatchEvent(new Event(EVENT))
}

export function clearSandboxEnded() {
  ended = false
  window.dispatchEvent(new Event(EVENT))
}

export function useSandboxEnded() {
  const [value, setValue] = useState(ended)
  useEffect(() => {
    const on = () => setValue(ended)
    window.addEventListener(EVENT, on)
    on()
    return () => window.removeEventListener(EVENT, on)
  }, [])
  return value
}
