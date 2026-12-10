import { useEffect, useRef } from 'react'
import type { ButtonHTMLAttributes, PropsWithChildren } from 'react'
import { X } from 'lucide-react'

export function Wordmark() {
  return (
    <span className="wordmark" aria-label="Folia">
      <svg viewBox="0 0 37 36" width="34" height="33" aria-hidden="true">
        <path
          fill="currentColor"
          d="M6 4h29l-6 7H12L6 4Zm5 10h16l-6 7h-4l-7 11H1l10-18Z"
        />
      </svg>
      <b>Folia</b>
    </span>
  )
}
export function IconButton({
  label,
  children,
  ...props
}: PropsWithChildren<
  ButtonHTMLAttributes<HTMLButtonElement> & { label: string }
>) {
  return (
    <button
      {...props}
      type="button"
      className={'icon-button ' + (props.className || '')}
      aria-label={label}
      title={label}
    >
      {children}
    </button>
  )
}
export function Modal({
  title,
  onClose,
  children,
  closeLabel = 'Close',
}: PropsWithChildren<{
  title: string
  onClose: () => void
  closeLabel?: string
}>) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current
    el?.showModal()
    return () => el?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="modal"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
      aria-labelledby="modal-title"
    >
      <div className="modal-inner">
        <div className="modal-head">
          <h2 id="modal-title">{title}</h2>
          <IconButton label={closeLabel} onClick={onClose}>
            <X />
          </IconButton>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export const formatTime = (s: number) =>
  Number.isFinite(s)
    ? Math.floor(Math.max(0, s) / 60) +
      ':' +
      String(Math.floor(Math.max(0, s)) % 60).padStart(2, '0')
    : '0:00'
export function stored<T>(key: string, initial: T): T {
  try {
    const v = localStorage.getItem('folia.' + key)
    return v ? JSON.parse(v) : initial
  } catch {
    return initial
  }
}
export function save(key: string, value: unknown) {
  try {
    localStorage.setItem('folia.' + key, JSON.stringify(value))
  } catch {
    /* Storage may be unavailable in private browsing. */
  }
}
