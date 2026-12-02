// 코스 지도: 경로선, 출발·도착, 경유 장소 번호 마커 (#5). 코스 상세(#9)·러닝(#7)에서도 같은 지도를 써요.
// T map을 불러오지 못하면(앱 키 없음, 네트워크 오류) 경로 모양만 그린 그림으로 대신 보여줘요.
// 경로선 위에 진행 방향 화살표(>)를 얹고, 지도를 누르면 전체 화면으로 크게 볼 수 있어요.
// 안전 조언(#11)의 [구간 색 보기]를 켜면 경로선을 등급별 색으로 바꿔 그려요.
import { useEffect, useId, useRef, useState } from 'react'
import type { CoursePlace, CourseType, LatLng, PathPoint, Safety } from '../api/types'
import { distanceM } from '../lib/geo'
import { gradesInUse, safetyGradeColor } from '../lib/safety'
import { loadTmap, type TmapMap, type TmapNamespace, type TmapOverlay } from './tmap'

const ROUTE_COLOR = '#2f5e48' // --color-accent
const START_COLOR = '#10241b' // --color-text

interface CourseMapProps {
  path: PathPoint[]
  places: CoursePlace[]
  start: LatLng
  end: LatLng
  type: CourseType
  /** 장소 마커를 누르면 불러요 (장소 카드 열기) */
  onPlaceClick?: (placeId: string) => void
  /** 있으면 경로선을 안전 등급 색으로 그려요 (#11). fromIndex·toIndex는 path 위치예요 */
  safetySegments?: Safety['segments'] | null
}

/** 안전 구간의 경로선 조각 (끝점은 다음 구간 시작점과 같아요) */
const segmentPath = (path: PathPoint[], seg: Safety['segments'][number]) =>
  path.slice(Math.max(seg.fromIndex, 0), Math.min(seg.toIndex, path.length - 1) + 1)

const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

const numberIcon = (n: number, color: string) =>
  svgUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 30 30">` +
      `<circle cx="15" cy="15" r="13" fill="${color}" stroke="#fff" stroke-width="3"/>` +
      `<text x="15" y="20" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="700" fill="#fff">${n}</text>` +
      `</svg>`,
  )

