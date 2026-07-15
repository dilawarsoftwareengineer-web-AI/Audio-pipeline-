const STEPS_META = [
  { n: 1, icon: '📥', name: 'Audio Input',               idle: 'Waiting for recording...' },
  { n: 2, icon: '🧠', name: 'Whisper Transcription',     idle: 'Detecting speech & language...' },
  { n: 3, icon: '🌐', name: 'Google Translate → Urdu',   idle: 'Translating text segments...' },
  { n: 4, icon: '🔊', name: 'Google TTS (Urdu)',         idle: 'Generating Urdu speech...' },
  { n: 5, icon: '🎛',  name: 'Audio Assembly',            idle: 'Reconstructing with pauses...' },
]

function dotClass(status) {
  if (status === 'running') return 'step-dot running'
  if (status === 'done')    return 'step-dot done'
  if (status === 'error')   return 'step-dot error'
  return 'step-dot idle'
}

function dotChar(status) {
  if (status === 'done')  return '✔'
  if (status === 'error') return '✖'
  return '●'
}

export default function PipelineSteps({ steps }) {
  const byStep = {}
  steps.forEach(s => { byStep[s.step] = s })

  return (
    <div className="steps">
      {STEPS_META.map(({ n, icon, name, idle }) => {
        const info   = byStep[n]
        const status = info?.status ?? 'idle'
        return (
          <div key={n} className={`step ${status !== 'idle' ? status : ''}`}>
            <span className="step-ico">{icon}</span>
            <div className="step-body">
              <div className="step-name">{name}</div>
              <div className="step-detail">{info?.detail || idle}</div>
            </div>
            <span className={dotClass(status)}>{dotChar(status)}</span>
          </div>
        )
      })}
    </div>
  )
}
