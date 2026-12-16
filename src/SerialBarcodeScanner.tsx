import { useEffect, useRef, useState } from 'react'
import { BrowserMultiFormatReader } from '@zxing/browser'
import { BarcodeFormat, DecodeHintType } from '@zxing/library'

const SCAN_FORMATS = [
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
  BarcodeFormat.CODABAR,
  BarcodeFormat.ITF,
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.QR_CODE,
  BarcodeFormat.DATA_MATRIX,
]

type ScannerControls = { stop: () => void }

function cameraErrorMessage(error: unknown) {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Permita o uso da câmera para escanear o código de barras.'
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Nenhuma câmera foi encontrada neste aparelho.'
  }
  if (name === 'NotReadableError') {
    return 'A câmera está em uso por outro aplicativo.'
  }
  if (!window.isSecureContext) {
    return 'A câmera só abre em uma conexão segura (HTTPS).'
  }
  return 'Não foi possível abrir a câmera.'
}

export function SerialBarcodeScanner({
  disabled = false,
  onScan,
}: {
  disabled?: boolean
  onScan: (value: string) => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const controlsRef = useRef<ScannerControls | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const onScanRef = useRef(onScan)
  const [open, setOpen] = useState(false)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')

  onScanRef.current = onScan

  const stopCamera = () => {
    controlsRef.current?.stop()
    controlsRef.current = null
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
  }

  useEffect(() => () => stopCamera(), [])

  const openCamera = async () => {
    if (disabled || starting || open) return
    setError('')
    setStarting(true)

    if (!navigator.mediaDevices?.getUserMedia) {
      setError(
        window.isSecureContext
          ? 'A câmera não está disponível neste navegador.'
          : 'A câmera só abre em uma conexão segura (HTTPS).',
      )
      setStarting(false)
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      })
      const video = videoRef.current
      if (!video) {
        stream.getTracks().forEach((track) => track.stop())
        setError('Não foi possível abrir a câmera.')
        setStarting(false)
        return
      }

      streamRef.current = stream
      video.srcObject = stream
      video.muted = true
      video.setAttribute('playsinline', 'true')
      await video.play()
      setOpen(true)

      const hints = new Map()
      hints.set(DecodeHintType.POSSIBLE_FORMATS, SCAN_FORMATS)
      const reader = new BrowserMultiFormatReader(hints, {
        delayBetweenScanAttempts: 250,
        delayBetweenScanSuccess: 400,
      })
      const seen = { text: '', at: 0 }
      controlsRef.current = await reader.decodeFromStream(stream, video, (result) => {
        const text = result?.getText()?.trim()
        if (!text) return
        const now = Date.now()
        if (seen.text === text && now - seen.at < 2000) return
        seen.text = text
        seen.at = now
        onScanRef.current(text)
      })
      setOpen(true)
    } catch (caught) {
      stopCamera()
      setOpen(false)
      setError(cameraErrorMessage(caught))
    } finally {
      setStarting(false)
    }
  }

  const closeCamera = () => {
    stopCamera()
    setOpen(false)
  }

  return (
    <div className="inventario-serial-camera">
      <div className={`inventario-serial-camera-stage${open ? ' is-open' : ''}`}>
        <video ref={videoRef} muted playsInline autoPlay />
        <div className="inventario-serial-camera-frame" />
      </div>
      {open ? (
        <p className="inventario-serializar-hint">Aponte a câmera para o código de barras.</p>
      ) : (
        <button
          type="button"
          className="primary-button inventario-serial-camera-open"
          onClick={() => void openCamera()}
          disabled={disabled || starting}
        >
          {starting ? 'Abrindo câmera…' : 'Escanear com a câmera'}
        </button>
      )}
      {error ? (
        <p className="inventario-serial-camera-error" role="alert">
          {error}
        </p>
      ) : null}
      {open ? (
        <button
          type="button"
          className="secondary-button inventario-serial-camera-close"
          onClick={closeCamera}
        >
          Fechar câmera
        </button>
      ) : null}
    </div>
  )
}
