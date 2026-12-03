// M-00 홈 "서울 대표 관광지" (API 13, BE #36). 앱을 열 때마다 대표 후보 중 6곳이 무작위로 와요.
// 관광지를 누르면 장소 카드(M-21b)와 같은 모양으로 사진·소개를 보여줘요.
import { useEffect, useState } from 'react'
import { api } from '../api/endpoints'
import type { FeaturedPlace } from '../api/types'
import { PlacePhoto, photoUrl } from './PlaceCard'

const PLACEHOLDER_COUNT = 6

export function FeaturedPlaces() {
  const [places, setPlaces] = useState<FeaturedPlace[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [opened, setOpened] = useState<FeaturedPlace | null>(null)

  useEffect(() => {
    let cancelled = false
    api
      .getFeaturedPlaces()
      .then((res) => !cancelled && setPlaces(res.places))
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
    }
  }, [])

  // 불러오지 못하면 홈의 다른 기능은 그대로 쓰도록 이 영역만 숨겨요.
  if (failed || (places && places.length === 0)) return null

  return (
    <>
      <h2 className="home-section-title">서울 대표 관광지</h2>
      <ul className="home-places" aria-busy={!places}>
        {places
          ? places.map((place) => (
              <li key={place.placeId} className="home-place">
                <button type="button" className="home-place-button" onClick={() => setOpened(place)}>
                  <PlaceThumb place={place} />
                </button>
              </li>
            ))
          : Array.from({ length: PLACEHOLDER_COUNT }, (_, i) => (
              <li key={i} className="home-place" aria-hidden="true">
                <span className="home-place-photo home-place-placeholder" />
                <span className="home-place-name home-place-skeleton" />
                <span className="home-place-caption home-place-skeleton" />
              </li>
            ))}
      </ul>

      {opened && <FeaturedPlaceCard place={opened} onClose={() => setOpened(null)} />}
    </>
  )
}

function PlaceThumb({ place }: { place: FeaturedPlace }) {
  const [broken, setBroken] = useState(false)
  const url = photoUrl(place.imageUrl)
  return (
    <>
      {url && !broken ? (
        <img className="home-place-photo" src={url} alt="" loading="lazy" onError={() => setBroken(true)} />
      ) : (
        <span className="home-place-photo home-place-placeholder" aria-hidden="true" />
      )}
      <span className="home-place-name">{place.name}</span>
      <span className="home-place-caption">{place.district}</span>
    </>
  )
}

/** 장소 카드(M-21b)와 같은 모양. 코스 경유 정보·추천 이유 없이 사진·이름·구·소개만 보여줘요. */
function FeaturedPlaceCard({ place, onClose }: { place: FeaturedPlace; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const titleId = `featured-card-title-${place.placeId}`
  return (
    <div className="place-card-backdrop" onClick={onClose}>
      <div className="place-card" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(e) => e.stopPropagation()}>
        <PlacePhoto key={place.placeId} url={place.imageUrl} credit={place.imageCredit} />
        <div className="place-card-body">
          <div className="place-card-title">
            <h2 id={titleId}>{place.name}</h2>
            <p>
              {place.district}
              {place.category !== '기타' && ` · ${place.category}`}
            </p>
          </div>
          {place.overview && (
            <section className="place-card-overview">
              <h3>소개</h3>
              <p>{place.overview}</p>
            </section>
          )}
        </div>
        <button type="button" className="place-card-close" onClick={onClose} aria-label="닫기">
          ×
        </button>
      </div>
    </div>
  )
}
