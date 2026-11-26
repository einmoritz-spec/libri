import { useEffect, useRef, useState } from 'react'
import { getShopMetaItems, getShopLibraryStatus, flushShopOrders, hasMaasBook } from '../lib/db'
import { useBackLayer } from '../lib/backStack'

/* Eine Zurück-Ebene pro Schritt, den der Shop gegangen ist (Reihe geöffnet,
   Filter, Warenkorb …). Die Zurück-Geste schickt dem Shop "einen Schritt zurück". */
function ShopStep({ onBack }) {
  useBackLayer(true, onBack)
  return null
}

/* Der Shop als eigene Ebene über der App. Er läuft als eigene Seite im Rahmen
   (public/shop/), damit er mit der Bibliothek nichts teilt außer dem Gerät.
   Was Libri zu den Shop-Büchern herausgefunden hat (ISBN, Cover, Text …),
   schickt die App dem Shop, sobald er meldet, dass er bereit ist. */
export default function ShopView({ onClose }) {
  const frame = useRef(null)
  const [depth, setDepth] = useState(0)
  const [ready, setReady] = useState(false)
  const unlockRef = useRef(false)
  // Ladescreen: bleibt, bis der Shop meldet, dass Schrift, Bilder und Inhalt da sind.
  const [load, setLoad] = useState({ p: 0, done: false, gone: false })
  const shopTalks = useRef(false)
  const back = () => frame.current?.contentWindow?.postMessage({ type: 'libri-shop-back' }, '*')

  useEffect(() => {
    const send = (msg) => frame.current?.contentWindow?.postMessage(msg, '*')
    // Status der Bibliothek an den Shop: gelesen, vorhanden, auf der Wunschliste …
    async function sendLib(wish) {
      try {
        const lib = await getShopLibraryStatus()
        const unlock = await hasMaasBook()
        send({ type: 'libri-shop-lib', lib, wish: wish || null, unlock })
      } catch { /* der Shop funktioniert auch ohne */ }
    }
    async function onMessage(e) {
      if (e.source !== frame.current?.contentWindow) return
      if (e.data?.type === 'shop-progress') {
        shopTalks.current = true
        const p = Math.max(0, Math.min(1, Number(e.data.p) || 0))
        setLoad((l) => (l.done ? l : { ...l, p: Math.max(l.p, 0.4 + p * 0.6) }))
        return
      }
      if (e.data?.type === 'shop-loaded') {
        shopTalks.current = true
        setLoad((l) => ({ ...l, p: 1, done: true }))
        return
      }
      if (e.data?.type === 'shop-order') {
        const r = await flushShopOrders().catch(() => null)
        await sendLib(r)
        return
      }
      if (e.data?.type === 'shop-depth') {
        try { localStorage.setItem('libri:shopOpen', String(Date.now())) } catch { /* egal */ }
        setDepth(Math.max(0, Math.min(20, Number(e.data.n) || 0)))
        return
      }
      if (e.data?.type !== 'shop-ready') return
      try {
        const items = await getShopMetaItems()
        if (items.length) e.source.postMessage({ type: 'libri-shop-meta', items }, '*')
      } catch { /* der Shop funktioniert auch ohne */ }
      await flushShopOrders().catch(() => null)
      await sendLib(null)
    }
    // Versteckte Shop-Einträge: Schalter setzen, bevor der Shop geladen wird.
    hasMaasBook().then((u) => {
      unlockRef.current = u
      try { localStorage.setItem('libri:shopUnlock', u ? '1' : '0') } catch { /* egal */ }
    }).catch(() => {}).finally(() => setReady(true))
    window.addEventListener('message', onMessage)
    // Solange der Shop selbst noch nichts sagen kann (Seite lädt herunter),
    // läuft der Balken langsam gegen 40 %.
    const t0 = Date.now()
    const creep = setInterval(() => {
      const s = (Date.now() - t0) / 1000
      setLoad((l) => (l.done || shopTalks.current ? l : { ...l, p: Math.max(l.p, 0.4 * (1 - Math.exp(-s / 4))) }))
    }, 120)
    // Notbremse: nie länger als 45 s
    const cap = setTimeout(() => setLoad((l) => ({ ...l, p: 1, done: true })), 45000)
    return () => { window.removeEventListener('message', onMessage); clearInterval(creep); clearTimeout(cap) }
  }, [])

  // Ausblenden, sobald fertig
  useEffect(() => {
    if (!load.done || load.gone) return
    const t = setTimeout(() => setLoad((l) => ({ ...l, gone: true })), 650)
    return () => clearTimeout(t)
  }, [load.done, load.gone])

  // Ältere Shop-Fassung ohne Rückmeldung: dann reicht das Laden des Rahmens.
  const onFrameLoad = () => {
    setTimeout(() => { if (!shopTalks.current) setLoad((l) => ({ ...l, p: 1, done: true })) }, 1200)
  }

  return (
    <div className="shop-layer" role="dialog" aria-label="Shop">
      <div className="shop-bar">
        <button className="btn btn-quiet" onClick={() => (depth > 0 ? back() : onClose())}>‹ Zurück</button>
        <b>Shop</b>
      </div>
      {Array.from({ length: depth }, (_, i) => <ShopStep key={i} onBack={back} />)}
      <div className="shop-stage">
        {ready && <iframe ref={frame} className="shop-frame" title="Shop" src="./shop/index.html" allow="web-share; clipboard-write" onLoad={onFrameLoad} />}
        {!load.gone && (
          <div className={'shop-loader' + (load.done ? ' is-done' : '')} role="status" aria-live="polite" aria-label="Shop wird geladen">
            <div className="shop-loader-books" aria-hidden="true">
              <i /><i /><i /><i /><i />
            </div>
            <div className="shop-loader-shelf" aria-hidden="true" />
            <div className="shop-loader-label">Shop wird geladen</div>
            <div className="shop-loader-bar" aria-hidden="true"><span style={{ transform: `scaleX(${load.p})` }} /></div>
          </div>
        )}
      </div>
    </div>
  )
}