const pillIcon = (text: string, width: number) =>
  svgUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="26" viewBox="0 0 ${width} 26">` +
      `<rect x="1.5" y="1.5" width="${width - 3}" height="23" rx="11.5" fill="${START_COLOR}" stroke="#fff" stroke-width="3"/>` +
      `<text x="${width / 2}" y="17.5" text-anchor="middle" font-family="sans-serif" font-size="12" font-weight="700" fill="#fff">${text}</text>` +
      `</svg>`,
  )

/** 출발·도착이 같은 곳(순환 코스)이면 마커 하나에 "출발·도착"으로 보여줘요. */
const SAME_PLACE_M = 30
function endpointPills(start: LatLng, end: LatLng, type: CourseType) {
  const same = type !== 'ONE_WAY' || distanceM(start, end) <= SAME_PLACE_M
  return same
    ? [{ at: start, text: '출발·도착', width: 70 }]
    : [
        { at: start, text: '출발', width: 44 },
        { at: end, text: '도착', width: 44 },
      ]
}

/** 화살표 간격. 배지가 촘촘하면 지도가 지저분해서 250m마다, 긴 코스는 간격을 늘려 최대 약 24개. */
const ARROW_GAP_M = 250
const MAX_ARROWS = 24
/** 이 거리(m) 안에 경로의 다른 부분이 지나가면 "같은 길을 두 번 지나는 곳"으로 봐요 (왕복 구간·교차로). */
const OVERLAP_M = 20
/** 바로 앞뒤 구간은 겹침 검사에서 빼요. 굽은 길이 자기 자신과 겹쳐 보이지 않게요. */
const OVERLAP_SKIP_M = 80

interface DirectionArrow {
  at: LatLng
  /** 화면 기준 각도 (북쪽 = 0, 시계 방향) */
  deg: number
  /** 같은 길을 두 번 지나는 곳이면 true → 진행 방향 오른쪽으로 비켜 그려요 */
  shifted: boolean
}

/** 위도·경도를 이 코스 근처 평면(m)으로 바꿔요. 짧은 거리라 이 정도면 충분해요. */
function toMeters(origin: LatLng) {
  const kx = 111_320 * Math.cos((origin.lat * Math.PI) / 180)
  return (p: LatLng) => ({ x: (p.lng - origin.lng) * kx, y: (p.lat - origin.lat) * 110_540 })
}

/** 점 p에서 선분 ab까지 거리 (m 평면) */
function pointToSegment(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2))
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t))
}

/**
 * 경로선을 따라 일정 거리마다 진행 방향 화살표 위치와 각도를 구해요.
 * 각도는 화면 기준(북쪽 = 위, 시계 방향)이에요. 지도는 회전하지 않아서 그대로 써요.
 * 같은 길을 갔다 돌아오는 곳은 가는·오는 화살표가 한자리에 겹쳐 "<>"로 보여서, 그런 곳만 표시해 두고 그릴 때 오른쪽으로 비켜요.
 */
export function directionArrows(path: PathPoint[]): DirectionArrow[] {
  const pts = path.map(([lat, lng]) => ({ lat, lng }))
  if (pts.length < 2) return []
  const m = toMeters(pts[0])
  const flat = pts.map(m)
  const along = [0]
  for (let i = 1; i < pts.length; i++) along.push(along[i - 1] + distanceM(pts[i - 1], pts[i]))
  const total = along[along.length - 1]
  const gap = Math.max(ARROW_GAP_M, total / MAX_ARROWS)

  const overlaps = (at: LatLng, s: number) => {
    const q = m(at)
    for (let i = 1; i < flat.length; i++) {
      // 화살표 바로 앞뒤(같은 길의 연속)는 빼고, 멀리 떨어진 다른 부분만 봐요.
      if (along[i] > s - OVERLAP_SKIP_M && along[i - 1] < s + OVERLAP_SKIP_M) continue
      if (pointToSegment(q, flat[i - 1], flat[i]) <= OVERLAP_M) return true
    }
    return false
  }

  const arrows: DirectionArrow[] = []
  let next = gap / 2 // 출발 마커와 겹치지 않게 반 간격 뒤에서 시작
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const seg = along[i] - along[i - 1]
    if (seg === 0) continue
    // 경도 1도는 위도 1도보다 짧아서 cos(위도)를 곱해 화면 방향을 맞춰요.
    const dx = (b.lng - a.lng) * Math.cos((a.lat * Math.PI) / 180)
    const dy = b.lat - a.lat
    const deg = (Math.atan2(dx, dy) * 180) / Math.PI
    while (next <= along[i]) {
      const t = (next - along[i - 1]) / seg
      const at = { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t }
      arrows.push({ at, deg, shifted: overlaps(at, next) })
      next += gap
    }
  }
  // 도착 바로 앞 화살표는 도착 마커와 겹쳐서 빼요.
  return arrows.filter((ar) => distanceM(ar.at, pts[pts.length - 1]) > gap / 3)
}

/**
 * 화살표 배지: 흰 원 + 경로 색 꺾쇠. 위쪽(북쪽)을 가리키는 모양을 deg만큼 돌려요.
 * shifted면 진행 방향 오른쪽으로 SHIFT_PX만큼 비켜요 (우측통행처럼 가는 길·오는 길이 선 양쪽으로 갈라져요).
 * 화면 픽셀 기준이라 지도를 확대·축소해도 간격이 같아요.
 */
const ARROW_ICON = 36
const ARROW_R = 7
const SHIFT_PX = 10
function arrowBadgeSvg(deg: number, shifted: boolean, size = ARROW_ICON) {
  const c = size / 2
  const ox = shifted ? SHIFT_PX : 0
  return (
    `<g transform="rotate(${deg.toFixed(0)} ${c} ${c}) translate(${c + ox} ${c})">` +
    `<circle r="${ARROW_R}" fill="#fff" stroke="${ROUTE_COLOR}" stroke-width="1.6"/>` +
    `<path d="M-3.2 1.8 L0 -1.6 L3.2 1.8" fill="none" stroke="${ROUTE_COLOR}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>` +
    `</g>`
  )
}
const arrowIcon = (deg: number, shifted: boolean) =>
  svgUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${ARROW_ICON}" height="${ARROW_ICON}" viewBox="0 0 ${ARROW_ICON} ${ARROW_ICON}">` +
      arrowBadgeSvg(deg, shifted) +
      `</svg>`,
  )

