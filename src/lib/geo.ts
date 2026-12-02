import type { LatLng } from '../api/types'

const EARTH_RADIUS_M = 6_371_000
const toRad = (deg: number) => (deg * Math.PI) / 180

/** 두 좌표 사이 거리(m), 하버사인 공식 */
export function distanceM(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h))
}

/** 경로선(points)을 따라 meters만큼 간 지점. 경로보다 길면 마지막 점이에요. */
export function pointAlong(points: LatLng[], meters: number): LatLng {
  let left = Math.max(0, meters)
  for (let i = 1; i < points.length; i++) {
    const seg = distanceM(points[i - 1], points[i])
    if (left <= seg) {
      const k = seg === 0 ? 0 : left / seg
      return {
        lat: points[i - 1].lat + (points[i].lat - points[i - 1].lat) * k,
        lng: points[i - 1].lng + (points[i].lng - points[i - 1].lng) * k,
      }
    }
    left -= seg
  }
  return points[points.length - 1]
}

/** 경로선 전체 길이(m) */
export function pathLengthM(points: LatLng[]): number {
  let total = 0
  for (let i = 1; i < points.length; i++) total += distanceM(points[i - 1], points[i])
  return total
}
