import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useStorefrontOffers } from "../data/offerStore.js";
import { describeOffer, normalizeBannerStyle, pickBannerOffer, toDate } from "../offers/offerModel.js";
import "../styles/offerBanner.css";

const pad = (value) => String(value).padStart(2, "0");

const formatCountdown = (ms) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return `${days ? `${days}d ` : ""}${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
};

// The banner itself. `preview` renders the button as plain text (used in the admin form).
export const OfferBannerView = ({ offer, now, preview = false }) => {
  const style = normalizeBannerStyle(offer.bannerStyle);
  const end = toDate(offer.endAt);
  const remaining = end ? end.getTime() - now.getTime() : 0;
  const cta = <span className="offer-banner-cta">Shop the offer</span>;
  return (
    <section
      className={`offer-banner offer-banner--${style.effect} offer-banner--${style.align}`}
      style={{ "--ob-bg": style.background, "--ob-text": style.textColor, "--ob-accent": style.accentColor }}
      aria-label="Current offer"
    >
      <div className="offer-banner-inner">
        <div className="offer-banner-copy">
          <h2 className="offer-banner-name">{offer.name || "Offer name"}</h2>
          <p className="offer-banner-deal">{describeOffer(offer)}</p>
        </div>
        <p className="offer-banner-countdown" aria-live="off">
          <span>Ends in</span>
          <time dateTime={end?.toISOString()}>{formatCountdown(remaining)}</time>
        </p>
        {preview ? cta : <Link to={`/offers/${offer.id}`} className="offer-banner-link">{cta}</Link>}
      </div>
    </section>
  );
};

// Homepage banner: at most one offer, the one ending soonest. Disappears when it expires.
const OfferBanner = () => {
  const offers = useStorefrontOffers();
  const [, setTick] = useState(0);
  // The offer store re-renders us when an offer starts or ends; the tick drives the countdown.
  const now = new Date();
  const offer = pickBannerOffer(offers, now);

  useEffect(() => {
    if (!offer) return undefined;
    const intervalId = window.setInterval(() => setTick((tick) => tick + 1), 1000);
    return () => window.clearInterval(intervalId);
  }, [offer]);

  if (!offer) return null;
  return <OfferBannerView offer={offer} now={now} />;
};

export default OfferBanner;