/** 마커를 누른 직후에는 지도 누르기(전체 화면 열기)를 무시해요. 같은 손가락 동작이 둘 다 부를 수 있어서요. */
const MARKER_TAP_GUARD_MS = 400

function TmapCanvas({
  path,
  places,
  start,
  end,
  type,
  onPlaceClick,
  onMapClick,
  onFailed,
  safetySegments,
}: CourseMapProps & { onMapClick?: () => void; onFailed: () => void }) {
  const mapId = `course-map-${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  // 지도를 다시 그리지 않고 최신 함수를 부르도록 ref로 들고 있어요.
  const handlers = useRef({ onPlaceClick, onMapClick, onFailed })
  useEffect(() => {
    handlers.current = { onPlaceClick, onMapClick, onFailed }
  })

  // 구간 색을 켜고 끌 때 지도를 새로 만들지 않고 경로선만 바꿔요.
  // T map은 이미 올린 선을 다시 setMap 하면 두 번 등록돼서 지도를 없앨 때 오류가 나요. routeShown으로 실제로 바뀔 때만 불러요.
  const layers = useRef<{
    T: TmapNamespace
    map: TmapMap
    route: TmapOverlay
    routeShown: boolean
    safety: TmapOverlay[]
  } | null>(null)
  const safetyRef = useRef(safetySegments)
  useEffect(() => {
    safetyRef.current = safetySegments
    applySafety()
    // 구간 정보가 바뀔 때만 다시 그려요 (추천 이유 조회 같은 다른 렌더링에는 그대로 둬요)
  }, [safetySegments])
  function applySafety() {
    const l = layers.current
    if (!l) return
    l.safety.forEach((o) => o.setMap(null))
    l.safety = []
    const segments = safetyRef.current
    const showSafety = !!segments && segments.length > 0
    if (l.routeShown === showSafety) {
      l.route.setMap(showSafety ? null : l.map)
      l.routeShown = !showSafety
    }
    if (!showSafety) return
    l.safety = segments
      .map((seg) => segmentPath(path, seg))
      .map((line, i) =>
        new l.T.Polyline({
          path: line.map(([lat, lng]) => new l.T.LatLng(lat, lng)),
          strokeColor: safetyGradeColor(segments[i].grade),
          strokeWeight: 6,
          strokeOpacity: 0.95,
          map: l.map,
        }),
      )
  }

  useEffect(() => {
    let cancelled = false
    let map: TmapMap | null = null
    let lastMarkerTap = 0
    loadTmap()
      .then((T) => {
        if (cancelled) return
        const toLatLng = ([lat, lng]: PathPoint) => new T.LatLng(lat, lng)
        map = new T.Map(mapId, {
          center: new T.LatLng(start.lat, start.lng),
          width: '100%',
          height: '100%',
          zoom: 15,
          zoomControl: false,
        })
        type Listenable = { addListener?: (event: string, fn: () => void) => void }

        const route = new T.Polyline({ path: path.map(toLatLng), strokeColor: ROUTE_COLOR, strokeWeight: 6, strokeOpacity: 0.9, map })
        layers.current = { T, map, route, routeShown: true, safety: [] }
        applySafety()
        for (const arrow of directionArrows(path)) {
          new T.Marker({
            position: new T.LatLng(arrow.at.lat, arrow.at.lng),
            icon: arrowIcon(arrow.deg, arrow.shifted),
            iconSize: new T.Size(ARROW_ICON, ARROW_ICON),
            anchor: 'center',
            map,
          })
        }

        for (const pill of endpointPills(start, end, type)) {
          new T.Marker({
            position: new T.LatLng(pill.at.lat, pill.at.lng),
            icon: pillIcon(pill.text, pill.width),
            iconSize: new T.Size(pill.width, 26),
            title: pill.text,
            map,
          })
        }
        places.forEach((p) => {
          const marker = new T.Marker({
            position: new T.LatLng(p.lat, p.lng),
            icon: numberIcon(p.order, ROUTE_COLOR),
            iconSize: new T.Size(30, 30),
            title: p.name,
            map: map!,
          }) as unknown as Listenable
          const open = () => {
            lastMarkerTap = Date.now()
            handlers.current.onPlaceClick?.(p.placeId)
          }
          marker.addListener?.('click', open)
          marker.addListener?.('touchend', open)
        })

        ;(map as unknown as Listenable).addListener?.('click', () => {
          window.setTimeout(() => {
            if (Date.now() - lastMarkerTap > MARKER_TAP_GUARD_MS) handlers.current.onMapClick?.()
          }, 50)
        })

        const bounds = new T.LatLngBounds()
        path.forEach((point) => bounds.extend(toLatLng(point)))
        places.forEach((p) => bounds.extend(new T.LatLng(p.lat, p.lng)))
        map.fitBounds(bounds)
      })
      .catch(() => {
        if (!cancelled) handlers.current.onFailed()
      })
    return () => {
      cancelled = true
      layers.current = null
      // 화면을 떠날 때 SDK 정리 중 오류가 나도 앱 전체가 멈추지 않게 해요 (지도 영역은 어차피 사라져요).
      try {
        map?.destroy()
      } catch (e) {
        console.warn('T map 지도 정리 중 오류', e)
      }
    }
    // applySafety는 ref만 읽어서 코스가 바뀔 때만 다시 그려요
  }, [mapId, path, places, start, end, type])

  return <div id={mapId} className="course-map-canvas" role="img" aria-label="코스 지도" />
}

export function CourseMap(props: CourseMapProps) {
  const [failed, setFailed] = useState(false)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    if (!expanded) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setExpanded(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [expanded])

  const open = () => setExpanded(true)
  const content = (mode: 'inline' | 'full') =>
    failed ? (
      <RouteSketch {...props} />
    ) : (
      <TmapCanvas {...props} onMapClick={mode === 'inline' ? open : undefined} onFailed={() => setFailed(true)} />
    )

  return (
    <>
      <div className={`course-map${failed ? ' course-map-sketch' : ''}`} onClick={failed ? open : undefined}>
        {!expanded && content('inline')}
        <button type="button" className="course-map-expand" onClick={open} aria-label="지도 크게 보기">
          <ExpandIcon />
        </button>
        {failed && <span className="course-map-note">지도를 불러오지 못해 코스 모양만 보여드려요</span>}
        {props.safetySegments && props.safetySegments.length > 0 && <SafetyLegend segments={props.safetySegments} />}
      </div>

      {expanded && (
        <div className="course-map-full" role="dialog" aria-modal="true" aria-label="코스 지도 전체 화면">
          <div className={`course-map-full-body${failed ? ' course-map-sketch' : ''}`}>{content('full')}</div>
          {props.safetySegments && props.safetySegments.length > 0 && <SafetyLegend segments={props.safetySegments} />}
          <button type="button" className="course-map-full-close" onClick={() => setExpanded(false)} aria-label="지도 닫기">
            ×
          </button>
        </div>
      )}
    </>
  )
}

/** 지도 왼쪽 아래 등급 범례 (이 코스에 나온 등급만) */
function SafetyLegend({ segments }: { segments: Safety['segments'] }) {
  return (
    <ul className="safety-legend" aria-label="안전 구간 색 설명">
      {gradesInUse(segments).map((g) => (
        <li key={g.grade}>
          <span className="safety-legend-swatch" style={{ background: g.color }} aria-hidden="true" />
          {g.label}
        </li>
      ))}
    </ul>
  )
}

function ExpandIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3h5v5M8 17H3v-5M17 3l-6 6M3 17l6-6" />
    </svg>
  )
}

/** T map 없이 경로 모양만 그려요. 지도를 못 불러와도 코스 모양과 장소 순서는 볼 수 있어요. */
function RouteSketch({ path, places, start, end, type, safetySegments }: Omit<CourseMapProps, 'onPlaceClick'>) {
  const W = 360
  const H = 240
  const PAD = 28
  const points: LatLng[] = [...path.map(([lat, lng]) => ({ lat, lng })), ...places, start, end]
  const lats = points.map((p) => p.lat)
  const lngs = points.map((p) => p.lng)
  const minLat = Math.min(...lats)
  const maxLat = Math.max(...lats)
  const minLng = Math.min(...lngs)
  const maxLng = Math.max(...lngs)
  const kx = Math.cos(((minLat + maxLat) / 2) * (Math.PI / 180)) // 경도 1도는 위도 1도보다 짧아요
  const spanX = Math.max((maxLng - minLng) * kx, 1e-6)
  const spanY = Math.max(maxLat - minLat, 1e-6)
  const scale = Math.min((W - PAD * 2) / spanX, (H - PAD * 2) / spanY)
  const offX = (W - spanX * scale) / 2
  const offY = (H - spanY * scale) / 2
  const xy = (p: LatLng) => [offX + (p.lng - minLng) * kx * scale, H - offY - (p.lat - minLat) * scale] as const
  const toPoints = (line: PathPoint[]) => line.map(([lat, lng]) => xy({ lat, lng }).join(',')).join(' ')

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="코스 모양 (지도를 불러오지 못했어요)">
      {safetySegments && safetySegments.length > 0 ? (
        safetySegments.map((seg, i) => (
          <polyline
            key={i}
            points={toPoints(segmentPath(path, seg))}
            fill="none"
            stroke={safetyGradeColor(seg.grade)}
            strokeWidth="5"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))
      ) : (
        <polyline points={toPoints(path)} fill="none" stroke={ROUTE_COLOR} strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" />
      )}
      {directionArrows(path).map((arrow, i) => {
        const [x, y] = xy(arrow.at)
        // 그림은 지도보다 작아서 배지를 0.7배로 줄여 그려요.
        return (
          <g
            key={i}
            transform={`translate(${x} ${y}) scale(0.7) translate(${-ARROW_ICON / 2} ${-ARROW_ICON / 2})`}
            dangerouslySetInnerHTML={{ __html: arrowBadgeSvg(arrow.deg, arrow.shifted) }}
          />
        )
      })}
      {endpointPills(start, end, type).map((pill) => {
        const [x, y] = xy(pill.at)
        const w = pill.width * 0.8
        return (
          <g key={pill.text}>
            <rect x={x - w / 2} y={y - 10} width={w} height="20" rx="10" fill={START_COLOR} stroke="#fff" strokeWidth="2" />
            <text x={x} y={y + 4} textAnchor="middle" fontSize="10" fontWeight="700" fill="#fff">
              {pill.text}
            </text>
          </g>
        )
      })}
      {places.map((p) => {
        const [x, y] = xy(p)
        return (
          <g key={p.placeId}>
            <circle cx={x} cy={y} r="11" fill={ROUTE_COLOR} stroke="#fff" strokeWidth="2.5" />
            <text x={x} y={y + 4.5} textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff">
              {p.order}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
