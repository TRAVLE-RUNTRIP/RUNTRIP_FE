// 시연용 코스 시뮬레이션 설정 시트 (#12 준비). 평균 페이스와 배속을 고르면 GPS 없이 코스를 따라 달리는 것처럼 측정해요.
import { useEffect, useState } from 'react'
import { formatDuration, formatPace, type RunSim } from '../lib/runTracker'

const PACE_MIN = 3 * 60
const PACE_MAX = 10 * 60
const PACE_STEP = 10
const PACE_DEFAULT = 6 * 60
const SPEEDS = [1, 5, 10, 20]
const SPEED_DEFAULT = 10

interface SimSheetProps {
  /** 코스 거리(km). 실제로 걸리는 시간을 미리 보여줘요. */
  distanceKm: number
  onStart: (sim: Pick<RunSim, 'paceSec' | 'speed'>) => void
  onClose: () => void
}

export function SimSheet({ distanceKm, onStart, onClose }: SimSheetProps) {
  const [paceSec, setPaceSec] = useState(PACE_DEFAULT)
  const [speed, setSpeed] = useState(SPEED_DEFAULT)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const runSec = distanceKm * paceSec
  const realSec = runSec / speed
  const step = (delta: number) => setPaceSec((p) => Math.min(PACE_MAX, Math.max(PACE_MIN, p + delta)))

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="코스 시뮬레이션" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>코스 시뮬레이션</h2>
          <button type="button" className="text-button" onClick={onClose}>
            닫기
          </button>
        </div>
        <p className="field-hint sim-desc">GPS 없이 이 코스를 정한 페이스로 달리는 것처럼 보여줘요. 시연용이에요.</p>

        <section className="sim-field">
          <h3>평균 페이스</h3>
          <div className="sim-pace">
            <button type="button" className="sim-step" onClick={() => step(-PACE_STEP)} disabled={paceSec <= PACE_MIN} aria-label="10초 빠르게">
              −
            </button>
            <output className="sim-pace-value" aria-live="polite">
              <span className="number">{formatPace(paceSec)}</span>
              <span className="sim-pace-unit">/km</span>
            </output>
            <button type="button" className="sim-step" onClick={() => step(PACE_STEP)} disabled={paceSec >= PACE_MAX} aria-label="10초 느리게">
              +
            </button>
          </div>
          <input
            type="range"
            className="sim-range"
            min={PACE_MIN}
            max={PACE_MAX}
            step={PACE_STEP}
            value={paceSec}
            onChange={(e) => setPaceSec(Number(e.target.value))}
            aria-label="평균 페이스"
          />
        </section>

        <section className="sim-field">
          <h3>배속</h3>
          <div className="quick-km sim-speeds">
            {SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                className={`quick-km-button${s === speed ? ' selected' : ''}`}
                aria-pressed={s === speed}
                onClick={() => setSpeed(s)}
              >
                {s === 1 ? '실제 속도' : `${s}배`}
              </button>
            ))}
          </div>
        </section>

        <p className="info-box sim-summary">
          <span>
            {distanceKm}km를 <strong>{formatDuration(runSec * 1000)}</strong> 동안 달린 기록이 돼요.
            <br />
            화면에서는 약 <strong>{formatDuration(realSec * 1000)}</strong> 걸려요.
          </span>
        </p>

        <button type="button" className="primary block-button" onClick={() => onStart({ paceSec, speed })}>
          시뮬 시작
        </button>
      </div>
    </div>
  )
}
