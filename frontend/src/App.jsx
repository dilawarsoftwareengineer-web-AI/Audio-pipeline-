import { useState, useRef, useEffect, useCallback } from 'react'
import './App.css'
import Visualizer    from './Visualizer'
import PipelineSteps from './PipelineSteps'

// ── helpers ────────────────────────────────────────────────────────────────
function fmtTime(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, '0')
  const s = String(sec % 60).padStart(2, '0')
  return `${m}:${s}`
}

const POLL_MS = 1200

// ── component ──────────────────────────────────────────────────────────────
export default function App() {
  const [isRecording, setIsRecording]   = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [elapsed, setElapsed]           = useState(0)
  const [steps, setSteps]               = useState([])
  const [transcript, setTranscript]     = useState('')
  const [translation, setTranslation]   = useState('')
  const [audioUrl, setAudioUrl]         = useState(null)
  const [dlUrl, setDlUrl]               = useState(null)
  const [error, setError]               = useState(null)
  const [analyser, setAnalyser]         = useState(null)

  const mediaRecRef  = useRef(null)
  const chunksRef    = useRef([])
  const timerRef     = useRef(null)
  const pollRef      = useRef(null)
  const audioCtxRef  = useRef(null)

  // ── reset state ──────────────────────────────────────────────────────────
  const reset = () => {
    setSteps([])
    setTranscript('')
    setTranslation('')
    setAudioUrl(null)
    setDlUrl(null)
    setError(null)
  }

  // ── start / stop recording ───────────────────────────────────────────────
  const startRecording = async () => {
    reset()
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })

      // Web Audio visualizer
      const ctx      = new AudioContext()
      audioCtxRef.current = ctx
      const src      = ctx.createMediaStreamSource(stream)
      const analyserNode = ctx.createAnalyser()
      analyserNode.fftSize = 1024
      src.connect(analyserNode)
      setAnalyser(analyserNode)

      // MediaRecorder — prefer wav, fallback to webm
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/ogg;codecs=opus'

      const rec = new MediaRecorder(stream, { mimeType })
      mediaRecRef.current = rec
      chunksRef.current   = []

      rec.ondataavailable = e => { if (e.data.size > 0) chunksRef.current.push(e.data) }
      rec.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType })
        submitAudio(blob)
      }

      rec.start(100)
      setIsRecording(true)
      setElapsed(0)
      timerRef.current = setInterval(() => setElapsed(p => p + 1), 1000)
    } catch (err) {
      setError(`Microphone access denied: ${err.message}`)
    }
  }

  const stopRecording = () => {
    clearInterval(timerRef.current)
    setIsRecording(false)
    setAnalyser(null)
    audioCtxRef.current?.close()
    mediaRecRef.current?.stop()
    mediaRecRef.current?.stream.getTracks().forEach(t => t.stop())
    setIsProcessing(true)
  }

  const toggleRecording = () => {
    if (isRecording) stopRecording()
    else             startRecording()
  }

  // ── file upload ───────────────────────────────────────────────────────────
  const handleFile = e => {
    const file = e.target.files[0]
    if (!file) return
    reset()
    setIsProcessing(true)
    submitAudio(file)
    e.target.value = ''
  }

  // ── submit audio to Flask ─────────────────────────────────────────────────
  const submitAudio = useCallback(async (blob) => {
    const fd = new FormData()
    fd.append('audio', blob, 'recording.webm')

    try {
      const res = await fetch('/process', { method: 'POST', body: fd })
      if (!res.ok) throw new Error(`Server error ${res.status}`)
      const { job_id } = await res.json()
      pollStatus(job_id)
    } catch (err) {
      setError(`Upload failed: ${err.message}`)
      setIsProcessing(false)
    }
  }, [])

  // ── poll /status/:id ──────────────────────────────────────────────────────
  const pollStatus = useCallback((jobId) => {
    const poll = async () => {
      try {
        const res  = await fetch(`/status/${jobId}`)
        const data = await res.json()

        setSteps(data.steps || [])

        // extract transcript & translation from step data
        const t2 = data.steps?.find(s => s.step === 2)
        const t3 = data.steps?.find(s => s.step === 3)
        if (t2?.data?.transcript) setTranscript(t2.data.transcript)
        if (t3?.data?.translation) setTranslation(t3.data.translation)

        if (data.error) {
          setError(data.error)
          setIsProcessing(false)
          return
        }

        if (data.result) {
          const url = `/result_url/${jobId}`
          const dl  = `/download/${jobId}`
          setAudioUrl(url)
          setDlUrl(dl)
          setIsProcessing(false)
          return
        }

        // keep polling
        pollRef.current = setTimeout(poll, POLL_MS)
      } catch (err) {
        setError(`Polling error: ${err.message}`)
        setIsProcessing(false)
      }
    }
    poll()
  }, [])

  // cleanup on unmount
  useEffect(() => () => {
    clearInterval(timerRef.current)
    clearTimeout(pollRef.current)
  }, [])

  // ── render ────────────────────────────────────────────────────────────────
  const btnDisabled = isProcessing && !isRecording

  return (
    <>
      {/* Background orbs */}
      <div className="bg-orb orb-1" />
      <div className="bg-orb orb-2" />
      <div className="bg-orb orb-3" />

      <div className="app-wrap">
        <div className="container">

          {/* Header */}
          <header className="header">
            <div className="logo">
              <div className="logo-icon">🎙</div>
              <div>
                <h1 className="logo-title">VoiceBridge</h1>
                <p className="logo-sub">AI Audio Translation Pipeline</p>
              </div>
            </div>
            <div className="badges">
              <span className="badge">Whisper ASR</span>
              <span className="badge">Google Translate</span>
              <span className="badge">Piper TTS</span>
            </div>
          </header>

          {/* Main grid */}
          <div className="main-grid">

            {/* ── Recorder card ── */}
            <section className="card col-recorder">
              <h2 className="card-title">Record Your Voice</h2>
              <p className="card-sub">Speak in English — we'll translate it to Urdu and speak it back to you.</p>

              <Visualizer analyser={analyser} isRecording={isRecording} />

              <div className="timer">{fmtTime(elapsed)}</div>

              <button
                className={`record-btn${isRecording ? ' recording' : ''}`}
                onClick={toggleRecording}
                disabled={btnDisabled}
              >
                <span className="btn-inner">
                  <span className={`rec-dot${isRecording ? ' square' : ''}`} />
                  <span>{isRecording ? 'Stop Recording' : isProcessing ? 'Processing…' : 'Start Recording'}</span>
                </span>
              </button>

              <div className="divider"><span>or</span></div>

              <label className="upload-label">
                📂 Upload a WAV / MP3 file
                <input
                  type="file" accept="audio/*"
                  style={{ display: 'none' }}
                  onChange={handleFile}
                  disabled={isRecording || isProcessing}
                />
              </label>
            </section>

            {/* ── Pipeline status card ── */}
            <section className="card col-status">
              <h2 className="card-title">Pipeline Status</h2>
              <p className="card-sub">Live step-by-step progress of your audio being processed.</p>
              <PipelineSteps steps={steps} />
            </section>

            {/* ── Results card ── */}
            <section className="card col-results">
              <h2 className="card-title">Results</h2>

              <div className="results-grid">
                <div className="result-box">
                  <div className="result-lbl">📝 English Transcription</div>
                  <div className={`result-txt${transcript ? ' filled' : ''}`}>
                    {transcript || 'Your transcription will appear here…'}
                  </div>
                </div>
                <div className="result-box">
                  <div className="result-lbl">🇵🇰 Urdu Translation</div>
                  <div className={`result-txt hindi${translation ? ' filled' : ''}`}>
                    {translation || 'اردو ترجمہ یہاں ظاہر ہوگا...'}
                  </div>
                </div>
              </div>

              {audioUrl && (
                <div className="audio-section">
                  <div className="audio-lbl">🎵 Translated Audio Output</div>
                  <audio
                    key={audioUrl}
                    className="audio-player"
                    src={audioUrl}
                    controls
                    autoPlay
                  />
                  <a href={dlUrl} className="dl-btn" download="translated_output.wav">
                    ⬇ Download Audio
                  </a>
                </div>
              )}

              {error && (
                <div className="err-box">
                  <span>⚠️</span>
                  <span>{error}</span>
                </div>
              )}
            </section>

          </div>{/* /main-grid */}
        </div>

        <footer className="footer">
          Built with Faster-Whisper · Google Translate · Piper TTS · Flask · React + Vite
        </footer>
      </div>
    </>
  )
}
